import {
  type CharacterId,
  type PingPongHandedness,
  type PingPongStrokePayload,
  type PingPongStrokeSide,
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

export const PINGPONG_CONSTANTS = {
  TABLE_HALF_W: 1.12,
  TABLE_HALF_L: 1.85,
  TABLE_Y: 0.78,
  NET_HEIGHT: 0.18,
  NET_TOP_Y: 0.96,
  BALL_RADIUS: 0.034,
  GRAVITY: 9.81,
  HIT_PLANE_Z: 1.96,
  PADDLE_REACH_X: 0.72,
  HIT_WINDOW_Z: 0.96,
  PERFECT_TIMING_Z: 0.32,
  POINTS_TO_WIN: 11,
  POINT_PAUSE_S: 1.15,
  BRACKET_AUTO_ADVANCE_S: 5.0,
} as const;

export type PingPongShotKind = 'normal' | 'spin' | 'smash';

export interface PingPongPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
  handedness?: PingPongHandedness;
}

export interface PingPongConfig {
  players: PingPongPlayerConfig[];
}

export interface PingPongPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  score: number;
  x: number;
  handedness: PingPongHandedness;
  paddleX: number;
  paddleYaw: number;
  paddlePitch: number;
  paddleRoll: number;
  strokeSide: PingPongStrokeSide;
  powerHeld: boolean;
  lastShotWasPower: boolean;
  swingTimer: number;
}

export type PingPongPhase =
  | 'bracket_intro'
  | 'serve'
  | 'rally'
  | 'point_scored'
  | 'bracket_between'
  | 'game_over';

export interface PingPongSnapshot {
  phase: PingPongPhase;
  players: [PingPongPlayerSnapshot, PingPongPlayerSnapshot];
  serverIndex: 0 | 1;
  /** Who is currently expecting to hit the incoming ball (0 = near P1, 1 = far P2/AI). */
  hitterIndex: 0 | 1;
  ballPos: { x: number; y: number; z: number };
  ballVel: { x: number; y: number; z: number };
  ballSpin: { side: number; top: number };
  rallyCount: number;
  inReturnWindow: boolean;
  inPerfectWindow: boolean;
  lastShotKind: PingPongShotKind | null;
  lastCallout: string | null;
  tournament: TournamentBracketState | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type PingPongInput =
  | { type: 'PINGPONG_STROKE'; playerId: string; stroke: PingPongStrokePayload }
  | {
      type: 'PADDLE_POSE';
      playerId: string;
      paddleX: number;
      paddleYaw: number;
      paddlePitch: number;
      paddleRoll: number;
      powerHeld: boolean;
      strokeSide?: PingPongStrokeSide;
    }
  | { type: 'SET_HANDEDNESS'; playerId: string; handedness: PingPongHandedness }
  | { type: 'ADVANCE_BRACKET' }
  | { type: 'RESET_GAME'; players?: PingPongPlayerConfig[] };

export type PingPongEvent =
  | {
      type: 'PADDLE_HIT';
      playerIndex: 0 | 1;
      isSmash: boolean;
      strokeSide: PingPongStrokeSide;
      shotKind: PingPongShotKind;
    }
  | { type: 'TABLE_BOUNCE'; x: number; z: number }
  | { type: 'NET_HIT'; playerIndex: 0 | 1 }
  | { type: 'SWING_MISS'; playerIndex: 0 | 1 }
  | { type: 'BALL_OUT'; hitterIndex: 0 | 1; reason: 'long' | 'wide' }
  | { type: 'POINT_AWARDED'; winnerIndex: 0 | 1; callout: string }
  | {
      type: 'GAME_OVER';
      winnerPlayerId: string;
      players: [PingPongPlayerSnapshot, PingPongPlayerSnapshot];
    };

const AI_CHARS: CharacterId[] = ['nigiri', 'gyoza', 'onigiri', 'carrot'];

export class PingPongSportModule
  implements SportModule<PingPongConfig, PingPongInput, PingPongSnapshot, PingPongEvent>
{
  public readonly id = 'pingpong';
  public readonly name = 'Ping Pong';

  private players!: [PingPongPlayerSnapshot, PingPongPlayerSnapshot];
  private phase: PingPongPhase = 'serve';
  private tournament: TournamentBracketState | null = null;
  private playerHandedness = new Map<string, PingPongHandedness>();
  private serverIndex: 0 | 1 = 0;
  private hitterIndex: 0 | 1 = 0;
  private lastHitterIndex: 0 | 1 = 0;

  private ballPos = { x: 0, y: 1.05, z: 1.76 };
  private ballVel = { x: 0, y: 0, z: 0 };
  private ballSpin = { side: 0, top: 0 };
  private bouncedOnReceiverHalf = false;
  private physicsAccum = 0;
  private netGrazed = false;

  private rallyCount = 0;
  private pauseTimer = 0;
  private aiServeTimer = 0.7;
  private aiAimNoise = 0;

  private lastShotKind: PingPongShotKind | null = null;
  private lastCallout: string | null = 'SWING TO SERVE!';
  private winnerPlayerId: string | null = null;
  private events: PingPongEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: PingPongConfig): Promise<void> {
    this.reset(config);
  }

