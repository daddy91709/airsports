import {
  type CharacterId,
  type CurlingThrowPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const CURLING_CONSTANTS = {
  HACK_Z: 7.4,
  HOUSE_Z: -7.2,
  SHEET_HALF_W: 2.35,
  OUT_BACK_Z: -9.8,
  HOUSE_RADIUS: 1.85,
  RED_RADIUS: 0.95,
  BUTTON_RADIUS: 0.38,
  STONE_RADIUS: 0.22,
  BASE_DECEL: 1.06,
  MAX_ENDS: 2,
  STONES_PER_PLAYER_PER_END: 2,
  END_PAUSE_S: 1.65,
} as const;

export interface CurlingStoneState {
  id: number;
  ownerPlayerId: string;
  themeColor: ThemeColorId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  curlSpin: number;
  rotY: number;
  active: boolean;
}

export interface CurlingPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface CurlingConfig {
  players: CurlingPlayerConfig[];
}

export interface CurlingPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  endScores: Array<number | null>;
  totalScore: number;
  stonesLeftInEnd: number;
}

export type CurlingPhase = 'aiming' | 'sliding' | 'end_summary' | 'game_over';

export interface CurlingSnapshot {
  phase: CurlingPhase;
  end: number;
  maxEnds: number;
  activePlayerIndex: number;
  activePlayerId: string;
  players: CurlingPlayerSnapshot[];
  aimAngleRad: number;
  curlSpin: number;
  powerPreview: number;
  sweepHeat: number; // 0..1 active broom scrubbing heat!
  stones: CurlingStoneState[];
  activeStoneId: number | null;
  lastCallout: string | null;
  isGameFinished: boolean;
}

export type CurlingInput =
  | { type: 'AIM_UPDATE'; aimAngleRad: number; curlSpin?: number; powerPreview?: number }
  | { type: 'CURLING_THROW'; throwPayload: CurlingThrowPayload }
  | { type: 'CURLING_SWEEP'; intensity: number }
  | { type: 'RESET_GAME'; players?: CurlingPlayerConfig[] };

export type CurlingEvent =
  | { type: 'STONE_RELEASED'; playerId: string }
  | { type: 'STONE_CLACK'; impulse: number; x: number; z: number }
  | { type: 'SWEEP_BURST'; intensity: number }
  | { type: 'END_SCORED'; end: number; callout: string }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: CurlingPlayerSnapshot[] };

