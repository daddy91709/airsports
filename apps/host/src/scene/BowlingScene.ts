import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BOWLING_CONSTANTS,
  getStandardPinRack,
  type BowlingSnapshot,
  type RollRecordResult,
} from '@airsports/game-core';
import {
  CHARACTER_CATALOG,
  THEME_COLOR_CATALOG,
  type CharacterId,
  type ThemeColorId,
  getThemeColorById,
} from '@airsports/protocol';
import {
  ALL_LANE_X,
  NeighborLaneSimulator,
  buildAlleyEnvironment,
  type AlleyStaticBuild,
} from './alleyEnvironment.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createAllFoodGeometries,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import {
  createBallTextureForTheme,
  createContactShadowTexture,
  createLaneTexture,
  createPinTexture,
} from './textures.js';

export interface RenderTelemetry {
  drawCalls: number;
  triangles: number;
  fps: number;
  cameraMode: 'aiming' | 'follow' | 'impact' | 'reset' | 'celebration';
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface AmbientNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  baseYaw: number;
  idleReaction: 'seated_idle' | 'standing_cheer';
  cheerReaction: 'seated_cheer' | 'standing_cheer';
  seedOffset: number;
}

const MAX_TRAIL_POINTS = 180;
const PARTICLE_COUNT = 140;
const TOTAL_PINS = 50; // 10 hero + 40 neighbor (4 lanes x 10)
const TOTAL_SWEEPERS = 5; // 1 hero + 4 neighbor

const AMBIENT_SPECTATORS: readonly AmbientNpcSpec[] = [
  // Two standing sideline fans near outer ball-return stations (visible in aiming & celebration!)
  {
    characterId: 'gyoza',
    x: -3.225,
    y: 0,
    z: -0.35,
    baseYaw: 0.42,
    idleReaction: 'standing_cheer',
    cheerReaction: 'standing_cheer',
    seedOffset: 0.6,
  },
  {
    characterId: 'hotdog',
    x: 3.225,
    y: 0,
    z: -0.35,
    baseYaw: -0.42,
    idleReaction: 'standing_cheer',
    cheerReaction: 'standing_cheer',
    seedOffset: 1.9,
  },
  // Four seated spectators in the visible left & right sideline booths cheering the lanes!
  {
    characterId: 'onigiri',
    x: -5.75,
    y: 0,
    z: -1.75,
    baseYaw: Math.PI * 0.44,
    idleReaction: 'seated_idle',
    cheerReaction: 'seated_cheer',
    seedOffset: 2.7,
  },
  {
    characterId: 'gyoza',
    x: -5.75,
    y: 0,
    z: -5.45,
    baseYaw: Math.PI * 0.48,
    idleReaction: 'seated_idle',
    cheerReaction: 'seated_cheer',
    seedOffset: 3.4,
  },
  {
    characterId: 'burger',
    x: 5.75,
    y: 0,
    z: -1.75,
    baseYaw: -Math.PI * 0.44,
    idleReaction: 'seated_idle',
    cheerReaction: 'seated_cheer',
    seedOffset: 4.2,
  },
  {
    characterId: 'nigiri',
    x: 5.75,
    y: 0,
    z: -5.45,
    baseYaw: -Math.PI * 0.48,
    idleReaction: 'seated_idle',
    cheerReaction: 'seated_cheer',
    seedOffset: 5.1,
  },
];

const TOTAL_CHARACTERS = 1 + 4 + AMBIENT_SPECTATORS.length; // 11 total

/**
 * Builds an exact USBC-proportioned procedural bowling pin LatheGeometry (0.381m tall,
 * 0.0603m max radius, origin at flat base y = 0) with ~460 triangles.
 */
function createUsbcPinGeometry(): THREE.LatheGeometry {
  const profile: Array<[number, number]> = [
    [0.0, 0.0],
    [0.0286, 0.0],
    [0.032, 0.015],
    [0.044, 0.055],
    [0.057, 0.10],
    [0.0603, 0.125],
    [0.056, 0.16],
    [0.045, 0.195],
    [0.031, 0.235],
    [0.0228, 0.265],
    [0.0245, 0.295],
    [0.0318, 0.335],
    [0.0305, 0.358],
    [0.021, 0.374],
    [0.0, 0.381],
  ];

  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geom = new THREE.LatheGeometry(points, 16);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Stylized mechanical pinsetter rake guard (front orange bumper plate + metallic side arms).
 */
function createPinsetterSweeperGeometry(): THREE.BufferGeometry {
  const bar = new THREE.BoxGeometry(1.18, 0.15, 0.08).toNonIndexed();
  const topLip = new THREE.BoxGeometry(1.22, 0.04, 0.11).toNonIndexed();
  topLip.translate(0, 0.085, 0.01);
  const leftArm = new THREE.BoxGeometry(0.055, 0.42, 0.06).toNonIndexed();
  leftArm.translate(-0.56, 0.26, 0.01);
  const rightArm = new THREE.BoxGeometry(0.055, 0.42, 0.06).toNonIndexed();
  rightArm.translate(0.56, 0.26, 0.01);
  const merged = mergeGeometries([bar, topLip, leftArm, rightArm], false);
  bar.dispose();
  topLip.dispose();
  leftArm.dispose();
  rightArm.dispose();
  if (!merged) throw new Error('Failed to build pinsetter sweeper geometry');
  merged.computeVertexNormals();
  return merged;
}

/**
 * Stylized mechanical pinsetter rack carrier deck (triangular steel carrier + 10 pin-cup collars
 * + twin vertical lift pistons), centered at `(0, tableY, 0)` where `tableY = 0.38` grips the tips
 * of standing pins (`y = 0..0.381`).
 */
function createPinsetterTableGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rack = getStandardPinRack();

  // Main triangular carrier plate matching USBC pin triangle:
  // rotateX(+PI/2) maps shape +Y -> +Z (camera), -Y -> -Z (down lane / back row pins 7-10).
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.14);      // apex over headpin (pin 1, z = -18.15)
  shape.lineTo(-0.62, -0.96); // back left over pin 7 (z = -19.25)
  shape.lineTo(0.62, -0.96);  // back right over pin 10 (z = -19.25)
  shape.closePath();
  const deck = new THREE.ExtrudeGeometry(shape, { depth: 0.045, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.01, bevelSegments: 1 });
  deck.rotateX(Math.PI / 2);
  deck.translate(0, 0.065, -BOWLING_CONSTANTS.LANE_LENGTH);
  parts.push(deck.toNonIndexed());
  deck.dispose();

  // 10 pin-cup grip collars directly over the exact USBC pin spots
  for (const pin of rack) {
    const cup = new THREE.CylinderGeometry(0.052, 0.062, 0.085, 8).toNonIndexed();
    cup.translate(pin.x, -0.01, pin.z);
    parts.push(cup);
  }

  // Twin vertical lift pistons extending up into the masking hood
  for (const side of [-1, 1] as const) {
    const rod = new THREE.CylinderGeometry(0.028, 0.028, 0.85, 8).toNonIndexed();
    rod.translate(side * 0.24, 0.46, -BOWLING_CONSTANTS.LANE_LENGTH - 0.45);
    parts.push(rod);
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to build pinsetter table geometry');
  merged.computeVertexNormals();
  return merged;
}

