import type RAPIER_TYPES from '@dimforge/rapier3d-compat';
import {
  type CharacterId,
  type GolfPuttPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import { ensureRapierInitialized, getRapierModule } from './bowling-physics.js';
import {
  GOLF_CONSTANTS,
  GOLF_HOLES,
  type GolfHoleDefinition,
  evalMovingObstaclePose,
} from './golf-courses.js';
import type { SportModule } from './sport-module.js';

export type GolfPhase = 'aiming' | 'rolling' | 'cup_drop' | 'water_reset' | 'game_over';

export interface GolfPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface GolfConfig {
  players: GolfPlayerConfig[];
  startHole?: number;
}

export interface GolfPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  holeStrokes: Array<number | null>; // length 5
  currentHoleStrokes: number;
  totalStrokes: number;
  relativeToPar: number;
}

export interface GolfSnapshot {
  phase: GolfPhase;
  holeIndex: number; // 0..4
  holeNumber: number; // 1..5
  holeName: string;
  par: number;
  totalHoles: number;
  holeDef: GolfHoleDefinition;
  activePlayerIndex: number;
  activePlayerId: string;
  players: GolfPlayerSnapshot[];
  ballPos: { x: number; y: number; z: number };
  ballSpeed: number;
  aimAngleRad: number;
  baseAimToCupRad: number;
  powerPreview: number;
  distanceToCupM: number;
  courseTimeSec: number;
  movingObstacles: Array<{ id: string; x: number; y: number; z: number; rotZ: number }>;
  lastCallout: string | null;
  isGameFinished: boolean;
}

export type GolfInput =
  | {
      type: 'AIM_UPDATE';
      aimAngleRad: number;
      powerPreview?: number;
    }
  | {
      type: 'GOLF_PUTT';
      putt: GolfPuttPayload;
    }
  | {
      type: 'RESET_GAME';
      players?: GolfPlayerConfig[];
    };

export type GolfEvent =
  | { type: 'BALL_PUTTED'; playerId: string; power: number }
  | { type: 'RAIL_BOUNCE'; speed: number }
  | { type: 'WATER_HAZARD'; playerId: string }
  | { type: 'CUP_SUNK'; playerId: string; strokes: number; par: number; callout: string }
  | { type: 'HOLE_CHANGED'; holeNumber: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: GolfPlayerSnapshot[] };

/**
 * Deterministic Rapier3D 120Hz Mini Golf SportModule across 5 Sunny Snack Island holes.
 */
