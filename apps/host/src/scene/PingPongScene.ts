import * as THREE from 'three';
import { PINGPONG_CONSTANTS, type PingPongSnapshot } from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createFoodBodyGeometry,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import { buildPingPongEnvironment } from './pingpongEnvironment.js';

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
 * - Translucent behind-player POV for Player 0 so the live 3D paddle & ball are 100% unobstructed.
 * - Free live 3D paddle motion mirroring Right-Handed / Left-Handed setup & Forehand / Backhand sweeps.
 * - Dynamic ball trail colored by shot type (orange normal, cyan spin, gold smash).
 * - Two-tier return halo (sky = normal window, bright emerald = perfect Smash/Spin timing!).
 */
export class PingPongScene {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildPingPongEnvironment>;

  // Independent translucent hero materials (Player 0)
  private heroBodyMat: THREE.MeshStandardMaterial;
  private heroLimbMat: THREE.MeshStandardMaterial;
  private heroEyeMat: THREE.MeshStandardMaterial;
  private heroDepthMesh: THREE.Mesh;
  private heroBodyMesh: THREE.Mesh;
  private heroLimbs: THREE.InstancedMesh;
  private heroExtremities: THREE.InstancedMesh;
  private heroEyes: THREE.InstancedMesh;

  // Opaque opponent + lightweight low-poly spectators
  private foodMat: THREE.MeshStandardMaterial;
  private oppMesh: THREE.Mesh;
  private playerCharIds: [CharacterId, CharacterId] = ['pizza', 'nigiri'];
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;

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

