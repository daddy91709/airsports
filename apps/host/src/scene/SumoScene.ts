import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SumoSnapshot } from '@airsports/game-core';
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
import { type SumoEnvBuild, buildSumoEnvironment } from './sumoEnvironment.js';

interface SumoVisual {
  charMesh: THREE.Mesh;
  beltMesh: THREE.Mesh;
  beltMat: THREE.MeshStandardMaterial;
  charId: CharacterId;
}

/**
 * Grand Sumo Dojo / Tilting Smash Plate 3D Scene (~18 DC, strictly < 35 DC).
 * Single shared elevated 3/4 camera framing the entire tilting & shrinking dohyo plate,
 * 4 food sumo wrestlers wearing sculpted mawashi belts, golden power-up orb & impact sparks!
 */
export class SumoScene {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: SumoEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly fighters: SumoVisual[] = [];
  private readonly powerupMesh: THREE.Mesh;
  private readonly crownMesh: THREE.Mesh;
  private readonly sharedLimbs: THREE.InstancedMesh;
  private readonly sharedExt: THREE.InstancedMesh;
  private readonly sharedEyes: THREE.InstancedMesh;
  private readonly burstPts: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly poses: CharacterFrameOutput[];
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();

  private leaderPlayerId: string | null = null;
  private disposed = false;
  private clock = 0;
  private shakeTimer = 0;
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
    this.scene.background = new THREE.Color('#ffedd5');
    this.scene.fog = new THREE.Fog('#fed7aa', 26, 65);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.2, 120);
    this.camera.position.set(0, 12.2, 13.8);
    this.camera.lookAt(0, -0.3, 0.3);

    this.scene.add(new THREE.HemisphereLight('#fffbeb', '#b45309', 1.25));
    const key = new THREE.DirectionalLight('#ffffff', 1.35);
    key.position.set(10, 22, 12);
    this.scene.add(key);

    this.envBuild = buildSumoEnvironment();
    this.scene.add(
      this.envBuild.staticMesh,
      this.envBuild.emissiveMesh,
      this.envBuild.plateMesh,
      this.envBuild.dangerRingMesh,
    );

    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
    const fbBeltGeo = new THREE.TorusGeometry(0.36, 0.08, 8, 16);
    fbBeltGeo.rotateX(Math.PI / 2);
    const geos = charCache.getGeometries();
    const initChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];

    for (let i = 0; i < 4; i++) {
      const charMesh = new THREE.Mesh(geos[initChars[i]!], this.foodMat);
      charMesh.matrixAutoUpdate = false;
      this.scene.add(charMesh);

      const beltMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#38bdf8',
        roughness: 0.42,
      });
      const beltMesh = new THREE.Mesh(fbBeltGeo.clone(), beltMat);
      this.scene.add(beltMesh);

      this.fighters.push({ charMesh, beltMesh, beltMat, charId: initChars[i]! });
    }
    fbBeltGeo.dispose();

    // Golden Onigiri Power-Up Orb
    this.powerupMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 1),
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.6,
        roughness: 0.2,
        metalness: 0.5,
      }),
    );
    this.powerupMesh.visible = false;
    this.scene.add(this.powerupMesh);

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

    this.pPos = new Float32Array(48 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.burstPts = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#fde047', size: 0.26, transparent: true, opacity: 0.92 }),
    );
    this.burstPts.visible = false;
    this.scene.add(this.burstPts);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (const f of this.fighters) {
        if (f.charId === cid) f.charMesh.geometry = geo;
      }
    });

    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/sumo_belt.glb'), (gltf) => {
      if (this.disposed) return;
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        if (!found && o instanceof THREE.Mesh && o.geometry) found = o.geometry.clone();
      });
      if (found) {
        const g = found as THREE.BufferGeometry;
        for (const f of this.fighters) {
          f.beltMesh.geometry.dispose();
          f.beltMesh.geometry = g.clone();
        }
        g.dispose();
      }
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerBurst(x: number, z: number, splash = false): void {
    (this.burstPts.material as THREE.PointsMaterial).color.set(splash ? '#7dd3fc' : '#fde047');
    this.shakeTimer = splash ? 0.24 : 0.14;
    this.pVel.length = 0;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.0 + Math.random() * 5.2;
      this.pVel.push({
        x: Math.cos(a) * sp,
        y: 2.4 + Math.random() * 4.5,
        z: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.3,
      });
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = splash ? -1.8 : 0.65;
      this.pPos[i * 3 + 2] = z;
    }
    this.burstPts.visible = true;
    (this.burstPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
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

  public update(snap: SumoSnapshot, dt: number): void {
    this.clock += dt;

    // Tilt & scale the floating Smash Plate live!
    this.envBuild.plateMesh.scale.set(snap.plateRadius, 1, snap.plateRadius);
    this.envBuild.plateMesh.rotation.set(snap.plateTiltX, 0, snap.plateTiltZ);

    // Pulsing crimson shrink danger ring right on the plate perimeter
    this.envBuild.dangerRingMesh.visible = snap.shrinking;
    if (snap.shrinking) {
      const pulse = 1 + Math.sin(this.clock * 12) * 0.025;
      this.envBuild.dangerRingMesh.scale.set(snap.plateRadius * pulse, 1, snap.plateRadius * pulse);
      this.envBuild.dangerRingMesh.rotation.set(snap.plateTiltX, 0, snap.plateTiltZ);
      this.envBuild.dangerRingMesh.position.y = 0.06;
    }

    // Golden Power-Up Orb floating & spinning above the tilted plate (matches Three.js XYZ Euler)
    this.powerupMesh.visible = snap.powerup.active;
    if (snap.powerup.active) {
      const py =
        snap.powerup.x * Math.sin(snap.plateTiltZ) * Math.cos(snap.plateTiltX) -
        snap.powerup.z * Math.sin(snap.plateTiltX) +
        0.72 +
        Math.sin(this.clock * 4.5) * 0.16;
      this.powerupMesh.position.set(snap.powerup.x, py, snap.powerup.z);
      this.powerupMesh.rotation.y = this.clock * 2.4;
      this.powerupMesh.rotation.x = Math.sin(this.clock * 2) * 0.3;
    }

    // Camera subtle impact shake on big shoves & ring-outs
    let sx = 0;
    let sy = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const amp = this.shakeTimer * 0.75;
      sx = Math.sin(this.clock * 55) * amp;
      sy = Math.cos(this.clock * 62) * amp;
    }
    this.camera.position.set(sx, 11.8 + sy, 13.4);
    this.camera.lookAt(0, -0.35, 0.35);

    this.crownMesh.visible = false;
    for (let i = 0; i < 4; i++) {
      const f = snap.fighters[i]!;
      const fv = this.fighters[i]!;
      if (fv.charId !== f.characterId) {
        fv.charId = f.characterId;
        fv.charMesh.geometry = this.charCache.getGeometries()[f.characterId];
      }

      const scale = f.turboTimer > 0 ? 1.88 : 1.52;
      const pose = this.poses[i]!;
      this.poseSolver.solve(
        {
          characterId: f.characterId,
          rootX: f.x,
          rootY: f.y,
          rootZ: f.z,
          baseYaw: f.yaw,
          clock: this.clock + i * 0.6,
          reaction: !f.alive ? 'gutter' : snap.roundWinnerId === f.playerId ? 'strike' : 'aiming',
          reactionTime: this.clock % 2,
          swingProgress: f.dashTimer > 0 ? 1 : 0,
          seedOffset: i * 0.9,
        },
        pose,
      );

      this.scaleAroundOrigin(pose.bodyPos, f.x, f.y, f.z, scale, this.tmpVec);
      this.tmpScale.copy(pose.bodyScale).multiplyScalar(scale);
      this.tmpMat.compose(this.tmpVec, pose.bodyQuat, this.tmpScale);
      fv.charMesh.matrix.copy(this.tmpMat);

      for (let k = 0; k < 8; k++) {
        const seg = pose.segments[k]!;
        this.scaleAroundOrigin(seg.start, f.x, f.y, f.z, scale, this.tmpVec);
        this.scaleAroundOrigin(seg.end, f.x, f.y, f.z, scale, this.tmpVecB);
        composeLimbSegmentMatrix(this.tmpVec, this.tmpVecB, seg.radius * scale, this.tmpMat);
        this.sharedLimbs.setMatrixAt(i * 8 + k, this.tmpMat);
      }
      for (let k = 0; k < 4; k++) {
        const ex = pose.extremities[k]!;
        this.scaleAroundOrigin(ex.pos, f.x, f.y, f.z, scale, this.tmpVec);
        this.tmpScale.copy(ex.scale).multiplyScalar(scale);
        this.tmpMat.compose(this.tmpVec, pose.bodyQuat, this.tmpScale);
        this.sharedExt.setMatrixAt(i * 4 + k, this.tmpMat);
      }
      this.scaleAroundOrigin(pose.leftEyePos, f.x, f.y, f.z, scale, this.tmpVec);
      this.tmpScale.copy(pose.leftEyeScale).multiplyScalar(scale);
      this.tmpMat.compose(this.tmpVec, pose.leftEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2, this.tmpMat);
      this.scaleAroundOrigin(pose.rightEyePos, f.x, f.y, f.z, scale, this.tmpVec);
      this.tmpScale.copy(pose.rightEyeScale).multiplyScalar(scale);
      this.tmpMat.compose(this.tmpVec, pose.rightEyeQuat, this.tmpScale);
      this.sharedEyes.setMatrixAt(i * 2 + 1, this.tmpMat);

      // Sumo Mawashi Belt strapped neatly around each food fighter's waist!
      fv.beltMesh.position.set(f.x, f.y + 0.48 * scale, f.z);
      fv.beltMesh.rotation.set(0, f.yaw + Math.PI, 0);
      fv.beltMesh.scale.setScalar(scale * 0.92);
      fv.beltMat.color.set(f.turboTimer > 0 ? '#facc15' : getThemeColorById(f.themeColor).hex);

      if (f.playerId === this.leaderPlayerId && f.alive) {
        this.crownMesh.visible = true;
        this.crownMesh.position.set(f.x, f.y + 1.25 * scale, f.z);
        this.crownMesh.scale.setScalar(1.25);
        this.crownMesh.rotation.y = this.clock * 1.8;
      }
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExt.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    if (this.burstPts.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        v.y -= 11.0 * dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = (this.pPos[i * 3 + 1] ?? 0) + v.y * dt;
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.burstPts.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.burstPts.visible = false;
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
    this.disposed = true;
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
    this.foodMat.dispose();
    for (const f of this.fighters) {
      f.beltMesh.geometry.dispose();
      f.beltMat.dispose();
    }
    this.powerupMesh.geometry.dispose();
    (this.powerupMesh.material as THREE.Material).dispose();
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    for (const inst of [this.sharedLimbs, this.sharedExt, this.sharedEyes]) {
      inst.geometry.dispose();
      (inst.material as THREE.Material).dispose();
    }
    this.burstPts.geometry.dispose();
    (this.burstPts.material as THREE.Material).dispose();
  }
}
