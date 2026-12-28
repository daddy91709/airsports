import {
  type BasketballShotPayload,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const BASKETBALL_CONSTANTS = {
  HOOP_X: 0,
  HOOP_Y: 3.05,
  HOOP_Z: -4.2,
  BACKBOARD_Z: -4.62,
  BALL_RADIUS: 0.12,
  RELEASE_Y: 1.48,
  BALLS_PER_RACK: 3, // Last ball on regular racks is golden; ALL 3 balls on chosen Money Rack are golden (2 pts each!)
  IDEAL_POWER: 0.72,
  GRAB_DURATION_S: 0.28,
  FLIGHT_DURATION_S: 0.86,
  RESULT_PAUSE_S: 0.95,
} as const;

export interface BasketballSpotDef {
  index: number;
  name: string;
  x: number;
  z: number;
}

/** 5 iconic 3-point arc shootout racks around the Sunset Rooftop Street Court. */
export const BASKETBALL_SPOTS: readonly BasketballSpotDef[] = [
  { index: 0, name: 'Left Corner', x: -3.6, z: -2.9 },
  { index: 1, name: 'Left Wing', x: -2.6, z: -0.6 },
  { index: 2, name: 'Top of Key', x: 0.0, z: 0.65 },
  { index: 3, name: 'Right Wing', x: 2.6, z: -0.6 },
  { index: 4, name: 'Right Corner', x: 3.6, z: -2.9 },
] as const;

export type ShotOutcomeKind = 'swish' | 'bank' | 'money' | 'rim_out' | 'airball';

export interface ShotOutcome {
  made: boolean;
  points: number;
  kind: ShotOutcomeKind;
  callout: string;
  landX: number;
  landZ: number;
}

export function evaluateBasketballShot(
  shot: BasketballShotPayload,
  isMoneyBall: boolean,
): ShotOutcome {
  const errAim = Math.abs(shot.aimAngleRad);
  const errPow = shot.power - BASKETBALL_CONSTANTS.IDEAL_POWER;
  const absPow = Math.abs(errPow);

  // Clean swish window (generous & fun party tuning!)
  if (errAim <= 0.085 && absPow <= 0.11) {
    return {
      made: true,
      points: isMoneyBall ? 2 : 1,
      kind: isMoneyBall ? 'money' : 'swish',
      callout: isMoneyBall ? 'MONEY BALL! +2' : 'SWISH! +1',
      landX: BASKETBALL_CONSTANTS.HOOP_X,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z,
    };
  }

  // Bank shot window (slightly long, straight!)
  if (errAim <= 0.095 && errPow > 0.11 && errPow <= 0.21) {
    return {
      made: true,
      points: isMoneyBall ? 2 : 1,
      kind: isMoneyBall ? 'money' : 'bank',
      callout: isMoneyBall ? 'BANK MONEY! +2' : 'BANK SHOT! +1',
      landX: BASKETBALL_CONSTANTS.HOOP_X,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z - 0.12,
    };
  }

  // Rim bounce out
  if (errAim <= 0.18 && absPow <= 0.26) {
    return {
      made: false,
      points: 0,
      kind: 'rim_out',
      callout: 'RIM OUT!',
      landX: Math.sign(shot.aimAngleRad || 1) * 0.65,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z + 0.85,
    };
  }

  // Airball miss
  return {
    made: false,
    points: 0,
    kind: 'airball',
    callout: 'AIRBALL!',
    landX: Math.sin(shot.aimAngleRad) * 2.2,
    landZ: BASKETBALL_CONSTANTS.HOOP_Z + (errPow < 0 ? 1.45 : -0.9),
  };
}

export interface BasketballPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface BasketballConfig {
  players: BasketballPlayerConfig[];
}

export interface BasketballPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  moneyRackIndex: number | null; // 0..4 chosen from overhead court picker!
  rackScores: Array<number | null>; // length 5
  totalScore: number;
  streak: number;
  makes: number;
  attempts: number;
}

