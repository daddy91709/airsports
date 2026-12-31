import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ChefDishKind, ChefFlipSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { type CharacterAssetCache, resolvePublicAssetUrl } from './characterAssets.js';
import { type CharacterFrameOutput, CharacterPoseSolver } from './characters.js';
import { type ChefFlipEnvBuild, buildChefFlipEnvironment } from './chefflipEnvironment.js';
import {
  CharacterParts,
  RenderStats,
  createCrown,
  createPartGeometries,
  resizeCamera,
  scalePose,
  stepDrift,
  type RenderTelemetry,
} from './sceneKit.js';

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
  public readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: ChefFlipEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly chefMeshes: THREE.Mesh[] = [];
  private readonly chefCharIds: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
  private readonly panMeshes: THREE.Mesh[] = [];
  private readonly dishMeshes: THREE.Mesh[] = [];
  private readonly crownMesh: THREE.Mesh;
  private parts: CharacterParts;
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly poses: CharacterFrameOutput[];
  private readonly sparklePts: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];

  private leaderPlayerId: string | null = null;
  private clock = 0;
  private readonly stats: RenderStats;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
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

    this.crownMesh = createCrown(this.scene, { roughness: 0.22, metalness: 0.6 });

    this.parts = new CharacterParts(this.scene, 4, {
      geometries: createPartGeometries(8, 8, 6),
      limb: { roughness: 0.6 },
      eye: { roughness: 0.16 },
    });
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
    resizeCamera(this.camera, w, h);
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

    for (let i = 0; i < 4; i++) {
      const c = snap.chefs[i];
      const cm = this.chefMeshes[i]!;
      const pm = this.panMeshes[i]!;
      const dm = this.dishMeshes[i]!;

      if (!c) {
        cm.visible = false;
        pm.visible = false;
        dm.visible = false;
        this.parts.hide(i);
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
      scalePose(pose, CHEF_SCALE, { x: sx, y: CHEF_ROOT_Y, z: CHEF_ROOT_Z });
      cm.matrix.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
      this.parts.write(i, pose);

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
    this.parts.commit();

    stepDrift(this.sparklePts, this.pVel, dt, 5.2);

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
