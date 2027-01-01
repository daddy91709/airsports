import * as THREE from 'three';
import {
  PINGPONG_CONSTANTS,
  type PingPongSnapshot,
  isBracketPhase,
} from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { buildPingPongEnvironment } from './pingpongEnvironment.js';
import {
  CharacterParts,
  ContactShadows,
  CrowdBodies,
  RenderStats,
  createCrown,
  createDepthPrepassMaterial,
  createPartGeometries,
  npcPose,
  placeCrown,
  setGhostMode,
  type RenderTelemetry,
} from './sceneKit.js';

interface LoftNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const LOFT_NPCS: readonly LoftNpcSpec[] = [
  { characterId: 'burger', x: -4.45, y: 0.52, z: -2.0, yaw: 1.4, seed: 0.3 },
  { characterId: 'hotdog', x: -4.45, y: 0.52, z: -0.4, yaw: 1.55, seed: 1.2 },
  { characterId: 'broccoli', x: -4.45, y: 0.52, z: 1.1, yaw: 1.7, seed: 2.1 },
  { characterId: 'carrot', x: 4.45, y: 0.52, z: -2.0, yaw: -1.4, seed: 3.0 },
  { characterId: 'gyoza', x: 4.45, y: 0.52, z: -0.4, yaw: -1.55, seed: 3.9 },
  { characterId: 'onigiri', x: 4.45, y: 0.52, z: 1.1, yaw: -1.7, seed: 4.8 },
];

const NPC_COUNT = LOFT_NPCS.length;
const TRAIL_SAMPLES = 14;

/**
 * Stylized 3D Ping Pong set in "Arcade Neon Table Tennis Loft":
 * - Behind-player translucent POV in 1P vs AI.
 * - Side-by-side scissor split-screen in 2P local multiplayer so BOTH players look down the table
 *   behind their own translucent character!
 * - Free live 3D paddle motion mirroring Right/Left-Handed setup & Forehand/Backhand rubber flip.
 */
function floorUnderBall({ x, z }: { x: number; z: number }): number {
  const { TABLE_HALF_W, TABLE_HALF_L, TABLE_Y } = PINGPONG_CONSTANTS;
  return Math.abs(x) <= TABLE_HALF_W && Math.abs(z) <= TABLE_HALF_L ? TABLE_Y : 0;
}

