import * as THREE from 'three';
import { SHUFFLEBOARD_CONSTANTS, type ShuffleboardSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
  type CharacterFrameOutput,
} from './characters.js';
import { buildShuffleboardEnvironment } from './shuffleboardEnvironment.js';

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
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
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
  private readonly tmpColor = new THREE.Color();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = DECK_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f97316');
    this.scene.fog = new THREE.Fog('#fdba74', 24, 64);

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

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const byChar = new Map<CharacterId, number[]>();
    DECK_NPCS.forEach((n, idx) => {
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
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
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
    this.cheerTimer = 1.5;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeShared(slot: number, pose: CharacterFrameOutput, hideEyes = false): void {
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
    if (hideEyes) {
      this.tmpMat.makeScale(0, 0, 0);
      this.sharedEyes.setMatrixAt(yb, this.tmpMat);
      this.sharedEyes.setMatrixAt(yb + 1, this.tmpMat);
    } else {
      this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
      this.sharedEyes.setMatrixAt(yb, this.tmpMat);
      this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
      this.sharedEyes.setMatrixAt(yb + 1, this.tmpMat);
    }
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
      count++;
    }
    this.puckMeshes.count = count;
    this.puckMeshes.instanceMatrix.needsUpdate = true;
    if (this.puckMeshes.instanceColor) this.puckMeshes.instanceColor.needsUpdate = true;

    this.previewPuck.visible = snap.phase === 'aiming';
    if (this.previewPuck.visible && active) {
      this.previewPuck.position.set(0, SHUFFLEBOARD_CONSTANTS.TABLE_Y + 0.01, SHUFFLEBOARD_CONSTANTS.LAUNCH_Z);
      this.previewMat.color.set(getThemeColorById(active.themeColor).hex);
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
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose, true);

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
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? 'standing_cheer' : 'seated_idle',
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
    this.heroFoodMat.dispose();
    for (const d of this.envBuild.disposables) d.dispose();
  }
}
