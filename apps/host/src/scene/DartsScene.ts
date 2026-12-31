import * as THREE from 'three';
import { DARTBOARD_SECTORS, DARTS_CONSTANTS, type DartsSnapshot } from '@airsports/game-core';
import {
  type CharacterId,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import {
  CharacterAssetCache,
  loadSingleGlbGeometry,
} from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { buildDartsPubEnvironment } from './dartsEnvironment.js';
import type { RenderTelemetry } from './BowlingScene.js';

interface PubNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  idle: CharacterReaction;
  cheer: CharacterReaction;
  seed: number;
}

// 7 living food NPCs hanging out at the bar stools, booths & cheering the thrower!
const PUB_NPCS: readonly PubNpcSpec[] = [
  { characterId: 'burger', x: -2.20, y: 0, z: -1.45, yaw: 1.15, idle: 'seated_idle', cheer: 'seated_cheer', seed: 0.4 },
  { characterId: 'nigiri', x: -2.20, y: 0, z: -0.45, yaw: 1.25, idle: 'seated_idle', cheer: 'seated_cheer', seed: 1.3 },
  { characterId: 'onigiri', x: -2.20, y: 0, z: 0.55, yaw: 1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.1 },
  { characterId: 'gyoza', x: 3.00, y: 0, z: -1.45, yaw: -1.42, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.9 },
  { characterId: 'hotdog', x: 3.00, y: 0, z: -0.95, yaw: -1.58, idle: 'seated_idle', cheer: 'seated_cheer', seed: 3.7 },
  { characterId: 'carrot', x: 3.00, y: 0, z: 0.35, yaw: -1.65, idle: 'seated_idle', cheer: 'seated_cheer', seed: 4.5 },
  { characterId: 'broccoli', x: -1.35, y: 0, z: -1.25, yaw: 0.55, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 5.2 },
];

const TOTAL_PUB_CHARS = 1 + PUB_NPCS.length; // 8 total
const MAX_DART_INSTANCES = 6; // 1 flying + up to 3 stuck + spare
const PARTICLE_COUNT = 100;
const TURN_INTRO_DURATION_S = 1.25;

/**
 * Generates a crisp 512x512 transparent regulation dartboard number ring texture
 * (20 upright bold white-silver sector numbers aligned 1:1 with `DARTBOARD_SECTORS`).
 */
