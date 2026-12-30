import {
  type CharacterId,
  type CornholeTossPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type CornholePhase = 'aiming' | 'flying' | 'scoring' | 'game_over';

export interface CornholePlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface CornholeConfig {
  players: CornholePlayerConfig[];
  rounds?: number;
}

export interface CornholeBagState {
  id: number;
  playerId: string;
  playerIndex: number;
  themeColor: ThemeColorId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotZ: number;
  state: 'flying' | 'board' | 'ground' | 'hole';
  scoredPts: number;
}

export interface CornholePlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  roundScore: number;
  totalScore: number;
  cornholes: number;
  bagsRemaining: number;
}

export interface CornholeSnapshot {
  phase: CornholePhase;
  round: number;
  maxRounds: number;
  activePlayerIndex: number;
  activePlayerId: string;
  aimAngleRad: number;
  lateralOffset: number;
  powerPreview: number;
  reticleX: number;
  reticleZ: number;
  spreadRadius: number;
  players: CornholePlayerSnapshot[];
  bags: CornholeBagState[];
  activeBagId: number | null;
  lastCallout: string | null;
  isGameFinished: boolean;
  winnerPlayerId: string | null;
}

export type CornholeInput =
  | { type: 'AIM_UPDATE'; aimAngleRad: number; lateralOffset: number; powerPreview?: number }
  | { type: 'CORNHOLE_TOSS'; toss: CornholeTossPayload }
  | { type: 'RESET_GAME'; players?: CornholePlayerConfig[] };

