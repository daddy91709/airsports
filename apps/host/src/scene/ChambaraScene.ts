import * as THREE from 'three';
import { CHAMBARA_CONSTANTS, type ChambaraSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from './BowlingScene.js';
import { buildChambaraEnvironment } from './chambaraEnvironment.js';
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

interface PierNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

const PIER_NPCS: readonly PierNpcSpec[] = [
  { characterId: 'burger', x: -5.3, y: 0.08, z: -1.6, yaw: 1.45, seed: 0.3 },
  { characterId: 'gyoza', x: -5.35, y: 0.08, z: 0.0, yaw: 1.57, seed: 1.1 },
  { characterId: 'broccoli', x: -5.3, y: 0.08, z: 1.6, yaw: 1.72, seed: 2.0 },
  { characterId: 'hotdog', x: 5.3, y: 0.08, z: -1.6, yaw: -1.45, seed: 2.8 },
  { characterId: 'nigiri', x: 5.35, y: 0.08, z: 0.0, yaw: -1.57, seed: 3.6 },
  { characterId: 'carrot', x: 5.3, y: 0.08, z: 1.6, yaw: -1.72, seed: 4.4 },
];

const NPC_COUNT = PIER_NPCS.length; // 6 pier spectators
const PARTICLE_COUNT = 96;
const TRAIL_SAMPLES = 8;

interface SmoothSwordState {
  yaw: number;
  pitch: number;
  roll: number;
  guardBlend: number;
  stunBlend: number;
  prevTip: THREE.Vector3;
  hasPrevTip: boolean;
  hiltHistory: THREE.Vector3[];
  tipHistory: THREE.Vector3[];
}

function createSwordTrailMesh(hex: string): {
  mesh: THREE.Mesh;
  positions: Float32Array;
  mat: THREE.MeshBasicMaterial;
} {
  const segs = TRAIL_SAMPLES - 1;
  const positions = new Float32Array(segs * 6 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.MeshBasicMaterial({
    color: hex,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  return { mesh, positions, mat };
}

/**
 * Stylized 3D Chambara Swordplay scene set in the "Sunset Pagoda Floating Arena".
 * - Directly-behind translucent own-fighter POV (1P & local 2P Split-Screen) giving max focus to the solid 3D katana!
 * - True continuous 1:1 free-motion 3D sword orientation & hilt placement + live arm-to-hilt tracking + swing ribbon trail.
 * - Dynamic concentric shrinking rings + Crimson Torii & South Sakura Pavilion (< 34 DC per pass).
 */
export class ChambaraScene {
  private scene: THREE.Scene;
  private cameraP1: THREE.PerspectiveCamera;
  private cameraP2: THREE.PerspectiveCamera;
  private cameraOrbit: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildChambaraEnvironment>;
  private toriiMesh: THREE.Mesh;

  // Separate per-fighter materials so each split-screen half makes ONLY its own fighter translucent!
  private fighterBodyMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterLimbMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterEyeMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterLimbs: [THREE.InstancedMesh, THREE.InstancedMesh];
  private fighterExtremities: [THREE.InstancedMesh, THREE.InstancedMesh];
  private fighterEyes: [THREE.InstancedMesh, THREE.InstancedMesh];
  private fighterCharIds: [CharacterId, CharacterId] = ['pizza', 'onigiri'];

  private swordMeshes: [THREE.Mesh, THREE.Mesh];
  private swordMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private trails: [ReturnType<typeof createSwordTrailMesh>, ReturnType<typeof createSwordTrailMesh>];
  private swordStates: [SmoothSwordState, SmoothSwordState];
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcFoodMat: THREE.MeshStandardMaterial;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private npcLimbs: THREE.InstancedMesh;
  private npcExtremities: THREE.InstancedMesh;
  private npcEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private fighterPoses: [CharacterFrameOutput, CharacterFrameOutput];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private shakeTimer = 0;
  private outerRingY = 0;
  private midRingY = 0;
  private camP1Look = new THREE.Vector3(0, 0.86, -1.2);
  private camP2Look = new THREE.Vector3(0, 0.86, 1.2);
  private camP1Target = new THREE.Vector3(0.08, 1.24, 2.6);
  private camP2Target = new THREE.Vector3(-0.08, 1.24, -2.6);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpBaseQuat = new THREE.Quaternion();
  private readonly tmpLocalQuat = new THREE.Quaternion();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.fighterPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = PIER_NPCS.map(() => this.poseSolver.createOutput());

    const makeSwordState = (): SmoothSwordState => ({
      yaw: 0,
      pitch: 0,
      roll: 0,
      guardBlend: 0,
      stunBlend: 0,
      prevTip: new THREE.Vector3(),
      hasPrevTip: false,
      hiltHistory: Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
      tipHistory: Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
    });
    this.swordStates = [makeSwordState(), makeSwordState()];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#fb923c');
    this.scene.fog = new THREE.Fog('#fdba74', 20, 56);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.cameraP1 = new THREE.PerspectiveCamera(56, w / h, 0.1, 100);
    this.cameraP2 = new THREE.PerspectiveCamera(56, w / h, 0.1, 100);
    this.cameraOrbit = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
    this.cameraP1.position.copy(this.camP1Target);
    this.cameraP1.lookAt(this.camP1Look);
    this.cameraP2.position.copy(this.camP2Target);
    this.cameraP2.lookAt(this.camP2Look);

    this.scene.add(new THREE.HemisphereLight('#fef3c7', '#1e3a8a', 1.25));
    const sun = new THREE.DirectionalLight('#fed7aa', 1.65);
    sun.position.set(5, 11, 8);
    this.scene.add(sun);

    // 1. Sunset Pagoda Floating Arena with 3 concentric shrinking rings
    this.envBuild = buildChambaraEnvironment();
    this.scene.add(
      this.envBuild.staticMesh,
      this.envBuild.emissiveMesh,
      this.envBuild.waterMesh,
      this.envBuild.outerRingMesh,
      this.envBuild.midRingMesh,
      this.envBuild.innerRingMesh,
    );

    // 2. Vermilion Torii Gate (Blender torii_gate.glb)
    const toriiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.06 });
    this.toriiMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), toriiMat);
    this.toriiMesh.position.set(0, -0.58, -7.4);
    this.toriiMesh.scale.setScalar(1.55);
    this.scene.add(this.toriiMesh);
    void loadSingleGlbGeometry('/assets/torii_gate.glb').then((g) => {
      if (!g) return;
      this.toriiMesh.geometry.dispose();
      this.toriiMesh.geometry = g;
    });

    // 3. Per-fighter independent materials & instanced limb/eye meshes (for ghost translucency!)
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12);
    const unitSphere = new THREE.SphereGeometry(1, 12, 10);
    const eyeGeo = createSharedEyeballGeometry();

    this.fighterBodyMats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 }),
    ];
    this.fighterLimbMats = [
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 }),
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 }),
    ];
    this.fighterEyeMats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
    ];

    this.fighterMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.fighterBodyMats[0]),
      new THREE.Mesh(charCache.getGeometry('onigiri'), this.fighterBodyMats[1]),
    ];
    this.fighterLimbs = [
      new THREE.InstancedMesh(unitCyl, this.fighterLimbMats[0], 8),
      new THREE.InstancedMesh(unitCyl, this.fighterLimbMats[1], 8),
    ];
    this.fighterExtremities = [
      new THREE.InstancedMesh(unitSphere, this.fighterLimbMats[0], 4),
      new THREE.InstancedMesh(unitSphere, this.fighterLimbMats[1], 4),
    ];
    this.fighterEyes = [
      new THREE.InstancedMesh(eyeGeo, this.fighterEyeMats[0], 2),
      new THREE.InstancedMesh(eyeGeo, this.fighterEyeMats[1], 2),
    ];
    for (let i = 0; i < 2; i++) {
      this.fighterLimbs[i]!.frustumCulled = false;
      this.fighterExtremities[i]!.frustumCulled = false;
      this.fighterEyes[i]!.frustumCulled = false;
      this.scene.add(
        this.fighterMeshes[i]!,
        this.fighterLimbs[i]!,
        this.fighterExtremities[i]!,
        this.fighterEyes[i]!,
      );
    }

    // Solid foam katanas (`chambara_sword.glb`) — ALWAYS 100% opaque with renderOrder=2!
    this.swordMats = [
      new THREE.MeshStandardMaterial({ color: '#38bdf8', vertexColors: true, roughness: 0.3, metalness: 0.16 }),
      new THREE.MeshStandardMaterial({ color: '#fb7185', vertexColors: true, roughness: 0.3, metalness: 0.16 }),
    ];
    const fallbackSwordGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.92, 10);
    fallbackSwordGeo.translate(0, 0.46, 0);
    this.swordMeshes = [
      new THREE.Mesh(fallbackSwordGeo, this.swordMats[0]),
      new THREE.Mesh(fallbackSwordGeo, this.swordMats[1]),
    ];
    this.swordMeshes[0].renderOrder = 2;
    this.swordMeshes[1].renderOrder = 2;
    this.scene.add(this.swordMeshes[0], this.swordMeshes[1]);

    void loadSingleGlbGeometry('/assets/chambara_sword.glb').then((g) => {
      if (!g) return;
      fallbackSwordGeo.dispose();
      this.swordMeshes[0].geometry = g;
      this.swordMeshes[1].geometry = g;
    });

    // Dynamic continuous swing motion ribbons
    this.trails = [createSwordTrailMesh('#38bdf8'), createSwordTrailMesh('#fb7185')];
    this.scene.add(this.trails[0].mesh, this.trails[1].mesh);

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    // 4. Cheering Pier Food NPCs (remain fully batched & opaque!)
    this.npcFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    const byChar = new Map<CharacterId, number[]>();
    PIER_NPCS.forEach((n, idx) => {
      const arr = byChar.get(n.characterId) ?? [];
      arr.push(idx);
      byChar.set(n.characterId, arr);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.npcFoodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.fighterCharIds[0] === cid) this.fighterMeshes[0].geometry = geo;
      if (this.fighterCharIds[1] === cid) this.fighterMeshes[1].geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const npcLimbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.npcLimbs = new THREE.InstancedMesh(unitCyl, npcLimbMat, NPC_COUNT * 8);
    this.npcLimbs.frustumCulled = false;
    this.scene.add(this.npcLimbs);
    this.npcExtremities = new THREE.InstancedMesh(unitSphere, npcLimbMat, NPC_COUNT * 4);
    this.npcExtremities.frustumCulled = false;
    this.scene.add(this.npcExtremities);
    this.npcEyes = new THREE.InstancedMesh(
      eyeGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      NPC_COUNT * 2,
    );
    this.npcEyes.frustumCulled = false;
    this.scene.add(this.npcEyes);

    // 5. Clash sparks & water splash particle system
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    this.particleColors = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  /** Makes the camera's own fighter semi-transparent ghost so the solid 3D sword & rival stay crystal clear! */
  private setFighterGhostMode(idx: 0 | 1, translucent: boolean, crownTargetIdx: number | null): void {
    const opacity = translucent ? 0.24 : 1.0;
    const depthWrite = !translucent;
    const order = translucent ? 5 : 0;

    for (const mat of [this.fighterBodyMats[idx], this.fighterLimbMats[idx], this.fighterEyeMats[idx]]) {
      mat.transparent = translucent;
      mat.opacity = opacity;
      mat.depthWrite = depthWrite;
      mat.needsUpdate = true;
    }
    this.fighterMeshes[idx].renderOrder = order;
    this.fighterLimbs[idx].renderOrder = order;
    this.fighterExtremities[idx].renderOrder = order;
    this.fighterEyes[idx].renderOrder = order;

    if (crownTargetIdx === idx) {
      this.crownMesh.visible = !translucent;
    }
  }

  public triggerBurst(duelX: number, y: number, kind: 'hit' | 'parry' | 'splash'): void {
    const palHex =
      kind === 'splash'
        ? ['#e0f2fe', '#38bdf8', '#7dd3fc', '#ffffff']
        : kind === 'parry'
          ? ['#fef08a', '#facc15', '#ffffff', '#38bdf8']
          : ['#fb7185', '#facc15', '#fb923c', '#ffffff'];
    const pal = palHex.map((h) => new THREE.Color(h));

    if (kind === 'splash') this.cheerTimer = 1.8;
    this.shakeTimer = kind === 'hit' ? 0.18 : 0.12;

    const wz = -duelX;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = (kind === 'splash' ? 1.8 : 2.4) + Math.random() * 3.2;
      p.x = (Math.random() - 0.5) * 0.4;
      p.y = y;
      p.z = wz;
      p.vx = Math.cos(ang) * spd;
      p.vy = (kind === 'splash' ? 3.5 : 1.8) + Math.random() * 2.8;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.45 + Math.random() * 0.45;
      const c = pal[i % pal.length]!;
      this.particleColors[i * 3] = c.r;
      this.particleColors[i * 3 + 1] = c.g;
      this.particleColors[i * 3 + 2] = c.b;
    }
    this.particlesPoints.geometry.attributes['color']!.needsUpdate = true;
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    const safeH = Math.max(1, h);
    this.cameraP1.aspect = w / safeH;
    this.cameraP1.updateProjectionMatrix();
    this.cameraP2.aspect = w / safeH;
    this.cameraP2.updateProjectionMatrix();
    this.cameraOrbit.aspect = w / safeH;
    this.cameraOrbit.updateProjectionMatrix();
  }

  private writeFighterShared(idx: 0 | 1, pose: CharacterFrameOutput): void {
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.fighterLimbs[idx].setMatrixAt(i, this.tmpMat);
    }
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.fighterExtremities[idx].setMatrixAt(i, this.tmpMat);
    }
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.fighterEyes[idx].setMatrixAt(0, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.fighterEyes[idx].setMatrixAt(1, this.tmpMat);
    this.fighterLimbs[idx].instanceMatrix.needsUpdate = true;
    this.fighterExtremities[idx].instanceMatrix.needsUpdate = true;
    this.fighterEyes[idx].instanceMatrix.needsUpdate = true;
  }

  private writeNpcShared(slot: number, pose: CharacterFrameOutput): void {
    const lb = slot * 8;
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.npcLimbs.setMatrixAt(lb + i, this.tmpMat);
    }
    const eb = slot * 4;
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.npcExtremities.setMatrixAt(eb + i, this.tmpMat);
    }
    const yb = slot * 2;
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.npcEyes.setMatrixAt(yb, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.npcEyes.setMatrixAt(yb + 1, this.tmpMat);
  }

  private updateTrailRibbon(
    idx: 0 | 1,
    hiltWorld: THREE.Vector3,
    tipWorld: THREE.Vector3,
    dt: number,
    themeHex: string,
  ): void {
    const st = this.swordStates[idx];
    const trail = this.trails[idx];
    trail.mat.color.set(themeHex);

    const speed = st.hasPrevTip ? tipWorld.distanceTo(st.prevTip) / Math.max(0.008, dt) : 0;
    st.prevTip.copy(tipWorld);
    st.hasPrevTip = true;

    for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
      st.hiltHistory[i]!.copy(st.hiltHistory[i - 1]!);
      st.tipHistory[i]!.copy(st.tipHistory[i - 1]!);
    }
    st.hiltHistory[0]!.copy(hiltWorld);
    st.tipHistory[0]!.copy(tipWorld);

    const show = speed > 1.8;
    trail.mesh.visible = show;
    if (!show) return;

    const pos = trail.positions;
    let ptr = 0;
    for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
      const h0 = st.hiltHistory[i]!;
      const t0 = st.tipHistory[i]!;
      const h1 = st.hiltHistory[i + 1]!;
      const t1 = st.tipHistory[i + 1]!;
      pos[ptr++] = h0.x; pos[ptr++] = h0.y; pos[ptr++] = h0.z;
      pos[ptr++] = t0.x; pos[ptr++] = t0.y; pos[ptr++] = t0.z;
      pos[ptr++] = t1.x; pos[ptr++] = t1.y; pos[ptr++] = t1.z;
      pos[ptr++] = h0.x; pos[ptr++] = h0.y; pos[ptr++] = h0.z;
      pos[ptr++] = t1.x; pos[ptr++] = t1.y; pos[ptr++] = t1.z;
      pos[ptr++] = h1.x; pos[ptr++] = h1.y; pos[ptr++] = h1.z;
    }
    trail.mesh.geometry.attributes['position']!.needsUpdate = true;
    trail.mat.opacity = Math.min(0.46, 0.14 + speed * 0.04);
  }

  private updateShrinkingRings(snap: ChambaraSnapshot, dt: number): void {
    const warnPulse = snap.ringWarning ? 0.45 + 0.45 * Math.sin(this.clock * 14) : 0;

    const targetOuterY = snap.ringStage >= 1 ? -1.55 : 0;
    this.outerRingY += (targetOuterY - this.outerRingY) * Math.min(1, dt * 4.2);
    this.envBuild.outerRingMesh.position.y = this.outerRingY;
    this.envBuild.outerRingMesh.visible = this.outerRingY > -1.35;
    if (snap.ringStage === 0 && snap.ringWarning) {
      this.envBuild.outerRingMat.emissive.set('#ef4444');
      this.envBuild.outerRingMat.emissiveIntensity = warnPulse;
    } else {
      this.envBuild.outerRingMat.emissiveIntensity = 0;
    }

    const targetMidY = snap.ringStage >= 2 ? -1.55 : 0;
    this.midRingY += (targetMidY - this.midRingY) * Math.min(1, dt * 4.2);
    this.envBuild.midRingMesh.position.y = this.midRingY;
    this.envBuild.midRingMesh.visible = this.midRingY > -1.35;
    if (snap.ringStage === 1 && snap.ringWarning) {
      this.envBuild.midRingMat.emissive.set('#ef4444');
      this.envBuild.midRingMat.emissiveIntensity = warnPulse;
    } else {
      this.envBuild.midRingMat.emissiveIntensity = 0;
    }

    const innerScale =
      snap.currentRingRadius < CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS
        ? snap.currentRingRadius / CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS
        : 1.0;
    this.envBuild.innerRingMesh.scale.set(innerScale, 1, innerScale);
  }

  public update(snap: ChambaraSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    this.updateShrinkingRings(snap, dt);

    let crownTargetIdx: number | null = null;
    const isDuelPlaying = snap.phase === 'fighting' || snap.phase === 'round_over';
    const smoothLerp = 1 - Math.exp(-28 * dt);

    for (let idx = 0 as 0 | 1; idx < 2; idx = (idx + 1) as 0 | 1) {
      const f = snap.fighters[idx]!;
      const st = this.swordStates[idx]!;
      if (f.characterId !== this.fighterCharIds[idx]) {
        this.fighterCharIds[idx] = f.characterId;
        this.fighterMeshes[idx]!.geometry = this.charCache.getGeometry(f.characterId);
      }
      const themeHex = getThemeColorById(f.themeColor).hex;
      this.swordMats[idx]!.color.set(themeHex);

      if (this.leaderPlayerId && f.playerId === this.leaderPlayerId) {
        crownTargetIdx = idx;
      }

      // Smoothly interpolate continuous 3D sword coordinates (zero stepped snapping!)
      st.yaw += (f.swordYawRad - st.yaw) * smoothLerp;
      st.pitch += (f.swordPitchRad - st.pitch) * smoothLerp;
      st.roll += (f.swordRollRad - st.roll) * smoothLerp;
      const targetGuard = f.guardAngle !== 'none' ? 1 : 0;
      st.guardBlend += (targetGuard - st.guardBlend) * (1 - Math.exp(-18 * dt));
      const targetStun = f.stunTimer > 0 ? 1 : 0;
      st.stunBlend += (targetStun - st.stunBlend) * (1 - Math.exp(-14 * dt));

      let reaction: CharacterReaction = 'chambara_idle';
      let reactTime = this.clock;
      if (f.falling) {
        reaction = 'chambara_fall';
      } else if ((snap.phase === 'round_over' || snap.phase === 'game_over') && snap.roundWinnerIndex === idx) {
        reaction = 'strike';
      } else if (f.stunTimer > 0) {
        reaction = 'chambara_stun';
      } else if (f.guardAngle !== 'none') {
        reaction = 'chambara_guard';
      }

      const worldZ = -f.x;
      const faceYaw = idx === 0 ? Math.PI : 0;
      const pose = this.fighterPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: f.characterId,
          rootX: 0,
          rootY: 0.05 + f.fallY,
          rootZ: worldZ,
          baseYaw: faceYaw,
          reaction,
          reactionTime: reactTime,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: idx * 2.1,
        },
        pose,
      );

      // Compute continuous 3D hilt position directly from live phone orientation
      this.tmpBaseQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), faceYaw);
      let localHiltX = Math.sin(st.yaw) * 0.44 * (1 - st.guardBlend * 0.55);
      let localHiltY = 0.72 + Math.sin(st.pitch) * 0.34 + st.guardBlend * 0.12;
      let localHiltZ = 0.54 + Math.cos(st.yaw) * 0.12 - st.guardBlend * 0.16;

      let slashPulse = 0;
      if (f.slashTimer > 0) {
        const u = 1 - f.slashTimer / CHAMBARA_CONSTANTS.SLASH_DURATION_S;
        slashPulse = Math.sin(u * Math.PI);
        localHiltZ += slashPulse * 0.22; // fluid lunge extension along slash!
      }

      this.tmpVec.set(localHiltX, localHiltY, localHiltZ).applyQuaternion(this.tmpBaseQuat);
      const sword = this.swordMeshes[idx]!;
      sword.position.set(this.tmpVec.x, 0.05 + f.fallY + this.tmpVec.y, worldZ + this.tmpVec.z);

      // Continuous 3D blade orientation (NO preset locked angles when waving or guarding!)
      let lx = 0.38 - st.pitch * 0.92;
      let ly = -st.yaw * 0.95;
      let lz = -st.roll * 0.98;

      // Guard smoothly pulls blade closer to torso along continuous live wrist roll
      lx = lx * (1 - st.guardBlend) + 0.22 * st.guardBlend;
      lz = lz * (1 - st.guardBlend) + (-st.roll) * st.guardBlend;

      // Only add kinetic arc swing if using discrete keyboard keys without live phone stream
      if (f.slashTimer > 0 && !f.hasLivePose) {
        const u = 1 - f.slashTimer / CHAMBARA_CONSTANTS.SLASH_DURATION_S;
        if (f.slashDir === 'down') {
          lx += -0.65 + u * 2.1;
        } else if (f.slashDir === 'up') {
          lx += 1.45 - u * 2.1;
        } else if (f.slashDir === 'diag_dl' || f.slashDir === 'diag_dr') {
          const s = f.slashDir === 'diag_dr' ? 1 : -1;
          lx += -0.25 + u * 1.5;
          ly += s * (-0.55 + u * 1.1);
          lz += s * 0.55;
        } else if (f.slashDir === 'left' || f.slashDir === 'right') {
          const s = f.slashDir === 'left' ? -1 : 1;
          lx += 0.65;
          ly += s * (-0.95 + u * 1.9);
          lz += s * 0.95;
        }
      }

      // Off-balance stun stagger blends smoothly into open vulnerable droop
      lx -= st.stunBlend * 0.72;
      lz += st.stunBlend * (0.85 + Math.sin(this.clock * 14) * 0.22);

      this.tmpLocalQuat.setFromEuler(this.tmpEuler.set(lx, ly, lz, 'YXZ'));
      sword.quaternion.copy(this.tmpBaseQuat).multiply(this.tmpLocalQuat);

      // Subtle glowing aura during guard & live slash flash
      const emissiveAmt = Math.max(st.guardBlend * 0.38, slashPulse * 0.55);
      if (emissiveAmt > 0.02) {
        this.swordMats[idx]!.emissive.set(themeHex);
        this.swordMats[idx]!.emissiveIntensity = emissiveAmt;
      } else {
        this.swordMats[idx]!.emissiveIntensity = 0;
      }

      // Attach fighter's right forearm & hand directly to the live 3D sword hilt!
      if (pose.segments[3]) {
        pose.segments[3].end.copy(sword.position);
      }
      if (pose.extremities[1]) {
        pose.extremities[1].pos.copy(sword.position);
      }

      const bodyMesh = this.fighterMeshes[idx]!;
      bodyMesh.position.copy(pose.bodyPos);
      bodyMesh.quaternion.copy(pose.bodyQuat);
      bodyMesh.scale.copy(pose.bodyScale);
      this.writeFighterShared(idx, pose);

      // Update continuous swing ribbon trail!
      this.tmpTip.set(0, 0.98, 0).applyQuaternion(sword.quaternion).add(sword.position);
      this.updateTrailRibbon(idx, sword.position, this.tmpTip, dt, themeHex);
    }

    // 3D Golden Crown on #1 Party Champion
    this.crownMesh.visible = crownTargetIdx !== null;
    if (crownTargetIdx !== null) {
      const f = snap.fighters[crownTargetIdx]!;
      const pose = this.fighterPoses[crownTargetIdx]!;
      const anchor = getCharacterAnchor(f.characterId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * pose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(pose.bodyQuat);
      this.crownMesh.position.copy(pose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(pose.bodyQuat).multiply(this.tmpQuat);
    }

    // Cheering pier spectators
    const excited = this.cheerTimer > 0 || !isDuelPlaying;
    PIER_NPCS.forEach((n, idx) => {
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
      this.writeNpcShared(idx, pose);
    });
    for (const grp of this.npcBodyGroups.values()) {
      for (let i = 0; i < grp.slots.length; i++) {
        const pose = this.npcPoses[grp.slots[i]!]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        grp.mesh.setMatrixAt(i, this.tmpMat);
      }
      grp.mesh.instanceMatrix.needsUpdate = true;
    }
    this.npcLimbs.instanceMatrix.needsUpdate = true;
    this.npcExtremities.instanceMatrix.needsUpdate = true;
    this.npcEyes.instanceMatrix.needsUpdate = true;

    // Spark / splash particles
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 7.4 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          this.particlePositions[i * 3] = p.x;
          this.particlePositions[i * 3 + 1] = p.y;
          this.particlePositions[i * 3 + 2] = p.z;
        } else {
          this.particlePositions[i * 3 + 1] = -10;
        }
      }
      this.particlesPoints.geometry.attributes['position']!.needsUpdate = true;
      if (!alive) {
        this.particlesActive = false;
        this.particlesPoints.visible = false;
      }
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.clock * 65) * 0.1 * (this.shakeTimer / 0.18) : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.clock * 55) * 0.07 * (this.shakeTimer / 0.18) : 0;

    const wz0 = -snap.fighters[0].x;
    const wz1 = -snap.fighters[1].x;
    const isBracket =
      snap.phase === 'bracket_intro' ||
      snap.phase === 'bracket_between' ||
      (snap.phase === 'game_over' && Boolean(snap.tournament));
    const isSplitScreen = !isBracket && !snap.fighters[0].isAi && !snap.fighters[1].isAi;

    const lr = Math.min(1, dt * 7.5);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);

    if (isBracket) {
      this.setFighterGhostMode(0, false, crownTargetIdx);
      this.setFighterGhostMode(1, false, crownTargetIdx);
      const ang = this.clock * 0.22;
      this.cameraOrbit.aspect = w / h;
      this.cameraOrbit.updateProjectionMatrix();
      this.cameraOrbit.position.set(Math.sin(ang) * 7.6, 3.2, Math.cos(ang) * 7.6);
      this.cameraOrbit.lookAt(0, 0.85, 0);
      this.renderer.render(this.scene, this.cameraOrbit);
    } else if (isSplitScreen) {
      const halfW = Math.floor(w / 2);
      const rightW = w - halfW;
      this.cameraP1.aspect = halfW / h;
      this.cameraP1.updateProjectionMatrix();
      this.cameraP2.aspect = rightW / h;
      this.cameraP2.updateProjectionMatrix();

      // Directly behind own translucent fighter -> maximum sword & rival focus!
      this.camP1Target.set(0.08 + shakeX, 1.24 + shakeY, wz0 + 1.52);
      this.camP2Target.set(-0.08 - shakeX, 1.24 + shakeY, wz1 - 1.52);
      this.cameraP1.position.lerp(this.camP1Target, lr);
      this.cameraP2.position.lerp(this.camP2Target, lr);
      this.camP1Look.lerp(this.tmpPos.set(0, 0.86, wz1 - 0.35), lr);
      this.cameraP1.lookAt(this.camP1Look);
      this.camP2Look.lerp(this.tmpPos.set(0, 0.86, wz0 + 0.35), lr);
      this.cameraP2.lookAt(this.camP2Look);

      this.renderer.setScissorTest(true);
      // Left half: P1 translucent, P2 solid
      this.setFighterGhostMode(0, true, crownTargetIdx);
      this.setFighterGhostMode(1, false, crownTargetIdx);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cameraP1);

      // Right half: P2 translucent, P1 solid
      this.setFighterGhostMode(0, false, crownTargetIdx);
      this.setFighterGhostMode(1, true, crownTargetIdx);
      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      this.renderer.render(this.scene, this.cameraP2);

      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    } else {
      // 1P vs AI: Directly behind translucent Fighter 0 -> maximum sword & rival focus!
      this.setFighterGhostMode(0, true, crownTargetIdx);
      this.setFighterGhostMode(1, false, crownTargetIdx);
      this.cameraP1.aspect = w / h;
      this.cameraP1.updateProjectionMatrix();
      this.camP1Target.set(0.08 + shakeX, 1.24 + shakeY, wz0 + 1.54);
      this.cameraP1.position.lerp(this.camP1Target, lr);
      this.camP1Look.lerp(this.tmpPos.set(0, 0.86, wz1 - 0.35), lr);
      this.cameraP1.lookAt(this.camP1Look);
      this.renderer.render(this.scene, this.cameraP1);
    }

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
