import {
  type CharacterId,
  type FrisbeeThrowPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export interface FrisbeeHoleDef {
  index: number;
  name: string;
  targetX: number;
  targetZ: number;
  windX: number;
}

export const FRISBEE_HOLES: readonly FrisbeeHoleDef[] = [
  { index: 0, name: 'Lagoon Sandbar', targetX: 0.0, targetZ: -14.5, windX: 0.0 },
  { index: 1, name: 'Palm Bend', targetX: -3.4, targetZ: -17.5, windX: 0.65 },
  { index: 2, name: 'Tiki Cove', targetX: 3.6, targetZ: -19.5, windX: -0.75 },
  { index: 3, name: 'Sunset Reef', targetX: -1.5, targetZ: -22.5, windX: 0.9 },
] as const;

export const FRISBEE_CONSTANTS = {
  TEE_Y: 1.28,
  TEE_Z: 0.0,
  BULLSEYE_R: 1.25,
  GOLD_R: 2.55,
  SAND_R: 4.15,
  RESULT_PAUSE_S: 1.25,
} as const;

export interface FrisbeeLandOutcome {
  points: number;
  distM: number;
  isBullseye: boolean;
  isSplash: boolean;
  callout: string;
}

export function evaluateFrisbeeLanding(
  landX: number,
  landZ: number,
  targetX: number,
  targetZ: number,
): FrisbeeLandOutcome {
  const distM = Math.hypot(landX - targetX, landZ - targetZ);
  if (distM <= FRISBEE_CONSTANTS.BULLSEYE_R) {
    return { points: 100, distM, isBullseye: true, isSplash: false, callout: '🎯 BULLSEYE! +100' };
  }
  if (distM <= FRISBEE_CONSTANTS.GOLD_R) {
    return { points: 60, distM, isBullseye: false, isSplash: false, callout: '✨ GREAT GLIDE! +60' };
  }
  if (distM <= FRISBEE_CONSTANTS.SAND_R) {
    return { points: 30, distM, isBullseye: false, isSplash: false, callout: '🏝️ NICE LANDING! +30' };
  }
  return { points: 0, distM, isBullseye: false, isSplash: true, callout: '💦 OCEAN SPLASH!' };
}

export interface FrisbeePlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface FrisbeeConfig {
  players: FrisbeePlayerConfig[];
}

export interface FrisbeePlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  holeScores: Array<number | null>;
  totalScore: number;
  bullseyes: number;
}

export type FrisbeePhase = 'aiming' | 'gliding' | 'result' | 'game_over';

export interface FrisbeeSnapshot {
  phase: FrisbeePhase;
  holeIndex: number;
  hole: FrisbeeHoleDef;
  activePlayerIndex: number;
  activePlayerId: string;
  players: FrisbeePlayerSnapshot[];
  aimAngleRad: number;
  tiltRad: number;
  powerPreview: number;
  discPos: { x: number; y: number; z: number };
  discRotY: number;
  discBankZ: number;
  lastCallout: string | null;
  lastOutcome: FrisbeeLandOutcome | null;
  isGameFinished: boolean;
}

export type FrisbeeInput =
  | { type: 'AIM_UPDATE'; aimAngleRad: number; tiltRad?: number; powerPreview?: number }
  | { type: 'FRISBEE_THROW'; throwPayload: FrisbeeThrowPayload }
  | { type: 'RESET_GAME'; players?: FrisbeePlayerConfig[] };

