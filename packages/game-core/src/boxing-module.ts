import {
  type BoxingActionKind,
  type BoxingActionPayload,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';
import {
  cloneTournamentBracket,
  createSingleEliminationBracket,
  recordBracketMatchWinner,
  updateBracketMetadata,
  type TournamentBracketSlot,
  type TournamentBracketState,
} from './tournament.js';

export const BOXING_CONSTANTS = {
  MATCH_TIME_S: 45,
  MAX_HP: 100,
  KNOCKDOWNS_FOR_TKO: 2,
  PUNCH_ANIM_S: 0.26,
  PUNCH_COOLDOWN_S: 0.28,
  DODGE_WINDOW_S: 0.38,
  COUNTER_WINDOW_S: 1.1,
  KD_RECOVERY_S: 1.8,
  BRACKET_AUTO_ADVANCE_S: 5.0,
} as const;

export interface BoxingPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface BoxingConfig {
  players: BoxingPlayerConfig[];
}

export interface BoxerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  hp: number;
  stamina: number;
  knockdownsTaken: number;
  guarding: boolean;
  dodgeDir: -1 | 0 | 1;
  dodgeTimer: number;
  counterWindowTimer: number;
  punchKind: BoxingActionKind | null;
  punchTimer: number;
  hitTimer: number;
  knockedDown: boolean;
  punchesLanded: number;
}

export type BoxingPhase =
  | 'bracket_intro'
  | 'fighting'
  | 'knockdown'
  | 'bracket_between'
  | 'game_over';

export interface BoxingSnapshot {
  phase: BoxingPhase;
  timeLeft: number;
  boxers: [BoxerSnapshot, BoxerSnapshot];
  lastCallout: string | null;
  tournament: TournamentBracketState | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type BoxingInput =
  | { type: 'BOXING_ACTION'; playerId: string; action: BoxingActionPayload }
  | { type: 'ADVANCE_BRACKET' }
  | { type: 'RESET_GAME'; players?: BoxingPlayerConfig[] };

export type BoxingEvent =
  | { type: 'PUNCH_SWING'; boxerIndex: 0 | 1; kind: BoxingActionKind }
  | { type: 'PUNCH_HIT'; attackerIndex: 0 | 1; defenderIndex: 0 | 1; damage: number; isCounter: boolean; blocked: boolean }
  | { type: 'WEAVE_DODGE'; boxerIndex: 0 | 1 }
  | { type: 'KNOCKDOWN'; loserIndex: 0 | 1; winnerIndex: 0 | 1 }
  | { type: 'GAME_OVER'; winnerPlayerId: string; boxers: [BoxerSnapshot, BoxerSnapshot] };

const AI_CHARS: CharacterId[] = ['burger', 'hotdog', 'broccoli', 'carrot'];

export class BoxingSportModule
  implements SportModule<BoxingConfig, BoxingInput, BoxingSnapshot, BoxingEvent>
{
  public readonly id = 'boxing';
  public readonly name = 'Boxing';

  private boxers!: [BoxerSnapshot, BoxerSnapshot];
  private phase: BoxingPhase = 'fighting';
  private tournament: TournamentBracketState | null = null;
  private timeLeft: number = BOXING_CONSTANTS.MATCH_TIME_S;
  private kdTimer = 0;
  private cooldowns: [number, number] = [0, 0];
  private aiTimer = 1.4;
  private aiStep = 0;

  private lastCallout: string | null = 'DING DING! FIGHT!';
  private winnerPlayerId: string | null = null;
  private events: BoxingEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: BoxingConfig): Promise<void> {
    this.reset(config);
  }

