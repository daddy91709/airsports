import * as THREE from 'three';
import { CURLING_CONSTANTS, type CurlingSnapshot } from '@airsports/game-core';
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
import { buildCurlingEnvironment } from './curlingEnvironment.js';

interface RinkNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const RINK_NPCS: readonly RinkNpcSpec[] = [
  { characterId: 'burger', x: -3.55, y: 0.66, z: -6.8, yaw: 1.48, seed: 0.4 },
  { characterId: 'nigiri', x: -3.55, y: 0.66, z: -4.2, yaw: 1.52, seed: 1.3 },
  { characterId: 'gyoza', x: -3.55, y: 0.66, z: -1.4, yaw: 1.58, seed: 2.1 },
  { characterId: 'carrot', x: 3.55, y: 0.66, z: -6.8, yaw: -1.48, seed: 3.0 },
  { characterId: 'hotdog', x: 3.55, y: 0.66, z: -4.2, yaw: -1.52, seed: 3.9 },
  { characterId: 'onigiri', x: 3.55, y: 0.66, z: -1.4, yaw: -1.58, seed: 4.8 },
];

const TOTAL_CHARS = 2 + RINK_NPCS.length; // Thrower/Skater + Teammate Sweeper + 6 NPCs
const MAX_STONES = 12;
const PARTICLE_COUNT = 72;

/**
 * Stylized 3D Curling scene set in "Alpine Cozy Ice Hall".
 * Uses Blender `curling_stone.glb` (instanced per color) & `curling_broom.glb`,
 * frosty sweeping sparkles, cheering chalet food NPCs, and < 26 draw calls!
 */