  private clock = 0;
  private cheerTimer = 0;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.playerPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = LOFT_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1e1b4b');
    this.scene.fog = new THREE.Fog('#1e1b4b', 16, 40);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 70);
    this.camera.position.set(0, 2.02, 4.28);
    this.camera.lookAt(0, 0.86, -0.08);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#312e81', 1.3));
    const lamp = new THREE.DirectionalLight('#ffffff', 1.55);
    lamp.position.set(2, 8, 4);
    this.scene.add(lamp);

    this.envBuild = buildPingPongEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // 1. Translucent Player 0 hero (ghosted so paddle & incoming ball are crystal clear)
    this.heroBodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.04,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.heroLimbMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.46,
      metalness: 0.08,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.heroEyeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.06,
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
    this.heroLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10), this.heroLimbMat, 8);
    this.heroExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), this.heroLimbMat, 4);
    const eyeGeo = createSharedEyeballGeometry();
    this.heroEyes = new THREE.InstancedMesh(eyeGeo, this.heroEyeMat, 2);
    this.heroLimbs.renderOrder = 5;
    this.heroExtremities.renderOrder = 5;
    this.heroEyes.renderOrder = 5;
    this.heroEyes.visible = false;
    this.heroLimbs.frustumCulled = false;
    this.heroExtremities.frustumCulled = false;
    this.heroEyes.frustumCulled = false;
    this.scene.add(this.heroDepthMesh, this.heroBodyMesh, this.heroLimbs, this.heroExtremities, this.heroEyes);

    // 2. Opaque Opponent (Player 1 / AI) + Lightweight low-poly spectators
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.oppMesh = new THREE.Mesh(charCache.getGeometry('nigiri'), this.foodMat);
    this.scene.add(this.oppMesh);

    const byChar = new Map<CharacterId, number[]>();
    LOFT_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(createFoodBodyGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.playerCharIds[0] === cid) {
        this.heroDepthMesh.geometry = geo;
        this.heroBodyMesh.geometry = geo;
      }
      if (this.playerCharIds[1] === cid) this.oppMesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    const totalOpaque = 1 + NPC_COUNT;
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), limbMat, totalOpaque * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), limbMat, totalOpaque * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      eyeGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      totalOpaque * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 3. Paddles (solid & crisp, renderOrder = 3 so they pop past ghost hero!)
    const padMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 });
    const fbGeo = new THREE.BoxGeometry(0.16, 0.22, 0.02);
    this.paddleMeshes = [new THREE.Mesh(fbGeo, padMat), new THREE.Mesh(fbGeo, padMat)];
    this.paddleMeshes[0].renderOrder = 3;
    this.paddleMeshes[0].rotation.order = 'XZY';
    this.paddleMeshes[1].rotation.order = 'XZY';
    this.paddleMeshes[0].scale.setScalar(1.22);
    this.paddleMeshes[1].scale.setScalar(1.22);
    this.scene.add(this.paddleMeshes[0], this.paddleMeshes[1]);
    void loadSingleGlbGeometry('/assets/pingpong_paddle.glb').then((g) => {
      if (!g) return;
      fbGeo.dispose();
      this.paddleMeshes[0].geometry = g;
      this.paddleMeshes[1].geometry = g;
    });

    // 4. Ball & Dynamic Shot Trail
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PINGPONG_CONSTANTS.BALL_RADIUS * 1.35, 14, 10),
      new THREE.MeshStandardMaterial({ color: '#fb923c', emissive: '#f97316', emissiveIntensity: 0.48, roughness: 0.2 }),
    );
    this.ballMesh.renderOrder = 4;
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

    // 5. Two-tier Return Window Halo (sky = normal, emerald = perfect Smash/Spin timing!)
    this.haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.13, 0.185, 22),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
    );
    this.haloRing.visible = false;
    this.scene.add(this.haloRing);

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerCheer(): void {
    this.cheerTimer = 1.3;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeHeroShared(pose: CharacterFrameOutput): void {
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.heroLimbs.setMatrixAt(i, this.tmpMat);
    }
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.heroExtremities.setMatrixAt(i, this.tmpMat);
    }
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.heroEyes.setMatrixAt(0, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.heroEyes.setMatrixAt(1, this.tmpMat);
    this.heroLimbs.instanceMatrix.needsUpdate = true;
    this.heroExtremities.instanceMatrix.needsUpdate = true;
    this.heroEyes.instanceMatrix.needsUpdate = true;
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

  public update(snap: PingPongSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    let crownIdx: number | null = null;
    for (let idx = 0; idx < 2; idx++) {
      const p = snap.players[idx]!;
      if (p.characterId !== this.playerCharIds[idx]) {
        this.playerCharIds[idx] = p.characterId;
        const geo = this.charCache.getGeometry(p.characterId);
        if (idx === 0) {
          this.heroDepthMesh.geometry = geo;
          this.heroBodyMesh.geometry = geo;
        } else {
          this.oppMesh.geometry = geo;
        }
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
      if (idx === 0) {
        this.heroDepthMesh.position.copy(pose.bodyPos);
        this.heroDepthMesh.quaternion.copy(pose.bodyQuat);
        this.heroDepthMesh.scale.copy(pose.bodyScale);
        this.heroBodyMesh.position.copy(pose.bodyPos);
        this.heroBodyMesh.quaternion.copy(pose.bodyQuat);
        this.heroBodyMesh.scale.copy(pose.bodyScale);
        this.writeHeroShared(pose);

        // Free live 3D paddle for P0 (mirrored by handedness + 180° rubber color flip on backhand!)
        const handSign = p.handedness === 'right' ? 1 : -1;
        const sideSign = p.strokeSide === 'forehand' ? 1 : -1;
        const targetFlipY = p.strokeSide === 'forehand' ? Math.PI : 0;
        this.paddleFlipY[0] += (targetFlipY - this.paddleFlipY[0]) * Math.min(1, dt * 16);
        const swingProg = p.swingTimer > 0 ? 1 - p.swingTimer / 0.3 : 0;
        const sweepZ = p.swingTimer > 0 ? -Math.sin(swingProg * Math.PI) * 0.24 : 0;
        const sweepYaw = p.swingTimer > 0 ? Math.sin(swingProg * Math.PI) * 0.85 * handSign * sideSign : 0;
        const padX = p.paddleX * PINGPONG_CONSTANTS.TABLE_HALF_W + handSign * sideSign * 0.14;
        const padY = 1.06 + (p.powerHeld ? 0.08 : 0) - p.paddlePitch * 0.16;
        const padZ = PINGPONG_CONSTANTS.TABLE_HALF_L + 0.08 + sweepZ;
        const pad = this.paddleMeshes[0]!;
        pad.position.set(padX, padY, padZ);
        pad.rotation.set(
          -0.20 - p.paddlePitch * 0.50 - (p.powerHeld ? 0.18 : 0),
          this.paddleFlipY[0] + p.paddleYaw * 0.65 + sweepYaw,
          -0.28 * sideSign * handSign - p.paddleRoll * 0.45,
        );
      } else {
        this.oppMesh.position.copy(pose.bodyPos);
        this.oppMesh.quaternion.copy(pose.bodyQuat);
        this.oppMesh.scale.copy(pose.bodyScale);
        this.writeShared(0, pose);
        const targetFlipY = p.strokeSide === 'forehand' ? 0 : Math.PI;
        this.paddleFlipY[1] += (targetFlipY - this.paddleFlipY[1]) * Math.min(1, dt * 16);
        const pad = this.paddleMeshes[1]!;
        pad.position.set(
          p.paddleX * PINGPONG_CONSTANTS.TABLE_HALF_W,
          1.08,
          -(PINGPONG_CONSTANTS.TABLE_HALF_L + 0.08),
        );
        pad.rotation.set(
          0.20,
          this.paddleFlipY[1],
          p.swingTimer > 0 ? -0.85 : 0.22 * (p.strokeSide === 'forehand' ? 1 : -1),
        );
      }
    }

    // Ball & Dynamic Trail
    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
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

    // Two-tier return window halo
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

    // Hide crown on translucent P0 so it never floats awkwardly; show on P1 leader
    this.crownMesh.visible = crownIdx === 1;
    if (crownIdx === 1) {
      const p = snap.players[1]!;
      const pose = this.playerPoses[1]!;
      const anchor = getCharacterAnchor(p.characterId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * pose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(pose.bodyQuat);
      this.crownMesh.position.copy(pose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(pose.bodyQuat).multiply(this.tmpQuat);
    }

    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    LOFT_NPCS.forEach((n, idx) => {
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
      this.writeShared(1 + idx, pose);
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

    const targetCamX = snap.players[0].paddleX * 0.28 + snap.ballPos.x * 0.20;
    this.camera.position.x += (targetCamX - this.camera.position.x) * Math.min(1, dt * 4.5);
    this.camera.lookAt(snap.ballPos.x * 0.2, 0.86, -0.08);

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
