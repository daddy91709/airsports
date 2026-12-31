import {
  type ChambaraActionPayload,
  type ChambaraGuardAngle,
  type ChambaraStrikeDir,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import {
  type SportPlayer,
  type SportPlayerConfig,
  type SportPlayerMetadata,
  applyPlayerMetadata,
} from './roster.js';
import type { SportModule } from './sport-module.js';
import {
  type TournamentBracketState,
  cloneTournamentBracket,
  isBracketPhase,
  openDuel,
  recordBracketMatchWinner,
  stepBracketCountdown,
  updateBracketMetadata,
} from './tournament.js';

export const CHAMBARA_CONSTANTS = {
  RING_RADIUS: 3.15,
  RING_STAGE_1_RADIUS: 2.50,
  RING_STAGE_2_RADIUS: 1.85,
  RING_MIN_RADIUS: 1.55,
  RING_STAGE_1_TIME_S: 10,
  RING_STAGE_2_TIME_S: 20,
  RING_WARN_LEAD_S: 2.0,
  START_OFFSET_X: 1.08,
  IDEAL_MELEE_GAP: 1.48,
  ROUND_TIME_S: 30,
  ROUNDS_TO_WIN: 2,
  SLASH_DURATION_S: 0.36,
  SLASH_COOLDOWN_S: 0.38,
  STUN_DURATION_S: 1.0, // Exact 1.0s off-balance vulnerability window on parry!
  HIT_RECOIL_S: 0.24,
  ROUND_PAUSE_S: 1.55,
  BRACKET_AUTO_ADVANCE_S: 4.5,
} as const;

export type ChambaraPlayerConfig = SportPlayerConfig;

export interface ChambaraConfig {
  players: ChambaraPlayerConfig[];
}

export interface ChambaraFighterSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  /** Position along the duel diameter (-currentRingRadius..+currentRingRadius). */
  x: number;
  vx: number;
  /** Vertical drop height when knocked off the floating platform into water. */
  fallY: number;
  falling: boolean;
  guardAngle: ChambaraGuardAngle;
  guardBladeAngleRad: number;
  slashDir: ChambaraStrikeDir | null;
  slashAngleRad: number;
  slashTimer: number;
  stunTimer: number;
  hitTimer: number;
  swordYawRad: number;
  swordPitchRad: number;
  swordRollRad: number;
  hasLivePose: boolean;
  roundsWon: number;
  hitsLanded: number;
  parries: number;
}

export type ChambaraPhase =
  | 'bracket_intro'
  | 'fighting'
  | 'round_over'
  | 'bracket_between'
  | 'game_over';

