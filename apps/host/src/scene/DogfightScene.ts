import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DogfightSnapshot } from '@airsports/game-core';
import { getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { type CharacterAssetCache, resolvePublicAssetUrl } from './characterAssets.js';
import { type DogfightEnvBuild, buildDogfightEnvironment } from './dogfightEnvironment.js';

const BALLOON_COLORS = ['#f43f5e', '#facc15', '#34d399'];

function createPropellerGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
  ) => {
    pushTri(a, b, c);
    pushTri(a, c, d);
  };
  const loft = (rings: Array<Array<[number, number, number]>>) => {
    const n = rings[0]!.length;
    for (let r = 0; r < rings.length - 1; r++) {
      const a = rings[r]!;
      const b = rings[r + 1]!;
      for (let i = 0; i < n; i++) {
        const ni = (i + 1) % n;
        pushQuad(a[i]!, a[ni]!, b[ni]!, b[i]!);
      }
    }
    // Caps
    const first = rings[0]!;
    for (let i = 1; i < n - 1; i++) pushTri(first[0]!, first[i + 1]!, first[i]!);
    const last = rings[rings.length - 1]!;
    for (let i = 1; i < n - 1; i++) pushTri(last[0]!, last[i]!, last[i + 1]!);
  };

  // Two sleek tapered blades along X with subtle pitch angle
  const stations: Array<[number, number, number, number]> = [
    [0.06, 0.065, 0.036, 0.28],
    [0.26, 0.105, 0.030, 0.26],
    [0.56, 0.118, 0.024, 0.20],
    [0.78, 0.088, 0.018, 0.14],
    [0.88, 0.038, 0.012, 0.10],
  ];
  for (const sgn of [-1, 1]) {
    const rings: Array<Array<[number, number, number]>> = [];
    for (const [x, hw, ht, twist] of stations) {
      const ct = Math.cos(twist * sgn);
      const st = Math.sin(twist * sgn);
      const rot = (dy: number, dz: number): [number, number, number] => [
        sgn * x,
        dy * ct - dz * st,
        dy * st + dz * ct,
      ];
      rings.push([rot(-hw, -ht), rot(hw, -ht), rot(hw, ht), rot(-hw, ht)]);
    }
    loft(sgn > 0 ? rings : rings.reverse());
  }

  // Octagonal center boss
  const bossSegs = 8;
  const br = 0.095;
  const bz = 0.05;
  const r0: Array<[number, number, number]> = [];
  const r1: Array<[number, number, number]> = [];
  for (let i = 0; i < bossSegs; i++) {
    const ang = (i / bossSegs) * Math.PI * 2;
    r0.push([Math.cos(ang) * br, Math.sin(ang) * br, -bz]);
    r1.push([Math.cos(ang) * br, Math.sin(ang) * br, bz]);
  }
  loft([r0, r1]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

interface PlaneVisual {
  root: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  prop: THREE.Mesh;
  pilot: THREE.Mesh;
  shield: THREE.Mesh;
  balloons: THREE.Mesh[];
  charId: string;
}

/**
 * Sunny Tropical Island Air-Duel 3D Scene (1P chase cam, 2P local side-by-side split-screen).
 * Ultra-low single-pass draw calls (~13 DC) so even 2P split-screen stays strictly < 35 DC!
 */
export class DogfightScene {
  private readonly scene = new THREE.Scene();
  private readonly cam0: THREE.PerspectiveCamera;
  private readonly cam1: THREE.PerspectiveCamera;
  private readonly envBuild: DogfightEnvBuild;
  private readonly unsubChars: () => void;
  private readonly planes: [PlaneVisual, PlaneVisual];
  private readonly bulletsInstanced: THREE.InstancedMesh;
  private readonly popParticles: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];
  private readonly pilotMat: THREE.MeshStandardMaterial;
  private readonly balloonGeo: THREE.SphereGeometry;
  private readonly shieldGeo: THREE.SphereGeometry;
  private readonly propGeo: THREE.BufferGeometry;

  private clock = 0;
  private camInitialized = false;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private currentFps = 60;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.Fog('#7dd3fc', 95, 230);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.cam0 = new THREE.PerspectiveCamera(60, w / h, 0.2, 320);
    this.cam1 = new THREE.PerspectiveCamera(60, w / (2 * h), 0.2, 320);

    this.scene.add(new THREE.HemisphereLight('#fef9c3', '#0369a1', 1.15));
    const sun = new THREE.DirectionalLight('#ffffff', 1.35);
    sun.position.set(-45, 70, -50);
    this.scene.add(sun);

    this.envBuild = buildDogfightEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.cloudsMesh);

    this.pilotMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
    this.balloonGeo = new THREE.SphereGeometry(0.40, 12, 10);
    this.shieldGeo = new THREE.SphereGeometry(3.8, 14, 10);
    this.propGeo = createPropellerGeometry();
    const fbPlaneGeo = new THREE.BoxGeometry(3.1, 0.75, 2.8);

    const mkPlane = (): PlaneVisual => {
      const root = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#38bdf8',
        roughness: 0.32,
        metalness: 0.18,
      });
      const body = new THREE.Mesh(fbPlaneGeo.clone(), bodyMat);
      root.add(body);

      const prop = new THREE.Mesh(
        this.propGeo,
        new THREE.MeshBasicMaterial({ color: '#1e293b' }),
      );
      prop.position.set(0, 0, -1.70);
      root.add(prop);

      const pilot = new THREE.Mesh(charCache.getGeometries().pizza, this.pilotMat);
      pilot.scale.setScalar(0.85);
      pilot.position.set(0, 0.38, 0.08);
      root.add(pilot);

      const shield = new THREE.Mesh(
        this.shieldGeo,
        new THREE.MeshBasicMaterial({
          color: '#7dd3fc',
          transparent: true,
          opacity: 0.28,
          wireframe: true,
        }),
      );
      shield.visible = false;
      shield.position.set(0, 0.2, 1.0);
      root.add(shield);

      const balloons: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(
          this.balloonGeo,
          new THREE.MeshStandardMaterial({ color: BALLOON_COLORS[i], roughness: 0.25, metalness: 0.08 }),
        );
        root.add(b);
        balloons.push(b);
      }

      this.scene.add(root);
      return { root, body, bodyMat, prop, pilot, shield, balloons, charId: 'pizza' };
    };

    this.planes = [mkPlane(), mkPlane()];

    // Tracer bullets (1 draw call via InstancedMesh!)
    const bulletGeo = new THREE.BoxGeometry(0.18, 0.18, 1.9);
    const bulletMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
    this.bulletsInstanced = new THREE.InstancedMesh(bulletGeo, bulletMat, 64);
    this.bulletsInstanced.count = 0;
    this.bulletsInstanced.frustumCulled = false;
    this.scene.add(this.bulletsInstanced);

    // Pop burst particles (1 draw call)
    this.pPos = new Float32Array(48 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.popParticles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#fde047', size: 0.24, transparent: true, opacity: 0.92 }),
    );
    this.popParticles.visible = false;
    this.scene.add(this.popParticles);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (const p of this.planes) {
        if (p.charId === cid) p.pilot.geometry = geo;
      }
    });

    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/biplane.glb'), (gltf) => {
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((obj) => {
        if (!found && obj instanceof THREE.Mesh && obj.geometry) {
          found = obj.geometry.clone();
        }
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        for (const p of this.planes) {
          p.body.geometry.dispose();
          p.body.geometry = g.clone();
        }
      }
    });
  }

  public setLeaderPlayerId(_playerId: string | null): void {
    // Leader crown shown in HUD for aerial view clarity
  }

  public triggerBalloonPop(x: number, y: number, z: number): void {
    this.pVel.length = 0;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = (Math.random() - 0.5) * Math.PI;
      const sp = 6 + Math.random() * 14;
      this.pVel.push({
        x: Math.cos(a) * Math.cos(e) * sp,
        y: Math.sin(e) * sp,
        z: Math.sin(a) * Math.cos(e) * sp,
        life: 0.6 + Math.random() * 0.4,
      });
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = y;
      this.pPos[i * 3 + 2] = z;
    }
    this.popParticles.visible = true;
    (this.popParticles.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    const safeH = Math.max(1, h);
    this.cam0.aspect = w / safeH;
    this.cam0.updateProjectionMatrix();
    this.cam1.aspect = (w * 0.5) / safeH;
    this.cam1.updateProjectionMatrix();
  }

  private positionChaseCam(cam: THREE.PerspectiveCamera, f: DogfightSnapshot['fighters'][0]): void {
    const cp = Math.cos(f.pitch);
    const fx = Math.sin(f.yaw) * cp;
    const fy = Math.sin(f.pitch);
    const fz = Math.cos(f.yaw) * cp;
    const tx = f.x - fx * 13.5;
    const ty = f.y + 4.4 - fy * 5.0;
    const tz = f.z - fz * 13.5;
    this.tmpPos.set(tx, Math.max(5.5, ty), tz);
    if (!this.camInitialized) {
      cam.position.copy(this.tmpPos);
    } else {
      cam.position.lerp(this.tmpPos, 0.24);
    }
    cam.lookAt(f.x + fx * 18, f.y + fy * 14 - 1.2, f.z + fz * 18);
  }

  public update(snap: DogfightSnapshot, dt: number): void {
    this.clock += dt;

    for (let i = 0; i < 2; i++) {
      const f = snap.fighters[i]!;
      const pv = this.planes[i]!;
      pv.root.position.set(f.x, f.y, f.z);
      // Plane GLB nose points -Z; f.yaw=0 flies +Z -> offset by Math.PI; +f.pitch lifts nose UP along +fy
      pv.root.rotation.order = 'YXZ';
      pv.root.rotation.set(f.pitch, f.yaw + Math.PI, -f.bank);
      pv.bodyMat.color.set(getThemeColorById(f.themeColor).hex);
      pv.prop.rotation.z = this.clock * 42;

      if (f.characterId !== pv.charId) {
        pv.charId = f.characterId;
        pv.pilot.geometry = this.charCache.getGeometries()[f.characterId];
      }

      // Shield bubble pulses visibly after a balloon pop!
      pv.shield.visible = f.shieldTimer > 0;
      if (pv.shield.visible) {
        pv.shield.rotation.y = this.clock * 2.5;
        const s = 1 + Math.sin(this.clock * 14) * 0.05;
        pv.shield.scale.setScalar(s);
      }

      // Trailing balloons swaying behind tail (compact so biplane stays crisp in chase cam!)
      for (let bIdx = 0; bIdx < 3; bIdx++) {
        const bm = pv.balloons[bIdx]!;
        bm.visible = bIdx < f.balloons;
        if (bm.visible) {
          const sway = Math.sin(this.clock * 6 + bIdx * 1.9 + i) * 0.24;
          bm.position.set(
            (bIdx - 1) * 0.72 + sway * 0.5,
            0.78 + (bIdx % 2) * 0.26 + Math.cos(this.clock * 5 + bIdx) * 0.12,
            2.35 + bIdx * 0.55,
          );
        }
      }
    }

    // Tracer bullets
    const bCount = Math.min(64, snap.bullets.length);
    this.bulletsInstanced.count = bCount;
    for (let i = 0; i < bCount; i++) {
      const b = snap.bullets[i]!;
      this.tmpPos.set(b.x, b.y, b.z);
      const len = Math.hypot(b.vx, b.vy, b.vz) || 1;
      this.tmpQuat.setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(b.vx / len, b.vy / len, b.vz / len),
      );
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.bulletsInstanced.setMatrixAt(i, this.tmpMat);
    }
    this.bulletsInstanced.instanceMatrix.needsUpdate = true;

    // Pop particles
    if (this.popParticles.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = (this.pPos[i * 3 + 1] ?? 0) + v.y * dt;
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.popParticles.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.popParticles.visible = false;
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const isSplit = !snap.fighters[1].isAi && snap.phase === 'fighting';

    if (isSplit) {
      const halfW = Math.floor(w / 2);
      this.cam0.aspect = halfW / h;
      this.cam0.updateProjectionMatrix();
      this.cam1.aspect = halfW / h;
      this.cam1.updateProjectionMatrix();
      this.positionChaseCam(this.cam0, snap.fighters[0]);
      this.positionChaseCam(this.cam1, snap.fighters[1]);
      this.camInitialized = true;

      this.renderer.setScissorTest(true);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cam0);
      const c1 = this.renderer.info.render.calls;
      const t1 = this.renderer.info.render.triangles;

      this.renderer.setViewport(halfW, 0, w - halfW, h);
      this.renderer.setScissor(halfW, 0, w - halfW, h);
      this.renderer.render(this.scene, this.cam1);
      this.lastDrawCalls = c1 + this.renderer.info.render.calls;
      this.lastTriangles = t1 + this.renderer.info.render.triangles;
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    } else {
      this.cam0.aspect = w / h;
      this.cam0.updateProjectionMatrix();
      this.positionChaseCam(this.cam0, snap.fighters[0]);
      this.camInitialized = true;
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, this.cam0);
      this.lastDrawCalls = this.renderer.info.render.calls;
      this.lastTriangles = this.renderer.info.render.triangles;
    }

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
    for (const p of this.planes) {
      p.body.geometry.dispose();
      p.bodyMat.dispose();
      (p.prop.material as THREE.Material).dispose();
      (p.shield.material as THREE.Material).dispose();
      for (const b of p.balloons) (b.material as THREE.Material).dispose();
    }
    this.balloonGeo.dispose();
    this.shieldGeo.dispose();
    this.propGeo.dispose();
    this.pilotMat.dispose();
    this.bulletsInstanced.geometry.dispose();
    (this.bulletsInstanced.material as THREE.Material).dispose();
    this.popParticles.geometry.dispose();
    (this.popParticles.material as THREE.Material).dispose();
    this.renderer.setScissorTest(false);
  }
}
