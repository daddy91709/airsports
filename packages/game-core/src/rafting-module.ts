import {
  type CharacterId,
  type RaftingStrokePayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type RaftingPhase = 'racing' | 'game_over';

export interface RaftingPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface RaftingConfig {
  players: RaftingPlayerConfig[];
  courseLengthM?: number;
  seed?: number;
}

export interface RaftingRock {
  id: number;
  x: number;
  z: number;
  radius: number;
}

export interface RaftingGate {
  id: number;
  x: number;
  z: number;
  halfGap: number;
}

export interface RaftingVortex {
  id: number;
  x: number;
  z: number;
  radius: number;
  spinDir: 1 | -1;
}

export interface RaftingRapid {
  id: number;
  x: number;
  z: number;
  width: number;
  length: number;
}

export interface RaftingBoatSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  roll: number;
  steerInput: number;
  /** Visual paddle animation: negative = left dip, positive = right dip, decays to 0. */
  paddleAnim: number;
  lastSide: 'left' | 'right' | null;
  rhythmCombo: number;
  gatesCleared: number;
  boostTimer: number;
  stunTimer: number;
  finished: boolean;
  finishTimeSec: number | null;
  rank: number;
}

export interface RaftingSnapshot {
  phase: RaftingPhase;
  elapsedSec: number;
  courseLengthM: number;
  boats: RaftingBoatSnapshot[];
  rocks: RaftingRock[];
  gates: RaftingGate[];
  vortices: RaftingVortex[];
  rapids: RaftingRapid[];
  lastCallout: string | null;
  isGameFinished: boolean;
  winnerPlayerId: string | null;
}

export type RaftingInput =
  | { type: 'STEER'; playerId: string; steer: number }
  | { type: 'STROKE'; playerId: string; stroke: RaftingStrokePayload }
  | { type: 'RESET_GAME'; players?: RaftingPlayerConfig[] };

