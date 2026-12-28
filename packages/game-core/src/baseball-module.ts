import {
  type BaseballSwingPayload,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const BASEBALL_CONSTANTS = {
  MOUND_Z: -16.2,
  PLATE_Z: 0.0,
  PITCHES_PER_BATTER: 5, // Pitch 5 is Golden Fireball (2x points!)
  WINDUP_DURATION_S: 0.85,
  FLIGHT_DURATION_S: 1.55,
  RESULT_PAUSE_S: 1.05,
} as const;

export type PitchKind = 'fastball' | 'curveball' | 'changeup' | 'golden';

export interface PitchSpec {
  kind: PitchKind;
  label: string;
  durationS: number;
  curveX: number;
  isGolden: boolean;
}

const PITCH_SEQUENCE: readonly PitchSpec[] = [
  { kind: 'fastball', label: 'FASTBALL', durationS: 0.98, curveX: 0, isGolden: false },
  { kind: 'curveball', label: 'CURVEBALL', durationS: 1.15, curveX: 0.65, isGolden: false },
  { kind: 'changeup', label: 'CHANGEUP', durationS: 1.28, curveX: -0.25, isGolden: false },
  { kind: 'fastball', label: 'HEAT FASTBALL', durationS: 0.92, curveX: 0.12, isGolden: false },
  { kind: 'golden', label: '🔥 GOLDEN BALL (2x)', durationS: 1.06, curveX: 0, isGolden: true },
] as const;

export type HitOutcomeKind = 'homerun' | 'triple' | 'double' | 'foul' | 'strike';

export interface BaseballHitOutcome {
  kind: HitOutcomeKind;
  points: number;
  distanceM: number;
  callout: string;
  targetX: number;
  targetY: number;
  targetZ: number;
  peakY: number;
}

export function evaluateBaseballSwing(
  ballZ: number,
  swing: BaseballSwingPayload,
  isGolden: boolean,
): BaseballHitOutcome {
  // Ideal contact at home plate z = 0.0 (-0.95..+0.95 is sweet spot!)
  const err = ballZ - BASEBALL_CONSTANTS.PLATE_Z;
  const absErr = Math.abs(err);
  const mult = isGolden ? 2 : 1;

  if (absErr <= 1.05 && swing.power >= 0.62) {
    const quality = clamp(1 - absErr / 1.15, 0.2, 1.0);
    const dist = Math.round(104 + quality * 26 + swing.power * 16);
    const pullX = clamp(err * 10, -14, 14);
    return {
      kind: 'homerun',
      points: 3 * mult,
      distanceM: dist,
      callout: isGolden ? `🔥 GOLDEN HR! ${dist}m (+6)` : `HOME RUN! ${dist}m (+3)`,
      targetX: pullX,
      targetY: 7.5,
      targetZ: -44,
      peakY: 16.5 + quality * 5,
    };
  }

  if (absErr <= 1.85) {
    const dist = Math.round(68 + swing.power * 26);
    const isTriple = dist >= 84;
    const pts = (isTriple ? 2 : 1) * mult;
    return {
      kind: isTriple ? 'triple' : 'double',
      points: pts,
      distanceM: dist,
      callout: `${isTriple ? 'TRIPLE' : 'DOUBLE'}! ${dist}m (+${pts})`,
      targetX: clamp(err * 9, -15, 15),
      targetY: 0.25,
      targetZ: -31,
      peakY: 9.2,
    };
  }

  if (absErr <= 2.95) {
    return {
      kind: 'foul',
      points: 0,
      distanceM: 28,
      callout: err < 0 ? 'EARLY FOUL!' : 'LATE FOUL!',
      targetX: err < 0 ? -18 : 18,
      targetY: 0.4,
      targetZ: -12,
      peakY: 7.5,
    };
  }

  return {
    kind: 'strike',
    points: 0,
    distanceM: 0,
    callout: 'STRIKE! WHIFF!',
    targetX: 0,
    targetY: 0.85,
    targetZ: 2.8,
    peakY: 1.1,
  };
}

export interface BaseballPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface BaseballConfig {
  players: BaseballPlayerConfig[];
}

export interface BaseballPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  pitchPoints: Array<number | null>; // length 5
  totalScore: number;
  homeRuns: number;
  longestM: number;
}

