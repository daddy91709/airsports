import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ChefDishKind, ChefFlipSnapshot } from '@airsports/game-core';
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
import { type ChefFlipEnvBuild, buildChefFlipEnvironment } from './chefflipEnvironment.js';

const DISH_COLOR: Record<ChefDishKind, string> = {
  pancake: '#f59e0b',
  burger: '#78350f',
  steak: '#991b1b',
  golden_pancake: '#facc15',
};

const STATION_XS = [-3.3, -1.1, 1.1, 3.3];
const CHEF_SCALE = 1.65;
const CHEF_ROOT_Y = 0.68;
const CHEF_ROOT_Z = -0.18;
const PAN_Z = 0.88;

export class ChefFlipScene {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: ChefFlipEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly chefMeshes: THREE.Mesh[] = [];
  private readonly chefCharIds: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
  private readonly panMeshes: THREE.Mesh[] = [];
  private readonly dishMeshes: THREE.Mesh[] = [];
  private readonly crownMesh: THREE.Mesh;
  private readonly sharedLimbs: THREE.InstancedMesh;
  private readonly sharedExt: THREE.InstancedMesh;
  private readonly sharedEyes: THREE.InstancedMesh;
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly poses: CharacterFrameOutput[];
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly sparklePts: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];

  private leaderPlayerId: string | null = null;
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
    this.scene.background = new THREE.Color('#fff7ed');
    this.scene.fog = new THREE.Fog('#fff7ed', 14, 34);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 60);
    this.camera.position.set(0, 3.15, 7.6);
    this.camera.lookAt(0, 1.55, 0.4);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#fbbf24', 1.25));
    const key = new THREE.DirectionalLight('#fef9c3', 1.15);
    key.position.set(4, 8, 6);
    this.scene.add(key);

    this.envBuild = buildChefFlipEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    const geos = charCache.getGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
    const fbPanGeo = new THREE.CylinderGeometry(0.36, 0.30, 0.08, 16);
    const dishGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.075, 16);

    for (let i = 0; i < 4; i++) {
      const ch = new THREE.Mesh(geos[this.chefCharIds[i]!], this.foodMat);
      ch.visible = false;
      ch.matrixAutoUpdate = false;
      this.scene.add(ch);
      this.chefMeshes.push(ch);

      const pan = new THREE.Mesh(
        fbPanGeo.clone(),
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: '#e2e8f0',
          roughness: 0.30,
          metalness: 0.45,
        }),
      );
      pan.visible = false;
      this.scene.add(pan);
      this.panMeshes.push(pan);

      const dish = new THREE.Mesh(
        dishGeo,
        new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.52 }),
      );
      dish.visible = false;
      this.scene.add(dish);
      this.dishMeshes.push(dish);
    }

    const crownGeo = createGoldenCrownGeometry();
    this.crownMesh = new THREE.Mesh(
      crownGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.6 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    const extGeo = new THREE.SphereGeometry(1, 8, 6);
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

    this.pPos = new Float32Array(32 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.sparklePts = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#facc15', size: 0.16, transparent: true, opacity: 0.9 }),
    );
    this.sparklePts.visible = false;
    this.scene.add(this.sparklePts);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (let i = 0; i < 4; i++) {
        if (this.chefCharIds[i] === cid) this.chefMeshes[i]!.geometry = geo;
      }
    });

    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/frying_pan.glb'), (gltf) => {
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((obj) => {
        if (!found && obj instanceof THREE.Mesh && obj.geometry) {
          found = obj.geometry.clone();
        }
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        // Blender exports handle toward +Z (toward camera); rotate Y 180deg so handle faces the chef (-Z).
        g.rotateY(Math.PI);
        for (const p of this.panMeshes) {
          p.geometry.dispose();
          p.geometry = g.clone();
        }
      }
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerSparkle(chefIndex: number, countChefs: number): void {
    const startOffset = ((4 - countChefs) * 1.1) / 2;
    const xBase = (STATION_XS[chefIndex] ?? 0) + (countChefs < 4 ? startOffset - (countChefs === 2 ? 1.1 : 0) : 0);
    this.pVel.length = 0;
    for (let i = 0; i < 32; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 2.2;
      this.pVel.push({ x: Math.cos(a) * sp, y: 1.8 + Math.random() * 2.4, z: Math.sin(a) * sp, life: 0.55 + Math.random() * 0.3 });
      this.pPos[i * 3] = xBase;
      this.pPos[i * 3 + 1] = 1.65;
      this.pPos[i * 3 + 2] = 0.95;
    }
    this.sparklePts.visible = true;
    (this.sparklePts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private scaleAroundOrigin(
    v: THREE.Vector3,
    ox: number,
    oy: number,
    oz: number,
    s: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    return out.set(ox + (v.x - ox) * s, oy + (v.y - oy) * s, oz + (v.z - oz) * s);
  }

  public update(snap: ChefFlipSnapshot, dt: number): void {
    this.clock += dt;
    const n = Math.min(4, snap.chefs.length);
    const spacing = 2.2;
    const x0 = -((n - 1) * spacing) / 2;

    // Frame chefs & sizzling pans prominently based on player count
    if (n <= 2) {
      this.camera.position.set(0, 2.75, 5.15);
    } else {
      this.camera.position.set(0, 3.05, 6.75);
    }
    this.camera.lookAt(0, 1.75, 0.25);

    this.crownMesh.visible = false;
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

    for (let i = 0; i < 4; i++) {
      const c = snap.chefs[i];
      const cm = this.chefMeshes[i]!;
      const pm = this.panMeshes[i]!;
      const dm = this.dishMeshes[i]!;

      if (!c) {
        cm.visible = false;
        pm.visible = false;
        dm.visible = false;
        for (let k = 0; k < 8; k++) this.sharedLimbs.setMatrixAt(i * 8 + k, zeroMat);
        for (let k = 0; k < 4; k++) {
          this.sharedExt.setMatrixAt(i * 4 + k, zeroMat);
        }
        for (let k = 0; k < 2; k++) {
          this.sharedEyes.setMatrixAt(i * 2 + k, zeroMat);
        }
        continue;
      }

      const sx = x0 + i * spacing;
      if (this.chefCharIds[i] !== c.characterId) {
        this.chefCharIds[i] = c.characterId;
        cm.geometry = this.charCache.getGeometries()[c.characterId];
      }
      cm.visible = true;
      pm.visible = true;
      dm.visible = c.foodState !== 'dropped';

      const pose = this.poses[i]!;
      this.poseSolver.solve(
        {
          characterId: c.characterId,
          rootX: sx,
          rootY: CHEF_ROOT_Y,
          rootZ: CHEF_ROOT_Z,
          baseYaw: 0,
          clock: this.clock + i * 0.4,
          reaction: c.lastBadge === 'SERVED!' ? 'strike' : c.lastBadge === 'DROP!' ? 'gutter' : 'aiming',
          reactionTime: this.clock % 2,
          swingProgress: c.panFlipAnim,
          seedOffset: i * 0.7,
        },
        pose,
      );
      this.scaleAroundOrigin(pose.bodyPos, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVec);
      this.tmpScale.copy(pose.bodyScale).multiplyScalar(CHEF_SCALE);
      this.tmpMat.compose(this.tmpVec, pose.bodyQuat, this.tmpScale);
      cm.matrix.copy(this.tmpMat);
      for (let k = 0; k < 8; k++) {
        const seg = pose.segments[k]!;
        this.scaleAroundOrigin(seg.start, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVec);
        this.scaleAroundOrigin(seg.end, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVecB);
        composeLimbSegmentMatrix(this.tmpVec, this.tmpVecB, seg.radius * CHEF_SCALE, this.tmpMat);
        this.sharedLimbs.setMatrixAt(i * 8 + k, this.tmpMat);
      }
      for (let k = 0; k < 4; k++) {
        const ex = pose.extremities[k]!;
        this.scaleAroundOrigin(ex.pos, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVec);
        this.tmpScale.copy(ex.scale).multiplyScalar(CHEF_SCALE);
        this.tmpMat.compose(this.tmpVec, pose.bodyQuat, this.tmpScale);
        this.sharedExt.setMatrixAt(i * 4 + k, this.tmpMat);
      }
      this.scaleAroundOrigin(pose.leftEyePos, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVec);
      this.tmpScale.copy(pose.leftEyeScale).multiplyScalar(CHEF_SCALE);
      this.tmpMat.compose(this.tmpVec, pose.leftEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2, this.tmpMat);
      this.scaleAroundOrigin(pose.rightEyePos, sx, CHEF_ROOT_Y, CHEF_ROOT_Z, CHEF_SCALE, this.tmpVec);
      this.tmpScale.copy(pose.rightEyeScale).multiplyScalar(CHEF_SCALE);
      this.tmpMat.compose(this.tmpVec, pose.rightEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2 + 1, this.tmpMat);

      if (c.playerId === this.leaderPlayerId) {
        this.crownMesh.visible = true;
        this.crownMesh.position.set(sx, 2.55, CHEF_ROOT_Z);
        this.crownMesh.scale.setScalar(1.35);
        this.crownMesh.rotation.y = this.clock * 1.4;
      }

      // Pan over burner with handle pointing back (-Z) toward chef; moves & tilts live with player's phone!
      pm.position.set(sx + c.panX, 1.44 + c.panFlipAnim * 0.24, PAN_Z + c.panZ);
      pm.scale.setScalar(1.08);
      pm.rotation.set(c.tiltY * 0.55 - c.panFlipAnim * 0.38, 0, -c.tiltX * 0.55);
      (pm.material as THREE.MeshStandardMaterial).color.set(getThemeColorById(c.themeColor).hex);

      // Flipping sizzling food item tracks directional launch & fall
      dm.position.set(sx + c.foodX, 1.54 + Math.max(-0.25, c.foodY), PAN_Z + c.foodZ);
      dm.scale.setScalar(1.12);
      dm.rotation.set(c.foodRotX, 0, 0);
      (dm.material as THREE.MeshStandardMaterial).color.set(DISH_COLOR[c.dishKind]);
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExt.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    if (this.sparklePts.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        v.y -= 5.2 * dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = (this.pPos[i * 3 + 1] ?? 0) + v.y * dt;
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.sparklePts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.sparklePts.visible = false;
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
      cameraMode: 'aiming',
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
    for (const p of this.panMeshes) {
      p.geometry.dispose();
      (p.material as THREE.Material).dispose();
    }
    if (this.dishMeshes[0]) this.dishMeshes[0].geometry.dispose();
    for (const d of this.dishMeshes) (d.material as THREE.Material).dispose();
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    this.sharedLimbs.geometry.dispose();
    (this.sharedLimbs.material as THREE.Material).dispose();
    this.sharedExt.geometry.dispose();
    (this.sharedExt.material as THREE.Material).dispose();
    this.sharedEyes.geometry.dispose();
    (this.sharedEyes.material as THREE.Material).dispose();
    this.sparklePts.geometry.dispose();
    (this.sparklePts.material as THREE.Material).dispose();
    this.foodMat.dispose();
  }
}
