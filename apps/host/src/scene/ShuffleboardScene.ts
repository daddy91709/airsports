import * as THREE from 'three';
import { SHUFFLEBOARD_CONSTANTS, type ShuffleboardSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import { CharacterPoseSolver, type CharacterFrameOutput } from './characters.js';
import { buildShuffleboardEnvironment } from './shuffleboardEnvironment.js';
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
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

interface DeckNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const DECK_NPCS: readonly DeckNpcSpec[] = [
  { characterId: 'burger', x: -4.2, y: 0.34, z: -3.0, yaw: 1.45, seed: 0.4 },
  { characterId: 'hotdog', x: -4.2, y: 0.34, z: -1.0, yaw: 1.55, seed: 1.3 },
  { characterId: 'carrot', x: 4.2, y: 0.34, z: -3.0, yaw: -1.45, seed: 2.2 },
  { characterId: 'nigiri', x: 4.2, y: 0.34, z: -1.0, yaw: -1.55, seed: 3.1 },
  { characterId: 'gyoza', x: -3.2, y: 0.0, z: 2.4, yaw: 1.1, seed: 4.0 },
  { characterId: 'broccoli', x: 3.2, y: 0.0, z: 2.4, yaw: -1.1, seed: 4.9 },
];

const TOTAL_CHARS = 1 + DECK_NPCS.length;
const MAX_PUCKS = 12;

/**
 * Stylized 3D Shuffleboard set on "Sunset Cruise Lido Deck".
 * Features Blender `shuffleboard_puck.glb`, painted 7/8/10/15 Hanger zones,
 * cheering cruise passengers, and < 24 draw calls!
 */
export class ShuffleboardScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private readonly firstPropShadow: number;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildShuffleboardEnvironment>;

  private puckGeo: THREE.BufferGeometry;
  private puckMeshes: THREE.InstancedMesh;
  private previewPuck: THREE.Mesh;
  private previewMat: THREE.MeshStandardMaterial;
  private aimLine: THREE.Line;
  private aimPositions: Float32Array;

  private foodMat: THREE.MeshStandardMaterial;
  private heroFoodMat: THREE.MeshStandardMaterial;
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

  private clock = 0;
  private cheerTimer = 0;
  private prevPhase: ShuffleboardSnapshot['phase'] = 'aiming';
  private pushAnimTimer = 0;
  private camCurrentLook = new THREE.Vector3(0, 0.95, -2.6);
  private camTargetPos = new THREE.Vector3(0, 2.45, 9.15);
  private camTargetLook = new THREE.Vector3(0, 0.95, -2.6);

  private readonly stats: RenderStats;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpColor = new THREE.Color();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = DECK_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.firstPropShadow = this.shadows.reserve(MAX_PUCKS + 1);
    this.scene.fog = new THREE.Fog('#fdba74', 24, 64);
    addSky(this.scene, '#d9480f');

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camCurrentLook);

    this.scene.add(new THREE.HemisphereLight('#fef3c7', '#4c1d95', 1.3));
    const sun = new THREE.DirectionalLight('#fed7aa', 1.6);
    sun.position.set(5, 11, 7);
    this.scene.add(sun);

    this.envBuild = buildShuffleboardEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.oceanMesh);

    this.puckGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 18);
    this.puckGeo.translate(0, 0.03, 0);
    const puckMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.35 });
    this.puckMeshes = new THREE.InstancedMesh(this.puckGeo, puckMat, MAX_PUCKS);
    this.puckMeshes.frustumCulled = false;
    this.scene.add(this.puckMeshes);

    this.previewMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.35 });
    this.previewPuck = new THREE.Mesh(this.puckGeo, this.previewMat);
    this.scene.add(this.previewPuck);

    void loadSingleGlbGeometry('/assets/shuffleboard_puck.glb').then((g) => {
      if (!g) return;
      this.puckGeo.dispose();
      this.puckGeo = g;
      this.puckMeshes.geometry = g;
      this.previewPuck.geometry = g;
    });

    this.aimPositions = new Float32Array(12 * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimPositions, 3));
    this.aimLine = new THREE.Line(aimGeo, new THREE.LineBasicMaterial({ color: '#c084fc', transparent: true, opacity: 0.9 }));
    this.scene.add(this.aimLine);

    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.heroFoodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.04,
      transparent: true,
      opacity: 0.76,
    });
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.heroFoodMat);
    this.scene.add(this.heroBodyMesh);

    this.heroCrownMesh = createCrown(this.scene);

    this.crowd = new CrowdBodies(
      this.scene,
      DECK_NPCS.map((n) => n.characterId),
      this.foodMat,
      (id) => charCache.getGeometry(id),
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
      this.crowd.setGeometry(cid, geo);
    });

    this.parts = new CharacterParts(this.scene, TOTAL_CHARS, { shadows: this.shadows });
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerCheer(): void {
    this.cheerTimer = 1.5;
  }

  public resize(w: number, h: number): void {
    resizeCamera(this.camera, w, h);
  }

  public update(snap: ShuffleboardSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.prevPhase === 'aiming' && snap.phase === 'sliding') {
      this.pushAnimTimer = 0.65;
    }
    this.prevPhase = snap.phase;
    if (this.pushAnimTimer > 0) {
      this.pushAnimTimer = Math.max(0, this.pushAnimTimer - dt);
    }

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }

    let count = 0;
    let activePuck = null;
    for (const pk of snap.pucks) {
      if (!pk.active || count >= MAX_PUCKS) continue;
      if (pk.id === snap.activePuckId) activePuck = pk;
      this.tmpPos.set(pk.x, SHUFFLEBOARD_CONSTANTS.TABLE_Y + 0.01, pk.z);
      this.tmpQuat.identity();
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.puckMeshes.setMatrixAt(count, this.tmpMat);
      this.tmpColor.set(getThemeColorById(pk.themeColor).hex);
      this.puckMeshes.setColorAt(count, this.tmpColor);
      this.shadows.place(this.firstPropShadow + count, this.tmpPos, SHUFFLEBOARD_CONSTANTS.TABLE_Y, 0.42);
      count++;
    }
    for (let i = count; i < MAX_PUCKS; i++) this.shadows.hide(this.firstPropShadow + i);
    this.puckMeshes.count = count;
    this.puckMeshes.instanceMatrix.needsUpdate = true;
    if (this.puckMeshes.instanceColor) this.puckMeshes.instanceColor.needsUpdate = true;

    this.previewPuck.visible = snap.phase === 'aiming';
    if (this.previewPuck.visible && active) {
      this.previewPuck.position.set(0, SHUFFLEBOARD_CONSTANTS.TABLE_Y + 0.01, SHUFFLEBOARD_CONSTANTS.LAUNCH_Z);
      this.previewMat.color.set(getThemeColorById(active.themeColor).hex);
      this.shadows.place(
        this.firstPropShadow + MAX_PUCKS,
        this.previewPuck.position,
        SHUFFLEBOARD_CONSTANTS.TABLE_Y,
        0.42,
      );
    } else {
      this.shadows.hide(this.firstPropShadow + MAX_PUCKS);
    }

    const lungeZ =
      this.pushAnimTimer > 0
        ? Math.sin(Math.min(1, (1 - this.pushAnimTimer / 0.65) * 1.4) * Math.PI) * 0.38
        : snap.phase === 'aiming'
          ? -snap.powerPreview * 0.16
          : 0;
    const heroReaction =
      snap.phase === 'game_over' || (snap.phase === 'round_summary' && this.cheerTimer > 0)
        ? 'strike'
        : this.pushAnimTimer > 0
          ? 'follow_through'
          : snap.phase === 'sliding'
            ? 'watching'
            : 'aiming';

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: -0.14,
        rootY: 0.36,
        rootZ: SHUFFLEBOARD_CONSTANTS.LAUNCH_Z + 0.92 - lungeZ,
        baseYaw: Math.PI - snap.aimAngleRad,
        reaction: heroReaction,
        reactionTime: this.pushAnimTimer > 0 ? 0.65 - this.pushAnimTimer : this.clock,
        clock: this.clock,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    applyPose(this.heroBodyMesh, this.heroPose);
    this.parts.write(0, this.heroPose, true);

    const showCrown = Boolean(this.leaderPlayerId && active?.playerId === this.leaderPlayerId);
    this.heroCrownMesh.visible = showCrown;
    if (showCrown) {
      placeCrown(this.heroCrownMesh, this.heroPose, this.activeHeroCharId, this.clock);
    }

    this.aimLine.visible = snap.phase === 'aiming';
    if (this.aimLine.visible) {
      for (let i = 0; i < 12; i++) {
        const u = i / 11;
        const d = u * 9.6;
        this.aimPositions[i * 3] = Math.sin(snap.aimAngleRad) * d;
        this.aimPositions[i * 3 + 1] = SHUFFLEBOARD_CONSTANTS.TABLE_Y + 0.04;
        this.aimPositions[i * 3 + 2] = SHUFFLEBOARD_CONSTANTS.LAUNCH_Z - Math.cos(snap.aimAngleRad) * d;
      }
      this.aimLine.geometry.attributes['position']!.needsUpdate = true;
    }

    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    DECK_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(npcPose(n, excited ? 'standing_cheer' : 'seated_idle', this.clock), pose);
      this.parts.write(1 + idx, pose);
    });
    this.crowd.write(this.npcPoses);
    this.parts.commit();

    if (snap.phase === 'aiming' || (snap.phase === 'sliding' && this.pushAnimTimer > 0.40)) {
      this.camTargetPos.set(0, 2.45, 9.15);
      this.camTargetLook.set(0, 0.95, -2.6);
    } else if (snap.phase === 'sliding' && activePuck) {
      this.camTargetPos.set(0.95, 2.75, Math.max(-1.6, activePuck.z + 3.6));
      this.camTargetLook.set(0, 0.85, Math.min(activePuck.z - 1.5, -4.4));
    } else {
      this.camTargetPos.set(0, 3.6, -1.2);
      this.camTargetLook.set(0, 0.85, -4.5);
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
