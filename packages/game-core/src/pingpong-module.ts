import {
  type CharacterId,
  type PingPongStrokePayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const PINGPONG_CONSTANTS = {
  TABLE_HALF_W: 0.85,
  TABLE_HALF_L: 1.45,
  TABLE_Y: 0.78,
  POINTS_TO_WIN: 7,
  POINT_PAUSE_S: 1.1,
} as const;

export interface PingPongPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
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
  swingTimer: number;
}

export type PingPongPhase = 'serve' | 'rally' | 'point_scored' | 'game_over';

export interface PingPongSnapshot {
  phase: PingPongPhase;
  players: [PingPongPlayerSnapshot, PingPongPlayerSnapshot];
  serverIndex: 0 | 1;
  /** Who is currently expecting to hit the incoming ball (0 = near P1, 1 = far P2/AI). */
  hitterIndex: 0 | 1;
  ballPos: { x: number; y: number; z: number };
  rallyCount: number;
  inReturnWindow: boolean;
  lastCallout: string | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type PingPongInput =
  | { type: 'PINGPONG_STROKE'; playerId: string; stroke: PingPongStrokePayload }
  | { type: 'RESET_GAME'; players?: PingPongPlayerConfig[] };

export type PingPongEvent =
  | { type: 'PADDLE_HIT'; playerIndex: 0 | 1; isSmash: boolean }
  | { type: 'TABLE_BOUNCE'; x: number; z: number }
  | { type: 'POINT_AWARDED'; winnerIndex: 0 | 1; callout: string }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: [PingPongPlayerSnapshot, PingPongPlayerSnapshot] };

const AI_CHARS: CharacterId[] = ['nigiri', 'gyoza', 'onigiri', 'carrot'];