export type BasketballPhase =
  | 'pick_money_rack'
  | 'ready'
  | 'grabbing'
  | 'holding'
  | 'flying'
  | 'result'
  | 'game_over';

export interface BasketballSnapshot {
  phase: BasketballPhase;
  spotIndex: number; // 0..4
  spotName: string;
  spotPos: { x: number; z: number };
  ballInRack: number; // 1..3
  isMoneyBall: boolean;
  moneyRackIndex: number | null;
  hoveredRackIndex: number | null;
  grabProgress: number; // 0..1 pickup animation progress
  rackBallsRemaining: [number, number, number, number, number];
  activePlayerIndex: number;
  activePlayerId: string;
  players: BasketballPlayerSnapshot[];
  aimAngleRad: number;
  powerPreview: number;
  ballPos: { x: number; y: number; z: number };
  ballRotX: number;
  lastCallout: string | null;
  lastOutcome: ShotOutcome | null;
  isGameFinished: boolean;
}

export type BasketballInput =
  | { type: 'HOVER_RACK'; rackIndex: number | null }
  | { type: 'SELECT_MONEY_RACK'; rackIndex: number }
  | { type: 'GRAB_BALL' }
  | { type: 'DROP_BALL' }
  | { type: 'AIM_UPDATE'; aimAngleRad: number; powerPreview?: number }
  | { type: 'BASKETBALL_SHOT'; shot: BasketballShotPayload }
  | { type: 'RESET_GAME'; players?: BasketballPlayerConfig[] };

