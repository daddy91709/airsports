import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type RaftingSnapshot, raftingRiverCenterX } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { type CharacterAssetCache, resolvePublicAssetUrl } from './characterAssets.js';
import {
  type CharacterFrameOutput,
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
} from './characters.js';
import { type RaftingEnvBuild, buildRaftingEnvironment } from './raftingEnvironment.js';

interface BoatVisual {
  root: THREE.Group;
  hull: THREE.Mesh;
  hullMat: THREE.MeshStandardMaterial;
  paddle: THREE.Mesh;
  charMesh: THREE.Mesh;
  charId: CharacterId;
}

/**
 * Alpine Canyon White-Water River Rafting 3D Scene (~25 DC, strictly < 35 DC).
 * Features curving canyon river, spinning watermill wheel, mossy boulders, slalom gates,
 * swirling vortices, whitewater chutes, and 4 animated food kayakers with double paddles.
 */
export class RaftingScene {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: RaftingEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly boats: BoatVisual[] = [];
  private readonly crownMesh: THREE.Mesh;
  private readonly sharedLimbs: THREE.InstancedMesh;
  private readonly sharedExt: THREE.InstancedMesh;
  private readonly sharedEyes: THREE.InstancedMesh;
  private readonly rocksInst: THREE.InstancedMesh;
  private readonly gatesInst: THREE.InstancedMesh;
  private readonly vortexInst: THREE.InstancedMesh;
  private readonly rapidsInst: THREE.InstancedMesh;
  private readonly splashPts: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly poses: CharacterFrameOutput[];
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpPosB = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  private leaderPlayerId: string | null = null;
  private disposed = false;
  private camInitialized = false;
  private clock = 0;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private currentFps = 60;
  private fpsAccum = 0;
  private fpsSamples = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.scene.background = new THREE.Color('#7dd3fc');
    this.scene.fog = new THREE.Fog('#bae6fd', 45, 165);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, w / h, 0.2, 240);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#0e7490', 1.25));
    const sun = new THREE.DirectionalLight('#fef9c3', 1.3);
    sun.position.set(22, 48, -18);
    this.scene.add(sun);

    this.envBuild = buildRaftingEnvironment();
    this.scene.add(
      this.envBuild.staticMesh,
      this.envBuild.emissiveMesh,
      this.envBuild.waterMesh,
      this.envBuild.waterwheelMesh,
    );

    // Instanced river obstacles & features (4 draw calls total!)
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.88 });
    this.rocksInst = new THREE.InstancedMesh(rockGeo, rockMat, 24);
    this.rocksInst.frustumCulled = false;

    const gateGeo = new THREE.CylinderGeometry(0.14, 0.16, 3.2, 8);
    const gateMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
    this.gatesInst = new THREE.InstancedMesh(gateGeo, gateMat, 24);
    this.gatesInst.frustumCulled = false;

    const vortexGeo = new THREE.TorusGeometry(1.0, 0.14, 6, 18);
    vortexGeo.rotateX(Math.PI / 2);
    const vortexMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.78,
    });
    this.vortexInst = new THREE.InstancedMesh(vortexGeo, vortexMat, 12);
    this.vortexInst.frustumCulled = false;

    const rapidGeo = new THREE.PlaneGeometry(1.0, 1.0);
    rapidGeo.rotateX(-Math.PI / 2);
    const rapidMat = new THREE.MeshBasicMaterial({
      color: '#f0f9ff',
      transparent: true,
      opacity: 0.65,
    });
    this.rapidsInst = new THREE.InstancedMesh(rapidGeo, rapidMat, 12);
    this.rapidsInst.frustumCulled = false;

    this.scene.add(this.rocksInst, this.gatesInst, this.vortexInst, this.rapidsInst);

    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
    const fbBoatGeo = new THREE.BoxGeometry(0.95, 0.45, 2.7);
    const fbPaddleGeo = new THREE.BoxGeometry(2.3, 0.14, 0.12);
    const geos = charCache.getGeometries();
    const initChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];

    for (let i = 0; i < 4; i++) {
      const root = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#38bdf8',
        roughness: 0.3,
        metalness: 0.1,
      });
      const hull = new THREE.Mesh(fbBoatGeo.clone(), hullMat);
      root.add(hull);

      const paddle = new THREE.Mesh(
        fbPaddleGeo.clone(),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }),
      );
      paddle.position.set(0, 0.72, 0.12);
      root.add(paddle);

      const charMesh = new THREE.Mesh(geos[initChars[i]!], this.foodMat);
      charMesh.matrixAutoUpdate = false;
      this.scene.add(charMesh);

      this.scene.add(root);
      this.boats.push({ root, hull, hullMat, paddle, charMesh, charId: initChars[i]! });
    }
    fbBoatGeo.dispose();
    fbPaddleGeo.dispose();

    const crownGeo = createGoldenCrownGeometry();
    this.crownMesh = new THREE.Mesh(
      crownGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.6 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 7);
    const extGeo = new THREE.SphereGeometry(1, 7, 6);
    const eyeGeo = createSharedEyeballGeometry();
    const darkMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6 });
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16 });
    this.sharedLimbs = new THREE.InstancedMesh(limbGeo, darkMat, 4 * 8);
    this.sharedExt = new THREE.InstancedMesh(extGeo, darkMat, 4 * 4);
    this.sharedEyes = new THREE.InstancedMesh(eyeGeo, eyeMat, 4 * 2);
    this.sharedLimbs.frustumCulled = false;
    this.sharedExt.frustumCulled = false;
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedLimbs, this.sharedExt, this.sharedEyes);
    this.poses = [0, 1, 2, 3].map(() => this.poseSolver.createOutput());

    // Water splash burst particles
    this.pPos = new Float32Array(48 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.splashPts = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#e0f2fe', size: 0.24, transparent: true, opacity: 0.9 }),
    );
    this.splashPts.visible = false;
    this.scene.add(this.splashPts);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (const b of this.boats) {
        if (b.charId === cid) b.charMesh.geometry = geo;
      }
    });

    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/kayak_boat.glb'), (gltf) => {
      if (this.disposed) return;
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        if (!found && o instanceof THREE.Mesh && o.geometry) found = o.geometry.clone();
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        // Bow is -Z in GLB; kayaks travel +Z -> rotateY(PI)
        g.rotateY(Math.PI);
        for (const b of this.boats) {
          b.hull.geometry.dispose();
          b.hull.geometry = g.clone();
        }
        g.dispose();
      }
    });
    loader.load(resolvePublicAssetUrl('/assets/kayak_paddle.glb'), (gltf) => {
      if (this.disposed) return;
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        if (!found && o instanceof THREE.Mesh && o.geometry) found = o.geometry.clone();
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        for (const b of this.boats) {
          b.paddle.geometry.dispose();
          b.paddle.geometry = g.clone();
        }
        g.dispose();
      }
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerSplash(x: number, z: number): void {
    this.pVel.length = 0;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.4 + Math.random() * 3.8;
      this.pVel.push({
        x: Math.cos(a) * sp,
        y: 2.2 + Math.random() * 3.2,
        z: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.25,
      });
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = 0.35;
      this.pPos[i * 3 + 2] = z;
    }
    this.splashPts.visible = true;
    (this.splashPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  public update(snap: RaftingSnapshot, dt: number): void {
    this.clock += dt;
    this.envBuild.waterwheelMesh.rotation.x = this.clock * 1.45;

    // Populate instanced boulders, slalom gate poles, vortices, and rapid chutes
    this.rocksInst.count = Math.min(24, snap.rocks.length);
    for (let i = 0; i < this.rocksInst.count; i++) {
      const rk = snap.rocks[i]!;
      this.tmpPos.set(rk.x, 0.25, rk.z);
      this.tmpEuler.set(0.2 * i, i * 0.9, 0.15 * i);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(rk.radius, rk.radius * 0.72, rk.radius);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.rocksInst.setMatrixAt(i, this.tmpMat);
    }
    this.rocksInst.instanceMatrix.needsUpdate = true;

    const gatePoleCount = Math.min(24, snap.gates.length * 2);
    this.gatesInst.count = gatePoleCount;
    this.tmpQuat.identity();
    this.tmpScale.set(1, 1, 1);
    for (let i = 0; i < snap.gates.length && i * 2 + 1 < 24; i++) {
      const g = snap.gates[i]!;
      this.tmpPos.set(g.x - g.halfGap, 1.45, g.z);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.gatesInst.setMatrixAt(i * 2, this.tmpMat);
      this.tmpColor.set('#22c55e');
      this.gatesInst.setColorAt(i * 2, this.tmpColor);

      this.tmpPos.set(g.x + g.halfGap, 1.45, g.z);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.gatesInst.setMatrixAt(i * 2 + 1, this.tmpMat);
      this.tmpColor.set('#facc15');
      this.gatesInst.setColorAt(i * 2 + 1, this.tmpColor);
    }
    this.gatesInst.instanceMatrix.needsUpdate = true;
    if (this.gatesInst.instanceColor) this.gatesInst.instanceColor.needsUpdate = true;

    this.vortexInst.count = Math.min(12, snap.vortices.length);
    for (let i = 0; i < this.vortexInst.count; i++) {
      const v = snap.vortices[i]!;
      this.tmpPos.set(v.x, 0.08, v.z);
      this.tmpEuler.set(0, this.clock * 4.5 * v.spinDir, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      const pulse = 0.86 + Math.sin(this.clock * 5 + i) * 0.1;
      this.tmpScale.set(v.radius * pulse, 1, v.radius * pulse);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.vortexInst.setMatrixAt(i, this.tmpMat);
    }
    this.vortexInst.instanceMatrix.needsUpdate = true;

    this.rapidsInst.count = Math.min(12, snap.rapids.length);
    for (let i = 0; i < this.rapidsInst.count; i++) {
      const rp = snap.rapids[i]!;
      this.tmpPos.set(rp.x, 0.06, rp.z);
      this.tmpQuat.identity();
      this.tmpScale.set(rp.width, 1, rp.length);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.rapidsInst.setMatrixAt(i, this.tmpMat);
    }
    this.rapidsInst.instanceMatrix.needsUpdate = true;

    // Update kayaks, paddles & seated food characters
    this.crownMesh.visible = false;
    const humans = snap.boats.filter((b) => !b.isAi);
    const focusBoats = humans.length > 0 ? humans : [snap.boats[0]!];
    let avgZ = 0;
    let avgX = 0;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < 4; i++) {
      const b = snap.boats[i]!;
      const bv = this.boats[i]!;
      const bobY = Math.sin(this.clock * 5.2 + i * 1.4) * 0.06;
      bv.root.position.set(b.x, bobY, b.z);
      bv.root.rotation.order = 'YXZ';
      bv.root.rotation.set(b.boostTimer > 0 ? -0.07 : 0, b.yaw, b.roll);
      bv.hullMat.color.set(getThemeColorById(b.themeColor).hex);

      // Double-bladed paddle visibly dips left (+X when paddleAnim < 0) / right (-X when paddleAnim > 0)
      bv.paddle.position.set(-b.paddleAnim * 0.16, 0.78 - Math.abs(b.paddleAnim) * 0.14, 0.14);
      bv.paddle.rotation.set(
        b.paddleAnim * 0.35,
        -b.paddleAnim * 0.55,
        b.paddleAnim * 0.65,
      );

      if (bv.charId !== b.characterId) {
        bv.charId = b.characterId;
        bv.charMesh.geometry = this.charCache.getGeometries()[b.characterId];
      }

      const pose = this.poses[i]!;
      this.poseSolver.solve(
        {
          characterId: b.characterId,
          rootX: b.x,
          rootY: bobY + 0.34,
          rootZ: b.z - 0.06,
          baseYaw: b.yaw,
          clock: this.clock + i * 0.5,
          reaction: b.finished ? 'strike' : b.stunTimer > 0 ? 'gutter' : 'aiming',
          reactionTime: this.clock % 2,
          swingProgress: Math.abs(b.paddleAnim),
          seedOffset: i * 1.1,
        },
        pose,
      );

      const scale = 1.05;
      this.tmpScale.copy(pose.bodyScale).multiplyScalar(scale);
      this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, this.tmpScale);
      bv.charMesh.matrix.copy(this.tmpMat);

      for (let k = 0; k < 8; k++) {
        const seg = pose.segments[k]!;
        composeLimbSegmentMatrix(seg.start, seg.end, seg.radius * scale, this.tmpMat);
        this.sharedLimbs.setMatrixAt(i * 8 + k, this.tmpMat);
      }
      for (let k = 0; k < 4; k++) {
        const ex = pose.extremities[k]!;
        this.tmpScale.copy(ex.scale).multiplyScalar(scale);
        this.tmpMat.compose(ex.pos, pose.bodyQuat, this.tmpScale);
        this.sharedExt.setMatrixAt(i * 4 + k, this.tmpMat);
      }
      this.tmpScale.copy(pose.leftEyeScale).multiplyScalar(scale);
      this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2, this.tmpMat);
      this.tmpScale.copy(pose.rightEyeScale).multiplyScalar(scale);
      this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2 + 1, this.tmpMat);

      if (b.playerId === this.leaderPlayerId) {
        this.crownMesh.visible = true;
        this.crownMesh.position.set(b.x, bobY + 1.48, b.z - 0.05);
        this.crownMesh.rotation.y = this.clock * 1.8;
      }
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExt.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    for (const fb of focusBoats) {
      avgX += fb.x;
      avgZ += fb.z;
      if (fb.z < minZ) minZ = fb.z;
      if (fb.z > maxZ) maxZ = fb.z;
    }
    avgX /= focusBoats.length;
    avgZ /= focusBoats.length;
    const spreadZ = Math.min(18, Math.max(0, maxZ - minZ));
    const camX = avgX * 0.55 + raftingRiverCenterX(avgZ) * 0.45;
    const camY = 7.4 + spreadZ * 0.36;
    const camZ = minZ - 9.8 - spreadZ * 0.25;
    this.tmpPos.set(camX, camY, camZ);
    if (!this.camInitialized) {
      this.camera.position.copy(this.tmpPos);
      this.camInitialized = true;
    } else {
      this.camera.position.lerp(this.tmpPos, Math.min(1, dt * 5.2));
    }
    this.tmpPosB.set(raftingRiverCenterX(avgZ + 12) * 0.5 + avgX * 0.5, 0.8, avgZ + 12);
    this.camera.lookAt(this.tmpPosB);

    if (this.splashPts.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        v.y -= 9.5 * dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = Math.max(0, (this.pPos[i * 3 + 1] ?? 0) + v.y * dt);
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.splashPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.splashPts.visible = false;
    }

    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls = this.renderer.info.render.calls;
    this.lastTriangles = this.renderer.info.render.triangles;
    this.fpsAccum += dt;
    this.fpsSamples += 1;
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
      cameraMode: 'follow',
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
    this.foodMat.dispose();
    for (const b of this.boats) {
      b.hull.geometry.dispose();
      b.hullMat.dispose();
      b.paddle.geometry.dispose();
      (b.paddle.material as THREE.Material).dispose();
    }
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    for (const inst of [
      this.sharedLimbs,
      this.sharedExt,
      this.sharedEyes,
      this.rocksInst,
      this.gatesInst,
      this.vortexInst,
      this.rapidsInst,
    ]) {
      inst.geometry.dispose();
      (inst.material as THREE.Material).dispose();
    }
    this.splashPts.geometry.dispose();
    (this.splashPts.material as THREE.Material).dispose();
  }
}