export interface ChambaraSnapshot {
  phase: ChambaraPhase;
  round: number;
  roundTimeLeft: number;
  elapsedRoundSec: number;
  currentRingRadius: number;
  ringStage: 0 | 1 | 2;
  ringWarning: boolean;
  fighters: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  tournament: TournamentBracketState | null;
  lastCallout: string | null;
  lastClashPoint: { x: number; y: number; z: number } | null;
  roundWinnerIndex: number | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type ChambaraInput =
  | { type: 'CHAMBARA_ACTION'; playerId: string; action: ChambaraActionPayload }
  | { type: 'SWORD_POSE'; playerId: string; yawRad?: number; pitchRad?: number; rollRad: number }
  | { type: 'ADVANCE_BRACKET' }
  | { type: 'RESET_GAME'; players?: ChambaraPlayerConfig[] };

export type ChambaraEvent =
  | { type: 'SLASH_WHOOSH'; fighterIndex: 0 | 1; dir: ChambaraStrikeDir }
  | { type: 'CLEAN_HIT'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; isCounter: boolean; x: number }
  | { type: 'PARRY_CLASH'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; x: number }
  | { type: 'GUARD_CHIP'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; x: number }
  | { type: 'RING_SHRINK'; stage: 1 | 2; radius: number }
  | { type: 'RING_OUT'; loserIndex: 0 | 1; winnerIndex: 0 | 1; x: number }
  | { type: 'BRACKET_UPDATED'; currentMatchIndex: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string; fighters: [ChambaraFighterSnapshot, ChambaraFighterSnapshot] };

function normalizeBladeDiff(a: number, b: number): number {
  let d = Math.abs(a - b) % Math.PI;
  if (d > Math.PI / 2) d = Math.PI - d;
  return d;
}

export function doesGuardParrySlash(
  guard: ChambaraGuardAngle,
  dir: ChambaraStrikeDir,
  guardBladeAngleRad?: number,
  slashAngleRad?: number,
): boolean {
  if (guard === 'none') return false;
  if (guard === 'horizontal' && (dir === 'down' || dir === 'up' || dir === 'thrust')) return true;
  if (guard === 'vertical' && (dir === 'left' || dir === 'right')) return true;
  if (guard === 'diag_left' && dir === 'diag_dr') return true;
  if (guard === 'diag_right' && dir === 'diag_dl') return true;

  // Continuous 3D perpendicular blade check (sword held ~90deg across incoming cut)
  if (guardBladeAngleRad !== undefined && slashAngleRad !== undefined) {
    const diff = normalizeBladeDiff(slashAngleRad, guardBladeAngleRad);
    if (diff >= Math.PI / 2 - 0.62) return true;
  }
  return false;
}

function defaultSlashAngle(dir: ChambaraStrikeDir): number {
  switch (dir) {
    case 'down':
    case 'up':
    case 'thrust':
      return Math.PI / 2;
    case 'diag_dl':
      return Math.PI / 4;
    case 'diag_dr':
      return (3 * Math.PI) / 4;
    default:
      return 0;
  }
}

function defaultGuardAngle(guard: ChambaraGuardAngle): number {
  switch (guard) {
    case 'horizontal':
      return 0;
    case 'diag_right':
      return Math.PI / 4;
    case 'diag_left':
      return (3 * Math.PI) / 4;
    default:
      return Math.PI / 2;
  }
}

const AI_CHARS: CharacterId[] = ['onigiri', 'nigiri', 'gyoza', 'broccoli'];
const DEFAULT_CHARS: CharacterId[] = ['pizza', 'onigiri', 'burger', 'carrot'];

function makeFighter(cfg: ChambaraPlayerConfig, x: number, isAi: boolean): ChambaraFighterSnapshot {
  return {
    playerId: cfg.playerId,
    name: cfg.name,
    characterId: cfg.characterId ?? 'pizza',
    themeColor: cfg.themeColor ?? 'sky',
    isAi,
    x,
    vx: 0,
    fallY: 0,
    falling: false,
    guardAngle: 'none',
    guardBladeAngleRad: Math.PI / 2,
    slashDir: null,
    slashAngleRad: 0,
    slashTimer: 0,
    stunTimer: 0,
    hitTimer: 0,
    swordYawRad: 0,
    swordPitchRad: 0,
    swordRollRad: 0,
    hasLivePose: false,
    roundsWon: 0,
    hitsLanded: 0,
    parries: 0,
  };
}

export class ChambaraSportModule
  implements SportModule<ChambaraConfig, ChambaraInput, ChambaraSnapshot, ChambaraEvent>
{
  public readonly id = 'chambara';
  public readonly name = 'Chambara';

  private fighters!: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  private tournament: TournamentBracketState | null = null;
  private phase: ChambaraPhase = 'fighting';
  private round = 1;
  private roundTimeLeft: number = CHAMBARA_CONSTANTS.ROUND_TIME_S;
  private elapsedRoundSec = 0;
  private currentRingRadius: number = CHAMBARA_CONSTANTS.RING_RADIUS;
  private ringStage: 0 | 1 | 2 = 0;
  private ringWarning = false;
  private warnedStage: 0 | 1 | 2 = 0;
  private pauseTimer = 0;
  private cooldowns: [number, number] = [0, 0];
  private aiTimer = 0.85;
  private aiStep = 0;

  private lastCallout: string | null = null;
  private lastClashPoint: { x: number; y: number; z: number } | null = null;
  private roundWinnerIndex: number | null = null;
  private winnerPlayerId: string | null = null;
  private events: ChambaraEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: ChambaraConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: ChambaraConfig): void {
    this.round = 1;
    this.pauseTimer = 0;
    this.cooldowns = [0, 0];
    this.aiTimer = 1.5;
    this.aiStep = 0;
    this.lastClashPoint = null;
    this.roundWinnerIndex = null;
    this.winnerPlayerId = null;
    this.events = [];
    this.resetRingState();

    const { tournament, pair, vsBot } = openDuel(config?.players, {
      autoAdvanceSec: CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
      chars: DEFAULT_CHARS,
      createBot: (p0) => ({
        playerId: 'ai_samurai',
        name: 'Sensei Onigiri',
        characterId: AI_CHARS.find((c) => c !== p0.characterId)!,
        themeColor: p0.themeColor === 'coral' ? 'amber' : 'coral',
      }),
    });
    this.tournament = tournament;
    this.loadPair(...pair, vsBot);
    if (tournament) {
      this.phase = 'bracket_intro';
      this.lastCallout = 'TOURNAMENT BRACKET';
      return;
    }
    this.phase = 'fighting';
    this.lastCallout = 'ROUND 1 • FIGHT!';
  }

