import * as THREE from 'three';
import {
  CHAMBARA_CONSTANTS,
  type ChambaraSnapshot,
  isBracketPhase,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { buildChambaraEnvironment, CHAMBARA_SPECTATOR_SPOTS } from './chambaraEnvironment.js';
import { CharacterAssetCache, loadSingleGlbGeometry } from './characterAssets.js';
import {
  CharacterPoseSolver,
  createFoodBodyGeometry,
  type CharacterFrameOutput,
  type CharacterReaction,
} from './characters.js';
import {
  CharacterParts,
  ContactShadows,
  CrowdBodies,
  RenderStats,
  createCrown,
  createDepthPrepassMaterial,
  createPartGeometries,
  placeCrown,
  setGhostMode,
  stepBurst,
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

const NPC_COUNT = CHAMBARA_SPECTATOR_SPOTS.length; // 22 spectators across 4 stands & 2 piers
const PARTICLE_COUNT = 96;
const TRAIL_SAMPLES = 14;

interface SmoothSwordState {
  yaw: number;
  pitch: number;
  roll: number;
  guardRoll: number;
  guardBlend: number;
  stunBlend: number;
  prevTip: THREE.Vector3;
  hasPrevTip: boolean;
  hiltHistory: THREE.Vector3[];
  tipHistory: THREE.Vector3[];
}

function createSwordTrailMesh(): {
  mesh: THREE.Mesh;
  positions: Float32Array;
  colors: Float32Array;
  mat: THREE.MeshBasicMaterial;
} {
  const segs = TRAIL_SAMPLES - 1;
  const positions = new Float32Array(segs * 6 * 3);
  const colors = new Float32Array(segs * 6 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    vertexColors: true,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  return { mesh, positions, colors, mat };
}

/**
 * Stylized 3D Chambara Swordplay scene set in the "Sunset Pagoda Floating Arena".
 * - Directly-behind translucent own-fighter POV (1P & local 2P Split-Screen) giving max focus to the solid 3D katana!
 * - True continuous 1:1 free-motion 3D sword orientation & hilt placement + live arm-to-hilt tracking + swing ribbon trail.
 * - Dynamic concentric shrinking rings + Crimson Torii & South Sakura Pavilion (< 34 DC per pass).
 */
export class ChambaraScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private cameraP1: THREE.PerspectiveCamera;
  private cameraP2: THREE.PerspectiveCamera;
  private cameraOrbit: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildChambaraEnvironment>;
  private toriiMesh: THREE.Mesh;

  // Separate per-fighter materials so each split-screen half makes ONLY its own fighter translucent!
  private fighterBodyMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private fighterDepthMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterMeshes: [THREE.Mesh, THREE.Mesh];
  private fighterParts: [CharacterParts, CharacterParts];
  private fighterCharIds: [CharacterId, CharacterId] = ['pizza', 'onigiri'];

  private swordMeshes: [THREE.Mesh, THREE.Mesh];
  private swordMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private trails: [ReturnType<typeof createSwordTrailMesh>, ReturnType<typeof createSwordTrailMesh>];
  private swordStates: [SmoothSwordState, SmoothSwordState];
  private crownMesh: THREE.Mesh;
  private leaderPlayerId: string | null = null;

  private npcFoodMat: THREE.MeshStandardMaterial;
  private crowd: CrowdBodies;
  private npcParts: CharacterParts;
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

  private readonly stats: RenderStats;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpBaseQuat = new THREE.Quaternion();
  private readonly tmpLocalQuat = new THREE.Quaternion();
  private readonly tmpBraceOffset = new THREE.Vector3();
  private readonly tmpColorAirTip = new THREE.Color('#e2e8f0');
  private readonly tmpColorAirHilt = new THREE.Color('#94a3b8');

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.fighterPoses = [this.poseSolver.createOutput(), this.poseSolver.createOutput()];
    this.npcPoses = CHAMBARA_SPECTATOR_SPOTS.map(() => this.poseSolver.createOutput());

    const makeSwordState = (): SmoothSwordState => ({
      yaw: 0,
      pitch: 0,
      roll: 0,
      guardRoll: 0,
      guardBlend: 0,
      stunBlend: 0,
      prevTip: new THREE.Vector3(),
      hasPrevTip: false,
      hiltHistory: Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
      tipHistory: Array.from({ length: TRAIL_SAMPLES }, () => new THREE.Vector3()),
    });
    this.swordStates = [makeSwordState(), makeSwordState()];

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.scene.fog = new THREE.Fog('#fdba74', 20, 56);
    addSky(this.scene, '#e8590c');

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
    const geometries = createPartGeometries();

    this.fighterBodyMats = [
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 }),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 }),
    ];

    const fighterDepthMat = createDepthPrepassMaterial();
    this.fighterDepthMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), fighterDepthMat),
      new THREE.Mesh(charCache.getGeometry('onigiri'), fighterDepthMat),
    ];
    this.fighterMeshes = [
      new THREE.Mesh(charCache.getGeometry('pizza'), this.fighterBodyMats[0]),
      new THREE.Mesh(charCache.getGeometry('onigiri'), this.fighterBodyMats[1]),
    ];
    const addParts = (i: 0 | 1): CharacterParts => {
      this.fighterDepthMeshes[i].renderOrder = 4;
      this.fighterDepthMeshes[i].visible = false;
      this.scene.add(this.fighterDepthMeshes[i], this.fighterMeshes[i]);
      return new CharacterParts(this.scene, 1, { geometries, shadows: this.shadows });
    };
    this.fighterParts = [addParts(0), addParts(1)];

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

    // Subtle whitish-gray air-movement swing ribbons
    this.trails = [createSwordTrailMesh(), createSwordTrailMesh()];
    this.scene.add(this.trails[0].mesh, this.trails[1].mesh);

    this.crownMesh = createCrown(this.scene);

    // 4. Cheering stand & pier food NPCs (lightweight low-poly bodies & limbs in 6 InstancedMeshes!)
    this.npcFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.crowd = new CrowdBodies(
      this.scene,
      CHAMBARA_SPECTATOR_SPOTS.map((n) => n.characterId),
      this.npcFoodMat,
      createFoodBodyGeometry,
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.fighterCharIds[0] === cid) {
        this.fighterDepthMeshes[0].geometry = geo;
        this.fighterMeshes[0].geometry = geo;
      }
      if (this.fighterCharIds[1] === cid) {
        this.fighterDepthMeshes[1].geometry = geo;
        this.fighterMeshes[1].geometry = geo;
      }
    });

    this.npcParts = new CharacterParts(this.scene, NPC_COUNT, {
      shadows: this.shadows,
      geometries: createPartGeometries(6, 7, 6, geometries.eye),
    });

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
      new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, opacity: 0.78 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  /** Makes the camera's own fighter semi-transparent ghost so the solid 3D sword & rival stay crystal clear! */
  private setFighterGhostMode(idx: 0 | 1, translucent: boolean, crownTargetIdx: number | null): void {
    this.fighterDepthMeshes[idx].visible = translucent;
    setGhostMode(this.fighterMeshes[idx], this.fighterParts[idx], translucent, 0.24);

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

    this.cheerTimer = Math.max(this.cheerTimer, kind === 'splash' ? 1.8 : 0.95);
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

  private updateTrailRibbon(
    idx: 0 | 1,
    hiltWorld: THREE.Vector3,
    tipWorld: THREE.Vector3,
    dt: number,
    slashPulse: number,
  ): void {
    const st = this.swordStates[idx];
    const trail = this.trails[idx];

    const speed = st.hasPrevTip ? tipWorld.distanceTo(st.prevTip) / Math.max(0.008, dt) : 0;
    st.prevTip.copy(tipWorld);
    st.hasPrevTip = true;

    for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
      st.hiltHistory[i]!.copy(st.hiltHistory[i - 1]!);
      st.tipHistory[i]!.copy(st.tipHistory[i - 1]!);
    }
    st.hiltHistory[0]!.copy(hiltWorld);
    st.tipHistory[0]!.copy(tipWorld);

    const show = slashPulse > 0 || speed > 2.2;
    trail.mesh.visible = show;
    if (!show) return;

    const pos = trail.positions;
    const col = trail.colors;
    const segs = TRAIL_SAMPLES - 1;
    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const h0 = st.hiltHistory[i]!;
      const t0 = st.tipHistory[i]!;
      const h1 = st.hiltHistory[i + 1]!;
      const t1 = st.tipHistory[i + 1]!;

      const fade0 = Math.pow(1 - i / segs, 1.8);
      const fade1 = Math.pow(1 - (i + 1) / segs, 1.8);

      const h0r = this.tmpColorAirHilt.r * fade0;
      const h0g = this.tmpColorAirHilt.g * fade0;
      const h0b = this.tmpColorAirHilt.b * fade0;
      const h1r = this.tmpColorAirHilt.r * fade1;
      const h1g = this.tmpColorAirHilt.g * fade1;
      const h1b = this.tmpColorAirHilt.b * fade1;

      const t0r = this.tmpColorAirTip.r * fade0;
      const t0g = this.tmpColorAirTip.g * fade0;
      const t0b = this.tmpColorAirTip.b * fade0;
      const t1r = this.tmpColorAirTip.r * fade1;
      const t1g = this.tmpColorAirTip.g * fade1;
      const t1b = this.tmpColorAirTip.b * fade1;

      pos[ptr] = h0.x; col[ptr] = h0r; ptr++;
      pos[ptr] = h0.y; col[ptr] = h0g; ptr++;
      pos[ptr] = h0.z; col[ptr] = h0b; ptr++;

      pos[ptr] = t0.x; col[ptr] = t0r; ptr++;
      pos[ptr] = t0.y; col[ptr] = t0g; ptr++;
      pos[ptr] = t0.z; col[ptr] = t0b; ptr++;

      pos[ptr] = t1.x; col[ptr] = t1r; ptr++;
      pos[ptr] = t1.y; col[ptr] = t1g; ptr++;
      pos[ptr] = t1.z; col[ptr] = t1b; ptr++;

      pos[ptr] = h0.x; col[ptr] = h0r; ptr++;
      pos[ptr] = h0.y; col[ptr] = h0g; ptr++;
      pos[ptr] = h0.z; col[ptr] = h0b; ptr++;

      pos[ptr] = t1.x; col[ptr] = t1r; ptr++;
      pos[ptr] = t1.y; col[ptr] = t1g; ptr++;
      pos[ptr] = t1.z; col[ptr] = t1b; ptr++;

      pos[ptr] = h1.x; col[ptr] = h1r; ptr++;
      pos[ptr] = h1.y; col[ptr] = h1g; ptr++;
      pos[ptr] = h1.z; col[ptr] = h1b; ptr++;
    }
    trail.mesh.geometry.attributes['position']!.needsUpdate = true;
    trail.mesh.geometry.attributes['color']!.needsUpdate = true;
    trail.mat.opacity =
      slashPulse > 0
        ? Math.min(0.32, 0.10 + slashPulse * 0.22)
        : Math.min(0.15, 0.04 + speed * 0.015);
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
        const geo = this.charCache.getGeometry(f.characterId);
        this.fighterDepthMeshes[idx]!.geometry = geo;
        this.fighterMeshes[idx]!.geometry = geo;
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
      const targetGuardRoll = Math.PI / 2 - f.guardBladeAngleRad;
      st.guardRoll += (targetGuardRoll - st.guardRoll) * (1 - Math.exp(-20 * dt));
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
      } else if (f.slashTimer > 0) {
        reaction = 'chambara_slash';
        reactTime = CHAMBARA_CONSTANTS.SLASH_DURATION_S - f.slashTimer;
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

      // 1. Base continuous 1:1 live sword orientation & hilt position
      this.tmpBaseQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), faceYaw);
      let hiltX = Math.sin(st.yaw) * 0.44;
      let hiltY = 0.72 + Math.sin(st.pitch) * 0.34;
      let hiltZ = 0.54 + Math.cos(st.yaw) * 0.12;
      let lx = 0.38 - st.pitch * 0.92;
      let ly = -st.yaw * 0.95;
      let lz = -st.roll * 0.98;

      // 2. Bold Guard Stance blend (fixes horizontal/vertical/diag blade lock for BOTH IMU & Touch!)
      if (st.guardBlend > 0.001) {
        const gHiltX = -Math.sin(st.guardRoll) * 0.40;
        const gHiltY = 0.56 + Math.abs(Math.sin(st.guardRoll)) * 0.44;
        const gHiltZ = 0.68;
        const gLx = 0.14;
        const gLy = -st.yaw * 0.25;
        const gLz = -st.guardRoll;
        const gb = st.guardBlend;
        hiltX = hiltX * (1 - gb) + gHiltX * gb;
        hiltY = hiltY * (1 - gb) + gHiltY * gb;
        hiltZ = hiltZ * (1 - gb) + gHiltZ * gb;
        lx = lx * (1 - gb) + gLx * gb;
        ly = ly * (1 - gb) + gLy * gb;
        lz = lz * (1 - gb) + gLz * gb;
      }

      // 3. Unmistakable Full Kinetic Swing Arc (ALWAYS active when slashing, even with live phone stream!)
      let slashPulse = 0;
      if (f.slashTimer > 0) {
        const u = Math.max(0, Math.min(1, 1 - f.slashTimer / CHAMBARA_CONSTANTS.SLASH_DURATION_S));
        const arcT = 1 - Math.pow(1 - u, 2.4);
        const slashWeight = Math.pow(Math.sin(u * Math.PI), 0.5);
        slashPulse = Math.sin(u * Math.PI);

        let sHiltX = st.yaw * 0.18;
        let sHiltY = 0.80;
        let sHiltZ = 0.66 + slashPulse * 0.24;
        let sLx = 0.35;
        let sLy = -st.yaw * 0.18;
        let sLz = 0;

        switch (f.slashDir) {
          case 'down':
            sHiltY = 1.24 - arcT * 0.72;
            sHiltZ = 0.56 + Math.sin(u * Math.PI) * 0.34;
            sLx = -0.78 + arcT * 2.55;
            sLz = 0;
            break;
          case 'up':
            sHiltY = 0.44 + arcT * 0.84;
            sHiltZ = 0.58 + Math.sin(u * Math.PI) * 0.34;
            sLx = 1.65 - arcT * 2.45;
            sLz = 0;
            break;
          case 'left':
            sHiltX += 0.52 - arcT * 1.04;
            sHiltY = 0.82;
            sHiltZ = 0.60 + Math.sin(u * Math.PI) * 0.28;
            sLx = 1.15;
            sLy += 1.18 - arcT * 2.36;
            sLz = -1.42;
            break;
          case 'right':
            sHiltX += -0.52 + arcT * 1.04;
            sHiltY = 0.82;
            sHiltZ = 0.60 + Math.sin(u * Math.PI) * 0.28;
            sLx = 1.15;
            sLy += -1.18 + arcT * 2.36;
            sLz = 1.42;
            break;
          case 'diag_dl':
            sHiltX += 0.46 - arcT * 0.92;
            sHiltY = 1.16 - arcT * 0.66;
            sHiltZ = 0.58 + Math.sin(u * Math.PI) * 0.30;
            sLx = -0.32 + arcT * 1.85;
            sLy += 0.78 - arcT * 1.56;
            sLz = -0.85;
            break;
          case 'diag_dr':
            sHiltX += -0.46 + arcT * 0.92;
            sHiltY = 1.16 - arcT * 0.66;
            sHiltZ = 0.58 + Math.sin(u * Math.PI) * 0.30;
            sLx = -0.32 + arcT * 1.85;
            sLy += -0.78 + arcT * 1.56;
            sLz = 0.85;
            break;
          case 'thrust':
            sHiltY = 0.78;
            sHiltZ = 0.48 + arcT * 0.58;
            sLx = 1.48;
            sLz = 0;
            break;
          default:
            sHiltX += -0.48 + arcT * 0.96;
            sHiltZ = 0.62 + Math.sin(u * Math.PI) * 0.26;
            sLx = 1.10;
            sLy += -1.05 + arcT * 2.1;
            sLz = 1.25;
            break;
        }

        hiltX = hiltX * (1 - slashWeight) + sHiltX * slashWeight;
        hiltY = hiltY * (1 - slashWeight) + sHiltY * slashWeight;
        hiltZ = hiltZ * (1 - slashWeight) + sHiltZ * slashWeight;
        lx = lx * (1 - slashWeight) + sLx * slashWeight;
        ly = ly * (1 - slashWeight) + sLy * slashWeight;
        lz = lz * (1 - slashWeight) + sLz * slashWeight;
      }

      this.tmpVec.set(hiltX, hiltY, hiltZ).applyQuaternion(this.tmpBaseQuat);
      const sword = this.swordMeshes[idx]!;
      sword.position.set(this.tmpVec.x, 0.05 + f.fallY + this.tmpVec.y, worldZ + this.tmpVec.z);

      // Off-balance stun stagger blends smoothly into open vulnerable droop
      lx -= st.stunBlend * 0.72;
      lz += st.stunBlend * (0.85 + Math.sin(this.clock * 14) * 0.22);

      this.tmpLocalQuat.setFromEuler(this.tmpEuler.set(lx, ly, lz, 'YXZ'));
      sword.quaternion.copy(this.tmpBaseQuat).multiply(this.tmpLocalQuat);

      // Keep solid foam katana crisp with zero neon glow on guard or slash
      this.swordMats[idx]!.emissiveIntensity = 0;

      // Attach fighter's right forearm & hand directly to the live 3D sword hilt!
      if (pose.segments[3]) {
        pose.segments[3].end.copy(sword.position);
      }
      if (pose.extremities[1]) {
        pose.extremities[1].pos.copy(sword.position);
      }

      // Two-handed Guard Brace: bring left forearm & hand onto the blade crossguard!
      if (st.guardBlend > 0.05) {
        this.tmpBraceOffset.set(0, 0.24, 0).applyQuaternion(sword.quaternion).add(sword.position);
        if (pose.segments[1]) {
          pose.segments[1].end.lerp(this.tmpBraceOffset, st.guardBlend);
        }
        if (pose.extremities[0]) {
          pose.extremities[0].pos.lerp(this.tmpBraceOffset, st.guardBlend);
        }
      }

      const depthMesh = this.fighterDepthMeshes[idx]!;
      depthMesh.position.copy(pose.bodyPos);
      depthMesh.quaternion.copy(pose.bodyQuat);
      depthMesh.scale.copy(pose.bodyScale);
      const bodyMesh = this.fighterMeshes[idx]!;
      bodyMesh.position.copy(pose.bodyPos);
      bodyMesh.quaternion.copy(pose.bodyQuat);
      bodyMesh.scale.copy(pose.bodyScale);
      this.fighterParts[idx].write(0, pose);
      this.fighterParts[idx].commit();

      // Update subtle whitish-gray air-movement swing ribbon trail!
      this.tmpTip.set(0, 0.98, 0).applyQuaternion(sword.quaternion).add(sword.position);
      this.updateTrailRibbon(idx, sword.position, this.tmpTip, dt, slashPulse);
    }

    // 3D Golden Crown on #1 Party Champion
    this.crownMesh.visible = crownTargetIdx !== null;
    if (crownTargetIdx !== null) {
      const f = snap.fighters[crownTargetIdx]!;
      const pose = this.fighterPoses[crownTargetIdx]!;
      placeCrown(this.crownMesh, pose, f.characterId, this.clock);
    }

    // Cheering stand & pier spectators
    const excited = this.cheerTimer > 0 || !isDuelPlaying;
    CHAMBARA_SPECTATOR_SPOTS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      const reaction: CharacterReaction = n.seated
        ? excited
          ? 'seated_cheer'
          : 'seated_idle'
        : excited
          ? 'standing_cheer'
          : 'watching';
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction,
          reactionTime: this.clock,
          clock: this.clock + n.seed,
          swingProgress: 0,
          seedOffset: n.seed,
        },
        pose,
      );
      this.npcParts.write(idx, pose);
    });
    this.crowd.write(this.npcPoses);
    this.npcParts.commit();

    // Spark / splash particles
    if (this.particlesActive) {
      this.particlesActive = stepBurst(this.particlesPoints, this.particles, dt, 7.4);
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.clock * 65) * 0.1 * (this.shakeTimer / 0.18) : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.clock * 55) * 0.07 * (this.shakeTimer / 0.18) : 0;

    const wz0 = -snap.fighters[0].x;
    const wz1 = -snap.fighters[1].x;
    const isBracket =
      isBracketPhase(snap.phase) ||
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
