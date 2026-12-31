import * as THREE from 'three';
import {
  ARCHERY_CONSTANTS,
  type ArcherySnapshot,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { buildArcheryEnvironment } from './archeryEnvironment.js';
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

interface OrchardNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  idle: CharacterReaction;
  cheer: CharacterReaction;
  seed: number;
}

const ORCHARD_NPCS: readonly OrchardNpcSpec[] = [
  { characterId: 'burger', x: -3.05, y: 0.28, z: -0.6, yaw: 1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 0.4 },
  { characterId: 'nigiri', x: -3.05, y: 0.28, z: -1.65, yaw: 1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 1.2 },
  { characterId: 'gyoza', x: -3.05, y: 0.28, z: -2.65, yaw: 1.42, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.1 },
  { characterId: 'onigiri', x: 3.05, y: 0.28, z: -0.6, yaw: -1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.9 },
  { characterId: 'hotdog', x: 3.05, y: 0.28, z: -1.65, yaw: -1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 3.7 },
  { characterId: 'carrot', x: 3.05, y: 0.28, z: -2.65, yaw: -1.42, idle: 'seated_idle', cheer: 'seated_cheer', seed: 4.5 },
  { characterId: 'broccoli', x: -2.15, y: 0.0, z: -3.9, yaw: 0.65, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 5.2 },
];

const TOTAL_CHARS = 1 + ORCHARD_NPCS.length; // 8 total
const PARTICLE_COUNT = 80;
const WIND_STREAK_COUNT = 18;

/**
 * Stylized 3D Archery scene set at "Royal Orchard Festival Grounds".
 * Uses shared WebGLRenderer & CharacterAssetCache + Blender archery_target.glb,
 * archery_bow.glb, and arrow.glb (< 28 draw calls).
 */
export class ArcheryScene {
  public readonly scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildArcheryEnvironment>;

  private targetMesh: THREE.Mesh;
  private bowMesh: THREE.Mesh;
  private flyingArrowMesh: THREE.Mesh;
  private stuckArrowGeo: THREE.BufferGeometry;
  private stuckArrowInstanced: THREE.InstancedMesh;
  private aimReticle: THREE.Mesh;

  private foodMat: THREE.MeshStandardMaterial;
  private heroBodyMesh: THREE.Mesh;
  private heroCrownMesh: THREE.Mesh;
  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;
  private npcBodyGroups = new Map<CharacterId, { mesh: THREE.InstancedMesh; slots: number[] }>();
  private sharedLimbs: THREE.InstancedMesh;
  private sharedExtremities: THREE.InstancedMesh;
  private sharedEyes: THREE.InstancedMesh;
  private poseSolver = new CharacterPoseSolver();
  private heroPose: CharacterFrameOutput;
  private npcPoses: CharacterFrameOutput[];
  private unsubChars: () => void;

