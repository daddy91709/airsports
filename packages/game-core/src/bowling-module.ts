import { type BowlReleasePayload, clamp } from '@airsports/protocol';
import { BOWLING_CONSTANTS } from './constants.js';
import {
  type BallPhysicsSnapshot,
  BowlingPhysicsWorld,
  type PinPhysicsSnapshot,
  type Vec3,
} from './bowling-physics.js';
import {
  BowlingScorer,
  type PlayerConfig,
  type PlayerScoreState,
  type RollRecordResult,
} from './scoring.js';
import type { SportModule } from './sport-module.js';

export type BowlingPhase = 'aiming' | 'rolling' | 'resetting' | 'game_over';

export interface BowlingConfig {
  players?: PlayerConfig[];
  /** Optional deterministic match seed for Ghost Replays and remote turn sync. */
  seed?: number;
}

export interface BowlReleaseLogEntry {
  throwIndex: number;
  playerId: string;
  frame: number;
  roll: number;
  seed: number;
  release: BowlReleasePayload;
}

export type BowlingInput =
  | {
      type: 'AIM_UPDATE';
      lateralOffsetM: number;
      aimAngleRad: number;
      spinRpm: number;
      swingProgress?: number;
    }
  | {
      type: 'NUDGE_LATERAL';
      deltaM: number;
    }
  | {
      type: 'BOWL_RELEASE';
      release: BowlReleasePayload;
    }
  | {
      type: 'RESET_GAME';
      players?: PlayerConfig[];
    };

export interface BowlingAimState {
  lateralOffsetM: number;
  aimAngleRad: number;
  spinRpm: number;
  swingProgress: number;
}

export interface BowlingSnapshot {
  phase: BowlingPhase;
  matchSeed: number;
  activePlayerId: string;
  activePlayerIndex: number;
  players: PlayerScoreState[];
  isGameFinished: boolean;
  aim: BowlingAimState;
  ball: BallPhysicsSnapshot;
  pins: PinPhysicsSnapshot[];
  /** Snapshot of pin positions/states right before the pinsetter animation began. */
  preResetPins: PinPhysicsSnapshot[];
  /** True when the pinsetter will sweep all pins and lower a fresh 10-pin rack. */
  pendingFullReset: boolean;
  /** 0..1 progress of pinsetter sweep animation during 'resetting' phase. */
  sweepProgress: number;
  lastCallout: RollRecordResult['callout'];
  calloutTimer: number;
  ballTrail: Vec3[];
  /** Clean serializable throw log for Ghost Replays and remote match sync. */
  throwLog: BowlReleaseLogEntry[];
}

export type BowlingEvent =
  | { type: 'BALL_LAUNCHED'; release: BowlReleasePayload; playerId: string }
  | { type: 'BALL_GUTTER'; position: Vec3; impulse: number }
  | { type: 'PIN_IMPACT'; kind: 'ball_pin' | 'pin_pin'; impulse: number; position: Vec3; pinNumber?: number }
  | { type: 'PINSETTER_STAGE'; stage: 'sweep_start' | 'pins_set'; fullReset: boolean }
  | { type: 'ROLL_SCORED'; result: RollRecordResult }
  | { type: 'TURN_READY'; playerId: string; frame: number; roll: number }
  | { type: 'GAME_OVER'; scoreboard: PlayerScoreState[] };

/**
 * Complete headless Bowling SportModule: owns Rapier3D physics, 10-frame scoring,
 * turn lifecycle, and sweeper timing. Zero Three.js or DOM dependencies.
 */
