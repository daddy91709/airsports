import * as THREE from 'three';
import { AIRHOCKEY_CONSTANTS, type AirHockeySnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createFoodBodyGeometry,
  createSharedEyeballGeometry,
  type CharacterFrameOutput,
} from './characters.js';
import { buildAirHockeyEnvironment } from './airhockeyEnvironment.js';

interface ArcadeNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const ARCADE_NPCS: readonly ArcadeNpcSpec[] = [
  { characterId: 'burger', x: -3.15, y: 0.48, z: -1.3, yaw: 1.5, seed: 0.2 },
  { characterId: 'nigiri', x: -3.15, y: 0.48, z: 0.1, yaw: 1.55, seed: 1.1 },
  { characterId: 'broccoli', x: -3.15, y: 0.48, z: 1.4, yaw: 1.65, seed: 2.0 },
  { characterId: 'carrot', x: 3.15, y: 0.48, z: -1.3, yaw: -1.5, seed: 2.9 },
  { characterId: 'gyoza', x: 3.15, y: 0.48, z: 0.1, yaw: -1.55, seed: 3.8 },
  { characterId: 'onigiri', x: 3.15, y: 0.48, z: 1.4, yaw: -1.65, seed: 4.7 },
];

const TOTAL_CHARS = 2 + ARCADE_NPCS.length;
const TRAIL_SAMPLES = 12;
const SPARK_COUNT = 64;

/**
 * Top-down Neon Arcade Air Hockey scene:
 * - Overhead camera clearly showing the entire rink AND glimpses of both food characters
 *   reaching in from the ends to drive their Blender `airhockey_mallet.glb` strikers.
 * - Glowing puck speed trail & impact sparks, < 26 draw calls.
 */
export class AirHockeyScene {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildAirHockeyEnvironment>;

  private foodMat: THREE.MeshStandardMaterial;
  private playerMeshes: [THREE.Mesh, THREE.Mesh];
  private playerCharIds: [CharacterId, CharacterId] = ['pizza', 'hotdog'];
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;

  private malletMeshes: [THREE.Mesh, THREE.Mesh];
  private malletMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private puckMesh: THREE.Mesh;
  private puckTrail: THREE.Line;
  private trailPositions: Float32Array;
  private trailHistory: THREE.Vector3[] = [];

