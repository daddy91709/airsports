import {
  type CharacterId,
  type ShuffleboardSlidePayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const SHUFFLEBOARD_CONSTANTS = {
  LAUNCH_Z: 4.8,
  FAR_EDGE_Z: -5.2,
  BOARD_HALF_W: 0.96,
  TABLE_Y: 0.84,
  PUCK_RADIUS: 0.14,
  DECEL: 1.55,
  MAX_ROUNDS: 2,
  ROUND_PAUSE_S: 1.45,
} as const;

export interface ShufflePuckState {
  id: number;
  ownerPlayerId: string;
  themeColor: ThemeColorId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  active: boolean;
}

export interface ShufflePlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface ShuffleConfig {
  players: ShufflePlayerConfig[];
}

export interface ShufflePlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  roundScores: Array<number | null>;
  totalScore: number;
  pucksLeft: number;
}

export type ShufflePhase = 'aiming' | 'sliding' | 'round_summary' | 'game_over';

export interface ShuffleboardSnapshot {
  phase: ShufflePhase;
  round: number;
  maxRounds: number;
  activePlayerIndex: number;
  activePlayerId: string;
  players: ShufflePlayerSnapshot[];
  aimAngleRad: number;
  powerPreview: number;
  pucks: ShufflePuckState[];
  activePuckId: number | null;
  lastCallout: string | null;
  isGameFinished: boolean;
}

export type ShuffleInput =
  | { type: 'AIM_UPDATE'; aimAngleRad: number; powerPreview?: number }
  | { type: 'SHUFFLEBOARD_SLIDE'; slide: ShuffleboardSlidePayload }
  | { type: 'RESET_GAME'; players?: ShufflePlayerConfig[] };

export type ShuffleEvent =
  | { type: 'PUCK_SLID'; playerId: string }
  | { type: 'PUCK_CLACK'; impulse: number; x: number; z: number }
  | { type: 'PUCK_GUTTER' }
  | { type: 'ROUND_SCORED'; round: number; callout: string }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: ShufflePlayerSnapshot[] };