export class BowlingSportModule
  implements SportModule<BowlingConfig, BowlingInput, BowlingSnapshot, BowlingEvent>
{
  public readonly id = 'bowling';
  public readonly name = 'Bowling';

  private physics = new BowlingPhysicsWorld();
  private scorer = new BowlingScorer();
  private phase: BowlingPhase = 'aiming';
  private accumulator = 0;
  private events: BowlingEvent[] = [];

  private aim: BowlingAimState = {
    lateralOffsetM: 0,
    aimAngleRad: 0,
    spinRpm: 0,
    swingProgress: 0,
  };

  private sweepElapsed = 0;
  private sweepStartEmitted = false;
  private pinsSetEmitted = false;
  private preResetPins: PinPhysicsSnapshot[] = [];
  private pendingFullReset = true;
  private lastCallout: RollRecordResult['callout'] = null;
  private calloutTimer = 0;
  private ballTrail: Vec3[] = [];
  private trailSampleAccum = 0;
  private matchSeed = 1;
  private throwLog: BowlReleaseLogEntry[] = [];
  private currentPlayers: PlayerConfig[] = [
    { playerId: 'p1', name: 'Player 1', accountId: null },
  ];

  public async init(config?: BowlingConfig): Promise<void> {
    await this.physics.init();
    this.reset(config);
  }

  public reset(config?: BowlingConfig): void {
    if (config?.players && config.players.length > 0) {
      this.currentPlayers = config.players;
    }
    this.matchSeed =
      typeof config?.seed === 'number' && Number.isFinite(config.seed)
        ? Math.floor(config.seed) >>> 0
        : (Date.now() & 0x7fffffff) || 1;
    this.throwLog = [];
    this.scorer.reset(this.currentPlayers);
    this.physics.resetFullRack();
    this.aim = {
      lateralOffsetM: 0,
      aimAngleRad: 0,
      spinRpm: 0,
      swingProgress: 0,
    };
    this.physics.parkBall(this.aim.lateralOffsetM);
    this.phase = 'aiming';
    this.accumulator = 0;
    this.sweepElapsed = 0;
    this.sweepStartEmitted = false;
    this.pinsSetEmitted = false;
    this.preResetPins = [];
    this.pendingFullReset = true;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.ballTrail = [];
    this.events = [];

    const active = this.scorer.getActivePlayer();
    this.events.push({
      type: 'TURN_READY',
      playerId: active.playerId,
      frame: active.currentFrame,
      roll: active.currentRollInFrame,
    });
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<PlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): boolean {
    const idx = this.currentPlayers.findIndex((p) => p.playerId === playerId);
    if (idx >= 0) {
      const existing = this.currentPlayers[idx]!;
      this.currentPlayers[idx] = {
        ...existing,
        ...(meta.name !== undefined ? { name: meta.name } : {}),
        ...(meta.characterId !== undefined ? { characterId: meta.characterId } : {}),
        ...(meta.themeColor !== undefined ? { themeColor: meta.themeColor } : {}),
      };
    }
    return this.scorer.updatePlayerMetadata(playerId, meta);
  }

  public applyInput(input: BowlingInput): void {
    switch (input.type) {
      case 'RESET_GAME': {
        this.reset({ players: input.players });
        return;
      }
      case 'AIM_UPDATE': {
        if (this.phase !== 'aiming') return;
        const C = BOWLING_CONSTANTS;
        this.aim.lateralOffsetM = clamp(
          input.lateralOffsetM,
          -C.BALL_MAX_LATERAL_OFFSET,
          C.BALL_MAX_LATERAL_OFFSET,
        );
        this.aim.aimAngleRad = clamp(input.aimAngleRad, -C.BALL_MAX_AIM_RAD, C.BALL_MAX_AIM_RAD);
        this.aim.spinRpm = clamp(input.spinRpm, -C.BALL_MAX_SPIN_RPM, C.BALL_MAX_SPIN_RPM);
        this.aim.swingProgress = clamp(input.swingProgress ?? 0, 0, 1);
        this.physics.parkBall(this.aim.lateralOffsetM);
        return;
      }
      case 'NUDGE_LATERAL': {
        if (this.phase !== 'aiming') return;
        const C = BOWLING_CONSTANTS;
        this.aim.lateralOffsetM = clamp(
          this.aim.lateralOffsetM + input.deltaM,
          -C.BALL_MAX_LATERAL_OFFSET,
          C.BALL_MAX_LATERAL_OFFSET,
        );
        this.physics.parkBall(this.aim.lateralOffsetM);
        return;
      }
      case 'BOWL_RELEASE': {
        if (this.phase !== 'aiming') return;
        const active = this.scorer.getActivePlayer();
        const throwIndex = this.throwLog.length;
        const throwSeed =
          typeof input.release.seed === 'number' && Number.isFinite(input.release.seed)
            ? Math.floor(input.release.seed) >>> 0
            : (this.matchSeed + throwIndex * 2654435761) >>> 0;
        const r: BowlReleasePayload = { ...input.release, seed: throwSeed };

        this.aim.lateralOffsetM = clamp(
          r.lateralOffsetM,
          -BOWLING_CONSTANTS.BALL_MAX_LATERAL_OFFSET,
          BOWLING_CONSTANTS.BALL_MAX_LATERAL_OFFSET,
        );
        this.aim.aimAngleRad = clamp(
          r.aimAngleRad,
          -BOWLING_CONSTANTS.BALL_MAX_AIM_RAD,
          BOWLING_CONSTANTS.BALL_MAX_AIM_RAD,
        );
        this.aim.spinRpm = clamp(
          r.spinRpm,
          -BOWLING_CONSTANTS.BALL_MAX_SPIN_RPM,
          BOWLING_CONSTANTS.BALL_MAX_SPIN_RPM,
        );
        this.aim.swingProgress = 0;

        this.ballTrail = [];
        this.trailSampleAccum = 0;
        this.throwLog.push({
          throwIndex,
          playerId: active.playerId,
          frame: active.currentFrame,
          roll: active.currentRollInFrame,
          seed: throwSeed,
          release: r,
        });
        this.physics.launchBall({
          speedMps: r.speedMps,
          aimAngleRad: r.aimAngleRad,
          lateralOffsetM: r.lateralOffsetM,
          spinRpm: r.spinRpm,
          loft: r.loft,
        });
        this.phase = 'rolling';
        this.events.push({
          type: 'BALL_LAUNCHED',
          release: r,
          playerId: active.playerId,
        });
        return;
      }
    }
  }

  public step(dtSeconds: number): void {
    const clampedDt = clamp(dtSeconds, 0, BOWLING_CONSTANTS.MAX_ACCUMULATED_DT);
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - clampedDt);
      if (this.calloutTimer === 0) {
        this.lastCallout = null;
      }
    }

    if (this.phase === 'resetting') {
      this.sweepElapsed += clampedDt;
      const sp = clamp(this.sweepElapsed / BOWLING_CONSTANTS.SWEEP_DURATION_SECONDS, 0, 1);

      if (!this.sweepStartEmitted && sp >= 0.18) {
        this.sweepStartEmitted = true;
        this.events.push({
          type: 'PINSETTER_STAGE',
          stage: 'sweep_start',
          fullReset: this.pendingFullReset,
        });
      }
      if (!this.pinsSetEmitted && sp >= 0.80) {
        this.pinsSetEmitted = true;
        this.events.push({
          type: 'PINSETTER_STAGE',
          stage: 'pins_set',
          fullReset: this.pendingFullReset,
        });
      }

      if (this.sweepElapsed >= BOWLING_CONSTANTS.SWEEP_DURATION_SECONDS) {
        // Apply authoritative Rapier rack mutation at the end of the visual pinsetter cycle
        // so BowlingScene has exact preResetPins throughout [0..1] with zero popping.
        if (this.pendingFullReset) {
          this.physics.resetFullRack();
        } else {
          this.physics.clearFallenPins();
        }
        this.preResetPins = [];
        this.sweepElapsed = 0;
        this.sweepStartEmitted = false;
        this.pinsSetEmitted = false;
        this.ballTrail = [];
        this.aim.swingProgress = 0;
        this.physics.parkBall(this.aim.lateralOffsetM);

        if (this.scorer.isGameFinished()) {
          this.phase = 'game_over';
          this.events.push({
            type: 'GAME_OVER',
            scoreboard: this.scorer.getScoreboard().players,
          });
        } else {
          this.phase = 'aiming';
          const active = this.scorer.getActivePlayer();
          this.events.push({
            type: 'TURN_READY',
            playerId: active.playerId,
            frame: active.currentFrame,
            roll: active.currentRollInFrame,
          });
        }
      }
      return;
    }

    if (this.phase !== 'rolling') {
      return;
    }

    this.accumulator += clampedDt;
    while (this.accumulator >= BOWLING_CONSTANTS.FIXED_DT) {
      this.physics.stepFixed();
      this.accumulator -= BOWLING_CONSTANTS.FIXED_DT;

      this.trailSampleAccum += BOWLING_CONSTANTS.FIXED_DT;
      if (this.trailSampleAccum >= 1 / 40) {
        this.trailSampleAccum = 0;
        const b = this.physics.getBallSnapshot();
        if (!b.inPit && this.ballTrail.length < 180) {
          this.ballTrail.push({ ...b.position });
        }
      }

      for (const impact of this.physics.drainImpacts()) {
        if (impact.kind === 'gutter') {
          this.events.push({
            type: 'BALL_GUTTER',
            position: impact.position,
            impulse: impact.impulse,
          });
        } else {
          this.events.push({
            type: 'PIN_IMPACT',
            kind: impact.kind,
            impulse: impact.impulse,
            position: impact.position,
            pinNumber: impact.pinNumber,
          });
        }
      }

      if (this.physics.isRollSettled()) {
        this.finishRoll();
        this.accumulator = 0;
        break;
      }
    }
  }

  private finishRoll(): void {
    const prePins = this.physics.getPinSnapshots();
    this.preResetPins = prePins.map((p) => ({
      ...p,
      position: { ...p.position },
      rotation: { ...p.rotation },
    }));
    const fallenCount = this.physics.getFallenThisRollCount();
    const standingPinNumbers = this.physics.getStandingPinNumbers();
    const result = this.scorer.recordRoll(fallenCount, standingPinNumbers);
    this.pendingFullReset = result.needsFullRackReset;
    this.lastCallout = result.callout;
    this.calloutTimer = result.callout ? 2.6 : 0;

    this.events.push({
      type: 'ROLL_SCORED',
      result,
    });

    this.phase = 'resetting';
    this.sweepElapsed = 0;
    this.sweepStartEmitted = false;
    this.pinsSetEmitted = false;
  }

  public getSnapshot(): BowlingSnapshot {
    const board = this.scorer.getScoreboard();
    return {
      phase: this.phase,
      matchSeed: this.matchSeed,
      activePlayerId: board.activePlayerId,
      activePlayerIndex: board.activePlayerIndex,
      players: board.players,
      isGameFinished: board.isGameFinished,
      aim: { ...this.aim },
      ball: this.physics.getBallSnapshot(),
      pins: this.physics.getPinSnapshots(),
      preResetPins: this.preResetPins,
      pendingFullReset: this.pendingFullReset,
      sweepProgress:
        this.phase === 'resetting'
          ? clamp(this.sweepElapsed / BOWLING_CONSTANTS.SWEEP_DURATION_SECONDS, 0, 1)
          : 0,
      lastCallout: this.lastCallout,
      calloutTimer: this.calloutTimer,
      ballTrail: this.ballTrail,
      throwLog: [...this.throwLog],
    };
  }

  public drainEvents(): BowlingEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.physics.dispose();
  }
}
