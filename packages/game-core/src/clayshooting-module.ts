import {
  type CharacterId,
  type ClayShotPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type ClayTrapId = 'left' | 'right' | 'center';

export const CLAYSHOOTING_CONSTANTS = {
  RAY_ORIGIN: { x: 0, y: 1.48, z: 3.6 },
  YAW_HALF_RAD: 0.56,
  PITCH_BASE_RAD: 0.16,
  PITCH_HALF_RAD: 0.34,
  GRAVITY: 7.2,
  CLAY_HIT_RADIUS: 0.68,
  CLAY_RADIUS_VISUAL: 0.24,
  MAX_ROUNDS: 3,
  SHELLS_PER_PULL: 2,
  PULL_READY_S: 0.55,
  RESULT_PAUSE_S: 0.95,
  TRAP_POSITIONS: {
    left: { x: -10.5, y: 1.55, z: -14.2 },
    right: { x: 10.5, y: 1.55, z: -14.2 },
    center: { x: 0, y: 0.88, z: -15.8 },
  } as Record<ClayTrapId, { x: number; y: number; z: number }>,
} as const;

export interface ClayRay {
  origin: { x: number; y: number; z: number };
  dir: { x: number; y: number; z: number };
}

/**
 * Shared 3D Aim Ray math used identically by authoritative hit detection AND the 3D reticle + shotgun!
 * `+aimX` aims right (+X), `+aimY` aims up (+Y).
 */
export function clayAimToRay(aimX: number, aimY: number): ClayRay {
  const ax = clamp(aimX, -1, 1);
  const ay = clamp(aimY, -1, 1);
  const yawRight = ax * CLAYSHOOTING_CONSTANTS.YAW_HALF_RAD;
  const pitch = CLAYSHOOTING_CONSTANTS.PITCH_BASE_RAD + ay * CLAYSHOOTING_CONSTANTS.PITCH_HALF_RAD;
  const cp = Math.cos(pitch);
  return {
    origin: { ...CLAYSHOOTING_CONSTANTS.RAY_ORIGIN },
    dir: {
      x: Math.sin(yawRight) * cp,
      y: Math.sin(pitch),
      z: -Math.cos(yawRight) * cp,
    },
  };
}

/** Inverse helper: converts a 3D world point to normalized `(aimX, aimY)` reticle coordinates. */
export function worldPointToClayAim(p: { x: number; y: number; z: number }): { aimX: number; aimY: number } {
  const o = CLAYSHOOTING_CONSTANTS.RAY_ORIGIN;
  const dx = p.x - o.x;
  const dy = p.y - o.y;
  const dz = p.z - o.z;
  const horiz = Math.max(0.001, Math.hypot(dx, dz));
  const yawRight = Math.atan2(dx, -dz);
  const pitch = Math.atan2(dy, horiz);
  return {
    aimX: clamp(yawRight / CLAYSHOOTING_CONSTANTS.YAW_HALF_RAD, -1, 1),
    aimY: clamp((pitch - CLAYSHOOTING_CONSTANTS.PITCH_BASE_RAD) / CLAYSHOOTING_CONSTANTS.PITCH_HALF_RAD, -1, 1),
  };
}

export interface ClayShootingPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface ClayShootingConfig {
  players: ClayShootingPlayerConfig[];
}

export interface ClayTargetState {
  id: number;
  trap: ClayTrapId;
  isGold: boolean;
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  spinRad: number;
  alive: boolean;
  hit: boolean;
  missed: boolean;
}

export interface ClayShootingPlayerState {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  totalScore: number;
  claysHit: number;
  claysTotal: number;
  streak: number;
  bestStreak: number;
}

export type ClayShootingPhase = 'pull_ready' | 'flying' | 'result' | 'game_over';

export interface ClayShootingSnapshot {
  phase: ClayShootingPhase;
  players: ClayShootingPlayerState[];
  activePlayerIndex: number;
  activePlayerId: string;
  round: number;
  maxRounds: number;
  pullInRound: number;
  pullsInRound: number;
  shellsLeft: number;
  aimX: number;
  aimY: number;
  swayX: number;
  swayY: number;
  /** Pinpoint crosshair aim = base aim + live hand tremor (ZERO random shot spread!). */
  effectiveAimX: number;
  effectiveAimY: number;
  clays: ClayTargetState[];
  trapKickTimers: Record<ClayTrapId, number>;
  lastCallout: string | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type ClayShootingInput =
  | { type: 'AIM_UPDATE'; aimX: number; aimY: number }
  | { type: 'CLAY_SHOT'; shot: ClayShotPayload }
  | { type: 'RESET_GAME'; players?: ClayShootingPlayerConfig[] };

export type ClayShootingEvent =
  | { type: 'TRAP_LAUNCH'; trap: ClayTrapId; isDouble: boolean; hasGold: boolean }
  | { type: 'SHOT_FIRED'; aimX: number; aimY: number; hitCount: number }
  | { type: 'CLAY_SHATTERED'; x: number; y: number; z: number; isGold: boolean; points: number; callout: string }
  | { type: 'CLAY_MISSED'; trap: ClayTrapId }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: ClayShootingPlayerState[] };

interface PullSpec {
  traps: Array<{ trap: ClayTrapId; isGold: boolean }>;
  speedScale: number;
}

const ROUND_PULLS: readonly PullSpec[][] = [
  // Round 1: 3 clean single clays
  [
    { traps: [{ trap: 'left', isGold: false }], speedScale: 0.92 },
    { traps: [{ trap: 'right', isGold: false }], speedScale: 0.95 },
    { traps: [{ trap: 'center', isGold: false }], speedScale: 1.0 },
  ],
  // Round 2: brisk singles with a high-value Gold Clay
  [
    { traps: [{ trap: 'right', isGold: false }], speedScale: 1.08 },
    { traps: [{ trap: 'left', isGold: true }], speedScale: 1.06 },
    { traps: [{ trap: 'center', isGold: false }], speedScale: 1.12 },
  ],
  // Round 3: Double Pull + Gold Finale!
  [
    {
      traps: [
        { trap: 'left', isGold: false },
        { trap: 'right', isGold: false },
      ],
      speedScale: 0.98,
    },
    { traps: [{ trap: 'center', isGold: true }], speedScale: 1.14 },
  ],
];

/**
 * Deterministic 240Hz Clay Pigeon Shooting SportModule.
 * - Behind-the-back precision tracking with animated trap launches & Double Pulls.
 * - Subtle hand tremor ONLY (like Darts tremor), ZERO random shot spread!
 */
export class ClayShootingSportModule
  implements
    SportModule<ClayShootingConfig, ClayShootingInput, ClayShootingSnapshot, ClayShootingEvent>
{
  public readonly id = 'clayshooting';
  public readonly name = 'Clay Shooting';

  private players: ClayShootingPlayerState[] = [];
  private activePlayerIndex = 0;
  private round = 1;
  private pullInRound = 1;
  private phase: ClayShootingPhase = 'pull_ready';
  private shellsLeft: number = CLAYSHOOTING_CONSTANTS.SHELLS_PER_PULL;

  private aimX = 0;
  private aimY = 0;
  private swayX = 0;
  private swayY = 0;
  private swayClock = 0;

  private clays: ClayTargetState[] = [];
  private nextClayId = 1;
  private hitsInCurrentPull = 0;
  private pullHadDouble = false;
  private trapKickTimers: Record<ClayTrapId, number> = { left: 0, right: 0, center: 0 };

  private phaseTimer: number = CLAYSHOOTING_CONSTANTS.PULL_READY_S;
  private physicsAccum = 0;
  private lastCallout: string | null = 'PULL!';
  private winnerPlayerId: string | null = null;
  private events: ClayShootingEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: ClayShootingConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: ClayShootingConfig): void {
    const rawList: ClayShootingPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'carrot'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

    this.players = rawList.map((p, i) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[i % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[i % defaultColors.length]!,
      totalScore: 0,
      claysHit: 0,
      claysTotal: 0,
      streak: 0,
      bestStreak: 0,
    }));

    this.activePlayerIndex = 0;
    this.round = 1;
    this.pullInRound = 1;
    this.phase = 'pull_ready';
    this.shellsLeft = CLAYSHOOTING_CONSTANTS.SHELLS_PER_PULL;
    this.aimX = 0;
    this.aimY = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayClock = 0;
    this.clays = [];
    this.hitsInCurrentPull = 0;
    this.pullHadDouble = false;
    this.trapKickTimers = { left: 0, right: 0, center: 0 };
    this.phaseTimer = CLAYSHOOTING_CONSTANTS.PULL_READY_S;
    this.physicsAccum = 0;
    this.lastCallout = 'READY — PULL!';
    this.winnerPlayerId = null;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ClayShootingPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private getCurrentPullSpec(): PullSpec {
    const roundList = ROUND_PULLS[Math.min(ROUND_PULLS.length - 1, this.round - 1)]!;
    return roundList[Math.min(roundList.length - 1, this.pullInRound - 1)]!;
  }

  private launchCurrentPull(): void {
    const spec = this.getCurrentPullSpec();
    const active = this.players[this.activePlayerIndex]!;
    this.clays = [];
    this.hitsInCurrentPull = 0;
    this.pullHadDouble = spec.traps.length >= 2;
    this.shellsLeft = CLAYSHOOTING_CONSTANTS.SHELLS_PER_PULL;

    for (const item of spec.traps) {
      const origin = CLAYSHOOTING_CONSTANTS.TRAP_POSITIONS[item.trap];
      let vx = 0;
      let vy = 0;
      let vz = 0;
      const sc = spec.speedScale;
      if (item.trap === 'left') {
        vx = (8.8 + (item.isGold ? 0.6 : 0)) * sc;
        vy = 7.4 * sc;
        vz = 1.6;
      } else if (item.trap === 'right') {
        vx = -(8.8 + (item.isGold ? 0.6 : 0)) * sc;
        vy = 7.4 * sc;
        vz = 1.6;
      } else {
        vx = (this.activePlayerIndex % 2 === 0 ? 1.8 : -1.8) * sc;
        vy = 8.4 * sc;
        vz = 2.6;
      }
      this.clays.push({
        id: this.nextClayId++,
        trap: item.trap,
        isGold: item.isGold,
        pos: { x: origin.x, y: origin.y, z: origin.z },
        vel: { x: vx, y: vy, z: vz },
        spinRad: 0,
        alive: true,
        hit: false,
        missed: false,
      });
      this.trapKickTimers[item.trap] = 0.42;
      active.claysTotal += 1;
      this.events.push({
        type: 'TRAP_LAUNCH',
        trap: item.trap,
        isDouble: this.pullHadDouble,
        hasGold: item.isGold,
      });
    }

    this.phase = 'flying';
    this.lastCallout = this.pullHadDouble
      ? 'DOUBLE PULL!'
      : spec.traps.some((t) => t.isGold)
        ? 'GOLD CLAY!'
        : 'PULL!';
  }

  private closestDistFromRay(ray: ClayRay, pt: { x: number; y: number; z: number }): number {
    const wx = pt.x - ray.origin.x;
    const wy = pt.y - ray.origin.y;
    const wz = pt.z - ray.origin.z;
    const t = wx * ray.dir.x + wy * ray.dir.y + wz * ray.dir.z;
    if (t <= 0) return Infinity;
    const px = ray.origin.x + ray.dir.x * t;
    const py = ray.origin.y + ray.dir.y * t;
    const pz = ray.origin.z + ray.dir.z * t;
    return Math.hypot(pt.x - px, pt.y - py, pt.z - pz);
  }

  private handleShot(shot: ClayShotPayload): void {
    if (this.phase !== 'flying' || this.shellsLeft <= 0) return;
    const active = this.players[this.activePlayerIndex]!;

    // Update base aim to shot coordinates
    this.aimX = clamp(shot.aimX, -1, 1);
    this.aimY = clamp(shot.aimY, -1, 1);

    // Pinpoint precision: shot uses exact reticle position (base + subtle live tremor ONLY, ZERO spread!).
    // Keyboard shots bypass live tremor for deterministic automated scoring tests.
    const shotX = shot.source === 'keyboard' ? this.aimX : clamp(this.aimX + this.swayX, -1, 1);
    const shotY = shot.source === 'keyboard' ? this.aimY : clamp(this.aimY + this.swayY, -1, 1);
    const ray = clayAimToRay(shotX, shotY);
    this.shellsLeft -= 1;

    // Pick closest alive clay along the exact ray within CLAY_HIT_RADIUS
    let bestClay: ClayTargetState | null = null;
    let bestDist: number = CLAYSHOOTING_CONSTANTS.CLAY_HIT_RADIUS;
    for (const c of this.clays) {
      if (!c.alive) continue;
      const d = this.closestDistFromRay(ray, c.pos);
      if (d <= bestDist) {
        bestDist = d;
        bestClay = c;
      }
    }

    this.events.push({ type: 'SHOT_FIRED', aimX: shotX, aimY: shotY, hitCount: bestClay ? 1 : 0 });

    if (bestClay) {
      bestClay.alive = false;
      bestClay.hit = true;
      this.hitsInCurrentPull += 1;
      active.claysHit += 1;
      active.streak += 1;
      active.bestStreak = Math.max(active.bestStreak, active.streak);

      const basePts = bestClay.isGold ? 200 : 100;
      const doubleBonus = this.pullHadDouble && this.hitsInCurrentPull === 2 ? 100 : 0;
      const pts = basePts + doubleBonus;
      active.totalScore += pts;

      const callout =
        doubleBonus > 0
          ? 'DOUBLE!'
          : bestClay.isGold
            ? 'GOLD SHATTER!'
            : active.streak >= 3
              ? 'ON FIRE!'
              : 'DEAD!';
      this.lastCallout = callout;
      this.events.push({
        type: 'CLAY_SHATTERED',
        x: bestClay.pos.x,
        y: bestClay.pos.y,
        z: bestClay.pos.z,
        isGold: bestClay.isGold,
        points: pts,
        callout,
      });
    } else if (this.shellsLeft === 0 && this.clays.some((c) => c.alive)) {
      this.lastCallout = 'MISS!';
    }

    // End pull immediately if all clays shattered or out of shells
    const anyAlive = this.clays.some((c) => c.alive);
    if (!anyAlive || this.shellsLeft === 0) {
      if (anyAlive) {
        active.streak = 0;
      }
      this.phase = 'result';
      this.phaseTimer = CLAYSHOOTING_CONSTANTS.RESULT_PAUSE_S;
    }
  }

  public applyInput(input: ClayShootingInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      this.aimX = clamp(input.aimX, -1, 1);
      this.aimY = clamp(input.aimY, -1, 1);
      return;
    }
    if (input.type === 'CLAY_SHOT') {
      this.handleShot(input.shot);
    }
  }

  private advanceTurn(): void {
    const pullsThisRound = ROUND_PULLS[Math.min(ROUND_PULLS.length - 1, this.round - 1)]!.length;
    if (this.pullInRound < pullsThisRound) {
      this.pullInRound += 1;
    } else if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex += 1;
      this.pullInRound = 1;
    } else if (this.round < CLAYSHOOTING_CONSTANTS.MAX_ROUNDS) {
      this.round += 1;
      this.activePlayerIndex = 0;
      this.pullInRound = 1;
    } else {
      this.phase = 'game_over';
      const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore);
      this.winnerPlayerId = sorted[0]!.playerId;
      this.lastCallout = `${sorted[0]!.name.toUpperCase()} WINS!`;
      this.events.push({
        type: 'GAME_OVER',
        winnerPlayerId: this.winnerPlayerId,
        players: this.players.map((p) => ({ ...p })),
      });
      return;
    }

    this.clays = [];
    this.shellsLeft = CLAYSHOOTING_CONSTANTS.SHELLS_PER_PULL;
    this.phase = 'pull_ready';
    this.phaseTimer = CLAYSHOOTING_CONSTANTS.PULL_READY_S;
    this.lastCallout = `${this.players[this.activePlayerIndex]!.name.toUpperCase()} — PULL!`;
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    // Gentle organic hand tremor ONLY (like Darts tremor, zero spread!)
    this.swayClock += dt;
    this.swayX =
      Math.sin(this.swayClock * 2.15) * 0.015 + Math.sin(this.swayClock * 4.75) * 0.008;
    this.swayY =
      Math.cos(this.swayClock * 1.85) * 0.012 + Math.sin(this.swayClock * 3.95) * 0.007;

    for (const k of ['left', 'right', 'center'] as const) {
      if (this.trapKickTimers[k] > 0) {
        this.trapKickTimers[k] = Math.max(0, this.trapKickTimers[k] - dt);
      }
    }

    if (this.phase === 'pull_ready') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.launchCurrentPull();
      }
      return;
    }

    if (this.phase === 'result') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.advanceTurn();
      }
      return;
    }

    if (this.phase !== 'flying') return;

    // 240Hz deterministic parabolic clay pigeon flight
    const fixedDt = 1 / 240;
    this.physicsAccum += dt;
    const active = this.players[this.activePlayerIndex]!;
    while (this.physicsAccum >= fixedDt) {
      this.physicsAccum -= fixedDt;
      for (const c of this.clays) {
        if (!c.alive) continue;
        c.vel.y -= CLAYSHOOTING_CONSTANTS.GRAVITY * fixedDt;
        c.pos.x += c.vel.x * fixedDt;
        c.pos.y += c.vel.y * fixedDt;
        c.pos.z += c.vel.z * fixedDt;
        c.spinRad += 18 * fixedDt;

        if (c.pos.y <= 0.22 || Math.abs(c.pos.x) > 17) {
          c.alive = false;
          c.missed = true;
          active.streak = 0;
          this.events.push({ type: 'CLAY_MISSED', trap: c.trap });
        }
      }
    }

    if (!this.clays.some((c) => c.alive)) {
      if (this.hitsInCurrentPull === 0) {
        this.lastCallout = 'AWAY!';
      }
      this.phase = 'result';
      this.phaseTimer = CLAYSHOOTING_CONSTANTS.RESULT_PAUSE_S;
    }
  }

  public getSnapshot(): ClayShootingSnapshot {
    const active = this.players[this.activePlayerIndex]!;
    const pullsThisRound = ROUND_PULLS[Math.min(ROUND_PULLS.length - 1, this.round - 1)]!.length;
    return {
      phase: this.phase,
      players: this.players.map((p) => ({ ...p })),
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active.playerId,
      round: this.round,
      maxRounds: CLAYSHOOTING_CONSTANTS.MAX_ROUNDS,
      pullInRound: this.pullInRound,
      pullsInRound: pullsThisRound,
      shellsLeft: this.shellsLeft,
      aimX: this.aimX,
      aimY: this.aimY,
      swayX: this.swayX,
      swayY: this.swayY,
      effectiveAimX: clamp(this.aimX + this.swayX, -1, 1),
      effectiveAimY: clamp(this.aimY + this.swayY, -1, 1),
      clays: this.clays.map((c) => ({ ...c, pos: { ...c.pos }, vel: { ...c.vel } })),
      trapKickTimers: { ...this.trapKickTimers },
      lastCallout: this.lastCallout,
      winnerPlayerId: this.winnerPlayerId,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): ClayShootingEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
