import * as THREE from 'three';
import { BASEBALL_CONSTANTS, type BaseballSnapshot } from '@airsports/game-core';
import { type CharacterId } from '@airsports/protocol';
import { buildBaseballEnvironment } from './baseballEnvironment.js';
import type { RenderTelemetry } from './BowlingScene.js';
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

interface StadiumNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  isPitcher?: boolean;
  seed: number;
}

const STADIUM_NPCS: readonly StadiumNpcSpec[] = [
  { characterId: 'hotdog', x: 0, y: 0.28, z: BASEBALL_CONSTANTS.MOUND_Z, yaw: 0, isPitcher: true, seed: 0.2 },
  { characterId: 'burger', x: -5.8, y: 0.66, z: -1.4, yaw: 1.35, seed: 1.0 },
  { characterId: 'nigiri', x: -5.8, y: 0.66, z: -3.2, yaw: 1.45, seed: 1.8 },
  { characterId: 'gyoza', x: -5.8, y: 0.66, z: -5.0, yaw: 1.55, seed: 2.6 },
  { characterId: 'carrot', x: 5.8, y: 0.66, z: -1.4, yaw: -1.35, seed: 3.4 },
  { characterId: 'broccoli', x: 5.8, y: 0.66, z: -3.2, yaw: -1.45, seed: 4.2 },
  { characterId: 'onigiri', x: 5.8, y: 0.66, z: -5.0, yaw: -1.55, seed: 5.0 },
];

const TOTAL_CHARS = 1 + STADIUM_NPCS.length;
const PARTICLE_COUNT = 100;

/**
 * Stylized 3D Home Run Derby set in "Starlight Snack Stadium".
 * Features Blender `baseball_bat.glb`, animated food pitcher & batter,
 * glowing home-plate timing ring, stadium fireworks, and < 26 draw calls!
 */