export type RaftingEvent =
  | { type: 'PADDLE_STROKE'; playerIndex: number; side: 'left' | 'right'; rhythmBonus: boolean }
  | { type: 'GATE_CLEARED'; playerIndex: number; gatesCleared: number }
  | { type: 'ROCK_HIT'; playerIndex: number; x: number; z: number }
  | { type: 'VORTEX_DRAG'; playerIndex: number }
  | { type: 'RAPID_BOOST'; playerIndex: number }
  | { type: 'PLAYER_FINISHED'; playerIndex: number; rank: number; timeSec: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

export const RAFTING_COURSE_LENGTH = 360;
export const RAFTING_HALF_WIDTH = 6.6;

/** Shared deterministic alpine canyon river centerline curve (meters). */
export function raftingRiverCenterX(z: number): number {
  return Math.sin(z * 0.032) * 3.8 + Math.sin(z * 0.015 + 0.9) * 2.1;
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

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza', 'carrot', 'hotdog'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
const BOT_NAMES = ['River Bot', 'Rapids Bot', 'Canyon Bot'];
const MAX_RACE_SECONDS = 78;

/**
 * Simultaneous 1–4P River Kayak / Rafting Sprint SportModule.
 * Alternating left/right paddling strokes accelerate & steer kayaks through
 * water gates, rocks, whirlpool vortices, and whitewater rapid chutes.
 */
export class RaftingSportModule
  implements SportModule<RaftingConfig, RaftingInput, RaftingSnapshot, RaftingEvent>
{
  public readonly id = 'rafting';
  public readonly name = 'River Rafting';

  private phase: RaftingPhase = 'racing';
  private courseLengthM = RAFTING_COURSE_LENGTH;
  private elapsedSec = 0;
  private finishGraceTimer: number | null = null;
  private boats: RaftingBoatSnapshot[] = [];
  private rocks: RaftingRock[] = [];
  private gates: RaftingGate[] = [];
  private vortices: RaftingVortex[] = [];
  private rapids: RaftingRapid[] = [];
  private passedGates: Set<number>[] = [];
  private strokeCooldowns: number[] = [];
  private aiPaddleTimers: number[] = [];
  private vortexSfxCooldowns: number[] = [];
  private rockGhostTimers: Map<number, number>[] = [];
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private winnerPlayerId: string | null = null;
  private events: RaftingEvent[] = [];
  private seedCounter = 1337;

  public async init(config?: RaftingConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: RaftingConfig): void {
    this.phase = 'racing';
    this.courseLengthM = config?.courseLengthM ?? RAFTING_COURSE_LENGTH;
    this.elapsedSec = 0;
    this.finishGraceTimer = null;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.winnerPlayerId = null;
    this.events = [];

    const seed = config?.seed ?? this.seedCounter++;
    const rand = mulberry32(seed);

    const humans: RaftingPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players.slice(0, 4)
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    const usedChars = new Set<CharacterId>();
    const usedColors = new Set<ThemeColorId>();
    const roster: Array<RaftingPlayerConfig & { isAi: boolean }> = humans.map((p, i) => {
      const ch = p.characterId ?? DEFAULT_CHARS[i % DEFAULT_CHARS.length]!;
      const col = p.themeColor ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length]!;
      usedChars.add(ch);
      usedColors.add(col);
      return { ...p, characterId: ch, themeColor: col, isAi: false };
    });

    let botIdx = 0;
    while (roster.length < 4) {
      const ch = DEFAULT_CHARS.find((c) => !usedChars.has(c)) ?? 'tomato';
      const col = DEFAULT_COLORS.find((c) => !usedColors.has(c)) ?? 'amber';
      usedChars.add(ch);
      usedColors.add(col);
      roster.push({
        playerId: `ai_raft_${botIdx + 1}`,
        name: BOT_NAMES[botIdx % BOT_NAMES.length]!,
        characterId: ch,
        themeColor: col,
        isAi: true,
      });
      botIdx++;
    }

    const startCenterX = raftingRiverCenterX(0);
    // Camera sits behind boats at -Z looking toward +Z, so +X is screen-left and -X is screen-right.
    const startOffsets = [3.0, 1.0, -1.0, -3.0];
    this.boats = roster.map((p, i) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? 'pizza',
      themeColor: p.themeColor ?? 'sky',
      isAi: p.isAi,
      x: startCenterX + startOffsets[i]!,
      z: 0,
      vx: 0,
      vz: 4.5,
      yaw: 0,
      roll: 0,
      steerInput: 0,
      paddleAnim: 0,
      lastSide: null,
      rhythmCombo: 0,
      gatesCleared: 0,
      boostTimer: 0,
      stunTimer: 0,
      finished: false,
      finishTimeSec: null,
      rank: i + 1,
    }));

    this.passedGates = this.boats.map(() => new Set<number>());
    this.strokeCooldowns = this.boats.map(() => 0);
    this.aiPaddleTimers = this.boats.map((_, i) => 0.25 + i * 0.1);
    this.vortexSfxCooldowns = this.boats.map(() => 0);
    this.rockGhostTimers = this.boats.map(() => new Map<number, number>());

    // Deterministic slalom water gates
    this.gates = [];
    const gateCount = 10;
    for (let i = 0; i < gateCount; i++) {
      const z = 30 + i * ((this.courseLengthM - 54) / Math.max(1, gateCount - 1));
      const sideSign = i % 2 === 0 ? -1 : 1;
      const offset = sideSign * (1.2 + rand() * 2.1);
      this.gates.push({
        id: i + 1,
        x: raftingRiverCenterX(z) + offset,
        z,
        halfGap: 2.05,
      });
    }

    // Deterministic mossy river boulders (never blocking gate openings or pinching riverbanks)
    this.rocks = [];
    let rockId = 1;
    for (let i = 0; i < 18; i++) {
      const z = 26 + i * ((this.courseLengthM - 46) / 17) + (rand() - 0.5) * 4;
      const cx = raftingRiverCenterX(z);
      let rx = cx + (rand() - 0.5) * (RAFTING_HALF_WIDTH * 1.3);
      // Push rock clear of nearby gate centers
      for (const g of this.gates) {
        if (Math.abs(g.z - z) < 7.5 && Math.abs(g.x - rx) < g.halfGap + 1.5) {
          rx = g.x + (rx >= g.x ? 1 : -1) * (g.halfGap + 1.7);
        }
      }
      // Guarantee >= 1.7m navigable channel between every boulder and both riverbanks
      rx = clamp(rx, cx - (RAFTING_HALF_WIDTH - 2.35), cx + (RAFTING_HALF_WIDTH - 2.35));
      this.rocks.push({
        id: rockId++,
        x: rx,
        z,
        radius: 0.9 + rand() * 0.45,
      });
    }

    // Swirling whirlpool vortices
    this.vortices = [];
    for (let i = 0; i < 6; i++) {
      const z = 48 + i * ((this.courseLengthM - 85) / 5);
      const cx = raftingRiverCenterX(z);
      const offset = (i % 2 === 0 ? 1 : -1) * (1.8 + rand() * 1.8);
      this.vortices.push({
        id: i + 1,
        x: cx + offset,
        z,
        radius: 2.35,
        spinDir: i % 2 === 0 ? 1 : -1,
      });
    }

    // Whitewater rapid boost chutes
    this.rapids = [];
    for (let i = 0; i < 6; i++) {
      const z = 38 + i * ((this.courseLengthM - 70) / 5);
      const cx = raftingRiverCenterX(z);
      this.rapids.push({
        id: i + 1,
        x: cx + (rand() - 0.5) * 3.8,
        z,
        width: 2.8,
        length: 11.0,
      });
    }
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: { name?: string; characterId?: CharacterId; themeColor?: ThemeColorId },
  ): void {
    const b = this.boats.find((x) => x.playerId === playerId);
    if (!b) return;
    if (meta.name) b.name = meta.name;
    if (meta.characterId) b.characterId = meta.characterId;
    if (meta.themeColor) b.themeColor = meta.themeColor;
  }

  private setCallout(text: string, sec = 1.2): void {
    this.lastCallout = text;
    this.calloutTimer = sec;
  }

  private performStroke(idx: number, side: 'left' | 'right', power: number): void {
    const b = this.boats[idx];
    if (!b || b.finished || this.phase !== 'racing') return;
    if ((this.strokeCooldowns[idx] ?? 0) > 0) return;

    this.strokeCooldowns[idx] = 0.18;
    const p = clamp(power, 0.35, 1.0);
    const alternating = b.lastSide !== null && b.lastSide !== side;
    b.rhythmCombo = alternating ? Math.min(12, b.rhythmCombo + 1) : 1;
    b.lastSide = side;

    const rhythmBonus = alternating ? Math.min(1.5, 0.65 + b.rhythmCombo * 0.14) : 0;
    const forwardImpulse = 2.8 + p * 2.1 + rhythmBonus;
    // Camera looks toward +Z (screen-right = -X): left paddle pushes nose right (-X); right paddle pushes nose left (+X)
    const lateralImpulse = (side === 'left' ? -1 : 1) * (1.25 + p * 0.75);

    b.vz = Math.min(24.5, b.vz + forwardImpulse);
    b.vx = clamp(b.vx + lateralImpulse, -9.5, 9.5);
    b.paddleAnim = side === 'left' ? -1.0 : 1.0;
    b.roll = clamp(b.roll + (side === 'left' ? -0.14 : 0.14), -0.42, 0.42);

    this.events.push({
      type: 'PADDLE_STROKE',
      playerIndex: idx,
      side,
      rhythmBonus: alternating && b.rhythmCombo >= 3,
    });
  }

  public applyInput(input: RaftingInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.boats.filter((b) => !b.isAi) });
      return;
    }
    const idx = this.boats.findIndex((b) => b.playerId === input.playerId);
    if (idx < 0) return;
    const b = this.boats[idx]!;
    if (input.type === 'STEER') {
      b.steerInput = clamp(input.steer, -1, 1);
    } else if (input.type === 'STROKE') {
      this.performStroke(idx, input.stroke.side, input.stroke.power);
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (this.phase !== 'racing') return;

    this.elapsedSec += dt;
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.lastCallout = null;
    }

    const finishedBefore = this.boats.filter((b) => b.finished).length;

    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i]!;
      this.strokeCooldowns[i] = Math.max(0, (this.strokeCooldowns[i] ?? 0) - dt);
      this.vortexSfxCooldowns[i] = Math.max(0, (this.vortexSfxCooldowns[i] ?? 0) - dt);
      b.boostTimer = Math.max(0, b.boostTimer - dt);
      b.stunTimer = Math.max(0, b.stunTimer - dt);
      const ghostMap = this.rockGhostTimers[i]!;
      for (const [rid, rem] of ghostMap) {
        const next = rem - dt;
        if (next <= 0) ghostMap.delete(rid);
        else ghostMap.set(rid, next);
      }

      // Decay paddle animation smoothly
      if (Math.abs(b.paddleAnim) > 0.01) {
        b.paddleAnim *= Math.max(0, 1 - dt * 6.5);
      } else {
        b.paddleAnim = 0;
      }

      if (b.finished) {
        b.vz *= Math.max(0, 1 - dt * 2.2);
        b.vx *= Math.max(0, 1 - dt * 3.0);
        b.z += b.vz * dt;
        b.x += b.vx * dt;
        continue;
      }

      // Smart AI kayakers paddle rhythmically and steer toward upcoming gates & around boulders
      if (b.isAi) {
        const nextGate = this.gates.find((g) => g.z > b.z + 2 && g.z < b.z + 32);
        let targetX = nextGate ? nextGate.x : raftingRiverCenterX(b.z + 10);
        for (const rock of this.rocks) {
          const dz = rock.z - b.z;
          if (dz > 0.5 && dz < 11 && Math.abs(rock.x - targetX) < rock.radius + 1.45) {
            targetX += rock.x >= targetX ? -2.3 : 2.3;
          }
        }
        const dx = targetX - b.x;
        // +steerInput = steer screen-right (-X), so negate dx
        b.steerInput = clamp(-dx * 0.35, -0.85, 0.85);
        this.aiPaddleTimers[i] = (this.aiPaddleTimers[i] ?? 0.3) - dt;
        if (this.aiPaddleTimers[i]! <= 0) {
          // Slightly varied skill so human players have fun neck-and-neck races
          this.aiPaddleTimers[i] = 0.36 + (i % 3) * 0.045;
          let side: 'left' | 'right';
          if (dx < -1.2) side = 'left'; // target is screen-right (-X): left paddle pushes bow -X
          else if (dx > 1.2) side = 'right'; // target is screen-left (+X): right paddle pushes bow +X
          else side = b.lastSide === 'left' ? 'right' : 'left';
          this.performStroke(i, side, 0.72 + (i % 2) * 0.1);
        }
      }

      // Natural river current pulls downstream + gentle alignment with river bends
      const riverCenter = raftingRiverCenterX(b.z);
      const nextCenter = raftingRiverCenterX(b.z + 2.5);
      const riverTangentX = (nextCenter - riverCenter) / 2.5;
      const baseCurrent = 7.4 + (b.boostTimer > 0 ? 5.2 : 0);

      // Lean steering (+steerInput -> screen-right = -X) + river bend current (retain 40% during stun)
      const steerForce = (b.stunTimer > 0 ? 0.4 : 1.0) * -b.steerInput * 10.5;
      b.vx += (steerForce + riverTangentX * 3.8) * dt;

      // Rapid boost chutes
      for (const rapid of this.rapids) {
        if (
          Math.abs(b.z - rapid.z) <= rapid.length * 0.5 &&
          Math.abs(b.x - rapid.x) <= rapid.width * 0.55
        ) {
          b.vz = Math.min(24.5, b.vz + 12.5 * dt);
          if (b.boostTimer <= 0.1) {
            b.boostTimer = 0.65;
            this.events.push({ type: 'RAPID_BOOST', playerIndex: i });
          }
        }
      }

      // Swirling vortices pull & slow kayaks
      for (const v of this.vortices) {
        const dx = v.x - b.x;
        const dz = v.z - b.z;
        const dist = Math.hypot(dx, dz);
        if (dist < v.radius && dist > 0.05) {
          const pull = (1 - dist / v.radius) * 10.5;
          b.vx += ((dx / dist) * pull + (-dz / dist) * v.spinDir * pull * 0.55) * dt;
          b.vz = Math.max(4.0, b.vz - pull * 0.45 * dt);
          if ((this.vortexSfxCooldowns[i] ?? 0) <= 0) {
            this.vortexSfxCooldowns[i] = 1.1;
            this.events.push({ type: 'VORTEX_DRAG', playerIndex: i });
          }
        }
      }

      // Hydrodynamic drag pulls vz smoothly toward current speed
      b.vz += (baseCurrent - b.vz) * Math.min(1, dt * 1.35);
      b.vx *= Math.max(0, 1 - dt * 2.4);

      b.x += b.vx * dt;
      b.z += b.vz * dt;

      // River canyon bank collision
      const curCenter = raftingRiverCenterX(b.z);
      const minX = curCenter - RAFTING_HALF_WIDTH + 0.65;
      const maxX = curCenter + RAFTING_HALF_WIDTH - 0.65;
      if (b.x < minX) {
        b.x = minX;
        b.vx = Math.abs(b.vx) * 0.45 + 1.2;
      } else if (b.x > maxX) {
        b.x = maxX;
        b.vx = -Math.abs(b.vx) * 0.45 - 1.2;
      }

      // Boulder collisions (with anti-trap center deflection & temporary ghost-through pass)
      for (const rock of this.rocks) {
        if ((ghostMap.get(rock.id) ?? 0) > 0) continue;
        const dx = b.x - rock.x;
        const dz = b.z - rock.z;
        const minDist = rock.radius + 0.62;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const pushIntoBank =
            (rock.x > curCenter + 2.0 && nx > 0) || (rock.x < curCenter - 2.0 && nx < 0);
          const deflectX =
            Math.abs(nx) < 0.35 || pushIntoBank
              ? rock.x >= curCenter
                ? -1
                : 1
              : Math.sign(nx);
          b.x = clamp(rock.x + deflectX * (minDist + 0.08), minX, maxX);
          if (nz > 0) b.z = rock.z + nz * (minDist + 0.05);
          b.vx = deflectX * Math.max(4.6, Math.abs(nx) * 5.2);
          b.vz = Math.max(4.5, b.vz * 0.58);
          b.rhythmCombo = 0;
          b.stunTimer = 0.35;
          ghostMap.set(rock.id, 1.35);
          this.events.push({ type: 'ROCK_HIT', playerIndex: i, x: b.x, z: b.z });
          if (!b.isAi) this.setCallout('ROCK BUMP!', 0.85);
        }
      }

      // Slalom gate checks
      const passed = this.passedGates[i]!;
      for (const gate of this.gates) {
        if (passed.has(gate.id)) continue;
        if (b.z >= gate.z - 0.6 && b.z <= gate.z + 1.4 && Math.abs(b.x - gate.x) <= gate.halfGap) {
          passed.add(gate.id);
          b.gatesCleared += 1;
          b.boostTimer = Math.max(b.boostTimer, 1.35);
          b.vz = Math.min(24.5, b.vz + 4.4);
          this.events.push({ type: 'GATE_CLEARED', playerIndex: i, gatesCleared: b.gatesCleared });
          if (!b.isAi) this.setCallout('GATE BOOST!', 0.95);
        }
      }

      // Heading & roll visuals
      const targetYaw = clamp(Math.atan2(b.vx, Math.max(3.5, b.vz)), -0.65, 0.65);
      b.yaw += (targetYaw - b.yaw) * Math.min(1, dt * 8);
      b.roll += (-b.vx * 0.04 - b.roll) * Math.min(1, dt * 6);

      // Finish line check
      if (b.z >= this.courseLengthM) {
        b.finished = true;
        b.finishTimeSec = Number(this.elapsedSec.toFixed(2));
        const rankNow = this.boats.filter((o) => o.finished).length;
        b.rank = rankNow;
        this.events.push({
          type: 'PLAYER_FINISHED',
          playerIndex: i,
          rank: rankNow,
          timeSec: b.finishTimeSec,
        });
        if (rankNow === 1) {
          this.winnerPlayerId = b.playerId;
          this.setCallout(`${b.name.toUpperCase()} WINS!`, 2.0);
        }
      }
    }

    // Soft boat-to-boat separation so kayaks bump side-by-side cleanly
    for (let i = 0; i < this.boats.length; i++) {
      for (let j = i + 1; j < this.boats.length; j++) {
        const a = this.boats[i]!;
        const b = this.boats[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minSep = 1.25;
        if (dist < minSep && dist > 0.001) {
          const push = (minSep - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x -= nx * push;
          a.z -= nz * push * 0.35;
          b.x += nx * push;
          b.z += nz * push * 0.35;
        }
      }
    }

    // Update live rankings
    const ordered = [...this.boats].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeSec ?? 999) - (b.finishTimeSec ?? 999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.z - a.z;
    });
    ordered.forEach((boat, idx) => {
      boat.rank = idx + 1;
    });

    // End race once all human players finish, or 4.5s after 1st place crosses, or safety timeout
    const finishedNow = this.boats.filter((b) => b.finished).length;
    if (finishedBefore === 0 && finishedNow > 0) {
      this.finishGraceTimer = 4.5;
    }
    if (this.finishGraceTimer !== null) {
      this.finishGraceTimer -= dt;
    }
    const allHumansFinished = this.boats.filter((b) => !b.isAi).every((b) => b.finished);
    if (
      allHumansFinished ||
      finishedNow === this.boats.length ||
      (this.finishGraceTimer !== null && this.finishGraceTimer <= 0) ||
      this.elapsedSec >= MAX_RACE_SECONDS
    ) {
      this.phase = 'game_over';
      this.winnerPlayerId = ordered[0]?.playerId ?? null;
      this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
    }
  }

  public getSnapshot(): RaftingSnapshot {
    return {
      phase: this.phase,
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      courseLengthM: this.courseLengthM,
      boats: this.boats.map((b) => ({ ...b })),
      rocks: this.rocks,
      gates: this.gates,
      vortices: this.vortices,
      rapids: this.rapids,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
      winnerPlayerId: this.winnerPlayerId,
    };
  }

  public drainEvents(): RaftingEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