export class PingPongSportModule
  implements SportModule<PingPongConfig, PingPongInput, PingPongSnapshot, PingPongEvent>
{
  public readonly id = 'pingpong';
  public readonly name = 'Ping Pong';

  private players!: [PingPongPlayerSnapshot, PingPongPlayerSnapshot];
  private phase: PingPongPhase = 'serve';
  private serverIndex: 0 | 1 = 0;
  private hitterIndex: 0 | 1 = 0;
  private ballPos = { x: 0, y: 1.02, z: 1.35 };
  private flightStart = { x: 0, y: 1.02, z: 1.35 };
  private flightTarget = { x: 0, y: 0.98, z: -1.35 };
  private flightSpin = 0;
  private flightT = 0;
  private flightDuration = 0.78;
  private bouncedThisFlight = false;
  private rallyCount = 0;
  private pauseTimer = 0;
  private aiServeTimer = 0.7;

  private lastCallout: string | null = 'SWING TO SERVE!';
  private winnerPlayerId: string | null = null;
  private events: PingPongEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: PingPongConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: PingPongConfig): void {
    const p0: PingPongPlayerConfig = config?.players?.[0] ?? {
      playerId: 'p1',
      name: 'Player 1',
      characterId: 'pizza',
      themeColor: 'sky',
    };
    const p1Raw = config?.players?.[1];
    const p0Char = p0.characterId ?? 'pizza';
    const aiChar = AI_CHARS.find((c) => c !== p0Char) ?? 'nigiri';

    this.players = [
      {
        playerId: p0.playerId,
        name: p0.name,
        characterId: p0Char,
        themeColor: p0.themeColor ?? 'sky',
        isAi: false,
        score: 0,
        x: 0,
        swingTimer: 0,
      },
      {
        playerId: p1Raw?.playerId ?? 'ai_pong',
        name: p1Raw?.name ?? 'Chef Nigiri',
        characterId: p1Raw?.characterId ?? aiChar,
        themeColor: p1Raw?.themeColor ?? (p0.themeColor === 'amber' ? 'coral' : 'amber'),
        isAi: !p1Raw,
        score: 0,
        x: 0,
        swingTimer: 0,
      },
    ];
    this.serverIndex = 0;
    this.hitterIndex = 0;
    this.phase = 'serve';
    this.rallyCount = 0;
    this.pauseTimer = 0;
    this.aiServeTimer = 0.75;
    this.ballPos = { x: 0, y: 1.05, z: 1.38 };
    this.lastCallout = 'SWING TO SERVE!';
    this.winnerPlayerId = null;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<PingPongPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private resolveIdx(playerId: string): 0 | 1 | null {
    if (this.players[0].playerId === playerId) return 0;
    if (this.players[1].playerId === playerId) return 1;
    if (!this.players[1].isAi) return null;
    return 0;
  }

  private launchShot(fromIdx: 0 | 1, stroke: PingPongStrokePayload): void {
    const toIdx: 0 | 1 = fromIdx === 0 ? 1 : 0;
    const pwr = clamp(stroke.power, 0.35, 1.0);
    const isSmash = pwr >= 0.86 && this.rallyCount >= 1;
    this.players[fromIdx].swingTimer = 0.28;
    this.hitterIndex = toIdx;
    this.flightStart = { ...this.ballPos };
    const targetX = clamp(stroke.aimX * 0.72, -0.72, 0.72);
    const targetZ = toIdx === 1 ? -1.42 : 1.42;
    this.flightTarget = { x: targetX, y: 0.98, z: targetZ };
    this.flightSpin = clamp(stroke.spin, -1, 1);
    this.flightDuration = clamp(0.92 - pwr * 0.28, 0.56, 0.92);
    this.flightT = 0;
    this.bouncedThisFlight = false;
    this.rallyCount++;
    this.phase = 'rally';
    this.lastCallout = isSmash ? '🔥 SMASH!' : this.rallyCount >= 4 ? `RALLY x${this.rallyCount}!` : null;
    this.events.push({ type: 'PADDLE_HIT', playerIndex: fromIdx, isSmash });
  }

  private isInWindow(): boolean {
    if (this.phase !== 'rally') return false;
    const u = this.flightT / this.flightDuration;
    return u >= 0.62 && u <= 1.12;
  }

  public applyInput(input: PingPongInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    const idx = this.resolveIdx(input.playerId);
    if (idx === null) return;

    if (this.phase === 'serve' && idx === this.serverIndex) {
      this.launchShot(idx, input.stroke);
      return;
    }

    if (this.phase === 'rally' && idx === this.hitterIndex && this.isInWindow()) {
      this.launchShot(idx, input.stroke);
    }
  }

  private awardPoint(winnerIdx: 0 | 1, callout: string): void {
    const win = this.players[winnerIdx];
    win.score++;
    this.lastCallout = callout;
    this.events.push({ type: 'POINT_AWARDED', winnerIndex: winnerIdx, callout });

    if (win.score >= PINGPONG_CONSTANTS.POINTS_TO_WIN) {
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
    this.phase = 'point_scored';
    this.pauseTimer = PINGPONG_CONSTANTS.POINT_PAUSE_S;
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    for (const p of this.players) {
      if (p.swingTimer > 0) p.swingTimer = Math.max(0, p.swingTimer - dt);
    }

    if (this.phase === 'point_scored') {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        this.phase = 'serve';
        this.rallyCount = 0;
        this.ballPos = { x: 0, y: 1.05, z: this.serverIndex === 0 ? 1.38 : -1.38 };
        this.aiServeTimer = 0.65;
        this.lastCallout = this.players[this.serverIndex].isAi ? 'AI SERVING...' : 'SWING TO SERVE!';
      }
      return;
    }

    if (this.phase === 'serve') {
      if (this.players[this.serverIndex].isAi) {
        this.aiServeTimer -= dt;
        if (this.aiServeTimer <= 0) {
          this.launchShot(1, { aimX: (Math.sin(this.players[0].score * 2.1)) * 0.5, power: 0.62, spin: 0.2, source: 'keyboard', clientTimestampMs: 0 });
        }
      }
      return;
    }

    if (this.phase !== 'rally') return;

    this.flightT += dt;
    const u = this.flightT / this.flightDuration;

    // Two-arc realistic ping-pong bounce trajectory (over net -> bounces at u=0.68 -> rises to paddle!)
    const clampedU = clamp(u, 0, 1.2);
    const spinCurve = Math.sin(clamp(u, 0, 1) * Math.PI) * this.flightSpin * 0.18;
    const x = this.flightStart.x + (this.flightTarget.x - this.flightStart.x) * clampedU + spinCurve;
    const z = this.flightStart.z + (this.flightTarget.z - this.flightStart.z) * clampedU;

    let y: number;
    if (u <= 0.68) {
      const a = u / 0.68;
      y = PINGPONG_CONSTANTS.TABLE_Y + 0.04 + Math.sin(a * Math.PI) * 0.42 + (1 - a) * 0.22;
    } else {
      if (!this.bouncedThisFlight) {
        this.bouncedThisFlight = true;
        this.events.push({ type: 'TABLE_BOUNCE', x, z });
      }
      const b = clamp((u - 0.68) / 0.44, 0, 1.2);
      y = PINGPONG_CONSTANTS.TABLE_Y + 0.04 + Math.sin(Math.min(1, b) * Math.PI * 0.72) * 0.28;
    }
    this.ballPos = { x, y, z };

    // Smoothly track characters laterally toward incoming ball
    const targetHitter = this.players[this.hitterIndex];
    targetHitter.x += (clamp(x, -0.75, 0.75) - targetHitter.x) * Math.min(1, dt * 8);

    // AI auto-return (occasionally misses fast smashes after long rallies so AI is fun & beatable!)
    if (this.hitterIndex === 1 && this.players[1].isAi && u >= 0.88) {
      const aiCanReturn = this.flightDuration > 0.65 || this.rallyCount < 3;
      if (aiCanReturn) {
        const aim = Math.sin(this.rallyCount * 1.9 + this.players[0].score) * 0.65;
        this.launchShot(1, { aimX: aim, power: 0.58 + (this.rallyCount % 3) * 0.08, spin: aim * 0.4, source: 'keyboard', clientTimestampMs: 0 });
        return;
      }
    }

    // Missed return window!
    if (u >= 1.14) {
      const winnerIdx: 0 | 1 = this.hitterIndex === 0 ? 1 : 0;
      const callout = winnerIdx === 0 ? `POINT ${this.players[0].name.toUpperCase()}!` : `POINT ${this.players[1].name.toUpperCase()}!`;
      this.awardPoint(winnerIdx, callout);
    }
  }

  public getSnapshot(): PingPongSnapshot {
    return {
      phase: this.phase,
      players: [{ ...this.players[0] }, { ...this.players[1] }],
      serverIndex: this.serverIndex,
      hitterIndex: this.hitterIndex,
      ballPos: { ...this.ballPos },
      rallyCount: this.rallyCount,
      inReturnWindow: this.isInWindow(),
      lastCallout: this.lastCallout,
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
