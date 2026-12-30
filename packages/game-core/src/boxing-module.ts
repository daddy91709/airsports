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
  MATCH_TIME_S: 60,
  MAX_HP: 100,
  KNOCKDOWNS_FOR_TKO: 2,
  PUNCH_ANIM_S: 0.34,
  PUNCH_COOLDOWN_S: 0.52,
  RUSH_PUNCH_COOLDOWN_S: 0.30,
  DODGE_WINDOW_S: 0.48,
  COUNTER_WINDOW_S: 1.25,
  KD_RECOVERY_S: 2.2,
  KD_RHYTHM_HITS_NEEDED: 3,
  BRACKET_AUTO_ADVANCE_S: 5.0,
  BASE_BPM: 92,
  RUSH_BPM: 106,
  RUSH_DURATION_S: 4.2,
  BEAT_PERFECT_TOL: 0.16,
  BEAT_GOOD_TOL: 0.27,
} as const;

export type BeatTiming = 'perfect' | 'good' | 'off';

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
  groove: number;
  rushTimer: number;
  beatStreak: number;
  lastTiming: BeatTiming | null;
  lastTimingTimer: number;
  telegraphKind: BoxingActionKind | null;
  telegraphTimer: number;
  kdRecoveryHits: number;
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
  bpm: number;
  beatPhase: number;
  beatIndex: number;
  rushActive: boolean;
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
  | { type: 'BEAT_TICK'; beatIndex: number; bpm: number; rushActive: boolean }
  | { type: 'RUSH_START'; boxerIndex: 0 | 1 }
  | { type: 'PUNCH_SWING'; boxerIndex: 0 | 1; kind: BoxingActionKind }
  | {
      type: 'PUNCH_HIT';
      attackerIndex: 0 | 1;
      defenderIndex: 0 | 1;
      damage: number;
      isCounter: boolean;
      blocked: boolean;
      timing: BeatTiming;
      guardBreak: boolean;
      inRush: boolean;
    }
  | { type: 'WEAVE_DODGE'; boxerIndex: 0 | 1; onBeat: boolean }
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
  private beatPhase = 0;
  private beatIndex = 0;
  private aiBeatStep = 0;
  private aiPendingPunch: BoxingActionKind | null = null;
  private calloutLockTimer = 0;

  private lastCallout: string | null = 'FIGHT!';
  private winnerPlayerId: string | null = null;
  private events: BoxingEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: BoxingConfig): Promise<void> {
    this.reset(config);
  }

  private getCurrentBpm(): number {
    const rushActive = this.boxers[0].rushTimer > 0 || this.boxers[1].rushTimer > 0;
    return rushActive || this.timeLeft <= 15 ? BOXING_CONSTANTS.RUSH_BPM : BOXING_CONSTANTS.BASE_BPM;
  }

  private judgeBeat(): BeatTiming {
    const dist = Math.min(this.beatPhase, 1 - this.beatPhase);
    if (dist <= BOXING_CONSTANTS.BEAT_PERFECT_TOL) return 'perfect';
    if (dist <= BOXING_CONSTANTS.BEAT_GOOD_TOL) return 'good';
    return 'off';
  }

  private setCallout(text: string, lockSec = 0): void {
    if (lockSec <= 0 && this.calloutLockTimer > 0) return;
    this.lastCallout = text;
    if (lockSec > 0) this.calloutLockTimer = lockSec;
  }

  private addGroove(idx: 0 | 1, amount: number): void {
    const b = this.boxers[idx];
    if (b.rushTimer > 0) return;
    const scaled = b.isAi ? amount * 0.75 : amount;
    b.groove = clamp(b.groove + scaled, 0, 100);
    if (b.groove >= 100) {
      b.groove = 100;
      b.rushTimer = BOXING_CONSTANTS.RUSH_DURATION_S;
      b.stamina = 100;
      this.cooldowns[idx] = 0;
      this.events.push({ type: 'RUSH_START', boxerIndex: idx });
      this.setCallout('RUSH TIME!', 0.85);
    }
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
      groove: 0,
      rushTimer: 0,
      beatStreak: 0,
      lastTiming: null,
      lastTimingTimer: 0,
      telegraphKind: null,
      telegraphTimer: 0,
      kdRecoveryHits: 0,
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
    this.beatPhase = 0;
    this.beatIndex = 0;
    this.aiBeatStep = 0;
    this.aiPendingPunch = null;
    this.calloutLockTimer = 0;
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
    this.lastCallout = 'FIGHT!';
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
        this.lastCallout = 'FIGHT!';
      }
      return;
    }

    const idx = this.resolveIdx(input.playerId);
    if (idx === null) return;
    const b = this.boxers[idx];

    // Rhythmic knockdown get-up: punch/dodge on the beat to stand up early!
    if (this.phase === 'knockdown') {
      if (
        b.knockedDown &&
        input.action.kind !== 'guard' &&
        this.cooldowns[idx] <= 0
      ) {
        const timing = this.judgeBeat();
        this.cooldowns[idx] = 0.2;
        b.lastTiming = timing;
        b.lastTimingTimer = 0.4;
        b.kdRecoveryHits = Math.min(BOXING_CONSTANTS.KD_RHYTHM_HITS_NEEDED, b.kdRecoveryHits + 1);
        if (b.kdRecoveryHits >= BOXING_CONSTANTS.KD_RHYTHM_HITS_NEEDED) {
          b.knockedDown = false;
          b.hp = 90;
          b.stamina = 100;
          b.kdRecoveryHits = 0;
          this.addGroove(idx, 25);
          this.phase = 'fighting';
          this.setCallout('RHYTHM GET-UP!', 0.75);
        }
      }
      return;
    }

    if (this.phase !== 'fighting') return;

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

    const inRush = atk.rushTimer > 0;
    if (this.cooldowns[attackerIdx] > 0 || (!inRush && atk.stamina < 14)) return;

    const timing = this.judgeBeat();
    atk.lastTiming = timing;
    atk.lastTimingTimer = 0.45;
    if (timing === 'off') {
      atk.beatStreak = 0;
    } else {
      atk.beatStreak++;
    }

    const power = clamp(rawPower, 0.4, 1.0);
    atk.guarding = false;
    atk.telegraphKind = null;
    atk.telegraphTimer = 0;
    atk.punchKind = kind;
    atk.punchTimer = BOXING_CONSTANTS.PUNCH_ANIM_S;
    const baseCost = (kind === 'uppercut' ? 18 : 12) + (timing === 'off' && !inRush ? 8 : 0);
    atk.stamina = Math.max(0, atk.stamina - (inRush ? baseCost * 0.5 : baseCost));
    this.cooldowns[attackerIdx] = inRush
      ? BOXING_CONSTANTS.RUSH_PUNCH_COOLDOWN_S
      : BOXING_CONSTANTS.PUNCH_COOLDOWN_S + (timing === 'off' ? 0.14 : 0);

    this.events.push({ type: 'PUNCH_SWING', boxerIndex: attackerIdx, kind });

    // Defender slip/weave dodge check!
    if (def.dodgeTimer > 0) {
      const defTiming = this.judgeBeat();
      const onBeat = defTiming !== 'off';
      def.counterWindowTimer = BOXING_CONSTANTS.COUNTER_WINDOW_S;
      def.lastTiming = onBeat ? 'perfect' : 'good';
      def.lastTimingTimer = 0.55;
      this.addGroove(defenderIdx, onBeat ? 24 : 18);
      this.setCallout(onBeat ? 'PERFECT SLIP!' : 'SLIP! COUNTER!', 0.45);
      this.events.push({ type: 'WEAVE_DODGE', boxerIndex: defenderIdx, onBeat });
      return;
    }

    const isCounter = atk.counterWindowTimer > 0;
    if (isCounter) atk.counterWindowTimer = 0;

    const beatMult = timing === 'perfect' ? 1.18 : timing === 'good' ? 1.08 : 0.75;
    const baseDmg = kind === 'uppercut' ? 8.5 : kind === 'hook_right' ? 6.5 : 4.5;
    let dmg = Math.round(baseDmg * (0.78 + power * 0.34) * beatMult * (isCounter ? 1.5 : 1.0));
    let blocked = def.guarding;
    let guardBreak = false;

    if (blocked && inRush) {
      // RUSH TIME punches smash straight through guard!
      blocked = false;
      guardBreak = true;
      def.guarding = false;
      def.hitTimer = 0.28;
      dmg = Math.round(dmg * 1.2);
      atk.punchesLanded++;
      this.setCallout('GUARD BREAK!', 0.8);
    } else if (blocked) {
      dmg = Math.max(1, Math.round(dmg * 0.2));
      const defOnBeat = this.judgeBeat() !== 'off';
      this.addGroove(defenderIdx, defOnBeat ? 10 : 5);
      this.addGroove(attackerIdx, timing === 'perfect' ? 7 : timing === 'good' ? 5 : 1);
      this.setCallout('BLOCKED!');
    } else {
      atk.punchesLanded++;
      def.hitTimer = 0.22;
      this.addGroove(attackerIdx, timing === 'perfect' ? 16 : timing === 'good' ? 10 : 1);
      if (isCounter) {
        this.setCallout('COUNTER SMASH!', 0.55);
      } else if (kind === 'uppercut') {
        this.setCallout('UPPERCUT!');
      } else if (kind === 'hook_right') {
        this.setCallout('HEAVY HOOK!');
      } else {
        this.setCallout(timing === 'perfect' ? 'ON-BEAT JAB!' : 'JAB!');
      }
    }

    def.hp = Math.max(0, def.hp - dmg);
    this.events.push({
      type: 'PUNCH_HIT',
      attackerIndex: attackerIdx,
      defenderIndex: defenderIdx,
      damage: dmg,
      isCounter,
      blocked,
      timing,
      guardBreak,
      inRush,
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
    this.calloutLockTimer = 0;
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
    loser.telegraphKind = null;
    loser.telegraphTimer = 0;
    loser.kdRecoveryHits = 0;
    this.events.push({ type: 'KNOCKDOWN', loserIndex: loserIdx, winnerIndex: winnerIdx });

    if (loser.knockdownsTaken >= BOXING_CONSTANTS.KNOCKDOWNS_FOR_TKO) {
      this.finishBout(winnerIdx, `KO! ${winner.name.toUpperCase()} WINS!`);
    } else {
      this.phase = 'knockdown';
      this.kdTimer = BOXING_CONSTANTS.KD_RECOVERY_S;
      this.setCallout('KNOCKDOWN!', 0.9);
    }
  }

  private onBeatTick(bpm: number): void {
    const ai = this.boxers[1];
    if (this.phase !== 'fighting' || !ai.isAi || ai.knockedDown) return;
    // Stay open for the first 2 beats (~1.0s) so players can start cleanly
    if (this.beatIndex <= 2) return;

    const beatDur = 60 / bpm;
    const mod = this.aiBeatStep % 8;
    this.aiBeatStep++;

    if (mod === 0) {
      ai.guarding = false;
      this.aiPendingPunch = this.aiBeatStep % 2 === 1 ? 'jab_left' : 'hook_right';
      ai.telegraphKind = this.aiPendingPunch;
      ai.telegraphTimer = beatDur * 0.9;
    } else if (mod === 1 && this.aiPendingPunch) {
      const k = this.aiPendingPunch;
      this.aiPendingPunch = null;
      this.executePunch(1, k, 0.68);
    } else if (mod === 3) {
      ai.telegraphKind = null;
      ai.guarding = true;
    } else if (mod === 4) {
      ai.guarding = false;
    } else if (mod === 5) {
      ai.guarding = false;
      this.aiPendingPunch = 'uppercut';
      ai.telegraphKind = 'uppercut';
      ai.telegraphTimer = beatDur * 0.9;
    } else if (mod === 6 && this.aiPendingPunch) {
      const k = this.aiPendingPunch;
      this.aiPendingPunch = null;
      this.executePunch(1, k, 0.74);
    } else {
      ai.guarding = false;
      ai.telegraphKind = null;
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if ((this.phase === 'bracket_intro' || this.phase === 'bracket_between') && this.tournament) {
      this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - dt);
      if (this.tournament.autoAdvanceSec <= 0) {
        this.phase = 'fighting';
        this.lastCallout = 'FIGHT!';
      }
      return;
    }

    if (this.calloutLockTimer > 0) {
      this.calloutLockTimer = Math.max(0, this.calloutLockTimer - dt);
    }

    if (this.phase === 'fighting' || this.phase === 'knockdown') {
      const bpm = this.getCurrentBpm();
      const rushActive = this.boxers[0].rushTimer > 0 || this.boxers[1].rushTimer > 0;
      this.beatPhase += dt * (bpm / 60);
      while (this.beatPhase >= 1) {
        this.beatPhase -= 1;
        this.beatIndex++;
        this.events.push({ type: 'BEAT_TICK', beatIndex: this.beatIndex, bpm, rushActive });
        this.onBeatTick(bpm);
      }
    }

    if (this.phase === 'knockdown') {
      for (let i = 0; i < 2; i++) {
        this.cooldowns[i] = Math.max(0, this.cooldowns[i]! - dt);
        const b = this.boxers[i]!;
        if (b.lastTimingTimer > 0) {
          b.lastTimingTimer = Math.max(0, b.lastTimingTimer - dt);
          if (b.lastTimingTimer === 0) b.lastTiming = null;
        }
      }
      this.kdTimer -= dt;
      if (this.kdTimer <= 0) {
        for (const b of this.boxers) {
          if (b.knockedDown) {
            b.knockedDown = false;
            b.hp = 75;
            b.stamina = 100;
            b.kdRecoveryHits = 0;
          }
        }
        this.phase = 'fighting';
        this.lastCallout = 'ROUND CONTINUES!';
      }
      return;
    }

    if (this.phase !== 'fighting') return;

    this.timeLeft = Math.max(0, this.timeLeft - dt);

    for (let i = 0; i < 2; i++) {
      const b = this.boxers[i]!;
      this.cooldowns[i] = Math.max(0, this.cooldowns[i]! - dt);
      b.stamina = Math.min(100, b.stamina + dt * (b.rushTimer > 0 ? 36 : 22));
      if (b.rushTimer > 0) {
        b.rushTimer = Math.max(0, b.rushTimer - dt);
        b.groove = clamp((b.rushTimer / BOXING_CONSTANTS.RUSH_DURATION_S) * 100, 0, 100);
      }
      if (b.punchTimer > 0) {
        b.punchTimer = Math.max(0, b.punchTimer - dt);
        if (b.punchTimer === 0) b.punchKind = null;
      }
      if (b.telegraphTimer > 0) {
        b.telegraphTimer = Math.max(0, b.telegraphTimer - dt);
        if (b.telegraphTimer === 0) b.telegraphKind = null;
      }
      if (b.dodgeTimer > 0) {
        b.dodgeTimer = Math.max(0, b.dodgeTimer - dt);
        if (b.dodgeTimer === 0) b.dodgeDir = 0;
      }
      if (b.lastTimingTimer > 0) {
        b.lastTimingTimer = Math.max(0, b.lastTimingTimer - dt);
        if (b.lastTimingTimer === 0) b.lastTiming = null;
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
    const rushActive = this.boxers[0].rushTimer > 0 || this.boxers[1].rushTimer > 0;
    return {
      phase: this.phase,
      timeLeft: Number(this.timeLeft.toFixed(1)),
      bpm: this.getCurrentBpm(),
      beatPhase: Number(this.beatPhase.toFixed(3)),
      beatIndex: this.beatIndex,
      rushActive,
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
