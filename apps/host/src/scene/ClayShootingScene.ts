import * as THREE from 'three';
import {
  CLAYSHOOTING_CONSTANTS,
  type ClayShootingSnapshot,
  type ClayTrapId,
  clayAimToRay,
} from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createFoodBodyGeometry,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  type CharacterFrameOutput,
} from './characters.js';
import { buildClayShootingEnvironment } from './clayshootingEnvironment.js';

interface StandNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const STAND_NPCS: readonly StandNpcSpec[] = [
  { characterId: 'burger', x: -7.8, y: 0.45, z: -4.2, yaw: 1.42, seed: 0.2 },
  { characterId: 'nigiri', x: -7.8, y: 0.45, z: -2.5, yaw: 1.52, seed: 1.1 },
  { characterId: 'broccoli', x: -7.8, y: 0.45, z: -0.8, yaw: 1.64, seed: 2.0 },
  { characterId: 'carrot', x: 7.8, y: 0.45, z: -4.2, yaw: -1.42, seed: 2.9 },
  { characterId: 'gyoza', x: 7.8, y: 0.45, z: -2.5, yaw: -1.52, seed: 3.8 },
  { characterId: 'onigiri', x: 7.8, y: 0.45, z: -0.8, yaw: -1.64, seed: 4.7 },
];

const SHARD_COUNT = 64;
const TRAIL_SAMPLES = 10;

/**
 * Behind-the-back translucent POV Clay Pigeon Shooting Scene (< 28 draw calls):
 * - Depth-prepass ghost hero (`opacity = 0.36`, `renderOrder = 5`, eyes hidden) viewed from behind.
 * - Blender `sport_shotgun.glb` aimed straight along the exact shot ray with recoil + muzzle flash.
 * - 3 animated Blender `clay_launcher.glb` trap arms that kick on launch.
 * - 2 spinning Blender `clay_pigeon.glb` targets with smoke trails & terracotta/gold shatter burst.
 * - Crisp pinpoint reticle with hairline crosshair + center dot (NO spread ring!) showing live tremor.
 */