/**
 * High-performance 60fps stylized Three.js Bowling Renderer.
 * Features all 8 cute low-poly food characters with stylized black limbs & expressive eyes,
 * themed player bowling balls, 5-lane real bowling alley with live simulated neighbor games,
 * ambient food NPCs, and < 35 draw calls.
 */
export class BowlingScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private alleyBuild!: AlleyStaticBuild;
  private neighborSim = new NeighborLaneSimulator();

  // Ball, pins, sweepers, guides
  private ballMesh!: THREE.Mesh;
  private ballTextureCache = new Map<ThemeColorId, THREE.CanvasTexture>();
  private activeBallTheme: ThemeColorId = 'sky';
  private ballShadow!: THREE.Mesh;
  private pinInstanced!: THREE.InstancedMesh;
  private pinShadowInstanced!: THREE.InstancedMesh;
  private sweeperInstanced!: THREE.InstancedMesh;
  private pinsetterTableInstanced!: THREE.InstancedMesh;
  private neighborBallsInstanced!: THREE.InstancedMesh;
  private readonly standardRack = getStandardPinRack();
  private loadedCharacterGlbs = new Set<CharacterId>();
  private trailLine!: THREE.Line;
  private trailPositions!: Float32Array;
  private aimGuideLine!: THREE.Line;
  private aimGuidePositions!: Float32Array;
  private aimArrowMesh!: THREE.Mesh;

  // Low-poly food characters & shared instanced limbs/eyes
  private foodGeos!: Record<CharacterId, THREE.BufferGeometry>;
  private foodMat!: THREE.MeshStandardMaterial;
  private heroBodyMesh!: THREE.Mesh;
  private heroCrownMesh!: THREE.Mesh;
  private leaderPlayerId: string | null = null;
  private activeHeroCharId: CharacterId = 'pizza';
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbsInstanced!: THREE.InstancedMesh;
  private sharedExtremitiesInstanced!: THREE.InstancedMesh;
  private sharedEyesInstanced!: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private heroPose: CharacterFrameOutput;
  private npcPoses: CharacterFrameOutput[];

  // Hero animation & reaction state
  private clock = 0;
  private prevPhase: BowlingSnapshot['phase'] = 'aiming';
  private heroReaction: CharacterReaction = 'aiming';
  private heroReactionTime = 0;
  private reactionHoldTimer = 0;
  private reactionPlayerId: string | null = null;
  private crowdCheerTimer = 0;
  private heroX = -0.3;
  private heroZ = 0.18;
  private lastHeroYaw = Math.PI * 0.78;
  private showcaseOverride: {
    characterId: CharacterId;
    themeColor?: ThemeColorId;
    reaction: CharacterReaction;
    reactionTime: number;
    faceCamera?: boolean;
    showCrown?: boolean;
  } | null = null;

  // Celebration particles (1 draw call)
  private particlePoints!: THREE.Points;
  private particlePositions!: Float32Array;
  private particles: BurstParticle[] = [];
  private particlesActive = false;

  // Reusable math scratch objects (zero per-frame GC allocations)
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly flatShadowQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI / 2,
  );
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly camTargetPos = new THREE.Vector3();
  private readonly camTargetLook = new THREE.Vector3();
  private readonly camCurrentLook = new THREE.Vector3(0, 0.35, -10.5);

  private cameraMode: RenderTelemetry['cameraMode'] = 'aiming';
  private fpsSamples = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private resizeObserver: ResizeObserver;
  private laneTex!: THREE.CanvasTexture;

  constructor(private readonly container: HTMLElement) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = Array.from({ length: TOTAL_CHARACTERS - 1 }, () =>
      this.poseSolver.createOutput(),
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#111930');
    this.scene.fog = new THREE.Fog('#111930', 26, 56);

    this.camera = new THREE.PerspectiveCamera(
      50,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      75,
    );
    this.camera.position.set(0, 1.52, 3.4);
    this.camera.lookAt(this.camCurrentLook);

    this.setupLights();
    this.buildEnvironment();
    this.buildBallPinsAndSweepers();
    this.buildCharactersAndNpcs();
    this.buildTrailAndAimGuide();
    this.buildParticles();

    void this.tryLoadOptimizedPinGlb();
    void this.tryLoadBlenderCharacterGlbs();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    window.addEventListener('resize', this.handleResize);
  }

  private setupLights(): void {
    // Warm cozy bowling hall hemisphere lighting
    const hemi = new THREE.HemisphereLight('#fff4e6', '#1e293b', 1.25);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff7ed', 1.35);
    key.position.set(4.8, 10.2, 6.0);
    this.scene.add(key);

    // Warm approach accent light so the cute food characters & seating glow warmly
    const approachLight = new THREE.PointLight('#fde68a', 6.5, 13, 1.5);
    approachLight.position.set(0, 3.2, 2.2);
    this.scene.add(approachLight);

    // Crisp pin-deck spotlight
    const pinSpot = new THREE.PointLight('#f0f9ff', 10.0, 14, 1.5);
    pinSpot.position.set(0, 2.45, -18.2);
    this.scene.add(pinSpot);
  }

  private buildEnvironment(): void {
    this.laneTex = createLaneTexture();
    this.alleyBuild = buildAlleyEnvironment(this.laneTex);
    this.scene.add(this.alleyBuild.laneInstanced);
    this.scene.add(this.alleyBuild.staticMesh);
    this.scene.add(this.alleyBuild.emissiveMesh);
    this.scene.add(this.alleyBuild.signageMesh);
  }

  private buildBallPinsAndSweepers(): void {
    const C = BOWLING_CONSTANTS;
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });

    // Pre-generate themed bowling ball textures for all 8 ThemeColorId options
    for (const spec of THEME_COLOR_CATALOG) {
      this.ballTextureCache.set(spec.id, createBallTextureForTheme(spec.id));
    }
    this.activeBallTheme = 'sky';
    const ballGeo = new THREE.SphereGeometry(C.BALL_RADIUS, 26, 20);
    const ballMat = new THREE.MeshStandardMaterial({
      map: this.ballTextureCache.get('sky'),
      roughness: 0.14,
      metalness: 0.14,
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.scene.add(this.ballMesh);

    // Hero ball contact shadow
    this.ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), shadowMat);
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.004;
    this.scene.add(this.ballShadow);

    // 50 USBC Pins (10 hero + 40 neighbor) via ONE InstancedMesh (1 draw call!)
    const pinGeo = createUsbcPinGeometry();
    const pinMat = new THREE.MeshStandardMaterial({
      map: createPinTexture(),
      roughness: 0.22,
      metalness: 0.05,
    });
    this.pinInstanced = new THREE.InstancedMesh(pinGeo, pinMat, TOTAL_PINS);
    this.pinInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pinInstanced.frustumCulled = false;
    this.scene.add(this.pinInstanced);

    // 50 Pin contact shadows via ONE InstancedMesh (1 draw call!)
    this.pinShadowInstanced = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.18, 0.18),
      shadowMat,
      TOTAL_PINS,
    );
    this.pinShadowInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pinShadowInstanced.frustumCulled = false;
    this.scene.add(this.pinShadowInstanced);

    // 5 Pinsetter Sweepers (1 hero + 4 neighbor) via ONE InstancedMesh (1 draw call!)
    const sweeperGeo = createPinsetterSweeperGeometry();
    const sweeperMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.3,
      metalness: 0.35,
    });
    this.sweeperInstanced = new THREE.InstancedMesh(sweeperGeo, sweeperMat, TOTAL_SWEEPERS);
    this.sweeperInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sweeperInstanced.frustumCulled = false;
    this.scene.add(this.sweeperInstanced);

    // 5 Pinsetter Rack Carrier Tables (1 hero + 4 neighbor) via ONE InstancedMesh (1 draw call!)
    const tableGeo = createPinsetterTableGeometry();
    const tableMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.28,
      metalness: 0.65,
    });
    this.pinsetterTableInstanced = new THREE.InstancedMesh(tableGeo, tableMat, TOTAL_SWEEPERS);
    this.pinsetterTableInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pinsetterTableInstanced.frustumCulled = false;
    this.scene.add(this.pinsetterTableInstanced);

    // Neighbor rolling balls (4) + decorative rack balls (12) via ONE InstancedMesh (1 draw call!)
    const rackCount = this.alleyBuild.rackBallPositions.length;
    const totalAuxBalls = rackCount + this.neighborSim.lanes.length;
    const auxBallGeo = new THREE.SphereGeometry(C.BALL_RADIUS, 16, 12);
    const auxBallMat = new THREE.MeshStandardMaterial({
      roughness: 0.18,
      metalness: 0.16,
    });
    this.neighborBallsInstanced = new THREE.InstancedMesh(auxBallGeo, auxBallMat, totalAuxBalls);
    this.neighborBallsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.neighborBallsInstanced.frustumCulled = false;

    const c = new THREE.Color();
    // Place static rack balls once
    this.alleyBuild.rackBallPositions.forEach((rb, idx) => {
      this.tmpMat.makeTranslation(rb.x, rb.y, rb.z);
      this.neighborBallsInstanced.setMatrixAt(idx, this.tmpMat);
      c.set(rb.color);
      this.neighborBallsInstanced.setColorAt(idx, c);
    });
    // Set colors for the 4 live neighbor rolling balls
    this.neighborSim.lanes.forEach((lane, idx) => {
      c.set(lane.ballColor);
      this.neighborBallsInstanced.setColorAt(rackCount + idx, c);
    });
    this.neighborBallsInstanced.instanceMatrix.needsUpdate = true;
    if (this.neighborBallsInstanced.instanceColor) {
      this.neighborBallsInstanced.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.neighborBallsInstanced);
  }

  private buildCharactersAndNpcs(): void {
    this.foodGeos = createAllFoodGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.05,
      flatShading: false,
    });

    // 1. Active Player Hero Food Character (1 draw call)
    this.activeHeroCharId = 'pizza';
    this.heroBodyMesh = new THREE.Mesh(this.foodGeos.pizza, this.foodMat);
    this.heroBodyMesh.frustumCulled = false;
    this.scene.add(this.heroBodyMesh);

    // 1b. Golden Champion Crown worn by the #1 leaderboard leader (1 draw call when visible)
    const crownGeo = createGoldenCrownGeometry();
    const crownMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.58,
    });
    this.heroCrownMesh = new THREE.Mesh(crownGeo, crownMat);
    this.heroCrownMesh.visible = false;
    this.heroCrownMesh.frustumCulled = false;
    this.scene.add(this.heroCrownMesh);

    // 2. Group all 10 ambient NPCs (4 neighbor bowlers + 6 spectators) by CharacterId
    // so duplicate species share 1 InstancedMesh (only 7 draw calls total for 10 NPC bodies!)
    const npcSpeciesSlots = new Map<CharacterId, number[]>();
    const allNpcCharIds: CharacterId[] = [
      ...this.neighborSim.lanes.map((l) => l.characterId),
      ...AMBIENT_SPECTATORS.map((s) => s.characterId),
    ];
    allNpcCharIds.forEach((charId, npcIdx) => {
      const arr = npcSpeciesSlots.get(charId) ?? [];
      arr.push(npcIdx);
      npcSpeciesSlots.set(charId, arr);
    });

    for (const [charId, slots] of npcSpeciesSlots.entries()) {
      const im = new THREE.InstancedMesh(this.foodGeos[charId], this.foodMat, slots.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(charId, { mesh: im, slots });
    }

    // 3. Shared stylized black limbs across ALL 11 characters (1 draw call!)
    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 14);
    const blackLimbMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.46,
      metalness: 0.08,
    });
    this.sharedLimbsInstanced = new THREE.InstancedMesh(
      limbGeo,
      blackLimbMat,
      TOTAL_CHARACTERS * 8,
    );
    this.sharedLimbsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sharedLimbsInstanced.frustumCulled = false;
    this.scene.add(this.sharedLimbsInstanced);

    // 4. Shared stylized black hands & feet across ALL 11 characters (1 draw call!)
    const extGeo = new THREE.SphereGeometry(1, 16, 12);
    this.sharedExtremitiesInstanced = new THREE.InstancedMesh(
      extGeo,
      blackLimbMat,
      TOTAL_CHARACTERS * 4,
    );
    this.sharedExtremitiesInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sharedExtremitiesInstanced.frustumCulled = false;
    this.scene.add(this.sharedExtremitiesInstanced);

    // 5. Shared big expressive eyes across ALL 11 characters (1 draw call!)
    const eyeGeo = createSharedEyeballGeometry();
    const eyeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.06,
    });
    this.sharedEyesInstanced = new THREE.InstancedMesh(
      eyeGeo,
      eyeMat,
      TOTAL_CHARACTERS * 2,
    );
    this.sharedEyesInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sharedEyesInstanced.frustumCulled = false;
    this.scene.add(this.sharedEyesInstanced);
  }

  private async tryLoadOptimizedPinGlb(): Promise<void> {
    try {
      const resp = await fetch('/assets/bowling_pin.glb', { method: 'HEAD' });
      if (!resp.ok) return;
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync('/assets/bowling_pin.glb');
      let foundGeo: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((obj) => {
        if (!foundGeo && obj instanceof THREE.Mesh && obj.geometry) {
          foundGeo = obj.geometry;
        }
      });
      if (foundGeo) {
        const oldGeo = this.pinInstanced.geometry;
        this.pinInstanced.geometry = foundGeo;
        oldGeo.dispose();
      }
    } catch {
      // Procedural USBC LatheGeometry remains seamlessly active
    }
  }

  private async tryLoadBlenderCharacterGlbs(): Promise<void> {
    const loader = new GLTFLoader();
    await Promise.all(
      CHARACTER_CATALOG.map(async (spec) => {
        const url = `/assets/characters/${spec.id}.glb`;
        try {
          const gltf = await loader.loadAsync(url);
          const parts: THREE.BufferGeometry[] = [];
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.geometry) {
              // Keep Blender's exported indexed mesh & smooth vertex normals intact.
              const g = obj.geometry.clone();
              if (!g.getAttribute('color')) {
                g.dispose();
                return;
              }
              g.deleteAttribute('uv');
              if (!g.getAttribute('normal')) {
                g.computeVertexNormals();
              }
              parts.push(g);
            }
          });
          if (parts.length === 0) return;
          let finalGeo: THREE.BufferGeometry | null;
          if (parts.length === 1) {
            finalGeo = parts[0]!;
          } else {
            // Only un-index when merging multiple primitives; exported normals stay preserved.
            const mergeInputs = parts.map((p) => {
              if (!p.index) return p;
              const ni = p.toNonIndexed();
              p.dispose();
              return ni;
            });
            finalGeo = mergeGeometries(mergeInputs, false);
            for (const p of mergeInputs) p.dispose();
          }
          if (!finalGeo) return;
          finalGeo.computeBoundingSphere();

          const oldGeo = this.foodGeos[spec.id];
          this.foodGeos[spec.id] = finalGeo;
          if (this.activeHeroCharId === spec.id) {
            this.heroBodyMesh.geometry = finalGeo;
          }
          const npcGroup = this.npcBodyGroups.get(spec.id);
          if (npcGroup) {
            npcGroup.mesh.geometry = finalGeo;
          }
          oldGeo.dispose();
          this.loadedCharacterGlbs.add(spec.id);
        } catch {
          // Procedural fallback geometry stays seamlessly active if GLB is unavailable
        }
      }),
    );
  }

  public getLoadedCharacterGlbs(): CharacterId[] {
    return Array.from(this.loadedCharacterGlbs);
  }

  private buildTrailAndAimGuide(): void {
    this.trailPositions = new Float32Array(MAX_TRAIL_POINTS * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.88,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.trailLine.frustumCulled = false;
    this.scene.add(this.trailLine);

    const aimSegments = 28;
    this.aimGuidePositions = new Float32Array(aimSegments * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimGuidePositions, 3));
    const aimMat = new THREE.LineBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.92,
    });
    this.aimGuideLine = new THREE.Line(aimGeo, aimMat);
    this.aimGuideLine.frustumCulled = false;
    this.scene.add(this.aimGuideLine);

    const coneGeo = new THREE.ConeGeometry(0.068, 0.22, 10);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
    this.aimArrowMesh = new THREE.Mesh(coneGeo, coneMat);
    this.scene.add(this.aimArrowMesh);
  }

  private buildParticles(): void {
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const colors = new Float32Array(PARTICLE_COUNT * 3);
    const palette = [
      new THREE.Color('#facc15'),
      new THREE.Color('#38bdf8'),
      new THREE.Color('#fb7185'),
      new THREE.Color('#4ade80'),
      new THREE.Color('#a78bfa'),
    ];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = palette[i % palette.length]!;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
    });
    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.visible = false;
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);
  }

  public triggerCelebrationBurst(isBig: boolean): void {
    this.particlesActive = true;
    this.particlePoints.visible = true;
    const count = isBig ? PARTICLE_COUNT : Math.floor(PARTICLE_COUNT * 0.65);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      if (i < count) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (isBig ? 2.2 : 1.5) + Math.random() * 2.5;
        // Split confetti between the pin deck AND gently behind/around the celebrating bowler
        // (offset -Z so particles sparkle around the character without blocking the camera lens)
        const atBowler = i % 2 === 0;
        p.x = (atBowler ? this.heroX : 0) + (Math.random() - 0.5) * 0.85;
        p.y = (atBowler ? 0.68 : 0.35) + Math.random() * 0.35;
        p.z = (atBowler ? this.heroZ - 0.55 : -18.4) + (Math.random() - 0.5) * 0.6;
        p.vx = Math.cos(angle) * speed * 0.75;
        p.vy = 2.2 + Math.random() * 2.4;
        p.vz = Math.sin(angle) * speed * 0.5;
        p.life = 1.35 + Math.random() * 0.7;
      } else {
        p.life = 0;
        p.y = -20;
      }
    }
  }

  /**
   * Triggers a specific character & crowd reaction animation for every bowling outcome.
   */
  public triggerRollReaction(result: RollRecordResult): void {
    this.reactionPlayerId = result.playerId;
    this.heroReactionTime = 0;
    this.reactionHoldTimer = 2.1;

    if (result.callout === 'TURKEY!') {
      this.heroReaction = 'turkey';
      this.crowdCheerTimer = 2.8;
      this.triggerCelebrationBurst(true);
    } else if (result.callout === 'DOUBLE!') {
      this.heroReaction = 'double';
      this.crowdCheerTimer = 2.6;
      this.triggerCelebrationBurst(true);
    } else if (result.isStrike) {
      this.heroReaction = 'strike';
      this.crowdCheerTimer = 2.4;
      this.triggerCelebrationBurst(true);
    } else if (result.isSplitSpare) {
      this.heroReaction = 'split_spare';
      this.crowdCheerTimer = 3.0;
      this.triggerCelebrationBurst(true);
    } else if (result.isSpare) {
      this.heroReaction = 'spare';
      this.crowdCheerTimer = 2.2;
      this.triggerCelebrationBurst(false);
    } else if (result.isSplit) {
      this.heroReaction = 'split';
      this.reactionHoldTimer = 2.0;
    } else if (result.isGutter) {
      this.heroReaction = 'gutter';
      this.reactionHoldTimer = 1.9;
    } else {
      this.heroReaction = 'open';
      this.reactionHoldTimer = 1.4;
    }
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  /**
   * Optional debug/test showcase hook to inspect any food character & reaction pose cleanly.
   */
  public setShowcaseOverride(
    opts: {
      characterId: CharacterId;
      themeColor?: ThemeColorId;
      reaction: CharacterReaction;
      reactionTime?: number;
      faceCamera?: boolean;
      showCrown?: boolean;
    } | null,
  ): void {
    if (!opts) {
      this.showcaseOverride = null;
      return;
    }
    this.showcaseOverride = {
      characterId: opts.characterId,
      themeColor: opts.themeColor,
      reaction: opts.reaction,
      reactionTime: opts.reactionTime ?? 0.55,
      faceCamera: opts.faceCamera ?? true,
      showCrown: opts.showCrown ?? false,
    };
  }

  public getDisplayedHeroCharacter(): CharacterId {
    return this.activeHeroCharId;
  }

  private writeCharacterSharedInstances(charSlot: number, pose: CharacterFrameOutput): void {
    // 8 stylized black limb segments
    const limbBase = charSlot * 8;
    for (let s = 0; s < 8; s++) {
      const seg = pose.segments[s]!;
      composeLimbSegmentMatrix(seg.start, seg.end, seg.radius, this.tmpMat);
      this.sharedLimbsInstanced.setMatrixAt(limbBase + s, this.tmpMat);
    }

    // 4 black hands & feet
    const extBase = charSlot * 4;
    for (let e = 0; e < 4; e++) {
      const ext = pose.extremities[e]!;
      this.tmpMat.compose(ext.pos, pose.bodyQuat, ext.scale);
      this.sharedExtremitiesInstanced.setMatrixAt(extBase + e, this.tmpMat);
    }

    // 2 big expressive eyes
    const eyeBase = charSlot * 2;
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.sharedEyesInstanced.setMatrixAt(eyeBase, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.sharedEyesInstanced.setMatrixAt(eyeBase + 1, this.tmpMat);
  }

  public update(snapshot: BowlingSnapshot, dtSeconds: number): void {
    this.clock += dtSeconds;
    if (this.crowdCheerTimer > 0) {
      this.crowdCheerTimer = Math.max(0, this.crowdCheerTimer - dtSeconds);
    }
    if (this.reactionHoldTimer > 0) {
      this.reactionHoldTimer = Math.max(0, this.reactionHoldTimer - dtSeconds);
    }

    // Select which player's food character & themed ball to display:
    // During 'resetting', keep showing the player who actually threw (`reactionPlayerId`)
    // even if `scorer.recordRoll()` already rotated `activePlayerIndex` to the next player!
    // During 'game_over', showcase the highest-scoring winner.
    let displayPlayer = snapshot.players[snapshot.activePlayerIndex];
    if (snapshot.phase === 'resetting' && this.reactionPlayerId) {
      displayPlayer =
        snapshot.players.find((pl) => pl.playerId === this.reactionPlayerId) ?? displayPlayer;
    } else if (snapshot.phase === 'game_over' && snapshot.players.length > 0) {
      displayPlayer = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore)[0];
    }

    const desiredTheme: ThemeColorId =
      this.showcaseOverride?.themeColor ?? displayPlayer?.themeColor ?? 'sky';
    const desiredChar: CharacterId =
      this.showcaseOverride?.characterId ?? displayPlayer?.characterId ?? 'pizza';

    // 1. Apply active player's chosen theme color to the bowling ball & aim guide
    if (desiredTheme !== this.activeBallTheme) {
      this.activeBallTheme = desiredTheme;
      const tex = this.ballTextureCache.get(desiredTheme) ?? this.ballTextureCache.get('sky')!;
      const mat = this.ballMesh.material as THREE.MeshStandardMaterial;
      mat.map = tex;
      mat.needsUpdate = true;
    }
    const themeSpec = getThemeColorById(desiredTheme);

    // 2. Apply active player's chosen low-poly food character geometry
    if (desiredChar !== this.activeHeroCharId && this.foodGeos[desiredChar]) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.foodGeos[desiredChar];
    }

    // 3. Advance hero character state machine
    if (snapshot.phase !== this.prevPhase) {
      if (snapshot.phase === 'rolling') {
        this.heroReaction = 'follow_through';
        this.heroReactionTime = 0;
        this.reactionHoldTimer = 0;
      } else if (snapshot.phase === 'aiming') {
        this.heroReaction = 'aiming';
        this.heroReactionTime = 0;
        this.reactionHoldTimer = 0;
        this.reactionPlayerId = null;
      }
      this.prevPhase = snapshot.phase;
    }
    this.heroReactionTime += dtSeconds;
    if (
      snapshot.phase === 'rolling' &&
      this.heroReaction === 'follow_through' &&
      this.heroReactionTime > 0.48
    ) {
      this.heroReaction = 'watching';
      this.heroReactionTime = 0;
    }

    // Compute hero character position & facing yaw (standing cleanly behind foul line, above bottom HUD)
    const targetHeroX = snapshot.aim.lateralOffsetM - 0.30;
    const targetHeroZ = 0.18;
    this.heroX += (targetHeroX - this.heroX) * Math.min(1, dtSeconds * 12);
    this.heroZ += (targetHeroZ - this.heroZ) * Math.min(1, dtSeconds * 12);

    const isReacting =
      Boolean(this.showcaseOverride?.faceCamera) ||
      snapshot.phase === 'resetting' ||
      (snapshot.phase === 'game_over' && this.reactionHoldTimer > 0);
    // Face 3/4 down the lane while aiming/watching so TV sees swinging ball cleanly;
    // turn immediately toward camera (+Z) on celebration/reaction!
    const targetYaw = isReacting ? 0.14 : Math.PI * 0.78;
    if (isReacting && Math.abs(this.lastHeroYaw - targetYaw) > 1.2) {
      this.lastHeroYaw = targetYaw;
    } else {
      this.lastHeroYaw += (targetYaw - this.lastHeroYaw) * Math.min(1, dtSeconds * 9);
    }

    const activeReaction: CharacterReaction = this.showcaseOverride
      ? this.showcaseOverride.reaction
      : snapshot.phase === 'game_over'
        ? 'strike'
        : this.heroReaction;
    const activeReactionTime = this.showcaseOverride
      ? this.showcaseOverride.reactionTime
      : this.heroReactionTime;

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: this.heroX,
        rootY: 0,
        rootZ: this.heroZ,
        baseYaw: this.lastHeroYaw,
        reaction: activeReaction,
        reactionTime: activeReactionTime,
        clock: this.clock,
        swingProgress: snapshot.aim.swingProgress,
        seedOffset: 0,
      },
      this.heroPose,
    );

    // Apply hero body transform + shared limbs/eyes at slot 0
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeCharacterSharedInstances(0, this.heroPose);

    // Royal Golden Crown perched atop the #1 party leader's head
    const showHeroCrown = Boolean(
      this.showcaseOverride?.showCrown ||
        (this.leaderPlayerId && displayPlayer?.playerId === this.leaderPlayerId),
    );
    this.heroCrownMesh.visible = showHeroCrown;
    if (showHeroCrown) {
      const anchor = getCharacterAnchor(this.activeHeroCharId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(
        0,
        (anchor.crownY + bob) * this.heroPose.bodyScale.y,
        0,
      );
      this.tmpPos.applyQuaternion(this.heroPose.bodyQuat);
      this.heroCrownMesh.position.copy(this.heroPose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.heroCrownMesh.quaternion.copy(this.heroPose.bodyQuat).multiply(this.tmpQuat);
      this.heroCrownMesh.scale.setScalar(1.05);
    }

    // 4. Update active player's themed bowling ball!
    // During 'aiming', the ball sits visibly in the food character's swinging black right hand!
    const b = snapshot.ball;
    if (this.showcaseOverride && this.showcaseOverride.reaction !== 'aiming') {
      this.ballMesh.visible = false;
      this.ballShadow.visible = false;
    } else if (snapshot.phase === 'aiming') {
      const hand = this.heroPose.rightHandWorld;
      // Nudge slightly outward from the hand so the ball never clips the character's arm or body
      this.ballMesh.position.set(
        hand.x + 0.06,
        Math.max(BOWLING_CONSTANTS.BALL_RADIUS, hand.y - 0.04),
        hand.z - 0.05,
      );
      this.ballMesh.rotation.set(
        -snapshot.aim.swingProgress * 1.1,
        snapshot.aim.aimAngleRad,
        0,
      );
      this.ballMesh.visible = true;
      this.ballShadow.visible = true;
      this.ballShadow.position.set(this.ballMesh.position.x, 0.004, this.ballMesh.position.z);
    } else {
      this.ballMesh.position.set(b.position.x, b.position.y, b.position.z);
      this.ballMesh.quaternion.set(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w);
      this.ballMesh.visible = b.position.z > BOWLING_CONSTANTS.PIT_BACK_Z - 0.3;
      this.ballShadow.visible = !b.inPit && b.position.y < 0.45;
      this.ballShadow.position.set(
        b.position.x,
        b.inGutter ? BOWLING_CONSTANTS.GUTTER_FLOOR_Y + 0.005 : 0.004,
        b.position.z,
      );
    }

    // 5. Update live simulated neighboring lanes & ambient food NPCs
    this.neighborSim.update(dtSeconds);

    // Neighbor bowlers (NPC indices 0..3)
    const rackCount = this.alleyBuild.rackBallPositions.length;
    for (let li = 0; li < this.neighborSim.lanes.length; li++) {
      const lane = this.neighborSim.lanes[li]!;
      const pose = this.npcPoses[li]!;
      const reacting = lane.phase === 'celebrate';
      this.poseSolver.solve(
        {
          characterId: lane.characterId,
          rootX: lane.laneX - 0.28,
          rootY: 0,
          rootZ: 0.18,
          baseYaw: reacting ? 0.1 : Math.PI * 0.88,
          reaction: lane.npcReaction,
          reactionTime: lane.npcReactionTime,
          clock: this.clock,
          swingProgress: lane.npcSwingProgress,
          seedOffset: (li + 1) * 1.37,
        },
        pose,
      );
      this.writeCharacterSharedInstances(1 + li, pose);

      // Update neighbor lane's rolling ball instance
      if (lane.ballVisible) {
        if (lane.phase === 'aiming') {
          this.tmpPos.set(
            pose.rightHandWorld.x + 0.05,
            Math.max(BOWLING_CONSTANTS.BALL_RADIUS, pose.rightHandWorld.y - 0.03),
            pose.rightHandWorld.z - 0.04,
          );
        } else {
          this.tmpPos.set(lane.ballX, lane.ballY, lane.ballZ);
        }
        this.tmpScale.set(1, 1, 1);
      } else {
        this.tmpPos.set(0, -10, 0);
        this.tmpScale.set(0.001, 0.001, 0.001);
      }
      this.tmpQuat.identity();
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.neighborBallsInstanced.setMatrixAt(rackCount + li, this.tmpMat);
    }

    // Ambient seated & sideline cheering food spectators (NPC indices 4..9)
    const crowdExcited = this.crowdCheerTimer > 0;
    for (let si = 0; si < AMBIENT_SPECTATORS.length; si++) {
      const spec = AMBIENT_SPECTATORS[si]!;
      const npcIdx = this.neighborSim.lanes.length + si;
      const pose = this.npcPoses[npcIdx]!;
      this.poseSolver.solve(
        {
          characterId: spec.characterId,
          rootX: spec.x,
          rootY: spec.y,
          rootZ: spec.z,
          baseYaw: spec.baseYaw,
          reaction: crowdExcited ? spec.cheerReaction : spec.idleReaction,
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: spec.seedOffset,
        },
        pose,
      );
      this.writeCharacterSharedInstances(1 + npcIdx, pose);
    }

    // Flush NPC body InstancedMeshes grouped by CharacterId
    for (const group of this.npcBodyGroups.values()) {
      for (let idx = 0; idx < group.slots.length; idx++) {
        const npcIdx = group.slots[idx]!;
        const pose = this.npcPoses[npcIdx]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        group.mesh.setMatrixAt(idx, this.tmpMat);
      }
      group.mesh.instanceMatrix.needsUpdate = true;
    }
    this.sharedLimbsInstanced.instanceMatrix.needsUpdate = true;
    this.sharedExtremitiesInstanced.instanceMatrix.needsUpdate = true;
    this.sharedEyesInstanced.instanceMatrix.needsUpdate = true;
    this.neighborBallsInstanced.instanceMatrix.needsUpdate = true;

    // 6. Compute Hero Pinsetter Sweeper & Rack Table state + ALL 50 instanced pins & shadows
    const sp = snapshot.sweepProgress;
    let heroSweeperY = 0.92;
    let heroSweeperZ = -17.55;
    let heroTableY = 0.96;

    if (snapshot.phase === 'resetting') {
      if (snapshot.pendingFullReset) {
        // FULL RACK RESET: sweep all pins into pit -> retract -> lower fresh 10-pin rack -> lift empty
        if (sp < 0.18) {
          const t = sp / 0.18;
          heroSweeperY = 0.92 - t * 0.81;
          heroSweeperZ = -17.55;
          heroTableY = 0.96;
        } else if (sp < 0.50) {
          const t = (sp - 0.18) / 0.32;
          heroSweeperY = 0.11;
          heroSweeperZ = -17.55 - t * 2.2;
          heroTableY = 0.96;
        } else if (sp < 0.62) {
          const t = (sp - 0.50) / 0.12;
          heroSweeperY = 0.11 + t * 0.81;
          heroSweeperZ = -19.75 + t * 2.2;
          heroTableY = 0.96;
        } else if (sp < 0.84) {
          const t = (sp - 0.62) / 0.22;
          const ease = 1 - Math.pow(1 - t, 2);
          heroSweeperY = 0.92;
          heroSweeperZ = -17.55;
          heroTableY = 0.96 - ease * 0.58;
        } else {
          const t = (sp - 0.84) / 0.16;
          heroSweeperY = 0.92;
          heroSweeperZ = -17.55;
          heroTableY = 0.38 + t * 0.58;
        }
      } else {
        // PARTIAL CLEAR: table descends & lifts standing pins -> sweeper clears fallen pins -> table lowers standing pins -> table lifts
        if (sp < 0.22) {
          const t = sp / 0.22;
          heroTableY = 0.96 - t * 0.58;
          heroSweeperY = 0.92 - t * 0.81;
          heroSweeperZ = -17.55;
        } else if (sp < 0.38) {
          const t = (sp - 0.22) / 0.16;
          heroTableY = 0.38 + t * 0.48;
          heroSweeperY = 0.11;
          heroSweeperZ = -17.55;
        } else if (sp < 0.68) {
          const t = (sp - 0.38) / 0.30;
          heroTableY = 0.86;
          heroSweeperY = 0.11;
          heroSweeperZ = -17.55 - t * 2.2;
        } else if (sp < 0.84) {
          const t = (sp - 0.68) / 0.16;
          heroTableY = 0.86 - t * 0.48;
          heroSweeperY = 0.11 + t * 0.81;
          heroSweeperZ = -19.75 + t * 2.2;
        } else {
          const t = (sp - 0.84) / 0.16;
          heroTableY = 0.38 + t * 0.58;
          heroSweeperY = 0.92;
          heroSweeperZ = -17.55;
        }
      }
    }

    // Write hero lane pins (0..9)
    const sourcePins =
      snapshot.phase === 'resetting' && snapshot.preResetPins.length === 10
        ? snapshot.preResetPins
        : snapshot.pins;

    for (let i = 0; i < sourcePins.length; i++) {
      const pin = sourcePins[i]!;
      let visible = pin.active;
      let px = pin.position.x;
      let py = pin.position.y;
      let pz = pin.position.z;
      let qx = pin.rotation.x;
      let qy = pin.rotation.y;
      let qw = pin.rotation.w;
      let qz = pin.rotation.z;
      let isFallenVisual = pin.fallen;

      if (snapshot.phase === 'resetting') {
        if (snapshot.pendingFullReset) {
          if (sp < 0.18) {
            // Pins sit naturally where they landed
          } else if (sp < 0.50) {
            // Sweeper rake physically pushes ALL pins backward into the pit
            if (visible && pz > heroSweeperZ - 0.11) {
              const pushDelta = pz - (heroSweeperZ - 0.11);
              pz = heroSweeperZ - 0.11;
              if (!pin.fallen) {
                const tilt = Math.min(1.42, pushDelta * 3.8);
                this.tmpEuler.set(-tilt, 0, 0);
                this.tmpQuat.setFromEuler(this.tmpEuler);
                qx = this.tmpQuat.x;
                qy = this.tmpQuat.y;
                qz = this.tmpQuat.z;
                qw = this.tmpQuat.w;
                isFallenVisual = tilt > 0.35;
              }
            }
            if (pz < -19.32) {
              const drop = Math.min(0.55, (-19.32 - pz) * 1.15);
              py -= drop;
              if (py < -0.46) visible = false;
            }
          } else if (sp < 0.62) {
            visible = false;
          } else {
            // Fresh rack of 10 upright pins lowered by the Pinsetter Table!
            const spot = this.standardRack[i]!;
            visible = true;
            px = spot.x;
            pz = spot.z;
            py = Math.max(0, heroTableY - 0.38);
            qx = 0;
            qy = 0;
            qz = 0;
            qw = 1;
            isFallenVisual = py > 0.05;
          }
        } else {
          // PARTIAL CLEAR
          if (!pin.active) {
            visible = false;
          } else if (!pin.fallen) {
            // Standing pins lifted straight up by the Pinsetter Table, then gently re-spotted!
            if (sp >= 0.22 && sp < 0.84) {
              py = Math.max(0, heroTableY - 0.38);
              qx = 0;
              qy = 0;
              qz = 0;
              qw = 1;
              isFallenVisual = py > 0.05;
            }
          } else {
            // Fallen pins pushed smoothly into the pit by the sweeper rake
            if (sp >= 0.38 && sp < 0.68) {
              if (pz > heroSweeperZ - 0.11) {
                pz = heroSweeperZ - 0.11;
              }
              if (pz < -19.32) {
                const drop = Math.min(0.55, (-19.32 - pz) * 1.15);
                py -= drop;
                if (py < -0.46) visible = false;
              }
            } else if (sp >= 0.68) {
              visible = false;
            }
          }
        }
      }

      if (!visible) {
        this.tmpPos.set(0, -10, 0);
        this.tmpQuat.identity();
        this.tmpScale.set(0.001, 0.001, 0.001);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.pinInstanced.setMatrixAt(i, this.tmpMat);
        this.pinShadowInstanced.setMatrixAt(i, this.tmpMat);
      } else {
        this.tmpPos.set(px, py, pz);
        this.tmpQuat.set(qx, qy, qz, qw);
        this.tmpScale.set(1, 1, 1);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.pinInstanced.setMatrixAt(i, this.tmpMat);

        this.tmpPos.set(px, 0.003, pz);
        const s = isFallenVisual ? 0.001 : 1;
        this.tmpScale.set(s, s, s);
        this.tmpMat.compose(this.tmpPos, this.flatShadowQuat, this.tmpScale);
        this.pinShadowInstanced.setMatrixAt(i, this.tmpMat);
      }
    }

    for (let li = 0; li < this.neighborSim.lanes.length; li++) {
      const lane = this.neighborSim.lanes[li]!;
      const basePinIdx = 10 + li * 10;
      for (let pi = 0; pi < lane.pins.length; pi++) {
        const np = lane.pins[pi]!;
        const slot = basePinIdx + pi;
        if (!np.visible) {
          this.tmpPos.set(0, -10, 0);
          this.tmpQuat.identity();
          this.tmpScale.set(0.001, 0.001, 0.001);
          this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
          this.pinInstanced.setMatrixAt(slot, this.tmpMat);
          this.pinShadowInstanced.setMatrixAt(slot, this.tmpMat);
        } else {
          this.tmpPos.set(np.x, np.y, np.z);
          this.tmpEuler.set(np.tiltX, 0, np.tiltZ);
          this.tmpQuat.setFromEuler(this.tmpEuler);
          this.tmpScale.set(1, 1, 1);
          this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
          this.pinInstanced.setMatrixAt(slot, this.tmpMat);

          this.tmpPos.set(np.x, 0.003, np.z);
          const s = Math.abs(np.tiltX) > 0.35 || np.y > 0.05 ? 0.001 : 1;
          this.tmpScale.set(s, s, s);
          this.tmpMat.compose(this.tmpPos, this.flatShadowQuat, this.tmpScale);
          this.pinShadowInstanced.setMatrixAt(slot, this.tmpMat);
        }
      }
    }
    this.pinInstanced.instanceMatrix.needsUpdate = true;
    this.pinShadowInstanced.instanceMatrix.needsUpdate = true;

    // 7. Update ALL 5 sweepers & pinsetter tables (slot 0 = hero lane, slots 1..4 = neighbor lanes)
    this.tmpMat.makeTranslation(ALL_LANE_X[2], heroSweeperY, heroSweeperZ);
    this.sweeperInstanced.setMatrixAt(0, this.tmpMat);
    this.tmpMat.makeTranslation(ALL_LANE_X[2], heroTableY, 0);
    this.pinsetterTableInstanced.setMatrixAt(0, this.tmpMat);
    for (let li = 0; li < this.neighborSim.lanes.length; li++) {
      const lane = this.neighborSim.lanes[li]!;
      this.tmpMat.makeTranslation(lane.laneX, lane.sweeperY, lane.sweeperZ);
      this.sweeperInstanced.setMatrixAt(1 + li, this.tmpMat);
      this.tmpMat.makeTranslation(lane.laneX, lane.tableY, 0);
      this.pinsetterTableInstanced.setMatrixAt(1 + li, this.tmpMat);
    }
    this.sweeperInstanced.instanceMatrix.needsUpdate = true;
    this.pinsetterTableInstanced.instanceMatrix.needsUpdate = true;

    // 8. Update ball hook trail ribbon (tinted by active player's theme color!)
    const trail = snapshot.ballTrail;
    const trailLen = Math.min(trail.length, MAX_TRAIL_POINTS);
    for (let i = 0; i < trailLen; i++) {
      const pt = trail[i]!;
      this.trailPositions[i * 3] = pt.x;
      this.trailPositions[i * 3 + 1] = Math.max(0.025, pt.y * 0.25);
      this.trailPositions[i * 3 + 2] = pt.z;
    }
    this.trailLine.geometry.setDrawRange(0, trailLen);
    this.trailLine.geometry.attributes['position']!.needsUpdate = true;
    const trailMat = this.trailLine.material as THREE.LineBasicMaterial;
    trailMat.color.set(Math.abs(b.spinRpm) > 160 ? '#fb923c' : themeSpec.hex);

    // 9. Update aiming guide arc
    const showAim = snapshot.phase === 'aiming';
    this.aimGuideLine.visible = showAim;
    this.aimArrowMesh.visible = showAim;
    if (showAim) {
      const segs = this.aimGuidePositions.length / 3;
      const startX = snapshot.aim.lateralOffsetM;
      const aimTan = Math.tan(snapshot.aim.aimAngleRad);
      const hookPreview = (snapshot.aim.spinRpm / 420) * 0.28;
      let lastX = startX;
      let lastZ = -0.3;
      for (let i = 0; i < segs; i++) {
        const u = i / (segs - 1);
        const dist = 0.35 + u * 8.0;
        const x = startX + aimTan * dist + hookPreview * u * u;
        const z = -dist;
        this.aimGuidePositions[i * 3] = x;
        this.aimGuidePositions[i * 3 + 1] = 0.018;
        this.aimGuidePositions[i * 3 + 2] = z;
        lastX = x;
        lastZ = z;
      }
      this.aimGuideLine.geometry.attributes['position']!.needsUpdate = true;
      this.aimArrowMesh.position.set(lastX, 0.04, lastZ - 0.12);
      this.aimArrowMesh.rotation.y = -(snapshot.aim.aimAngleRad + hookPreview * 0.08);
      (this.aimGuideLine.material as THREE.LineBasicMaterial).color.set(themeSpec.hex);
      (this.aimArrowMesh.material as THREE.MeshBasicMaterial).color.set(themeSpec.hex);
    }

    // 10. Update celebration particles
    if (this.particlesActive) {
      let anyAlive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          anyAlive = true;
          p.life -= dtSeconds;
          p.vy -= 7.2 * dtSeconds;
          p.x += p.vx * dtSeconds;
          p.y += p.vy * dtSeconds;
          p.z += p.vz * dtSeconds;
          this.particlePositions[i * 3] = p.x;
          this.particlePositions[i * 3 + 1] = p.y;
          this.particlePositions[i * 3 + 2] = p.z;
        } else {
          this.particlePositions[i * 3 + 1] = -20;
        }
      }
      this.particlePoints.geometry.attributes['position']!.needsUpdate = true;
      if (!anyAlive) {
        this.particlesActive = false;
        this.particlePoints.visible = false;
      }
    }

    // 11. Dynamic cinematic camera
    this.updateCamera(snapshot, dtSeconds);

    // 12. Render & capture real draw calls / FPS
    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls = this.renderer.info.render.calls;
    this.lastTriangles = this.renderer.info.render.triangles;

    this.fpsAccum += dtSeconds;
    this.fpsSamples++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsSamples = 0;
    }
  }

  private updateCamera(snapshot: BowlingSnapshot, dt: number): void {
    const b = snapshot.ball;
    const prevMode = this.cameraMode;
    const lerpRate = Math.min(1, dt * 6.0);
    let snapCut = false;

    if (this.showcaseOverride?.faceCamera) {
      this.cameraMode = 'celebration';
      snapCut = prevMode !== 'celebration';
      this.camTargetPos.set(this.heroX + 0.42, 1.02, this.heroZ + 2.35);
      this.camTargetLook.set(this.heroX, 0.48, this.heroZ - 0.4);
    } else if (snapshot.phase === 'aiming') {
      this.cameraMode = 'aiming';
      // Framed cleanly behind approach so the cute food character (full body + feet),
      // swinging ball, full hero lane, live neighboring lanes, and sideline spectators are crisp!
      this.camTargetPos.set(snapshot.aim.lateralOffsetM * 0.42 + 0.16, 1.56, 3.35);
      this.camTargetLook.set(snapshot.aim.lateralOffsetM * 0.22, 0.34, -10.5);
    } else if (snapshot.phase === 'rolling') {
      if (b.position.z > -14.2) {
        this.cameraMode = 'follow';
        this.camTargetPos.set(b.position.x * 0.45, 1.36, Math.max(-12.2, b.position.z + 3.2));
        this.camTargetLook.set(b.position.x * 0.35, 0.25, Math.min(b.position.z - 5.5, -18.3));
      } else {
        this.cameraMode = 'impact';
        this.camTargetPos.set(0.32, 1.22, -14.2);
        this.camTargetLook.set(0, 0.26, -18.5);
      }
    } else if (snapshot.phase === 'resetting' || snapshot.phase === 'game_over') {
      if (snapshot.phase === 'resetting' && snapshot.sweepProgress >= 0.50) {
        // Cut to Pinsetter Action Shot so players clearly watch the mechanical rake finish
        // clearing the pit and the Pinsetter Table lower the fresh 10-pin rack / re-spot standing pins!
        this.cameraMode = 'reset';
        snapCut = prevMode !== 'reset';
        this.camTargetPos.set(0.32, 1.16, -14.85);
        this.camTargetLook.set(0, 0.30, -18.55);
      } else {
        // Broadcast cut to a 3/4 Hero Reaction Shot framed cleanly below the top scoreboard & callout banner!
        this.cameraMode = 'celebration';
        snapCut = prevMode !== 'celebration';
        this.camTargetPos.set(this.heroX + 0.48, 1.08, this.heroZ + 2.62);
        this.camTargetLook.set(this.heroX - 0.04, 0.54, this.heroZ - 0.6);
      }
    } else {
      this.cameraMode = 'reset';
      this.camTargetPos.set(0, 1.36, -13.5);
      this.camTargetLook.set(0, 0.25, -18.4);
    }

    if (snapCut) {
      this.camera.position.copy(this.camTargetPos);
      this.camCurrentLook.copy(this.camTargetLook);
    } else {
      this.camera.position.lerp(this.camTargetPos, lerpRate);
      this.camCurrentLook.lerp(this.camTargetLook, lerpRate);
    }
    this.camera.lookAt(this.camCurrentLook);
  }

  public getRenderTelemetry(): RenderTelemetry {
    return {
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      fps: this.currentFps,
      cameraMode: this.cameraMode,
    };
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    for (const tex of this.ballTextureCache.values()) {
      tex.dispose();
    }
    this.ballTextureCache.clear();
    this.laneTex.dispose();
    for (const d of this.alleyBuild.disposables) {
      d.dispose();
    }
    for (const geo of Object.values(this.foodGeos)) {
      geo.dispose();
    }
    this.foodMat.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
