import * as THREE from 'three';
import {
  BASKETBALL_CONSTANTS,
  type BasketballSnapshot,
} from '@airsports/game-core';
import type { CharacterId } from '@airsports/protocol';
import {
  BASKETBALL_RACK_LAYOUT,
  buildBasketballEnvironment,
} from './basketballEnvironment.js';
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
  applyPose,
  createCrown,
  createDepthPrepassMaterial,
  createPartGeometries,
  placeCrown,
  resizeCamera,
  setGhostMode,
  stepBurst,
  type RenderTelemetry,
} from './sceneKit.js';
import { addSky } from './sceneryKit.js';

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
  { characterId: 'burger', x: -7.4, y: 0.28, z: -0.7, yaw: 1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 0.4 },
  { characterId: 'nigiri', x: -7.4, y: 0.28, z: -1.8, yaw: 1.48, idle: 'seated_idle', cheer: 'seated_cheer', seed: 1.2 },
  { characterId: 'gyoza', x: -7.4, y: 0.28, z: -2.9, yaw: 1.52, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.0 },
  { characterId: 'onigiri', x: 7.4, y: 0.28, z: -0.7, yaw: -1.45, idle: 'seated_idle', cheer: 'seated_cheer', seed: 2.8 },
  { characterId: 'hotdog', x: 7.4, y: 0.28, z: -1.8, yaw: -1.48, idle: 'seated_idle', cheer: 'seated_cheer', seed: 3.6 },
  { characterId: 'carrot', x: 7.4, y: 0.28, z: -2.9, yaw: -1.52, idle: 'seated_idle', cheer: 'seated_cheer', seed: 4.4 },
  { characterId: 'broccoli', x: -5.4, y: 0.0, z: 1.6, yaw: 0.85, idle: 'watching', cheer: 'standing_cheer', seed: 5.2 },
];

const NPC_COUNT = ROOFTOP_NPCS.length; // 7 lightweight bleacher NPCs
const PARTICLE_COUNT = 90;

/**
 * Stylized 3D Basketball Shootout scene set on "Sunset Rooftop Street Court":
 * - Overhead bird's-eye court picker to place the Golden Money Ball Rack with the pointer hand.
 * - Behind-the-player translucent POV camera (matching Chambara) with ZERO locked aiming arc.
 * - 5 rolling metal ball carts (`carrellini`) stocked with orange & golden balls + live pickup animation!
 */
/** Top of the painted court. */
const COURT_FLOOR_Y = 0.045;

export class BasketballScene {
  public readonly scene: THREE.Scene;
  private readonly shadows: ContactShadows;
  private readonly ballShadow: number;
  private camera: THREE.PerspectiveCamera;
  private envBuild: ReturnType<typeof buildBasketballEnvironment>;
  private hoopMesh: THREE.Mesh;

  private ballMesh: THREE.Mesh;
  private ballMat: THREE.MeshStandardMaterial;
  private regularRackBalls: THREE.InstancedMesh;
  private moneyRackBalls: THREE.InstancedMesh;
  private moneyRingMesh: THREE.Mesh;

  // Separate hero materials & meshes so the shooter renders translucent behind the POV camera!
  private heroBodyMat: THREE.MeshStandardMaterial;
  private heroDepthMesh: THREE.Mesh;
  private heroBodyMesh: THREE.Mesh;
  private heroParts: CharacterParts;
  private heroCrownMesh: THREE.Mesh;
  private activeHeroCharId: CharacterId = 'pizza';
  private leaderPlayerId: string | null = null;

  // Lightweight low-poly batched bleacher spectators (always opaque, low TRIS!)
  private npcFoodMat: THREE.MeshStandardMaterial;
  private crowd: CrowdBodies;
  private npcParts: CharacterParts;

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
  private prevPhase: BasketballSnapshot['phase'] = 'pick_money_rack';

