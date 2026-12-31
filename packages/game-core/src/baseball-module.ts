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
  READY_ANIM_S: 0.9,
  WINDUP_DURATION_S: 0.85,
  FLIGHT_DURATION_S: 1.55,
  RESULT_PAUSE_S: 1.05,
} as const;

export type PitchKind =
  | 'fastball'
  | 'turbo_heater'
  | 'slider'
  | 'curveball'
  | 'splitter'
  | 'changeup'
  | 'knuckle'
  | 'golden';

export interface PitchSpec {
  kind: PitchKind;
  label: string;
  durationS: number;
  windupS: number;
  curveX: number;
  dropY: number;
  lateBreak: boolean;
  /** >0 surges faster late in flight, <0 stutters/brakes mid-flight. */
  speedSurge: number;
  /** Knuckleball lateral flutter amplitude. */
  wobble: number;
  surprise: boolean;
  isGolden: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePitchSpec(kind: Exclude<PitchKind, 'golden'>, sideSign: 1 | -1): PitchSpec {
  switch (kind) {
    case 'turbo_heater':
      return {
        kind,
        label: 'TURBO HEATER!',
        durationS: 0.64,
        windupS: 0.62,
        curveX: 0.14 * sideSign,
        dropY: 0.0,
        lateBreak: false,
        speedSurge: 0.16,
        wobble: 0,
        surprise: true,
        isGolden: false,
      };
    case 'slider':
      return {
        kind,
        label: 'LATE SLIDER',
        durationS: 0.88,
        windupS: 0.82,
        curveX: 0.92 * sideSign,
        dropY: 0.14,
        lateBreak: true,
        speedSurge: 0.0,
        wobble: 0,
        surprise: true,
        isGolden: false,
      };
    case 'splitter':
      return {
        kind,
        label: 'SPLITTER DROP',
        durationS: 0.86,
        windupS: 0.90,
        curveX: 0.12 * sideSign,
        dropY: 0.62,
        lateBreak: true,
        speedSurge: -0.08,
        wobble: 0,
        surprise: true,
        isGolden: false,
      };
    case 'changeup':
      return {
        kind,
        label: 'STUTTER CHANGEUP',
        durationS: 1.22,
        windupS: 1.08,
        curveX: 0.35 * sideSign,
        dropY: 0.22,
        lateBreak: false,
        speedSurge: -0.18,
        wobble: 0,
        surprise: false,
        isGolden: false,
      };
    case 'curveball':
      return {
        kind,
        label: 'SHARP CURVE',
        durationS: 1.04,
        windupS: 0.95,
        curveX: 0.88 * sideSign,
        dropY: 0.34,
        lateBreak: false,
        speedSurge: -0.06,
        wobble: 0,
        surprise: false,
        isGolden: false,
      };
    case 'knuckle':
      return {
        kind,
        label: 'KNUCKLEBALL',
        durationS: 1.12,
        windupS: 1.15,
        curveX: 0.15 * sideSign,
        dropY: 0.28,
        lateBreak: false,
        speedSurge: -0.05,
        wobble: 0.42,
        surprise: true,
        isGolden: false,
      };
    default:
      return {
        kind: 'fastball',
        label: 'FASTBALL',
        durationS: 0.84,
        windupS: 0.78,
        curveX: 0.18 * sideSign,
        dropY: 0.06,
        lateBreak: false,
        speedSurge: 0.05,
        wobble: 0,
        surprise: false,
        isGolden: false,
      };
  }
}

const TRICK_KINDS: readonly Exclude<PitchKind, 'golden' | 'turbo_heater' | 'fastball'>[] = [
  'slider',
  'splitter',
  'changeup',
  'knuckle',
];
const ALL_NORMAL_KINDS: readonly Exclude<PitchKind, 'golden'>[] = [
  'fastball',
  'turbo_heater',
  'slider',
  'curveball',
  'splitter',
  'changeup',
  'knuckle',
];

function generateBatterPitchSequence(rand: () => number): PitchSpec[] {
  const chosen: Array<Exclude<PitchKind, 'golden'>> = [
    'turbo_heater',
    TRICK_KINDS[Math.floor(rand() * TRICK_KINDS.length)]!,
  ];
  while (chosen.length < 4) {
    const next = ALL_NORMAL_KINDS[Math.floor(rand() * ALL_NORMAL_KINDS.length)]!;
    if (chosen.filter((k) => k === next).length >= 2) continue;
    chosen.push(next);
  }
  // Fisher-Yates shuffle
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j]!, chosen[i]!];
  }
  const seq = chosen.map((k) => makePitchSpec(k, rand() < 0.5 ? -1 : 1));
  const goldenIsFast = rand() < 0.5;
  const gSide: 1 | -1 = rand() < 0.5 ? -1 : 1;
  seq.push({
    kind: 'golden',
    label: 'GOLDEN BALL (2x)',
    durationS: goldenIsFast ? 0.72 : 0.86,
    windupS: goldenIsFast ? 0.72 : 0.92,
    curveX: goldenIsFast ? 0.16 * gSide : 0.82 * gSide,
    dropY: goldenIsFast ? 0.08 : 0.42,
    lateBreak: !goldenIsFast,
    speedSurge: goldenIsFast ? 0.12 : -0.05,
    wobble: 0,
    surprise: true,
    isGolden: true,
  });
  return seq;
}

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
  // Tightened timing window: ideal contact at home plate z = 0.0 (|err| <= 0.55 for Home Run!)
  const err = ballZ - BASEBALL_CONSTANTS.PLATE_Z;
  const absErr = Math.abs(err);
  const power = clamp(swing.power, 0, 1);
  const mult = isGolden ? 2 : 1;

  if (absErr <= 0.55 && power >= 0.72) {
    const quality = clamp(1 - absErr / 0.62, 0.2, 1.0);
    const dist = Math.round(106 + quality * 26 + power * 16);
    const pullX = clamp(err * 12, -14, 14);
    return {
      kind: 'homerun',
      points: 3 * mult,
      distanceM: dist,
      callout: isGolden ? `GOLDEN HR! ${dist}m (+6)` : `HOME RUN! ${dist}m (+3)`,
      targetX: pullX,
      targetY: 7.5,
      targetZ: -44,
      peakY: 16.5 + quality * 5,
    };
  }

  if (absErr <= 1.25) {
    const isTriple = absErr <= 0.85 && power >= 0.65;
    const dist = Math.round(isTriple ? 84 + power * 16 : 66 + power * 18);
    const pts = (isTriple ? 2 : 1) * mult;
    return {
      kind: isTriple ? 'triple' : 'double',
      points: pts,
      distanceM: dist,
      callout: `${isTriple ? 'TRIPLE' : 'DOUBLE'}! ${dist}m (+${pts})`,
      targetX: clamp(err * 11, -15, 15),
      targetY: 0.25,
      targetZ: -31,
      peakY: 9.2,
    };
  }

  if (absErr <= 2.15) {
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
  seed?: number;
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

export type BaseballPhase =
  | 'batter_ready'
  | 'windup'
  | 'pitching'
  | 'ball_flight'
  | 'result'
  | 'game_over';

export interface BaseballSnapshot {
  phase: BaseballPhase;
  pitchIndex: number; // 0..4
  pitchKind: PitchKind;
  pitchLabel: string;
  isGoldenPitch: boolean;
  isSurprisePitch: boolean;
  activePlayerIndex: number;
  activePlayerId: string;
  players: BaseballPlayerSnapshot[];
  ballPos: { x: number; y: number; z: number };
  /** 0..1 progress of pitch toward plate (0.85..1.0 = sweet spot timing window). */
  pitchProgress: number;
  /** 0..1 progress of batter walking into the box during batter_ready. */
  readyAnimProgress: number;
  swingAnimTimer: number;
  lastCallout: string | null;
  lastOutcome: BaseballHitOutcome | null;
  isGameFinished: boolean;
}

export type BaseballInput =
  | { type: 'BATTER_READY' }
  | { type: 'BASEBALL_SWING'; swing: BaseballSwingPayload }
  | { type: 'RESET_GAME'; players?: BaseballPlayerConfig[]; seed?: number };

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
  private phase: BaseballPhase = 'batter_ready';
  private phaseTimer = 0;
  private swingAnimTimer = 0;
  private swungThisPitch = false;
  private seedCounter = 2027;
  private rand: () => number = mulberry32(2027);
  private pitchSequence: PitchSpec[] = [];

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
    const seed = config?.seed ?? this.seedCounter++;
    this.rand = mulberry32(seed);
    this.pitchSequence = generateBatterPitchSequence(this.rand);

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
    this.phase = 'batter_ready';
    this.phaseTimer = 0;
    this.swingAnimTimer = 0;
    this.swungThisPitch = false;
    this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
    this.pendingOutcome = null;
    this.lastOutcome = null;
    this.lastCallout = `${this.players[0]!.name.toUpperCase()} UP TO BAT!`;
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
    return this.pitchSequence[this.pitchIndex % this.pitchSequence.length]!;
  }

  public applyInput(input: BaseballInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players, seed: input.seed } : { players: this.players, seed: input.seed });
      return;
    }

    if (input.type === 'BATTER_READY') {
      if (this.phase !== 'batter_ready') return;
      this.phase = 'windup';
      this.phaseTimer = 0;
      this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
      const pitch = this.currentPitch();
      this.lastCallout = pitch.surprise && !pitch.isGolden ? 'INCOMING...' : pitch.label;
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
      const pitch = this.currentPitch();
      this.lastCallout = pitch.surprise && !pitch.isGolden ? 'INCOMING...' : pitch.label;
      return;
    }

    this.pitchIndex = 0;
    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.pitchSequence = generateBatterPitchSequence(this.rand);
      this.phase = 'batter_ready';
      this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
      this.lastCallout = `${this.players[this.activePlayerIndex]!.name.toUpperCase()} UP TO BAT!`;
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

    if (this.phase === 'batter_ready') {
      this.phaseTimer = Math.min(10, this.phaseTimer + dt);
      this.ballPos = { x: 0, y: 1.35, z: BASEBALL_CONSTANTS.MOUND_Z };
      return;
    }

    if (this.phase === 'windup') {
      const pitch = this.currentPitch();
      this.phaseTimer += dt;
      this.ballPos = { x: 0, y: 1.35 + Math.sin(this.phaseTimer * 5) * 0.1, z: BASEBALL_CONSTANTS.MOUND_Z };
      if (this.phaseTimer >= pitch.windupS) {
        this.phase = 'pitching';
        this.phaseTimer = 0;
        this.lastCallout = pitch.label;
        this.events.push({ type: 'PITCH_THROWN', pitchKind: pitch.kind });
      }
      return;
    }

    if (this.phase === 'pitching') {
      const pitch = this.currentPitch();
      this.phaseTimer += dt;
      const uRaw = this.phaseTimer / pitch.durationS;
      const uClamped = clamp(uRaw, 0, 1);
      const uEff = Math.max(0, uRaw + pitch.speedSurge * Math.sin(uClamped * Math.PI));
      const z = BASEBALL_CONSTANTS.MOUND_Z + (BASEBALL_CONSTANTS.PLATE_Z - BASEBALL_CONSTANTS.MOUND_Z) * uEff;

      let x = pitch.lateBreak
        ? Math.pow(clamp((uRaw - 0.42) / 0.58, 0, 1), 2.1) * pitch.curveX
        : Math.sin(uClamped * Math.PI) * pitch.curveX;
      if (pitch.wobble > 0) {
        x += Math.sin(uRaw * Math.PI * 5.5) * pitch.wobble * Math.sin(uClamped * Math.PI);
      }

      const lateDrop = pitch.dropY * Math.pow(clamp((uRaw - 0.45) / 0.55, 0, 1), 2.0);
      const y = 1.44 - 0.36 * clamp(uRaw, 0, 1.1) + Math.sin(uClamped * Math.PI) * 0.22 - lateDrop;
      this.ballPos = { x, y, z };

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
    const hideSurprise = this.phase === 'windup' && pitch.surprise && !pitch.isGolden;
    return {
      phase: this.phase,
      pitchIndex: this.pitchIndex,
      pitchKind: pitch.kind,
      pitchLabel: hideSurprise ? 'INCOMING...' : pitch.label,
      isGoldenPitch: pitch.isGolden,
      isSurprisePitch: pitch.surprise,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, pitchPoints: [...p.pitchPoints] })),
      ballPos: { ...this.ballPos },
      pitchProgress: prog,
      readyAnimProgress:
        this.phase === 'batter_ready'
          ? clamp(this.phaseTimer / BASEBALL_CONSTANTS.READY_ANIM_S, 0, 1)
          : 1,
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