  private toSlot(p: PingPongPlayerConfig, fallbackIdx: number): TournamentBracketSlot {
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
    const makePlayer = (slot: TournamentBracketSlot, isAi: boolean): PingPongPlayerSnapshot => ({
      playerId: slot.playerId,
      name: slot.name,
      characterId: slot.characterId,
      themeColor: slot.themeColor,
      isAi,
      score: 0,
      x: 0,
      handedness: this.playerHandedness.get(slot.playerId) ?? 'right',
      paddleX: 0,
      paddleYaw: 0,
      paddlePitch: 0,
      paddleRoll: 0,
      strokeSide: 'forehand',
      powerHeld: false,
      lastShotWasPower: false,
      swingTimer: 0,
    });

    this.players = [makePlayer(p0, false), makePlayer(p1, p1IsAi)];
    this.serverIndex = 0;
    this.hitterIndex = 0;
    this.lastHitterIndex = 0;
    this.rallyCount = 0;
    this.pauseTimer = 0;
    this.aiServeTimer = 0.75;
    this.physicsAccum = 0;
    this.bouncedOnReceiverHalf = false;
    this.netGrazed = false;
    this.ballPos = { x: 0, y: 1.04, z: 1.76 };
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.ballSpin = { side: 0, top: 0 };
    this.lastShotKind = null;
  }

  public reset(config?: PingPongConfig): void {
    const rawList: PingPongPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [
            {
              playerId: 'p1',
              name: 'Player 1',
              characterId: 'pizza',
              themeColor: 'sky',
              handedness: 'right',
            },
          ];

    for (const p of rawList) {
      if (p.handedness) {
        this.playerHandedness.set(p.playerId, p.handedness);
      }
    }

    this.winnerPlayerId = null;
    this.events = [];

    if (rawList.length >= 3) {
      const slots = rawList.slice(0, 4).map((p, i) => this.toSlot(p, i));
      this.tournament = createSingleEliminationBracket(slots, PINGPONG_CONSTANTS.BRACKET_AUTO_ADVANCE_S);
      const activeMatch = this.tournament.matches[this.tournament.currentMatchIndex];
      this.loadPair(activeMatch.p1!, activeMatch.p2!, false);
      this.phase = 'bracket_intro';
      this.lastCallout = 'TOURNAMENT BRACKET';
      return;
    }

    this.tournament = null;
    const p0 = this.toSlot(rawList[0]!, 0);
    const p1Raw = rawList[1];
    const aiChar = AI_CHARS.find((c) => c !== p0.characterId) ?? 'nigiri';
    const p1: TournamentBracketSlot = p1Raw
      ? this.toSlot(p1Raw, 1)
      : {
          playerId: 'ai_pong',
          name: 'Chef Nigiri',
          characterId: aiChar,
          themeColor: p0.themeColor === 'amber' ? 'coral' : 'amber',
        };
    this.loadPair(p0, p1, !p1Raw);
    this.phase = 'serve';
    this.lastCallout = 'SWING TO SERVE!';
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<PingPongPlayerConfig, 'name' | 'characterId' | 'themeColor' | 'handedness'>>,
  ): void {
    if (meta.handedness) {
      this.playerHandedness.set(playerId, meta.handedness);
    }
    updateBracketMetadata(this.tournament, playerId, meta);
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
    if (meta.handedness) p.handedness = meta.handedness;
  }

