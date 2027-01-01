import * as THREE from 'three';
import { TENNIS_CONSTANTS, type TennisSnapshot } from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { buildTennisEnvironment } from './tennisEnvironment.js';
import {
  CharacterParts,
  ContactShadows,
  CrowdBodies,
  RenderStats,
  createPartGeometries,
  npcPose,
  resizeCamera,
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

interface StandNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const STAND_NPCS: readonly StandNpcSpec[] = [
  { characterId: 'burger', x: -8.2, y: 0.65, z: -3.2, yaw: 1.5, seed: 0.2 },
  { characterId: 'hotdog', x: -8.2, y: 0.65, z: 0.0, yaw: 1.57, seed: 1.1 },
  { characterId: 'carrot', x: -8.2, y: 0.65, z: 3.2, yaw: 1.65, seed: 2.0 },
  { characterId: 'nigiri', x: 8.2, y: 0.65, z: -3.2, yaw: -1.5, seed: 2.9 },
  { characterId: 'gyoza', x: 8.2, y: 0.65, z: 0.0, yaw: -1.57, seed: 3.8 },
  { characterId: 'onigiri', x: 8.2, y: 0.65, z: 3.2, yaw: -1.65, seed: 4.7 },
];

const TOTAL_CHARS = 4 + STAND_NPCS.length;
const TRAIL_SAMPLES = 16;

/**
 * Single-camera (NO split-screen!) Sunny Resort Doubles Tennis 2v2 Scene:
 * - Overhead top-down view during `pick_slots` with screen-space projection for the 4 grey boxes.
 * - Classic wide doubles broadcast camera during match play showing all 4 food players & rackets.
 */
const COURT_FLOOR_Y = 0.02;

export class TennisScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private readonly ballShadow: number;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildTennisEnvironment>;

  private foodMat: THREE.MeshStandardMaterial;
  private playerMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private playerCharIds: [CharacterId, CharacterId, CharacterId, CharacterId] = [
    'pizza',
    'burger',
    'nigiri',
    'onigiri',
  ];
  private racketMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private crowd: CrowdBodies;
  private parts: CharacterParts;

  private ballMesh: THREE.Mesh;
  private ballTrail: THREE.Line;
  private trailPositions: Float32Array;
  private trailHistory: THREE.Vector3[] = [];
  private bounceRing: THREE.Mesh;
  private bounceTimer = 0;

  private poseSolver = new CharacterPoseSolver();
  private playerPoses: [
    CharacterFrameOutput,
    CharacterFrameOutput,
    CharacterFrameOutput,
    CharacterFrameOutput,
  ];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private clock = 0;
  private cheerTimer = 0;
  private camTargetPos = new THREE.Vector3(0, 18.8, 0.01);
  private camTargetLook = new THREE.Vector3(0, 0, 0);
  private camCurrentLook = new THREE.Vector3(0, 0, 0);

  private readonly stats: RenderStats;

  private readonly tmpProj = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.playerPoses = [
      this.poseSolver.createOutput(),
      this.poseSolver.createOutput(),
      this.poseSolver.createOutput(),
      this.poseSolver.createOutput(),
    ];
    this.npcPoses = STAND_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.ballShadow = this.shadows.reserve(1);
    this.scene.fog = new THREE.Fog('#bae6fd', 26, 70);
    addSky(this.scene, '#1d8fe0');

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 120);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#15803d', 1.35));
    const sun = new THREE.DirectionalLight('#fff7ed', 1.65);
    sun.position.set(8, 16, 10);
    this.scene.add(sun);

    this.envBuild = buildTennisEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.04 });
    this.playerMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('burger'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('nigiri'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('onigiri'), this.foodMat),
    ];
    this.scene.add(...this.playerMeshes);

    this.crowd = new CrowdBodies(
      this.scene,
      STAND_NPCS.map((n) => n.characterId),
      this.foodMat,
      (id) => charCache.getGeometry(id),
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      this.crowd.setGeometry(cid, geo);
      for (let i = 0; i < 4; i++) {
        if (this.playerCharIds[i] === cid) this.playerMeshes[i]!.geometry = geo;
      }
    });

    this.parts = new CharacterParts(this.scene, TOTAL_CHARS, {
      geometries: createPartGeometries(8, 8, 6),
      shadows: this.shadows,
    });

    // 4 Blender Tennis Rackets
    const rMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.18 });
    const fbRacket = new THREE.BoxGeometry(0.18, 0.56, 0.03);
    this.racketMeshes = [
      new THREE.Mesh(fbRacket, rMat),
      new THREE.Mesh(fbRacket, rMat),
      new THREE.Mesh(fbRacket, rMat),
      new THREE.Mesh(fbRacket, rMat),
    ];
    this.scene.add(...this.racketMeshes);
    void loadSingleGlbGeometry('/assets/tennis_racket.glb').then((g) => {
      if (!g) return;
      fbRacket.dispose();
      for (const r of this.racketMeshes) r.geometry = g;
    });

    // Bright neon-yellow tennis ball & trail
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(TENNIS_CONSTANTS.BALL_RADIUS * 1.45, 14, 10),
      new THREE.MeshStandardMaterial({ color: '#d9f99d', emissive: '#a3e635', emissiveIntensity: 0.38, roughness: 0.35 }),
    );
    this.scene.add(this.ballMesh);

    this.trailPositions = new Float32Array(TRAIL_SAMPLES * 3);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      this.trailHistory.push(new THREE.Vector3(0, 1.2, 0));
    }
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.ballTrail = new THREE.Line(
      tGeo,
      new THREE.LineBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.8 }),
    );
    this.ballTrail.frustumCulled = false;
    this.scene.add(this.ballTrail);

    this.bounceRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.34, 24),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    this.bounceRing.rotation.x = -Math.PI / 2;
    this.bounceRing.visible = false;
    this.scene.add(this.bounceRing);
  }

  public setLeaderPlayerId(_id: string | null): void {}

  public triggerBounce(x: number, z: number): void {
    this.bounceRing.position.set(x, 0.06, z);
    this.bounceRing.visible = true;
    this.bounceTimer = 0.32;
  }

  public triggerCheer(): void {
    this.cheerTimer = 1.6;
  }

  /** Projects the 4 doubles quadrant slots to normalized 0..1 screen coords for grey box overlay. */
  public getSlotScreenPositions(): Array<{ index: 0 | 1 | 2 | 3; x: number; y: number }> {
    this.camera.updateMatrixWorld();
    const coords: Array<{ x: number; z: number; idx: 0 | 1 | 2 | 3 }> = [
      { idx: 0, x: -1.85, z: 3.7 },
      { idx: 1, x: 1.85, z: 3.7 },
      { idx: 2, x: -1.85, z: -3.7 },
      { idx: 3, x: 1.85, z: -3.7 },
    ];
    return coords.map((c) => {
      this.tmpProj.set(c.x, 0.08, c.z).project(this.camera);
      return {
        index: c.idx,
        x: (this.tmpProj.x + 1) * 0.5,
        y: (1 - this.tmpProj.y) * 0.5,
      };
    });
  }

  public resize(w: number, h: number): void {
    resizeCamera(this.camera, w, h);
  }

  public update(snap: TennisSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.bounceTimer > 0) {
      this.bounceTimer = Math.max(0, this.bounceTimer - dt);
      this.bounceRing.scale.setScalar(1 + (0.32 - this.bounceTimer) * 4);
      if (this.bounceTimer === 0) this.bounceRing.visible = false;
    }

    // 4 doubles players
    for (let i = 0 as 0 | 1 | 2 | 3; i < 4; i = (i + 1) as 0 | 1 | 2 | 3) {
      const s = snap.slots[i]!;
      if (s.characterId !== this.playerCharIds[i]) {
        this.playerCharIds[i] = s.characterId;
        this.playerMeshes[i]!.geometry = this.charCache.getGeometry(s.characterId);
      }
      const isWinner = snap.isGameFinished && snap.winnerTeam === s.team;
      const react: CharacterReaction = isWinner
        ? 'strike'
        : s.swingTimer > 0
          ? 'chambara_slash'
          : 'chambara_idle';
      const pose = this.playerPoses[i]!;
      this.poseSolver.solve(
        {
          characterId: s.characterId,
          rootX: s.x,
          rootY: 0,
          rootZ: s.z,
          baseYaw: s.team === 0 ? Math.PI : 0,
          reaction: react,
          reactionTime: s.swingTimer > 0 ? 0.34 - s.swingTimer : this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: i * 1.4,
        },
        pose,
      );
      this.playerMeshes[i]!.position.copy(pose.bodyPos);
      this.playerMeshes[i]!.quaternion.copy(pose.bodyQuat);
      this.playerMeshes[i]!.scale.copy(pose.bodyScale);
      this.parts.write(i, pose);

      // Attach racket cleanly to right hand!
      const rk = this.racketMeshes[i]!;
      rk.position.copy(pose.rightHandWorld);
      const sw = s.swingTimer > 0 ? Math.sin((1 - s.swingTimer / 0.34) * Math.PI) * 1.2 : 0;
      rk.rotation.set(
        s.team === 0 ? -0.35 - sw * 0.5 : 0.35 + sw * 0.5,
        s.team === 0 ? Math.PI + sw : sw,
        0.25,
      );
    }

    // Ball & Trail
    this.ballMesh.visible = snap.phase !== 'pick_slots';
    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
    if (this.ballMesh.visible) this.shadows.place(this.ballShadow, snap.ballPos, COURT_FLOOR_Y, 0.42);
    else this.shadows.hide(this.ballShadow);
    for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
      this.trailHistory[i]!.copy(this.trailHistory[i - 1]!);
    }
    this.trailHistory[0]!.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const pt = this.trailHistory[i]!;
      this.trailPositions[i * 3] = pt.x;
      this.trailPositions[i * 3 + 1] = pt.y;
      this.trailPositions[i * 3 + 2] = pt.z;
    }
    this.ballTrail.geometry.attributes['position']!.needsUpdate = true;
    this.ballTrail.visible = snap.phase === 'rally';
    (this.ballTrail.material as THREE.LineBasicMaterial).color.set(
      snap.lastShotType === 'smash' ? '#fb7185' : snap.lastShotType === 'lob' ? '#38bdf8' : '#fef08a',
    );

    // Stadium spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    STAND_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(npcPose(n, excited ? 'seated_cheer' : 'seated_idle', this.clock), pose);
      this.parts.write(4 + idx, pose);
    });
    this.crowd.write(this.npcPoses);
    this.parts.commit();

    // Single shared camera: overhead top-down for `pick_slots`, wide broadcast during play!
    if (snap.phase === 'pick_slots') {
      this.camTargetPos.set(0, 18.8, 0.01);
      this.camTargetLook.set(0, 0, 0);
    } else {
      this.camTargetPos.set(snap.ballPos.x * 0.22, 6.2, 12.2);
      this.camTargetLook.set(snap.ballPos.x * 0.18, 0.75, -1.8);
    }
    const lr = Math.min(1, dt * 6);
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
