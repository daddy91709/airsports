import * as THREE from 'three';
import { FRISBEE_CONSTANTS, type FrisbeeSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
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
import { buildFrisbeeEnvironment } from './frisbeeEnvironment.js';

interface BeachNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const BEACH_NPCS: readonly BeachNpcSpec[] = [
  { characterId: 'burger', x: -3.8, y: 0.02, z: 0.8, yaw: 1.25, seed: 0.5 },
  { characterId: 'hotdog', x: -4.4, y: 0.02, z: -1.4, yaw: 1.55, seed: 1.4 },
  { characterId: 'nigiri', x: 3.8, y: 0.02, z: 0.8, yaw: -1.25, seed: 2.3 },
  { characterId: 'carrot', x: 4.4, y: 0.02, z: -1.4, yaw: -1.55, seed: 3.2 },
  { characterId: 'broccoli', x: -2.9, y: 0.02, z: 2.6, yaw: 0.9, seed: 4.1 },
  { characterId: 'gyoza', x: 2.9, y: 0.02, z: 2.6, yaw: -0.9, seed: 5.0 },
];

const PALM_SPOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-9.5, 0.25, -11.5],
  [9.8, 0.25, -12.0],
  [-12.5, 0.25, -14.2],
  [12.8, 0.25, -14.8],
];

const TOTAL_CHARS = 1 + BEACH_NPCS.length;
const PARTICLE_COUNT = 80;

/**
 * Stylized 3D Beach Frisbee scene set in "Tropical Sunset Beach Cove".
 * Reuses Blender `palm_tree.glb` + new `frisbee_disc.glb`, concentric floating target sandbar,
 * cheering food beachgoers, and < 26 draw calls!
 */
