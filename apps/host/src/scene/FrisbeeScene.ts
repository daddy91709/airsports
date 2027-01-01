import * as THREE from 'three';
import { FRISBEE_CONSTANTS, type FrisbeeSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { buildFrisbeeEnvironment } from './frisbeeEnvironment.js';
import {
  CharacterParts,
  ContactShadows,
  CrowdBodies,
  RenderStats,
  applyPose,
  createCrown,
  npcPose,
  placeCrown,
  resizeCamera,
  stepBurst,
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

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
const SHORE_Z = -7;
const OCEAN_Y = -0.22;

export class FrisbeeScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private readonly discShadow: number;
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
  private crowd: CrowdBodies;
  private parts: CharacterParts;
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

  private readonly stats: RenderStats;

  private readonly tmpMat = new THREE.Matrix4();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = BEACH_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.discShadow = this.shadows.reserve(1);
    this.scene.fog = new THREE.Fog('#7dd3fc', 32, 85);
    addSky(this.scene, '#1689e0');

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

    this.heroCrownMesh = createCrown(this.scene);

    this.crowd = new CrowdBodies(
      this.scene,
      BEACH_NPCS.map((n) => n.characterId),
      this.foodMat,
      (id) => charCache.getGeometry(id),
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
      this.crowd.setGeometry(cid, geo);
    });

    this.parts = new CharacterParts(this.scene, TOTAL_CHARS, { shadows: this.shadows });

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
    resizeCamera(this.camera, w, h);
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
    applyPose(this.heroBodyMesh, this.heroPose);
    this.parts.write(0, this.heroPose);

    // Disc in hand while aiming, gliding smoothly with aerodynamic bank tilt in flight!
    if (snap.phase === 'aiming') {
      this.discMesh.position.copy(this.heroPose.rightHandWorld);
      this.discMesh.rotation.set(0, 0, -snap.tiltRad);
    } else {
      this.discMesh.position.set(snap.discPos.x, snap.discPos.y, snap.discPos.z);
      this.discMesh.rotation.set(0.06, snap.discRotY, -snap.discBankZ);
    }
    const { position: disc } = this.discMesh;
    this.shadows.place(this.discShadow, disc, disc.z < SHORE_Z ? OCEAN_Y : 0, 0.6);

    // 3D Golden Crown
    const showCrown = Boolean(this.leaderPlayerId && active?.playerId === this.leaderPlayerId);
    this.heroCrownMesh.visible = showCrown;
    if (showCrown) {
      placeCrown(this.heroCrownMesh, this.heroPose, this.activeHeroCharId, this.clock);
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
      this.poseSolver.solve(npcPose(n, excited ? 'standing_cheer' : 'seated_idle', this.clock), pose);
      this.parts.write(1 + idx, pose);
    });
    this.crowd.write(this.npcPoses);
    this.parts.commit();

    // Particles
    if (this.particlesActive) {
      this.particlesActive = stepBurst(this.particlesPoints, this.particles, dt, 5.8);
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
    this.stats.endFrame(dt);
  }

  public getTelemetry(): RenderTelemetry {
    return this.stats.telemetry('aiming');
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
  }
}
