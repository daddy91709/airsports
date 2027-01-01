import * as THREE from 'three';
import {
  CORNHOLE_BOARD,
  type CornholeSnapshot,
  getCornholeBoardSurfaceY,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { type CharacterAssetCache, loadSingleGlbGeometry, replaceGeometryWithGlb } from './characterAssets.js';
import { type CharacterFrameOutput, CharacterPoseSolver } from './characters.js';
import { type CornholeEnvBuild, buildCornholeEnvironment } from './cornholeEnvironment.js';
import {
  CharacterParts,
  ContactShadows,
  CrowdBodies,
  RenderStats,
  createCrown,
  createPartGeometries,
  placeCrown,
  resizeCamera,
  stepDrift,
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

const SPECTATORS: Array<{ x: number; z: number; yaw: number; cid: CharacterId }> = [
  { x: -3.8, z: -4.2, yaw: 1.2, cid: 'burger' },
  { x: 3.8, z: -4.8, yaw: -1.3, cid: 'nigiri' },
  { x: -3.9, z: -8.6, yaw: 1.4, cid: 'fries' },
  { x: 3.9, z: -8.9, yaw: -1.4, cid: 'soda' },
  { x: -2.0, z: -11.4, yaw: 0.25, cid: 'broccoli' },
  { x: 2.0, z: -11.4, yaw: -0.25, cid: 'tomato' },
];

const MAX_BAGS = 24;

function floorUnderBag({ x, z }: { x: number; z: number }): number {
  const { centerX, centerZ, width, length } = CORNHOLE_BOARD;
  const overBoard = Math.abs(x - centerX) <= width / 2 && Math.abs(z - centerZ) <= length / 2;
  return overBoard ? getCornholeBoardSurfaceY(z) : 0;
}

export class CornholeScene {
  public readonly scene = new THREE.Scene();
  private readonly shadows: ContactShadows;
  private readonly firstPropShadow: number;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: CornholeEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly heroMat: THREE.MeshStandardMaterial;
  private readonly heroBody: THREE.Mesh;
  private readonly crownMesh: THREE.Mesh;
  private crowd: CrowdBodies;
  private parts: CharacterParts;
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly heroPose: CharacterFrameOutput;
  private readonly npcPoses: CharacterFrameOutput[];

  private boardMesh: THREE.Mesh;
  private bagGeo: THREE.BufferGeometry;
  private readonly bagsInstanced: THREE.InstancedMesh;
  private readonly bagMat: THREE.MeshStandardMaterial;
  private readonly aimReticleGroup: THREE.Group;
  private readonly reticleRingMat: THREE.MeshBasicMaterial;
  private readonly reticleFillMat: THREE.MeshBasicMaterial;
  private readonly reticleDotMat: THREE.MeshBasicMaterial;
  private readonly particles: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];

  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;
  private clock = 0;
  private readonly stats: RenderStats;
  private camX = 0;
  private camY = 1.78;
  private camZ = 2.95;
  private lookX = 0;
  private lookY = 0.45;
  private lookZ = -6.8;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpColor = new THREE.Color();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.shadows = new ContactShadows(this.scene);
    this.firstPropShadow = this.shadows.reserve(MAX_BAGS);
    this.stats = new RenderStats(renderer);
    this.scene.fog = new THREE.Fog('#162447', 18, 42);
    addSky(this.scene, '#070d22');

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 80);

    // Warm twilight lighting
    this.scene.add(new THREE.HemisphereLight('#fde68a', '#14532d', 0.95));
    const dir = new THREE.DirectionalLight('#fef3c7', 1.25);
    dir.position.set(5, 9, 4);
    this.scene.add(dir);

    this.envBuild = buildCornholeEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // Cornhole board (fallback box immediately replaced by Blender GLB)
    const fbBoard = new THREE.BoxGeometry(CORNHOLE_BOARD.width, 0.12, CORNHOLE_BOARD.length);
    const boardMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    this.boardMesh = new THREE.Mesh(fbBoard, boardMat);
    this.boardMesh.position.set(CORNHOLE_BOARD.centerX, 0.0, CORNHOLE_BOARD.centerZ);
    this.scene.add(this.boardMesh);

    // Beanbags instanced mesh (max 24 bags)
    this.bagGeo = new THREE.BoxGeometry(0.17, 0.055, 0.17);
    this.bagMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
    this.bagsInstanced = new THREE.InstancedMesh(this.bagGeo, this.bagMat, 24);
    this.bagsInstanced.count = 0;
    this.bagsInstanced.frustumCulled = false;
    this.scene.add(this.bagsInstanced);

    // Darts-style trembling spread reticle projected flush onto the sloped wooden board
    this.aimReticleGroup = new THREE.Group();
    this.aimReticleGroup.rotation.x = -Math.PI / 2 + CORNHOLE_BOARD.tiltRad;
    this.reticleFillMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.20,
      depthWrite: false,
    });
    this.reticleRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.reticleDotMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.aimReticleGroup.add(
      new THREE.Mesh(new THREE.CircleGeometry(1, 24), this.reticleFillMat),
      new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 28), this.reticleRingMat),
      new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), this.reticleDotMat),
    );
    this.aimReticleGroup.visible = false;
    this.scene.add(this.aimReticleGroup);

    // Celebration burst particles
    this.pPos = new Float32Array(48 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.particles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#fde047', size: 0.16, transparent: true, opacity: 0.9 }),
    );
    this.particles.visible = false;
    this.scene.add(this.particles);

    // Hero (slightly translucent behind-the-back POV) + spectator NPCs
    const geos = charCache.getGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36 });
    this.heroMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      transparent: true,
      opacity: 0.72,
    });
    this.heroBody = new THREE.Mesh(geos.pizza, this.heroMat);
    this.heroBody.frustumCulled = false;
    this.scene.add(this.heroBody);

    this.crownMesh = createCrown(this.scene, { roughness: 0.25, metalness: 0.6 });

    this.crowd = new CrowdBodies(
      this.scene,
      SPECTATORS.map((n) => n.cid),
      this.foodMat,
      (id) => geos[id],
    );

    const totalChars = 1 + SPECTATORS.length;
    this.parts = new CharacterParts(this.scene, totalChars, {
      shadows: this.shadows,
      geometries: createPartGeometries(8, 8, 6),
      limb: { roughness: 0.6 },
      eye: { roughness: 0.16 },
    });

    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = SPECTATORS.map(() => this.poseSolver.createOutput());

    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBody.geometry = geo;
      this.crowd.setGeometry(cid, geo);
    });

    this.loadGlbs();
  }

  private loadGlbs(): void {
    void replaceGeometryWithGlb('/assets/cornhole_board.glb', [this.boardMesh], () => {
      this.boardMesh.position.set(CORNHOLE_BOARD.centerX, 0.0, CORNHOLE_BOARD.centerZ);
    });
    void loadSingleGlbGeometry('/assets/cornhole_bag.glb').then((g) => {
      if (!g) return;
      this.bagGeo.dispose();
      this.bagGeo = g;
      this.bagsInstanced.geometry = g;
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerHoleBurst(): void {
    this.pVel.length = 0;
    const hz = CORNHOLE_BOARD.centerZ + CORNHOLE_BOARD.holeOffsetZ;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 2.8;
      this.pVel.push({
        x: Math.cos(a) * sp,
        y: 2.2 + Math.random() * 3.4,
        z: Math.sin(a) * sp,
        life: 0.7 + Math.random() * 0.5,
      });
      this.pPos[i * 3] = 0;
      this.pPos[i * 3 + 1] = 0.45;
      this.pPos[i * 3 + 2] = hz;
    }
    this.particles.visible = true;
    (this.particles.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    resizeCamera(this.camera, w, h);
  }

  public update(snap: CornholeSnapshot, dt: number): void {
    this.clock += dt;
    const active = snap.players[snap.activePlayerIndex] ?? snap.players[0]!;
    if (active.characterId !== this.activeHeroCharId) {
      this.activeHeroCharId = active.characterId;
      this.heroBody.geometry = this.charCache.getGeometries()[this.activeHeroCharId];
    }

    // Update hero pose (behind-the-back translucent POV)
    const reaction =
      snap.lastCallout === 'CORNHOLE!'
        ? 'strike'
        : snap.phase === 'flying'
          ? 'follow_through'
          : 'aiming';
    this.poseSolver.solve(
      {
        characterId: active.characterId,
        rootX: snap.lateralOffset,
        rootY: 0,
        rootZ: 0.3,
        baseYaw: Math.PI,
        clock: this.clock,
        reaction,
        reactionTime: this.clock % 2,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBody.matrixAutoUpdate = false;
    this.tmpMat.compose(this.heroPose.bodyPos, this.heroPose.bodyQuat, this.heroPose.bodyScale);
    this.heroBody.matrix.copy(this.tmpMat);
    this.parts.write(0, this.heroPose, true);

    this.crownMesh.visible = active.playerId === this.leaderPlayerId;
    if (this.crownMesh.visible) {
      placeCrown(this.crownMesh, this.heroPose, active.characterId, this.clock);
    }

    // Ambient cheering backyard spectators
    SPECTATORS.forEach((sp, i) => {
      const pose = this.npcPoses[i]!;
      this.poseSolver.solve(
        {
          characterId: sp.cid,
          rootX: sp.x,
          rootY: 0,
          rootZ: sp.z,
          baseYaw: sp.yaw,
          clock: this.clock + i * 0.7,
          reaction: snap.lastCallout === 'CORNHOLE!' ? 'spare' : 'watching',
          reactionTime: this.clock % 2,
          swingProgress: 0,
          seedOffset: i * 1.1,
        },
        pose,
      );
      this.parts.write(1 + i, pose);
    });
    this.crowd.write(this.npcPoses);
    this.parts.commit();

    // Update beanbags
    const count = Math.min(MAX_BAGS, snap.bags.length);
    this.bagsInstanced.count = count;
    for (let i = 0; i < count; i++) {
      const b = snap.bags[i]!;
      this.tmpPos.set(b.x, b.y, b.z);
      this.tmpEuler.set(b.rotX, 0, b.rotZ);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(1.12);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.bagsInstanced.setMatrixAt(i, this.tmpMat);
      this.tmpColor.set(getThemeColorById(b.themeColor).hex);
      this.bagsInstanced.setColorAt(i, this.tmpColor);
      this.shadows.place(this.firstPropShadow + i, b, floorUnderBag(b), 0.42);
    }
    for (let i = count; i < MAX_BAGS; i++) this.shadows.hide(this.firstPropShadow + i);
    this.bagsInstanced.instanceMatrix.needsUpdate = true;
    if (this.bagsInstanced.instanceColor) this.bagsInstanced.instanceColor.needsUpdate = true;

    // Darts-style trembling spread reticle flush on the sloped wooden board
    const showReticle = snap.phase === 'aiming';
    this.aimReticleGroup.visible = showReticle;
    if (showReticle) {
      const pulse = 1 + Math.sin(this.clock * 7.5) * 0.04;
      const rScale = snap.spreadRadius * pulse;
      const rz = snap.reticleZ;
      this.aimReticleGroup.position.set(snap.reticleX, getCornholeBoardSurfaceY(rz) + 0.022, rz);
      this.aimReticleGroup.scale.setScalar(rScale);
      const hex = getThemeColorById(active.themeColor).hex;
      this.reticleRingMat.color.set(hex);
      this.reticleFillMat.color.set(hex);
    }

    // Particles
    stepDrift(this.particles, this.pVel, dt, 7.5, 0.05);

    // Choreographed camera: behind hero when aiming, smoothly tracks flying bag onto the board
    const activeBag = snap.activeBagId ? snap.bags.find((b) => b.id === snap.activeBagId) : null;
    const tCamX = activeBag ? activeBag.x * 0.35 : snap.lateralOffset * 0.45;
    const tCamY = activeBag ? 2.35 : 1.78;
    const tCamZ = activeBag ? Math.max(-2.1, activeBag.z * 0.42 + 2.45) : 2.95;
    const tLookX = activeBag ? activeBag.x * 0.6 : 0;
    const tLookY = activeBag ? Math.max(0.25, activeBag.y * 0.5) : 0.45;
    const tLookZ = CORNHOLE_BOARD.centerZ;
    const k = 1 - Math.exp(-5.0 * dt);
    this.camX += (tCamX - this.camX) * k;
    this.camY += (tCamY - this.camY) * k;
    this.camZ += (tCamZ - this.camZ) * k;
    this.lookX += (tLookX - this.lookX) * k;
    this.lookY += (tLookY - this.lookY) * k;
    this.lookZ += (tLookZ - this.lookZ) * k;
    this.camera.position.set(this.camX, this.camY, this.camZ);
    this.camera.lookAt(this.lookX, this.lookY, this.lookZ);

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