export function evaluatePuckZonePoints(z: number): number {
  if (z < SHUFFLEBOARD_CONSTANTS.FAR_EDGE_Z || z > -1.8) return 0;
  if (z <= -4.92) return 15; // Hanger bonus right on the far lip!
  if (z <= -4.15) return 10;
  if (z <= -3.05) return 8;
  return 7;
}

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class ShuffleboardSportModule
  implements SportModule<ShuffleConfig, ShuffleInput, ShuffleboardSnapshot, ShuffleEvent>
{
  public readonly id = 'shuffleboard';
  public readonly name = 'Shuffleboard';

  private players: ShufflePlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private round = 1;
  private phase: ShufflePhase = 'aiming';
  private phaseTimer = 0;

  private aimAngleRad = 0;
  private powerPreview = 0;
  private pucks: ShufflePuckState[] = [];
  private nextPuckId = 1;
  private activePuckId: number | null = null;
  private lastCallout: string | null = 'GLIDE TO THE 10-ZONE!';
  private events: ShuffleEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: ShuffleConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: ShuffleConfig): void {
    const list: ShufflePlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    const pucksEach = list.length === 1 ? 3 : 2;
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      roundScores: [null, null],
      totalScore: 0,
      pucksLeft: pucksEach,
    }));
    this.activePlayerIndex = 0;
    this.round = 1;
    this.phase = 'aiming';
    this.phaseTimer = 0;
    this.aimAngleRad = 0;
    this.powerPreview = 0;
    this.pucks = [];
    this.nextPuckId = 1;
    this.activePuckId = null;
    this.lastCallout = 'GLIDE TO THE 10-ZONE!';
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ShufflePlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  public applyInput(input: ShuffleInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimAngleRad = clamp(input.aimAngleRad, -0.22, 0.22);
      if (input.powerPreview !== undefined) this.powerPreview = clamp(input.powerPreview, 0, 1);
      return;
    }
    if (input.type === 'SHUFFLEBOARD_SLIDE') {
      if (this.phase !== 'aiming') return;
      const active = this.players[this.activePlayerIndex];
      if (!active || active.pucksLeft <= 0) return;

      active.pucksLeft--;
      // Distance LAUNCH_Z (4.8) -> 10-zone (-4.55) = 9.35m. At DECEL=1.55, ideal speed = sqrt(2*1.55*9.35) ~= 5.38 m/s!
      const pwr = clamp(input.slide.power, 0.25, 1.0);
      const speed = 3.25 + pwr * 3.1; // power ~0.69 -> 5.39 m/s right into 10-zone!
      const ang = clamp(input.slide.aimAngleRad, -0.22, 0.22);
      const id = this.nextPuckId++;
      this.pucks.push({
        id,
        ownerPlayerId: active.playerId,
        themeColor: active.themeColor,
        x: 0,
        z: SHUFFLEBOARD_CONSTANTS.LAUNCH_Z,
        vx: Math.sin(ang) * speed,
        vz: -Math.cos(ang) * speed,
        active: true,
      });
      this.activePuckId = id;
      this.powerPreview = 0;
      this.phase = 'sliding';
      this.lastCallout = null;
      this.events.push({ type: 'PUCK_SLID', playerId: active.playerId });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'round_summary') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= SHUFFLEBOARD_CONSTANTS.ROUND_PAUSE_S) {
        this.nextRoundOrFinish();
      }
      return;
    }

    if (this.phase !== 'sliding') return;

    const substeps = 4;
    const sdt = dt / substeps;
    const minDist = SHUFFLEBOARD_CONSTANTS.PUCK_RADIUS * 2;
    let anyMoving = false;

    for (let st = 0; st < substeps; st++) {
      for (const p of this.pucks) {
        if (!p.active) continue;
        const speed = Math.hypot(p.vx, p.vz);
        if (speed < 0.03) {
          p.vx = 0;
          p.vz = 0;
          continue;
        }
        anyMoving = true;
        const nextSpeed = Math.max(0, speed - SHUFFLEBOARD_CONSTANTS.DECEL * sdt);
        const sc = nextSpeed / speed;
        p.vx *= sc;
        p.vz *= sc;
        p.x += p.vx * sdt;
        p.z += p.vz * sdt;

        if (Math.abs(p.x) > SHUFFLEBOARD_CONSTANTS.BOARD_HALF_W || p.z < SHUFFLEBOARD_CONSTANTS.FAR_EDGE_Z) {
          p.active = false;
          p.vx = 0;
          p.vz = 0;
          this.events.push({ type: 'PUCK_GUTTER' });
        }
      }

      for (let i = 0; i < this.pucks.length; i++) {
        const a = this.pucks[i]!;
        if (!a.active) continue;
        for (let j = i + 1; j < this.pucks.length; j++) {
          const b = this.pucks[j]!;
          if (!b.active) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.0001 && dist < minDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const ov = (minDist - dist) * 0.505;
            a.x -= nx * ov;
            a.z -= nz * ov;
            b.x += nx * ov;
            b.z += nz * ov;
            const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if (vn < 0) {
              const imp = -0.94 * vn;
              a.vx -= imp * nx;
              a.vz -= imp * nz;
              b.vx += imp * nx;
              b.vz += imp * nz;
              this.events.push({ type: 'PUCK_CLACK', impulse: Math.abs(imp), x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 });
            }
          }
        }
      }
    }

    if (!anyMoving) {
      this.finishTurn();
    }
  }

  private finishTurn(): void {
    const curPuck = this.pucks.find((p) => p.id === this.activePuckId);
    if (curPuck && curPuck.active) {
      const pts = evaluatePuckZonePoints(curPuck.z);
      this.lastCallout = pts === 15 ? '🔥 HANGER! +15!' : pts === 10 ? '✨ 10-ZONE!' : pts > 0 ? `+${pts} ZONE` : 'SHORT!';
    } else {
      this.lastCallout = 'OFF THE DECK!';
    }

    const allDone = this.players.every((p) => p.pucksLeft <= 0);
    if (allDone) {
      let bestPts = 0;
      for (const pl of this.players) {
        let sum = 0;
        for (const pk of this.pucks) {
          if (pk.active && pk.ownerPlayerId === pl.playerId) {
            sum += evaluatePuckZonePoints(pk.z);
          }
        }
        pl.roundScores[this.round - 1] = sum;
        pl.totalScore += sum;
        if (sum > bestPts) bestPts = sum;
      }
      this.lastCallout = `ROUND ${this.round} DONE! BEST +${bestPts}`;
      this.phase = 'round_summary';
      this.phaseTimer = 0;
      this.events.push({ type: 'ROUND_SCORED', round: this.round, callout: this.lastCallout });
      return;
    }

    for (let o = 1; o <= this.players.length; o++) {
      const idx = (this.activePlayerIndex + o) % this.players.length;
      if (this.players[idx]!.pucksLeft > 0) {
        this.activePlayerIndex = idx;
        break;
      }
    }
    this.activePuckId = null;
    this.phase = 'aiming';
  }

  private nextRoundOrFinish(): void {
    if (this.round < SHUFFLEBOARD_CONSTANTS.MAX_ROUNDS) {
      this.round++;
      const pucksEach = this.players.length === 1 ? 3 : 2;
      for (const p of this.players) p.pucksLeft = pucksEach;
      this.pucks = [];
      this.activePuckId = null;
      this.activePlayerIndex = (this.round - 1) % this.players.length;
      this.phase = 'aiming';
      this.lastCallout = `ROUND ${this.round} • SLIDE!`;
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, roundScores: [...p.roundScores] })),
    });
  }

  public getSnapshot(): ShuffleboardSnapshot {
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      round: this.round,
      maxRounds: SHUFFLEBOARD_CONSTANTS.MAX_ROUNDS,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, roundScores: [...p.roundScores] })),
      aimAngleRad: this.aimAngleRad,
      powerPreview: this.powerPreview,
      pucks: this.pucks.map((p) => ({ ...p })),
      activePuckId: this.activePuckId,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): ShuffleEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