  private camTargetPos = new THREE.Vector3(0, 11.8, 2.1);
  private camTargetLook = new THREE.Vector3(0, 0.0, -1.8);
  private camCurrentLook = new THREE.Vector3(0, 0.0, -1.8);
  private cameraMode: RenderTelemetry['cameraMode'] = 'aiming';
  private readonly stats: RenderStats;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpProj = new THREE.Vector3();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    container: HTMLElement,
    private readonly charCache: CharacterAssetCache,
  ) {
    this.stats = new RenderStats(renderer);
    this.heroPose = this.poseSolver.createOutput();
    this.npcPoses = ROOFTOP_NPCS.map(() => this.poseSolver.createOutput());

    this.scene = new THREE.Scene();
    this.shadows = new ContactShadows(this.scene);
    this.ballShadow = this.shadows.reserve(1);
    this.scene.fog = new THREE.Fog('#c084fc', 26, 66);
    addSky(this.scene, '#f97316');

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.1, 100);
    this.camera.position.copy(this.camTargetPos);
    this.camera.lookAt(this.camTargetLook);

    const hemi = new THREE.HemisphereLight('#fef3c7', '#4c1d95', 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fed7aa', 1.65);
    sun.position.set(6, 12, 8);
    this.scene.add(sun);

    // 1. Sunset Rooftop Street Court + 5 rolling carts merged in staticMesh (+0 DC)
    this.envBuild = buildBasketballEnvironment();
    this.scene.add(this.envBuild.staticMesh, this.envBuild.emissiveMesh, this.envBuild.signageMesh);

    // 2. Hoop mesh (Blender basketball_hoop.glb)
    const hoopMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.28 });
    this.hoopMesh = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.0, 0.1), hoopMat);
    this.hoopMesh.position.set(0, 0, BASKETBALL_CONSTANTS.HOOP_Z - 0.38);
    this.scene.add(this.hoopMesh);
    void loadSingleGlbGeometry('/assets/basketball_hoop.glb').then((g) => {
      if (!g) return;
      this.hoopMesh.geometry.dispose();
      this.hoopMesh.geometry = g;
    });

    // 3. Active Basketball (100% opaque, renderOrder = 2 so it pops cleanly past ghost shooter!)
    const ballGeo = new THREE.SphereGeometry(BASKETBALL_CONSTANTS.BALL_RADIUS, 16, 12);
    this.ballMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.42, metalness: 0.08 });
    this.ballMesh = new THREE.Mesh(ballGeo, this.ballMat);
    this.ballMesh.renderOrder = 2;
    this.scene.add(this.ballMesh);

    // 4. Stocked rack balls across all 5 rolling carts (2 InstancedMeshes!)
    const rackBallGeo = new THREE.SphereGeometry(BASKETBALL_CONSTANTS.BALL_RADIUS, 10, 8);
    const regularMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.46, metalness: 0.06 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#f59e0b',
      emissiveIntensity: 0.28,
      roughness: 0.24,
      metalness: 0.28,
    });
    this.regularRackBalls = new THREE.InstancedMesh(rackBallGeo, regularMat, 15);
    this.regularRackBalls.frustumCulled = false;
    this.moneyRackBalls = new THREE.InstancedMesh(rackBallGeo, goldMat, 15);
    this.moneyRackBalls.frustumCulled = false;
    this.scene.add(this.regularRackBalls, this.moneyRackBalls);

    // Glowing Golden Money Rack Floor Ring
    const ringGeo = new THREE.TorusGeometry(0.56, 0.055, 10, 28);
    ringGeo.rotateX(Math.PI / 2);
    this.moneyRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.85 }),
    );
    this.moneyRingMesh.position.y = 0.06;
    this.moneyRingMesh.visible = false;
    this.scene.add(this.moneyRingMesh);

    // 5. Independent Hero Fighter Meshes (for translucent ghost POV!)
    this.heroBodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });

    const heroDepthMat = createDepthPrepassMaterial();
    this.heroDepthMesh = new THREE.Mesh(charCache.getGeometry('pizza'), heroDepthMat);
    this.heroDepthMesh.renderOrder = 4;
    this.heroDepthMesh.visible = false;
    this.heroBodyMesh = new THREE.Mesh(charCache.getGeometry('pizza'), this.heroBodyMat);
    this.scene.add(this.heroDepthMesh, this.heroBodyMesh);
    this.heroParts = new CharacterParts(this.scene, 1, { shadows: this.shadows });

    this.heroCrownMesh = createCrown(this.scene);

    // 6. Lightweight Low-Poly Bleacher Spectators (6 InstancedMeshes, fast on TVs!)
    this.npcFoodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.04 });
    this.crowd = new CrowdBodies(
      this.scene,
      ROOFTOP_NPCS.map((n) => n.characterId),
      this.npcFoodMat,
      createFoodBodyGeometry,
    );
    this.unsubChars = charCache.subscribe((cid, geo) => {
      if (this.activeHeroCharId === cid) {
        this.heroDepthMesh.geometry = geo;
        this.heroBodyMesh.geometry = geo;
      }
    });

    this.npcParts = new CharacterParts(this.scene, NPC_COUNT, {
      shadows: this.shadows,
      geometries: createPartGeometries(6, 7, 6, this.heroParts.eyes.geometry),
    });

    // 7. Confetti burst on swish / Money Ball!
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

  private setHeroGhostMode(translucent: boolean, showCrown: boolean): void {
    this.heroDepthMesh.visible = translucent;
    setGhostMode(this.heroBodyMesh, this.heroParts, translucent, 0.28);
    this.heroCrownMesh.visible = showCrown && !translucent;
  }

  /** Projects the 5 rolling carts into normalized 0..1 screen space for pointer-hand picking! */
  public getRackScreenPositions(): Array<{ index: number; x: number; y: number }> {
    this.camera.updateMatrixWorld();
    return BASKETBALL_RACK_LAYOUT.map((rack) => {
      this.tmpProj.set(rack.cx, 0.95, rack.cz).project(this.camera);
      return {
        index: rack.spotIndex,
        x: (this.tmpProj.x + 1) * 0.5,
        y: (1 - this.tmpProj.y) * 0.5,
      };
    });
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
    resizeCamera(this.camera, w, h);
  }

  private updateRackBalls(snap: BasketballSnapshot): void {
    const highlightMoneyRack =
      snap.phase === 'pick_money_rack'
        ? snap.hoveredRackIndex
        : snap.moneyRackIndex;

    let regCount = 0;
    let goldCount = 0;
    const hideScale = this.tmpScale.set(0.0001, 0.0001, 0.0001);
    const showScale = this.tmpQuat.set(0, 0, 0, 1);

    for (let r = 0; r < BASKETBALL_RACK_LAYOUT.length; r++) {
      const rack = BASKETBALL_RACK_LAYOUT[r]!;
      const rem = snap.rackBallsRemaining[r] ?? 0;
      const isMoneyCart = highlightMoneyRack === r;
      // Consume balls from the front (0 -> 1 -> 2) so the Golden Money Ball in slot 2
      // stays clearly visible on every regular rack until Ball 3 is actually picked up!
      const startSlot = BASKETBALL_CONSTANTS.BALLS_PER_RACK - rem;
      for (let b = startSlot; b < BASKETBALL_CONSTANTS.BALLS_PER_RACK; b++) {
        const slot = rack.ballSlots[b]!;
        this.tmpPos.set(slot.x, slot.y, slot.z);
        this.tmpMat.compose(this.tmpPos, showScale, this.tmpScale.set(1, 1, 1));
        if (isMoneyCart || b === BASKETBALL_CONSTANTS.BALLS_PER_RACK - 1) {
          if (goldCount < 15) this.moneyRackBalls.setMatrixAt(goldCount++, this.tmpMat);
        } else {
          if (regCount < 15) this.regularRackBalls.setMatrixAt(regCount++, this.tmpMat);
        }
      }
    }

    // Hide unused slots cleanly
    this.tmpMat.compose(this.tmpPos.set(0, -10, 0), showScale, hideScale);
    while (regCount < 15) this.regularRackBalls.setMatrixAt(regCount++, this.tmpMat);
    while (goldCount < 15) this.moneyRackBalls.setMatrixAt(goldCount++, this.tmpMat);
    this.regularRackBalls.instanceMatrix.needsUpdate = true;
    this.moneyRackBalls.instanceMatrix.needsUpdate = true;

    // Position glowing golden ring under hovered (during pick) or selected Money Rack
    if (highlightMoneyRack !== null && highlightMoneyRack >= 0 && highlightMoneyRack < BASKETBALL_RACK_LAYOUT.length) {
      const rack = BASKETBALL_RACK_LAYOUT[highlightMoneyRack]!;
      const pulse = 1 + Math.sin(this.clock * 6.5) * 0.08;
      this.moneyRingMesh.visible = true;
      this.moneyRingMesh.position.set(rack.cx, 0.06, rack.cz);
      this.moneyRingMesh.scale.set(pulse, 1, pulse);
    } else {
      this.moneyRingMesh.visible = false;
    }
  }

  public update(snap: BasketballSnapshot, dt: number): void {
    this.clock += dt;
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - dt);

    const active = snap.players[snap.activePlayerIndex];
    const desiredChar = active?.characterId ?? 'pizza';
    if (desiredChar !== this.activeHeroCharId) {
      this.activeHeroCharId = desiredChar;
      const geo = this.charCache.getGeometry(desiredChar);
      this.heroDepthMesh.geometry = geo;
      this.heroBodyMesh.geometry = geo;
    }

    // Active ball material: bright gleaming gold for Money Ball!
    if (snap.isMoneyBall) {
      this.ballMat.color.set('#fde047');
      this.ballMat.emissive.set('#f59e0b');
      this.ballMat.emissiveIntensity = 0.28;
      this.ballMat.metalness = 0.28;
      this.ballMat.roughness = 0.24;
    } else {
      this.ballMat.color.set('#f97316');
      this.ballMat.emissiveIntensity = 0;
      this.ballMat.metalness = 0.08;
      this.ballMat.roughness = 0.42;
    }

    this.updateRackBalls(snap);

    if (snap.phase !== this.prevPhase) {
      this.prevPhase = snap.phase;
    }

    // Compute shooter orientation toward hoop
    const dx = BASKETBALL_CONSTANTS.HOOP_X - snap.spotPos.x;
    const dz = BASKETBALL_CONSTANTS.HOOP_Z - snap.spotPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const fwdX = dx / dist;
    const fwdZ = dz / dist;
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const yawToHoop = Math.atan2(dx, dz) - snap.aimAngleRad;

    let heroReaction: CharacterReaction = 'basketball_ready';
    let reactionTime = this.clock;
    if (snap.phase === 'pick_money_rack') {
      heroReaction = 'watching';
    } else if (snap.phase === 'ready') {
      heroReaction = 'basketball_ready';
    } else if (snap.phase === 'grabbing') {
      heroReaction = 'basketball_grab';
      reactionTime = snap.grabProgress * BASKETBALL_CONSTANTS.GRAB_DURATION_S;
    } else if (snap.phase === 'holding') {
      heroReaction = 'basketball_aim';
    } else if (snap.phase === 'flying') {
      heroReaction = 'basketball_shoot';
      reactionTime = 0.16;
    } else if (snap.phase === 'game_over') {
      heroReaction = 'strike';
    }

    this.poseSolver.solve(
      {
        characterId: this.activeHeroCharId,
        rootX: snap.spotPos.x,
        rootY: 0,
        rootZ: snap.spotPos.z,
        baseYaw: yawToHoop,
        reaction: heroReaction,
        reactionTime,
        clock: this.clock,
        swingProgress: snap.powerPreview,
        seedOffset: 0,
      },
      this.heroPose,
    );
    applyPose(this.heroDepthMesh, this.heroPose);
    applyPose(this.heroBodyMesh, this.heroPose);
    this.heroParts.write(0, this.heroPose);
    this.heroParts.commit();

    // Active ball visibility & smooth cart -> hands -> ballistic bounce flight -> floor removal!
    if (!snap.ballVisible || snap.phase === 'pick_money_rack' || snap.phase === 'ready') {
      this.ballMesh.visible = false;
    } else if (snap.phase === 'grabbing') {
      this.ballMesh.visible = true;
      const rack = BASKETBALL_RACK_LAYOUT[snap.spotIndex]!;
      const slotIdx = Math.max(0, Math.min(2, snap.ballInRack - 1));
      const from = rack.ballSlots[slotIdx]!;
      const toX = snap.spotPos.x + fwdX * 0.34;
      const toY = 1.38;
      const toZ = snap.spotPos.z + fwdZ * 0.34;
      const u = snap.grabProgress;
      this.ballMesh.position.set(
        from.x + (toX - from.x) * u,
        from.y + (toY - from.y) * u + Math.sin(u * Math.PI) * 0.22,
        from.z + (toZ - from.z) * u,
      );
    } else if (snap.phase === 'holding') {
      this.ballMesh.visible = true;
      const sideBias = Math.sin(snap.aimAngleRad) * 0.26;
      this.ballMesh.position.set(
        snap.spotPos.x + fwdX * 0.36 + rightX * sideBias,
        1.38 + snap.powerPreview * 0.34,
        snap.spotPos.z + fwdZ * 0.36 + rightZ * sideBias,
      );
    } else {
      this.ballMesh.visible = true;
      this.ballMesh.position.set(snap.ballPos.x, snap.ballPos.y, snap.ballPos.z);
      this.ballMesh.rotation.x = snap.ballRotX;
    }
    if (this.ballMesh.visible) {
      this.shadows.place(this.ballShadow, this.ballMesh.position, COURT_FLOOR_Y, 0.5);
    } else {
      this.shadows.hide(this.ballShadow);
    }

    // 3D Golden Crown on #1 leader (hidden while shooter is translucent!)
    const showCrown = Boolean(this.leaderPlayerId && active?.playerId === this.leaderPlayerId);
    if (showCrown) {
      placeCrown(this.heroCrownMesh, this.heroPose, this.activeHeroCharId, this.clock);
    }

    // Cheering rooftop bleacher NPCs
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

    // Confetti update
    if (this.particlesActive) {
      this.particlesActive = stepBurst(this.particlesPoints, this.particles, dt, 6.2);
    }

    // Camera modes: Overhead Money-Rack Picker vs Translucent Behind-Player POV vs Celebration!
    if (snap.phase === 'pick_money_rack') {
      this.cameraMode = 'aiming';
      this.setHeroGhostMode(false, showCrown);
      this.camTargetPos.set(0, 11.8, 2.1);
      this.camTargetLook.set(0, 0.0, -1.8);
    } else if (snap.phase === 'game_over') {
      this.cameraMode = 'celebration';
      this.setHeroGhostMode(false, showCrown);
      this.camTargetPos.set(1.8, 2.8, 3.8);
      this.camTargetLook.set(0, 1.8, -3.2);
    } else if (snap.phase === 'flying' || snap.phase === 'result') {
      this.cameraMode = 'follow';
      this.setHeroGhostMode(true, showCrown);
      this.camTargetPos.set(
        snap.spotPos.x - fwdX * 2.25 - rightX * 0.14,
        1.32,
        snap.spotPos.z - fwdZ * 2.25 - rightZ * 0.14,
      );
      this.camTargetLook.set(
        snap.ballPos.x * 0.35,
        Math.max(1.95, snap.ballPos.y * 0.65),
        BASKETBALL_CONSTANTS.HOOP_Z,
      );
    } else {
      this.cameraMode = 'aiming';
      this.setHeroGhostMode(true, showCrown);
      this.camTargetPos.set(
        snap.spotPos.x - fwdX * 2.25 - rightX * 0.14,
        1.32,
        snap.spotPos.z - fwdZ * 2.25 - rightZ * 0.14,
      );
      this.camTargetLook.set(0, 1.85, BASKETBALL_CONSTANTS.HOOP_Z);
    }

    const lr = Math.min(1, dt * 6.5);
    this.camera.position.lerp(this.camTargetPos, lr);
    this.camCurrentLook.lerp(this.camTargetLook, lr);
    this.camera.lookAt(this.camCurrentLook);

    this.renderer.render(this.scene, this.camera);
    this.stats.endFrame(dt);
  }

  public getTelemetry(): RenderTelemetry {
    return this.stats.telemetry(this.cameraMode);
  }

  public dispose(): void {
    this.unsubChars();
    for (const d of this.envBuild.disposables) d.dispose();
  }
}
