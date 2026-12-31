import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CORNHOLE_BOARD,
  type CornholeSnapshot,
  getCornholeBoardSurfaceY,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { type CharacterAssetCache, resolvePublicAssetUrl } from './characterAssets.js';
import {
  type CharacterFrameOutput,
  CharacterPoseSolver,
  composeLimbSegmentMatrix,
  createGoldenCrownGeometry,
  createSharedEyeballGeometry,
  getCharacterAnchor,
} from './characters.js';
import { type CornholeEnvBuild, buildCornholeEnvironment } from './cornholeEnvironment.js';

const SPECTATORS: Array<{ x: number; z: number; yaw: number; cid: CharacterId }> = [
  { x: -3.8, z: -4.2, yaw: 1.2, cid: 'burger' },
  { x: 3.8, z: -4.8, yaw: -1.3, cid: 'nigiri' },
  { x: -3.9, z: -8.6, yaw: 1.4, cid: 'fries' },
  { x: 3.9, z: -8.9, yaw: -1.4, cid: 'soda' },
  { x: -2.0, z: -11.4, yaw: 0.25, cid: 'broccoli' },
  { x: 2.0, z: -11.4, yaw: -0.25, cid: 'tomato' },
];

export class CornholeScene {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envBuild: CornholeEnvBuild;
  private readonly unsubChars: () => void;
  private readonly foodMat: THREE.MeshStandardMaterial;
  private readonly heroMat: THREE.MeshStandardMaterial;
  private readonly heroBody: THREE.Mesh;
  private readonly crownMesh: THREE.Mesh;
  private readonly npcGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private readonly sharedLimbs: THREE.InstancedMesh;
  private readonly sharedExt: THREE.InstancedMesh;
  private readonly sharedEyes: THREE.InstancedMesh;
  private readonly poseSolver = new CharacterPoseSolver();
  private readonly heroPose: CharacterFrameOutput;
  private readonly npcPoses: CharacterFrameOutput[];