  private loadPair(p0: SportPlayer, p1: SportPlayer, p1IsAi: boolean): void {
    this.fighters = [
      makeFighter(p0, -CHAMBARA_CONSTANTS.START_OFFSET_X, false),
      makeFighter(p1, CHAMBARA_CONSTANTS.START_OFFSET_X, p1IsAi),
    ];
  }

  private resetRingState(): void {
    this.roundTimeLeft = CHAMBARA_CONSTANTS.ROUND_TIME_S;
    this.elapsedRoundSec = 0;
    this.currentRingRadius = CHAMBARA_CONSTANTS.RING_RADIUS;
    this.ringStage = 0;
    this.ringWarning = false;
    this.warnedStage = 0;
  }

  public updatePlayerMetadata(playerId: string, meta: SportPlayerMetadata): void {
    updateBracketMetadata(this.tournament, playerId, meta);
    applyPlayerMetadata(this.fighters, playerId, meta);
  }

  private resetPositionsForRound(): void {
    this.fighters[0].x = -CHAMBARA_CONSTANTS.START_OFFSET_X;
    this.fighters[1].x = CHAMBARA_CONSTANTS.START_OFFSET_X;
    for (const f of this.fighters) {
      f.vx = 0;
      f.fallY = 0;
      f.falling = false;
      f.guardAngle = 'none';
      f.slashDir = null;
      f.slashTimer = 0;
      f.stunTimer = 0;
      f.hitTimer = 0;
    }
    this.cooldowns = [0, 0];
    this.resetRingState();
    this.aiTimer = 1.45;
    this.roundWinnerIndex = null;
    this.lastCallout = `ROUND ${this.round} • FIGHT!`;
    this.phase = 'fighting';
  }

  private resolveFighterIndex(playerId: string): 0 | 1 | null {
    if (this.fighters[0].playerId === playerId) return 0;
    if (this.fighters[1].playerId === playerId) return 1;
    // Allow fallback to P1 in solo/debug mode only
    if (!this.tournament && this.fighters[1].isAi) return 0;
    return null;
  }

  public applyInput(input: ChambaraInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'ADVANCE_BRACKET') {
      if (isBracketPhase(this.phase)) {
        this.round = 1;
        this.resetPositionsForRound();
      }
      return;
    }

    const idx = this.resolveFighterIndex(input.playerId);
    if (idx === null) return;
    const f = this.fighters[idx];

    if (input.type === 'SWORD_POSE') {
      if (input.yawRad !== undefined) f.swordYawRad = clamp(input.yawRad, -1.45, 1.45);
      if (input.pitchRad !== undefined) f.swordPitchRad = clamp(input.pitchRad, -1.30, 1.35);
      f.swordRollRad = clamp(input.rollRad, -1.65, 1.65);
      f.hasLivePose = true;
      if (f.guardAngle !== 'none') {
        f.guardBladeAngleRad = clamp(Math.PI / 2 - f.swordRollRad, 0, Math.PI);
        const absRoll = Math.abs(f.swordRollRad);
        f.guardAngle =
          absRoll >= 0.95
            ? 'horizontal'
            : absRoll <= 0.42
              ? 'vertical'
              : f.swordRollRad > 0
                ? 'diag_right'
                : 'diag_left';
      }
      return;
    }

    if (this.phase !== 'fighting' || f.falling) return;

    if (input.action.kind === 'guard') {
      if (f.stunTimer > 0) return;
      const g = input.action.guardAngle ?? 'none';
      f.guardAngle = g;
      if (g !== 'none') {
        f.guardBladeAngleRad = input.action.guardBladeAngleRad ?? defaultGuardAngle(g);
      }
      return;
    }