export type BasketballEvent =
  | { type: 'MONEY_RACK_SELECTED'; playerId: string; rackIndex: number }
  | { type: 'BALL_GRABBED'; playerId: string; isMoneyBall: boolean }
  | { type: 'BALL_SHOT'; playerId: string; isMoneyBall: boolean }
  | { type: 'BASKET_SCORED'; playerId: string; outcome: ShotOutcome }
  | { type: 'SHOT_MISSED'; playerId: string; outcome: ShotOutcome }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: BasketballPlayerSnapshot[] };

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class BasketballSportModule
  implements SportModule<BasketballConfig, BasketballInput, BasketballSnapshot, BasketballEvent>
{
  public readonly id = 'basketball';
  public readonly name = 'Basketball';

  private players: BasketballPlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private spotIndex = 0;
  private ballInRack = 1;
  private phase: BasketballPhase = 'pick_money_rack';
  private phaseTimer = 0;
  private hoveredRackIndex: number | null = null;
  private grabProgress = 0;
  private rackBallsRemaining: [number, number, number, number, number] = [3, 3, 3, 3, 3];

  private aimAngleRad = 0;
  private powerPreview = 0;
  private ballPos: { x: number; y: number; z: number } = { x: -3.6, y: 1.48, z: -2.9 };
  private ballRotX = 0;

  private startPos: { x: number; y: number; z: number } = { x: -3.6, y: 1.48, z: -2.9 };
  private pendingOutcome: ShotOutcome | null = null;
  private lastOutcome: ShotOutcome | null = null;
  private lastCallout: string | null = null;
  private events: BasketballEvent[] = [];

  public async init(config?: BasketballConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: BasketballConfig): void {
    const list: BasketballPlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      moneyRackIndex: null,
      rackScores: [null, null, null, null, null],
      totalScore: 0,
      streak: 0,
      makes: 0,
      attempts: 0,
    }));
    this.activePlayerIndex = 0;
    this.spotIndex = 0;
    this.ballInRack = 1;
    this.phase = 'pick_money_rack';
    this.phaseTimer = 0;
    this.hoveredRackIndex = null;
    this.grabProgress = 0;
    this.rackBallsRemaining = [3, 3, 3, 3, 3];
    this.aimAngleRad = 0;
    this.powerPreview = 0;
    this.pendingOutcome = null;
    this.lastOutcome = null;
    this.lastCallout = null;
    this.events = [];
    this.parkBallAtSpot();
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<BasketballPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private isCurrentBallMoney(): boolean {
    const active = this.players[this.activePlayerIndex];
    if (active?.moneyRackIndex !== null && active?.moneyRackIndex !== undefined && this.spotIndex === active.moneyRackIndex) {
      return true;
    }
    return this.ballInRack === BASKETBALL_CONSTANTS.BALLS_PER_RACK;
  }

  private parkBallAtSpot(): void {
    const s = BASKETBALL_SPOTS[this.spotIndex]!;
    this.ballPos = { x: s.x, y: BASKETBALL_CONSTANTS.RELEASE_Y, z: s.z };
    this.startPos = { ...this.ballPos };
  }

  public applyInput(input: BasketballInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'HOVER_RACK') {
      if (this.phase !== 'pick_money_rack') return;
      this.hoveredRackIndex =
        input.rackIndex === null
          ? null
          : clamp(Math.round(input.rackIndex), 0, BASKETBALL_SPOTS.length - 1);
      return;
    }
    if (input.type === 'SELECT_MONEY_RACK') {
      if (this.phase !== 'pick_money_rack') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;
      const idx = clamp(Math.round(input.rackIndex), 0, BASKETBALL_SPOTS.length - 1);
      active.moneyRackIndex = idx;
      this.hoveredRackIndex = null;
      this.phase = 'ready';
      this.phaseTimer = 0;
      this.grabProgress = 0;
      this.lastCallout = `MONEY RACK: ${BASKETBALL_SPOTS[idx]!.name.toUpperCase()}!`;
      this.events.push({ type: 'MONEY_RACK_SELECTED', playerId: active.playerId, rackIndex: idx });
      return;
    }
    if (input.type === 'GRAB_BALL') {
      if (this.phase !== 'ready') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;
      this.rackBallsRemaining[this.spotIndex] = Math.max(
        0,
        this.rackBallsRemaining[this.spotIndex]! - 1,
      );
      this.phase = 'grabbing';
      this.phaseTimer = 0;
      this.grabProgress = 0;
      this.events.push({
        type: 'BALL_GRABBED',
        playerId: active.playerId,
        isMoneyBall: this.isCurrentBallMoney(),
      });
      return;
    }
    if (input.type === 'DROP_BALL') {
      if (this.phase !== 'grabbing' && this.phase !== 'holding') return;
      this.rackBallsRemaining[this.spotIndex] = Math.min(
        BASKETBALL_CONSTANTS.BALLS_PER_RACK,
        this.rackBallsRemaining[this.spotIndex]! + 1,
      );
      this.powerPreview = 0;
      this.grabProgress = 0;
      this.phase = 'ready';
      this.phaseTimer = 0;
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'ready' && this.phase !== 'grabbing' && this.phase !== 'holding') return;
      this.aimAngleRad = clamp(input.aimAngleRad, -0.42, 0.42);
      if (input.powerPreview !== undefined) {
        this.powerPreview = clamp(input.powerPreview, 0, 1);
      }
      return;
    }
    if (input.type === 'BASKETBALL_SHOT') {
      if (this.phase !== 'ready' && this.phase !== 'grabbing' && this.phase !== 'holding') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      if (this.phase === 'ready') {
        this.rackBallsRemaining[this.spotIndex] = Math.max(
          0,
          this.rackBallsRemaining[this.spotIndex]! - 1,
        );
      }

      const isMoney = this.isCurrentBallMoney();
      this.pendingOutcome = evaluateBasketballShot(input.shot, isMoney);
      this.parkBallAtSpot();
      this.powerPreview = 0;
      this.grabProgress = 0;
      this.phase = 'flying';
      this.phaseTimer = 0;
      this.events.push({ type: 'BALL_SHOT', playerId: active.playerId, isMoneyBall: isMoney });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'grabbing') {
      this.phaseTimer += dt;
      this.grabProgress = clamp(this.phaseTimer / BASKETBALL_CONSTANTS.GRAB_DURATION_S, 0, 1);
      if (this.phaseTimer >= BASKETBALL_CONSTANTS.GRAB_DURATION_S) {
        this.grabProgress = 1;
        this.phase = 'holding';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.phase === 'flying') {
      this.phaseTimer += dt;
      const u = clamp(this.phaseTimer / BASKETBALL_CONSTANTS.FLIGHT_DURATION_S, 0, 1);
      const out = this.pendingOutcome!;
      const peakH = out.kind === 'bank' ? 4.35 : 4.55;
      const baseH = this.startPos.y + (BASKETBALL_CONSTANTS.HOOP_Y - this.startPos.y) * u;
      const arcLift = 4 * u * (1 - u) * (peakH - (this.startPos.y + BASKETBALL_CONSTANTS.HOOP_Y) / 2);

      this.ballPos = {
        x: this.startPos.x + (out.landX - this.startPos.x) * u,
        y: baseH + arcLift,
        z: this.startPos.z + (out.landZ - this.startPos.z) * u,
      };
      this.ballRotX -= dt * 11;

      if (u >= 1) {
        this.finishShot(out);
      }
      return;
    }

    if (this.phase === 'result') {
      this.phaseTimer += dt;
      // Drop ball gracefully beneath hoop if made
      if (this.lastOutcome?.made) {
        this.ballPos.y = Math.max(0.14, this.ballPos.y - dt * 3.8);
      }
      if (this.phaseTimer >= BASKETBALL_CONSTANTS.RESULT_PAUSE_S) {
        this.advanceAfterShot();
      }
    }
  }

  private finishShot(out: ShotOutcome): void {
    const active = this.players[this.activePlayerIndex]!;
    active.attempts++;
    const curRack = active.rackScores[this.spotIndex] ?? 0;
    if (out.made) {
      active.makes++;
      active.streak++;
      active.totalScore += out.points;
      active.rackScores[this.spotIndex] = curRack + out.points;
      this.events.push({ type: 'BASKET_SCORED', playerId: active.playerId, outcome: out });
    } else {
      active.streak = 0;
      active.rackScores[this.spotIndex] = curRack;
      this.events.push({ type: 'SHOT_MISSED', playerId: active.playerId, outcome: out });
    }
    this.lastOutcome = out;
    this.lastCallout = out.callout;
    this.pendingOutcome = null;
    this.phase = 'result';
    this.phaseTimer = 0;
  }

  private advanceAfterShot(): void {
    this.phaseTimer = 0;
    this.grabProgress = 0;
    if (this.ballInRack < BASKETBALL_CONSTANTS.BALLS_PER_RACK) {
      this.ballInRack++;
      this.phase = 'ready';
      this.parkBallAtSpot();
      return;
    }

    this.ballInRack = 1;
    if (this.spotIndex + 1 < BASKETBALL_SPOTS.length) {
      this.spotIndex++;
      this.phase = 'ready';
      this.parkBallAtSpot();
      return;
    }

    this.spotIndex = 0;
    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.rackBallsRemaining = [3, 3, 3, 3, 3];
      this.hoveredRackIndex = null;
      this.phase = 'pick_money_rack';
      this.parkBallAtSpot();
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rackScores: [...p.rackScores] })),
    });
  }

  public getSnapshot(): BasketballSnapshot {
    const spot = BASKETBALL_SPOTS[this.spotIndex]!;
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      spotIndex: this.spotIndex,
      spotName: spot.name,
      spotPos: { x: spot.x, z: spot.z },
      ballInRack: this.ballInRack,
      isMoneyBall: this.isCurrentBallMoney(),
      moneyRackIndex: active?.moneyRackIndex ?? null,
      hoveredRackIndex: this.hoveredRackIndex,
      grabProgress: this.grabProgress,
      rackBallsRemaining: [...this.rackBallsRemaining] as [number, number, number, number, number],
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rackScores: [...p.rackScores] })),
      aimAngleRad: this.aimAngleRad,
      powerPreview: this.powerPreview,
      ballPos: { ...this.ballPos },
      ballRotX: this.ballRotX,
      lastCallout: this.lastCallout,
      lastOutcome: this.lastOutcome,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): BasketballEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