export class BaseballScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildBaseballEnvironment>;
  private batMesh: THREE.Mesh;
  private ballMesh: THREE.Mesh;
  private ballMat: THREE.MeshStandardMaterial;
  private timingRing: THREE.Mesh;
  private timingRingMat: THREE.MeshBasicMaterial;

  private foodMat: THREE.MeshStandardMaterial;
  private heroBodyMesh: THREE.Mesh;
  private heroCrownMesh: THREE.Mesh;
  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private heroPose: CharacterFrameOutput;
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private camCurrentLook = new THREE.Vector3(0, 1.35, -14);
  private camTargetPos = new THREE.Vector3(0.75, 2.35, 5.1);
  private camTargetLook = new THREE.Vector3(0, 1.35, -14);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = STADIUM_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0f172a');
    this.scene.fog = new THREE.Fog('#1e1b4b', 38, 92);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 130);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camCurrentLook);

    this.scene.add(new THREE.HemisphereLight('#e0f2fe', '#14532d', 1.25));
    const flood = new THREE.DirectionalLight('#fef9c3', 1.75);
    flood.position.set(12, 22, 10);
    this.scene.add(flood);

    // 1. Starlight Snack Stadium
    this.envBuild = buildBaseballEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.signageMesh);

    // 2. Blender baseball_bat.glb
    const batMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05 });
    this.batMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.02, 0.85, 10), batMat);
    this.scene.add(this.batMesh);
    void loadSingleGlbGeometry('/assets/baseball_bat.glb').then((g) => {
      if (!g) return;
      this.batMesh.geometry.dispose();
      this.batMesh.geometry = g;
    });

    // 3. Baseball + pulsing timing strike-zone ring at home plate!
    this.ballMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.08 });
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), this.ballMat);
    this.scene.add(this.ballMesh);

    this.timingRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.timingRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 28), this.timingRingMat);
    this.timingRing.position.set(0, 1.08, 0);
    this.scene.add(this.timingRing);

    // 4. Food Characters
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat);
    this.scene.add(this.heroBodyMesh);

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const byChar = new Map<CharacterId, number[]>();
    STADIUM_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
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

    // 5. Home Run stadium fireworks!
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#f97316'].map((h) => new THREE.Color(h));
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = pal[i % pal.length]!;
      pCols[i * 3] = c.r;
      pCols[i * 3 + 1] = c.g;
      pCols[i * 3 + 2] = c.b;
      this.particles.push({ x: 0, y: -20, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.34, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerHomeRunFireworks(): void {
    this.cheerTimer = 2.0;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      p.x = (Math.random() - 0.5) * 14;
      p.y = 9 + Math.random() * 4;
      p.z = -34;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.5 + Math.random() * 5.2;
      p.vz = Math.sin(ang) * spd * 0.5;
      p.life = 1.0 + Math.random() * 0.8;
    }
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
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

  public update(snap: BaseballSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }

    // Golden Fireball glowing sheen on Pitch 5 & fiery glint on Turbo Heaters!
    if (snap.isGoldenPitch) {
      this.ballMat.color.set('#facc15');
      this.ballMat.emissive.set('#f59e0b');
      this.ballMat.emissiveIntensity = 0.65;
    } else if (snap.pitchKind === 'turbo_heater' && snap.phase === 'pitching') {
      this.ballMat.color.set('#fef2f2');
      this.ballMat.emissive.set('#ef4444');
      this.ballMat.emissiveIntensity = 0.45;
    } else {
      this.ballMat.color.set('#f8fafc');
      this.ballMat.emissive.set('#000000');
      this.ballMat.emissiveIntensity = 0;
    }
    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);

    // Timing ring pulses & turns bright emerald right inside the tightened Home Run sweet spot!
    this.timingRing.visible = snap.phase === 'pitching' || snap.phase === 'windup';
    if (this.timingRing.visible) {
      const dist = Math.abs(snap.ballPos.z - BASEBALL_CONSTANTS.PLATE_Z);
      const scale = snap.phase === 'pitching' ? Math.max(0.65, 1.9 - snap.pitchProgress * 1.15) : 1.5;
      this.timingRing.scale.setScalar(scale);
      this.timingRingMat.color.set(
        snap.phase === 'pitching' && dist <= 0.65 ? '#4ade80' : snap.isGoldenPitch ? '#facc15' : '#38bdf8',
      );
    }

    // Batter hero step-up walk animation during batter_ready -> batting stance!
    const isSteppingUp = snap.phase === 'batter_ready';
    const walkT = isSteppingUp ? 1 - Math.pow(1 - snap.readyAnimProgress, 3) : 1;
    const batterX = -2.45 + (-0.92 - -2.45) * walkT;
    const batterZ = 1.45 + (0.15 - 1.45) * walkT;
    const batterY =
      0.04 +
      (isSteppingUp
        ? walkT < 0.99
          ? Math.abs(Math.sin(snap.readyAnimProgress * Math.PI * 5)) * 0.075
          : Math.abs(Math.sin(this.clock * 4.5)) * 0.025
        : 0);
    const batterYaw = Math.PI * 0.34 + (Math.PI * 0.62 - Math.PI * 0.34) * walkT;

    const reaction: CharacterReaction =
      snap.phase === 'game_over'
        ? 'strike'
        : snap.swingAnimTimer > 0
          ? 'baseball_swing'
          : isSteppingUp && walkT < 0.95
            ? 'standing_cheer'
            : 'baseball_ready';
    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: batterX,
        rootY: batterY,
        rootZ: batterZ,
        baseYaw: batterYaw,
        reaction,
        reactionTime: snap.swingAnimTimer > 0 ? 0.36 - snap.swingAnimTimer : this.clock,
        clock: this.clock,
        swingProgress: 0,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose);

    // Attach maple bat to batter's right hand
    this.batMesh.position.copy(this.heroPose.rightHandWorld);
    if (snap.swingAnimTimer > 0) {
      const u = 1 - snap.swingAnimTimer / 0.36;
      this.batMesh.rotation.set(Math.PI / 2, -0.8 + u * 3.1, 0);
    } else if (isSteppingUp && walkT >= 0.95) {
      // Confident practice bat waggle & plate tap while waiting to tap ready
      this.batMesh.rotation.set(
        0.55 + Math.sin(this.clock * 7.0) * 0.32,
        Math.sin(this.clock * 3.5) * 0.28,
        0.45,
      );
    } else {
      this.batMesh.rotation.set(0.35 + Math.sin(this.clock * 5.2) * 0.12, 0, 0.55);
    }

    // 3D Golden Crown
    const showCrown = Boolean(this.leaderPlayerId && active?.playerId === this.leaderPlayerId);
    this.heroCrownMesh.visible = showCrown;
    if (showCrown) {
      const anchor = getCharacterAnchor(this.activeHeroCharId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * this.heroPose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(this.heroPose.bodyQuat);
      this.heroCrownMesh.position.copy(this.heroPose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.heroCrownMesh.quaternion.copy(this.heroPose.bodyQuat).multiply(this.tmpQuat);
    }

    // Pitcher & cheering food spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    STADIUM_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      const npcReact: CharacterReaction = n.isPitcher
        ? snap.phase === 'windup'
          ? 'dart_aim'
          : snap.phase === 'pitching'
            ? 'dart_throw'
            : 'standing_cheer'
        : excited
          ? 'seated_cheer'
          : 'seated_idle';
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: npcReact,
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: n.seed,
        },
        pose,
      );
      this.writeShared(1 + idx, pose);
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

    // Fireworks update
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 4.8 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          this.particlePositions[i * 3] = p.x;
          this.particlePositions[i * 3 + 1] = p.y;
          this.particlePositions[i * 3 + 2] = p.z;
        } else {
          this.particlePositions[i * 3 + 1] = -20;
        }
      }
      this.particlesPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.particlesActive = false;
        this.particlesPoints.visible = false;
      }
    }

    // Dynamic batter step-up cam -> broadcast cam -> soaring home run follow cam!
    if (snap.phase === 'batter_ready') {
      this.camTargetPos.set(-0.35, 1.85, 3.65);
      this.camTargetLook.set(-0.75, 0.95, 0.0);
    } else if (snap.phase === 'ball_flight') {
      this.camTargetPos.set(snap.ballPos.x * 0.25 + 1.4, 4.2 + snap.ballPos.y * 0.22, 4.2);
      this.camTargetLook.set(snap.ballPos.x, Math.max(1.5, snap.ballPos.y), snap.ballPos.z);
    } else {
      this.camTargetPos.set(0.65, 2.25, 4.85);
      this.camTargetLook.set(0, 1.35, -14.5);
    }
    const lr = Math.min(1, dt * 5);
    this.camera.position.lerp(this.camTargetPos, lr);
    this.camCurrentLook.lerp(this.camTargetLook, lr);
    this.camera.lookAt(this.camCurrentLook);

    this.renderer.render(this.scene, this.camera);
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
