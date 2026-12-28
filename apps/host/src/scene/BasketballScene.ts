import * as THREE from 'three';
import {
  BASKETBALL_CONSTANTS,
  type BasketballSnapshot,
} from '@airsports/game-core';
import { type CharacterId, getThemeColorById } from '@airsports/protocol';
import { buildBasketballEnvironment } from './basketballEnvironment.js';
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

interface RooftopNpcSpec {
  characterId: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  idle: CharacterReaction;
  cheer: CharacterReaction;
  seed: number;
}

const ROOFTOP_NPCS: readonly RooftopNpcSpec[] = [
  { characterId: 'burger', x: -5.65, y: 0.28, z: -0.7, yaw: 1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 0.4 },
  { characterId: 'nigiri', x: -5.65, y: 0.28, z: -1.8, yaw: 1.48, idle: 'seated_idle', cheer: 'seated_cheer', seed: 1.2 },
  { characterId: 'gyoza', x: -5.65, y: 0.28, z: -2.9, yaw: 1.52, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.0 },
  { characterId: 'onigiri', x: 5.65, y: 0.28, z: -0.7, yaw: -1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.8 },
  { characterId: 'hotdog', x: 5.65, y: 0.28, z: -1.8, yaw: -1.48, idle: 'seated_idle', cheer: 'seated_cheer', seed: 3.6 },
  { characterId: 'carrot', x: 5.65, y: 0.28, z: -2.9, yaw: -1.52, idle: 'seated_idle', cheer: 'seated_cheer', seed: 4.4 },
  { characterId: 'broccoli', x: -4.2, y: 0.0, z: 1.4, yaw: 0.8, idle: 'standing_cheer', cheer: 'standing_cheer', seed: 5.2 },
];

const TOTAL_CHARS = 1 + ROOFTOP_NPCS.length; // 8 total
const PARTICLE_COUNT = 90;

/**
 * Stylized 3D Basketball Shootout scene set on "Sunset Rooftop Street Court".
 * Uses shared WebGLRenderer & CharacterAssetCache + Blender basketball_hoop.glb (< 26 DC).
 */
export class BasketballScene {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildBasketballEnvironment>;
  private hoopMesh: THREE.Mesh;
  private ballMesh: THREE.Mesh;
  private ballMat: THREE.MeshStandardMaterial;
  private arcLine: THREE.Line;
  private arcPositions: Float32Array;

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

  private clock = 0;
  private cheerTimer = 0;
  private heroReaction: CharacterReaction = 'basketball_aim';
  private heroReactionTime = 0;
  private prevPhase: BasketballSnapshot['phase'] = 'aiming';