  private resolveIdx(playerId: string): 0 | 1 | null {
    if (this.players[0].playerId === playerId) return 0;
    if (this.players[1].playerId === playerId) return 1;
    if (this.tournament || !this.players[1].isAi) return null;
    return 0;
  }

  private solveVelocity(
    sx: number,
    sy: number,
    sz: number,
    tx: number,
    ty: number,
    tz: number,
    T: number,
    sidespin: number,
    topspin: number,
  ): { vx: number; vy: number; vz: number } {
    const ax = sidespin * 3.4;
    const ay = -PINGPONG_CONSTANTS.GRAVITY - topspin * 4.8;
    return {
      vx: (tx - sx - 0.5 * ax * T * T) / T,
      vy: (ty - sy - 0.5 * ay * T * T) / T,
      vz: (tz - sz) / T,
    };
  }

  private getTimingError(idx: 0 | 1): number {
    const hitZ = idx === 0 ? PINGPONG_CONSTANTS.HIT_PLANE_Z : -PINGPONG_CONSTANTS.HIT_PLANE_Z;
    return (this.ballPos.z - hitZ) * (idx === 0 ? 1 : -1);
  }

  private isInWindow(): boolean {
    if (this.phase !== 'rally') return false;
    const err = this.getTimingError(this.hitterIndex);
    return (this.bouncedOnReceiverHalf || Math.abs(err) <= 0.35) && Math.abs(err) <= PINGPONG_CONSTANTS.HIT_WINDOW_Z;
  }

  private isInPerfectWindow(): boolean {
    if (this.phase !== 'rally') return false;
    const err = this.getTimingError(this.hitterIndex);
    return this.bouncedOnReceiverHalf && Math.abs(err) <= PINGPONG_CONSTANTS.PERFECT_TIMING_Z;
  }

