import {
  type CharacterId,
  type FrisbeeThrowPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import {
  type SportPlayerConfig,
  type SportPlayerMetadata,
  applyPlayerMetadata,
  buildRoster,
} from './roster.js';
import { draw, freshSeed, mulberry32 } from './random.js';
import type { SportModule } from './sport-module.js';

export interface FrisbeeHoleDef {
  name: string;
  targetX: number;
  targetZ: number;
  windX: number;
}

/** Holes in one match. */
const COURSE_LENGTH = 4;

/** Every target of the cove; each match plays `COURSE_LENGTH` of them. */
export const FRISBEE_HOLES: readonly FrisbeeHoleDef[] = [
  { name: 'Lagoon Sandbar', targetX: 0, targetZ: -14.5, windX: 0 },
  { name: 'Coconut Corner', targetX: 4.2, targetZ: -15, windX: 0.4 },
  { name: 'Mango Shoal', targetX: -4.6, targetZ: -16, windX: -0.5 },
  { name: 'Palm Bend', targetX: -3.4, targetZ: -17.5, windX: 0.65 },
  { name: 'Smoothie Strait', targetX: 1.2, targetZ: -18.5, windX: -1.1 },
  { name: 'Tiki Cove', targetX: 3.6, targetZ: -19.5, windX: -0.75 },
  { name: 'Volcano View', targetX: -5, targetZ: -20.5, windX: 0.3 },
  { name: 'Pineapple Point', targetX: 5.2, targetZ: -21, windX: 0.8 },
  { name: 'Sunset Reef', targetX: -1.5, targetZ: -22.5, windX: 0.9 },
];

/** The targets of a match: different ones every time, nearest first. */
export function drawFrisbeeCourse(rand = mulberry32(freshSeed())): FrisbeeHoleDef[] {
  return draw(FRISBEE_HOLES, COURSE_LENGTH, rand).sort((a, b) => b.targetZ - a.targetZ);
}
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

export type FrisbeePlayerConfig = SportPlayerConfig;

export interface FrisbeeConfig {
  players: FrisbeePlayerConfig[];
  /** Targets to play instead of random ones. */
  holes?: readonly FrisbeeHoleDef[];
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

export class FrisbeeSportModule
  implements SportModule<FrisbeeConfig, FrisbeeInput, FrisbeeSnapshot, FrisbeeEvent>
{
  public readonly id = 'frisbee';
  public readonly name = 'Frisbee';

  private players: FrisbeePlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private course: readonly FrisbeeHoleDef[] = [];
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
    const roster = buildRoster(config?.players, { max: 4 });
    this.course = config?.holes ?? drawFrisbeeCourse();
    this.players = roster.map((p) => ({
      ...p,
      holeScores: this.course.map(() => null),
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
    this.lastCallout = this.currentHole().name;
    this.events = [];
  }

  public updatePlayerMetadata(playerId: string, meta: SportPlayerMetadata): void {
    applyPlayerMetadata(this.players, playerId, meta);
  }

  private currentHole(): FrisbeeHoleDef {
    return this.course[this.holeIndex]!;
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
    if (this.holeIndex + 1 < this.course.length) {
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