export class PingPongScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private readonly ballShadow: number;
  private cameraP1: THREE.PerspectiveCamera;
  private cameraP2: THREE.PerspectiveCamera;
  private cameraOrbit: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildPingPongEnvironment>;

  private playerBodyMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private playerDepthMat: THREE.MeshBasicMaterial;
  private playerDepthMeshes: [THREE.Mesh, THREE.Mesh];
  private playerMeshes: [THREE.Mesh, THREE.Mesh];
  private playerParts: [CharacterParts, CharacterParts];
  private playerCharIds: [CharacterId, CharacterId] = ['pizza', 'nigiri'];

  private foodMat: THREE.MeshStandardMaterial;
  private crowd: CrowdBodies;
  private npcParts: CharacterParts;

  private paddleMeshes: [THREE.Mesh, THREE.Mesh];
  private paddleFlipY: [number, number] = [Math.PI, 0];
  private ballMesh: THREE.Mesh;
  private ballTrail: THREE.Line;
  private ballTrailPositions: Float32Array;
  private ballTrailHistory: THREE.Vector3[] = [];
  private haloRing: THREE.Mesh;
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private poseSolver = new CharacterPoseSolver();
  private playerPoses: [CharacterFrameOutput, CharacterFrameOutput];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;
  private disposed = false;

  private clock = 0;
  private cheerTimer = 0;
  private readonly stats: RenderStats;


  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.playerPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = LOFT_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.ballShadow = this.shadows.reserve(1);
    this.scene.background = new THREE.Color('#1e1b4b');
    this.scene.fog = new THREE.Fog('#1e1b4b', 16, 40);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.cameraP1 = new THREE.PerspectiveCamera(48, w / h, 0.1, 70);
    this.cameraP1.position.set(0, 2.02, 4.28);
    this.cameraP1.lookAt(0, 0.86, -0.08);
    this.cameraP2 = new THREE.PerspectiveCamera(48, w / Math.max(1, h), 0.1, 70);
    this.cameraP2.position.set(0, 2.02, -4.28);
    this.cameraP2.lookAt(0, 0.86, 0.08);
    this.cameraOrbit = new THREE.PerspectiveCamera(44, w / h, 0.1, 70);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#312e81', 1.3));
    const lamp = new THREE.DirectionalLight('#ffffff', 1.55);
    lamp.position.set(2, 8, 4);
    this.scene.add(lamp);

    this.envBuild = buildPingPongEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // 1. Symmetric per-player materials & meshes (allows clean translucency per viewport!)
    const mkBodyMat = () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });

    this.playerBodyMats = [mkBodyMat(), mkBodyMat()];
    this.playerDepthMat = createDepthPrepassMaterial();

    const geometries = createPartGeometries(10, 10, 8);

    this.playerDepthMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.playerDepthMat),
      new THREE.Mesh(charCache.getGeometry('nigiri'), this.playerDepthMat),
    ];
    this.playerMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.playerBodyMats[0]),
      new THREE.Mesh(charCache.getGeometry('nigiri'), this.playerBodyMats[1]),
    ];
    const addParts = (i: 0 | 1): CharacterParts => {
      this.playerDepthMeshes[i].renderOrder = 4;
      this.playerDepthMeshes[i].visible = false;
      this.scene.add(this.playerDepthMeshes[i], this.playerMeshes[i]);
      return new CharacterParts(this.scene, 1, { geometries, shadows: this.shadows });
    };
    this.playerParts = [addParts(0), addParts(1)];

    // 2. Spectators
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.crowd = new CrowdBodies(
      this.scene,
      LOFT_NPCS.map((n) => n.characterId),
      this.foodMat,
      (id) => charCache.getGeometry(id),
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      this.crowd.setGeometry(cid, geo);
      for (let i = 0; i < 2; i++) {
        if (this.playerCharIds[i] === cid) {
          this.playerDepthMeshes[i]!.geometry = geo;
          this.playerMeshes[i]!.geometry = geo;
        }
      }
    });

    this.npcParts = new CharacterParts(this.scene, NPC_COUNT, { geometries, shadows: this.shadows });

    // 3. Solid Paddles (renderOrder = 6 so they stay crystal clear over translucent heroes)
    const padMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 });
    const fbGeo = new THREE.BoxGeometry(0.16, 0.22, 0.02);
    this.paddleMeshes = [new THREE.Mesh(fbGeo, padMat), new THREE.Mesh(fbGeo, padMat)];
    for (let i = 0; i < 2; i++) {
      this.paddleMeshes[i]!.renderOrder = 6;
      this.paddleMeshes[i]!.rotation.order = 'XZY';
      this.paddleMeshes[i]!.scale.setScalar(1.22);
    }
    this.scene.add(this.paddleMeshes[0], this.paddleMeshes[1]);
    void loadSingleGlbGeometry('/assets/pingpong_paddle.glb').then((g) => {
      if (!g || this.disposed) {
        g?.dispose();
        return;
      }
      fbGeo.dispose();
      this.paddleMeshes[0].geometry = g;
      this.paddleMeshes[1].geometry = g;
    });

    // 4. Ball & Dynamic Shot Trail
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PINGPONG_CONSTANTS.BALL_RADIUS * 1.35, 14, 10),
      new THREE.MeshStandardMaterial({ color: '#fb923c', emissive: '#f97316', emissiveIntensity: 0.48, roughness: 0.2 }),
    );
    this.ballMesh.renderOrder = 7;
    this.scene.add(this.ballMesh);

    this.ballTrailPositions = new Float32Array(TRAIL_SAMPLES * 3);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      this.ballTrailHistory.push(new THREE.Vector3(0, 1.04, 1.76));
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.ballTrailPositions, 3));
    this.ballTrail = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color: '#fb923c', transparent: true, opacity: 0.72 }),
    );
    this.ballTrail.frustumCulled = false;
    this.scene.add(this.ballTrail);

    // 5. Two-tier Return Window Halo
    this.haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.13, 0.185, 22),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
    );
    this.haloRing.visible = false;
    this.scene.add(this.haloRing);

    this.crownMesh = createCrown(this.scene);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerCheer(): void {
    this.cheerTimer = 1.3;
  }

  public resize(w: number, h: number): void {
    const safeH = Math.max(1, h);
    this.cameraP1.aspect = w / safeH;
    this.cameraP1.updateProjectionMatrix();
    this.cameraP2.aspect = w / safeH;
    this.cameraP2.updateProjectionMatrix();
    this.cameraOrbit.aspect = w / safeH;
    this.cameraOrbit.updateProjectionMatrix();
  }

  private setPlayerGhostMode(idx: 0 | 1, translucent: boolean, crownIdx: number | null): void {
    this.playerDepthMeshes[idx].visible = translucent;
    setGhostMode(this.playerMeshes[idx], this.playerParts[idx], translucent, 0.34);
    if (crownIdx === idx) {
      this.crownMesh.visible = !translucent;
    }
  }

  public update(snap: PingPongSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    let crownIdx: number | null = null;
    for (let idx = 0 as 0 | 1; idx < 2; idx = (idx + 1) as 0 | 1) {
      const p = snap.players[idx]!;
      if (p.characterId !== this.playerCharIds[idx]) {
        this.playerCharIds[idx] = p.characterId;
        const geo = this.charCache.getGeometry(p.characterId);
        this.playerDepthMeshes[idx]!.geometry = geo;
        this.playerMeshes[idx]!.geometry = geo;
      }
      if (this.leaderPlayerId && p.playerId === this.leaderPlayerId) crownIdx = idx;

      const react: CharacterReaction =
        snap.isGameFinished && snap.winnerPlayerId === p.playerId
          ? 'strike'
          : p.swingTimer > 0
            ? 'chambara_slash'
            : 'chambara_idle';
      const pose = this.playerPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: p.characterId,
          rootX: p.x,
          rootY: 0,
          rootZ: idx === 0 ? PINGPONG_CONSTANTS.TABLE_HALF_L + 0.45 : -(PINGPONG_CONSTANTS.TABLE_HALF_L + 0.43),
          baseYaw: idx === 0 ? Math.PI : 0,
          reaction: react,
          reactionTime: p.swingTimer > 0 ? 0.3 - p.swingTimer : this.clock,
          clock: this.clock,
          swingProgress: p.powerHeld ? 1 : 0,
          seedOffset: idx * 1.9,
        },
        pose,
      );
      this.playerDepthMeshes[idx]!.position.copy(pose.bodyPos);
      this.playerDepthMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.playerDepthMeshes[idx]!.scale.copy(pose.bodyScale);
      this.playerMeshes[idx]!.position.copy(pose.bodyPos);
      this.playerMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.playerMeshes[idx]!.scale.copy(pose.bodyScale);
      this.playerParts[idx].write(0, pose);
      this.playerParts[idx].commit();

      // Free live 3D paddle for both players (mirrored by side & handedness + rubber color flip on backhand!)
      const dirSign = idx === 0 ? 1 : -1;
      const handSign = p.handedness === 'right' ? 1 : -1;
      const sideSign = p.strokeSide === 'forehand' ? 1 : -1;
      const targetFlipY =
        idx === 0
          ? p.strokeSide === 'forehand' ? Math.PI : 0
          : p.strokeSide === 'forehand' ? 0 : Math.PI;
      this.paddleFlipY[idx] += (targetFlipY - this.paddleFlipY[idx]!) * Math.min(1, dt * 16);
      const swingProg = p.swingTimer > 0 ? 1 - p.swingTimer / 0.3 : 0;
      const sweepZ = p.swingTimer > 0 ? -dirSign * Math.sin(swingProg * Math.PI) * 0.24 : 0;
      const sweepYaw = p.swingTimer > 0 ? Math.sin(swingProg * Math.PI) * 0.85 * handSign * sideSign : 0;
      const padX = p.paddleX * PINGPONG_CONSTANTS.TABLE_HALF_W + dirSign * handSign * sideSign * 0.14;
      const padY = 1.06 + (p.powerHeld ? 0.08 : 0) - p.paddlePitch * 0.16;
      const padZ = dirSign * (PINGPONG_CONSTANTS.TABLE_HALF_L + 0.08) + sweepZ;
      const pad = this.paddleMeshes[idx]!;
      pad.position.set(padX, padY, padZ);
      pad.rotation.set(
        dirSign * (-0.20 - p.paddlePitch * 0.50 - (p.powerHeld ? 0.18 : 0)),
        this.paddleFlipY[idx]! + p.paddleYaw * 0.65 + sweepYaw,
        -0.28 * sideSign * handSign - p.paddleRoll * 0.45,
      );
    }

    // Ball & Dynamic Trail
    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
    this.shadows.place(this.ballShadow, snap.ballPos, floorUnderBall(snap.ballPos), 0.16);
    for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
      this.ballTrailHistory[i]!.copy(this.ballTrailHistory[i - 1]!);
    }
    this.ballTrailHistory[0]!.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const pt = this.ballTrailHistory[i]!;
      this.ballTrailPositions[i * 3] = pt.x;
      this.ballTrailPositions[i * 3 + 1] = pt.y;
      this.ballTrailPositions[i * 3 + 2] = pt.z;
    }
    this.ballTrail.geometry.attributes['position']!.needsUpdate = true;
    const trailMat = this.ballTrail.material as THREE.LineBasicMaterial;
    if (snap.phase === 'rally') {
      this.ballTrail.visible = true;
      trailMat.color.set(
        snap.lastShotKind === 'smash'
          ? '#facc15'
          : snap.lastShotKind === 'spin'
            ? '#38bdf8'
            : '#fb923c',
      );
      trailMat.opacity = snap.lastShotKind === 'smash' ? 0.92 : 0.65;
    } else {
      this.ballTrail.visible = false;
    }

    const showHalo =
      snap.phase === 'rally' && snap.inReturnWindow && !snap.players[snap.hitterIndex].isAi;
    this.haloRing.visible = showHalo;
    if (showHalo) {
      this.haloRing.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
      this.haloRing.scale.setScalar(1 + Math.sin(this.clock * (snap.inPerfectWindow ? 24 : 14)) * 0.14);
      (this.haloRing.material as THREE.MeshBasicMaterial).color.set(
        snap.inPerfectWindow ? '#4ade80' : '#38bdf8',
      );
    }

    this.crownMesh.visible = crownIdx !== null;
    if (crownIdx !== null) {
      const p = snap.players[crownIdx]!;
      const pose = this.playerPoses[crownIdx]!;
      placeCrown(this.crownMesh, pose, p.characterId, this.clock);
    }

    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    LOFT_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(npcPose(n, excited ? 'seated_cheer' : 'seated_idle', this.clock), pose);
      this.npcParts.write(idx, pose);
    });
    this.crowd.write(this.npcPoses);
    this.npcParts.commit();

    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const isBracket =
      isBracketPhase(snap.phase) ||
      (snap.phase === 'game_over' && Boolean(snap.tournament));
    const isSplitScreen = !isBracket && !snap.players[0].isAi && !snap.players[1].isAi;
    const lr = Math.min(1, dt * 4.5);

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);

    if (isBracket) {
      this.setPlayerGhostMode(0, false, crownIdx);
      this.setPlayerGhostMode(1, false, crownIdx);
      const ang = this.clock * 0.24;
      this.cameraOrbit.aspect = w / h;
      this.cameraOrbit.updateProjectionMatrix();
      this.cameraOrbit.position.set(Math.sin(ang) * 5.8, 2.8, Math.cos(ang) * 5.8);
      this.cameraOrbit.lookAt(0, 0.9, 0);
      this.renderer.render(this.scene, this.cameraOrbit);
    } else if (isSplitScreen) {
      const halfW = Math.floor(w / 2);
      const rightW = w - halfW;
      this.cameraP1.aspect = halfW / h;
      this.cameraP1.updateProjectionMatrix();
      this.cameraP2.aspect = rightW / h;
      this.cameraP2.updateProjectionMatrix();

      const tCam0X = snap.players[0].paddleX * 0.28 + snap.ballPos.x * 0.20;
      this.cameraP1.position.x += (tCam0X - this.cameraP1.position.x) * lr;
      this.cameraP1.position.set(this.cameraP1.position.x, 2.02, 4.28);
      this.cameraP1.lookAt(snap.ballPos.x * 0.2, 0.86, -0.08);

      const tCam1X = snap.players[1].paddleX * 0.28 + snap.ballPos.x * 0.20;
      this.cameraP2.position.x += (tCam1X - this.cameraP2.position.x) * lr;
      this.cameraP2.position.set(this.cameraP2.position.x, 2.02, -4.28);
      this.cameraP2.lookAt(snap.ballPos.x * 0.2, 0.86, 0.08);

      this.renderer.setScissorTest(true);
      this.setPlayerGhostMode(0, true, crownIdx);
      this.setPlayerGhostMode(1, false, crownIdx);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cameraP1);

      this.setPlayerGhostMode(0, false, crownIdx);
      this.setPlayerGhostMode(1, true, crownIdx);
      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      this.renderer.render(this.scene, this.cameraP2);

      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    } else {
      this.setPlayerGhostMode(0, true, crownIdx);
      this.setPlayerGhostMode(1, false, crownIdx);
      this.cameraP1.aspect = w / h;
      this.cameraP1.updateProjectionMatrix();
      const targetCamX = snap.players[0].paddleX * 0.28 + snap.ballPos.x * 0.20;
      this.cameraP1.position.x += (targetCamX - this.cameraP1.position.x) * lr;
      this.cameraP1.position.set(this.cameraP1.position.x, 2.02, 4.28);
      this.cameraP1.lookAt(snap.ballPos.x * 0.2, 0.86, -0.08);
      this.renderer.render(this.scene, this.cameraP1);
    }

    this.stats.endFrame(dt);
  }

  public getTelemetry(): RenderTelemetry {
    return this.stats.telemetry('aiming');
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
    this.renderer.setScissorTest(false);
  }
}