export class GolfSportModule
  implements SportModule<GolfConfig, GolfInput, GolfSnapshot, GolfEvent>
{
  public readonly id = 'golf';
  public readonly name = 'Mini-Golf';

  private rapierReady = false;
  private world: RAPIER_TYPES.World | null = null;
  private ballBody: RAPIER_TYPES.RigidBody | null = null;
  private obstacleBodies = new Map<string, RAPIER_TYPES.RigidBody>();

  private players: GolfPlayerSnapshot[] = [];
  private holeIndex = 0;
  private activePlayerIndex = 0;
  private phase: GolfPhase = 'aiming';
  private aimAngleRad = 0;
  private baseAimToCupRad = 0;
  private powerPreview = 0;
  private courseTimeSec = 0;
  private accumSec = 0;
  private settleTimer = 0;
  private phaseTimer = 0;
  private lastSafePos: { x: number; y: number; z: number } = {
    x: 0,
    y: GOLF_CONSTANTS.BALL_RADIUS,
    z: 2.8,
  };
  private lastCallout: string | null = null;
  private events: GolfEvent[] = [];
  private lastSpeed = 0;
  private prevVelX = 0;
  private prevVelZ = 0;
  private bounceCooldown = 0;
  private playerBallPositions: Array<{ x: number; y: number; z: number } | null> = [];
  private playerHoleDone: boolean[] = [];

  public async init(config?: GolfConfig): Promise<void> {
    if (!this.rapierReady) {
      await ensureRapierInitialized();
      this.rapierReady = true;
    }
    this.reset(config);
  }

  public reset(config?: GolfConfig): void {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    const list: GolfPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    this.players = list.map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[idx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[idx % defaultColors.length]!,
      holeStrokes: Array(GOLF_HOLES.length).fill(null) as Array<number | null>,
      currentHoleStrokes: 0,
      totalStrokes: 0,
      relativeToPar: 0,
    }));

    this.holeIndex = clamp((config?.startHole ?? 1) - 1, 0, GOLF_HOLES.length - 1);
    this.activePlayerIndex = 0;
    this.phase = 'aiming';
    this.courseTimeSec = 0;
    this.accumSec = 0;
    this.settleTimer = 0;
    this.phaseTimer = 0;
    this.lastCallout = null;
    this.events = [];
    this.powerPreview = 0;

    if (this.rapierReady) {
      this.loadHole(this.holeIndex);
    }
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: { name?: string; characterId?: CharacterId; themeColor?: ThemeColorId },
  ): void {
    const target = this.players.find((p) => p.playerId === playerId);
    if (!target) return;
    if (meta.name) target.name = meta.name;
    if (meta.characterId) target.characterId = meta.characterId;
    if (meta.themeColor) target.themeColor = meta.themeColor;
  }

  private computeAngleToCup(x: number, z: number, hole: GolfHoleDefinition): number {
    return Math.atan2(hole.cupPos.x - x, -(hole.cupPos.z - z));
  }

  public getBaseAimToCupRad(): number {
    return this.baseAimToCupRad;
  }

  public loadHole(index: number): void {
    this.holeIndex = clamp(index, 0, GOLF_HOLES.length - 1);
    const hole = GOLF_HOLES[this.holeIndex]!;
    this.playerBallPositions = this.players.map(() => ({
      x: hole.teePos.x,
      y: hole.teePos.y + GOLF_CONSTANTS.BALL_RADIUS,
      z: hole.teePos.z,
    }));
    this.playerHoleDone = this.players.map(() => false);
    this.players.forEach((p) => {
      p.currentHoleStrokes = 0;
    });
    this.activePlayerIndex = 0;
    this.baseAimToCupRad = this.computeAngleToCup(hole.teePos.x, hole.teePos.z, hole);
    this.aimAngleRad = this.baseAimToCupRad;
    this.lastCallout = null;
    this.phase = 'aiming';

    this.rebuildWorld(hole);
    this.placeBallAt(hole.teePos.x, hole.teePos.y + GOLF_CONSTANTS.BALL_RADIUS, hole.teePos.z);
    this.events.push({ type: 'HOLE_CHANGED', holeNumber: hole.number });
  }

  private rebuildWorld(hole: GolfHoleDefinition): void {
    const RAPIER = getRapierModule();
    if (this.world) {
      this.world.free();
    }
    this.obstacleBodies.clear();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world = world;

    // 1. Floor slabs
    for (const f of hole.floorRects) {
      const fb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(f.x, (f.y ?? 0) - 0.1, f.z),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(f.w / 2, 0.1, f.d / 2)
          .setFriction(0.65)
          .setRestitution(0.15),
        fb,
      );
    }

    // 2. Wooden bumper rails
    for (const w of hole.walls) {
      const h = w.height ?? GOLF_CONSTANTS.RAIL_HEIGHT;
      const th = w.thickness ?? GOLF_CONSTANTS.RAIL_THICKNESS;
      const ry = w.rotY ?? 0;
      const q = { x: 0, y: Math.sin(ry / 2), z: 0, w: Math.cos(ry / 2) };
      const wb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(w.x, (w.y ?? 0) + h / 2, w.z)
          .setRotation(q),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(w.length / 2, h / 2, th / 2)
          .setRestitution(0.76)
          .setFriction(0.25),
        wb,
      );
    }

    // 3. Bouncy cylindrical bumper posts
    for (const b of hole.bumpers) {
      const h = b.height ?? 0.24;
      const bb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, (b.y ?? 0) + h / 2, b.z),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(h / 2, b.radius)
          .setRestitution(0.95)
          .setFriction(0.1),
        bb,
      );
    }

    // 4. Kinematic moving obstacles (windmill blades, sliding gates)
    for (const obs of hole.movingObstacles) {
      const pose = evalMovingObstaclePose(obs, this.courseTimeSec);
      const q = { x: 0, y: 0, z: Math.sin(pose.rotZ / 2), w: Math.cos(pose.rotZ / 2) };
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(pose.x, pose.y, pose.z)
          .setRotation(q),
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(obs.w / 2, obs.h / 2, obs.d / 2)
          .setRestitution(0.82)
          .setFriction(0.2),
        body,
      );
      this.obstacleBodies.set(obs.id, body);
    }

    // 5. Golf ball
    const ball = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(hole.teePos.x, hole.teePos.y + GOLF_CONSTANTS.BALL_RADIUS, hole.teePos.z)
        .setLinearDamping(0.46)
        .setAngularDamping(0.55)
        .setCcdEnabled(true),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(GOLF_CONSTANTS.BALL_RADIUS)
        .setMass(0.046)
        .setFriction(0.45)
        .setRestitution(0.42),
      ball,
    );
    this.ballBody = ball;
  }

  private placeBallAt(x: number, y: number, z: number): void {
    if (!this.ballBody) return;
    this.ballBody.setTranslation({ x, y, z }, true);
    this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ballBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.lastSafePos = { x, y, z };
    this.prevVelX = 0;
    this.prevVelZ = 0;
    this.lastSpeed = 0;
  }

  public applyInput(input: GolfInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(
        input.players
          ? { players: input.players }
          : {
              players: this.players.map((p) => ({
                playerId: p.playerId,
                name: p.name,
                characterId: p.characterId,
                themeColor: p.themeColor,
              })),
            },
      );
      return;
    }

    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimAngleRad = input.aimAngleRad;
      if (input.powerPreview !== undefined) {
        this.powerPreview = clamp(input.powerPreview, 0, 1);
      }
      return;
    }

    if (input.type === 'GOLF_PUTT') {
      if (this.phase !== 'aiming' || !this.ballBody) return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;
      const power = clamp(input.putt.power, 0.12, 1.0);
      const speed =
        GOLF_CONSTANTS.MIN_PUTT_SPEED_MPS +
        power * (GOLF_CONSTANTS.MAX_PUTT_SPEED_MPS - GOLF_CONSTANTS.MIN_PUTT_SPEED_MPS);
      this.aimAngleRad = input.putt.aimAngleRad;
      this.powerPreview = 0;
      const vx = Math.sin(this.aimAngleRad) * speed;
      const vz = -Math.cos(this.aimAngleRad) * speed;
      const cur = this.ballBody.translation();
      this.lastSafePos = { x: cur.x, y: GOLF_CONSTANTS.BALL_RADIUS, z: cur.z };
      this.ballBody.setLinvel({ x: vx, y: 0, z: vz }, true);
      this.prevVelX = vx;
      this.prevVelZ = vz;
      active.currentHoleStrokes++;
      this.phase = 'rolling';
      this.settleTimer = 0;
      this.lastCallout = null;
      this.events.push({ type: 'BALL_PUTTED', playerId: active.playerId, power });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    this.courseTimeSec += dt;
    if (this.bounceCooldown > 0) this.bounceCooldown -= dt;

    const hole = GOLF_HOLES[this.holeIndex]!;
    // Update kinematic moving obstacles even during aiming so windmill visibly spins!
    for (const obs of hole.movingObstacles) {
      const body = this.obstacleBodies.get(obs.id);
      if (!body) continue;
      const pose = evalMovingObstaclePose(obs, this.courseTimeSec);
      const q = { x: 0, y: 0, z: Math.sin(pose.rotZ / 2), w: Math.cos(pose.rotZ / 2) };
      body.setNextKinematicTranslation({ x: pose.x, y: pose.y, z: pose.z });
      body.setNextKinematicRotation(q);
    }

    if (this.phase === 'cup_drop' || this.phase === 'water_reset') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= 1.25) {
        if (this.phase === 'water_reset') {
          if (this.isStrokeCapReached(hole)) {
            this.onBallSunk(hole);
            return;
          }
          this.placeBallAt(this.lastSafePos.x, this.lastSafePos.y, this.lastSafePos.z);
          this.baseAimToCupRad = this.computeAngleToCup(this.lastSafePos.x, this.lastSafePos.z, hole);
          this.aimAngleRad = this.baseAimToCupRad;
          this.phase = 'aiming';
        } else {
          this.advanceAfterCup();
        }
        this.phaseTimer = 0;
      }
      return;
    }

    if (!this.world || !this.ballBody) return;

    this.accumSec += dt;
    const fixed = GOLF_CONSTANTS.FIXED_DT;
    while (this.accumSec >= fixed) {
      this.accumSec -= fixed;
      this.world.step();

      if (this.phase === 'rolling') {
        const pos = this.ballBody.translation();
        const vel = this.ballBody.linvel();
        const speed = Math.hypot(vel.x, vel.z);
        this.lastSpeed = speed;

        // Detect sharp rail/bumper bounce via velocity delta
        const dv = Math.hypot(vel.x - this.prevVelX, vel.z - this.prevVelZ);
        if (dv > 1.2 && this.bounceCooldown <= 0) {
          this.bounceCooldown = 0.08;
          this.events.push({ type: 'RAIL_BOUNCE', speed: dv });
        }
        this.prevVelX = vel.x;
        this.prevVelZ = vel.z;

        // Water hazard check
        for (const wh of hole.waterHazards) {
          if (
            Math.abs(pos.x - wh.x) < wh.w / 2 &&
            Math.abs(pos.z - wh.z) < wh.d / 2
          ) {
            const active = this.players[this.activePlayerIndex];
            if (active) active.currentHoleStrokes++;
            this.lastCallout = 'WATER HAZARD! +1';
            this.events.push({ type: 'WATER_HAZARD', playerId: active?.playerId ?? '' });
            this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
            this.phase = 'water_reset';
            this.phaseTimer = 0;
            return;
          }
        }

        // Cup capture check!
        const distCup = Math.hypot(pos.x - hole.cupPos.x, pos.z - hole.cupPos.z);
        if (distCup <= GOLF_CONSTANTS.CUP_CAPTURE_DIST && speed <= GOLF_CONSTANTS.CUP_MAX_CAPTURE_SPEED) {
          this.onBallSunk(hole);
          return;
        }

        // Fell off island edge safety
        if (pos.y < -1.0) {
          if (this.isStrokeCapReached(hole)) {
            this.onBallSunk(hole);
            return;
          }
          this.placeBallAt(this.lastSafePos.x, this.lastSafePos.y, this.lastSafePos.z);
          this.baseAimToCupRad = this.computeAngleToCup(this.lastSafePos.x, this.lastSafePos.z, hole);
          this.aimAngleRad = this.baseAimToCupRad;
          this.phase = 'aiming';
          return;
        }

        // Settle check
        if (speed < 0.09) {
          this.settleTimer += fixed;
          if (this.settleTimer >= 0.35) {
            this.ballBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
            this.onStrokeSettled(hole);
            return;
          }
        } else {
          this.settleTimer = 0;
        }
      }
    }
  }

  private onBallSunk(hole: GolfHoleDefinition): void {
    const active = this.players[this.activePlayerIndex]!;
    const strokes = Math.max(1, active.currentHoleStrokes);
    active.holeStrokes[this.holeIndex] = strokes;
    active.totalStrokes += strokes;
    active.relativeToPar += strokes - hole.par;
    this.playerHoleDone[this.activePlayerIndex] = true;

    const diff = strokes - hole.par;
    const callout =
      strokes === 1
        ? 'HOLE IN ONE!'
        : diff <= -2
          ? 'EAGLE!'
          : diff === -1
            ? 'BIRDIE!'
            : diff === 0
              ? 'PAR!'
              : diff === 1
                ? 'BOGEY'
                : `+${diff}`;
    this.lastCallout = callout;
    this.placeBallAt(hole.cupPos.x, hole.cupPos.y - 0.05, hole.cupPos.z);
    this.events.push({
      type: 'CUP_SUNK',
      playerId: active.playerId,
      strokes,
      par: hole.par,
      callout,
    });
    this.phase = 'cup_drop';
    this.phaseTimer = 0;
  }

  /** Stroke cap (par + 4) so party pace stays lively. */
  private isStrokeCapReached(hole: GolfHoleDefinition): boolean {
    return (this.players[this.activePlayerIndex]?.currentHoleStrokes ?? 0) >= hole.par + 4;
  }

  private onStrokeSettled(hole: GolfHoleDefinition): void {
    const active = this.players[this.activePlayerIndex]!;
    const pos = this.ballBody!.translation();
    this.playerBallPositions[this.activePlayerIndex] = {
      x: pos.x,
      y: GOLF_CONSTANTS.BALL_RADIUS,
      z: pos.z,
    };

    if (this.isStrokeCapReached(hole)) {
      this.onBallSunk(hole);
      return;
    }

    // Rotate to next unfinished player on this hole
    this.selectNextActivePlayer(hole);
    this.phase = 'aiming';
  }

  private advanceAfterCup(): void {
    const hole = GOLF_HOLES[this.holeIndex]!;
    if (this.playerHoleDone.every(Boolean)) {
      if (this.holeIndex + 1 < GOLF_HOLES.length) {
        this.loadHole(this.holeIndex + 1);
      } else {
        this.phase = 'game_over';
        const winner = [...this.players].sort((a, b) => a.totalStrokes - b.totalStrokes)[0]!;
        this.events.push({
          type: 'GAME_OVER',
          winnerPlayerId: winner.playerId,
          players: this.players.map((p) => ({ ...p, holeStrokes: [...p.holeStrokes] })),
        });
      }
      return;
    }
    this.selectNextActivePlayer(hole);
    this.phase = 'aiming';
  }

  private selectNextActivePlayer(hole: GolfHoleDefinition): void {
    for (let step = 1; step <= this.players.length; step++) {
      const next = (this.activePlayerIndex + step) % this.players.length;
      if (!this.playerHoleDone[next]) {
        this.activePlayerIndex = next;
        const bp = this.playerBallPositions[next] ?? {
          x: hole.teePos.x,
          y: GOLF_CONSTANTS.BALL_RADIUS,
          z: hole.teePos.z,
        };
        this.placeBallAt(bp.x, bp.y, bp.z);
        this.baseAimToCupRad = this.computeAngleToCup(bp.x, bp.z, hole);
        this.aimAngleRad = this.baseAimToCupRad;
        return;
      }
    }
  }

  public getSnapshot(): GolfSnapshot {
    const hole = GOLF_HOLES[this.holeIndex]!;
    const pos = this.ballBody ? this.ballBody.translation() : hole.teePos;
    const dist = Math.hypot(pos.x - hole.cupPos.x, pos.z - hole.cupPos.z);
    const active = this.players[this.activePlayerIndex];

    return {
      phase: this.phase,
      holeIndex: this.holeIndex,
      holeNumber: hole.number,
      holeName: hole.name,
      par: hole.par,
      totalHoles: GOLF_HOLES.length,
      holeDef: hole,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, holeStrokes: [...p.holeStrokes] })),
      ballPos: { x: pos.x, y: pos.y, z: pos.z },
      ballSpeed: this.lastSpeed,
      aimAngleRad: this.aimAngleRad,
      baseAimToCupRad: this.baseAimToCupRad,
      powerPreview: this.powerPreview,
      distanceToCupM: Number(dist.toFixed(2)),
      courseTimeSec: this.courseTimeSec,
      movingObstacles: hole.movingObstacles.map((o) => {
        const p = evalMovingObstaclePose(o, this.courseTimeSec);
        return { id: o.id, x: p.x, y: p.y, z: p.z, rotZ: p.rotZ };
      }),
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): GolfEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    if (this.world) {
      this.world.free();
      this.world = null;
    }
    this.ballBody = null;
    this.obstacleBodies.clear();
  }
}