  private boardMesh: THREE.Mesh;
  private bagGeo: THREE.BufferGeometry;
  private readonly bagsInstanced: THREE.InstancedMesh;
  private readonly bagMat: THREE.MeshStandardMaterial;
  private readonly aimLine: THREE.Line;
  private readonly aimPos: Float32Array;
  private readonly aimReticleGroup: THREE.Group;
  private readonly reticleRingMat: THREE.MeshBasicMaterial;
  private readonly reticleFillMat: THREE.MeshBasicMaterial;
  private readonly reticleDotMat: THREE.MeshBasicMaterial;
  private readonly particles: THREE.Points;
  private readonly pPos: Float32Array;
  private readonly pVel: Array<{ x: number; y: number; z: number; life: number }> = [];

  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;
  private clock = 0;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private currentFps = 60;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private camX = 0;
  private camY = 1.78;
  private camZ = 2.95;
  private lookX = 0;
  private lookY = 0.45;
  private lookZ = -6.8;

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
    this.scene.background = new THREE.Color('#162447');
    this.scene.fog = new THREE.Fog('#162447', 18, 42);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 80);

    // Warm twilight lighting
    this.scene.add(new THREE.HemisphereLight('#fde68a', '#14532d', 0.95));
    const dir = new THREE.DirectionalLight('#fef3c7', 1.25);
    dir.position.set(5, 9, 4);
    this.scene.add(dir);

    this.envBuild = buildCornholeEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh);

    // Cornhole board (fallback box immediately replaced by Blender GLB)
    const fbBoard = new THREE.BoxGeometry(CORNHOLE_BOARD.width, 0.12, CORNHOLE_BOARD.length);
    const boardMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    this.boardMesh = new THREE.Mesh(fbBoard, boardMat);
    this.boardMesh.position.set(CORNHOLE_BOARD.centerX, 0.0, CORNHOLE_BOARD.centerZ);
    this.scene.add(this.boardMesh);

    // Beanbags instanced mesh (max 24 bags)
    this.bagGeo = new THREE.BoxGeometry(0.17, 0.055, 0.17);
    this.bagMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.04 });
    this.bagsInstanced = new THREE.InstancedMesh(this.bagGeo, this.bagMat, 24);
    this.bagsInstanced.count = 0;
    this.bagsInstanced.frustumCulled = false;
    this.scene.add(this.bagsInstanced);

    // Subtle arc aim guide (dimmed so the board spread reticle leads aiming)
    this.aimPos = new Float32Array(20 * 3);
    const aimGeo = new THREE.BufferGeometry();
    aimGeo.setAttribute('position', new THREE.BufferAttribute(this.aimPos, 3));
    this.aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.38 }),
    );
    this.scene.add(this.aimLine);

    // Darts-style trembling spread reticle projected flush onto the sloped wooden board
    this.aimReticleGroup = new THREE.Group();
    this.aimReticleGroup.rotation.x = -Math.PI / 2 + CORNHOLE_BOARD.tiltRad;
    this.reticleFillMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.20,
      depthWrite: false,
    });
    this.reticleRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.reticleDotMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.aimReticleGroup.add(
      new THREE.Mesh(new THREE.CircleGeometry(1, 24), this.reticleFillMat),
      new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 28), this.reticleRingMat),
      new THREE.Mesh(new THREE.CircleGeometry(0.11, 12), this.reticleDotMat),
    );
    this.aimReticleGroup.visible = false;
    this.scene.add(this.aimReticleGroup);

    // Celebration burst particles
    this.pPos = new Float32Array(48 * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    this.particles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#fde047', size: 0.16, transparent: true, opacity: 0.9 }),
    );
    this.particles.visible = false;
    this.scene.add(this.particles);

    // Hero (slightly translucent behind-the-back POV) + spectator NPCs
    const geos = charCache.getGeometries();
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36 });
    this.heroMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      transparent: true,
      opacity: 0.72,
    });
    this.heroBody = new THREE.Mesh(geos.pizza, this.heroMat);
    this.heroBody.frustumCulled = false;
    this.scene.add(this.heroBody);

    const crownGeo = createGoldenCrownGeometry();
    this.crownMesh = new THREE.Mesh(
      crownGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.6 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    const byChar = new Map<CharacterId, number[]>();
    SPECTATORS.forEach((s, idx) => {
      const list = byChar.get(s.cid) ?? [];
      list.push(idx);
      byChar.set(s.cid, list);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(geos[cid], this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcGroups.set(cid, { mesh: im, slots });
    }

    const totalChars = 1 + SPECTATORS.length;
    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    const extGeo = new THREE.SphereGeometry(1, 8, 6);
    const eyeGeo = createSharedEyeballGeometry();
    const darkMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6 });
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16 });
    this.sharedLimbs = new THREE.InstancedMesh(limbGeo, darkMat, totalChars * 8);
    this.sharedExt = new THREE.InstancedMesh(extGeo, darkMat, totalChars * 4);
    this.sharedEyes = new THREE.InstancedMesh(eyeGeo, eyeMat, totalChars * 2);
    this.sharedLimbs.frustumCulled = false;
    this.sharedExt.frustumCulled = false;
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedLimbs, this.sharedExt, this.sharedEyes);

    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = SPECTATORS.map(() => this.poseSolver.createOutput());

    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBody.geometry = geo;
      const g = this.npcGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    this.loadGlbs();
  }

  private loadGlbs(): void {
    const loader = new GLTFLoader();
    loader.load(resolvePublicAssetUrl('/assets/cornhole_board.glb'), (gltf) => {
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((obj) => {
        if (!found && obj instanceof THREE.Mesh && obj.geometry) {
          found = obj.geometry.clone();
        }
      });
      if (found) {
        this.boardMesh.geometry.dispose();
        this.boardMesh.geometry = found;
        this.boardMesh.position.set(CORNHOLE_BOARD.centerX, 0.0, CORNHOLE_BOARD.centerZ);
      }
    });
    loader.load(resolvePublicAssetUrl('/assets/cornhole_bag.glb'), (gltf) => {
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((obj) => {
        if (!found && obj instanceof THREE.Mesh && obj.geometry) {
          found = obj.geometry.clone();
        }
      });
      if (found) {
        this.bagGeo.dispose();
        this.bagGeo = found;
        this.bagsInstanced.geometry = found;
      }
    });
  }

  public setLeaderPlayerId(playerId: string | null): void {
    this.leaderPlayerId = playerId;
  }

  public triggerHoleBurst(): void {
    this.pVel.length = 0;
    const hz = CORNHOLE_BOARD.centerZ + CORNHOLE_BOARD.holeOffsetZ;
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 2.8;
      this.pVel.push({
        x: Math.cos(a) * sp,
        y: 2.2 + Math.random() * 3.4,
        z: Math.sin(a) * sp,
        life: 0.7 + Math.random() * 0.5,
      });
      this.pPos[i * 3] = 0;
      this.pPos[i * 3 + 1] = 0.45;
      this.pPos[i * 3 + 2] = hz;
    }
    this.particles.visible = true;
    (this.particles.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeShared(charSlot: number, pose: CharacterFrameOutput, hideEyes = false): void {
    const lo = charSlot * 8;
    for (let i = 0; i < 8; i++) {
      const seg = pose.segments[i]!;
      composeLimbSegmentMatrix(seg.start, seg.end, seg.radius, this.tmpMat);
      this.sharedLimbs.setMatrixAt(lo + i, this.tmpMat);
    }
    const eo = charSlot * 4;
    for (let i = 0; i < 4; i++) {
      const ex = pose.extremities[i]!;
      this.tmpMat.compose(ex.pos, pose.bodyQuat, ex.scale);
      this.sharedExt.setMatrixAt(eo + i, this.tmpMat);
    }
    const eyo = charSlot * 2;
    if (hideEyes) {
      this.tmpMat.makeScale(0, 0, 0);
      this.sharedEyes.setMatrixAt(eyo, this.tmpMat);
      this.sharedEyes.setMatrixAt(eyo + 1, this.tmpMat);
    } else {
      this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
      this.sharedEyes.setMatrixAt(eyo, this.tmpMat);
      this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
      this.sharedEyes.setMatrixAt(eyo + 1, this.tmpMat);
    }
  }

  public update(snap: CornholeSnapshot, dt: number): void {
    this.clock += dt;
    const active = snap.players[snap.activePlayerIndex] ?? snap.players[0]!;
    if (active.characterId !== this.activeHeroCharId) {
      this.activeHeroCharId = active.characterId;
      this.heroBody.geometry = this.charCache.getGeometries()[this.activeHeroCharId];
    }

    // Update hero pose (behind-the-back translucent POV)
    const reaction =
      snap.lastCallout === 'CORNHOLE!'
        ? 'strike'
        : snap.phase === 'flying'
          ? 'follow_through'
          : 'aiming';
    this.poseSolver.solve(
      {
        characterId: active.characterId,
        rootX: snap.lateralOffset,
        rootY: 0,
        rootZ: 0.3,
        baseYaw: Math.PI,
        clock: this.clock,
        reaction,
        reactionTime: this.clock % 2,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBody.matrixAutoUpdate = false;
    this.tmpMat.compose(this.heroPose.bodyPos, this.heroPose.bodyQuat, this.heroPose.bodyScale);
    this.heroBody.matrix.copy(this.tmpMat);
    this.writeShared(0, this.heroPose, true);

    this.crownMesh.visible = active.playerId === this.leaderPlayerId;
    if (this.crownMesh.visible) {
      const anchor = getCharacterAnchor(active.characterId);
      this.tmpPos.set(0, (anchor.crownY + Math.sin(this.clock * 4.2) * 0.012) * this.heroPose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(this.heroPose.bodyQuat);
      this.crownMesh.position.copy(this.heroPose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(this.heroPose.bodyQuat).multiply(this.tmpQuat);
    }

    // Ambient cheering backyard spectators
    SPECTATORS.forEach((sp, i) => {
      const pose = this.npcPoses[i]!;
      this.poseSolver.solve(
        {
          characterId: sp.cid,
          rootX: sp.x,
          rootY: 0,
          rootZ: sp.z,
          baseYaw: sp.yaw,
          clock: this.clock + i * 0.7,
          reaction: snap.lastCallout === 'CORNHOLE!' ? 'spare' : 'watching',
          reactionTime: this.clock % 2,
          swingProgress: 0,
          seedOffset: i * 1.1,
        },
        pose,
      );
      this.writeShared(1 + i, pose);
    });
    for (const g of this.npcGroups.values()) {
      for (let i = 0; i < g.slots.length; i++) {
        const p = this.npcPoses[g.slots[i]!]!;
        this.tmpMat.compose(p.bodyPos, p.bodyQuat, p.bodyScale);
        g.mesh.setMatrixAt(i, this.tmpMat);
      }
      g.mesh.instanceMatrix.needsUpdate = true;
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExt.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    // Update beanbags
    const count = Math.min(24, snap.bags.length);
    this.bagsInstanced.count = count;
    for (let i = 0; i < count; i++) {
      const b = snap.bags[i]!;
      this.tmpPos.set(b.x, b.y, b.z);
      this.tmpEuler.set(b.rotX, 0, b.rotZ);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(1.12);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.bagsInstanced.setMatrixAt(i, this.tmpMat);
      this.tmpColor.set(getThemeColorById(b.themeColor).hex);
      this.bagsInstanced.setColorAt(i, this.tmpColor);
    }
    this.bagsInstanced.instanceMatrix.needsUpdate = true;
    if (this.bagsInstanced.instanceColor) this.bagsInstanced.instanceColor.needsUpdate = true;

    // Short directional launch guide (NOT a full landing preview!)
    this.aimLine.visible = snap.phase === 'aiming';
    if (this.aimLine.visible) {
      const p = 0.62;
      const vz = -(3.0 + p * 6.4);
      const vy = 2.0 + 0.62 * 2.4 + p * 0.5;
      const vx = Math.sin(snap.aimAngleRad) * Math.abs(vz);
      for (let i = 0; i < 20; i++) {
        const t = (i / 19) * 0.36;
        this.aimPos[i * 3] = snap.lateralOffset + vx * t;
        this.aimPos[i * 3 + 1] = 0.92 + vy * t + 0.5 * -9.81 * t * t;
        this.aimPos[i * 3 + 2] = vz * t;
      }
      (this.aimLine.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
    }

    // Darts-style trembling spread reticle flush on the sloped wooden board
    const showReticle = snap.phase === 'aiming';
    this.aimReticleGroup.visible = showReticle;
    if (showReticle) {
      const pulse = 1 + Math.sin(this.clock * 7.5) * 0.04;
      const rScale = snap.spreadRadius * pulse;
      const rz = snap.reticleZ;
      this.aimReticleGroup.position.set(snap.reticleX, getCornholeBoardSurfaceY(rz) + 0.022, rz);
      this.aimReticleGroup.scale.setScalar(rScale);
      const hex = getThemeColorById(active.themeColor).hex;
      this.reticleRingMat.color.set(hex);
      this.reticleFillMat.color.set(hex);
    }

    // Particles
    if (this.particles.visible) {
      let alive = 0;
      for (let i = 0; i < this.pVel.length; i++) {
        const v = this.pVel[i]!;
        if (v.life <= 0) continue;
        v.life -= dt;
        v.y -= 7.5 * dt;
        this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + v.x * dt;
        this.pPos[i * 3 + 1] = Math.max(0.05, (this.pPos[i * 3 + 1] ?? 0) + v.y * dt);
        this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + v.z * dt;
        if (v.life > 0) alive++;
      }
      (this.particles.geometry.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
      if (alive === 0) this.particles.visible = false;
    }

    // Choreographed camera: behind hero when aiming, smoothly tracks flying bag onto the board
    const activeBag = snap.activeBagId ? snap.bags.find((b) => b.id === snap.activeBagId) : null;
    const tCamX = activeBag ? activeBag.x * 0.35 : snap.lateralOffset * 0.45;
    const tCamY = activeBag ? 2.35 : 1.78;
    const tCamZ = activeBag ? Math.max(-2.1, activeBag.z * 0.42 + 2.45) : 2.95;
    const tLookX = activeBag ? activeBag.x * 0.6 : 0;
    const tLookY = activeBag ? Math.max(0.25, activeBag.y * 0.5) : 0.45;
    const tLookZ = CORNHOLE_BOARD.centerZ;
    const k = 1 - Math.exp(-5.0 * dt);
    this.camX += (tCamX - this.camX) * k;
    this.camY += (tCamY - this.camY) * k;
    this.camZ += (tCamZ - this.camZ) * k;
    this.lookX += (tLookX - this.lookX) * k;
    this.lookY += (tLookY - this.lookY) * k;
    this.lookZ += (tLookZ - this.lookZ) * k;
    this.camera.position.set(this.camX, this.camY, this.camZ);
    this.camera.lookAt(this.lookX, this.lookY, this.lookZ);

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
    this.boardMesh.geometry.dispose();
    (this.boardMesh.material as THREE.Material).dispose();
    this.bagGeo.dispose();
    this.bagMat.dispose();
    this.aimLine.geometry.dispose();
    (this.aimLine.material as THREE.Material).dispose();
    for (const child of this.aimReticleGroup.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    this.reticleFillMat.dispose();
    this.reticleRingMat.dispose();
    this.reticleDotMat.dispose();
    this.particles.geometry.dispose();
    (this.particles.material as THREE.Material).dispose();
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    this.sharedLimbs.geometry.dispose();
    (this.sharedLimbs.material as THREE.Material).dispose();
    this.sharedExt.geometry.dispose();
    (this.sharedExt.material as THREE.Material).dispose();
    this.sharedEyes.geometry.dispose();
    (this.sharedEyes.material as THREE.Material).dispose();
    this.foodMat.dispose();
    this.heroMat.dispose();
  }
}