function createDartboardNumbersTexture(): THREE.CanvasTexture {
  const size = 512;
  const half = size / 2;
  const boardHalfM = 0.228;
  const pxPerM = half / boardHalfM;
  const ringRPx = 0.1975 * pxPerM;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Subtle classic steel number ring wire
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(half, half, ringRPx, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = '900 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  for (let i = 0; i < DARTBOARD_SECTORS.length; i++) {
    const label = String(DARTBOARD_SECTORS[i]!);
    const rad = (i * 18 * Math.PI) / 180;
    const x = half + Math.sin(rad) * ringRPx;
    const y = half - Math.cos(rad) * ringRPx;

    ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.lineWidth = 5;
    ctx.strokeText(label, x, y);

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, x, y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Camera framing presets for turn showcase, aiming zoom, impact stick, and reaction dezoom
const INTRO_CAM_POS = new THREE.Vector3(0.26, 1.36, 2.35);
const INTRO_CAM_LOOK = new THREE.Vector3(-0.20, 1.16, -1.35);
const INTRO_CAM_FOV = 52;

const REACTION_CAM_POS = new THREE.Vector3(0.36, 1.28, 2.45);
const REACTION_CAM_LOOK = new THREE.Vector3(-0.32, 0.96, -0.15);
const REACTION_CAM_FOV = 52;

const IMPACT_CAM_POS = new THREE.Vector3(0.0, DARTS_CONSTANTS.BULL_Y + 0.04, DARTS_CONSTANTS.BOARD_Z + 1.05);
const IMPACT_CAM_LOOK = new THREE.Vector3(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z);
const IMPACT_CAM_FOV = 46;

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

/**
 * Stylized 3D Darts Renderer set inside "The Golden Pretzel" Snack Pub & Lounge.
 * Uses the shared WebGLRenderer & CharacterAssetCache, stays well under 35 draw calls.
 */
export class DartsScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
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

  private dartboardMesh: THREE.Mesh;
  private dartsInstanced: THREE.InstancedMesh;
  private aimReticle: THREE.Group;
  private aimReticleRingMat: THREE.MeshBasicMaterial;
  private aimReticleFillMat: THREE.MeshBasicMaterial;
  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: BurstParticle[] = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private heroReaction: CharacterReaction = 'dart_aim';
  private heroReactionTime = 0;
  private heroCurrentYaw = Math.PI * 0.84;
  private prevPhase: DartsSnapshot['phase'] = 'aiming';
  private phaseElapsed = 0;
  private turnIntroTimer = TURN_INTRO_DURATION_S;
  private lastTurnKey = '';

  private camTargetPos = INTRO_CAM_POS.clone();
  private camTargetLook = INTRO_CAM_LOOK.clone();
  private camCurrentLook = INTRO_CAM_LOOK.clone();
  private camTargetFov = INTRO_CAM_FOV;
  private cameraMode: RenderTelemetry['cameraMode'] = 'reset';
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
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = PUB_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#23130c');
    this.scene.fog = new THREE.Fog('#23130c', 6.5, 16);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(INTRO_CAM_FOV, w / h, 0.1, 40);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    // Cozy warm pub lighting
    const hemi = new THREE.HemisphereLight('#fde68a', '#3b1d12', 1.35);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight('#fff7ed', 1.4);
    key.position.set(1.2, 3.8, 2.6);
    this.scene.add(key);
    const boardSpot = new THREE.PointLight('#fef3c7', 2.2, 5.5);
    boardSpot.position.set(0, DARTS_CONSTANTS.BULL_Y + 0.38, DARTS_CONSTANTS.BOARD_Z + 0.65);
    this.scene.add(boardSpot);
    const barGlow = new THREE.PointLight('#fb923c', 1.5, 6);
    barGlow.position.set(-3.4, 2.2, -0.5);
    this.scene.add(barGlow);

    // 1. Pub environment (3 draw calls!)
    const env = buildDartsPubEnvironment();
    this.scene.add(env.staticMesh, env.emissiveMesh, env.signageMesh);
    this.disposables.push(...env.disposables);

    // 2. Regulation Dartboard (fallback disc swapped immediately when dartboard.glb finishes)
    const fallbackBoardGeo = new THREE.CylinderGeometry(
      DARTS_CONSTANTS.BOARD_RADIUS,
      DARTS_CONSTANTS.BOARD_RADIUS,
      0.04,
      32,
    );
    fallbackBoardGeo.rotateX(Math.PI / 2);
    const boardMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.15,
    });
    // Temporarily seed neutral colors on fallback until GLB loads
    const fCount = fallbackBoardGeo.getAttribute('position').count;
    fallbackBoardGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(fCount * 3).fill(0.18), 3),
    );
    this.dartboardMesh = new THREE.Mesh(fallbackBoardGeo, boardMat);
    this.dartboardMesh.position.set(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z);
    this.scene.add(this.dartboardMesh);

    // 2b. Crisp Regulation Number Ring Overlay (20..5 clockwise around surround)
    const numTex = createDartboardNumbersTexture();
    const numGeo = new THREE.PlaneGeometry(0.456, 0.456);
    const numMat = new THREE.MeshBasicMaterial({
      map: numTex,
      transparent: true,
      depthWrite: false,
    });
    const numbersMesh = new THREE.Mesh(numGeo, numMat);
    numbersMesh.position.set(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z + 0.004);
    this.scene.add(numbersMesh);
    this.disposables.push(numGeo, numMat, numTex);

    // 3. Instanced themed darts (1 draw call!)
    const fallbackDartGeo = new THREE.ConeGeometry(0.012, 0.16, 10);
    fallbackDartGeo.rotateX(-Math.PI / 2);
    const dc = fallbackDartGeo.getAttribute('position').count;
    fallbackDartGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(dc * 3).fill(0.95), 3),
    );
    const dartMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.4,
    });
    this.dartsInstanced = new THREE.InstancedMesh(fallbackDartGeo, dartMat, MAX_DART_INSTANCES);
    this.dartsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dartsInstanced.frustumCulled = false;
    this.scene.add(this.dartsInstanced);

    // Load Blender dartboard.glb & dart.glb asynchronously
    void loadSingleGlbGeometry('/assets/dartboard.glb').then((g) => {
      if (!g) return;
      const old = this.dartboardMesh.geometry;
      this.dartboardMesh.geometry = g;
      old.dispose();
    });
    void loadSingleGlbGeometry('/assets/dart.glb').then((g) => {
      if (!g) return;
      const old = this.dartsInstanced.geometry;
      this.dartsInstanced.geometry = g;
      old.dispose();
    });

    // 4. Wider Imprecise Aiming Zone Reticle (no pinpoint dot!)
    this.aimReticle = new THREE.Group();
    const retGeo = new THREE.RingGeometry(0.034, 0.039, 36);
    this.aimReticleRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const retRing = new THREE.Mesh(retGeo, this.aimReticleRingMat);
    const fillGeo = new THREE.CircleGeometry(0.034, 36);
    this.aimReticleFillMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const retFill = new THREE.Mesh(fillGeo, this.aimReticleFillMat);
    this.aimReticle.add(retFill, retRing);
    this.aimReticle.position.set(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z + 0.012);
    this.scene.add(this.aimReticle);
    this.disposables.push(retGeo, this.aimReticleRingMat, fillGeo, this.aimReticleFillMat);

    // 5. Food Characters (hero + 7 living pub NPCs) + shared instanced limbs & eyes
    const geos = this.charCache.getGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.05,
    });

    this.heroBodyMesh = new THREE.Mesh(geos.pizza, this.foodMat);
    this.heroBodyMesh.frustumCulled = false;
    this.scene.add(this.heroBodyMesh);

    const crownGeo = createGoldenCrownGeometry();
    const crownMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.58,
    });
    this.heroCrownMesh = new THREE.Mesh(crownGeo, crownMat);
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const slotsByChar = new Map<CharacterId, number[]>();
    PUB_NPCS.forEach((npc, idx) => {
      const arr = slotsByChar.get(npc.characterId) ?? [];
      arr.push(idx);
      slotsByChar.set(npc.characterId, arr);
    });
    for (const [cid, slots] of slotsByChar.entries()) {
      const im = new THREE.InstancedMesh(geos[cid], this.foodMat, slots.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }

    this.unsubChars = this.charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
      const grp = this.npcBodyGroups.get(cid);
      if (grp) grp.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.46,
      metalness: 0.08,
    });
    this.sharedLimbs = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 12),
      limbMat,
      TOTAL_PUB_CHARS * 8,
    );
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);

    this.sharedExtremities = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 12, 10),
      limbMat,
      TOTAL_PUB_CHARS * 4,
    );
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);

    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_PUB_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 6. Confetti particles
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const palette = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#a78bfa'].map(
      (h) => new THREE.Color(h),
    );
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = palette[i % palette.length]!;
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
      new THREE.PointsMaterial({ size: 0.045, vertexColors: true, transparent: true, opacity: 0.92 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerHitReaction(isBig: boolean, isMiss: boolean): void {
    this.heroReactionTime = 0;
    if (isBig) {
      this.heroReaction = 'strike';
      this.cheerTimer = 2.4;
      this.spawnBurst(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z + 0.14, true);
    } else if (isMiss) {
      this.heroReaction = 'gutter';
    } else {
      this.heroReaction = 'open';
    }
  }

  private spawnBurst(x: number, y: number, z: number, big: boolean): void {
    this.particlesActive = true;
    this.particlesPoints.visible = true;
    const count = big ? PARTICLE_COUNT : 50;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      if (i < count) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (big ? 1.3 : 0.8) + Math.random() * 1.4;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = Math.cos(ang) * spd;
        p.vy = 0.8 + Math.random() * 1.5;
        p.vz = Math.abs(Math.sin(ang)) * spd * 0.4;
        p.life = 1.0 + Math.random() * 0.5;
      } else {
        p.life = 0;
        p.y = -10;
      }
    }
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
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

  public update(snap: DartsSnapshot, dt: number, inBriefing = false): void {
    this.clock += dt;
    this.heroReactionTime += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    const theme = getThemeColorById(active?.themeColor ?? 'sky');
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }

    if (snap.phase !== this.prevPhase) {
      this.phaseElapsed = 0;
      if (snap.phase === 'flying') {
        this.heroReaction = 'dart_throw';
        this.heroReactionTime = 0;
      } else if (snap.phase === 'aiming') {
        this.heroReaction = 'dart_aim';
        this.heroReactionTime = 0;
      }
      this.prevPhase = snap.phase;
    } else {
      this.phaseElapsed += dt;
    }

    // Trigger wide turn-intro showcase on match start (post-briefing) and every turn rotation
    if (inBriefing) {
      this.turnIntroTimer = TURN_INTRO_DURATION_S;
      this.lastTurnKey = '';
    } else if (snap.phase === 'aiming' && snap.stuckDarts.length === 0) {
      const turnKey = `${snap.round}:${snap.activePlayerIndex}`;
      if (turnKey !== this.lastTurnKey) {
        this.lastTurnKey = turnKey;
        this.turnIntroTimer = TURN_INTRO_DURATION_S;
      }
    }

    if (!inBriefing && snap.phase === 'aiming' && this.turnIntroTimer > 0) {
      // Never block an eager player from aiming/throwing immediately
      if (snap.isHolding || Math.hypot(snap.aimX, snap.aimY) > 0.04) {
        this.turnIntroTimer = 0;
      } else {
        this.turnIntroTimer = Math.max(0, this.turnIntroTimer - dt);
      }
    }

    const isIntroActive = inBriefing || (snap.phase === 'aiming' && this.turnIntroTimer > 0);
    const hasEmotionalReaction = this.heroReaction === 'strike' || this.heroReaction === 'gutter';
    const isReactionDezoom =
      snap.phase === 'game_over' ||
      (snap.phase === 'turn_end' && this.phaseElapsed >= 0.25) ||
      (snap.phase === 'impact' && hasEmotionalReaction && this.phaseElapsed >= 0.30);

    // Hero food character standing left of the oche so camera sees board AND thrower clearly!
    const targetHeroYaw = isReactionDezoom ? 0.35 : Math.PI * 0.84;
    this.heroCurrentYaw += (targetHeroYaw - this.heroCurrentYaw) * Math.min(1, dt * 10);
    const reaction: CharacterReaction =
      snap.phase === 'game_over' ? 'strike' : this.heroReaction;

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: -0.68,
        rootY: 0,
        rootZ: 0.35,
        baseYaw: this.heroCurrentYaw,
        reaction,
        reactionTime: this.heroReactionTime,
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

    // 3D Golden Crown if active player is #1 leader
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

    // Living pub NPCs
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    for (let i = 0; i < PUB_NPCS.length; i++) {
      const n = PUB_NPCS[i]!;
      const pose = this.npcPoses[i]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? n.cheer : n.idle,
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: n.seed,
        },
        pose,
      );
      this.writeShared(1 + i, pose);
    }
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

    // Update instanced darts (stuck + flying + held-in-hand)
    let dartSlot = 0;
    const hideFrom = (start: number) => {
      for (let i = start; i < MAX_DART_INSTANCES; i++) {
        this.tmpMat.makeScale(0.0001, 0.0001, 0.0001);
        this.dartsInstanced.setMatrixAt(i, this.tmpMat);
      }
    };

    for (const sd of snap.stuckDarts) {
      if (dartSlot >= MAX_DART_INSTANCES) break;
      this.tmpPos.set(sd.x, DARTS_CONSTANTS.BULL_Y + sd.y, DARTS_CONSTANTS.BOARD_Z + 0.002);
      this.tmpEuler.set(-0.08, 0, (sd.id % 3 - 1) * 0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1, 1, 1);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.dartsInstanced.setMatrixAt(dartSlot, this.tmpMat);
      this.tmpColor.set(getThemeColorById(sd.themeColor).hex);
      this.dartsInstanced.setColorAt(dartSlot, this.tmpColor);
      dartSlot++;
    }

    if (snap.flyingDart && dartSlot < MAX_DART_INSTANCES) {
      const fd = snap.flyingDart;
      this.tmpPos.set(fd.x, fd.y, fd.z);
      this.tmpEuler.set(fd.pitchRad, 0, fd.progress * Math.PI * 2);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1.05, 1.05, 1.05);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.dartsInstanced.setMatrixAt(dartSlot, this.tmpMat);
      this.tmpColor.set(getThemeColorById(fd.themeColor).hex);
      this.dartsInstanced.setColorAt(dartSlot, this.tmpColor);
      dartSlot++;
    } else if (snap.phase === 'aiming' && dartSlot < MAX_DART_INSTANCES) {
      // Show active dart held in the food character's right hand!
      this.tmpPos.copy(this.heroPose.rightHandWorld).add(new THREE.Vector3(0.02, 0.01, -0.06));
      this.tmpEuler.set(0.08, 0.14, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1.1, 1.1, 1.1);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.dartsInstanced.setMatrixAt(dartSlot, this.tmpMat);
      this.tmpColor.set(theme.hex);
      this.dartsInstanced.setColorAt(dartSlot, this.tmpColor);
      dartSlot++;
    }
    hideFrom(dartSlot);
    this.dartsInstanced.instanceMatrix.needsUpdate = true;
    if (this.dartsInstanced.instanceColor) {
      this.dartsInstanced.instanceColor.needsUpdate = true;
    }

    // Glowing aiming zone reticle (hidden during wide turn-intro showcase)
    const showReticle = snap.phase === 'aiming' && !inBriefing && this.turnIntroTimer <= 0.15;
    this.aimReticle.visible = showReticle;
    if (showReticle) {
      const pulse = 1 + Math.sin(this.clock * 7.5) * 0.045;
      const spreadScale = (snap.spreadRadius / 0.039) * pulse;
      this.aimReticle.position.set(
        snap.aimX,
        DARTS_CONSTANTS.BULL_Y + snap.aimY,
        DARTS_CONSTANTS.BOARD_Z + 0.012,
      );
      this.aimReticle.scale.setScalar(spreadScale);
      this.aimReticleRingMat.color.set(theme.hex);
      this.aimReticleFillMat.color.set(theme.hex);
    }

    // Confetti particles
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 4.2 * dt;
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

    // Dynamic pub broadcast camera: turn-intro wide -> zoomed aim -> impact stick -> reaction dezoom
    let lerpSpeed = 6;
    if (isIntroActive) {
      this.cameraMode = 'reset';
      this.camTargetPos.copy(INTRO_CAM_POS);
      this.camTargetLook.copy(INTRO_CAM_LOOK);
      this.camTargetFov = INTRO_CAM_FOV;
      lerpSpeed = 5.5;
    } else if (snap.phase === 'aiming') {
      this.cameraMode = 'aiming';
      this.camTargetPos.set(
        0.06 + snap.aimX * 0.28,
        DARTS_CONSTANTS.BULL_Y - 0.01 + snap.aimY * 0.22,
        snap.isHolding ? -0.82 : -0.58,
      );
      this.camTargetLook.set(
        snap.aimX * 0.42,
        DARTS_CONSTANTS.BULL_Y + snap.aimY * 0.32 - 0.015,
        DARTS_CONSTANTS.BOARD_Z,
      );
      this.camTargetFov = snap.isHolding ? 39 : 42;
      lerpSpeed = 4.8;
    } else if (snap.phase === 'flying') {
      this.cameraMode = 'follow';
      this.camTargetPos.set(0.04, DARTS_CONSTANTS.BULL_Y + 0.05, -0.95);
      this.camTargetLook.set(0, DARTS_CONSTANTS.BULL_Y, DARTS_CONSTANTS.BOARD_Z);
      this.camTargetFov = 44;
      lerpSpeed = 6.5;
    } else if (isReactionDezoom) {
      this.cameraMode = 'celebration';
      this.camTargetPos.copy(REACTION_CAM_POS);
      this.camTargetLook.copy(REACTION_CAM_LOOK);
      this.camTargetFov = REACTION_CAM_FOV;
      lerpSpeed = 5.5;
    } else {
      this.cameraMode = 'impact';
      this.camTargetPos.copy(IMPACT_CAM_POS);
      this.camTargetLook.copy(IMPACT_CAM_LOOK);
      this.camTargetFov = IMPACT_CAM_FOV;
      lerpSpeed = 6.5;
    }
    const lerp = Math.min(1, dt * lerpSpeed);
    this.camera.position.lerp(this.camTargetPos, lerp);
    this.camCurrentLook.lerp(this.camTargetLook, lerp);
    this.camera.lookAt(this.camCurrentLook);
    if (Math.abs(this.camera.fov - this.camTargetFov) > 0.02) {
      this.camera.fov += (this.camTargetFov - this.camera.fov) * lerp;
      this.camera.updateProjectionMatrix();
    }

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
      cameraMode: this.cameraMode,
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

export { getCharacterById };