export class CurlingScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildCurlingEnvironment>;

  private stoneGeo: THREE.BufferGeometry;
  private stoneMeshes: THREE.InstancedMesh;
  private previewStone: THREE.Mesh;
  private previewStoneMat: THREE.MeshStandardMaterial;
  private broomMesh: THREE.Mesh;
  private aimLine: THREE.Line;
  private aimPositions: Float32Array;

  private foodMat: THREE.MeshStandardMaterial;
  private heroBodyMesh: THREE.Mesh;
  private sweeperBodyMesh: THREE.Mesh;
  private heroCrownMesh: THREE.Mesh;
  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private heroPose: CharacterFrameOutput;
  private sweeperPose: CharacterFrameOutput;
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private prevPhase: CurlingSnapshot['phase'] = 'aiming';
  private skaterPos = new THREE.Vector3(0, 0, CURLING_CONSTANTS.HACK_Z + 0.58);
  private skaterAimRad = 0;
  private skaterReleased = false;
  private sweeperPos = new THREE.Vector3(1.18, 0, 2.2);
  private camCurrentLook = new THREE.Vector3(0, 0.35, -1.8);
  private camTargetPos = new THREE.Vector3(0, 2.22, 11.95);
  private camTargetLook = new THREE.Vector3(0, 0.35, -1.8);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpColor = new THREE.Color();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.sweeperPose = this.poseSolver.createOutput();
    this.npcPoses = RINK_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bae6fd');
    this.scene.fog = new THREE.Fog('#e0f2fe', 26, 62);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camCurrentLook);

    this.scene.add(new THREE.HemisphereLight('#f0f9ff', '#78350f', 1.35));
    const lamp = new THREE.DirectionalLight('#fef9c3', 1.5);
    lamp.position.set(4, 12, 8);
    this.scene.add(lamp);

    // 1. Alpine Cozy Ice Hall
    this.envBuild = buildCurlingEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.iceMesh);

    // 2. Granite Stones (Blender curling_stone.glb, instanced with per-stone player handle tint!)
    this.stoneGeo = new THREE.CylinderGeometry(0.21, 0.22, 0.14, 16);
    this.stoneGeo.translate(0, 0.07, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.16 });
    this.stoneMeshes = new THREE.InstancedMesh(this.stoneGeo, stoneMat, MAX_STONES);
    this.stoneMeshes.frustumCulled = false;
    this.scene.add(this.stoneMeshes);

    this.previewStoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.16 });
    this.previewStone = new THREE.Mesh(this.stoneGeo, this.previewStoneMat);
    this.scene.add(this.previewStone);

    void loadSingleGlbGeometry('/assets/curling_stone.glb').then((g) => {
      if (!g) return;
      this.stoneGeo.dispose();
      this.stoneGeo = g;
      this.stoneMeshes.geometry = g;
      this.previewStone.geometry = g;
    });

    // 3. Curling Broom (Blender curling_broom.glb)
    const broomMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12 });
    this.broomMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 8), broomMat);
    this.broomMesh.visible = false;
    this.scene.add(this.broomMesh);
    void loadSingleGlbGeometry('/assets/curling_broom.glb').then((g) => {
      if (!g) return;
      this.broomMesh.geometry.dispose();
      this.broomMesh.geometry = g;
    });

    // 4. Curved trajectory aim line showing curl spin!
    this.aimPositions = new Float32Array(20 * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimPositions, 3));
    this.aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.85 }),
    );
    this.aimLine.frustumCulled = false;
    this.scene.add(this.aimLine);

    // 5. Food Characters (Thrower/Skater + Matching Teammate Sweeper + Spectators)
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat);
    this.sweeperBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat);
    this.scene.add(this.heroBodyMesh, this.sweeperBodyMesh);

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const byChar = new Map<CharacterId, number[]>();
    RINK_NPCS.forEach((n, idx) => {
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
      if (this.activeHeroCharId === cid) {
        this.heroBodyMesh.geometry = geo;
        this.sweeperBodyMesh.geometry = geo;
      }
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

    // 6. Frosty ice-sweep sparkles!
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#ffffff', '#bae6fd', '#38bdf8', '#e0f2fe'].map((h) => new THREE.Color(h));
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
      new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, opacity: 0.92 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerIceSparkles(x: number, z: number): void {
    for (let i = 0; i < 24; i++) {
      const p = this.particles[Math.floor(Math.random() * PARTICLE_COUNT)]!;
      const ang = Math.random() * Math.PI * 2;
      p.x = x + (Math.random() - 0.5) * 0.35;
      p.y = 0.08;
      p.z = z - 0.35 + (Math.random() - 0.5) * 0.25;
      p.vx = Math.cos(ang) * 1.1;
      p.vy = 0.9 + Math.random() * 1.4;
      p.vz = Math.sin(ang) * 1.1;
      p.life = 0.35 + Math.random() * 0.3;
    }
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public triggerCheer(): void {
    this.cheerTimer = 1.6;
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

  public update(snap: CurlingSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      const geo = this.charCache.getGeometry(desiredChar);
      this.heroBodyMesh.geometry = geo;
      this.sweeperBodyMesh.geometry = geo;
    }

    // Active stones instanced rendering
    let count = 0;
    let activeStone = null;
    for (const st of snap.stones) {
      if (!st.active || count >= MAX_STONES) continue;
      if (st.id === snap.activeStoneId) activeStone = st;
      this.tmpPos.set(st.x, 0.01, st.z);
      this.tmpEuler.set(0, st.rotY, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.stoneMeshes.setMatrixAt(count, this.tmpMat);
      this.tmpColor.set(getThemeColorById(st.themeColor).hex);
      this.stoneMeshes.setColorAt(count, this.tmpColor);
      count++;
    }
    this.stoneMeshes.count = count;
    this.stoneMeshes.instanceMatrix.needsUpdate = true;
    if (this.stoneMeshes.instanceColor) this.stoneMeshes.instanceColor.needsUpdate = true;

    // Preview stone at hack when aiming
    this.previewStone.visible = snap.phase === 'aiming';
    if (this.previewStone.visible && active) {
      this.previewStone.position.set(0, 0.01, CURLING_CONSTANTS.HACK_Z);
      this.previewStoneMat.color.set(getThemeColorById(active.themeColor).hex);
    }

    if (snap.phase !== this.prevPhase) {
      if (snap.phase === 'aiming') {
        this.skaterPos.set(0, 0, CURLING_CONSTANTS.HACK_Z + 0.58);
        this.skaterReleased = false;
        this.sweeperPos.set(1.18, 0, 2.2);
      } else if (snap.phase === 'sliding') {
        this.skaterAimRad = snap.aimAngleRad;
        this.skaterReleased = false;
      }
      this.prevPhase = snap.phase;
    }

    // 1. Thrower / Skater (slot 0) — seen from behind crouching & gliding forward to release stone!
    let skaterYaw = Math.PI - snap.aimAngleRad;
    let skaterReact: CharacterReaction = 'curling_slide';
    if (snap.phase === 'aiming') {
      this.skaterPos.set(0, 0, CURLING_CONSTANTS.HACK_Z + 0.58);
      skaterYaw = Math.PI - snap.aimAngleRad;
      skaterReact = 'curling_slide';
    } else if (snap.phase === 'sliding' && activeStone) {
      skaterYaw = Math.PI - this.skaterAimRad;
      if (activeStone.z > 4.4 && !this.skaterReleased) {
        this.skaterPos.x += (activeStone.x - this.skaterPos.x) * Math.min(1, dt * 16);
        this.skaterPos.z += (activeStone.z + 0.58 - this.skaterPos.z) * Math.min(1, dt * 16);
      } else {
        this.skaterReleased = true;
        this.skaterPos.z += (3.4 - this.skaterPos.z) * Math.min(1, dt * 2.4);
      }
      skaterReact = 'curling_slide';
    } else if (snap.phase === 'game_over') {
      skaterYaw = 0.2;
      skaterReact = 'strike';
    } else {
      skaterYaw = Math.PI;
      skaterReact = 'standing_cheer';
    }

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: this.skaterPos.x,
        rootY: 0,
        rootZ: this.skaterPos.z,
        baseYaw: skaterYaw,
        reaction: skaterReact,
        reactionTime: this.clock,
        clock: this.clock,
        swingProgress: snap.phase === 'sliding' && this.skaterReleased ? 0.15 : snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose);

    // 2. Matching Teammate Sweeper (slot 1) — waits down-ice, then scrubs vigorously ahead of the stone!
    let sweeperYaw = -Math.PI * 0.55;
    let sweeperReact: CharacterReaction = 'watching';
    if (snap.phase === 'aiming') {
      this.sweeperPos.lerp(this.tmpPos.set(1.18, 0, 2.2), Math.min(1, dt * 8));
      sweeperYaw = -Math.PI * 0.55;
      sweeperReact = 'watching';
    } else if (snap.phase === 'sliding' && activeStone) {
      const targetSwX = activeStone.x + 0.64;
      const targetSwZ = Math.min(2.6, activeStone.z - 0.12);
      this.sweeperPos.x += (targetSwX - this.sweeperPos.x) * Math.min(1, dt * 8.5);
      this.sweeperPos.z += (targetSwZ - this.sweeperPos.z) * Math.min(1, dt * 8.5);
      sweeperYaw = -Math.PI * 0.62;
      sweeperReact = activeStone.z < 4.8 ? 'curling_sweep' : 'watching';
    } else if (snap.phase === 'game_over') {
      sweeperYaw = 0;
      sweeperReact = 'strike';
    } else {
      sweeperYaw = -Math.PI * 0.3;
      sweeperReact = 'standing_cheer';
    }

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: this.sweeperPos.x,
        rootY: 0,
        rootZ: this.sweeperPos.z,
        baseYaw: sweeperYaw,
        reaction: sweeperReact,
        reactionTime: this.clock,
        clock: this.clock,
        swingProgress: 0,
        seedOffset: 1.7,
      },
      this.sweeperPose,
    );
    this.sweeperBodyMesh.position.copy(this.sweeperPose.bodyPos);
    this.sweeperBodyMesh.quaternion.copy(this.sweeperPose.bodyQuat);
    this.sweeperBodyMesh.scale.copy(this.sweeperPose.bodyScale);
    this.writeShared(1, this.sweeperPose);

    // Broom rests with waiting sweeper, then scrubs vigorously ahead of the sliding stone!
    if (snap.phase === 'sliding' && activeStone && activeStone.z < 4.8) {
      this.broomMesh.visible = true;
      const scrub =
        Math.sin(this.clock * (snap.sweepHeat > 0.1 ? 32 : 10)) *
        (snap.sweepHeat > 0.1 ? 0.28 : 0.08);
      this.broomMesh.position.set(activeStone.x + scrub, 0.02, activeStone.z - 0.52);
      this.broomMesh.rotation.set(0.32, 0, -0.45);
    } else if (snap.phase === 'aiming' || (snap.phase === 'sliding' && activeStone)) {
      this.broomMesh.visible = true;
      this.broomMesh.position.set(this.sweeperPos.x - 0.25, 0.06, this.sweeperPos.z - 0.25);
      this.broomMesh.rotation.set(0.18, 0.25, -0.22);
    } else {
      this.broomMesh.visible = false;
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

    // Aim trajectory preview line (shows curl curve!)
    this.aimLine.visible = snap.phase === 'aiming';
    if (this.aimLine.visible) {
      for (let i = 0; i < 20; i++) {
        const u = i / 19;
        const dist = u * 14.5;
        const x = Math.sin(snap.aimAngleRad) * dist + snap.curlSpin * u * u * 0.95;
        const z = CURLING_CONSTANTS.HACK_Z - Math.cos(snap.aimAngleRad) * dist;
        this.aimPositions[i * 3] = x;
        this.aimPositions[i * 3 + 1] = 0.04;
        this.aimPositions[i * 3 + 2] = z;
      }
      this.aimLine.geometry.attributes['position']!.needsUpdate = true;
    }

    // Cheering chalet food spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'end_summary' || snap.phase === 'game_over';
    RINK_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? 'seated_cheer' : 'seated_idle',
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

    // Sparkles update
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 4.5 * dt;
          p.x += p.vx * dt;
          p.y = Math.max(0.02, p.y + p.vy * dt);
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

    // Dynamic ice-sheet camera: frames behind-the-back skater + stone + House, glides during release & sweep!
    if (snap.phase === 'aiming') {
      this.camTargetPos.set(0, 2.22, 11.95);
      this.camTargetLook.set(0, 0.35, -1.8);
    } else if (snap.phase === 'sliding' && activeStone) {
      if (activeStone.z > 4.2) {
        this.camTargetPos.set(
          activeStone.x * 0.4 + 0.45,
          2.35,
          activeStone.z + 3.6,
        );
        this.camTargetLook.set(activeStone.x * 0.5, 0.25, activeStone.z - 4.5);
      } else {
        this.camTargetPos.set(
          activeStone.x * 0.45 + 1.15,
          2.85,
          Math.max(-2.6, activeStone.z + 4.3),
        );
        this.camTargetLook.set(
          activeStone.x * 0.5,
          0.2,
          Math.min(activeStone.z - 2.2, CURLING_CONSTANTS.HOUSE_Z),
        );
      }
    } else {
      this.camTargetPos.set(0, 5.2, -3.1);
      this.camTargetLook.set(0, 0.1, CURLING_CONSTANTS.HOUSE_Z);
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