  private sparksPoints: THREE.Points;
  private sparkPositions: Float32Array;
  private sparks: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private sparksActive = false;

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

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.playerPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = ARCADE_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090d1f');
    this.scene.fog = new THREE.Fog('#090d1f', 12, 30);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 50);
    // Clean overhead top-down view framing full table AND both players at the ends!
    this.camera.position.set(0, 6.25, 0.08);
    this.camera.lookAt(0, AIRHOCKEY_CONSTANTS.TABLE_Y, 0);

    this.scene.add(new THREE.HemisphereLight('#e0f2fe', '#1e1b4b', 1.45));
    const key = new THREE.DirectionalLight('#ffffff', 1.35);
    key.position.set(2, 9, 4);
    this.scene.add(key);

    this.envBuild = buildAirHockeyEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // Food players (seen from overhead at both ends) + cheering spectators
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.44, metalness: 0.05 });
    this.playerMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat),
      new THREE.Mesh(charCache.getGeometry('hotdog'), this.foodMat),
    ];
    this.scene.add(this.playerMeshes[0], this.playerMeshes[1]);

    const byChar = new Map<CharacterId, number[]>();
    ARCADE_NPCS.forEach((n, idx) => {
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
      if (this.playerCharIds[0] === cid) this.playerMeshes[0].geometry = geo;
      if (this.playerCharIds[1] === cid) this.playerMeshes[1].geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedLimbs, this.sharedExtremities, this.sharedEyes);

    // Mallets & Puck (Blender GLBs)
    this.malletMats = [
      new THREE.MeshStandardMaterial({ color: '#38bdf8', vertexColors: true, roughness: 0.25, metalness: 0.25 }),
      new THREE.MeshStandardMaterial({ color: '#fb7185', vertexColors: true, roughness: 0.25, metalness: 0.25 }),
    ];
    const fbMallet = new THREE.CylinderGeometry(0.145, 0.145, 0.08, 18);
    this.malletMeshes = [
      new THREE.Mesh(fbMallet, this.malletMats[0]),
      new THREE.Mesh(fbMallet, this.malletMats[1]),
    ];
    this.scene.add(this.malletMeshes[0], this.malletMeshes[1]);

    const fbPuck = new THREE.CylinderGeometry(0.095, 0.095, 0.04, 18);
    this.puckMesh = new THREE.Mesh(
      fbPuck,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.35 }),
    );
    this.scene.add(this.puckMesh);

    void loadSingleGlbGeometry('/assets/airhockey_mallet.glb').then((g) => {
      if (!g) return;
      fbMallet.dispose();
      this.malletMeshes[0].geometry = g;
      this.malletMeshes[1].geometry = g;
    });
    void loadSingleGlbGeometry('/assets/airhockey_puck.glb').then((g) => {
      if (!g) return;
      fbPuck.dispose();
      this.puckMesh.geometry = g;
    });

    // Puck speed trail
    this.trailPositions = new Float32Array(TRAIL_SAMPLES * 3);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      this.trailHistory.push(new THREE.Vector3(0, AIRHOCKEY_CONSTANTS.TABLE_Y + 0.025, 0));
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.puckTrail = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.78 }),
    );
    this.puckTrail.frustumCulled = false;
    this.scene.add(this.puckTrail);

    // Impact sparks
    this.sparkPositions = new Float32Array(SPARK_COUNT * 3);
    const cols = new Float32Array(SPARK_COUNT * 3);
    const pal = ['#22d3ee', '#f472b6', '#fde047', '#ffffff'].map((h) => new THREE.Color(h));
    for (let i = 0; i < SPARK_COUNT; i++) {
      const c = pal[i % pal.length]!;
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
      this.sparks.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.sparksPoints = new THREE.Points(
      sGeo,
      new THREE.PointsMaterial({ size: 0.14, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.sparksPoints.visible = false;
    this.scene.add(this.sparksPoints);
  }

  public setLeaderPlayerId(_id: string | null): void {}

  public triggerSparks(x: number, z: number, count = 20): void {
    this.sparksActive = true;
    this.sparksPoints.visible = true;
    for (let i = 0; i < count; i++) {
      const s = this.sparks[Math.floor(Math.random() * SPARK_COUNT)]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.4;
      s.x = x;
      s.y = AIRHOCKEY_CONSTANTS.TABLE_Y + 0.08;
      s.z = z;
      s.vx = Math.cos(ang) * spd;
      s.vy = 1.2 + Math.random() * 1.6;
      s.vz = Math.sin(ang) * spd;
      s.life = 0.28 + Math.random() * 0.22;
    }
  }

  public triggerGoalCheer(): void {
    this.cheerTimer = 1.6;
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

  public update(snap: AirHockeySnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const ty = AIRHOCKEY_CONSTANTS.TABLE_Y;
    for (let idx = 0 as 0 | 1; idx < 2; idx = (idx + 1) as 0 | 1) {
      const p = snap.players[idx]!;
      if (p.characterId !== this.playerCharIds[idx]) {
        this.playerCharIds[idx] = p.characterId;
        this.playerMeshes[idx]!.geometry = this.charCache.getGeometry(p.characterId);
      }
      this.malletMats[idx]!.color.set(getThemeColorById(p.themeColor).hex);
      this.malletMeshes[idx]!.position.set(p.malletX, ty + 0.005, p.malletZ);

      // Stand food character right behind their goal edge, leaning over to guide mallet!
      const standZ = idx === 0 ? AIRHOCKEY_CONSTANTS.TABLE_HALF_L + 0.42 : -(AIRHOCKEY_CONSTANTS.TABLE_HALF_L + 0.42);
      const pose = this.playerPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: p.characterId,
          rootX: p.malletX * 0.78,
          rootY: 0.16,
          rootZ: standZ,
          baseYaw: idx === 0 ? Math.PI : 0,
          reaction: snap.isGameFinished && snap.winnerPlayerId === p.playerId ? 'strike' : 'aiming',
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0.35,
          seedOffset: idx * 2.1,
        },
        pose,
      );
      // Reach right arm toward live mallet handle so you clearly see them driving it from above!
      pose.extremities[1]!.pos.set(p.malletX, ty + 0.14, p.malletZ);
      pose.segments[3]!.end.set(p.malletX, ty + 0.14, p.malletZ);
      this.playerMeshes[idx]!.position.copy(pose.bodyPos);
      this.playerMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.playerMeshes[idx]!.scale.copy(pose.bodyScale);
      this.writeShared(idx, pose);
    }

    // Puck & trail
    this.puckMesh.position.set(snap.puckPos.x, ty + 0.004, snap.puckPos.z);
    for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
      this.trailHistory[i]!.copy(this.trailHistory[i - 1]!);
    }
    this.trailHistory[0]!.set(snap.puckPos.x, ty + 0.028, snap.puckPos.z);
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const pt = this.trailHistory[i]!;
      this.trailPositions[i * 3] = pt.x;
      this.trailPositions[i * 3 + 1] = pt.y;
      this.trailPositions[i * 3 + 2] = pt.z;
    }
    this.puckTrail.geometry.attributes['position']!.needsUpdate = true;
    this.puckTrail.visible = snap.phase === 'playing';

    // Spectators
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    ARCADE_NPCS.forEach((n, idx) => {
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

    // Sparks
    if (this.sparksActive) {
      let alive = false;
      for (let i = 0; i < SPARK_COUNT; i++) {
        const s = this.sparks[i]!;
        if (s.life > 0) {
          alive = true;
          s.life -= dt;
          s.vy -= 5.2 * dt;
          s.x += s.vx * dt;
          s.y = Math.max(ty + 0.02, s.y + s.vy * dt);
          s.z += s.vz * dt;
          this.sparkPositions[i * 3] = s.x;
          this.sparkPositions[i * 3 + 1] = s.y;
          this.sparkPositions[i * 3 + 2] = s.z;
        } else {
          this.sparkPositions[i * 3 + 1] = -10;
        }
      }
      this.sparksPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.sparksActive = false;
        this.sparksPoints.visible = false;
      }
    }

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
