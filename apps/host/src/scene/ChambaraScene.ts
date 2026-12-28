import * as THREE from 'three';
import { CHAMBARA_CONSTANTS, type ChambaraSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { buildChambaraEnvironment } from './chambaraEnvironment.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';

interface PierNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const PIER_NPCS: readonly PierNpcSpec[] = [
  { characterId: 'burger', x: -5.3, y: 0.08, z: -1.6, yaw: 1.45, seed: 0.3 },
  { characterId: 'gyoza', x: -5.35, y: 0.08, z: 0.0, yaw: 1.57, seed: 1.1 },
  { characterId: 'broccoli', x: -5.3, y: 0.08, z: 1.6, yaw: 1.72, seed: 2.0 },
  { characterId: 'hotdog', x: 5.3, y: 0.08, z: -1.6, yaw: -1.45, seed: 2.8 },
  { characterId: 'nigiri', x: 5.35, y: 0.08, z: 0.0, yaw: -1.57, seed: 3.6 },
  { characterId: 'carrot', x: 5.3, y: 0.08, z: 1.6, yaw: -1.72, seed: 4.4 },
];

const TOTAL_CHARS = 2 + PIER_NPCS.length; // 2 duelists + 6 cheering food spectators
const PARTICLE_COUNT = 96;

/**
 * Stylized 3D Chambara Swordplay scene set in the "Sunset Pagoda Floating Arena".
 * - Duel axis along World Z (`worldZ = -f.x`): P1 faces -Z toward Torii/Pagoda, P2 faces +Z toward Sakura Pavilion.
 * - Behind-the-player 3rd-person camera (1P) and side-by-side Split-Screen (local 2P human duel).
 * - Live 3D phone-tip foam katana tracking + Hold-to-Guard + shrinking concentric arena rings (< 28 DC per pass).
 */
export class ChambaraScene {
  private scene: THREE.Scene;
  private cameraP1: THREE.PerspectiveCamera;
  private cameraP2: THREE.PerspectiveCamera;
  private cameraOrbit: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildChambaraEnvironment>;
  private toriiMesh: THREE.Mesh;

  private foodMat: THREE.MeshStandardMaterial;
  private fighterMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterCharIds: [CharacterId, CharacterId] = ['pizza', 'onigiri'];
  private swordMeshes: [THREE.Mesh, THREE.Mesh];
  private swordMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private fighterPoses: [CharacterFrameOutput, CharacterFrameOutput];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private shakeTimer = 0;
  private outerRingY = 0;
  private midRingY = 0;
  private camP1Look = new THREE.Vector3(0, 0.86, -1.2);
  private camP2Look = new THREE.Vector3(0, 0.86, 1.2);
  private camP1Target = new THREE.Vector3(0.42, 1.62, 3.45);
  private camP2Target = new THREE.Vector3(-0.38, 1.58, -3.45);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpBaseQuat = new THREE.Quaternion();
  private readonly tmpLocalQuat = new THREE.Quaternion();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.fighterPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = PIER_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#fb923c');
    this.scene.fog = new THREE.Fog('#fdba74', 20, 56);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.cameraP1 = new THREE.PerspectiveCamera(52, w / h, 0.1, 100);
    this.cameraP2 = new THREE.PerspectiveCamera(52, w / h, 0.1, 100);
    this.cameraOrbit = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
    this.cameraP1.position.copy(this.camP1Target);
    this.cameraP1.lookAt(this.camP1Look);
    this.cameraP2.position.copy(this.camP2Target);
    this.cameraP2.lookAt(this.camP2Look);

    this.scene.add(new THREE.HemisphereLight('#fef3c7', '#1e3a8a', 1.25));
    const sun = new THREE.DirectionalLight('#fed7aa', 1.65);
    sun.position.set(5, 11, 8);
    this.scene.add(sun);

    // 1. Sunset Pagoda Floating Arena with 3 concentric shrinking rings
    this.envBuild = buildChambaraEnvironment();
    this.scene.add(
      this.envBuild.staticMesh,
      this.envBuild.emissiveMesh,
      this.envBuild.waterMesh,
      this.envBuild.outerRingMesh,
      this.envBuild.midRingMesh,
      this.envBuild.innerRingMesh,
    );

    // 2. Vermilion Torii Gate (Blender torii_gate.glb)
    const toriiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.06 });
    this.toriiMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), toriiMat);
    this.toriiMesh.position.set(0, -0.58, -7.4);
    this.toriiMesh.scale.setScalar(1.55);
    this.scene.add(this.toriiMesh);
    void loadSingleGlbGeometry('/assets/torii_gate.glb').then((g) => {
      if (!g) return;
      this.toriiMesh.geometry.dispose();
      this.toriiMesh.geometry = g;
    });

    // 3. Duelist bodies & Blender foam katanas (`chambara_sword.glb`)
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.fighterMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('onigiri'), this.foodMat),
    ];
    this.scene.add(this.fighterMeshes[0], this.fighterMeshes[1]);

    this.swordMats = [
      new THREE.MeshStandardMaterial({ color: '#38bdf8', vertexColors: true, roughness: 0.34, metalness: 0.12 }),
      new THREE.MeshStandardMaterial({ color: '#fb7185', vertexColors: true, roughness: 0.34, metalness: 0.12 }),
    ];
    const fallbackSwordGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.85, 10);
    fallbackSwordGeo.translate(0, 0.42, 0);
    this.swordMeshes = [
      new THREE.Mesh(fallbackSwordGeo, this.swordMats[0]),
      new THREE.Mesh(fallbackSwordGeo, this.swordMats[1]),
    ];
    this.scene.add(this.swordMeshes[0], this.swordMeshes[1]);

    void loadSingleGlbGeometry('/assets/chambara_sword.glb').then((g) => {
      if (!g) return;
      fallbackSwordGeo.dispose();
      this.swordMeshes[0].geometry = g;
      this.swordMeshes[1].geometry = g;
    });

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    // 4. Cheering Pier Food NPCs
    const byChar = new Map<CharacterId, number[]>();
    PIER_NPCS.forEach((n, idx) => {
      const arr = byChar.get(n.characterId) ?? [];
      arr.push(idx);
      byChar.set(n.characterId, arr);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.fighterCharIds[0] === cid) this.fighterMeshes[0].geometry = geo;
      if (this.fighterCharIds[1] === cid) this.fighterMeshes[1].geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 5. Clash sparks & water splash particle system
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    this.particleColors = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  /** `duelX` maps cleanly onto World Z (`worldZ = -duelX`). */
  public triggerBurst(duelX: number, y: number, kind: 'hit' | 'parry' | 'splash'): void {
    const palHex =
      kind === 'splash'
        ? ['#e0f2fe', '#38bdf8', '#7dd3fc', '#ffffff']
        : kind === 'parry'
          ? ['#fef08a', '#facc15', '#ffffff', '#38bdf8']
          : ['#fb7185', '#facc15', '#fb923c', '#ffffff'];
    const pal = palHex.map((h) => new THREE.Color(h));

    if (kind === 'splash') this.cheerTimer = 1.8;
    this.shakeTimer = kind === 'hit' ? 0.18 : 0.12;

    const wz = -duelX;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = (kind === 'splash' ? 1.8 : 2.4) + Math.random() * 3.2;
      p.x = (Math.random() - 0.5) * 0.4;
      p.y = y;
      p.z = wz;
      p.vx = Math.cos(ang) * spd;
      p.vy = (kind === 'splash' ? 3.5 : 1.8) + Math.random() * 2.8;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.45 + Math.random() * 0.45;
      const c = pal[i % pal.length]!;
      this.particleColors[i * 3] = c.r;
      this.particleColors[i * 3 + 1] = c.g;
      this.particleColors[i * 3 + 2] = c.b;
    }
    this.particlesPoints.geometry.attributes['color']!.needsUpdate = true;
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    const safeH = Math.max(1, h);
    this.cameraP1.aspect = w / safeH;
    this.cameraP1.updateProjectionMatrix();
    this.cameraP2.aspect = w / safeH;
    this.cameraP2.updateProjectionMatrix();
    this.cameraOrbit.aspect = w / safeH;
    this.cameraOrbit.updateProjectionMatrix();
  }

  private writeShared(slot: number, pose: CharacterFrameOutput): void {
    const lb = slot * 8;
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.sharedLimbs.setMatrixAt(lb + i, this.tmpMat);
    }
    const eb = slot * 4;
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.sharedExtremities.setMatrixAt(eb + i, this.tmpMat);
    }
    const yb = slot * 2;
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.sharedEyes.setMatrixAt(yb, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.sharedEyes.setMatrixAt(yb + 1, this.tmpMat);
  }

  private updateShrinkingRings(snap: ChambaraSnapshot, dt: number): void {
    const warnPulse = snap.ringWarning ? 0.45 + 0.45 * Math.sin(this.clock * 14) : 0;

    // Outer ring (drops at stage >= 1)
    const targetOuterY = snap.ringStage >= 1 ? -1.55 : 0;
    this.outerRingY += (targetOuterY - this.outerRingY) * Math.min(1, dt * 4.2);
    this.envBuild.outerRingMesh.position.y = this.outerRingY;
    this.envBuild.outerRingMesh.visible = this.outerRingY > -1.35;
    if (snap.ringStage === 0 && snap.ringWarning) {
      this.envBuild.outerRingMat.emissive.set('#ef4444');
      this.envBuild.outerRingMat.emissiveIntensity = warnPulse;
    } else {
      this.envBuild.outerRingMat.emissiveIntensity = 0;
    }

    // Mid ring (drops at stage >= 2)
    const targetMidY = snap.ringStage >= 2 ? -1.55 : 0;
    this.midRingY += (targetMidY - this.midRingY) * Math.min(1, dt * 4.2);
    this.envBuild.midRingMesh.position.y = this.midRingY;
    this.envBuild.midRingMesh.visible = this.midRingY > -1.35;
    if (snap.ringStage === 1 && snap.ringWarning) {
      this.envBuild.midRingMat.emissive.set('#ef4444');
      this.envBuild.midRingMat.emissiveIntensity = warnPulse;
    } else {
      this.envBuild.midRingMat.emissiveIntensity = 0;
    }

    // Inner ring tightens smoothly during final 5 seconds (1.85 -> 1.55)
    const innerScale =
      snap.currentRingRadius < CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS
        ? snap.currentRingRadius / CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS
        : 1.0;
    this.envBuild.innerRingMesh.scale.set(innerScale, 1, innerScale);
  }

  public update(snap: ChambaraSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    this.updateShrinkingRings(snap, dt);

    let crownTargetIdx: number | null = null;
    const isDuelPlaying = snap.phase === 'fighting' || snap.phase === 'round_over';

    for (let idx = 0; idx < 2; idx++) {
      const f = snap.fighters[idx]!;
      if (f.characterId !== this.fighterCharIds[idx]) {
        this.fighterCharIds[idx] = f.characterId;
        this.fighterMeshes[idx]!.geometry = this.charCache.getGeometry(f.characterId);
      }
      const themeHex = getThemeColorById(f.themeColor).hex;
      this.swordMats[idx]!.color.set(themeHex);

      if (this.leaderPlayerId && f.playerId === this.leaderPlayerId) {
        crownTargetIdx = idx;
      }

      let reaction: CharacterReaction = 'chambara_idle';
      let reactTime = this.clock;
      if (f.falling) {
        reaction = 'chambara_fall';
      } else if ((snap.phase === 'round_over' || snap.phase === 'game_over') && snap.roundWinnerIndex === idx) {
        reaction = 'strike';
      } else if (f.stunTimer > 0) {
        reaction = 'chambara_stun';
      } else if (f.slashTimer > 0) {
        reaction = 'chambara_slash';
        reactTime = CHAMBARA_CONSTANTS.SLASH_DURATION_S - f.slashTimer;
      } else if (f.guardAngle !== 'none') {
        reaction = 'chambara_guard';
      }

      // World Z duel axis: Fighter 0 at +1.08 facing -Z (PI), Fighter 1 at -1.08 facing +Z (0)
      const worldZ = -f.x;
      const faceYaw = idx === 0 ? Math.PI : 0;
      const pose = this.fighterPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: f.characterId,
          rootX: 0,
          rootY: 0.05 + f.fallY,
          rootZ: worldZ,
          baseYaw: faceYaw,
          reaction,
          reactionTime: reactTime,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: idx * 2.1,
        },
        pose,
      );
      const bodyMesh = this.fighterMeshes[idx]!;
      bodyMesh.position.copy(pose.bodyPos);
      bodyMesh.quaternion.copy(pose.bodyQuat);
      bodyMesh.scale.copy(pose.bodyScale);
      this.writeShared(idx, pose);

      // Attach foam katana in fighter's local coordinate space (rotates cleanly with live 3D phone orientation!)
      const sword = this.swordMeshes[idx]!;
      sword.position.copy(pose.rightHandWorld);
      this.tmpBaseQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), faceYaw);

      let lx = 0.55; // leaned slightly forward toward rival
      let ly = 0;
      let lz = -0.15;

      if (f.guardAngle !== 'none') {
        // Guard holds katana horizontally/vertically/diagonally directly across torso
        lx = 0.25;
        lz = f.guardBladeAngleRad - Math.PI / 2;
        sword.position.y += 0.08;
        this.swordMats[idx]!.emissive.set(themeHex);
        this.swordMats[idx]!.emissiveIntensity = 0.35;
      } else {
        this.swordMats[idx]!.emissiveIntensity = 0;
        if (f.slashTimer > 0) {
          const u = 1 - f.slashTimer / CHAMBARA_CONSTANTS.SLASH_DURATION_S;
          const forwardZ = idx === 0 ? -1 : 1;
          if (f.slashDir === 'down') {
            lx = -0.45 + u * 2.35;
            lz = 0;
          } else if (f.slashDir === 'up') {
            lx = 1.95 - u * 2.4;
            lz = 0;
          } else if (f.slashDir === 'thrust') {
            lx = 1.52;
            lz = 0;
            sword.position.z += forwardZ * Math.sin(u * Math.PI) * 0.38;
          } else if (f.slashDir === 'diag_dl' || f.slashDir === 'diag_dr') {
            const side = f.slashDir === 'diag_dr' ? 1 : -1;
            lx = 0.15 + u * 1.85;
            ly = side * (-0.55 + u * 1.1);
            lz = side * 0.65;
          } else {
            const side = f.slashDir === 'left' ? -1 : 1;
            lx = 1.18;
            ly = side * (-1.1 + u * 2.2);
            lz = side * 1.15;
          }
        } else if (f.stunTimer > 0) {
          // Off-balance vulnerability stagger: blade swings wide & droops open!
          lx = -0.55;
          lz = 0.85 + Math.sin(this.clock * 14) * 0.25;
        } else {
          // LIVE 3D PHONE-TIP DIRECTION TRACKING!
          lx = 0.45 + f.swordPitchRad * 0.95;
          ly = -f.swordYawRad * 0.85;
          lz = -f.swordRollRad * 0.85;
        }
      }

      this.tmpLocalQuat.setFromEuler(this.tmpEuler.set(lx, ly, lz, 'YXZ'));
      sword.quaternion.copy(this.tmpBaseQuat).multiply(this.tmpLocalQuat);
    }

    // 3D Golden Crown on #1 Party Champion
    this.crownMesh.visible = crownTargetIdx !== null;
    if (crownTargetIdx !== null) {
      const f = snap.fighters[crownTargetIdx]!;
      const pose = this.fighterPoses[crownTargetIdx]!;
      const anchor = getCharacterAnchor(f.characterId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * pose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(pose.bodyQuat);
      this.crownMesh.position.copy(pose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(pose.bodyQuat).multiply(this.tmpQuat);
    }

    // Cheering pier spectators
    const excited = this.cheerTimer > 0 || !isDuelPlaying;
    PIER_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? 'standing_cheer' : 'seated_idle',
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: n.seed,
        },
        pose,
      );
      this.writeShared(2 + idx, pose);
    });
    for (const grp of this.npcBodyGroups.values()) {
      for (let i = 0; i < grp.slots.length; i++) {
        const pose = this.npcPoses[grp.slots[i]!]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        grp.mesh.setMatrixAt(i, this.tmpMat);
      }
      grp.mesh.instanceMatrix.needsUpdate = true;
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExtremities.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    // Spark / splash particles
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 7.4 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          this.particlePositions[i * 3] = p.x;
          this.particlePositions[i * 3 + 1] = p.y;
          this.particlePositions[i * 3 + 2] = p.z;
        } else {
          this.particlePositions[i * 3 + 1] = -10;
        }
      }
      this.particlesPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.particlesActive = false;
        this.particlesPoints.visible = false;
      }
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.clock * 65) * 0.12 * (this.shakeTimer / 0.18) : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.clock * 55) * 0.08 * (this.shakeTimer / 0.18) : 0;

    const wz0 = -snap.fighters[0].x;
    const wz1 = -snap.fighters[1].x;
    const isBracket =
      snap.phase === 'bracket_intro' ||
      snap.phase === 'bracket_between' ||
      (snap.phase === 'game_over' && Boolean(snap.tournament));
    const isSplitScreen = !isBracket && !snap.fighters[0].isAi && !snap.fighters[1].isAi;

    const lr = Math.min(1, dt * 6.5);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);

    if (isBracket) {
      // Scenic orbiting camera around Sunset Pagoda floating ring behind tournament bracket!
      const ang = this.clock * 0.22;
      this.cameraOrbit.aspect = w / h;
      this.cameraOrbit.updateProjectionMatrix();
      this.cameraOrbit.position.set(Math.sin(ang) * 7.6, 3.2, Math.cos(ang) * 7.6);
      this.cameraOrbit.lookAt(0, 0.85, 0);
      this.renderer.render(this.scene, this.cameraOrbit);
    } else if (isSplitScreen) {
      // Local 2P Split-Screen: Left = behind P1, Right = behind P2!
      const halfW = Math.floor(w / 2);
      const rightW = w - halfW;
      this.cameraP1.aspect = halfW / h;
      this.cameraP1.updateProjectionMatrix();
      this.cameraP2.aspect = rightW / h;
      this.cameraP2.updateProjectionMatrix();

      this.camP1Target.set(0.66 + shakeX, 1.66 + shakeY, wz0 + 2.48);
      this.camP2Target.set(-0.66 - shakeX, 1.66 + shakeY, wz1 - 2.48);
      this.cameraP1.position.lerp(this.camP1Target, lr);
      this.cameraP2.position.lerp(this.camP2Target, lr);
      this.camP1Look.lerp(this.tmpPos.set(-0.08, 0.84, wz1 - 0.55), lr);
      this.cameraP1.lookAt(this.camP1Look);
      this.camP2Look.lerp(this.tmpPos.set(0.08, 0.84, wz0 + 0.55), lr);
      this.cameraP2.lookAt(this.camP2Look);

      this.renderer.setScissorTest(true);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cameraP1);

      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      this.renderer.render(this.scene, this.cameraP2);

      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    } else {
      // 1P vs AI: Full-screen behind Fighter 0 looking toward rival & crimson Torii!
      this.cameraP1.aspect = w / h;
      this.cameraP1.updateProjectionMatrix();
      this.camP1Target.set(0.68 + shakeX, 1.68 + shakeY, wz0 + 2.52);
      this.cameraP1.position.lerp(this.camP1Target, lr);
      this.camP1Look.lerp(this.tmpPos.set(-0.08, 0.86, wz1 - 0.55), lr);
      this.cameraP1.lookAt(this.camP1Look);
      this.renderer.render(this.scene, this.cameraP1);
    }

    this.lastDrawCalls = this.renderer.info.render.calls;
    this.lastTriangles = this.renderer.info.render.triangles;
    this.fpsAccum += dt;
    this.fpsSamples++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsSamples = 0;
    }
  }

  public getTelemetry(): RenderTelemetry {
    return {
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      fps: this.currentFps,
      cameraMode: 'aiming',
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
  }
}
