import {
  type CharacterId,
  type DartReleasePayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import {
  DARTS_CONSTANTS,
  type DartHitScore,
  type DartsCallout,
  scoreDartHit,
} from './darts-scoring.js';
import type { SportModule } from './sport-module.js';

export type DartsPhase = 'aiming' | 'flying' | 'impact' | 'turn_end' | 'game_over';

export interface DartsPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface DartsConfig {
  players: DartsPlayerConfig[];
  maxRounds?: number;
}

export interface DartsRoundRecord {
  roundNumber: number;
  darts: DartHitScore[];
  roundTotal: number;
}

export interface DartsPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  rounds: DartsRoundRecord[];
  currentTurnScore: number;
  totalScore: number;
}

export interface StuckDart {
  id: number;
  playerId: string;
  themeColor: ThemeColorId;
  x: number; // board-local X relative to bullseye
  y: number; // board-local Y relative to bullseye
  hit: DartHitScore;
}

export interface FlyingDart {
  playerId: string;
  themeColor: ThemeColorId;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  progress: number; // 0..1
  x: number;
  y: number;
  z: number;
  pitchRad: number;
  plannedHit: DartHitScore;
}

export interface DartsSnapshot {
  phase: DartsPhase;
  round: number;
  maxRounds: number;
  dartInTurn: number; // 1..3
  activePlayerIndex: number;
  activePlayerId: string;
  players: DartsPlayerSnapshot[];
  aimX: number;
  aimY: number;
  spreadRadius: number;
  isHolding: boolean;
  powerPreview: number;
  flyingDart: FlyingDart | null;
  stuckDarts: StuckDart[];
  lastHit: DartHitScore | null;
  lastCallout: DartsCallout | null;
  isGameFinished: boolean;
}

export type DartsInput =
  | {
      type: 'AIM_UPDATE';
      aimX: number;
      aimY: number;
      powerPreview?: number;
      isHolding?: boolean;
    }
  | {
      type: 'DART_RELEASE';
      release: DartReleasePayload;
    }
  | {
      type: 'RESET_GAME';
      players?: DartsPlayerConfig[];
    };

export type DartsEvent =
  | {
      type: 'DART_THROWN';
      playerId: string;
      targetX: number;
      targetY: number;
    }
  | {
      type: 'DART_HIT';
      playerId: string;
      hit: DartHitScore;
      callout: DartsCallout | null;
      turnScore: number;
    }
  | {
      type: 'TURN_COMPLETE';
      playerId: string;
      round: number;
      turnScore: number;
    }
  | {
      type: 'GAME_OVER';
      winnerPlayerId: string;
      players: DartsPlayerSnapshot[];
    };

/**
 * Headless deterministic Darts SportModule (5-Round Party High-Score, 1–4 players).
 */
