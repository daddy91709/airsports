import * as THREE from 'three';
import type { BoxingSnapshot } from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { buildBoxingEnvironment } from './boxingEnvironment.js';
import type { RenderTelemetry } from './BowlingScene.js';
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

interface CrowdNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

// 4 food character types (4 DC) arranged 360° around the N/S/W/E stands
const CROWD_NPCS: readonly CrowdNpcSpec[] = [
  { characterId: 'nigiri', x: -2.8, y: 0.12, z: -5.2, yaw: 0.3, seed: 0.2 },
  { characterId: 'gyoza', x: 0.0, y: 0.12, z: -5.2, yaw: 0.0, seed: 1.0 },
  { characterId: 'carrot', x: 2.8, y: 0.12, z: -5.2, yaw: -0.3, seed: 1.9 },
  { characterId: 'broccoli', x: -2.8, y: 0.12, z: 5.2, yaw: Math.PI - 0.3, seed: 2.7 },
  { characterId: 'nigiri', x: 0.0, y: 0.12, z: 5.2, yaw: Math.PI, seed: 3.4 },
  { characterId: 'gyoza', x: 2.8, y: 0.12, z: 5.2, yaw: Math.PI + 0.3, seed: 4.1 },
  { characterId: 'carrot', x: -5.1, y: 0.12, z: 0.0, yaw: Math.PI / 2, seed: 4.8 },
  { characterId: 'broccoli', x: 5.1, y: 0.12, z: 0.0, yaw: -Math.PI / 2, seed: 5.5 },
];

const PARTICLE_COUNT = 84;

/**
 * Stylized 3D Rhythm Boxing Arena ("Neon Candy Boxing Arena").
 * - Directly-behind translucent hero POV (1P vs AI & 2P split-screen), exact Chambara pattern!
 * - ALL 4 boxing gloves remain 100% solid with peek-a-boo guard, punch arcs, telegraph flash & Rush glow.
 * - Live beat-pulsing center floor ring & arena neon strips synchronized with the 112/126 BPM soundtrack.
 * - Strictly < 35 draw calls per pass.
 */
export class BoxingScene {
  public readonly scene: THREE.Scene;
  private cameraP1: THREE.PerspectiveCamera;
  private cameraP2: THREE.PerspectiveCamera;
  private cameraOrbit: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildBoxingEnvironment>;

  private beatRingGeo: THREE.RingGeometry;
  private beatRingMat: THREE.MeshBasicMaterial;
  private beatRingMesh: THREE.Mesh;

  // Per-boxer materials so split-screen renders ONLY the camera's own boxer translucent!
  private fighterBodyMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterLimbMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterEyeMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterDepthMat: THREE.MeshBasicMaterial;
  private fighterDepthMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterLimbs: [THREE.InstancedMesh, THREE.InstancedMesh];
  private fighterExtremities: [THREE.InstancedMesh, THREE.InstancedMesh];
  private fighterEyes: [THREE.InstancedMesh, THREE.InstancedMesh];
  private boxerCharIds: [CharacterId, CharacterId] = ['pizza', 'burger'];

  // 4 solid boxing gloves: [b0_L, b0_R, b1_L, b1_R]
  private gloveGeo: THREE.BufferGeometry;
  private gloveMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private gloveMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private gloveEmissiveColors: [THREE.Color, THREE.Color] = [new THREE.Color('#000000'), new THREE.Color('#000000')];

  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcFoodMat: THREE.MeshStandardMaterial;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private npcLimbs: THREE.InstancedMesh;
  private npcExtremities: THREE.InstancedMesh;
  private npcEyes: THREE.InstancedMesh;

  private poseSolver = new CharacterPoseSolver();
  private boxerPoses: [CharacterFrameOutput, CharacterFrameOutput];
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private clock = 0;
  private cheerTimer = 0;
  private shakeTimer = 0;
  private smoothDodgeX: [number, number] = [0, 0];
  private smoothGuard: [number, number] = [0, 0];
  private camP1Pos = new THREE.Vector3(0.06, 1.24, 2.26);
  private camP2Pos = new THREE.Vector3(-0.06, 1.24, -2.26);
  private camP1Look = new THREE.Vector3(0, 0.86, -0.85);
  private camP2Look = new THREE.Vector3(0, 0.86, 0.85);

  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpVec = new THREE.Vector3();
  private readonly baseEmissive = new THREE.Color('#dbeafe');
  private readonly rushEmissive = new THREE.Color('#fde047');
  private readonly beatBaseCol = new THREE.Color('#0284c7');
  private readonly beatRushCol = new THREE.Color('#f59e0b');
  private readonly gloveRushCol = new THREE.Color('#f59e0b');
  private readonly gloveTelegraphCol = new THREE.Color('#fb923c');
  private readonly blackCol = new THREE.Color('#000000');

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.boxerPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = CROWD_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090d1f');
    this.scene.fog = new THREE.Fog('#0f172a', 16, 44);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.cameraP1 = new THREE.PerspectiveCamera(50, w / h, 0.1, 80);
    this.cameraP2 = new THREE.PerspectiveCamera(50, w / Math.max(1, h), 0.1, 80);
    this.cameraOrbit = new THREE.PerspectiveCamera(44, w / h, 0.1, 80);

