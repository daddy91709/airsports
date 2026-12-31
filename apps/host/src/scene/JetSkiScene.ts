import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type JetSkiSnapshot, jetskiWaveHeight } from '@airsports/game-core';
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
import {
  type JetSkiEnvBuild,
  buildJetSkiEnvironment,
  createJetSkiRampGeometry,
} from './jetskiEnvironment.js';

interface SkiVisual {
  root: THREE.Group;
  hull: THREE.Mesh;
  hullMat: THREE.MeshStandardMaterial;
  charMesh: THREE.Mesh;
  charId: CharacterId;
}

/**
 * Sunny Tropical Bay Jet Ski / Wave Runner 3D Scene (~18 DC, strictly < 35 DC).
 * Features vertex-animated rolling ocean swells matching physics, red/green slalom buoys,
 * floating wave ramps, sculpted Jet Skis, behind-the-back translucent hero POV (1P)
 * / dynamic pack chase cam (2–4P), and ocean spray particles!
 */
export class JetSkiScene {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: JetSkiEnvBuild;
  private readonly unsubChars: () => void;
  private readonly heroFoodMat: THREE.MeshStandardMaterial;
  private readonly rivalFoodMat: THREE.MeshStandardMaterial;
  private readonly skis: SkiVisual[] = [];
  private readonly buoysInst: THREE.InstancedMesh;
  private readonly rampsInst: THREE.InstancedMesh;
  private readonly crownMesh: THREE.Mesh;
  private readonly sharedLimbs: THREE.InstancedMesh;
  private readonly sharedExt: THREE.InstancedMesh;
  private readonly sharedEyes: THREE.InstancedMesh;
  private readonly sprayPts: THREE.Points;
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
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.Fog('#7dd3fc', 85, 260);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.2, 380);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#0369a1', 1.25));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(35, 58, 25);
    this.scene.add(sun);

    this.envBuild = buildJetSkiEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.waterMesh);

    // Instanced slalom buoys (1 DC) + detailed floating marine wave ramps (1 DC)
    const buoyGeo = new THREE.ConeGeometry(0.45, 1.85, 8);
    buoyGeo.translate(0, 0.85, 0);
    const buoyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
    this.buoysInst = new THREE.InstancedMesh(buoyGeo, buoyMat, 64);
    this.buoysInst.frustumCulled = false;

    const rampGeo = createJetSkiRampGeometry();
    const rampMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.12,
    });
    this.rampsInst = new THREE.InstancedMesh(rampGeo, rampMat, 24);
    this.rampsInst.frustumCulled = false;
    this.scene.add(this.buoysInst, this.rampsInst);

    this.heroFoodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.35,
      transparent: true,
      opacity: 0.82,
    });
    this.rivalFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });

    const fbSkiGeo = new THREE.BoxGeometry(1.1, 0.65, 2.8);
    const geos = charCache.getGeometries();
    const initChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];

    for (let i = 0; i < 4; i++) {
      const root = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#38bdf8',
        roughness: 0.26,
        metalness: 0.22,
      });
      const hull = new THREE.Mesh(fbSkiGeo.clone(), hullMat);
      root.add(hull);
      this.scene.add(root);

      const charMesh = new THREE.Mesh(geos[initChars[i]!], i === 0 ? this.heroFoodMat : this.rivalFoodMat);
      charMesh.matrixAutoUpdate = false;
      this.scene.add(charMesh);

      this.skis.push({ root, hull, hullMat, charMesh, charId: initChars[i]! });
    }
    fbSkiGeo.dispose();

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

    this.pPos = new Float32Array(56 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.sprayPts = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#bae6fd', size: 0.15, transparent: true, opacity: 0.78 }),
    );
    this.sprayPts.visible = false;
    this.scene.add(this.sprayPts);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (const s of this.skis) {
        if (s.charId === cid) s.charMesh.geometry = geo;
      }
    });

    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/jetski.glb'), (gltf) => {
      if (this.disposed) return;
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        if (!found && o instanceof THREE.Mesh && o.geometry) found = o.geometry.clone();
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        // Bow is -Z in GLB; riders travel +Z -> rotateY(PI)
        g.rotateY(Math.PI);
        for (const s of this.skis) {
          s.hull.geometry.dispose();
          s.hull.geometry = g.clone();
        }
        g.dispose();
      }
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerSpray(x: number, y: number, z: number): void {
    this.pVel.length = 0;
    for (let i = 0; i < 56; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.8 + Math.random() * 4.8;
      this.pVel.push({
        x: Math.cos(a) * sp,
        y: 2.5 + Math.random() * 4.2,
        z: Math.sin(a) * sp - 1.5,
        life: 0.45 + Math.random() * 0.3,
      });
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = Math.max(0.2, y + 0.25);
      this.pPos[i * 3 + 2] = z;
    }
    this.sprayPts.visible = true;
    (this.sprayPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  public update(snap: JetSkiSnapshot, dt: number): void {
    this.clock += dt;

    // Animate ocean mesh vertices smoothly with exact jetskiWaveHeight()!
    const posAttr = this.envBuild.waterMesh.geometry.attributes['position'] as THREE.BufferAttribute;
    const t = snap.elapsedSec;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      posAttr.setY(i, jetskiWaveHeight(vx, vz, t));
    }
    posAttr.needsUpdate = true;

    // Instanced floating slalom buoys
    this.buoysInst.count = Math.min(64, snap.gates.length * 2);
    this.tmpScale.set(1, 1, 1);
    for (let i = 0; i < snap.gates.length && i * 2 + 1 < 64; i++) {
      const g = snap.gates[i]!;
      const bobL = jetskiWaveHeight(g.x - g.halfGap, g.z, t);
      const bobR = jetskiWaveHeight(g.x + g.halfGap, g.z, t);
      const tilt = Math.sin(this.clock * 3.2 + i) * 0.14;
      this.tmpEuler.set(tilt, 0, -tilt);
      this.tmpQuat.setFromEuler(this.tmpEuler);

      this.tmpPos.set(g.x - g.halfGap, bobL - 0.1, g.z);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.buoysInst.setMatrixAt(i * 2, this.tmpMat);
      this.tmpColor.set(g.color === 'red' ? '#ef4444' : '#22c55e');
      this.buoysInst.setColorAt(i * 2, this.tmpColor);

      this.tmpPos.set(g.x + g.halfGap, bobR - 0.1, g.z);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.buoysInst.setMatrixAt(i * 2 + 1, this.tmpMat);
      this.tmpColor.set('#facc15');
      this.buoysInst.setColorAt(i * 2 + 1, this.tmpColor);
    }
    this.buoysInst.instanceMatrix.needsUpdate = true;
    if (this.buoysInst.instanceColor) this.buoysInst.instanceColor.needsUpdate = true;

    // Instanced detailed floating marine wave ramps
    this.rampsInst.count = Math.min(24, snap.ramps.length);
    for (let i = 0; i < this.rampsInst.count; i++) {
      const rm = snap.ramps[i]!;
      const ry = jetskiWaveHeight(rm.x, rm.z, t);
      this.tmpPos.set(rm.x, ry - 0.05, rm.z);
      this.tmpQuat.identity();
      this.tmpScale.set(rm.width, 1.1, rm.length);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.rampsInst.setMatrixAt(i, this.tmpMat);
    }
    this.rampsInst.instanceMatrix.needsUpdate = true;

    // Determine 1P close hero POV vs multi-human pack chase cam
    const humans = snap.riders.filter((r) => !r.isAi);
    const soloHero = humans.length === 1;
    if (this.heroFoodMat.transparent !== soloHero) {
      this.heroFoodMat.transparent = soloHero;
      this.heroFoodMat.needsUpdate = true;
    }
    this.heroFoodMat.opacity = soloHero ? 0.78 : 1.0;

    this.crownMesh.visible = false;
    for (let i = 0; i < 4; i++) {
      const r = snap.riders[i]!;
      const sv = this.skis[i]!;
      sv.root.position.set(r.x, r.y, r.z);
      sv.root.rotation.order = 'YXZ';
      sv.root.rotation.set(-r.pitch, r.yaw + (r.trickActive ? r.trickSpin : 0), r.roll);
      sv.hullMat.color.set(getThemeColorById(r.themeColor).hex);

      if (sv.charId !== r.characterId) {
        sv.charId = r.characterId;
        sv.charMesh.geometry = this.charCache.getGeometries()[r.characterId];
      }

      const pose = this.poses[i]!;
      this.poseSolver.solve(
        {
          characterId: r.characterId,
          rootX: r.x,
          rootY: r.y + 0.48,
          rootZ: r.z - 0.28,
          baseYaw: r.yaw + (r.trickActive ? r.trickSpin : 0),
          clock: this.clock + i * 0.5,
          reaction: r.finished ? 'strike' : r.airborne ? 'spare' : 'aiming',
          reactionTime: this.clock % 2,
          swingProgress: r.boostTimer > 0 ? 1 : 0,
          seedOffset: i * 0.8,
        },
        pose,
      );

      const scale = 1.06;
      this.tmpScale.copy(pose.bodyScale).multiplyScalar(scale);
      this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, this.tmpScale);
      sv.charMesh.matrix.copy(this.tmpMat);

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

      if (r.playerId === this.leaderPlayerId) {
        this.crownMesh.visible = true;
        this.crownMesh.position.set(r.x, r.y + 1.72, r.z - 0.32);
        this.crownMesh.rotation.y = this.clock * 1.8;
      }
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExt.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    // Behind-the-back hero chase cam (1P) or elevated dynamic pack chase cam (2–4P)
    const focus = humans.length > 0 ? humans : [snap.riders[0]!];
    if (soloHero) {
      const h0 = focus[0]!;
      this.tmpPos.set(h0.x * 0.85, Math.max(2.9, h0.y + 3.4), h0.z - 6.8);
      this.tmpPosB.set(h0.x * 0.65, h0.y + 1.0, h0.z + 18);
    } else {
      let avgX = 0;
      let avgZ = 0;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const hr of focus) {
        avgX += hr.x;
        avgZ += hr.z;
        if (hr.z < minZ) minZ = hr.z;
        if (hr.z > maxZ) maxZ = hr.z;
      }
      avgX /= focus.length;
      avgZ /= focus.length;
      const spread = Math.min(20, Math.max(0, maxZ - minZ));
      this.tmpPos.set(avgX * 0.5, 6.2 + spread * 0.35, minZ - 9.5 - spread * 0.25);
      this.tmpPosB.set(avgX * 0.4, 1.0, avgZ + 16);
    }
    if (!this.camInitialized) {
      this.camera.position.copy(this.tmpPos);
      this.camInitialized = true;
    } else {
      this.camera.position.lerp(this.tmpPos, Math.min(1, dt * 6.0));
    }
    this.camera.lookAt(this.tmpPosB);

    if (this.sprayPts.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        v.y -= 10.5 * dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = Math.max(0, (this.pPos[i * 3 + 1] ?? 0) + v.y * dt);
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.sprayPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.sprayPts.visible = false;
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
    this.heroFoodMat.dispose();
    this.rivalFoodMat.dispose();
    for (const s of this.skis) {
      s.hull.geometry.dispose();
      s.hullMat.dispose();
    }
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    for (const inst of [
      this.sharedLimbs,
      this.sharedExt,
      this.sharedEyes,
      this.buoysInst,
      this.rampsInst,
    ]) {
      inst.geometry.dispose();
      (inst.material as THREE.Material).dispose();
    }
    this.sprayPts.geometry.dispose();
    (this.sprayPts.material as THREE.Material).dispose();
  }
}