export class DartsSportModule
  implements SportModule<DartsConfig, DartsInput, DartsSnapshot, DartsEvent>
{
  public readonly id = 'darts';
  public readonly name = 'Darts';

  private players: DartsPlayerSnapshot[] = [];
  private maxRounds: number = DARTS_CONSTANTS.MAX_ROUNDS;
  private phase: DartsPhase = 'aiming';
  private round = 1;
  private activePlayerIndex = 0;
  private currentTurnDarts: DartHitScore[] = [];
  private stuckDarts: StuckDart[] = [];
  private nextDartId = 1;
  private flyingDart: FlyingDart | null = null;
  private aimX = 0;
  private aimY = 0;
  private aimClock = 0;
  private swayX = 0;
  private swayY = 0;
  private throwNonce = 0;
  private isHolding = false;
  private powerPreview = 0;
  private phaseTimer = 0;
  private currentImpactHoldS: number = DARTS_CONSTANTS.IMPACT_HOLD_S;
  private lastHit: DartHitScore | null = null;
  private lastCallout: DartsCallout | null = null;
  private events: DartsEvent[] = [];

  public async init(config?: DartsConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: DartsConfig): void {
    this.maxRounds = config?.maxRounds ?? DARTS_CONSTANTS.MAX_ROUNDS;
    const list: DartsPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    this.players = list.map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[idx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[idx % defaultColors.length]!,
      rounds: [],
      currentTurnScore: 0,
      totalScore: 0,
    }));

    this.phase = 'aiming';
    this.round = 1;
    this.activePlayerIndex = 0;
    this.currentTurnDarts = [];
    this.stuckDarts = [];
    this.flyingDart = null;
    this.aimX = 0;
    this.aimY = 0;
    this.aimClock = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.throwNonce = 0;
    this.currentImpactHoldS = DARTS_CONSTANTS.IMPACT_HOLD_S;
    this.isHolding = false;
    this.powerPreview = 0;
    this.phaseTimer = 0;
    this.lastHit = null;
    this.lastCallout = null;
    this.events = [];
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

  public applyInput(input: DartsInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players, maxRounds: this.maxRounds } : { players: this.players.map((p) => ({ playerId: p.playerId, name: p.name, characterId: p.characterId, themeColor: p.themeColor })), maxRounds: this.maxRounds });
      return;
    }

    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimX = clamp(input.aimX, -0.24, 0.24);
      this.aimY = clamp(input.aimY, -0.24, 0.24);
      if (input.isHolding !== undefined) {
        this.isHolding = input.isHolding;
      }
      if (input.powerPreview !== undefined) {
        this.powerPreview = clamp(input.powerPreview, 0, 1);
      }
      return;
    }

    if (input.type === 'DART_RELEASE') {
      if (this.phase !== 'aiming') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      const r = input.release;
      // Sweet spot power is ~0.74; gentle vertical drop/lift gives realistic feel without punishing players
      const verticalBias = clamp((r.power - 0.74) * 0.045, -0.025, 0.020);
      let targetX: number;
      let targetY: number;
      if (r.stability >= 0.99) {
        // Deterministic exact-shot path for automated scoring assertions
        targetX = clamp(r.aimX, -0.26, 0.26);
        targetY = clamp(r.aimY + verticalBias, -0.26, 0.26);
      } else {
        // Real gameplay throw: live tremor offset + scatter inside the wider reticle zone
        const spreadR = clamp(0.016 + (1 - clamp(r.stability, 0.4, 0.98)) * 0.042, 0.014, 0.038);
        const seed1 =
          Math.sin(++this.throwNonce * 12.9898 + r.clientTimestampMs * 0.017 + this.aimClock * 7.13) *
          43758.5453;
        const seed2 =
          Math.sin(this.throwNonce * 78.233 + r.clientTimestampMs * 0.031 + this.aimClock * 11.37) *
          24634.6345;
        const u1 = seed1 - Math.floor(seed1);
        const u2 = seed2 - Math.floor(seed2);
        const ang = u1 * Math.PI * 2;
        const rad = Math.pow(u2, 0.72) * spreadR;
        targetX = clamp(r.aimX + this.swayX + Math.cos(ang) * rad, -0.26, 0.26);
        targetY = clamp(r.aimY + this.swayY + verticalBias + Math.sin(ang) * rad, -0.26, 0.26);
      }
      const plannedHit = scoreDartHit(targetX, targetY);

      this.aimX = clamp(r.aimX, -0.24, 0.24);
      this.aimY = clamp(r.aimY, -0.24, 0.24);
      this.isHolding = false;
      this.powerPreview = 0;

      this.flyingDart = {
        playerId: active.playerId,
        themeColor: active.themeColor,
        startX: targetX * 0.35 + 0.14,
        startY: DARTS_CONSTANTS.BULL_Y - 0.14,
        startZ: -0.45,
        targetX,
        targetY: DARTS_CONSTANTS.BULL_Y + targetY,
        targetZ: DARTS_CONSTANTS.BOARD_Z,
        progress: 0,
        x: targetX * 0.35 + 0.14,
        y: DARTS_CONSTANTS.BULL_Y - 0.14,
        z: -0.45,
        pitchRad: 0.12,
        plannedHit,
      };

      this.phase = 'flying';
      this.phaseTimer = 0;
      this.events.push({
        type: 'DART_THROWN',
        playerId: active.playerId,
        targetX,
        targetY,
      });
    }
  }

  private updateAimSway(): void {
    const swayAmp = this.isHolding ? 0.013 : 0.019;
    const t = this.aimClock;
    this.swayX =
      (Math.sin(t * 2.4 + 0.5) * 0.52 +
        Math.sin(t * 5.9 + 1.7) * 0.30 +
        Math.sin(t * 11.7 + 0.3) * 0.18) *
      swayAmp;
    this.swayY =
      (Math.cos(t * 2.1 + 1.2) * 0.52 +
        Math.sin(t * 5.3 + 2.6) * 0.30 +
        Math.cos(t * 10.9 + 1.4) * 0.18) *
      swayAmp;
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'aiming') {
      this.aimClock += dt;
      this.updateAimSway();
      return;
    }

    if (this.phase === 'flying' && this.flyingDart) {
      this.flyingDart.progress = Math.min(
        1,
        this.flyingDart.progress + dt / DARTS_CONSTANTS.FLIGHT_DURATION_S,
      );
      const t = this.flyingDart.progress;
      // Graceful parabolic arc peaking +0.11m mid-flight
      const arc = 4 * t * (1 - t) * 0.11;
      this.flyingDart.x =
        this.flyingDart.startX + (this.flyingDart.targetX - this.flyingDart.startX) * t;
      this.flyingDart.y =
        this.flyingDart.startY + (this.flyingDart.targetY - this.flyingDart.startY) * t + arc;
      this.flyingDart.z =
        this.flyingDart.startZ + (this.flyingDart.targetZ - this.flyingDart.startZ) * t;
      // Tangent pitch tilts up at release, slightly nose-down on impact
      this.flyingDart.pitchRad = (1 - 2 * t) * 0.22;

      if (t >= 1) {
        this.onDartImpact();
      }
      return;
    }

    if (this.phase === 'impact') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= this.currentImpactHoldS) {
        this.phase = 'aiming';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.phase === 'turn_end') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= DARTS_CONSTANTS.TURN_END_HOLD_S) {
        this.advanceToNextTurn();
      }
    }
  }

  private onDartImpact(): void {
    const fd = this.flyingDart;
    const active = this.players[this.activePlayerIndex];
    this.flyingDart = null;
    if (!fd || !active) {
      this.phase = 'aiming';
      return;
    }

    const hit = fd.plannedHit;
    const localY = fd.targetY - DARTS_CONSTANTS.BULL_Y;

    this.stuckDarts.push({
      id: this.nextDartId++,
      playerId: active.playerId,
      themeColor: active.themeColor,
      x: fd.targetX,
      y: localY,
      hit,
    });

    this.currentTurnDarts.push(hit);
    const turnScore = this.currentTurnDarts.reduce((sum, d) => sum + d.score, 0);
    active.currentTurnScore = turnScore;
    active.totalScore += hit.score;
    this.lastHit = hit;

    let callout: DartsCallout | null = null;
    if (this.currentTurnDarts.length === DARTS_CONSTANTS.DARTS_PER_TURN && turnScore === 180) {
      callout = '180!';
    } else if (
      this.currentTurnDarts.length === DARTS_CONSTANTS.DARTS_PER_TURN &&
      turnScore >= 100
    ) {
      callout = 'HIGH TON!';
    } else if (hit.ring === 'bullseye') {
      callout = 'BULLSEYE!';
    } else if (hit.ring === 'outer_bull') {
      callout = 'BULL!';
    } else if (hit.ring === 'triple') {
      callout = 'TRIPLE!';
    } else if (hit.ring === 'double') {
      callout = 'DOUBLE!';
    } else if (hit.ring === 'miss') {
      callout = 'MISS!';
    }
    this.lastCallout = callout;

    this.events.push({
      type: 'DART_HIT',
      playerId: active.playerId,
      hit,
      callout,
      turnScore,
    });

    if (this.currentTurnDarts.length >= DARTS_CONSTANTS.DARTS_PER_TURN) {
      active.rounds.push({
        roundNumber: this.round,
        darts: [...this.currentTurnDarts],
        roundTotal: turnScore,
      });
      this.events.push({
        type: 'TURN_COMPLETE',
        playerId: active.playerId,
        round: this.round,
        turnScore,
      });
      this.phase = 'turn_end';
      this.phaseTimer = 0;
    } else {
      const isEmotionalHit =
        hit.ring === 'bullseye' ||
        hit.ring === 'outer_bull' ||
        hit.ring === 'triple' ||
        hit.ring === 'miss';
      this.currentImpactHoldS = isEmotionalHit
        ? DARTS_CONSTANTS.REACTION_IMPACT_HOLD_S
        : DARTS_CONSTANTS.IMPACT_HOLD_S;
      this.phase = 'impact';
      this.phaseTimer = 0;
    }
  }

  private advanceToNextTurn(): void {
    this.currentTurnDarts = [];
    this.stuckDarts = [];
    this.lastHit = null;
    const prevPlayer = this.players[this.activePlayerIndex];
    if (prevPlayer) prevPlayer.currentTurnScore = 0;

    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.phase = 'aiming';
      this.phaseTimer = 0;
      this.lastCallout = null;
      return;
    }

    if (this.round < this.maxRounds) {
      this.round++;
      this.activePlayerIndex = 0;
      this.phase = 'aiming';
      this.phaseTimer = 0;
      this.lastCallout = null;
      return;
    }

    // Match Complete!
    this.phase = 'game_over';
    const winner = [...this.players].sort((a, b) => b.totalScore - a.totalScore)[0]!;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: winner.playerId,
      players: this.players.map((p) => ({
        ...p,
        rounds: p.rounds.map((r) => ({ ...r, darts: [...r.darts] })),
      })),
    });
  }

  public getSnapshot(): DartsSnapshot {
    const active = this.players[this.activePlayerIndex];
    return {
      phase: this.phase,
      round: this.round,
      maxRounds: this.maxRounds,
      dartInTurn: Math.min(DARTS_CONSTANTS.DARTS_PER_TURN, this.currentTurnDarts.length + 1),
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({
        ...p,
        rounds: p.rounds.map((r) => ({ ...r, darts: [...r.darts] })),
      })),
      aimX: clamp(this.aimX + this.swayX, -0.24, 0.24),
      aimY: clamp(this.aimY + this.swayY, -0.24, 0.24),
      spreadRadius: this.isHolding ? 0.031 : 0.039,
      isHolding: this.isHolding,
      powerPreview: this.powerPreview,
      flyingDart: this.flyingDart ? { ...this.flyingDart } : null,
      stuckDarts: this.stuckDarts.map((d) => ({ ...d })),
      lastHit: this.lastHit,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): DartsEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.players = [];
    this.stuckDarts = [];
    this.flyingDart = null;
  }
}