    this.scene.add(new THREE.HemisphereLight('#e0f2fe', '#3b0764', 1.25));
    const spot = new THREE.DirectionalLight('#fef9c3', 1.75);
    spot.position.set(2, 9, 3);
    this.scene.add(spot);
    const rim = new THREE.DirectionalLight('#f472b6', 0.65);
    rim.position.set(-4, 4, -5);
    this.scene.add(rim);

    // 1. 360° Neon Candy Boxing Arena
    this.envBuild = buildBoxingEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.signageMesh);

    // Beat-pulsing ring flush on the canvas (bold contrast against bright ring mat)
    this.beatRingGeo = new THREE.RingGeometry(1.16, 1.36, 32);
    this.beatRingGeo.rotateX(-Math.PI / 2);
    this.beatRingMat = new THREE.MeshBasicMaterial({
      color: '#0284c7',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.beatRingMesh = new THREE.Mesh(this.beatRingGeo, this.beatRingMat);
    this.beatRingMesh.position.set(0, 0.075, 0);
    this.scene.add(this.beatRingMesh);

    // 2. Per-boxer materials & geometry (supports clean translucent hero POV!)
    const mkBodyMat = () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.04 });
    const mkLimbMat = () =>
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    const mkEyeMat = () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 });

    this.fighterBodyMats = [mkBodyMat(), mkBodyMat()];
    this.fighterLimbMats = [mkLimbMat(), mkLimbMat()];
    this.fighterEyeMats = [mkEyeMat(), mkEyeMat()];
    this.fighterDepthMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });

    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
    const extGeo = new THREE.SphereGeometry(1, 12, 10);
    const eyeGeo = createSharedEyeballGeometry();

    this.fighterMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.fighterBodyMats[0]),
      new THREE.Mesh(charCache.getGeometry('burger'), this.fighterBodyMats[1]),
    ];
    this.fighterDepthMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.fighterDepthMat),
      new THREE.Mesh(charCache.getGeometry('burger'), this.fighterDepthMat),
    ];
    this.fighterDepthMeshes[0].renderOrder = 4;
    this.fighterDepthMeshes[1].renderOrder = 4;
    this.fighterDepthMeshes[0].visible = false;
    this.fighterDepthMeshes[1].visible = false;

    this.fighterLimbs = [
      new THREE.InstancedMesh(limbGeo, this.fighterLimbMats[0], 8),
      new THREE.InstancedMesh(limbGeo, this.fighterLimbMats[1], 8),
    ];
    this.fighterExtremities = [
      new THREE.InstancedMesh(extGeo, this.fighterLimbMats[0], 4),
      new THREE.InstancedMesh(extGeo, this.fighterLimbMats[1], 4),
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
        this.fighterDepthMeshes[i]!,
        this.fighterMeshes[i]!,
        this.fighterLimbs[i]!,
        this.fighterExtremities[i]!,
        this.fighterEyes[i]!,
      );
    }

    // 4 solid Blender boxing_glove.glb mitts!
    this.gloveMats = [
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.12,
        emissive: '#000000',
        emissiveIntensity: 0.65,
      }),
      new THREE.MeshStandardMaterial({
        color: '#fb7185',
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.12,
        emissive: '#000000',
        emissiveIntensity: 0.65,
      }),
    ];
    this.gloveGeo = new THREE.SphereGeometry(0.115, 12, 10);
    this.gloveMeshes = [
      new THREE.Mesh(this.gloveGeo, this.gloveMats[0]),
      new THREE.Mesh(this.gloveGeo, this.gloveMats[0]),
      new THREE.Mesh(this.gloveGeo, this.gloveMats[1]),
      new THREE.Mesh(this.gloveGeo, this.gloveMats[1]),
    ];
    this.gloveMeshes.forEach((gm) => {
      gm.renderOrder = 6;
    });
    this.scene.add(...this.gloveMeshes);

    void loadSingleGlbGeometry('/assets/boxing_glove.glb').then((g) => {
      if (!g) return;
      const old = this.gloveGeo;
      this.gloveGeo = g;
      for (const gm of this.gloveMeshes) gm.geometry = g;
      old.dispose();
    });

    this.crownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.crownMesh.visible = false;
    this.scene.add(this.crownMesh);

    // 3. 360° Cheering Arena Crowd (4 food types = 4 DC)
    this.npcFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.04 });
    const byChar = new Map<CharacterId, number[]>();
    CROWD_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.npcFoodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      for (let i = 0; i < 2; i++) {
        if (this.boxerCharIds[i] === cid) {
          this.fighterMeshes[i]!.geometry = geo;
          this.fighterDepthMeshes[i]!.geometry = geo;
        }
      }
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const npcLimbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.npcLimbs = new THREE.InstancedMesh(limbGeo, npcLimbMat, CROWD_NPCS.length * 8);
    this.npcLimbs.frustumCulled = false;
    this.npcExtremities = new THREE.InstancedMesh(extGeo, npcLimbMat, CROWD_NPCS.length * 4);
    this.npcExtremities.frustumCulled = false;
    this.npcEyes = new THREE.InstancedMesh(eyeGeo, mkEyeMat(), CROWD_NPCS.length * 2);
    this.npcEyes.frustumCulled = false;
    this.scene.add(this.npcLimbs, this.npcExtremities, this.npcEyes);

    // 4. Punch impact spark burst
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#facc15', '#ffffff', '#f43f5e', '#38bdf8'].map((hex) => new THREE.Color(hex));
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const c = pal[i % pal.length]!;
      pCols[i * 3] = c.r;
      pCols[i * 3 + 1] = c.g;
      pCols[i * 3 + 2] = c.b;
      this.particles.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerPunchSparks(defenderIdx: 0 | 1, heavy: boolean): void {
    this.shakeTimer = heavy ? 0.22 : 0.12;
    if (heavy) this.cheerTimer = 1.6;
    const z = defenderIdx === 0 ? 0.72 : -0.72;
    const x = this.smoothDodgeX[defenderIdx];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = (heavy ? 2.6 : 1.6) + Math.random() * 2.8;
      p.x = x + (Math.random() - 0.5) * 0.25;
      p.y = 0.85;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.6 + Math.random() * 2.5;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.36 + Math.random() * 0.36;
    }
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    this.cameraP1.aspect = w / Math.max(1, h);
    this.cameraP1.updateProjectionMatrix();
    this.cameraOrbit.aspect = w / Math.max(1, h);
    this.cameraOrbit.updateProjectionMatrix();
  }

  private setBoxerGhostMode(idx: 0 | 1, translucent: boolean, crownIdx: number | null): void {
    const opacity = translucent ? 0.25 : 1.0;
    const depthWrite = !translucent;
    const order = translucent ? 5 : 0;

    for (const mat of [this.fighterBodyMats[idx], this.fighterLimbMats[idx], this.fighterEyeMats[idx]]) {
      mat.transparent = translucent;
      mat.opacity = opacity;
      mat.depthWrite = depthWrite;
      mat.needsUpdate = true;
    }
    // Keep hero body cleanly translucent without occluding their own solid boxing gloves!
    this.fighterDepthMeshes[idx].visible = false;
    this.fighterMeshes[idx].renderOrder = order;
    this.fighterLimbs[idx].renderOrder = order;
    this.fighterExtremities[idx].renderOrder = order;
    this.fighterEyes[idx].renderOrder = order;
    this.fighterEyes[idx].visible = !translucent;

    if (crownIdx === idx) {
      this.crownMesh.visible = !translucent;
    }
  }

  private writeBoxerShared(idx: 0 | 1, pose: CharacterFrameOutput): void {
    const limbs = this.fighterLimbs[idx];
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      limbs.setMatrixAt(i, this.tmpMat);
    }
    const exts = this.fighterExtremities[idx];
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      exts.setMatrixAt(i, this.tmpMat);
    }
    const eyes = this.fighterEyes[idx];
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    eyes.setMatrixAt(0, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    eyes.setMatrixAt(1, this.tmpMat);
    limbs.instanceMatrix.needsUpdate = true;
    exts.instanceMatrix.needsUpdate = true;
    eyes.instanceMatrix.needsUpdate = true;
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

  public update(snap: BoxingSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    // Beat pulse visual feedback (0 HUD clutter!)
    const pulse = Math.pow(Math.max(0, 1 - snap.beatPhase), 3);
    const beatScale = 1 + pulse * (snap.rushActive ? 0.14 : 0.08);
    this.beatRingMesh.scale.setScalar(beatScale);
    this.beatRingMat.color.copy(snap.rushActive ? this.beatRushCol : this.beatBaseCol);
    this.beatRingMat.opacity = 0.42 + pulse * (snap.rushActive ? 0.52 : 0.48);
    this.envBuild.emissiveMat.color
      .copy(snap.rushActive ? this.rushEmissive : this.baseEmissive)
      .multiplyScalar(0.75 + pulse * 0.48);

    let crownIdx: number | null = null;

    for (let idx = 0 as 0 | 1; idx < 2; idx = (idx + 1) as 0 | 1) {
      const b = snap.boxers[idx]!;
      if (b.characterId !== this.boxerCharIds[idx]) {
        this.boxerCharIds[idx] = b.characterId;
        const g = this.charCache.getGeometry(b.characterId);
        this.fighterMeshes[idx]!.geometry = g;
        this.fighterDepthMeshes[idx]!.geometry = g;
      }

      const gMat = this.gloveMats[idx]!;
      gMat.color.set(getThemeColorById(b.themeColor).hex);
      if (b.rushTimer > 0) {
        const rushPulse = 0.6 + Math.sin(this.clock * 18) * 0.35;
        this.gloveEmissiveColors[idx]!.copy(this.gloveRushCol);
        gMat.emissive.copy(this.gloveEmissiveColors[idx]!);
        gMat.emissiveIntensity = rushPulse;
      } else if (b.telegraphTimer > 0) {
        gMat.emissive.copy(this.gloveTelegraphCol);
        gMat.emissiveIntensity = 0.65 + Math.sin(this.clock * 22) * 0.3;
      } else {
        gMat.emissive.copy(this.blackCol);
        gMat.emissiveIntensity = 0;
      }

      if (this.leaderPlayerId && b.playerId === this.leaderPlayerId) crownIdx = idx;

      let react: CharacterReaction = 'boxing_guard';
      let rTime = this.clock;
      if (snap.isGameFinished && snap.winnerPlayerId === b.playerId) {
        react = 'strike';
      } else if (b.knockedDown) {
        react = 'chambara_fall';
      } else if (b.hitTimer > 0) {
        react = 'boxing_hit';
      } else if (b.punchTimer > 0) {
        react = b.punchKind === 'jab_left' ? 'boxing_punch_l' : 'boxing_punch_r';
        rTime = 0.34 - b.punchTimer;
      }

      // Boxer 0 at z=+0.78 facing -Z (yaw=PI); Boxer 1 at z=-0.78 facing +Z (yaw=0)
      const fwdZ = idx === 0 ? -1 : 1;
      const rightX = idx === 0 ? 1 : -1;
      const baseZ = idx === 0 ? 0.78 : -0.78;
      const faceYaw = idx === 0 ? Math.PI : 0;

      const targetDodgeX = b.dodgeTimer > 0 ? b.dodgeDir * rightX * 0.56 : 0;
      this.smoothDodgeX[idx] = THREE.MathUtils.lerp(this.smoothDodgeX[idx]!, targetDodgeX, Math.min(1, dt * 14));
      this.smoothGuard[idx] = THREE.MathUtils.lerp(this.smoothGuard[idx]!, b.guarding ? 1 : 0, Math.min(1, dt * 16));

      const recoilZ = b.hitTimer > 0 ? -fwdZ * 0.22 : 0;
      const kdDrop = b.knockedDown ? -0.32 : 0;
      const pose = this.boxerPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: b.characterId,
          rootX: this.smoothDodgeX[idx]!,
          rootY: 0.06 + kdDrop + pulse * 0.015,
          rootZ: baseZ + recoilZ,
          baseYaw: faceYaw,
          reaction: react,
          reactionTime: rTime,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: idx * 2.2,
        },
        pose,
      );

      this.fighterMeshes[idx]!.position.copy(pose.bodyPos);
      this.fighterMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.fighterMeshes[idx]!.scale.copy(pose.bodyScale);
      this.fighterDepthMeshes[idx]!.position.copy(pose.bodyPos);
      this.fighterDepthMeshes[idx]!.quaternion.copy(pose.bodyQuat);
      this.fighterDepthMeshes[idx]!.scale.copy(pose.bodyScale);

      // Attach solid Blender boxing gloves clearly flanking shoulders so BOTH gloves read crisply in behind-the-back POV!
      const glL = this.gloveMeshes[idx * 2]!;
      const glR = this.gloveMeshes[idx * 2 + 1]!;
      const punchPhase = b.punchTimer > 0 ? Math.sin((1 - b.punchTimer / 0.34) * Math.PI) : 0;
      const gBlend = this.smoothGuard[idx]!;
      const gloveScale = b.rushTimer > 0 ? 1.12 + pulse * 0.06 : 1.0;

      glL.position.copy(pose.extremities[0]!.pos);
      glR.position.copy(pose.extremities[1]!.pos);
      glL.position.x -= rightX * 0.14;
      glR.position.x += rightX * 0.14;
      glL.position.y += 0.12;
      glR.position.y += 0.12;
      glL.position.z += fwdZ * 0.08;
      glR.position.z += fwdZ * 0.08;
      glL.scale.setScalar(gloveScale);
      glR.scale.setScalar(gloveScale);

      // Peek-a-boo guard raises both gloves tight in front of face
      if (gBlend > 0.01) {
        glL.position.x += rightX * 0.10 * gBlend;
        glL.position.y += 0.18 * gBlend;
        glL.position.z += fwdZ * 0.16 * gBlend;
        glR.position.x -= rightX * 0.10 * gBlend;
        glR.position.y += 0.18 * gBlend;
        glR.position.z += fwdZ * 0.16 * gBlend;
      }

      // Telegraph wind-up pulls the active glove back clearly
      if (b.telegraphTimer > 0 && b.telegraphKind) {
        const pull = 0.28;
        if (b.telegraphKind === 'jab_left') {
          glL.position.z -= fwdZ * pull;
          glL.position.y += 0.1;
        } else if (b.telegraphKind === 'hook_right') {
          glR.position.x += rightX * 0.28;
          glR.position.z -= fwdZ * 0.18;
        } else if (b.telegraphKind === 'uppercut') {
          glR.position.y -= 0.22;
          glR.position.z -= fwdZ * 0.2;
        }
      }

      // Expressive punch trajectories along Z
      if (b.punchKind === 'jab_left' && punchPhase > 0) {
        glL.position.z += fwdZ * punchPhase * 0.56;
        glL.position.y += punchPhase * 0.08;
      } else if (b.punchKind === 'hook_right' && punchPhase > 0) {
        glR.position.z += fwdZ * punchPhase * 0.48;
        glR.position.x += rightX * Math.sin(punchPhase * Math.PI) * 0.34;
        glR.position.y += punchPhase * 0.06;
      } else if (b.punchKind === 'uppercut' && punchPhase > 0) {
        glR.position.z += fwdZ * punchPhase * 0.42;
        glR.position.y += (punchPhase - 0.15) * 0.46;
      }

      // Stretch punching/guarding forearms cleanly into the glove cuffs & hide bare black mittens
      pose.segments[1]!.end.copy(glL.position);
      pose.segments[3]!.end.copy(glR.position);
      pose.extremities[0]!.scale.set(0.0001, 0.0001, 0.0001);
      pose.extremities[1]!.scale.set(0.0001, 0.0001, 0.0001);

      glL.rotation.set(0, faceYaw, 0);
      glR.rotation.set(0, faceYaw, 0);

      this.writeBoxerShared(idx, pose);
    }

    // 3D Golden Crown on leader (hidden automatically in translucent own-hero pass)
    this.crownMesh.visible = crownIdx !== null;
    if (crownIdx !== null) {
      const b = snap.boxers[crownIdx]!;
      const pose = this.boxerPoses[crownIdx]!;
      const anchor = getCharacterAnchor(b.characterId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * pose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(pose.bodyQuat);
      this.crownMesh.position.copy(pose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.crownMesh.quaternion.copy(pose.bodyQuat).multiply(this.tmpQuat);
    }

    // Cheering Arena Crowd (bounces with the beat!)
    const excited = this.cheerTimer > 0 || snap.rushActive || snap.phase !== 'fighting';
    CROWD_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y + pulse * (excited ? 0.08 : 0.03),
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

    // Sparks
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 6.5 * dt;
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
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.clock * 68) * 0.1 * (this.shakeTimer / 0.22) : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.clock * 58) * 0.07 * (this.shakeTimer / 0.22) : 0;
    const isBracket =
      snap.phase === 'bracket_intro' ||
      snap.phase === 'bracket_between' ||
      (snap.phase === 'game_over' && Boolean(snap.tournament));
    const isSplitScreen = !isBracket && !snap.boxers[0].isAi && !snap.boxers[1].isAi;
    const lr = Math.min(1, dt * 8.5);

    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);

    if (isBracket) {
      this.setBoxerGhostMode(0, false, crownIdx);
      this.setBoxerGhostMode(1, false, crownIdx);
      const ang = this.clock * 0.24;
      this.cameraOrbit.aspect = w / h;
      this.cameraOrbit.updateProjectionMatrix();
      this.cameraOrbit.position.set(Math.sin(ang) * 5.6, 2.55, Math.cos(ang) * 5.6);
      this.cameraOrbit.lookAt(0, 0.85, 0);
      this.renderer.render(this.scene, this.cameraOrbit);
    } else if (isSplitScreen) {
      const halfW = Math.floor(w / 2);
      const rightW = w - halfW;
      this.cameraP1.aspect = halfW / h;
      this.cameraP1.updateProjectionMatrix();
      this.cameraP2.aspect = rightW / h;
      this.cameraP2.updateProjectionMatrix();

      this.tmpVec.set(this.smoothDodgeX[0] * 0.45 + 0.06 + shakeX, 1.38 + shakeY, 2.38);
      this.camP1Pos.lerp(this.tmpVec, lr);
      this.camP1Look.lerp(this.tmpPos.set(this.smoothDodgeX[1] * 0.22, 0.80, -0.85), lr);
      this.cameraP1.position.copy(this.camP1Pos);
      this.cameraP1.lookAt(this.camP1Look);

      this.tmpVec.set(this.smoothDodgeX[1] * 0.45 - 0.06 - shakeX, 1.38 + shakeY, -2.38);
      this.camP2Pos.lerp(this.tmpVec, lr);
      this.camP2Look.lerp(this.tmpPos.set(this.smoothDodgeX[0] * 0.22, 0.80, 0.85), lr);
      this.cameraP2.position.copy(this.camP2Pos);
      this.cameraP2.lookAt(this.camP2Look);

      this.renderer.setScissorTest(true);
      this.setBoxerGhostMode(0, true, crownIdx);
      this.setBoxerGhostMode(1, false, crownIdx);
      this.renderer.setViewport(0, 0, halfW, h);
      this.renderer.setScissor(0, 0, halfW, h);
      this.renderer.render(this.scene, this.cameraP1);

      this.setBoxerGhostMode(0, false, crownIdx);
      this.setBoxerGhostMode(1, true, crownIdx);
      this.renderer.setViewport(halfW, 0, rightW, h);
      this.renderer.setScissor(halfW, 0, rightW, h);
      this.renderer.render(this.scene, this.cameraP2);

      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
    } else {
      this.setBoxerGhostMode(0, true, crownIdx);
      this.setBoxerGhostMode(1, false, crownIdx);
      this.cameraP1.aspect = w / h;
      this.cameraP1.updateProjectionMatrix();
      this.tmpVec.set(this.smoothDodgeX[0] * 0.45 + 0.06 + shakeX, 1.38 + shakeY, 2.38);
      this.camP1Pos.lerp(this.tmpVec, lr);
      this.camP1Look.lerp(this.tmpPos.set(this.smoothDodgeX[1] * 0.22, 0.80, -0.85), lr);
      this.cameraP1.position.copy(this.camP1Pos);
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
    this.beatRingGeo.dispose();
    this.beatRingMat.dispose();
    this.gloveGeo.dispose();
    this.gloveMats.forEach((m) => m.dispose());
    this.fighterBodyMats.forEach((m) => m.dispose());
    this.fighterLimbMats.forEach((m) => m.dispose());
    this.fighterEyeMats.forEach((m) => m.dispose());
    this.fighterDepthMat.dispose();
    this.fighterLimbs[0].geometry.dispose();
    this.fighterExtremities[0].geometry.dispose();
    this.fighterEyes[0].geometry.dispose();
    this.npcFoodMat.dispose();
    (this.npcLimbs.material as THREE.Material).dispose();
    (this.npcEyes.material as THREE.Material).dispose();
    this.crownMesh.geometry.dispose();
    (this.crownMesh.material as THREE.Material).dispose();
    this.particlesPoints.geometry.dispose();
    (this.particlesPoints.material as THREE.Material).dispose();
    this.renderer.setScissorTest(false);
  }
}
