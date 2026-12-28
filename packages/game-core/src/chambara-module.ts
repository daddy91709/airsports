import {
  type ChambaraActionPayload,
  type ChambaraGuardAngle,
  type ChambaraStrikeDir,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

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

export interface ChambaraPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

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

export interface ChambaraBracketSlot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

export interface ChambaraBracketMatch {
  id: 'sf1' | 'sf2' | 'final';
  label: string;
  p1: ChambaraBracketSlot | null;
  p2: ChambaraBracketSlot | null;
  p1Score: number;
  p2Score: number;
  winnerId: string | null;
  isBye: boolean;
  status: 'pending' | 'active' | 'done';
}

export interface ChambaraTournamentState {
  matches: [ChambaraBracketMatch, ChambaraBracketMatch, ChambaraBracketMatch];
  currentMatchIndex: number; // 0 = sf1, 1 = sf2, 2 = final
  championId: string | null;
  autoAdvanceSec: number;
}

export interface ChambaraSnapshot {
  phase: ChambaraPhase;
  round: number;
  roundTimeLeft: number;
  elapsedRoundSec: number;
  currentRingRadius: number;
  ringStage: 0 | 1 | 2;
  ringWarning: boolean;
  fighters: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  tournament: ChambaraTournamentState | null;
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
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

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

function toSlot(p: ChambaraPlayerConfig): ChambaraBracketSlot {
  return {
    playerId: p.playerId,
    name: p.name,
    characterId: p.characterId ?? 'pizza',
    themeColor: p.themeColor ?? 'sky',
  };
}

export class ChambaraSportModule
  implements SportModule<ChambaraConfig, ChambaraInput, ChambaraSnapshot, ChambaraEvent>
{
  public readonly id = 'chambara';
  public readonly name = 'Chambara';

  private fighters!: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  private tournament: ChambaraTournamentState | null = null;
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
    const rawList = config?.players?.length
      ? config.players.slice(0, 4).map((p, idx) => ({
          playerId: p.playerId,
          name: p.name,
          characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
          themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
        }))
      : [
          {
            playerId: 'p1',
            name: 'Player 1',
            characterId: 'pizza' as CharacterId,
            themeColor: 'sky' as ThemeColorId,
          },
        ];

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

    // 3 or 4 players -> Single-Elimination Best-of-3 Tournament!
    if (rawList.length >= 3) {
      const p0 = rawList[0]!;
      const p1 = rawList[1]!;
      const p2 = rawList[2]!;
      if (rawList.length === 3) {
        const sf1: ChambaraBracketMatch = {
          id: 'sf1',
          label: 'Semifinal 1',
          p1: toSlot(p0),
          p2: null,
          p1Score: 0,
          p2Score: 0,
          winnerId: p0.playerId,
          isBye: true,
          status: 'done',
        };
        const sf2: ChambaraBracketMatch = {
          id: 'sf2',
          label: 'Semifinal 2',
          p1: toSlot(p1),
          p2: toSlot(p2),
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
          isBye: false,
          status: 'active',
        };
        const final: ChambaraBracketMatch = {
          id: 'final',
          label: 'Grand Final',
          p1: toSlot(p0),
          p2: null,
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
          isBye: false,
          status: 'pending',
        };
        this.tournament = {
          matches: [sf1, sf2, final],
          currentMatchIndex: 1,
          championId: null,
          autoAdvanceSec: CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
        };
        this.fighters = [
          makeFighter(p1, -CHAMBARA_CONSTANTS.START_OFFSET_X, false),
          makeFighter(p2, CHAMBARA_CONSTANTS.START_OFFSET_X, false),
        ];
      } else {
        const p3 = rawList[3]!;
        const sf1: ChambaraBracketMatch = {
          id: 'sf1',
          label: 'Semifinal 1',
          p1: toSlot(p0),
          p2: toSlot(p1),
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
          isBye: false,
          status: 'active',
        };
        const sf2: ChambaraBracketMatch = {
          id: 'sf2',
          label: 'Semifinal 2',
          p1: toSlot(p2),
          p2: toSlot(p3),
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
          isBye: false,
          status: 'pending',
        };
        const final: ChambaraBracketMatch = {
          id: 'final',
          label: 'Grand Final',
          p1: null,
          p2: null,
          p1Score: 0,
          p2Score: 0,
          winnerId: null,
          isBye: false,
          status: 'pending',
        };
        this.tournament = {
          matches: [sf1, sf2, final],
          currentMatchIndex: 0,
          championId: null,
          autoAdvanceSec: CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
        };
        this.fighters = [
          makeFighter(p0, -CHAMBARA_CONSTANTS.START_OFFSET_X, false),
          makeFighter(p1, CHAMBARA_CONSTANTS.START_OFFSET_X, false),
        ];
      }
      this.phase = 'bracket_intro';
      this.lastCallout = 'TOURNAMENT BRACKET';
      return;
    }

    // 1P vs AI or 2P direct Best-of-3 Duel
    this.tournament = null;
    const p0 = rawList[0]!;
    const p1Raw = rawList[1];
    const p0Char = p0.characterId ?? 'pizza';
    const aiChar = AI_CHARS.find((c) => c !== p0Char) ?? 'onigiri';
    const f0 = makeFighter(p0, -CHAMBARA_CONSTANTS.START_OFFSET_X, false);
    const f1 = makeFighter(
      p1Raw ?? {
        playerId: 'ai_samurai',
        name: 'Sensei Onigiri',
        characterId: aiChar,
        themeColor: p0.themeColor === 'coral' ? 'amber' : 'coral',
      },
      CHAMBARA_CONSTANTS.START_OFFSET_X,
      !p1Raw,
    );
    this.fighters = [f0, f1];
    this.phase = 'fighting';
    this.lastCallout = 'ROUND 1 • FIGHT!';
  }

  private resetRingState(): void {
    this.roundTimeLeft = CHAMBARA_CONSTANTS.ROUND_TIME_S;
    this.elapsedRoundSec = 0;
    this.currentRingRadius = CHAMBARA_CONSTANTS.RING_RADIUS;
    this.ringStage = 0;
    this.ringWarning = false;
    this.warnedStage = 0;
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ChambaraPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const f = this.fighters.find((pl) => pl.playerId === playerId);
    if (f) {
      if (meta.name) f.name = meta.name;
      if (meta.characterId) f.characterId = meta.characterId;
      if (meta.themeColor) f.themeColor = meta.themeColor;
    }
    if (this.tournament) {
      for (const m of this.tournament.matches) {
        for (const s of [m.p1, m.p2]) {
          if (s && s.playerId === playerId) {
            if (meta.name) s.name = meta.name;
            if (meta.characterId) s.characterId = meta.characterId;
            if (meta.themeColor) s.themeColor = meta.themeColor;
          }
        }
      }
    }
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
      if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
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
        const t = this.tournament;
        const m = t.matches[t.currentMatchIndex]!;
        m.p1Score = this.fighters[0].roundsWon;
        m.p2Score = this.fighters[1].roundsWon;
        m.winnerId = win.playerId;
        m.status = 'done';

        const winnerSlot: ChambaraBracketSlot = {
          playerId: win.playerId,
          name: win.name,
          characterId: win.characterId,
          themeColor: win.themeColor,
        };

        if (m.id === 'sf1') {
          t.matches[2].p1 = winnerSlot;
          t.currentMatchIndex = 1;
          const next = t.matches[1];
          next.status = 'active';
          this.fighters = [
            makeFighter(next.p1!, -CHAMBARA_CONSTANTS.START_OFFSET_X, false),
            makeFighter(next.p2!, CHAMBARA_CONSTANTS.START_OFFSET_X, false),
          ];
          this.round = 1;
          t.autoAdvanceSec = CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S;
          this.phase = 'bracket_between';
          this.lastCallout = `${win.name.toUpperCase()} ADVANCES!`;
          this.events.push({ type: 'BRACKET_UPDATED', currentMatchIndex: 1 });
          return;
        }

        if (m.id === 'sf2') {
          t.matches[2].p2 = winnerSlot;
          t.currentMatchIndex = 2;
          const fin = t.matches[2];
          fin.status = 'active';
          this.fighters = [
            makeFighter(fin.p1!, -CHAMBARA_CONSTANTS.START_OFFSET_X, false),
            makeFighter(fin.p2!, CHAMBARA_CONSTANTS.START_OFFSET_X, false),
          ];
          this.round = 1;
          t.autoAdvanceSec = CHAMBARA_CONSTANTS.BRACKET_AUTO_ADVANCE_S;
          this.phase = 'bracket_between';
          this.lastCallout = `FINAL: ${fin.p1!.name} VS ${fin.p2!.name}!`;
          this.events.push({ type: 'BRACKET_UPDATED', currentMatchIndex: 2 });
          return;
        }

        // Grand Final finished! Crown champion!
        t.championId = win.playerId;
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
    if ((this.phase === 'bracket_intro' || this.phase === 'bracket_between') && this.tournament) {
      this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - dt);
      if (this.tournament.autoAdvanceSec <= 0) {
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
      tournament: this.tournament
        ? {
            currentMatchIndex: this.tournament.currentMatchIndex,
            championId: this.tournament.championId,
            autoAdvanceSec: Number(this.tournament.autoAdvanceSec.toFixed(1)),
            matches: this.tournament.matches.map((m) => ({
              ...m,
              p1: m.p1 ? { ...m.p1 } : null,
              p2: m.p2 ? { ...m.p2 } : null,
            })) as [ChambaraBracketMatch, ChambaraBracketMatch, ChambaraBracketMatch],
          }
        : null,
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