export class ClayShootingScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildClayShootingEnvironment>;

  private heroDepthMesh: THREE.Mesh;
  private heroBodyMesh: THREE.Mesh;
  private heroBodyMat: THREE.MeshStandardMaterial;
  private heroLimbs: THREE.InstancedMesh;
  private heroExtremities: THREE.InstancedMesh;
  private heroEyes: THREE.InstancedMesh;
  private heroCrownMesh: THREE.Mesh;
  private heroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;

  private shotgunMesh: THREE.Mesh;
  private muzzleFlash: THREE.Mesh;
  private recoilTimer = 0;

  private npcFoodMat: THREE.MeshStandardMaterial;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private npcLimbs: THREE.InstancedMesh;
  private npcExtremities: THREE.InstancedMesh;
  private npcEyes: THREE.InstancedMesh;

  private trapArms: Record<ClayTrapId, THREE.Mesh>;
  private clayMeshes: [THREE.Mesh, THREE.Mesh];
  private clayMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private clayTrails: [THREE.Line, THREE.Line];
  private trailHistories: [THREE.Vector3[], THREE.Vector3[]];
  private trailBuffers: [Float32Array, Float32Array];

  private reticleGroup: THREE.Group;
  private shardsPoints: THREE.Points;
  private shardPositions: Float32Array;
  private shardColors: Float32Array;
  private shards: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private shardsActive = false;

  private poseSolver = new CharacterPoseSolver();
  private heroPose: CharacterFrameOutput;
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private clock = 0;
  private cheerTimer = 0;
  private smoothAimX = 0;
  private smoothAimY = 0;
  private camPos = new THREE.Vector3(0, 1.66, 6.28);
  private camLook = new THREE.Vector3(0, 3.55, -14.0);
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = STAND_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    // Crisp bright blue sky so orange & gold clay saucers pop with maximum contrast!
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.Fog('#bae6fd', 32, 95);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.1, 140);
    // Clean panoramic behind-the-back POV decoupled from small hand jitter
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.scene.add(new THREE.HemisphereLight('#f0f9ff', '#3f6212', 1.35));
    const sun = new THREE.DirectionalLight('#fff7ed', 1.7);
    sun.position.set(10, 18, 12);
    this.scene.add(sun);

    this.envBuild = buildClayShootingEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // Translucent behind-the-back Hero with depth prepass (strictly back-only silhouette!)
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    const sph = new THREE.SphereGeometry(1, 10, 8);
    const eyeGeo = createSharedEyeballGeometry();

    this.heroBodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.04,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const heroLimbMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.46,
      metalness: 0.08,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const heroEyeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.18,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const heroDepthMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: 0.5,
      polygonOffsetUnits: 1,
    });
    this.heroDepthMesh = new THREE.Mesh(charCache.getGeometry('pizza'), heroDepthMat);
    this.heroDepthMesh.renderOrder = 4;
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.heroBodyMat);
    this.heroBodyMesh.renderOrder = 5;
    this.heroLimbs = new THREE.InstancedMesh(cyl, heroLimbMat, 8);
    this.heroLimbs.renderOrder = 5;
    this.heroLimbs.frustumCulled = false;
    this.heroExtremities = new THREE.InstancedMesh(sph, heroLimbMat, 4);
    this.heroExtremities.renderOrder = 5;
    this.heroExtremities.frustumCulled = false;
    this.heroEyes = new THREE.InstancedMesh(eyeGeo, heroEyeMat, 2);
    this.heroEyes.visible = false; // Viewed strictly from behind!
    this.scene.add(
      this.heroDepthMesh,
      this.heroBodyMesh,
      this.heroLimbs,
      this.heroExtremities,
      this.heroEyes,
    );

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    // Blender over-under sport shotgun held at shoulder line
    const sgMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.42 });
    this.shotgunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 1.1), sgMat);
    this.shotgunMesh.position.set(0.24, 1.38, 3.3);
    this.shotgunMesh.renderOrder = 6;
    this.scene.add(this.shotgunMesh);
    void loadSingleGlbGeometry('/assets/sport_shotgun.glb').then((g) => {
      if (!g) return;
      this.shotgunMesh.geometry.dispose();
      this.shotgunMesh.geometry = g;
    });

    this.muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.92 }),
    );
    this.muzzleFlash.visible = false;
    this.scene.add(this.muzzleFlash);

    // 3 Blender animated trap throwing arms
    const armMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.42 });
    const armBaseGeo = new THREE.BoxGeometry(0.12, 0.06, 0.9);
    const traps = CLAYSHOOTING_CONSTANTS.TRAP_POSITIONS;
    this.trapArms = {
      left: new THREE.Mesh(armBaseGeo, armMat),
      right: new THREE.Mesh(armBaseGeo, armMat),
      center: new THREE.Mesh(armBaseGeo, armMat),
    };
    this.trapArms.left.position.set(traps.left.x, traps.left.y, traps.left.z);
    this.trapArms.right.position.set(traps.right.x, traps.right.y, traps.right.z);
    this.trapArms.center.position.set(traps.center.x, traps.center.y, traps.center.z);
    this.scene.add(this.trapArms.left, this.trapArms.right, this.trapArms.center);
    void loadSingleGlbGeometry('/assets/clay_launcher.glb').then((g) => {
      if (!g) return;
      armBaseGeo.dispose();
      this.trapArms.left.geometry = g;
      this.trapArms.right.geometry = g;
      this.trapArms.center.geometry = g;
    });

    // 2 Clay Pigeon targets (with tinted Gold support!) + flight smoke trails
    const clayGeo = new THREE.CylinderGeometry(0.24, 0.2, 0.06, 16);
    this.clayMats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#fb923c', roughness: 0.46, metalness: 0.06 }),
      new THREE.MeshStandardMaterial({ vertexColors: true, color: '#fb923c', roughness: 0.46, metalness: 0.06 }),
    ];
    this.clayMeshes = [new THREE.Mesh(clayGeo, this.clayMats[0]), new THREE.Mesh(clayGeo, this.clayMats[1])];
    this.clayMeshes[0].visible = false;
    this.clayMeshes[1].visible = false;
    this.scene.add(this.clayMeshes[0], this.clayMeshes[1]);
    void loadSingleGlbGeometry('/assets/clay_pigeon.glb').then((g) => {
      if (!g) return;
      clayGeo.dispose();
      this.clayMeshes[0].geometry = g;
      this.clayMeshes[1].geometry = g;
    });

    this.trailHistories = [
      Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
      Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
    ];
    this.trailBuffers = [new Float32Array(TRAIL_SAMPLES * 3), new Float32Array(TRAIL_SAMPLES * 3)];
    const mkTrail = (buf: Float32Array) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(buf, 3));
      const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.52 }));
      ln.frustumCulled = false;
      ln.visible = false;
      this.scene.add(ln);
      return ln;
    };
    this.clayTrails = [mkTrail(this.trailBuffers[0]), mkTrail(this.trailBuffers[1])];

    // Pinpoint precision reticle (thin crisp ring + hairline cross + center dot, ZERO wide spread!)
    this.reticleGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.32, 0.37, 28);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthTest: false }),
    );
    const dotMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.065, 16),
      new THREE.MeshBasicMaterial({ color: '#f97316', side: THREE.DoubleSide, depthTest: false }),
    );
    const crossH = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.032),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false }),
    );
    const crossV = new THREE.Mesh(
      new THREE.PlaneGeometry(0.032, 0.95),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false }),
    );
    ringMesh.renderOrder = 20;
    dotMesh.renderOrder = 21;
    crossH.renderOrder = 20;
    crossV.renderOrder = 20;
    this.reticleGroup.add(ringMesh, crossH, crossV, dotMesh);
    this.scene.add(this.reticleGroup);

    // 64-particle terracotta/gold clay shatter burst
    this.shardPositions = new Float32Array(SHARD_COUNT * 3);
    this.shardColors = new Float32Array(SHARD_COUNT * 3);
    for (let i = 0; i < SHARD_COUNT; i++) {
      this.shardPositions[i * 3 + 1] = -20;
      this.shards.push({ x: 0, y: -20, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.shardPositions, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(this.shardColors, 3));
    this.shardsPoints = new THREE.Points(
      sGeo,
      new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.shardsPoints.visible = false;
    this.scene.add(this.shardsPoints);

    // Low-poly side bleacher spectators (instanced!)
    this.npcFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.04 });
    const byChar = new Map<CharacterId, number[]>();
    STAND_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const mesh = new THREE.InstancedMesh(charCache.getGeometry(cid), this.npcFoodMat, slots.length);
      mesh.frustumCulled = false;
      this.npcBodyGroups.set(cid, { mesh, slots });
      this.scene.add(mesh);
    }
    const nLimbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46 });
    const nEyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18 });
    this.npcLimbs = new THREE.InstancedMesh(cyl, nLimbMat, STAND_NPCS.length * 8);
    this.npcExtremities = new THREE.InstancedMesh(sph, nLimbMat, STAND_NPCS.length * 4);
    this.npcEyes = new THREE.InstancedMesh(eyeGeo, nEyeMat, STAND_NPCS.length * 2);
    this.npcLimbs.frustumCulled = false;
    this.npcExtremities.frustumCulled = false;
    this.npcEyes.frustumCulled = false;
    this.scene.add(this.npcLimbs, this.npcExtremities, this.npcEyes);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.heroCharId === cid) {
        this.heroDepthMesh.geometry = geo;
        this.heroBodyMesh.geometry = geo;
      }
      const grp = this.npcBodyGroups.get(cid);
      if (grp) grp.mesh.geometry = geo;
    });
    void createFoodBodyGeometry;
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerRecoil(): void {
    this.recoilTimer = 0.14;
    this.muzzleFlash.visible = true;
  }

  public triggerShatter(x: number, y: number, z: number, isGold: boolean): void {
    this.cheerTimer = 1.3;
    this.shardsActive = true;
    this.shardsPoints.visible = true;
    const baseColor = new THREE.Color(isGold ? '#fde047' : '#f97316');
    const darkColor = new THREE.Color(isGold ? '#d97706' : '#1e293b');
    for (let i = 0; i < SHARD_COUNT; i++) {
      const s = this.shards[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 5.2;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = Math.cos(ang) * spd;
      s.vy = (Math.random() - 0.15) * 4.5;
      s.vz = Math.sin(ang) * spd;
      s.life = 0.45 + Math.random() * 0.35;
      const col = i % 3 === 0 ? darkColor : baseColor;
      this.shardColors[i * 3] = col.r;
      this.shardColors[i * 3 + 1] = col.g;
      this.shardColors[i * 3 + 2] = col.b;
    }
    this.shardsPoints.geometry.attributes['color']!.needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeInstanced(
    limbs: THREE.InstancedMesh,
    ext: THREE.InstancedMesh,
    eyes: THREE.InstancedMesh | null,
    slot: number,
    pose: CharacterFrameOutput,
  ): void {
    const lb = slot * 8;
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      limbs.setMatrixAt(lb + i, this.tmpMat);
    }
    const eb = slot * 4;
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      ext.setMatrixAt(eb + i, this.tmpMat);
    }
    if (eyes) {
      const yb = slot * 2;
      this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
      eyes.setMatrixAt(yb, this.tmpMat);
      this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
      eyes.setMatrixAt(yb + 1, this.tmpMat);
    }
  }

  public update(snap: ClayShootingSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.recoilTimer > 0) {
      this.recoilTimer = Math.max(0, this.recoilTimer - dt);
      if (this.recoilTimer < 0.08) this.muzzleFlash.visible = false;
    }

    const active = snap.players[snap.activePlayerIndex] ?? snap.players[0]!;
    if (active.characterId !== this.heroCharId) {
      this.heroCharId = active.characterId;
      const g = this.charCache.getGeometry(active.characterId);
      this.heroDepthMesh.geometry = g;
      this.heroBodyMesh.geometry = g;
    }

    // Smooth visual aim interpolation (silky 60fps between phone IMU packets)
    const aimAlpha = 1 - Math.exp(-26 * dt);
    this.smoothAimX += (snap.effectiveAimX - this.smoothAimX) * aimAlpha;
    this.smoothAimY += (snap.effectiveAimY - this.smoothAimY) * aimAlpha;
    const ray = clayAimToRay(this.smoothAimX, this.smoothAimY);

    // Decoupled panoramic camera with central deadzone so small hand movements NEVER shake the view
    const dead = 0.22;
    const softX =
      Math.abs(this.smoothAimX) > dead
        ? (Math.sign(this.smoothAimX) * (Math.abs(this.smoothAimX) - dead)) / (1 - dead)
        : 0;
    const softY =
      Math.abs(this.smoothAimY) > dead
        ? (Math.sign(this.smoothAimY) * (Math.abs(this.smoothAimY) - dead)) / (1 - dead)
        : 0;
    const camAlpha = 1 - Math.exp(-3.6 * dt);
    this.tmpTarget.set(softX * 0.22, 1.66 + softY * 0.08, 6.28);
    this.camPos.lerp(this.tmpTarget, camAlpha);
    this.tmpTarget.set(softX * 2.6, 3.55 + softY * 1.35, -14.0);
    this.camLook.lerp(this.tmpTarget, camAlpha);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // Pinpoint reticle floating cleanly at 14m along the exact shot ray
    this.reticleGroup.visible = snap.phase !== 'game_over';
    this.reticleGroup.position.set(
      ray.origin.x + ray.dir.x * 14,
      ray.origin.y + ray.dir.y * 14,
      ray.origin.z + ray.dir.z * 14,
    );
    this.reticleGroup.lookAt(this.camera.position);

    // Hero silhouette strictly from behind (face facing away downrange, baseYaw = Math.PI)
    const isVictory = snap.isGameFinished && snap.winnerPlayerId === active.playerId;
    this.heroBodyMat.opacity = isVictory ? 1.0 : 0.36;
    this.poseSolver.solve(
      {
        characterId: active.characterId,
        rootX: -0.18,
        rootY: 0.08,
        rootZ: 3.88,
        baseYaw: Math.PI,
        reaction: isVictory ? 'strike' : 'aiming',
        reactionTime: this.clock,
        clock: this.clock,
        swingProgress: 0.25,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroDepthMesh.position.copy(this.heroPose.bodyPos);
    this.heroDepthMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroDepthMesh.scale.copy(this.heroPose.bodyScale);
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeInstanced(this.heroLimbs, this.heroExtremities, null, 0, this.heroPose);
    this.heroLimbs.instanceMatrix.needsUpdate = true;
    this.heroExtremities.instanceMatrix.needsUpdate = true;

    this.heroCrownMesh.visible = this.leaderPlayerId === active.playerId;
    if (this.heroCrownMesh.visible) {
      this.heroCrownMesh.position.set(this.heroPose.bodyPos.x, this.heroPose.bodyPos.y + 0.56, this.heroPose.bodyPos.z);
    }

    // Point sporting shotgun straight down the exact aim ray with crisp recoil kick!
    const kick = this.recoilTimer > 0 ? Math.sin((this.recoilTimer / 0.14) * Math.PI) * 0.14 : 0;
    this.shotgunMesh.position.set(
      0.16 - ray.dir.x * kick,
      1.18 - ray.dir.y * kick,
      3.72 - ray.dir.z * kick,
    );
    this.tmpVec.set(
      ray.origin.x + ray.dir.x * 14,
      ray.origin.y + ray.dir.y * 14,
      ray.origin.z + ray.dir.z * 14,
    );
    this.shotgunMesh.lookAt(this.tmpVec);
    // glTF barrel points along -Z after lookAt? Three's lookAt aligns +Z toward target, so rotateY(PI) aligns -Z barrel!
    this.shotgunMesh.rotateY(Math.PI);
    if (this.recoilTimer > 0) this.shotgunMesh.rotateX(kick * 1.4);

    if (this.muzzleFlash.visible) {
      this.muzzleFlash.position.set(
        this.shotgunMesh.position.x + ray.dir.x * 0.78,
        this.shotgunMesh.position.y + ray.dir.y * 0.78,
        this.shotgunMesh.position.z + ray.dir.z * 0.78,
      );
    }

    // Animate 3 trap throwing arms kicking sharply when launching clays!
    for (const trap of ['left', 'right', 'center'] as const) {
      const kickT = snap.trapKickTimers[trap];
      const baseYaw = trap === 'left' ? -Math.PI / 2.2 : trap === 'right' ? Math.PI / 2.2 : 0;
      const swing = kickT > 0 ? Math.sin((kickT / 0.42) * Math.PI) * 1.15 : 0;
      this.trapArms[trap].rotation.set(0.12, baseYaw + (trap === 'right' ? -swing : swing), 0);
    }

    // Active clay pigeons & smoke trails
    for (let i = 0; i < 2; i++) {
      const c = snap.clays[i];
      const mesh = this.clayMeshes[i]!;
      const trail = this.clayTrails[i]!;
      if (c && c.alive) {
        mesh.visible = true;
        mesh.position.set(c.pos.x, c.pos.y, c.pos.z);
        mesh.scale.setScalar(1.32); // Slightly chunky for crisp TV visibility!
        mesh.rotation.set(0.32, c.spinRad, Math.sin(c.spinRad * 0.15) * 0.25);
        this.clayMats[i]!.color.set(c.isGold ? '#facc15' : '#fb923c');
        this.clayMats[i]!.emissive.set(c.isGold ? '#b45309' : '#7c2d12');
        this.clayMats[i]!.emissiveIntensity = c.isGold ? 0.55 : 0.2;

        const hist = this.trailHistories[i]!;
        const buf = this.trailBuffers[i]!;
        for (let k = TRAIL_SAMPLES - 1; k > 0; k--) hist[k]!.copy(hist[k - 1]!);
        hist[0]!.set(c.pos.x, c.pos.y, c.pos.z);
        for (let k = 0; k < TRAIL_SAMPLES; k++) {
          buf[k * 3] = hist[k]!.x;
          buf[k * 3 + 1] = hist[k]!.y;
          buf[k * 3 + 2] = hist[k]!.z;
        }
        trail.geometry.attributes['position']!.needsUpdate = true;
        trail.visible = true;
      } else {
        mesh.visible = false;
        trail.visible = false;
      }
    }

    // Shatter shard burst
    if (this.shardsActive) {
      let alive = false;
      for (let i = 0; i < SHARD_COUNT; i++) {
        const s = this.shards[i]!;
        if (s.life > 0) {
          alive = true;
          s.life -= dt;
          s.vy -= 9.8 * dt;
          s.x += s.vx * dt;
          s.y = Math.max(0.05, s.y + s.vy * dt);
          s.z += s.vz * dt;
          this.shardPositions[i * 3] = s.x;
          this.shardPositions[i * 3 + 1] = s.y;
          this.shardPositions[i * 3 + 2] = s.z;
        } else {
          this.shardPositions[i * 3 + 1] = -20;
        }
      }
      this.shardsPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.shardsActive = false;
        this.shardsPoints.visible = false;
      }
    }

    // Cheering bleacher spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    STAND_NPCS.forEach((n, idx) => {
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
      this.writeInstanced(this.npcLimbs, this.npcExtremities, this.npcEyes, idx, pose);
    });
    for (const grp of this.npcBodyGroups.values()) {
      for (let i = 0; i < grp.slots.length; i++) {
        const pose = this.npcPoses[grp.slots[i]!]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        grp.mesh.setMatrixAt(i, this.tmpMat);
      }
      grp.mesh.instanceMatrix.needsUpdate = true;
    }
    this.npcLimbs.instanceMatrix.needsUpdate = true;
    this.npcExtremities.instanceMatrix.needsUpdate = true;
    this.npcEyes.instanceMatrix.needsUpdate = true;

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