    if (input.action.kind === 'slash') {
      this.executeSlash(
        idx,
        input.action.slashDir ?? 'right',
        input.action.power ?? 0.78,
        input.action.slashAngleRad,
      );
    }
  }

  private executeSlash(
    attackerIdx: 0 | 1,
    dir: ChambaraStrikeDir,
    rawPower: number,
    slashAngleRad?: number,
  ): void {
    const defenderIdx: 0 | 1 = attackerIdx === 0 ? 1 : 0;
    const atk = this.fighters[attackerIdx];
    const def = this.fighters[defenderIdx];

    if (atk.stunTimer > 0 || atk.falling || this.cooldowns[attackerIdx] > 0) return;

    const power = clamp(rawPower, 0.35, 1.0);
    const bladeAng = slashAngleRad ?? defaultSlashAngle(dir);
    atk.guardAngle = 'none';
    atk.slashDir = dir;
    atk.slashAngleRad = bladeAng;
    atk.slashTimer = CHAMBARA_CONSTANTS.SLASH_DURATION_S;
    this.cooldowns[attackerIdx] = CHAMBARA_CONSTANTS.SLASH_COOLDOWN_S;

    this.events.push({ type: 'SLASH_WHOOSH', fighterIndex: attackerIdx, dir });

    const gap = Math.abs(def.x - atk.x);
    if (gap > 2.35 || def.falling) return;

    const pushSign = attackerIdx === 0 ? 1 : -1;
    const midX = (atk.x + def.x) * 0.5;
    this.lastClashPoint = { x: midX, y: 0.72, z: 0 };

    // 1. Check Perfect Parry vs Partial Guard!
    if (def.guardAngle !== 'none' && def.stunTimer <= 0) {
      if (doesGuardParrySlash(def.guardAngle, dir, def.guardBladeAngleRad, bladeAng)) {
        atk.stunTimer = CHAMBARA_CONSTANTS.STUN_DURATION_S; // Exact 1.0s off-balance vulnerability!
        atk.vx = -pushSign * 2.1;
        def.vx = pushSign * 0.9;
        def.parries++;
        this.lastCallout = 'PARRY! OFF BALANCE!';
        this.events.push({
          type: 'PARRY_CLASH',
          attackerIndex: attackerIdx,
          defenderIndex: defenderIdx,
          x: midX,
        });
        return;
      }

      // Guarding wrong angle -> Guard Chip (reduced knockback, no stun)
      def.vx = pushSign * (1.85 + power * 1.1);
      def.hitTimer = 0.14;
      this.lastCallout = 'GUARD CHIP!';
      this.events.push({
        type: 'GUARD_CHIP',
        attackerIndex: attackerIdx,
        defenderIndex: defenderIdx,
        x: midX,
      });
      return;
    }

    // 2. Clean Hit (or Huge Counter Blast while defender is off-balance!)
    const isCounter = def.stunTimer > 0;
    const knockVel = (3.45 + power * 2.35) * (isCounter ? 1.55 : 1.0);
    def.vx = pushSign * knockVel;
    def.hitTimer = CHAMBARA_CONSTANTS.HIT_RECOIL_S;
    if (isCounter) {
      def.stunTimer = Math.max(0, def.stunTimer - 0.35);
    }
    atk.hitsLanded++;
    this.lastCallout = isCounter
      ? 'COUNTER BLAST!'
      : dir === 'down'
        ? 'OVERHEAD CHOP!'
        : dir === 'up'
          ? 'RISING CUT!'
          : dir === 'thrust'
            ? 'LUNGE STRIKE!'
            : dir === 'diag_dl' || dir === 'diag_dr'
              ? 'DIAGONAL SLASH!'
              : 'CLEAN SLASH!';
    this.events.push({
      type: 'CLEAN_HIT',
      attackerIndex: attackerIdx,
      defenderIndex: defenderIdx,
      isCounter,
      x: midX,
    });
  }

  private stepAi(dt: number): void {
    const ai = this.fighters[1];
    const pl = this.fighters[0];
    if (!ai.isAi || ai.falling || ai.stunTimer > 0) return;

    // Fluid continuous figure-8 AI sword feint motion
    ai.swordYawRad = Math.sin(this.elapsedRoundSec * 2.1) * 0.34;
    ai.swordPitchRad = Math.sin(this.elapsedRoundSec * 3.4) * 0.18;
    ai.swordRollRad = Math.cos(this.elapsedRoundSec * 1.9) * 0.42;

    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;

    this.aiStep++;
    if (pl.stunTimer > 0.1) {
      ai.guardAngle = 'none';
      this.executeSlash(1, 'down', 0.9);
      this.aiTimer = 0.52;
      return;
    }

    const cycle = this.aiStep % 4;
    if (cycle === 1) {
      const g: ChambaraGuardAngle = this.aiStep % 8 === 1 ? 'horizontal' : 'vertical';
      ai.guardAngle = g;
      ai.guardBladeAngleRad = defaultGuardAngle(g);
      this.aiTimer = 0.65;
    } else if (cycle === 2) {
      ai.guardAngle = 'none';
      const dirs: ChambaraStrikeDir[] = ['left', 'down', 'right', 'diag_dr', 'thrust'];
      this.executeSlash(1, dirs[this.aiStep % dirs.length]!, 0.65);
      this.aiTimer = 0.72;
    } else if (cycle === 3) {
      ai.guardAngle = 'none';
      this.aiTimer = 0.55;
    } else {
      ai.guardAngle = 'none';
      this.executeSlash(1, 'right', 0.68);
      this.aiTimer = 0.78;
    }
  }

  private updateArenaShrink(): void {
    const t = this.elapsedRoundSec;
    if (t < CHAMBARA_CONSTANTS.RING_STAGE_1_TIME_S) {
      this.ringStage = 0;
      this.currentRingRadius = CHAMBARA_CONSTANTS.RING_RADIUS;
      this.ringWarning = t >= CHAMBARA_CONSTANTS.RING_STAGE_1_TIME_S - CHAMBARA_CONSTANTS.RING_WARN_LEAD_S;
      if (this.ringWarning && this.warnedStage < 1) {
        this.warnedStage = 1;
        this.lastCallout = 'OUTER RING SHRINKING!';
      }
      return;
    }

    if (t < CHAMBARA_CONSTANTS.RING_STAGE_2_TIME_S) {
      if (this.ringStage < 1) {
        this.ringStage = 1;
        this.events.push({ type: 'RING_SHRINK', stage: 1, radius: CHAMBARA_CONSTANTS.RING_STAGE_1_RADIUS });
      }
      this.currentRingRadius = CHAMBARA_CONSTANTS.RING_STAGE_1_RADIUS;
      this.ringWarning = t >= CHAMBARA_CONSTANTS.RING_STAGE_2_TIME_S - CHAMBARA_CONSTANTS.RING_WARN_LEAD_S;
      if (this.ringWarning && this.warnedStage < 2) {
        this.warnedStage = 2;
        this.lastCallout = 'ARENA SHRINKING!';
      }
      return;
    }

    if (this.ringStage < 2) {
      this.ringStage = 2;
      this.events.push({ type: 'RING_SHRINK', stage: 2, radius: CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS });
    }
    this.ringWarning = false;
    if (t >= 25) {
      const frac = clamp((t - 25) / 5, 0, 1);
      this.currentRingRadius =
        CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS -
        frac * (CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS - CHAMBARA_CONSTANTS.RING_MIN_RADIUS);
    } else {
      this.currentRingRadius = CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS;
    }
  }

  private endRound(winnerIdx: 0 | 1, reasonCallout: string): void {
    const win = this.fighters[winnerIdx];
    win.roundsWon++;
    this.roundWinnerIndex = winnerIdx;
    this.lastCallout = reasonCallout;
    this.pauseTimer = CHAMBARA_CONSTANTS.ROUND_PAUSE_S;

    if (win.roundsWon >= CHAMBARA_CONSTANTS.ROUNDS_TO_WIN) {
      if (this.tournament) {
        const { nextMatch } = recordBracketMatchWinner(
          this.tournament,
          win,
          this.fighters[0].roundsWon,
          this.fighters[1].roundsWon,
          CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
        );
        if (nextMatch) {
          this.loadPair(nextMatch.p1!, nextMatch.p2!, false);
          this.round = 1;
          this.phase = 'bracket_between';
          this.lastCallout =
            nextMatch.id === 'final'
              ? `FINAL: ${nextMatch.p1!.name} VS ${nextMatch.p2!.name}!`
              : `${win.name.toUpperCase()} ADVANCES!`;
          this.events.push({
            type: 'BRACKET_UPDATED',
            currentMatchIndex: this.tournament.currentMatchIndex,
          });
          return;
        }
      }

      this.phase = 'game_over';
      this.winnerPlayerId = win.playerId;
      this.lastCallout = `${win.name.toUpperCase()} WINS!`;
      this.events.push({
        type: 'GAME_OVER',
        winnerPlayerId: win.playerId,
        fighters: [{ ...this.fighters[0] }, { ...this.fighters[1] }],
      });
    } else {
      this.phase = 'round_over';
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    // Bracket intro / between-match countdown
    if (isBracketPhase(this.phase) && this.tournament) {
      if (stepBracketCountdown(this.tournament, dt)) {
        this.round = 1;
        this.resetPositionsForRound();
      }
      return;
    }

    // Gravity for anyone falling off the floating duel ring!
    for (const f of this.fighters) {
      if (f.falling) {
        f.fallY -= dt * 5.2;
        f.x += f.vx * dt * 0.45;
      }
    }

    if (this.phase === 'round_over') {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        this.round++;
        this.resetPositionsForRound();
      }
      return;
    }

    if (this.phase !== 'fighting') return;

    this.elapsedRoundSec += dt;
    this.roundTimeLeft = Math.max(0, CHAMBARA_CONSTANTS.ROUND_TIME_S - this.elapsedRoundSec);
    this.updateArenaShrink();
    this.stepAi(dt);

    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i]!;
      this.cooldowns[i] = Math.max(0, this.cooldowns[i]! - dt);
      if (f.slashTimer > 0) {
        f.slashTimer = Math.max(0, f.slashTimer - dt);
        if (f.slashTimer === 0) f.slashDir = null;
      }
      if (f.stunTimer > 0) f.stunTimer = Math.max(0, f.stunTimer - dt);
      if (f.hitTimer > 0) f.hitTimer = Math.max(0, f.hitTimer - dt);

      f.x += f.vx * dt;
      const drag = Math.exp(-5.8 * dt);
      f.vx *= drag;
      if (Math.abs(f.vx) < 0.03) f.vx = 0;
    }

    const f0 = this.fighters[0];
    const f1 = this.fighters[1];
    const gap = f1.x - f0.x;
    if (gap > CHAMBARA_CONSTANTS.IDEAL_MELEE_GAP) {
      const stepSpeed = 0.72 * dt;
      if (f0.stunTimer <= 0 && f0.hitTimer <= 0 && Math.abs(f0.vx) < 0.5) f0.x += stepSpeed;
      if (f1.stunTimer <= 0 && f1.hitTimer <= 0 && Math.abs(f1.vx) < 0.5) f1.x -= stepSpeed;
    } else if (gap < 1.02) {
      const push = (1.02 - gap) * 0.5;
      f0.x -= push;
      f1.x += push;
    }

    // Ring-Out Detection against live shrinking arena radius!
    if (f0.x < -this.currentRingRadius) {
      f0.falling = true;
      f0.vx = -2.2;
      this.events.push({ type: 'RING_OUT', loserIndex: 0, winnerIndex: 1, x: f0.x });
      this.endRound(1, `RING OUT! ${f1.name.toUpperCase()}!`);
      return;
    }
    if (f1.x > this.currentRingRadius) {
      f1.falling = true;
      f1.vx = 2.2;
      this.events.push({ type: 'RING_OUT', loserIndex: 1, winnerIndex: 0, x: f1.x });
      this.endRound(0, `RING OUT! ${f0.name.toUpperCase()}!`);
      return;
    }

    if (this.roundTimeLeft <= 0) {
      const winnerIdx: 0 | 1 = Math.abs(f0.x) <= Math.abs(f1.x) ? 0 : 1;
      this.endRound(winnerIdx, `TIME! ${this.fighters[winnerIdx].name.toUpperCase()}!`);
    }
  }

  public getSnapshot(): ChambaraSnapshot {
    return {
      phase: this.phase,
      round: this.round,
      roundTimeLeft: Number(this.roundTimeLeft.toFixed(1)),
      elapsedRoundSec: Number(this.elapsedRoundSec.toFixed(2)),
      currentRingRadius: Number(this.currentRingRadius.toFixed(2)),
      ringStage: this.ringStage,
      ringWarning: this.ringWarning,
      fighters: [{ ...this.fighters[0] }, { ...this.fighters[1] }],
      tournament: cloneTournamentBracket(this.tournament),
      lastCallout: this.lastCallout,
      lastClashPoint: this.lastClashPoint ? { ...this.lastClashPoint } : null,
      roundWinnerIndex: this.roundWinnerIndex,
      winnerPlayerId: this.winnerPlayerId,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): ChambaraEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