  private toSlot(p: BoxingPlayerConfig, fallbackIdx: number): TournamentBracketSlot {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    return {
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[fallbackIdx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[fallbackIdx % defaultColors.length]!,
    };
  }

  private loadPair(p0: TournamentBracketSlot, p1: TournamentBracketSlot, p1IsAi: boolean): void {
    const makeBoxer = (slot: TournamentBracketSlot, isAi: boolean): BoxerSnapshot => ({
      playerId: slot.playerId,
      name: slot.name,
      characterId: slot.characterId,
      themeColor: slot.themeColor,
      isAi,
      hp: BOXING_CONSTANTS.MAX_HP,
      stamina: 100,
      knockdownsTaken: 0,
      guarding: false,
      dodgeDir: 0,
      dodgeTimer: 0,
      counterWindowTimer: 0,
      punchKind: null,
      punchTimer: 0,
      hitTimer: 0,
      knockedDown: false,
      punchesLanded: 0,
    });

    this.boxers = [makeBoxer(p0, false), makeBoxer(p1, p1IsAi)];
    this.timeLeft = BOXING_CONSTANTS.MATCH_TIME_S;
    this.kdTimer = 0;
    this.cooldowns = [0, 0];
    this.aiTimer = 1.4;
    this.aiStep = 0;
  }

  public reset(config?: BoxingConfig): void {
    const rawList: BoxingPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    this.winnerPlayerId = null;
    this.events = [];

    if (rawList.length >= 3) {
      const slots = rawList.slice(0, 4).map((p, i) => this.toSlot(p, i));
      this.tournament = createSingleEliminationBracket(slots, BOXING_CONSTANTS.BRACKET_AUTO_ADVANCE_S);
      const activeMatch = this.tournament.matches[this.tournament.currentMatchIndex];
      this.loadPair(activeMatch.p1!, activeMatch.p2!, false);
      this.phase = 'bracket_intro';
      this.lastCallout = 'TOURNAMENT BRACKET';
      return;
    }

    this.tournament = null;
    const p0 = this.toSlot(rawList[0]!, 0);
    const p1Raw = rawList[1];
    const aiChar = AI_CHARS.find((c) => c !== p0.characterId) ?? 'burger';
    const p1: TournamentBracketSlot = p1Raw
      ? this.toSlot(p1Raw, 1)
      : {
          playerId: 'ai_champ',
          name: 'King Burger',
          characterId: aiChar,
          themeColor: p0.themeColor === 'coral' ? 'amber' : 'coral',
        };
    this.loadPair(p0, p1, !p1Raw);
    this.phase = 'fighting';
    this.lastCallout = 'DING DING! FIGHT!';
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<BoxingPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    updateBracketMetadata(this.tournament, playerId, meta);
    const b = this.boxers.find((pl) => pl.playerId === playerId);
    if (!b) return;
    if (meta.name) b.name = meta.name;
    if (meta.characterId) b.characterId = meta.characterId;
    if (meta.themeColor) b.themeColor = meta.themeColor;
  }

  private resolveIdx(playerId: string): 0 | 1 | null {
    if (this.boxers[0].playerId === playerId) return 0;
    if (this.boxers[1].playerId === playerId) return 1;
    if (this.tournament || !this.boxers[1].isAi) return null;
    return 0;
  }

  public applyInput(input: BoxingInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'ADVANCE_BRACKET') {
      if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
        this.phase = 'fighting';
        this.lastCallout = 'DING DING! FIGHT!';
      }
      return;
    }

    const idx = this.resolveIdx(input.playerId);
    if (idx === null || this.phase !== 'fighting') return;
    const b = this.boxers[idx];

    if (input.action.kind === 'guard') {
      b.guarding = Boolean(input.action.guardActive);
      return;
    }

    if (input.action.kind === 'dodge_left' || input.action.kind === 'dodge_right') {
      b.guarding = false;
      b.dodgeDir = input.action.kind === 'dodge_left' ? -1 : 1;
      b.dodgeTimer = BOXING_CONSTANTS.DODGE_WINDOW_S;
      return;
    }