  private launchShot(
    fromIdx: 0 | 1,
    stroke: PingPongStrokePayload,
    isServe: boolean,
    timingError = 0,
  ): void {
    const toIdx: 0 | 1 = fromIdx === 0 ? 1 : 0;
    const shooter = this.players[fromIdx];
    const pwr = clamp(stroke.power, 0.35, 1.0);
    const powerMod = Boolean(stroke.powerModifier);
    const sideSpinInput = clamp(stroke.spin, -1, 1);
    const topSpinInput = clamp(stroke.topspin ?? (powerMod ? 0.65 : 0.25), -0.8, 1.0);
    const handSign = (stroke.handedness ?? shooter.handedness) === 'right' ? 1 : -1;
    const side: PingPongStrokeSide =
      stroke.strokeSide ??
      (shooter.paddleX * handSign >= -0.02 ? 'forehand' : 'backhand');

    shooter.strokeSide = side;
    shooter.lastShotWasPower = powerMod;
    shooter.swingTimer = 0.3;

    // Direction: paddle aim + swing direction (extreme aim can genuinely go wide!)
    const dirSign = fromIdx === 0 ? 1 : -1;
    const aimX = clamp(stroke.aimX, -1.15, 1.15);
    const targetX = aimX * (PINGPONG_CONSTANTS.TABLE_HALF_W * 1.13) * dirSign;

    const sx = clamp(this.ballPos.x, -1.45, 1.45);
    const sy = isServe ? 1.05 : clamp(this.ballPos.y, 0.92, 1.38);
    const sz = isServe ? (fromIdx === 0 ? 1.8 : -1.8) : this.ballPos.z;
    this.ballPos = { x: sx, y: sy, z: sz };

    const targetDirZ = toIdx === 1 ? -1 : 1;
    let targetZ = targetDirZ * (1.18 + pwr * 0.36);
    let sidespin = sideSpinInput * (powerMod ? 1.1 : 0.52);
    let topspin = topSpinInput;
    let flightT = clamp(0.68 - pwr * 0.16, 0.46, 0.68);
    let shotKind: PingPongShotKind = 'normal';

    if (isServe) {
      targetZ = targetDirZ * 1.18;
      flightT = clamp(0.66 - pwr * 0.12, 0.5, 0.68);
      sidespin = sideSpinInput * 0.48;
      topspin = 0.28;
      shotKind = 'normal';
    } else if (powerMod) {
      if (Math.abs(timingError) <= PINGPONG_CONSTANTS.PERFECT_TIMING_Z) {
        // Perfect timing Power Shot: Spin curve or blistering Smash!
        if (Math.abs(sideSpinInput) >= 0.38 && pwr < 0.82) {
          shotKind = 'spin';
          sidespin = sideSpinInput * 1.38;
          topspin = Math.max(0.55, topSpinInput);
          flightT = 0.44;
          targetZ = targetDirZ * 1.34;
        } else {
          shotKind = 'smash';
          sidespin = sideSpinInput * 0.65;
          topspin = 0.88;
          flightT = 0.34;
          targetZ = targetDirZ * 1.44;
        }
      } else if (timingError < -PINGPONG_CONSTANTS.PERFECT_TIMING_Z) {
        // Too EARLY with Power Modifier -> drive steeply into the NET!
        const tNet = 0.21;
        const ay = -PINGPONG_CONSTANTS.GRAVITY - 0.5 * 4.8;
        const vx = (targetX * 0.5 - sx) / tNet;
        const vz = (0 - sz) / tNet;
        const vy = (PINGPONG_CONSTANTS.TABLE_Y + 0.08 - sy - 0.5 * ay * tNet * tNet) / tNet;
        this.ballVel = { x: vx, y: vy, z: vz };
        this.ballSpin = { side: sidespin * 0.5, top: 0.5 };
        this.lastShotKind = 'smash';
        this.lastHitterIndex = fromIdx;
        this.hitterIndex = toIdx;
        this.bouncedOnReceiverHalf = false;
        this.netGrazed = false;
        this.rallyCount++;
        this.phase = 'rally';
        this.lastCallout = null;
        this.events.push({ type: 'PADDLE_HIT', playerIndex: fromIdx, isSmash: true, strokeSide: side, shotKind: 'smash' });
        return;
      } else {
        // Too LATE with Power Modifier -> rocket sails LONG past far baseline!
        shotKind = 'smash';
        targetZ = targetDirZ * 2.42; // Past ±1.85 baseline -> TOO LONG!
        flightT = 0.42;
        topspin = 0.08;
        sidespin = sideSpinInput * 0.45;
      }
    } else if (Math.abs(timingError) > 0.64 && timingError > 0) {
      // Very late normal stroke drifts slightly long
      targetZ = targetDirZ * 2.05;
    }

    const v = this.solveVelocity(
      sx,
      sy,
      sz,
      targetX,
      PINGPONG_CONSTANTS.TABLE_Y + PINGPONG_CONSTANTS.BALL_RADIUS,
      targetZ,
      flightT,
      sidespin,
      topspin,
    );
    this.ballVel = { x: v.vx, y: v.vy, z: v.vz };
    this.ballSpin = { side: sidespin, top: topspin };
    this.lastShotKind = shotKind;
    this.lastHitterIndex = fromIdx;
    this.hitterIndex = toIdx;
    this.bouncedOnReceiverHalf = false;
    this.netGrazed = false;
    this.physicsAccum = 0;
    this.rallyCount++;
    this.phase = 'rally';
    this.aiAimNoise = ((this.rallyCount * 7 + this.players[0].score * 3) % 5 - 2) * 0.08;

    this.lastCallout =
      shotKind === 'smash'
        ? '🔥 SMASH!'
        : shotKind === 'spin'
          ? '🌀 SPIN!'
          : this.rallyCount >= 5
            ? `RALLY x${this.rallyCount}!`
            : null;

    this.events.push({
      type: 'PADDLE_HIT',
      playerIndex: fromIdx,
      isSmash: shotKind === 'smash',
      strokeSide: side,
      shotKind,
    });
  }