export type FrisbeeEvent =
  | { type: 'DISC_THROWN'; playerId: string }
  | { type: 'DISC_LANDED'; playerId: string; outcome: FrisbeeLandOutcome; x: number; z: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: FrisbeePlayerSnapshot[] };

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class FrisbeeSportModule
  implements SportModule<FrisbeeConfig, FrisbeeInput, FrisbeeSnapshot, FrisbeeEvent>
{
  public readonly id = 'frisbee';
  public readonly name = 'Frisbee';

  private players: FrisbeePlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private holeIndex = 0;
  private phase: FrisbeePhase = 'aiming';
  private phaseTimer = 0;

  private aimAngleRad = 0;
  private tiltRad = 0;
  private powerPreview = 0;

  private discPos = { x: 0, y: 1.28, z: 0 };
  private discVel = { x: 0, y: 0, z: 0 };
  private flightTilt = 0;
  private discRotY = 0;
  private lastCallout: string | null = null;
  private lastOutcome: FrisbeeLandOutcome | null = null;
  private events: FrisbeeEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: FrisbeeConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: FrisbeeConfig): void {
    const list: FrisbeePlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      holeScores: [null, null, null, null],
      totalScore: 0,
      bullseyes: 0,
    }));
    this.activePlayerIndex = 0;
    this.holeIndex = 0;
    this.phase = 'aiming';
    this.phaseTimer = 0;
    this.aimAngleRad = 0;
    this.tiltRad = 0;
    this.powerPreview = 0;
    this.discPos = { x: 0, y: FRISBEE_CONSTANTS.TEE_Y, z: FRISBEE_CONSTANTS.TEE_Z };
    this.discVel = { x: 0, y: 0, z: 0 };
    this.lastOutcome = null;
    this.lastCallout = FRISBEE_HOLES[0]!.name;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<FrisbeePlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private currentHole(): FrisbeeHoleDef {
    return FRISBEE_HOLES[this.holeIndex]!;
  }

  public applyInput(input: FrisbeeInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimAngleRad = clamp(input.aimAngleRad, -0.55, 0.55);
      if (input.tiltRad !== undefined) this.tiltRad = clamp(input.tiltRad, -0.55, 0.55);
      if (input.powerPreview !== undefined) this.powerPreview = clamp(input.powerPreview, 0, 1);
      return;
    }
    if (input.type === 'FRISBEE_THROW') {
      if (this.phase !== 'aiming') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      const pwr = clamp(input.throwPayload.power, 0.3, 1.0);
      const ang = clamp(input.throwPayload.aimAngleRad, -0.55, 0.55);
      const speed = 5.5 + pwr * 14.0; // 0.50 -> ~14.5m, 0.70 -> ~18m, 0.92 -> ~22.6m!
      this.discPos = { x: 0, y: FRISBEE_CONSTANTS.TEE_Y, z: FRISBEE_CONSTANTS.TEE_Z };
      this.discVel = {
        x: Math.sin(ang) * speed,
        y: 1.15 + pwr * 0.55,
        z: -Math.cos(ang) * speed,
      };
      this.flightTilt = clamp(input.throwPayload.tiltRad, -0.55, 0.55);
      this.powerPreview = 0;
      this.phase = 'gliding';
      this.phaseTimer = 0;
      this.events.push({ type: 'DISC_THROWN', playerId: active.playerId });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'gliding') {
      this.phaseTimer += dt;
      const hole = this.currentHole();
      const horizSpeed = Math.hypot(this.discVel.x, this.discVel.z);

      // Aerodynamic lift keeps the spinning disc gliding smoothly before settling!
      const drag = Math.exp(-0.35 * dt);
      this.discVel.x *= drag;
      this.discVel.z *= drag;
      // Hyzer/anhyzer bank curve + tropical sea breeze
      this.discVel.x += (this.flightTilt * 3.0 + hole.windX * 0.85) * dt;
      const netGravity = Math.max(2.2, 3.1 - horizSpeed * 0.04);
      this.discVel.y -= netGravity * dt;

      this.discPos.x += this.discVel.x * dt;
      this.discPos.y += this.discVel.y * dt;
      this.discPos.z += this.discVel.z * dt;
      this.discRotY += dt * 18;

      if (this.discPos.y <= 0.06 || this.phaseTimer > 3.6) {
        this.discPos.y = 0.06;
        const active = this.players[this.activePlayerIndex]!;
        const out = evaluateFrisbeeLanding(this.discPos.x, this.discPos.z, hole.targetX, hole.targetZ);
        active.holeScores[this.holeIndex] = out.points;
        active.totalScore += out.points;
        if (out.isBullseye) active.bullseyes++;
        this.lastOutcome = out;
        this.lastCallout = out.callout;
        this.phase = 'result';
        this.phaseTimer = 0;
        this.events.push({
          type: 'DISC_LANDED',
          playerId: active.playerId,
          outcome: out,
          x: this.discPos.x,
          z: this.discPos.z,
        });
      }
      return;
    }

    if (this.phase === 'result') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= FRISBEE_CONSTANTS.RESULT_PAUSE_S) {
        this.advanceAfterThrow();
      }
    }
  }

  private advanceAfterThrow(): void {
    this.phaseTimer = 0;
    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.phase = 'aiming';
      this.discPos = { x: 0, y: FRISBEE_CONSTANTS.TEE_Y, z: FRISBEE_CONSTANTS.TEE_Z };
      return;
    }

    this.activePlayerIndex = 0;
    if (this.holeIndex + 1 < FRISBEE_HOLES.length) {
      this.holeIndex++;
      this.phase = 'aiming';
      this.aimAngleRad = 0;
      this.tiltRad = 0;
      this.discPos = { x: 0, y: FRISBEE_CONSTANTS.TEE_Y, z: FRISBEE_CONSTANTS.TEE_Z };
      this.lastCallout = this.currentHole().name;
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore || b.bullseyes - a.bullseyes);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, holeScores: [...p.holeScores] })),
    });
  }

  public getSnapshot(): FrisbeeSnapshot {
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      holeIndex: this.holeIndex,
      hole: this.currentHole(),
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, holeScores: [...p.holeScores] })),
      aimAngleRad: this.aimAngleRad,
      tiltRad: this.tiltRad,
      powerPreview: this.powerPreview,
      discPos: { ...this.discPos },
      discRotY: this.discRotY,
      discBankZ: this.phase === 'gliding' ? this.flightTilt : this.tiltRad,
      lastCallout: this.lastCallout,
      lastOutcome: this.lastOutcome,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): FrisbeeEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