    this.executePunch(idx, input.action.kind, input.action.power ?? 0.8);
  }

  private executePunch(attackerIdx: 0 | 1, kind: BoxingActionKind, rawPower: number): void {
    const defenderIdx: 0 | 1 = attackerIdx === 0 ? 1 : 0;
    const atk = this.boxers[attackerIdx];
    const def = this.boxers[defenderIdx];

    if (this.cooldowns[attackerIdx] > 0 || atk.stamina < 10) return;

    const power = clamp(rawPower, 0.4, 1.0);
    atk.guarding = false;
    atk.punchKind = kind;
    atk.punchTimer = BOXING_CONSTANTS.PUNCH_ANIM_S;
    atk.stamina = Math.max(0, atk.stamina - (kind === 'uppercut' ? 18 : 12));
    this.cooldowns[attackerIdx] = BOXING_CONSTANTS.PUNCH_COOLDOWN_S;

    this.events.push({ type: 'PUNCH_SWING', boxerIndex: attackerIdx, kind });

    // Check if defender is weaving/dodging!
    if (def.dodgeTimer > 0) {
      def.counterWindowTimer = BOXING_CONSTANTS.COUNTER_WINDOW_S;
      this.lastCallout = 'SLIP! COUNTER OPEN!';
      this.events.push({ type: 'WEAVE_DODGE', boxerIndex: defenderIdx });
      return;
    }

    const isCounter = atk.counterWindowTimer > 0;
    if (isCounter) atk.counterWindowTimer = 0;

    const baseDmg = kind === 'uppercut' ? 20 : kind === 'hook_right' ? 15 : 11;
    let dmg = Math.round(baseDmg * (0.75 + power * 0.45) * (isCounter ? 1.65 : 1.0));
    const blocked = def.guarding;
    if (blocked) {
      dmg = Math.max(2, Math.round(dmg * 0.22));
      this.lastCallout = 'BLOCKED!';
    } else {
      atk.punchesLanded++;
      def.hitTimer = 0.22;
      this.lastCallout = isCounter
        ? '⚡ COUNTER SMASH!'
        : kind === 'uppercut'
          ? '💥 UPPERCUT!'
          : kind === 'hook_right'
            ? '🥊 HEAVY HOOK!'
            : 'POW! JAB!';
    }

    def.hp = Math.max(0, def.hp - dmg);
    this.events.push({
      type: 'PUNCH_HIT',
      attackerIndex: attackerIdx,
      defenderIndex: defenderIdx,
      damage: dmg,
      isCounter,
      blocked,
    });

    if (def.hp <= 0) {
      this.triggerKnockdown(defenderIdx, attackerIdx);
    }
  }

  private finishBout(winnerIdx: 0 | 1, callout: string): void {
    const winner = this.boxers[winnerIdx];
    if (this.tournament) {
      const winnerSlot: TournamentBracketSlot = {
        playerId: winner.playerId,
        name: winner.name,
        characterId: winner.characterId,
        themeColor: winner.themeColor,
      };
      const res = recordBracketMatchWinner(
        this.tournament,
        winnerSlot,
        this.boxers[0].hp,
        this.boxers[1].hp,
        BOXING_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
      );
      if (!res.finished && res.nextMatch?.p1 && res.nextMatch.p2) {
        this.loadPair(res.nextMatch.p1, res.nextMatch.p2, false);
        this.phase = 'bracket_between';
        this.lastCallout = 'NEXT BOUT UP!';
        return;
      }
    }
    this.phase = 'game_over';
    this.winnerPlayerId = winner.playerId;
    this.lastCallout = callout;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: winner.playerId,
      boxers: [{ ...this.boxers[0] }, { ...this.boxers[1] }],
    });
  }

  private triggerKnockdown(loserIdx: 0 | 1, winnerIdx: 0 | 1): void {
    const loser = this.boxers[loserIdx];
    const winner = this.boxers[winnerIdx];
    loser.knockdownsTaken++;
    loser.knockedDown = true;
    loser.guarding = false;
    this.events.push({ type: 'KNOCKDOWN', loserIndex: loserIdx, winnerIndex: winnerIdx });

    if (loser.knockdownsTaken >= BOXING_CONSTANTS.KNOCKDOWNS_FOR_TKO) {
      this.finishBout(winnerIdx, `🏆 KO! ${winner.name.toUpperCase()} WINS!`);
    } else {
      this.phase = 'knockdown';
      this.kdTimer = BOXING_CONSTANTS.KD_RECOVERY_S;
      this.lastCallout = `DOWN! ${loser.name.toUpperCase()} GETS BACK UP!`;
    }
  }

  private stepAi(dt: number): void {
    const ai = this.boxers[1];
    if (!ai.isAi || ai.knockedDown) return;
    this.aiTimer -= dt;
    if (this.aiTimer > 0) return;

    this.aiStep++;
    const mod = this.aiStep % 4;
    if (mod === 1) {
      ai.guarding = true;
      this.aiTimer = 0.7;
    } else if (mod === 2) {
      ai.guarding = false;
      this.executePunch(1, 'jab_left', 0.65);
      this.aiTimer = 0.8;
    } else if (mod === 3) {
      ai.guarding = false;
      this.executePunch(1, 'hook_right', 0.75);
      this.aiTimer = 0.95;
    } else {
      ai.guarding = false;
      this.aiTimer = 0.6;
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if ((this.phase === 'bracket_intro' || this.phase === 'bracket_between') && this.tournament) {
      this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - dt);
      if (this.tournament.autoAdvanceSec <= 0) {
        this.phase = 'fighting';
        this.lastCallout = 'DING DING! FIGHT!';
      }
      return;
    }

    if (this.phase === 'knockdown') {
      this.kdTimer -= dt;
      if (this.kdTimer <= 0) {
        for (const b of this.boxers) {
          if (b.knockedDown) {
            b.knockedDown = false;
            b.hp = 75;
            b.stamina = 100;
          }
        }
        this.phase = 'fighting';
        this.lastCallout = 'ROUND CONTINUES!';
      }
      return;
    }

    if (this.phase !== 'fighting') return;

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.stepAi(dt);

    for (let i = 0; i < 2; i++) {
      const b = this.boxers[i]!;
      this.cooldowns[i] = Math.max(0, this.cooldowns[i]! - dt);
      b.stamina = Math.min(100, b.stamina + dt * 26);
      if (b.punchTimer > 0) {
        b.punchTimer = Math.max(0, b.punchTimer - dt);
        if (b.punchTimer === 0) b.punchKind = null;
      }
      if (b.dodgeTimer > 0) {
        b.dodgeTimer = Math.max(0, b.dodgeTimer - dt);
        if (b.dodgeTimer === 0) b.dodgeDir = 0;
      }
      if (b.counterWindowTimer > 0) b.counterWindowTimer = Math.max(0, b.counterWindowTimer - dt);
      if (b.hitTimer > 0) b.hitTimer = Math.max(0, b.hitTimer - dt);
    }

    if (this.timeLeft <= 0) {
      const [b0, b1] = this.boxers;
      const winIdx: 0 | 1 =
        b0.knockdownsTaken !== b1.knockdownsTaken
          ? b0.knockdownsTaken < b1.knockdownsTaken
            ? 0
            : 1
          : b0.hp >= b1.hp
            ? 0
            : 1;
      this.finishBout(winIdx, `DECISION! ${this.boxers[winIdx].name.toUpperCase()} WINS!`);
    }
  }

  public getSnapshot(): BoxingSnapshot {
    return {
      phase: this.phase,
      timeLeft: Number(this.timeLeft.toFixed(1)),
      boxers: [{ ...this.boxers[0] }, { ...this.boxers[1] }],
      lastCallout: this.lastCallout,
      tournament: cloneTournamentBracket(this.tournament),
      winnerPlayerId: this.winnerPlayerId,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): BoxingEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