export class FrisbeeScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildFrisbeeEnvironment>;
  private palmInstanced: THREE.InstancedMesh;
  private targetGroup: THREE.Group;
  private discMesh: THREE.Mesh;
  private discMat: THREE.MeshStandardMaterial;
  private aimLine: THREE.Line;
  private aimPositions: Float32Array;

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
  private prevPhase: FrisbeeSnapshot['phase'] = 'aiming';
  private throwAnimTimer = 0;
  private camCurrentLook = new THREE.Vector3(0, 0.8, -14);
  private camTargetPos = new THREE.Vector3(0.5, 2.85, 5.2);
  private camTargetLook = new THREE.Vector3(0, 0.8, -14);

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
    this.npcPoses = BEACH_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.Fog('#7dd3fc', 32, 85);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 120);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camCurrentLook);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#0369a1', 1.35));
    const sun = new THREE.DirectionalLight('#fed7aa', 1.6);
    sun.position.set(8, 14, 6);
    this.scene.add(sun);

    // 1. Tropical Sunset Beach Cove
    this.envBuild = buildFrisbeeEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.oceanMesh);

    // 2. Instanced Tropical Palms (reusing Blender palm_tree.glb!)
    const palmMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    this.palmInstanced = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), palmMat, PALM_SPOTS.length);
    PALM_SPOTS.forEach(([px, py, pz], idx) => {
      this.tmpMat.compose(
        new THREE.Vector3(px, py, pz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, idx * 1.4, 0)),
        new THREE.Vector3(1.5, 1.5, 1.5),
      );
      this.palmInstanced.setMatrixAt(idx, this.tmpMat);
    });
    this.palmInstanced.instanceMatrix.needsUpdate = true;
    this.scene.add(this.palmInstanced);
    void loadSingleGlbGeometry('/assets/palm_tree.glb').then((g) => {
      if (!g) return;
      this.palmInstanced.geometry.dispose();
      this.palmInstanced.geometry = g;
    });

    // 3. Floating Concentric Beach Target Island (moves cleanly to each hole!)
    this.targetGroup = new THREE.Group();
    const sandIsland = new THREE.Mesh(
      new THREE.CylinderGeometry(FRISBEE_CONSTANTS.SAND_R, FRISBEE_CONSTANTS.SAND_R + 0.5, 0.35, 28),
      new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.8 }),
    );
    sandIsland.position.y = -0.1;
    const goldRing = new THREE.Mesh(
      new THREE.CylinderGeometry(FRISBEE_CONSTANTS.GOLD_R, FRISBEE_CONSTANTS.GOLD_R, 0.04, 28),
      new THREE.MeshBasicMaterial({ color: '#fb923c' }),
    );
    goldRing.position.y = 0.08;
    const bullRing = new THREE.Mesh(
      new THREE.CylinderGeometry(FRISBEE_CONSTANTS.BULLSEYE_R, FRISBEE_CONSTANTS.BULLSEYE_R, 0.06, 24),
      new THREE.MeshBasicMaterial({ color: '#f43f5e' }),
    );
    bullRing.position.y = 0.095;
    this.targetGroup.add(sandIsland, goldRing, bullRing);
    this.scene.add(this.targetGroup);

    // 4. Blender frisbee_disc.glb
    this.discMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', vertexColors: true, roughness: 0.25, metalness: 0.1 });
    this.discMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 18), this.discMat);
    this.scene.add(this.discMesh);
    void loadSingleGlbGeometry('/assets/frisbee_disc.glb').then((g) => {
      if (!g) return;
      this.discMesh.geometry.dispose();
      this.discMesh.geometry = g;
    });

    // 5. Curved glide preview line
    this.aimPositions = new Float32Array(20 * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimPositions, 3));
    this.aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.85 }),
    );
    this.scene.add(this.aimLine);

    // 6. Food Characters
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
    BEACH_NPCS.forEach((n, idx) => {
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

    // 7. Confetti / Splash particles
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#facc15', '#38bdf8', '#f43f5e', '#4ade80', '#ffffff'].map((h) => new THREE.Color(h));
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = pal[i % pal.length]!;
      pCols[i * 3] = c.r;
      pCols[i * 3 + 1] = c.g;
      pCols[i * 3 + 2] = c.b;
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.22, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerLandingEffect(x: number, z: number, celebrate: boolean): void {
    if (celebrate) this.cheerTimer = 1.6;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 3.5;
      p.x = x;
      p.y = 0.2;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.4 + Math.random() * 3.2;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.65 + Math.random() * 0.55;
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

  public update(snap: FrisbeeSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.throwAnimTimer > 0) this.throwAnimTimer = Math.max(0, this.throwAnimTimer - dt);

    if (snap.phase !== this.prevPhase) {
      if (snap.phase === 'gliding') this.throwAnimTimer = 0.45;
      this.prevPhase = snap.phase;
    }

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }

    this.targetGroup.position.set(snap.hole.targetX, 0, snap.hole.targetZ);
    if (active) this.discMat.color.set(getThemeColorById(active.themeColor).hex);

    // Hero food character at beach boardwalk tee
    const heroReact: CharacterReaction =
      snap.phase === 'game_over'
        ? 'strike'
        : this.throwAnimTimer > 0
          ? 'frisbee_throw'
          : 'frisbee_aim';
    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: -0.42,
        rootY: 0.1,
        rootZ: 0.35,
        baseYaw: Math.PI - snap.aimAngleRad,
        reaction: heroReact,
        reactionTime: this.throwAnimTimer > 0 ? 0.45 - this.throwAnimTimer : this.clock,
        clock: this.clock,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose);

    // Disc in hand while aiming, gliding smoothly with aerodynamic bank tilt in flight!
    if (snap.phase === 'aiming') {
      this.discMesh.position.copy(this.heroPose.rightHandWorld);
      this.discMesh.rotation.set(0, 0, -snap.tiltRad);
    } else {
      this.discMesh.position.set(snap.discPos.x, snap.discPos.y, snap.discPos.z);
      this.discMesh.rotation.set(0.06, snap.discRotY, -snap.discBankZ);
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

    // Glide curve preview line
    this.aimLine.visible = snap.phase === 'aiming';
    if (this.aimLine.visible) {
      for (let i = 0; i < 20; i++) {
        const u = i / 19;
        const dist = u * 12;
        this.aimPositions[i * 3] = Math.sin(snap.aimAngleRad) * dist + snap.tiltRad * u * u * 3.8;
        this.aimPositions[i * 3 + 1] = 1.25 + Math.sin(u * Math.PI) * 1.1;
        this.aimPositions[i * 3 + 2] = -Math.cos(snap.aimAngleRad) * dist;
      }
      this.aimLine.geometry.attributes['position']!.needsUpdate = true;
    }

    // Cheering beach food spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    BEACH_NPCS.forEach((n, idx) => {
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

    // Particles
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 5.8 * dt;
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

    // Dynamic tropical glide camera
    if (snap.phase === 'aiming') {
      this.camTargetPos.set(0.45, 2.85, 5.1);
      this.camTargetLook.set(snap.hole.targetX * 0.55, 0.75, snap.hole.targetZ * 0.75);
    } else if (snap.phase === 'gliding') {
      this.camTargetPos.set(snap.discPos.x * 0.55 + 1.4, Math.max(2.4, snap.discPos.y + 1.8), snap.discPos.z + 5.2);
      this.camTargetLook.set(snap.discPos.x, Math.max(0.5, snap.discPos.y), snap.discPos.z - 2.5);
    } else {
      this.camTargetPos.set(snap.hole.targetX + 2.2, 4.2, snap.hole.targetZ + 6.4);
      this.camTargetLook.set(snap.hole.targetX, 0.25, snap.hole.targetZ);
    }
    const lr = Math.min(1, dt * 4.5);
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
