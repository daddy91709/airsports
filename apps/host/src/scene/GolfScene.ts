import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  GOLF_CONSTANTS,
  type GolfHoleDefinition,
  type GolfSnapshot,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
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
import { buildGolfIslandEnvironment } from './golfEnvironment.js';
import type { RenderTelemetry } from './BowlingScene.js';

interface IslandNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  idle: CharacterReaction;
  cheer: CharacterReaction;
  seed: number;
}

const ISLAND_NPCS: readonly IslandNpcSpec[] = [
  { characterId: 'burger', x: 3.55, y: 0.08, z: -0.25, yaw: -1.5, idle: 'seated_idle', cheer: 'seated_cheer', seed: 0.5 },
  { characterId: 'nigiri', x: 3.55, y: 0.08, z: 0.45, yaw: -1.6, idle: 'seated_idle', cheer: 'seated_cheer', seed: 1.4 },
  { characterId: 'gyoza', x: -3.55, y: 0.08, z: 0.45, yaw: 1.5, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.2 },
  { characterId: 'onigiri', x: -3.55, y: 0.08, z: 1.15, yaw: 1.55, idle: 'seated_idle', cheer: 'seated_cheer', seed: 3.1 },
  { characterId: 'hotdog', x: -3.2, y: 0.16, z: -2.9, yaw: 0.4, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 3.9 },
  { characterId: 'carrot', x: -2.45, y: 0.0, z: -1.35, yaw: 0.75, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 4.7 },
  { characterId: 'broccoli', x: 2.45, y: 0.0, z: -1.35, yaw: -0.75, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 5.4 },
];

const TOTAL_GOLF_CHARS = 1 + ISLAND_NPCS.length; // 8 total
const PARTICLE_COUNT = 100;