export type CornholeEvent =
  | { type: 'BAG_TOSSED'; bagId: number; playerId: string }
  | { type: 'BAG_BOARD_HIT'; speed: number }
  | { type: 'BAG_HOLE_SINK'; bagId: number; playerId: string }
  | { type: 'BAG_GROUND'; bagId: number }
  | { type: 'ROUND_COMPLETE'; round: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

// Board placement constants (shared with CornholeScene.ts)
export const CORNHOLE_BOARD = {
  centerX: 0,
  centerZ: -5.8,
  width: 0.96,
  length: 1.72,
  tiltRad: (13.5 * Math.PI) / 180,
  frontY: 0.10,
  holeOffsetZ: -0.46, // toward raised back edge of board
  holeRadius: 0.12,
  bagRadius: 0.088,
  bagsPerRound: 4,
  gravity: -9.81,
} as const;

export function getCornholeBoardSurfaceY(z: number): number {
  const dz = z - (CORNHOLE_BOARD.centerZ + CORNHOLE_BOARD.length / 2);
  return CORNHOLE_BOARD.frontY + Math.max(0, -dz) * Math.tan(CORNHOLE_BOARD.tiltRad);
}

/**
 * Headless deterministic Cornhole SportModule (zero Rapier WASM required).
 * Simulates parabolic flight, sloped wood board bounce/slide, hole capture, and bag-bag push collisions.
 */
export class CornholeSportModule
  implements SportModule<CornholeConfig, CornholeInput, CornholeSnapshot, CornholeEvent>
{
  public readonly id = 'cornhole';
  public readonly name = 'Cornhole';

  private players: CornholePlayerSnapshot[] = [];
  private bags: CornholeBagState[] = [];
  private phase: CornholePhase = 'aiming';
  private round = 1;
  private maxRounds = 3;
  private activePlayerIndex = 0;
  private aimAngleRad = 0;
  private lateralOffset = 0;
  private powerPreview = 0;
  private aimClock = 0;
  private swayX = 0;
  private swayZ = 0;
  private throwNonce = 0;
  private sunkThisThrow = 0;
  private activeBagId: number | null = null;
  private nextBagId = 1;
  private settleTimer = 0;
  private scoringTimer = 0;
  private lastCallout: string | null = null;
  private winnerPlayerId: string | null = null;
  private events: CornholeEvent[] = [];

  public async init(config?: CornholeConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: CornholeConfig): void {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    const list: CornholePlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.maxRounds = config?.rounds ?? 3;
    this.players = list.map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[idx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[idx % defaultColors.length]!,
      roundScore: 0,
      totalScore: 0,
      cornholes: 0,
      bagsRemaining: CORNHOLE_BOARD.bagsPerRound,
    }));
    this.bags = [];
    this.phase = 'aiming';
    this.round = 1;
    this.activePlayerIndex = 0;
    this.aimAngleRad = 0;
    this.lateralOffset = 0;
    this.powerPreview = 0;
    this.aimClock = 0;
    this.swayX = 0;
    this.swayZ = 0;
    this.throwNonce = 0;
    this.sunkThisThrow = 0;
    this.activeBagId = null;
    this.nextBagId = 1;
    this.settleTimer = 0;
    this.scoringTimer = 0;
    this.lastCallout = null;
    this.winnerPlayerId = null;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<CornholePlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  public applyInput(input: CornholeInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.players, rounds: this.maxRounds });
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      this.aimAngleRad = clamp(input.aimAngleRad, -0.36, 0.36);
      this.lateralOffset = clamp(input.lateralOffset, -0.35, 0.35);
      if (input.powerPreview !== undefined) {
        this.powerPreview = clamp(input.powerPreview, 0, 1);
      }
      return;
    }
    if (input.type === 'CORNHOLE_TOSS' && this.phase === 'aiming') {
      const active = this.players[this.activePlayerIndex];
      if (!active || active.bagsRemaining <= 0) return;

      const t = input.toss;
      const power = clamp(t.power, 0.25, 1.0);
      const loft = clamp(t.loft, 0.25, 0.95);
      const aim = clamp(t.aimAngleRad, -0.36, 0.36);
      const lat = clamp(t.lateralOffset, -0.35, 0.35);

      // Realistic wider ballistic range: p~0.35 falls short, p~0.50 lands board, p~0.62 sinks hole, p~0.88 overshoots!
      let speedZ = -(3.0 + power * 6.4);
      const speedY = 2.0 + loft * 2.4 + power * 0.5;
      let speedX = Math.sin(aim) * Math.abs(speedZ);

      // Apply live tremor + spread scatter on real gameplay tosses (IMU / touch); keep keyboard exact for tests!
      if (t.source !== 'keyboard') {
        const spreadR = this.getSpreadRadius();
        const seed1 =
          Math.sin(++this.throwNonce * 12.9898 + t.clientTimestampMs * 0.017 + this.aimClock * 7.13) *
          43758.5453;
        const seed2 =
          Math.sin(this.throwNonce * 78.233 + t.clientTimestampMs * 0.031 + this.aimClock * 11.37) *
          24634.6345;
        const u1 = seed1 - Math.floor(seed1);
        const u2 = seed2 - Math.floor(seed2);
        const ang = u1 * Math.PI * 2;
        const rad = Math.pow(u2, 0.72) * spreadR;
        const offX = this.swayX + Math.cos(ang) * rad;
        const offZ = this.swayZ + Math.sin(ang) * rad;
        const estFlightT = 0.88;
        speedX += offX / estFlightT;
        speedZ += offZ / estFlightT;
      }

      const bag: CornholeBagState = {
        id: this.nextBagId++,
        playerId: active.playerId,
        playerIndex: this.activePlayerIndex,
        themeColor: active.themeColor,
        x: lat,
        y: 0.92,
        z: 0.0,
        vx: speedX,
        vy: speedY,
        vz: speedZ,
        rotX: 0,
        rotZ: 0,
        state: 'flying',
        scoredPts: 0,
      };
      active.bagsRemaining -= 1;
      this.bags.push(bag);
      this.activeBagId = bag.id;
      this.sunkThisThrow = 0;
      this.phase = 'flying';
      this.settleTimer = 0;
      this.lastCallout = null;
      this.events.push({ type: 'BAG_TOSSED', bagId: bag.id, playerId: active.playerId });
    }
  }

  private getSpreadRadius(): number {
    return this.powerPreview > 0.05 ? 0.14 : 0.19;
  }

  private updateAimSway(): void {
    const amp = this.powerPreview > 0.05 ? 0.055 : 0.085;
    const t = this.aimClock;
    this.swayX =
      (Math.sin(t * 2.3 + 0.4) * 0.52 +
        Math.sin(t * 5.7 + 1.6) * 0.30 +
        Math.sin(t * 10.9 + 0.2) * 0.18) *
      amp;
    this.swayZ =
      (Math.cos(t * 2.0 + 1.1) * 0.52 +
        Math.sin(t * 5.1 + 2.5) * 0.30 +
        Math.cos(t * 10.3 + 1.3) * 0.18) *
      amp;
  }

  private sinkBag(bag: CornholeBagState, holeX: number, holeZ: number): void {
    bag.state = 'hole';
    bag.scoredPts = 3;
    bag.vx = 0;
    bag.vy = -1.2;
    bag.vz = 0;
    bag.x = holeX;
    bag.z = holeZ;
    const owner = this.players[bag.playerIndex];
    if (owner) owner.cornholes += 1;
    this.sunkThisThrow += 1;
    this.lastCallout =
      this.sunkThisThrow >= 3
        ? 'TRIPLE CORNHOLE!'
        : this.sunkThisThrow === 2
          ? 'DOUBLE CORNHOLE!'
          : 'CORNHOLE!';
    this.events.push({ type: 'BAG_HOLE_SINK', bagId: bag.id, playerId: bag.playerId });
  }

  public step(dt: number): void {
    const clamped = Math.min(0.05, Math.max(0.001, dt));
    if (this.phase === 'aiming') {
      this.aimClock += clamped;
      this.updateAimSway();
      return;
    }
    if (this.phase === 'scoring') {
      this.scoringTimer -= clamped;
      if (this.scoringTimer <= 0) {
        if (this.round >= this.maxRounds) {
          this.phase = 'game_over';
          let best = this.players[0] ?? null;
          for (const p of this.players) {
            if (best && p.totalScore > best.totalScore) best = p;
          }
          this.winnerPlayerId = best?.playerId ?? null;
          this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
        } else {
          this.round += 1;
          this.bags = [];
          for (const p of this.players) {
            p.bagsRemaining = CORNHOLE_BOARD.bagsPerRound;
            p.roundScore = 0;
          }
          this.activePlayerIndex = (this.round - 1) % this.players.length;
          this.phase = 'aiming';
          this.lastCallout = null;
        }
      }
      return;
    }

    if (this.phase !== 'flying') return;

    const subSteps = 4;
    const h = clamped / subSteps;
    const holeX = CORNHOLE_BOARD.centerX;
    const holeZ = CORNHOLE_BOARD.centerZ + CORNHOLE_BOARD.holeOffsetZ;
    const halfW = CORNHOLE_BOARD.width / 2;
    const halfL = CORNHOLE_BOARD.length / 2;

    for (let s = 0; s < subSteps; s++) {
      for (const bag of this.bags) {
        if (bag.state === 'hole') {
          bag.y = Math.max(-0.25, bag.y - 1.5 * h);
          continue;
        }

        if (bag.state === 'flying') {
          bag.vy += CORNHOLE_BOARD.gravity * h;
          bag.x += bag.vx * h;
          bag.y += bag.vy * h;
          bag.z += bag.vz * h;
          bag.rotX += 5.2 * h;
          bag.rotZ += bag.vx * 1.4 * h;

          const overBoard =
            Math.abs(bag.x - CORNHOLE_BOARD.centerX) <= halfW &&
            Math.abs(bag.z - CORNHOLE_BOARD.centerZ) <= halfL;

          if (overBoard) {
            const surfY = getCornholeBoardSurfaceY(bag.z) + CORNHOLE_BOARD.bagRadius * 0.35;
            if (bag.y <= surfY) {
              const distHole = Math.hypot(bag.x - holeX, bag.z - holeZ);
              const horizSpeed = Math.hypot(bag.vx, bag.vz);
              if (distHole <= CORNHOLE_BOARD.holeRadius * 0.92 && horizSpeed < 8.4) {
                this.sinkBag(bag, holeX, holeZ);
              } else {
                // Heavy beanbag plop: sticks well with controlled short slide
                const impactSpeed = Math.abs(bag.vy);
                bag.y = surfY;
                bag.vy = 0;
                bag.vx *= 0.34;
                bag.vz *= 0.44;
                bag.state = 'board';
                this.events.push({ type: 'BAG_BOARD_HIT', speed: impactSpeed });
              }
            }
          } else if (bag.y <= 0.03) {
            bag.y = 0.03;
            bag.vy = 0;
            bag.vx *= 0.3;
            bag.vz *= 0.3;
            bag.state = 'ground';
            this.events.push({ type: 'BAG_GROUND', bagId: bag.id });
          }
        } else if (bag.state === 'board') {
          // Heavy high-grip cloth friction so bags stay put & pile up in front of the hole!
          const damp = Math.exp(-7.2 * h);
          bag.vx *= damp;
          bag.vz *= damp;
          const speed = Math.hypot(bag.vx, bag.vz);
          const distHole = Math.hypot(bag.x - holeX, bag.z - holeZ);

          // Rim / lip funnel: bags nudged onto the hole edge tip realistically inward
          if (distHole > 0.001 && distHole <= CORNHOLE_BOARD.holeRadius * 1.28 && speed < 1.8) {
            const nx = (holeX - bag.x) / distHole;
            const nz = (holeZ - bag.z) / distHole;
            bag.vx += nx * 1.9 * h;
            bag.vz += nz * 1.9 * h;
          } else if (speed < 0.12) {
            bag.vx = 0;
            bag.vz = 0;
          }

          bag.x += bag.vx * h;
          bag.z += bag.vz * h;
          bag.rotX *= damp;
          bag.rotZ *= damp;

          const newDistHole = Math.hypot(bag.x - holeX, bag.z - holeZ);
          if (newDistHole <= CORNHOLE_BOARD.holeRadius * 0.90) {
            this.sinkBag(bag, holeX, holeZ);
          } else if (
            Math.abs(bag.x - CORNHOLE_BOARD.centerX) > halfW + 0.05 ||
            Math.abs(bag.z - CORNHOLE_BOARD.centerZ) > halfL + 0.05
          ) {
            bag.state = 'flying';
          } else {
            bag.y = getCornholeBoardSurfaceY(bag.z) + CORNHOLE_BOARD.bagRadius * 0.35;
          }
        } else if (bag.state === 'ground') {
          const damp = Math.exp(-7.5 * h);
          bag.vx *= damp;
          bag.vz *= damp;
          bag.x += bag.vx * h;
          bag.z += bag.vz * h;
          bag.rotX *= damp;
          bag.rotZ *= damp;
        }
      }

      // Heavy multi-bag push collisions (2 passes so A -> B -> C -> hole stacks cascade cleanly!)
      const minDist = CORNHOLE_BOARD.bagRadius * 2.1;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < this.bags.length; i++) {
          const a = this.bags[i]!;
          if (a.state === 'hole' || a.state === 'flying') continue;
          for (let j = i + 1; j < this.bags.length; j++) {
            const b = this.bags[j]!;
            if (b.state !== a.state) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.0001 && d < minDist) {
              const nx = dx / d;
              const nz = dz / d;
              const overlap = (minDist - d) * 0.5;
              a.x -= nx * overlap;
              a.z -= nz * overlap;
              b.x += nx * overlap;
              b.z += nz * overlap;

              const rvx = b.vx - a.vx;
              const rvz = b.vz - a.vz;
              const relNorm = rvx * nx + rvz * nz;
              if (relNorm < 0) {
                const imp = -relNorm * 0.88;
                const speedA = Math.hypot(a.vx, a.vz);
                const speedB = Math.hypot(b.vx, b.vz);
                // Heavy plow follow-through: faster incoming bag shoves resting bags strongly forward!
                if (speedA >= speedB) {
                  a.vx -= imp * 0.55 * nx;
                  a.vz -= imp * 0.55 * nz;
                  b.vx += imp * 1.05 * nx;
                  b.vz += imp * 1.05 * nz;
                } else {
                  a.vx -= imp * 1.05 * nx;
                  a.vz -= imp * 1.05 * nz;
                  b.vx += imp * 0.55 * nx;
                  b.vz += imp * 0.55 * nz;
                }
              }
            }
          }
        }
      }
    }

    // Check if all bags have settled
    const anyMoving = this.bags.some(
      (b) =>
        b.state === 'flying' ||
        (b.state !== 'hole' && Math.hypot(b.vx, b.vz) > 0.08),
    );
    if (!anyMoving) {
      this.settleTimer += clamped;
    } else {
      this.settleTimer = 0;
    }

    if (this.settleTimer >= 0.72) {
      this.finishTurn();
    }
  }

  private finishTurn(): void {
    this.activeBagId = null;
    // Update live round scores preview
    for (const p of this.players) p.roundScore = 0;
    for (const b of this.bags) {
      const p = this.players[b.playerIndex];
      if (!p) continue;
      if (b.state === 'hole') {
        b.scoredPts = 3;
        p.roundScore += 3;
      } else if (b.state === 'board') {
        b.scoredPts = 1;
        p.roundScore += 1;
      } else {
        b.scoredPts = 0;
      }
    }

    const anyBagsLeft = this.players.some((p) => p.bagsRemaining > 0);
    if (!anyBagsLeft) {
      // Score round: cancellation in 2P, cumulative in 1P/3P/4P
      if (this.players.length === 2) {
        const diff = this.players[0]!.roundScore - this.players[1]!.roundScore;
        if (diff > 0) this.players[0]!.totalScore += diff;
        else if (diff < 0) this.players[1]!.totalScore += -diff;
      } else {
        for (const p of this.players) {
          p.totalScore += p.roundScore;
        }
      }
      this.events.push({ type: 'ROUND_COMPLETE', round: this.round });
      this.phase = 'scoring';
      this.scoringTimer = 1.8;
      return;
    }

    // Advance to next player who still has bags remaining
    for (let step = 1; step <= this.players.length; step++) {
      const next = (this.activePlayerIndex + step) % this.players.length;
      if (this.players[next]!.bagsRemaining > 0) {
        this.activePlayerIndex = next;
        break;
      }
    }
    this.phase = 'aiming';
    this.powerPreview = 0;
  }

  public getSnapshot(): CornholeSnapshot {
    const active = this.players[this.activePlayerIndex];
    const baseX = clamp(
      this.lateralOffset + Math.sin(this.aimAngleRad) * Math.abs(CORNHOLE_BOARD.centerZ),
      -0.58,
      0.58,
    );
    const baseZ = CORNHOLE_BOARD.centerZ + 0.12 - this.powerPreview * 0.58;
    return {
      phase: this.phase,
      round: this.round,
      maxRounds: this.maxRounds,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? 'p1',
      aimAngleRad: this.aimAngleRad,
      lateralOffset: this.lateralOffset,
      powerPreview: this.powerPreview,
      reticleX: baseX + this.swayX,
      reticleZ: baseZ + this.swayZ,
      spreadRadius: this.getSpreadRadius(),
      players: this.players.map((p) => ({ ...p })),
      bags: this.bags.map((b) => ({ ...b })),
      activeBagId: this.activeBagId,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
      winnerPlayerId: this.winnerPlayerId,
    };
  }

  public drainEvents(): CornholeEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    // Pure JS module — nothing to free
  }
}
