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
  START_OFFSET_X: 1.08,
  IDEAL_MELEE_GAP: 1.48,
  ROUND_TIME_S: 30,
  ROUNDS_TO_WIN: 2,
  SLASH_DURATION_S: 0.28,
  SLASH_COOLDOWN_S: 0.34,
  STUN_DURATION_S: 0.88,
  HIT_RECOIL_S: 0.24,
  ROUND_PAUSE_S: 1.55,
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
  /** Position along the duel diameter (-RING_RADIUS..+RING_RADIUS). */
  x: number;
  vx: number;
  /** Vertical drop height when knocked off the floating platform into water. */
  fallY: number;
  falling: boolean;
  guardAngle: ChambaraGuardAngle;
  slashDir: ChambaraStrikeDir | null;
  slashTimer: number;
  stunTimer: number;
  hitTimer: number;
  swordRollRad: number;
  roundsWon: number;
  hitsLanded: number;
  parries: number;
}

export type ChambaraPhase = 'fighting' | 'round_over' | 'game_over';

export interface ChambaraSnapshot {
  phase: ChambaraPhase;
  round: number;
  roundTimeLeft: number;
  fighters: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  lastCallout: string | null;
  lastClashPoint: { x: number; y: number; z: number } | null;
  roundWinnerIndex: number | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type ChambaraInput =
  | { type: 'CHAMBARA_ACTION'; playerId: string; action: ChambaraActionPayload }
  | { type: 'SWORD_POSE'; playerId: string; rollRad: number }
  | { type: 'RESET_GAME'; players?: ChambaraPlayerConfig[] };

export type ChambaraEvent =
  | { type: 'SLASH_WHOOSH'; fighterIndex: 0 | 1; dir: ChambaraStrikeDir }
  | { type: 'CLEAN_HIT'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; isCounter: boolean; x: number }
  | { type: 'PARRY_CLASH'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; x: number }
  | { type: 'GUARD_CHIP'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; x: number }
  | { type: 'RING_OUT'; loserIndex: 0 | 1; winnerIndex: 0 | 1; x: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string; fighters: [ChambaraFighterSnapshot, ChambaraFighterSnapshot] };

export function doesGuardParrySlash(
  guard: ChambaraGuardAngle,
  dir: ChambaraStrikeDir,
): boolean {
  if (guard === 'none') return false;
  if (guard === 'horizontal') return dir === 'down' || dir === 'thrust';
  return dir === 'left' || dir === 'right';
}

const AI_CHARS: CharacterId[] = ['onigiri', 'nigiri', 'gyoza', 'broccoli'];

export class ChambaraSportModule
  implements SportModule<ChambaraConfig, ChambaraInput, ChambaraSnapshot, ChambaraEvent>
{
  public readonly id = 'chambara';
  public readonly name = 'Chambara';

  private fighters!: [ChambaraFighterSnapshot, ChambaraFighterSnapshot];
  private phase: ChambaraPhase = 'fighting';
  private round = 1;
  private roundTimeLeft: number = CHAMBARA_CONSTANTS.ROUND_TIME_S;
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
    const p0: ChambaraPlayerConfig = config?.players?.[0] ?? {
      playerId: 'p1',
      name: 'Player 1',
      characterId: 'pizza',
      themeColor: 'sky',
    };
    const p1Raw = config?.players?.[1];
    const p0Char = p0.characterId ?? 'pizza';
    const aiChar = AI_CHARS.find((c) => c !== p0Char) ?? 'onigiri';

    const f0: ChambaraFighterSnapshot = {
      playerId: p0.playerId,
      name: p0.name,
      characterId: p0Char,
      themeColor: p0.themeColor ?? 'sky',
      isAi: false,
      x: -CHAMBARA_CONSTANTS.START_OFFSET_X,
      vx: 0,
      fallY: 0,
      falling: false,
      guardAngle: 'none',
      slashDir: null,
      slashTimer: 0,
      stunTimer: 0,
      hitTimer: 0,
      swordRollRad: 0,
      roundsWon: 0,
      hitsLanded: 0,
      parries: 0,
    };

    const f1: ChambaraFighterSnapshot = {
      playerId: p1Raw?.playerId ?? 'ai_samurai',
      name: p1Raw?.name ?? 'Sensei Onigiri',
      characterId: p1Raw?.characterId ?? aiChar,
      themeColor: p1Raw?.themeColor ?? (p0.themeColor === 'coral' ? 'amber' : 'coral'),
      isAi: !p1Raw,
      x: CHAMBARA_CONSTANTS.START_OFFSET_X,
      vx: 0,
      fallY: 0,
      falling: false,
      guardAngle: 'none',
      slashDir: null,
      slashTimer: 0,
      stunTimer: 0,
      hitTimer: 0,
      swordRollRad: 0,
      roundsWon: 0,
      hitsLanded: 0,
      parries: 0,
    };

    this.fighters = [f0, f1];
    this.round = 1;
    this.phase = 'fighting';
    this.roundTimeLeft = CHAMBARA_CONSTANTS.ROUND_TIME_S;
    this.pauseTimer = 0;
    this.cooldowns = [0, 0];
    this.aiTimer = 1.5;
    this.aiStep = 0;
    this.lastCallout = 'ROUND 1 • FIGHT!';
    this.lastClashPoint = null;
    this.roundWinnerIndex = null;
    this.winnerPlayerId = null;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ChambaraPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const f = this.fighters.find((pl) => pl.playerId === playerId);
    if (!f) return;
    if (meta.name) f.name = meta.name;
    if (meta.characterId) f.characterId = meta.characterId;
    if (meta.themeColor) f.themeColor = meta.themeColor;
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
    this.roundTimeLeft = CHAMBARA_CONSTANTS.ROUND_TIME_S;
    this.aiTimer = 1.45;
    this.roundWinnerIndex = null;
    this.lastCallout = `ROUND ${this.round} • FIGHT!`;
    this.phase = 'fighting';
  }

