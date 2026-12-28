import * as THREE from 'three';
import type { PingPongSnapshot } from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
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
  { characterId: 'burger', x: -3.85, y: 0.52, z: -2.0, yaw: 1.4, seed: 0.3 },
  { characterId: 'hotdog', x: -3.85, y: 0.52, z: -0.4, yaw: 1.55, seed: 1.2 },
  { characterId: 'broccoli', x: -3.85, y: 0.52, z: 1.1, yaw: 1.7, seed: 2.1 },
  { characterId: 'carrot', x: 3.85, y: 0.52, z: -2.0, yaw: -1.4, seed: 3.0 },
  { characterId: 'gyoza', x: 3.85, y: 0.52, z: -0.4, yaw: -1.55, seed: 3.9 },
  { characterId: 'onigiri', x: 3.85, y: 0.52, z: 1.1, yaw: -1.7, seed: 4.8 },
];

const TOTAL_CHARS = 2 + LOFT_NPCS.length;

/**
 * Stylized 3D Ping Pong set in "Arcade Neon Table Tennis Loft".
 * Features Blender `pingpong_paddle.glb` in both players' hands, bright orange ball
 * with pulsing return-window halo, cheering lounge spectators, and < 26 draw calls!
 */
export class PingPongScene {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildPingPongEnvironment>;

  private foodMat: THREE.MeshStandardMaterial;
  private playerMeshes: [THREE.Mesh, THREE.Mesh];
  private playerCharIds: [CharacterId, CharacterId] = ['pizza', 'nigiri'];
  private paddleMeshes: [THREE.Mesh, THREE.Mesh];
  private ballMesh: THREE.Mesh;
  private haloRing: THREE.Mesh;
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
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
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 70);
    this.camera.position.set(0, 2.38, 4.15);
    this.camera.lookAt(0, 0.85, -0.35);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#312e81', 1.3));
    const lamp = new THREE.DirectionalLight('#ffffff', 1.55);
    lamp.position.set(2, 8, 4);
    this.scene.add(lamp);

    this.envBuild = buildPingPongEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.playerMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('nigiri'), this.foodMat),
    ];
    this.scene.add(this.playerMeshes[0], this.playerMeshes[1]);

    const padMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 });
    const fbGeo = new THREE.BoxGeometry(0.16, 0.22, 0.02);
    this.paddleMeshes = [new THREE.Mesh(fbGeo, padMat), new THREE.Mesh(fbGeo, padMat)];
    this.scene.add(this.paddleMeshes[0], this.paddleMeshes[1]);
    void loadSingleGlbGeometry('/assets/pingpong_paddle.glb').then((g) => {
      if (!g) return;
      fbGeo.dispose();
      this.paddleMeshes[0].geometry = g;
      this.paddleMeshes[1].geometry = g;
    });

    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 14, 10),
      new THREE.MeshStandardMaterial({ color: '#fb923c', emissive: '#f97316', emissiveIntensity: 0.45, roughness: 0.2 }),
    );
    this.scene.add(this.ballMesh);

    this.haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.19, 20),
      new THREE.MeshBasicMaterial({ color: '#4ade80', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    this.haloRing.visible = false;
    this.scene.add(this.haloRing);

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    const byChar = new Map<CharacterId, number[]>();
    LOFT_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.playerCharIds[0] === cid) this.playerMeshes[0].geometry = geo;
      if (this.playerCharIds[1] === cid) this.playerMeshes[1].geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);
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
        this.playerMeshes[idx]!.geometry = this.charCache.getGeometry(p.characterId);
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
          rootZ: idx === 0 ? 1.82 : -1.82,
          baseYaw: idx === 0 ? Math.PI : 0,
          reaction: react,
          reactionTime: p.swingTimer > 0 ? 0.28 - p.swingTimer : this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: idx * 1.9,
        },
        pose,
      );
      this.playerMeshes[idx]!.position.copy(pose.bodyPos);
      this.playerMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.playerMeshes[idx]!.scale.copy(pose.bodyScale);
      this.writeShared(idx, pose);

      const pad = this.paddleMeshes[idx]!;
      pad.position.copy(pose.rightHandWorld);
      pad.rotation.set(0.25, idx === 0 ? Math.PI : 0, p.swingTimer > 0 ? 0.9 : 0.2);
    }

    this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
    this.haloRing.visible =
      snap.phase === 'rally' && snap.inReturnWindow && !snap.players[snap.hitterIndex].isAi;
    if (this.haloRing.visible) {
      this.haloRing.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
      this.haloRing.scale.setScalar(1 + Math.sin(this.clock * 18) * 0.14);
    }

    this.crownMesh.visible = crownIdx !== null;
    if (crownIdx !== null) {
      const p = snap.players[crownIdx]!;
      const pose = this.playerPoses[crownIdx]!;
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
      this.writeShared(2 + idx, pose);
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

    this.camera.position.x += (snap.ballPos.x * 0.35 - this.camera.position.x) * Math.min(1, dt * 4);
    this.camera.lookAt(snap.ballPos.x * 0.25, 0.88, -0.35);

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