  public applyInput(input: PingPongInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'ADVANCE_BRACKET') {
      if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
        this.phase = 'serve';
        this.lastCallout = 'SWING TO SERVE!';
      }
      return;
    }

    if (input.type === 'SET_HANDEDNESS') {
      this.playerHandedness.set(input.playerId, input.handedness);
      const activeIdx = this.resolveIdx(input.playerId);
      if (activeIdx !== null) {
        const activePl = this.players[activeIdx];
        activePl.handedness = input.handedness;
        const handSign = input.handedness === 'right' ? 1 : -1;
        activePl.strokeSide = activePl.paddleX * handSign >= -0.02 ? 'forehand' : 'backhand';
      }
      return;
    }

    const idx = this.resolveIdx(input.playerId);
    if (idx === null) return;
    const pl = this.players[idx];

    if (input.type === 'PADDLE_POSE') {
      const dirSign = idx === 0 ? 1 : -1;
      const localX = clamp(input.paddleX, -0.95, 0.95);
      pl.paddleX = localX * dirSign;
      pl.x = pl.paddleX * (PINGPONG_CONSTANTS.TABLE_HALF_W * 0.78);
      pl.paddleYaw = clamp(input.paddleYaw, -0.85, 0.85);
      pl.paddlePitch = clamp(input.paddlePitch, -0.7, 0.7);
      pl.paddleRoll = clamp(input.paddleRoll, -1.1, 1.1);
      pl.powerHeld = input.powerHeld;
      if (input.strokeSide) {
        pl.strokeSide = input.strokeSide;
      } else {
        const handSign = pl.handedness === 'right' ? 1 : -1;
        pl.strokeSide = localX * handSign >= -0.02 ? 'forehand' : 'backhand';
      }
      return;
    }

    if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
      return;
    }

    // PINGPONG_STROKE — always animate swing!
    pl.swingTimer = 0.3;
    if (input.stroke.handedness) {
      pl.handedness = input.stroke.handedness;
    }
    if (input.stroke.strokeSide) {
      pl.strokeSide = input.stroke.strokeSide;
    }

    if (this.phase === 'serve' && idx === this.serverIndex) {
      this.launchShot(idx, input.stroke, true, 0);
      return;
    }

    if (this.phase === 'rally' && idx === this.hitterIndex) {
      const timingError = this.getTimingError(idx);
      const strokeDir = idx === 0 ? 1 : -1;
      const effectivePaddleX =
        (input.stroke.paddleX !== undefined ? input.stroke.paddleX * strokeDir : pl.paddleX) *
        PINGPONG_CONSTANTS.TABLE_HALF_W;
      const lateralErr = Math.abs(effectivePaddleX - this.ballPos.x);
      const inTiming =
        (this.bouncedOnReceiverHalf || Math.abs(timingError) <= 0.35) &&
        Math.abs(timingError) <= PINGPONG_CONSTANTS.HIT_WINDOW_Z;

      if (!inTiming || lateralErr > PINGPONG_CONSTANTS.PADDLE_REACH_X) {
        this.events.push({ type: 'SWING_MISS', playerIndex: idx });
        return;
      }

      this.launchShot(idx, input.stroke, false, timingError);
    }
  }

  private awardPoint(winnerIdx: 0 | 1, callout: string): void {
    const win = this.players[winnerIdx];
    win.score++;
    this.lastCallout = callout;
    this.events.push({ type: 'POINT_AWARDED', winnerIndex: winnerIdx, callout });

    if (win.score >= PINGPONG_CONSTANTS.POINTS_TO_WIN) {
      if (this.tournament) {
        const winnerSlot: TournamentBracketSlot = {
          playerId: win.playerId,
          name: win.name,
          characterId: win.characterId,
          themeColor: win.themeColor,
        };
        const res = recordBracketMatchWinner(
          this.tournament,
          winnerSlot,
          this.players[0].score,
          this.players[1].score,
          PINGPONG_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
        );
        if (!res.finished && res.nextMatch?.p1 && res.nextMatch.p2) {
          this.loadPair(res.nextMatch.p1, res.nextMatch.p2, false);
          this.phase = 'bracket_between';
          this.lastCallout = 'NEXT MATCH UP!';
          return;
        }
      }
      this.phase = 'game_over';
      this.winnerPlayerId = win.playerId;
      this.lastCallout = `🏆 ${win.name.toUpperCase()} WINS!`;
      this.events.push({
        type: 'GAME_OVER',
        winnerPlayerId: win.playerId,
        players: [{ ...this.players[0] }, { ...this.players[1] }],
      });
      return;
    }

    this.serverIndex = ((this.players[0].score + this.players[1].score) >> 1) % 2 === 0 ? 0 : 1;
    this.hitterIndex = this.serverIndex;
    this.lastHitterIndex = this.serverIndex;
    this.phase = 'point_scored';
    this.pauseTimer = PINGPONG_CONSTANTS.POINT_PAUSE_S;
  }

  private stepBallPhysics(dt: number): void {
    const fixedDt = 1 / 240;
    this.physicsAccum += dt;
    const g = PINGPONG_CONSTANTS.GRAVITY;
    const r = PINGPONG_CONSTANTS.BALL_RADIUS;
    const halfW = PINGPONG_CONSTANTS.TABLE_HALF_W;
    const halfL = PINGPONG_CONSTANTS.TABLE_HALF_L;
    const tableY = PINGPONG_CONSTANTS.TABLE_Y;
    const netTopY = PINGPONG_CONSTANTS.NET_TOP_Y;

    while (this.physicsAccum >= fixedDt) {
      this.physicsAccum -= fixedDt;
      const prevZ = this.ballPos.z;
      const ax = this.ballSpin.side * 3.4;
      const ay = -g - this.ballSpin.top * 4.8;

      this.ballVel.x += ax * fixedDt;
      this.ballVel.y += ay * fixedDt;
      this.ballPos.x += this.ballVel.x * fixedDt;
      this.ballPos.y += this.ballVel.y * fixedDt;
      this.ballPos.z += this.ballVel.z * fixedDt;

      // 1. Net collision when crossing Z = 0
      const crossedNet = (prevZ > 0 && this.ballPos.z <= 0) || (prevZ < 0 && this.ballPos.z >= 0);
      if (crossedNet && Math.abs(this.ballPos.x) <= halfW + 0.14 && this.ballPos.y < netTopY + r * 0.6) {
        if (this.ballPos.y < netTopY - 0.015) {
          this.ballPos.z = prevZ > 0 ? 0.02 : -0.02;
          this.ballVel.z = -this.ballVel.z * 0.18;
          this.ballVel.y *= 0.25;
          const hitter = this.lastHitterIndex;
          const winner: 0 | 1 = hitter === 0 ? 1 : 0;
          this.events.push({ type: 'NET_HIT', playerIndex: hitter });
          this.awardPoint(winner, 'NET!');
          return;
        }
        if (!this.netGrazed) {
          this.netGrazed = true;
          this.ballVel.z *= 0.52;
          this.ballVel.y = Math.max(this.ballVel.y * 0.5, 1.35);
        }
      }

      // 2. Table bounce check
      if (this.ballPos.y <= tableY + r && this.ballVel.y < 0) {
        const onTable =
          Math.abs(this.ballPos.x) <= halfW + 0.03 &&
          Math.abs(this.ballPos.z) <= halfL + 0.03;

        if (onTable) {
          const onReceiverSide =
            this.lastHitterIndex === 0 ? this.ballPos.z < 0 : this.ballPos.z > 0;
          this.ballPos.y = tableY + r;

          if (onReceiverSide) {
            if (!this.bouncedOnReceiverHalf) {
              this.bouncedOnReceiverHalf = true;
              const bounceE = clamp(0.82 - this.ballSpin.top * 0.05, 0.72, 0.88);
              this.ballVel.y = -this.ballVel.y * bounceE;
              this.ballVel.z *= 1 + this.ballSpin.top * 0.08;
              this.ballVel.x += this.ballSpin.side * 0.45;
              this.events.push({ type: 'TABLE_BOUNCE', x: this.ballPos.x, z: this.ballPos.z });
            } else {
              // Second bounce on receiver's half -> point to last hitter!
              const winner = this.lastHitterIndex;
              this.awardPoint(winner, `POINT ${this.players[winner].name.toUpperCase()}!`);
              return;
            }
          } else {
            // Bounced on own side during rally -> fault!
            const winner: 0 | 1 = this.lastHitterIndex === 0 ? 1 : 0;
            this.awardPoint(winner, 'FAULT!');
            return;
          }
        } else {
          // Missed the table entirely!
          if (!this.bouncedOnReceiverHalf) {
            const reason: 'long' | 'wide' =
              Math.abs(this.ballPos.z) > halfL + 0.03 ? 'long' : 'wide';
            const winner: 0 | 1 = this.lastHitterIndex === 0 ? 1 : 0;
            this.events.push({ type: 'BALL_OUT', hitterIndex: this.lastHitterIndex, reason });
            this.awardPoint(winner, reason === 'wide' ? 'WIDE!' : 'TOO LONG!');
            return;
          }
          // Already bounced validly on receiver's side -> winner is last hitter!
          const winner = this.lastHitterIndex;
          this.awardPoint(winner, `POINT ${this.players[winner].name.toUpperCase()}!`);
          return;
        }
      }

      // 3. Out-of-bounds safety termination
      if (Math.abs(this.ballPos.z) > 3.05 || this.ballPos.y < 0.15) {
        if (!this.bouncedOnReceiverHalf) {
          const reason: 'long' | 'wide' = Math.abs(this.ballPos.x) > halfW + 0.03 ? 'wide' : 'long';
          const winner: 0 | 1 = this.lastHitterIndex === 0 ? 1 : 0;
          this.events.push({ type: 'BALL_OUT', hitterIndex: this.lastHitterIndex, reason });
          this.awardPoint(winner, reason === 'wide' ? 'WIDE!' : 'TOO LONG!');
        } else {
          const winner = this.lastHitterIndex;
          this.awardPoint(winner, `POINT ${this.players[winner].name.toUpperCase()}!`);
        }
        return;
      }

      // 4. AI lateral tracking (realistic max speed so sharp cross-court angles beat it!)
      if (this.hitterIndex === 1 && this.players[1].isAi) {
        const ai = this.players[1];
        const desiredNormX = clamp(this.ballPos.x / halfW, -0.95, 0.95);
        const maxMove = 2.4 * fixedDt;
        const dx = desiredNormX - ai.paddleX;
        ai.paddleX += clamp(dx, -maxMove, maxMove);
        ai.x = ai.paddleX * (halfW * 0.78);
        const aiHandSign = ai.handedness === 'right' ? 1 : -1;
        ai.strokeSide = ai.paddleX * aiHandSign >= -0.02 ? 'forehand' : 'backhand';

        const aiErr = this.getTimingError(1);
        const aiWorldX = ai.paddleX * halfW;
        if (
          this.bouncedOnReceiverHalf &&
          aiErr >= -0.08 &&
          aiErr <= 0.25 &&
          Math.abs(aiWorldX - this.ballPos.x) <= 0.52 &&
          this.ballVel.z < 0
        ) {
          // Chance to miss blistering fast smashes if far away!
          const tooFast = this.lastShotKind === 'smash' && Math.abs(aiWorldX - this.ballPos.x) > 0.28;
          if (!tooFast) {
            const aim = clamp(
              Math.sin(this.rallyCount * 1.9 + this.players[0].score) * 0.58 + this.aiAimNoise,
              -0.78,
              0.78,
            );
            this.launchShot(
              1,
              {
                aimX: aim,
                power: 0.58 + (this.rallyCount % 3) * 0.07,
                spin: aim * 0.35,
                topspin: 0.3,
                strokeSide: ai.strokeSide,
                powerModifier: false,
                source: 'keyboard',
                clientTimestampMs: 0,
              },
              false,
              0,
            );
            return;
          }
        }
      }
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if ((this.phase === 'bracket_intro' || this.phase === 'bracket_between') && this.tournament) {
      this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - dt);
      if (this.tournament.autoAdvanceSec <= 0) {
        this.phase = 'serve';
        this.lastCallout = 'SWING TO SERVE!';
      }
      return;
    }

    for (const p of this.players) {
      if (p.swingTimer > 0) p.swingTimer = Math.max(0, p.swingTimer - dt);
    }

    if (this.phase === 'point_scored') {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        this.phase = 'serve';
        this.rallyCount = 0;
        this.bouncedOnReceiverHalf = false;
        this.ballPos = { x: 0, y: 1.04, z: this.serverIndex === 0 ? 1.76 : -1.76 };
        this.ballVel = { x: 0, y: 0, z: 0 };
        this.ballSpin = { side: 0, top: 0 };
        this.aiServeTimer = 0.65;
        this.lastShotKind = null;
        this.lastCallout = this.players[this.serverIndex].isAi ? 'AI SERVING...' : 'SWING TO SERVE!';
      }
      return;
    }

    if (this.phase === 'serve') {
      if (this.players[this.serverIndex].isAi) {
        this.aiServeTimer -= dt;
        if (this.aiServeTimer <= 0) {
          this.launchShot(
            1,
            {
              aimX: Math.sin(this.players[0].score * 2.1) * 0.45,
              power: 0.6,
              spin: 0.2,
              source: 'keyboard',
              clientTimestampMs: 0,
            },
            true,
            0,
          );
        }
      }
      return;
    }

    if (this.phase !== 'rally') return;

    this.stepBallPhysics(dt);
  }

  public getSnapshot(): PingPongSnapshot {
    return {
      phase: this.phase,
      players: [{ ...this.players[0] }, { ...this.players[1] }],
      serverIndex: this.serverIndex,
      hitterIndex: this.hitterIndex,
      ballPos: { ...this.ballPos },
      ballVel: { ...this.ballVel },
      ballSpin: { ...this.ballSpin },
      rallyCount: this.rallyCount,
      inReturnWindow: this.isInWindow(),
      inPerfectWindow: this.isInPerfectWindow(),
      lastShotKind: this.lastShotKind,
      lastCallout: this.lastCallout,
      tournament: cloneTournamentBracket(this.tournament),
      winnerPlayerId: this.winnerPlayerId,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): PingPongEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