export type BaseballPhase = 'windup' | 'pitching' | 'ball_flight' | 'result' | 'game_over';

export interface BaseballSnapshot {
  phase: BaseballPhase;
  pitchIndex: number; // 0..4
  pitchLabel: string;
  isGoldenPitch: boolean;
  activePlayerIndex: number;
  activePlayerId: string;
  players: BaseballPlayerSnapshot[];
  ballPos: { x: number; y: number; z: number };
  /** 0..1 progress of pitch toward plate (0.85..1.0 = sweet spot timing window). */
  pitchProgress: number;
  swingAnimTimer: number;
  lastCallout: string | null;
  lastOutcome: BaseballHitOutcome | null;
  isGameFinished: boolean;
}

export type BaseballInput =
  | { type: 'BASEBALL_SWING'; swing: BaseballSwingPayload }
  | { type: 'RESET_GAME'; players?: BaseballPlayerConfig[] };

export type BaseballEvent =
  | { type: 'PITCH_THROWN'; pitchKind: PitchKind }
  | { type: 'BAT_CONTACT'; playerId: string; outcome: BaseballHitOutcome }
  | { type: 'STRIKE_OUT'; playerId: string }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: BaseballPlayerSnapshot[] };

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class BaseballSportModule
  implements SportModule<BaseballConfig, BaseballInput, BaseballSnapshot, BaseballEvent>
{
  public readonly id = 'baseball';
  public readonly name = 'Baseball';

  private players: BaseballPlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private pitchIndex = 0;
  private phase: BaseballPhase = 'windup';
  private phaseTimer = 0;
  private swingAnimTimer = 0;
  private swungThisPitch = false;

  private ballPos: { x: number; y: number; z: number } = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
  private flightStart = { x: 0, y: 1.05, z: 0 };
  private pendingOutcome: BaseballHitOutcome | null = null;
  private lastOutcome: BaseballHitOutcome | null = null;
  private lastCallout: string | null = null;
  private events: BaseballEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: BaseballConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: BaseballConfig): void {
    const list: BaseballPlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      pitchPoints: [null, null, null, null, null],
      totalScore: 0,
      homeRuns: 0,
      longestM: 0,
    }));
    this.activePlayerIndex = 0;
    this.pitchIndex = 0;
    this.phase = 'windup';
    this.phaseTimer = 0;
    this.swingAnimTimer = 0;
    this.swungThisPitch = false;
    this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
    this.pendingOutcome = null;
    this.lastOutcome = null;
    this.lastCallout = PITCH_SEQUENCE[0]!.label;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<BaseballPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private currentPitch(): PitchSpec {
    return PITCH_SEQUENCE[this.pitchIndex % PITCH_SEQUENCE.length]!;
  }

  public applyInput(input: BaseballInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'BASEBALL_SWING') {
      if (this.phase !== 'pitching' || this.swungThisPitch) return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      this.swungThisPitch = true;
      this.swingAnimTimer = 0.36;
      const pitch = this.currentPitch();
      const outcome = evaluateBaseballSwing(this.ballPos.z, input.swing, pitch.isGolden);

      if (outcome.kind === 'strike') {
        this.recordOutcome(outcome);
        return;
      }

      this.pendingOutcome = outcome;
      this.flightStart = { ...this.ballPos };
      this.phase = 'ball_flight';
      this.phaseTimer = 0;
      this.lastCallout = outcome.callout;
      this.events.push({ type: 'BAT_CONTACT', playerId: active.playerId, outcome });
    }
  }

  private recordOutcome(outcome: BaseballHitOutcome): void {
    const active = this.players[this.activePlayerIndex]!;
    active.pitchPoints[this.pitchIndex] = outcome.points;
    active.totalScore += outcome.points;
    if (outcome.kind === 'homerun') active.homeRuns++;
    if (outcome.distanceM > active.longestM) active.longestM = outcome.distanceM;
    this.lastOutcome = outcome;
    this.lastCallout = outcome.callout;
    this.pendingOutcome = null;
    this.phase = 'result';
    this.phaseTimer = 0;
    if (outcome.kind === 'strike') {
      this.events.push({ type: 'STRIKE_OUT', playerId: active.playerId });
    }
  }

  private advancePitch(): void {
    this.swungThisPitch = false;
    this.phaseTimer = 0;
    if (this.pitchIndex + 1 < BASEBALL_CONSTANTS.PITCHES_PER_BATTER) {
      this.pitchIndex++;
      this.phase = 'windup';
      this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
      this.lastCallout = this.currentPitch().label;
      return;
    }

    this.pitchIndex = 0;
    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.phase = 'windup';
      this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
      this.lastCallout = this.currentPitch().label;
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore || b.longestM - a.longestM);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, pitchPoints: [...p.pitchPoints] })),
    });
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.swingAnimTimer > 0) {
      this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
    }

    if (this.phase === 'windup') {
      this.phaseTimer += dt;
      this.ballPos = { x: 0, y: 1.35 + Math.sin(this.phaseTimer * 5) * 0.1, z: BASEBALL_CONSTANTS.MOUND_Z };
      if (this.phaseTimer >= BASEBALL_CONSTANTS.WINDUP_DURATION_S) {
        this.phase = 'pitching';
        this.phaseTimer = 0;
        this.events.push({ type: 'PITCH_THROWN', pitchKind: this.currentPitch().kind });
      }
      return;
    }

    if (this.phase === 'pitching') {
      const pitch = this.currentPitch();
      this.phaseTimer += dt;
      const u = this.phaseTimer / pitch.durationS;
      const z = BASEBALL_CONSTANTS.MOUND_Z + (BASEBALL_CONSTANTS.PLATE_Z - BASEBALL_CONSTANTS.MOUND_Z) * u;
      const curve = Math.sin(clamp(u, 0, 1) * Math.PI) * pitch.curveX;
      const y = 1.42 - 0.36 * clamp(u, 0, 1.1) + Math.sin(clamp(u, 0, 1) * Math.PI) * 0.22;
      this.ballPos = { x: curve, y, z };

      if (z >= 2.2) {
        this.recordOutcome({
          kind: 'strike',
          points: 0,
          distanceM: 0,
          callout: 'STRIKE! LOOKING!',
          targetX: 0,
          targetY: 0.85,
          targetZ: 2.5,
          peakY: 1.0,
        });
      }
      return;
    }

    if (this.phase === 'ball_flight') {
      this.phaseTimer += dt;
      const u = clamp(this.phaseTimer / BASEBALL_CONSTANTS.FLIGHT_DURATION_S, 0, 1);
      const out = this.pendingOutcome!;
      const baseH = this.flightStart.y + (out.targetY - this.flightStart.y) * u;
      const arc = 4 * u * (1 - u) * (out.peakY - (this.flightStart.y + out.targetY) * 0.5);
      this.ballPos = {
        x: this.flightStart.x + (out.targetX - this.flightStart.x) * u,
        y: Math.max(0.1, baseH + arc),
        z: this.flightStart.z + (out.targetZ - this.flightStart.z) * u,
      };
      if (u >= 1) {
        this.recordOutcome(out);
      }
      return;
    }

    if (this.phase === 'result') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= BASEBALL_CONSTANTS.RESULT_PAUSE_S) {
        this.advancePitch();
      }
    }
  }

  public getSnapshot(): BaseballSnapshot {
    const pitch = this.currentPitch();
    const active = this.players[this.activePlayerIndex]!;
    const prog =
      this.phase === 'pitching'
        ? clamp(
            (this.ballPos.z - BASEBALL_CONSTANTS.MOUND_Z) /
              (BASEBALL_CONSTANTS.PLATE_Z - BASEBALL_CONSTANTS.MOUND_Z),
            0,
            1.15,
          )
        : 0;
    return {
      phase: this.phase,
      pitchIndex: this.pitchIndex,
      pitchLabel: pitch.label,
      isGoldenPitch: pitch.isGolden,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, pitchPoints: [...p.pitchPoints] })),
      ballPos: { ...this.ballPos },
      pitchProgress: prog,
      swingAnimTimer: this.swingAnimTimer,
      lastCallout: this.lastCallout,
      lastOutcome: this.lastOutcome,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): BaseballEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