  private camTargetPos = new THREE.Vector3(0.4, 2.55, 4.6);
  private camTargetLook = new THREE.Vector3(0, 2.25, -4.2);
  private camCurrentLook = new THREE.Vector3(0, 2.25, -4.2);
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
    this.npcPoses = ROOFTOP_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#fb923c');
    this.scene.fog = new THREE.Fog('#c084fc', 24, 62);

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 100);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    const hemi = new THREE.HemisphereLight('#fef3c7', '#4c1d95', 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fed7aa', 1.65);
    sun.position.set(6, 12, 8);
    this.scene.add(sun);

    // 1. Sunset Rooftop Street Court
    this.envBuild = buildBasketballEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.signageMesh);

    // 2. Hoop mesh (swapped with Blender basketball_hoop.glb!)
    const hoopMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.28 });
    this.hoopMesh = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.0, 0.1), hoopMat);
    // In basketball_hoop.glb, stanchion sits behind backboard at y=+0.85 -> z=-0.85; backboard faces +Z
    this.hoopMesh.position.set(0, 0, BASKETBALL_CONSTANTS.HOOP_Z - 0.38);
    this.scene.add(this.hoopMesh);
    void loadSingleGlbGeometry('/assets/basketball_hoop.glb').then((g) => {
      if (!g) return;
      this.hoopMesh.geometry.dispose();
      this.hoopMesh.geometry = g;
    });

    // 3. Basketball (swaps to gleaming Golden Money Ball on ball 3/3!)
    this.ballMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.42, metalness: 0.08 });
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BASKETBALL_CONSTANTS.BALL_RADIUS, 18, 14),
      this.ballMat,
    );
    this.scene.add(this.ballMesh);

    // 4. Shooting arc preview curve
    this.arcPositions = new Float32Array(22 * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    this.arcLine = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.8 }),
    );
    this.scene.add(this.arcLine);

    // 5. Food Characters (shared cache + unit plush limbs!)
    this.foodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.foodMat);
    this.scene.add(this.heroBodyMesh);

    this.heroCrownMesh = new THREE.Mesh(
      createGoldenCrownGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.68 }),
    );
    this.heroCrownMesh.visible = false;
    this.scene.add(this.heroCrownMesh);

    const byChar = new Map<CharacterId, number[]>();
    ROOFTOP_NPCS.forEach((n, idx) => {
      const a = byChar.get(n.characterId) ?? [];
      a.push(idx);
      byChar.set(n.characterId, a);
    });
    for (const [cid, slots] of byChar.entries()) {
      const im = new THREE.InstancedMesh(charCache.getGeometry(cid), this.foodMat, slots.length);
      im.frustumCulled = false;
      this.scene.add(im);
      this.npcBodyGroups.set(cid, { mesh: im, slots });
    }
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) this.heroBodyMesh.geometry = geo;
      const g = this.npcBodyGroups.get(cid);
      if (g) g.mesh.geometry = geo;
    });

    const limbMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.46, metalness: 0.08 });
    this.sharedLimbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), limbMat, TOTAL_CHARS * 8);
    this.sharedLimbs.frustumCulled = false;
    this.scene.add(this.sharedLimbs);
    this.sharedExtremities = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), limbMat, TOTAL_CHARS * 4);
    this.sharedExtremities.frustumCulled = false;
    this.scene.add(this.sharedExtremities);
    this.sharedEyes = new THREE.InstancedMesh(
      createSharedEyeballGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.06 }),
      TOTAL_CHARS * 2,
    );
    this.sharedEyes.frustumCulled = false;
    this.scene.add(this.sharedEyes);

    // 6. Confetti burst on swish / Money Ball!
    this.particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    const pCols = new Float32Array(PARTICLE_COUNT * 3);
    const pal = ['#facc15', '#fb923c', '#38bdf8', '#f472b6', '#4ade80'].map((h) => new THREE.Color(h));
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
      new THREE.PointsMaterial({ size: 0.14, vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.particlesPoints.visible = false;
    this.scene.add(this.particlesPoints);
  }

  public setLeaderPlayerId(id: string | null): void {
    this.leaderPlayerId = id;
  }

  public triggerSwishEffect(isMoney: boolean): void {
    this.cheerTimer = 1.6;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i]!;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.8;
      p.x = BASKETBALL_CONSTANTS.HOOP_X;
      p.y = BASKETBALL_CONSTANTS.HOOP_Y;
      p.z = BASKETBALL_CONSTANTS.HOOP_Z;
      p.vx = Math.cos(ang) * spd;
      p.vy = (isMoney ? 3.2 : 2.2) + Math.random() * 2.4;
      p.vz = Math.sin(ang) * spd;
      p.life = 0.8 + Math.random() * 0.6;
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

  public update(snap: BasketballSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      this.heroBodyMesh.geometry = this.charCache.getGeometry(desiredChar);
    }

    // Golden Money Ball gleaming shader tweak on ball 3/3!
    if (snap.isMoneyBall) {
      this.ballMat.color.set('#facc15');
      this.ballMat.metalness = 0.72;
      this.ballMat.roughness = 0.2;
    } else {
      this.ballMat.color.set('#f97316');
      this.ballMat.metalness = 0.08;
      this.ballMat.roughness = 0.42;
    }

    if (snap.phase !== this.prevPhase) {
      if (snap.phase === 'flying') {
        this.heroReaction = 'basketball_shoot';
        this.heroReactionTime = 0;
      } else if (snap.phase === 'aiming') {
        this.heroReaction = 'basketball_aim';
        this.heroReactionTime = 0;
      }
      this.prevPhase = snap.phase;
    } else {
      this.heroReactionTime += dt;
    }

    // Shooter faces hoop cleanly!
    const dx = BASKETBALL_CONSTANTS.HOOP_X - snap.spotPos.x;
    const dz = BASKETBALL_CONSTANTS.HOOP_Z - snap.spotPos.z;
    const yawToHoop = Math.atan2(dx, dz) - snap.aimAngleRad;

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: snap.spotPos.x,
        rootY: 0,
        rootZ: snap.spotPos.z,
        baseYaw: yawToHoop,
        reaction: snap.phase === 'game_over' ? 'strike' : this.heroReaction,
        reactionTime: this.heroReactionTime,
        clock: this.clock,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    this.heroBodyMesh.position.copy(this.heroPose.bodyPos);
    this.heroBodyMesh.quaternion.copy(this.heroPose.bodyQuat);
    this.heroBodyMesh.scale.copy(this.heroPose.bodyScale);
    this.writeShared(0, this.heroPose);

    // Ball held in hands while aiming, flying along arc during shot
    if (snap.phase === 'aiming') {
      this.ballMesh.position.set(snap.spotPos.x, 1.38 + snap.powerPreview * 0.28, snap.spotPos.z);
    } else {
      this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
      this.ballMesh.rotation.x = snap.ballRotX;
    }

    // 3D Golden Crown on #1 leader
    const showCrown = Boolean(this.leaderPlayerId && active?.playerId === this.leaderPlayerId);
    this.heroCrownMesh.visible = showCrown;
    if (showCrown) {
      const anchor = getCharacterAnchor(this.activeHeroCharId);
      const bob = Math.sin(this.clock * 4.2) * 0.012;
      this.tmpPos.set(0, (anchor.crownY + bob) * this.heroPose.bodyScale.y, 0);
      this.tmpPos.applyQuaternion(this.heroPose.bodyQuat);
      this.heroCrownMesh.position.copy(this.heroPose.bodyPos).add(this.tmpPos);
      this.tmpEuler.set(0.06, this.clock * 0.45, -0.05);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.heroCrownMesh.quaternion.copy(this.heroPose.bodyQuat).multiply(this.tmpQuat);
    }

    // Cheering rooftop NPCs
    const excited = this.cheerTimer > 0 || snap.phase === 'game_over';
    ROOFTOP_NPCS.forEach((n, idx) => {
      const pose = this.npcPoses[idx]!;
      this.poseSolver.solve(
        {
          characterId: n.characterId,
          rootX: n.x,
          rootY: n.y,
          rootZ: n.z,
          baseYaw: n.yaw,
          reaction: excited ? n.cheer : n.idle,
          reactionTime: this.clock,
          clock: this.clock,
          swingProgress: 0,
          seedOffset: n.seed,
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

    // Preview shooting arc while aiming
    this.arcLine.visible = snap.phase === 'aiming';
    if (snap.phase === 'aiming') {
      const sx = snap.spotPos.x;
      const sy = 1.48;
      const sz = snap.spotPos.z;
      const tx = BASKETBALL_CONSTANTS.HOOP_X + Math.sin(snap.aimAngleRad) * 1.4;
      const ty = BASKETBALL_CONSTANTS.HOOP_Y;
      const tz = BASKETBALL_CONSTANTS.HOOP_Z;
      for (let i = 0; i < 22; i++) {
        const u = (i / 21) * 0.62;
        const base = sy + (ty - sy) * u;
        const lift = 4 * u * (1 - u) * 2.15;
        this.arcPositions[i * 3] = sx + (tx - sx) * u;
        this.arcPositions[i * 3 + 1] = base + lift;
        this.arcPositions[i * 3 + 2] = sz + (tz - sz) * u;
      }
      this.arcLine.geometry.attributes['position']!.needsUpdate = true;
      (this.arcLine.material as THREE.LineBasicMaterial).color.set(
        snap.isMoneyBall ? '#facc15' : active ? getThemeColorById(active.themeColor).hex : '#fef08a',
      );
    }

    // Confetti update
    if (this.particlesActive) {
      let alive = false;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = this.particles[i]!;
        if (p.life > 0) {
          alive = true;
          p.life -= dt;
          p.vy -= 6.2 * dt;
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

    // Dynamic broadcast half-court sunset camera (frames hero shooter + full court + hoop + bleachers!)
    if (snap.phase === 'aiming') {
      this.cameraMode = 'aiming';
      this.camTargetPos.set(snap.spotPos.x * 0.35, 3.15, 5.35);
      this.camTargetLook.set(snap.spotPos.x * 0.18, 1.95, -3.4);
    } else if (snap.phase === 'flying') {
      this.cameraMode = 'follow';
      this.camTargetPos.set(snap.ballPos.x * 0.55 + 1.4, 3.25, snap.ballPos.z + 4.4);
      this.camTargetLook.set(0, 2.85, BASKETBALL_CONSTANTS.HOOP_Z);
    } else {
      this.cameraMode = 'celebration';
      this.camTargetPos.set(1.2, 2.65, BASKETBALL_CONSTANTS.HOOP_Z + 4.8);
      this.camTargetLook.set(0, 2.95, BASKETBALL_CONSTANTS.HOOP_Z);
    }
    const lr = Math.min(1, dt * 4.5);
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
  }
}