export function scoreCurlingEnd(
  stones: readonly CurlingStoneState[],
  playerCount: number,
): { scoresByPlayer: Record<string, number>; callout: string } {
  const inHouse = stones
    .filter((s) => s.active)
    .map((s) => ({
      stone: s,
      dist: Math.hypot(s.x, s.z - CURLING_CONSTANTS.HOUSE_Z),
    }))
    .filter((entry) => entry.dist <= CURLING_CONSTANTS.HOUSE_RADIUS + CURLING_CONSTANTS.STONE_RADIUS)
    .sort((a, b) => a.dist - b.dist);

  const scoresByPlayer: Record<string, number> = {};
  if (inHouse.length === 0) {
    return { scoresByPlayer, callout: 'BLANK END (0 PTS)' };
  }

  // Solo target-ring mode: reward precision in the concentric Olympic rings!
  if (playerCount <= 1) {
    let total = 0;
    for (const { stone, dist } of inHouse) {
      const pts =
        dist <= CURLING_CONSTANTS.BUTTON_RADIUS
          ? 5
          : dist <= CURLING_CONSTANTS.RED_RADIUS
            ? 3
            : dist <= 1.4
              ? 2
              : 1;
      scoresByPlayer[stone.ownerPlayerId] = (scoresByPlayer[stone.ownerPlayerId] ?? 0) + pts;
      total += pts;
    }
    return {
      scoresByPlayer,
      callout: total >= 8 ? `ON THE BUTTON! +${total}` : `HOUSE SCORE +${total}!`,
    };
  }

  // Classic Curling Hammer scoring: closest owner scores every stone closer than best rival!
  const bestOwner = inHouse[0]!.stone.ownerPlayerId;
  let count = 0;
  for (const entry of inHouse) {
    if (entry.stone.ownerPlayerId === bestOwner) {
      count++;
    } else {
      break;
    }
  }
  scoresByPlayer[bestOwner] = count;
  return { scoresByPlayer, callout: `END WON! +${count} PT${count === 1 ? '' : 'S'}` };
}

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class CurlingSportModule
  implements SportModule<CurlingConfig, CurlingInput, CurlingSnapshot, CurlingEvent>
{
  public readonly id = 'curling';
  public readonly name = 'Curling';

  private players: CurlingPlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private end = 1;
  private phase: CurlingPhase = 'aiming';
  private phaseTimer = 0;

  private aimAngleRad = 0;
  private curlSpin = 0;
  private powerPreview = 0;
  private sweepHeat = 0;

  private stones: CurlingStoneState[] = [];
  private nextStoneId = 1;
  private activeStoneId: number | null = null;
  private lastCallout: string | null = null;
  private events: CurlingEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: CurlingConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: CurlingConfig): void {
    const list: CurlingPlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    const stonesEach = list.length === 1 ? 3 : CURLING_CONSTANTS.STONES_PER_PLAYER_PER_END;
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      endScores: [null, null],
      totalScore: 0,
      stonesLeftInEnd: stonesEach,
    }));
    this.activePlayerIndex = 0;
    this.end = 1;
    this.phase = 'aiming';
    this.phaseTimer = 0;
    this.aimAngleRad = 0;
    this.curlSpin = 0;
    this.powerPreview = 0;
    this.sweepHeat = 0;
    this.stones = [];
    this.nextStoneId = 1;
    this.activeStoneId = null;
    this.lastCallout = 'END 1 • SLIDE TO THE BUTTON!';
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<CurlingPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  public applyInput(input: CurlingInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimAngleRad = clamp(input.aimAngleRad, -0.22, 0.22);
      if (input.curlSpin !== undefined) this.curlSpin = clamp(input.curlSpin, -1, 1);
      if (input.powerPreview !== undefined) this.powerPreview = clamp(input.powerPreview, 0, 1);
      return;
    }
    if (input.type === 'CURLING_SWEEP') {
      if (this.phase !== 'sliding') return;
      const boost = clamp(input.intensity, 0.25, 1.0);
      this.sweepHeat = clamp(this.sweepHeat + boost * 0.55, 0, 1);
      this.events.push({ type: 'SWEEP_BURST', intensity: boost });
      return;
    }
    if (input.type === 'CURLING_THROW') {
      if (this.phase !== 'aiming') return;
      const active = this.players[this.activePlayerIndex];
      if (!active || active.stonesLeftInEnd <= 0) return;

      active.stonesLeftInEnd--;
      // Distance HACK_Z -> HOUSE_Z = 14.6m. At BASE_DECEL=1.06, ideal speed = sqrt(2*1.06*14.6) ~= 5.56 m/s!
      const speed = 3.45 + clamp(input.throwPayload.power, 0.25, 1.0) * 3.15;
      const ang = clamp(input.throwPayload.aimAngleRad, -0.22, 0.22);
      const id = this.nextStoneId++;
      this.stones.push({
        id,
        ownerPlayerId: active.playerId,
        themeColor: active.themeColor,
        x: 0,
        z: CURLING_CONSTANTS.HACK_Z,
        vx: Math.sin(ang) * speed,
        vz: -Math.cos(ang) * speed,
        curlSpin: clamp(input.throwPayload.curlSpin, -1, 1),
        rotY: 0,
        active: true,
      });
      this.activeStoneId = id;
      this.powerPreview = 0;
      this.sweepHeat = 0;
      this.phase = 'sliding';
      this.lastCallout = 'SWEEP TO GLIDE FURTHER!';
      this.events.push({ type: 'STONE_RELEASED', playerId: active.playerId });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'end_summary') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= CURLING_CONSTANTS.END_PAUSE_S) {
        this.startNextEndOrFinish();
      }
      return;
    }

    if (this.phase !== 'sliding') return;

    this.sweepHeat = Math.max(0, this.sweepHeat - dt * 1.35);

    // Substep stone integration & 2D elastic stone collisions!
    const substeps = 4;
    const sdt = dt / substeps;
    const minDist = CURLING_CONSTANTS.STONE_RADIUS * 2;
    let anyMoving = false;

    for (let step = 0; step < substeps; step++) {
      for (const s of this.stones) {
        if (!s.active) continue;
        const speed = Math.hypot(s.vx, s.vz);
        if (speed < 0.03) {
          s.vx = 0;
          s.vz = 0;
          continue;
        }
        anyMoving = true;
        // Active sweeping melts frost on the active stone, cutting friction up to 44%!
        const sweepMult = s.id === this.activeStoneId ? 1 - this.sweepHeat * 0.44 : 1;
        const decel = CURLING_CONSTANTS.BASE_DECEL * sweepMult;
        const nextSpeed = Math.max(0, speed - decel * sdt);
        const scale = nextSpeed / speed;
        s.vx *= scale;
        s.vz *= scale;

        // Classic subtle curling lateral break (also straightens slightly when sweeping!)
        if (nextSpeed > 0.12) {
          const curlAcc = s.curlSpin * 0.24 * (1 - (s.id === this.activeStoneId ? this.sweepHeat * 0.5 : 0));
          s.vx += curlAcc * sdt;
          s.rotY += s.curlSpin * 2.2 * sdt;
        }

        s.x += s.vx * sdt;
        s.z += s.vz * sdt;

        // Out-of-bounds boards / backline removal
        if (Math.abs(s.x) > CURLING_CONSTANTS.SHEET_HALF_W || s.z < CURLING_CONSTANTS.OUT_BACK_Z) {
          s.active = false;
          s.vx = 0;
          s.vz = 0;
        }
      }

      // Pairwise 2D elastic granite collisions
      for (let i = 0; i < this.stones.length; i++) {
        const a = this.stones[i]!;
        if (!a.active) continue;
        for (let j = i + 1; j < this.stones.length; j++) {
          const b = this.stones[j]!;
          if (!b.active) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.0001 && dist < minDist) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = (minDist - dist) * 0.505;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;

            const rvx = b.vx - a.vx;
            const rvz = b.vz - a.vz;
            const velAlongNormal = rvx * nx + rvz * nz;
            if (velAlongNormal < 0) {
              const restitution = 0.88;
              const jImp = (-(1 + restitution) * velAlongNormal) * 0.5;
              a.vx -= jImp * nx;
              a.vz -= jImp * nz;
              b.vx += jImp * nx;
              b.vz += jImp * nz;
              this.events.push({
                type: 'STONE_CLACK',
                impulse: Math.abs(jImp),
                x: (a.x + b.x) * 0.5,
                z: (a.z + b.z) * 0.5,
              });
            }
          }
        }
      }
    }

    if (!anyMoving) {
      this.finishStoneTurn();
    }
  }

  private finishStoneTurn(): void {
    this.sweepHeat = 0;
    const allThrown = this.players.every((p) => p.stonesLeftInEnd <= 0);
    if (allThrown) {
      const { scoresByPlayer, callout } = scoreCurlingEnd(this.stones, this.players.length);
      for (const p of this.players) {
        const pts = scoresByPlayer[p.playerId] ?? 0;
        p.endScores[this.end - 1] = pts;
        p.totalScore += pts;
      }
      this.lastCallout = callout;
      this.phase = 'end_summary';
      this.phaseTimer = 0;
      this.events.push({ type: 'END_SCORED', end: this.end, callout });
      return;
    }

    // Advance to next player who still has stones left
    for (let offset = 1; offset <= this.players.length; offset++) {
      const idx = (this.activePlayerIndex + offset) % this.players.length;
      if (this.players[idx]!.stonesLeftInEnd > 0) {
        this.activePlayerIndex = idx;
        break;
      }
    }
    this.activeStoneId = null;
    this.phase = 'aiming';
    this.lastCallout = null;
  }

  private startNextEndOrFinish(): void {
    if (this.end < CURLING_CONSTANTS.MAX_ENDS) {
      this.end++;
      const stonesEach = this.players.length === 1 ? 3 : CURLING_CONSTANTS.STONES_PER_PLAYER_PER_END;
      for (const p of this.players) p.stonesLeftInEnd = stonesEach;
      this.stones = [];
      this.activeStoneId = null;
      this.activePlayerIndex = (this.end - 1) % this.players.length;
      this.phase = 'aiming';
      this.lastCallout = `END ${this.end} • GOOD CURLING!`;
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, endScores: [...p.endScores] })),
    });
  }

  public getSnapshot(): CurlingSnapshot {
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      end: this.end,
      maxEnds: CURLING_CONSTANTS.MAX_ENDS,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, endScores: [...p.endScores] })),
      aimAngleRad: this.aimAngleRad,
      curlSpin: this.curlSpin,
      powerPreview: this.powerPreview,
      sweepHeat: this.sweepHeat,
      stones: this.stones.map((s) => ({ ...s })),
      activeStoneId: this.activeStoneId,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): CurlingEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