function coloredGeo(raw: THREE.BufferGeometry, hex: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const c = new THREE.Color(hex);
  const cols = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < g.getAttribute('position').count; i++) {
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/**
 * Stylized 3D Mini Golf Scene set on "Sunny Snack Island".
 * Renders all 5 holes dynamically (including Hole 3's spinning windmill & Hole 5's sliding gate)
 * inside a lush tropical resort using the shared WebGLRenderer & CharacterAssetCache (< 30 DC).
 */
export class GolfScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private foodMat: THREE.MeshStandardMaterial;
  private heroBodyMesh: THREE.Mesh;
  private heroCrownMesh: THREE.Mesh;
  private putterMesh: THREE.Mesh;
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

  private islandBuild: ReturnType<typeof buildGolfIslandEnvironment>;
  private palmInstanced: THREE.InstancedMesh | null = null;
  private windmillMesh: THREE.Mesh;
  private holeStaticMesh: THREE.Mesh;
  private holeWaterMesh: THREE.Mesh | null = null;
  private movingObsMeshes: THREE.Mesh[] = [];
  private builtHoleNumber = -1;

  private ballMesh: THREE.Mesh;
  private flagGroup: THREE.Group;
  private aimLine: THREE.Line;
  private aimPositions: Float32Array;
  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private heroReaction: CharacterReaction = 'golf_aim';
  private heroReactionTime = 0;
  private prevPhase: GolfSnapshot['phase'] = 'aiming';
  private golferAnchorPos = new THREE.Vector3(0, 0, 2.8);
  private golferAnchorAim = 0;

  private camTargetPos = new THREE.Vector3(0.4, 4.2, 6.2);
  private camTargetLook = new THREE.Vector3(0, 0.2, -0.5);
  private camCurrentLook = new THREE.Vector3(0, 0.2, -0.5);
  private cameraMode: RenderTelemetry['cameraMode'] = 'aiming';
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

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = ISLAND_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.Fog('#7dd3fc', 24, 62);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 90);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    // Bright sunny island lighting
    const hemi = new THREE.HemisphereLight('#f0f9ff', '#0ea5e9', 1.35);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fffbeb', 1.65);
    sun.position.set(8, 16, 10);
    this.scene.add(sun);

    // 1. Tropical Island Resort Environment (~5 draw calls!)
    this.islandBuild = buildGolfIslandEnvironment();
    this.scene.add(
      this.islandBuild.oceanMesh,
      this.islandBuild.staticMesh,
      this.islandBuild.emissiveMesh,
      this.islandBuild.signageMesh,
      this.islandBuild.sailboatGroup,
    );

    // 2. Dynamic Hole Geometry placeholder (rebuilt only when holeNumber changes)
    this.holeStaticMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.04 }),
    );
    this.scene.add(this.holeStaticMesh);

    // 3. Windmill prop for Hole 3 (swapped with Blender windmill_prop.glb)
    const wmFallback = new THREE.BoxGeometry(0.9, 1.4, 0.8);
    this.windmillMesh = new THREE.Mesh(
      wmFallback,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }),
    );
    this.windmillMesh.visible = false;
    this.scene.add(this.windmillMesh);

    // 4. Golf ball
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GOLF_CONSTANTS.BALL_RADIUS, 16, 12),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.18, metalness: 0.08 }),
    );
    this.scene.add(this.ballMesh);

    // 5. Cup Flagstick
    this.flagGroup = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.92, 8),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 }),
    );
    pole.position.y = 0.46;
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.016),
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.45 }),
    );
    banner.position.set(0.16, 0.78, 0);
    this.flagGroup.add(pole, banner);
    this.scene.add(this.flagGroup);

    // 6. Dotted aiming guide line (never frustum-culled as ball travels down the fairway!)
    this.aimPositions = new Float32Array(24 * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimPositions, 3));
    this.aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.92 }),
    );
    this.aimLine.frustumCulled = false;
    this.aimLine.renderOrder = 3;
    this.scene.add(this.aimLine);

    // 7. Food characters + putter + golden crown + 7 cheering island NPCs
    const geos = this.charCache.getGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05 });
    this.heroBodyMesh = new THREE.Mesh(geos.pizza, this.foodMat);
    this.heroBodyMesh.frustumCulled = false;
    this.scene.add(this.heroBodyMesh);

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.58 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const putterFallback = new THREE.CylinderGeometry(0.012, 0.016, 0.68, 8);
    putterFallback.translate(0, -0.34, 0);
    this.putterMesh = new THREE.Mesh(
      putterFallback,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.55 }),
    );
    this.scene.add(this.putterMesh);

    const slotsByChar = new Map<CharacterId, number[]>();
    ISLAND_NPCS.forEach((n, idx) => {
      const a = slotsByChar.get(n.characterId) ?? [];
      a.push(idx);
      slotsByChar.set(n.characterId, a);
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
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), limbMat, TOTAL_GOLF_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), limbMat, TOTAL_GOLF_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_GOLF_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 8. Celebration confetti
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const palette = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#a78bfa'].map((h) => new THREE.Color(h));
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
      new THREE.PointsMaterial({ size: 0.1, vertexColors: true, transparent: true, opacity: 0.92 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);

    // Async load Blender Golf props!
    void loadSingleGlbGeometry('/assets/golf_putter.glb').then((g) => {
      if (!g) return;
      this.putterMesh.geometry.dispose();
      this.putterMesh.geometry = g;
    });
    void loadSingleGlbGeometry('/assets/windmill_prop.glb').then((g) => {
      if (!g) return;
      this.windmillMesh.geometry.dispose();
      this.windmillMesh.geometry = g;
    });
    void loadSingleGlbGeometry('/assets/palm_tree.glb').then((g) => {
      if (!g) return;
      const im = new THREE.InstancedMesh(
        g,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 }),
        this.islandBuild.palmTransforms.length,
      );
      this.islandBuild.palmTransforms.forEach((pt, idx) => {
        this.tmpPos.set(pt.x, pt.y, pt.z);
        this.tmpEuler.set(0, pt.ry, 0);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(pt.s);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        im.setMatrixAt(idx, this.tmpMat);
      });
      im.instanceMatrix.needsUpdate = true;
      this.palmInstanced = im;
      this.scene.add(im);
    });
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerCupCelebration(x: number, z: number): void {
    this.heroReaction = 'strike';
    this.heroReactionTime = 0;
    this.cheerTimer = 2.6;
    this.particlesActive = true;
    this.particlesPoints.visible = true;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.4;
      p.x = x;
      p.y = 0.25;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.2 + Math.random() * 2.4;
      p.vz = Math.sin(ang) * spd;
      p.life = 1.2 + Math.random() * 0.6;
    }
  }

  private rebuildHoleVisuals(hole: GolfHoleDefinition): void {
    this.builtHoleNumber = hole.number;
    const parts: THREE.BufferGeometry[] = [];

    // Fairway turf slabs (vibrant emerald with crisp border trim)
    for (const f of hole.floorRects) {
      parts.push(coloredGeo(new THREE.BoxGeometry(f.w, 0.16, f.d), '#16a34a', f.x, (f.y ?? 0) - 0.08, f.z));
      parts.push(coloredGeo(new THREE.BoxGeometry(f.w - 0.16, 0.015, f.d - 0.16), '#22c55e', f.x, (f.y ?? 0) + 0.002, f.z));
    }

    // Wooden bumper rails
    for (const w of hole.walls) {
      const h = w.height ?? GOLF_CONSTANTS.RAIL_HEIGHT;
      const th = w.thickness ?? GOLF_CONSTANTS.RAIL_THICKNESS;
      parts.push(
        coloredGeo(
          new THREE.BoxGeometry(w.length, h, th),
          w.color ?? '#92400e',
          w.x,
          (w.y ?? 0) + h / 2,
          w.z,
          0,
          w.rotY ?? 0,
          0,
        ),
      );
    }

    // Bouncy bumper posts
    for (const b of hole.bumpers) {
      const h = b.height ?? 0.24;
      parts.push(
        coloredGeo(new THREE.CylinderGeometry(b.radius, b.radius, h, 16), b.color ?? '#fb7185', b.x, (b.y ?? 0) + h / 2, b.z),
      );
    }

    // Tee pad marker & dark recessed cup circle
    parts.push(coloredGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.02, 16), '#fef3c7', hole.teePos.x, hole.teePos.y + 0.01, hole.teePos.z));
    parts.push(coloredGeo(new THREE.CylinderGeometry(GOLF_CONSTANTS.CUP_RADIUS, GOLF_CONSTANTS.CUP_RADIUS, 0.025, 20), '#0f172a', hole.cupPos.x, hole.cupPos.y + 0.008, hole.cupPos.z));

    const merged = mergeGeometries(parts, false)!;
    parts.forEach((p) => p.dispose());
    this.holeStaticMesh.geometry.dispose();
    this.holeStaticMesh.geometry = merged;

    // Water hazards mesh
    if (this.holeWaterMesh) {
      this.scene.remove(this.holeWaterMesh);
      this.holeWaterMesh.geometry.dispose();
      this.holeWaterMesh = null;
    }
    if (hole.waterHazards.length > 0) {
      const wParts = hole.waterHazards.map((wh) =>
        coloredGeo(new THREE.BoxGeometry(wh.w, 0.03, wh.d), '#06b6d4', wh.x, 0.015, wh.z),
      );
      const wm = mergeGeometries(wParts, false)!;
      wParts.forEach((p) => p.dispose());
      this.holeWaterMesh = new THREE.Mesh(
        wm,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.15 }),
      );
      this.scene.add(this.holeWaterMesh);
    }

    // Windmill prop placement (Hole 3)
    if (hole.hasWindmill && hole.windmillPos) {
      this.windmillMesh.visible = true;
      this.windmillMesh.position.set(hole.windmillPos.x, 0, hole.windmillPos.z);
    } else {
      this.windmillMesh.visible = false;
    }

    // Moving obstacles meshes
    for (const m of this.movingObsMeshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.movingObsMeshes = hole.movingObstacles.map((obs) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(obs.w, obs.h, obs.d),
        new THREE.MeshStandardMaterial({
          color: obs.kind === 'windmill_blade' ? '#dc2626' : '#f97316',
          roughness: 0.35,
        }),
      );
      mesh.position.set(obs.x, obs.y, obs.z);
      this.scene.add(mesh);
      return mesh;
    });

    this.flagGroup.position.set(hole.cupPos.x, hole.cupPos.y, hole.cupPos.z);
    this.golferAnchorPos.set(hole.teePos.x, hole.teePos.y, hole.teePos.z);
    this.golferAnchorAim = Math.atan2(
      hole.cupPos.x - hole.teePos.x,
      -(hole.cupPos.z - hole.teePos.z),
    );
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

  public update(snap: GolfSnapshot, dt: number): void {
    this.clock += dt;
    this.heroReactionTime += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    if (snap.holeNumber !== this.builtHoleNumber) {
      this.rebuildHoleVisuals(snap.holeDef);
    }

    // Gentle ocean bob for sailboats
    this.islandBuild.sailboatGroup.position.y = Math.sin(this.clock * 1.4) * 0.08;

    // Update moving obstacles (spinning windmill blade / sliding gate)
    snap.movingObstacles.forEach((mo, idx) => {
      const mesh = this.movingObsMeshes[idx];
      if (!mesh) return;
      mesh.position.set(mo.x, mo.y, mo.z);
      mesh.rotation.z = mo.rotZ;
    });

    // Lift flagstick cleanly when ball gets close to cup
    const flagLift = snap.distanceToCupM < 0.85 ? 0.55 : 0;
    this.flagGroup.position.y += (snap.holeDef.cupPos.y + flagLift - this.flagGroup.position.y) * Math.min(1, dt * 8);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    const theme = getThemeColorById(active?.themeColor ?? 'sky');
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }
    (this.ballMesh.material as THREE.MeshStandardMaterial).color.set(theme.hex);
    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);

    if (snap.phase !== this.prevPhase) {
      if (snap.phase === 'rolling') {
        this.heroReaction = 'golf_swing';
        this.heroReactionTime = 0;
      } else if (snap.phase === 'aiming') {
        this.heroReaction = 'golf_aim';
        this.heroReactionTime = 0;
      }
      this.prevPhase = snap.phase;
    }

    // Keep golfer planted at the stroke origin while the ball rolls; only advance on next 'aiming' stroke!
    if (snap.phase === 'aiming') {
      this.golferAnchorPos.set(
        snap.ballPos.x,
        Math.max(0, snap.ballPos.y - GOLF_CONSTANTS.BALL_RADIUS),
        snap.ballPos.z,
      );
      this.golferAnchorAim = snap.aimAngleRad;
    }

    // Stand hero food golfer beside the anchored shot spot facing perpendicular to aim line
    const perpX = -Math.cos(this.golferAnchorAim) * 0.56;
    const perpZ = -Math.sin(this.golferAnchorAim) * 0.56;
    const golferYaw =
      snap.phase === 'cup_drop' || snap.phase === 'game_over'
        ? 0.2
        : -this.golferAnchorAim + Math.PI / 2;
    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: this.golferAnchorPos.x + perpX,
        rootY: this.golferAnchorPos.y,
        rootZ: this.golferAnchorPos.z + perpZ,
        baseYaw: golferYaw,
        reaction: snap.phase === 'game_over' ? 'strike' : this.heroReaction,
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

    // Attach putter cleanly to golfer's right hand!
    this.putterMesh.visible = snap.phase !== 'cup_drop' && snap.phase !== 'game_over';
    this.putterMesh.position.copy(this.heroPose.rightHandWorld);
    this.tmpEuler.set(0, -this.golferAnchorAim, snap.phase === 'rolling' ? 0.35 : -snap.powerPreview * 0.45);
    this.putterMesh.quaternion.setFromEuler(this.tmpEuler);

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

    // Living island NPCs
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    for (let i = 0; i < ISLAND_NPCS.length; i++) {
      const n = ISLAND_NPCS[i]!;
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

    // Aiming line
    this.aimLine.visible = snap.phase === 'aiming';
    if (snap.phase === 'aiming') {
      const dirX = Math.sin(snap.aimAngleRad);
      const dirZ = -Math.cos(snap.aimAngleRad);
      const len = 1.4 + snap.powerPreview * 2.2;
      const lineY = Math.max(0.05, snap.ballPos.y + 0.01);
      for (let i = 0; i < 24; i++) {
        const u = i / 23;
        this.aimPositions[i * 3] = snap.ballPos.x + dirX * u * len;
        this.aimPositions[i * 3 + 1] = lineY;
        this.aimPositions[i * 3 + 2] = snap.ballPos.z + dirZ * u * len;
      }
      this.aimLine.geometry.attributes['position']!.needsUpdate = true;
      this.aimLine.geometry.computeBoundingSphere();
      (this.aimLine.material as THREE.LineBasicMaterial).color.set(theme.hex);
    }

    // Confetti
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 6.8 * dt;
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

    // Sunny cinematic camera (always oriented toward cup/aim line before every shot!)
    if (snap.phase === 'aiming') {
      this.cameraMode = 'aiming';
      const dirX = Math.sin(snap.aimAngleRad);
      const dirZ = -Math.cos(snap.aimAngleRad);
      const rightX = -dirZ;
      const rightZ = dirX;
      this.camTargetPos.set(
        snap.ballPos.x - dirX * 3.85 + rightX * 0.35,
        2.95,
        snap.ballPos.z - dirZ * 3.85 + rightZ * 0.35,
      );
      const lookAhead = Math.min(4.2, Math.max(2.0, snap.distanceToCupM * 0.72));
      this.camTargetLook.set(
        snap.ballPos.x + dirX * lookAhead,
        0.2,
        snap.ballPos.z + dirZ * lookAhead,
      );
    } else if (snap.phase === 'rolling') {
      this.cameraMode = 'follow';
      const cdx = snap.holeDef.cupPos.x - snap.ballPos.x;
      const cdz = snap.holeDef.cupPos.z - snap.ballPos.z;
      const cLen = Math.hypot(cdx, cdz) || 1;
      const fx = cdx / cLen;
      const fz = cdz / cLen;
      const rx = -fz;
      const rz = fx;
      this.camTargetPos.set(
        snap.ballPos.x - fx * 3.5 + rx * 0.9,
        3.45,
        snap.ballPos.z - fz * 3.5 + rz * 0.9,
      );
      this.camTargetLook.set(snap.ballPos.x + fx * 1.4, 0.12, snap.ballPos.z + fz * 1.4);
    } else {
      this.cameraMode = 'celebration';
      this.camTargetPos.set(snap.holeDef.cupPos.x + 2.4, 2.35, snap.holeDef.cupPos.z + 2.9);
      this.camTargetLook.set(snap.holeDef.cupPos.x, 0.25, snap.holeDef.cupPos.z);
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
      cameraMode: this.cameraMode,
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.islandBuild.disposables) d.dispose();
    if (this.palmInstanced) {
      this.palmInstanced.geometry.dispose();
    }
  }
}