  private particlesPoints: THREE.Points;
  private particlePositions: Float32Array;
  private particles: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }> = [];
  private particlesActive = false;

  private windStreaks: THREE.LineSegments;
  private windStreakPos: Float32Array;
  private windStreakAnchors: Array<{ x: number; y: number; z: number; len: number; speedMul: number }> = [];

  private clock = 0;
  private cheerTimer = 0;
  private heroReaction: CharacterReaction = 'archery_aim';
  private heroReactionTime = 0;
  private prevPhase: ArcherySnapshot['phase'] = 'aiming';

  private camTargetPos = new THREE.Vector3(0.55, 1.85, 2.75);
  private camTargetLook = new THREE.Vector3(0, 1.32, -12);
  private camCurrentLook = new THREE.Vector3(0, 1.32, -12);
  private cameraMode: RenderTelemetry['cameraMode'] = 'aiming';
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private fpsAccum = 0;
  private fpsSamples = 0;
  private currentFps = 60;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = ORCHARD_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#60a5fa');
    this.scene.fog = new THREE.Fog('#bae6fd', 26, 72);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 110);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    const hemi = new THREE.HemisphereLight('#f0f9ff', '#16a34a', 1.35);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fffbeb', 1.65);
    sun.position.set(10, 18, 8);
    this.scene.add(sun);

    // 1. Royal Orchard Festival Grounds
    this.envBuild = buildArcheryEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.bannerGroup, this.envBuild.signageMesh);

    // 2. Target mesh (swapped with Blender archery_target.glb)
    this.targetMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.18, 24).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.04 }),
    );
    this.targetMesh.position.set(0, 0, -12);
    this.scene.add(this.targetMesh);

    // 3. Aiming crosshair ring projected right on target face
    this.aimReticle = new THREE.Mesh(
      new THREE.RingGeometry(0.045, 0.072, 24),
      new THREE.MeshBasicMaterial({ color: '#fef08a', side: THREE.DoubleSide }),
    );
    this.aimReticle.position.set(0, ARCHERY_CONSTANTS.TARGET_CENTER_Y, -11.88);
    this.scene.add(this.aimReticle);

    // 4. Bow & Flying/Stuck Arrows
    const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 });
    this.bowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.12), propMat);
    this.scene.add(this.bowMesh);

    this.stuckArrowGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.72, 6).rotateX(Math.PI / 2);
    this.flyingArrowMesh = new THREE.Mesh(this.stuckArrowGeo, propMat);
    this.flyingArrowMesh.visible = false;
    this.scene.add(this.flyingArrowMesh);

    this.stuckArrowInstanced = new THREE.InstancedMesh(this.stuckArrowGeo, propMat, 12);
    this.stuckArrowInstanced.count = 0;
    this.stuckArrowInstanced.frustumCulled = false;
    this.scene.add(this.stuckArrowInstanced);

    // Load Blender GLB props asynchronously
    void loadSingleGlbGeometry('/assets/archery_target.glb').then((g) => {
      if (!g) return;
      this.targetMesh.geometry.dispose();
      this.targetMesh.geometry = g;
    });
    void loadSingleGlbGeometry('/assets/archery_bow.glb').then((g) => {
      if (!g) return;
      this.bowMesh.geometry.dispose();
      this.bowMesh.geometry = g;
    });
    void loadSingleGlbGeometry('/assets/arrow.glb').then((g) => {
      if (!g) return;
      this.flyingArrowMesh.geometry = g;
      this.stuckArrowInstanced.geometry = g;
      this.stuckArrowGeo.dispose();
      this.stuckArrowGeo = g;
    });

    // 5. Food Characters (shared cache!)
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.04 });
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat);
    this.scene.add(this.heroBodyMesh);

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const byChar = new Map<CharacterId, number[]>();
    ORCHARD_NPCS.forEach((n, idx) => {
      const list = byChar.get(n.characterId) ?? [];
      list.push(idx);
      byChar.set(n.characterId, list);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }

    const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(limbGeo, limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);

    const extGeo = new THREE.SphereGeometry(1, 12, 10);
    this.sharedExtremities = new THREE.InstancedMesh(extGeo, limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);

    const eyeGeo = createSharedEyeballGeometry();
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.04 });
    this.sharedEyes = new THREE.InstancedMesh(eyeGeo, eyeMat, TOTAL_CHARS * 2);
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    // 6. Celebration burst particles
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    this.particlesPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: '#facc15', size: 0.14, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);

    // 7. Diagonal 3D wind wisps (+1 draw call)
    this.windStreakPos = new Float32Array(WIND_STREAK_COUNT * 2 * 3);
    for (let i = 0; i < WIND_STREAK_COUNT; i++) {
      this.windStreakAnchors.push({
        x: (Math.random() - 0.5) * 6.5,
        y: 0.55 + Math.random() * 2.8,
        z: -2.0 - Math.random() * 14.0,
        len: 0.35 + Math.random() * 0.45,
        speedMul: 0.75 + Math.random() * 0.55,
      });
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(this.windStreakPos, 3));
    this.windStreaks = new THREE.LineSegments(
      wGeo,
      new THREE.LineBasicMaterial({ color: '#f8fafc', transparent: true, opacity: 0.42 }),
    );
    this.windStreaks.frustumCulled = false;
    this.scene.add(this.windStreaks);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerHitReaction(greatHit: boolean, targetZ: number, hitX: number, hitY: number): void {
    if (!greatHit) return;
    this.cheerTimer = 1.65;
    this.particles = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.8;
      this.particles.push({
        x: hitX,
        y: ARCHERY_CONSTANTS.TARGET_CENTER_Y + hitY,
        z: targetZ + 0.18,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 1.2,
        vz: 0.5 + Math.random() * 1.4,
        life: 0.7 + Math.random() * 0.6,
      });
    }
    this.particlesActive = true;
    this.particlesPoints.visible = true;
  }

  public resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private writeShared(slot: number, pose: CharacterFrameOutput): void {
    const lb = slot * 8;
    for (let i = 0; i < 8; i++) {
      const s = pose.segments[i]!;
      composeLimbSegmentMatrix(s.start, s.end, s.radius, this.tmpMat);
      this.sharedLimbs.setMatrixAt(lb + i, this.tmpMat);
    }
    const eb = slot * 4;
    for (let i = 0; i < 4; i++) {
      const e = pose.extremities[i]!;
      this.tmpMat.compose(e.pos, pose.bodyQuat, e.scale);
      this.sharedExtremities.setMatrixAt(eb + i, this.tmpMat);
    }
    const yb = slot * 2;
    this.tmpMat.compose(pose.leftEyePos, pose.leftEyeQuat, pose.leftEyeScale);
    this.sharedEyes.setMatrixAt(yb, this.tmpMat);
    this.tmpMat.compose(pose.rightEyePos, pose.rightEyeQuat, pose.rightEyeScale);
    this.sharedEyes.setMatrixAt(yb + 1, this.tmpMat);
  }

  public update(snap: ArcherySnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const targetZ = -snap.distanceM;
    this.targetMesh.position.set(0, 0, targetZ);

    // Wind flags flutter & tilt diagonally along (windX, windY)!
    // Default XYZ Euler applies R_z BEFORE R_y(PI), which flips X without flipping Y -> use tiltZ directly!
    const windSpeed = Math.hypot(snap.windX, snap.windY);
    const windDir = snap.windX >= 0 ? 0 : Math.PI;
    const tiltZ = Math.atan2(snap.windY, Math.max(0.45, Math.abs(snap.windX))) * 0.85;
    this.envBuild.bannerGroup.children.forEach((flag, idx) => {
      flag.rotation.y = windDir + Math.sin(this.clock * (2.5 + windSpeed * 1.9) + idx) * (0.14 + windSpeed * 0.045);
      flag.rotation.z = tiltZ;
      flag.scale.x = 0.65 + Math.min(0.95, windSpeed * 0.22);
    });

    // Update drifting diagonal 3D wind wisps (subtle on light breezes, ramping up to max 0.42 on gales)
    if (windSpeed > 0.25) {
      this.windStreaks.visible = true;
      const strengthT = Math.min(1, Math.max(0, (windSpeed - 0.6) / 4.8));
      (this.windStreaks.material as THREE.LineBasicMaterial).opacity =
        0.05 + Math.pow(strengthT, 1.6) * 0.37;
      const nx = snap.windX / windSpeed;
      const ny = snap.windY / windSpeed;
      for (let i = 0; i < WIND_STREAK_COUNT; i++) {
        const s = this.windStreakAnchors[i]!;
        const drift = dt * (0.9 + windSpeed * 0.85) * s.speedMul;
        s.x += nx * drift;
        s.y += ny * drift;
        if (s.x > 3.5) s.x -= 7.0;
        if (s.x < -3.5) s.x += 7.0;
        if (s.y > 3.6) s.y -= 3.1;
        if (s.y < 0.45) s.y += 3.1;
        const streakLen = s.len * (0.35 + strengthT * 1.15);
        const base = i * 6;
        this.windStreakPos[base] = s.x;
        this.windStreakPos[base + 1] = s.y;
        this.windStreakPos[base + 2] = s.z;
        this.windStreakPos[base + 3] = s.x + nx * streakLen;
        this.windStreakPos[base + 4] = s.y + ny * streakLen;
        this.windStreakPos[base + 5] = s.z;
      }
      this.windStreaks.geometry.attributes['position']!.needsUpdate = true;
    } else {
      this.windStreaks.visible = false;
    }

    // Crosshair reticle projected onto target face
    this.aimReticle.visible = snap.phase === 'aiming';
    this.aimReticle.position.set(
      snap.aimX,
      ARCHERY_CONSTANTS.TARGET_CENTER_Y + snap.aimY,
      targetZ + 0.14,
    );
    const retMat = this.aimReticle.material as THREE.MeshBasicMaterial;
    const activePlayer = snap.players[snap.activePlayerIndex];
    retMat.color.set(activePlayer ? getThemeColorById(activePlayer.themeColor).hex : '#fef08a');

    // Hero archer reaction transition
    if (snap.phase !== this.prevPhase) {
      if (snap.phase === 'flying') {
        this.heroReaction = 'archery_shoot';
        this.heroReactionTime = 0;
      } else if (snap.phase === 'aiming') {
        this.heroReaction = 'archery_aim';
        this.heroReactionTime = 0;
      }
      this.prevPhase = snap.phase;
    } else {
      this.heroReactionTime += dt;
    }

    const heroChar: CharacterId = activePlayer?.characterId ?? 'pizza';
    if (heroChar !== this.activeHeroCharId) {
      this.activeHeroCharId = heroChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(heroChar);
    }

    // Solve & place hero archer
    this.poseSolver.solve(
      {
        characterId: heroChar,
        rootX: -0.32,
        rootY: 0,
        rootZ: 0.15,
        baseYaw: Math.PI - 0.18,
        reaction: this.heroReaction,
        reactionTime: this.heroReactionTime,
        clock: this.clock,
        swingProgress: snap.drawPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose);

    // Hero bow held cleanly in extended left hand
    const lh = this.heroPose.extremities[0]!.pos;
    this.bowMesh.position.set(lh.x + 0.06, lh.y, lh.z - 0.14);
    this.bowMesh.rotation.set(snap.aimY * 0.18, Math.PI - snap.aimX * 0.22, 0);

    // 3D Golden Crown on #1 leader
    const showCrown = Boolean(activePlayer && this.leaderPlayerId && activePlayer.playerId === this.leaderPlayerId);
    this.heroCrownMesh.visible = showCrown;
    if (showCrown) {
      const anchor = getCharacterAnchor(heroChar);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * this.heroPose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(this.heroPose.bodyQuat);
      this.heroCrownMesh.position.copy(this.heroPose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.heroCrownMesh.quaternion.copy(this.heroPose.bodyQuat).multiply(this.tmpQuat);
    }

    // Solve 7 cheering food NPCs
    ORCHARD_NPCS.forEach((npc, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: npc.characterId,
          rootX: npc.x,
          rootY: npc.y,
          rootZ: npc.z,
          baseYaw: npc.yaw,
          reaction: this.cheerTimer > 0 ? npc.cheer : npc.idle,
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: npc.seed,
        },
        pose,
      );
      this.writeShared(1 + idx, pose);
    });
    for (const grp of this.npcBodyGroups.values()) {
      for (let i = 0; i < grp.slots.length; i++) {
        const pose = this.npcPoses[grp.slots[i]!]!;
        this.tmpMat.compose(pose.bodyPos, pose.bodyQuat, pose.bodyScale);
        grp.mesh.setMatrixAt(i, this.tmpMat);
      }
      grp.mesh.instanceMatrix.needsUpdate = true;
    }
    this.sharedLimbs.instanceMatrix.needsUpdate = true;
    this.sharedExtremities.instanceMatrix.needsUpdate = true;
    this.sharedEyes.instanceMatrix.needsUpdate = true;

    // Flying arrow
    if (snap.flyingArrow.active) {
      this.flyingArrowMesh.visible = true;
      this.flyingArrowMesh.position.set(
        snap.flyingArrow.pos.x,
        snap.flyingArrow.pos.y,
        snap.flyingArrow.pos.z,
      );
      this.flyingArrowMesh.rotation.set(-snap.flyingArrow.pitchRad, snap.flyingArrow.yawRad, 0);
    } else {
      this.flyingArrowMesh.visible = false;
    }

    // Stuck arrows in target
    const nStuck = Math.min(12, snap.stuckArrows.length);
    this.stuckArrowInstanced.count = nStuck;
    for (let i = 0; i < nStuck; i++) {
      const a = snap.stuckArrows[i]!;
      this.tmpPos.set(a.x, ARCHERY_CONSTANTS.TARGET_CENTER_Y + a.y, targetZ + 0.36);
      this.tmpQuat.setFromEuler(this.tmpEuler.set(0.04, 0, 0));
      this.tmpScale.set(1, 1, 1);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.stuckArrowInstanced.setMatrixAt(i, this.tmpMat);
    }
    this.stuckArrowInstanced.instanceMatrix.needsUpdate = true;

    // Golden particles on 9/10/X hits
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 5.2 * dt;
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

    // Dynamic camera: Hero archer aiming -> arrow chase -> close target impact
    if (snap.phase === 'aiming') {
      this.cameraMode = 'aiming';
      this.camTargetPos.set(0.68 + snap.aimX * 0.22, 1.92, 3.65);
      this.camTargetLook.set(snap.aimX * 0.5, ARCHERY_CONSTANTS.TARGET_CENTER_Y + snap.aimY * 0.45, targetZ);
    } else if (snap.phase === 'flying') {
      this.cameraMode = 'follow';
      this.camTargetPos.set(snap.flyingArrow.pos.x + 0.55, snap.flyingArrow.pos.y + 0.45, snap.flyingArrow.pos.z + 2.8);
      this.camTargetLook.set(snap.flyingArrow.pos.x, snap.flyingArrow.pos.y, targetZ);
    } else {
      this.cameraMode = 'celebration';
      this.camTargetPos.set(0.45, ARCHERY_CONSTANTS.TARGET_CENTER_Y + 0.15, targetZ + 3.2);
      this.camTargetLook.set(0, ARCHERY_CONSTANTS.TARGET_CENTER_Y, targetZ);
    }
    const lr = Math.min(1, dt * 5.2);
    this.camera.position.lerp(this.camTargetPos, lr);
    this.camCurrentLook.lerp(this.camTargetLook, lr);
    this.camera.lookAt(this.camCurrentLook);

    this.renderer.render(this.scene, this.camera);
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
      cameraMode: this.cameraMode,
    };
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
    this.windStreaks.geometry.dispose();
    (this.windStreaks.material as THREE.Material).dispose();
  }
}