  private resolveFighterIndex(playerId: string): 0 | 1 | null {
    if (this.fighters[0].playerId === playerId) return 0;
    if (this.fighters[1].playerId === playerId) return 1;
    // Allow fallback to P1 in solo/debug mode
    if (!this.fighters[1].isAi) return null;
    return 0;
  }

  public applyInput(input: ChambaraInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    const idx = this.resolveFighterIndex(input.playerId);
    if (idx === null) return;
    const f = this.fighters[idx];

    if (input.type === 'SWORD_POSE') {
      f.swordRollRad = clamp(input.rollRad, -1.4, 1.4);
      return;
    }

    if (this.phase !== 'fighting' || f.falling) return;

    if (input.action.kind === 'guard') {
      if (f.stunTimer > 0) return;
      f.guardAngle = input.action.guardAngle ?? 'none';
      return;
    }

    if (input.action.kind === 'slash') {
      this.executeSlash(idx, input.action.slashDir ?? 'right', input.action.power ?? 0.78);
    }
  }

  private executeSlash(attackerIdx: 0 | 1, dir: ChambaraStrikeDir, rawPower: number): void {
    const defenderIdx: 0 | 1 = attackerIdx === 0 ? 1 : 0;
    const atk = this.fighters[attackerIdx];
    const def = this.fighters[defenderIdx];

    if (atk.stunTimer > 0 || atk.falling || this.cooldowns[attackerIdx] > 0) return;

    const power = clamp(rawPower, 0.35, 1.0);
    atk.guardAngle = 'none';
    atk.slashDir = dir;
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
      if (doesGuardParrySlash(def.guardAngle, dir)) {
        atk.stunTimer = CHAMBARA_CONSTANTS.STUN_DURATION_S;
        atk.vx = -pushSign * 2.1;
        def.vx = pushSign * 0.9;
        def.parries++;
        this.lastCallout = 'PARRY! STUNNED!';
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

    // 2. Clean Hit (or Huge Counter Hit if defender was stunned!)
    const isCounter = def.stunTimer > 0;
    const knockVel = (3.45 + power * 2.35) * (isCounter ? 1.45 : 1.0);
    def.vx = pushSign * knockVel;
    def.hitTimer = CHAMBARA_CONSTANTS.HIT_RECOIL_S;
    def.stunTimer = 0;
    atk.hitsLanded++;
    this.lastCallout = isCounter
      ? 'COUNTER BLAST!'
      : dir === 'down'
        ? 'OVERHEAD CHOP!'
        : dir === 'thrust'
          ? 'LUNGE STRIKE!'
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

    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;

    this.aiStep++;
    // Punish stunned player immediately!
    if (pl.stunTimer > 0.1) {
      ai.guardAngle = 'none';
      this.executeSlash(1, 'down', 0.9);
      this.aiTimer = 0.52;
      return;
    }

    // Deterministic fun tactical cycle: slash -> guard -> slash -> drop guard
    const cycle = this.aiStep % 4;
    if (cycle === 1) {
      ai.guardAngle = this.aiStep % 8 === 1 ? 'horizontal' : 'vertical';
      this.aiTimer = 0.65;
    } else if (cycle === 2) {
      ai.guardAngle = 'none';
      const dirs: ChambaraStrikeDir[] = ['left', 'down', 'right', 'thrust'];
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

  private endRound(winnerIdx: 0 | 1, reasonCallout: string): void {
    const win = this.fighters[winnerIdx];
    win.roundsWon++;
    this.roundWinnerIndex = winnerIdx;
    this.lastCallout = reasonCallout;
    this.pauseTimer = CHAMBARA_CONSTANTS.ROUND_PAUSE_S;

    if (win.roundsWon >= CHAMBARA_CONSTANTS.ROUNDS_TO_WIN) {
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

    this.roundTimeLeft = Math.max(0, this.roundTimeLeft - dt);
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

      // Apply velocity & smooth deck friction
      f.x += f.vx * dt;
      const drag = Math.exp(-5.8 * dt);
      f.vx *= drag;
      if (Math.abs(f.vx) < 0.03) f.vx = 0;
    }

    // Keep fighters engaging at melee distance (gentle footwork advance) without overlapping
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

    // Ring-Out Detection!
    if (f0.x < -CHAMBARA_CONSTANTS.RING_RADIUS) {
      f0.falling = true;
      f0.vx = -2.2;
      this.events.push({ type: 'RING_OUT', loserIndex: 0, winnerIndex: 1, x: f0.x });
      this.endRound(1, `RING OUT! ${f1.name.toUpperCase()}!`);
      return;
    }
    if (f1.x > CHAMBARA_CONSTANTS.RING_RADIUS) {
      f1.falling = true;
      f1.vx = 2.2;
      this.events.push({ type: 'RING_OUT', loserIndex: 1, winnerIndex: 0, x: f1.x });
      this.endRound(0, `RING OUT! ${f0.name.toUpperCase()}!`);
      return;
    }

    // Time-out decision: fighter closest to center takes the round!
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
      fighters: [{ ...this.fighters[0] }, { ...this.fighters[1] }],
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
