import {
  type CharacterId,
  type JetSkiActionPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type JetSkiPhase = 'racing' | 'game_over';

export interface JetSkiPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface JetSkiConfig {
  players: JetSkiPlayerConfig[];
  courseLengthM?: number;
  seed?: number;
}

export interface JetSkiBuoyGate {
  id: number;
  x: number;
  z: number;
  halfGap: number;
  color: 'red' | 'green';
}

export interface JetSkiRamp {
  id: number;
  x: number;
  z: number;
  width: number;
  length: number;
}

export interface JetSkiRiderSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  steerInput: number;
  throttleInput: number;
  airborne: boolean;
  trickActive: boolean;
  trickSpin: number;
  boostGauge: number; // 0..100
  boostTimer: number;
  gatesCleared: number;
  jumpsLanded: number;
  score: number;
  finished: boolean;
  finishTimeSec: number | null;
  rank: number;
}

export interface JetSkiSnapshot {
  phase: JetSkiPhase;
  elapsedSec: number;
  courseLengthM: number;
  riders: JetSkiRiderSnapshot[];
  gates: JetSkiBuoyGate[];
  ramps: JetSkiRamp[];
  lastCallout: string | null;
  isGameFinished: boolean;
  winnerPlayerId: string | null;
}

export type JetSkiInput =
  | { type: 'STEER'; playerId: string; steer: number; throttle?: number }
  | { type: 'ACTION'; playerId: string; action: JetSkiActionPayload }
  | { type: 'RESET_GAME'; players?: JetSkiPlayerConfig[] };

export type JetSkiEvent =
  | { type: 'BUOY_GATE'; playerIndex: number; gatesCleared: number }
  | { type: 'WAVE_JUMP'; playerIndex: number; trick: boolean; x: number; z: number }
  | { type: 'WAVE_LAND_BOOST'; playerIndex: number; trick: boolean }
  | { type: 'TURBO_BOOST'; playerIndex: number }
  | { type: 'PLAYER_FINISHED'; playerIndex: number; rank: number; timeSec: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

export const JETSKI_COURSE_LENGTH = 840;
export const JETSKI_HALF_WIDTH = 9.2;

/** Shared rolling tropical bay swell height function (meters). */
export function jetskiWaveHeight(x: number, z: number, timeSec: number): number {
  return (
    Math.sin(z * 0.19 - timeSec * 2.4 + x * 0.08) * 0.34 +
    Math.cos(z * 0.095 - timeSec * 1.5 - x * 0.12) * 0.18
  );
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

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza', 'fries', 'soda'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
const BOT_NAMES = ['Wave Bot', 'Reef Bot', 'Lagoon Bot'];
const MAX_RACE_SECONDS = 110;

/**
 * Simultaneous 1–4P Jet Ski / Wave Runner tropical slalom SportModule.
 * Tilt to carve buoy gates across rolling bay swells and flick upward on wave crests/ramps for tricks & boost!
 */
export class JetSkiSportModule
  implements SportModule<JetSkiConfig, JetSkiInput, JetSkiSnapshot, JetSkiEvent>
{
  public readonly id = 'jetski';
  public readonly name = 'Jet Ski';

  private phase: JetSkiPhase = 'racing';
  private courseLengthM = JETSKI_COURSE_LENGTH;
  private elapsedSec = 0;
  private finishGraceTimer: number | null = null;
  private riders: JetSkiRiderSnapshot[] = [];
  private gates: JetSkiBuoyGate[] = [];
  private ramps: JetSkiRamp[] = [];
  private passedGates: Set<number>[] = [];
  private hitRamps: Set<number>[] = [];
  private jumpCooldowns: number[] = [];
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private winnerPlayerId: string | null = null;
  private events: JetSkiEvent[] = [];
  private seedCounter = 4242;

  public async init(config?: JetSkiConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: JetSkiConfig): void {
    this.phase = 'racing';
    this.courseLengthM = config?.courseLengthM ?? JETSKI_COURSE_LENGTH;
    this.elapsedSec = 0;
    this.finishGraceTimer = null;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.winnerPlayerId = null;
    this.events = [];

    const rand = mulberry32(config?.seed ?? this.seedCounter++);

    const humans: JetSkiPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players.slice(0, 4)
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    const usedChars = new Set<CharacterId>();
    const usedColors = new Set<ThemeColorId>();
    const roster: Array<JetSkiPlayerConfig & { isAi: boolean }> = humans.map((p, i) => {
      const ch = p.characterId ?? DEFAULT_CHARS[i % DEFAULT_CHARS.length]!;
      const col = p.themeColor ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length]!;
      usedChars.add(ch);
      usedColors.add(col);
      return { ...p, characterId: ch, themeColor: col, isAi: false };
    });

    let botIdx = 0;
    while (roster.length < 4) {
      const ch = DEFAULT_CHARS.find((c) => !usedChars.has(c)) ?? 'soda';
      const col = DEFAULT_COLORS.find((c) => !usedColors.has(c)) ?? 'amber';
      usedChars.add(ch);
      usedColors.add(col);
      roster.push({
        playerId: `ai_jetski_${botIdx + 1}`,
        name: BOT_NAMES[botIdx % BOT_NAMES.length]!,
        characterId: ch,
        themeColor: col,
        isAi: true,
      });
      botIdx++;
    }

    // Camera sits behind riders at -Z looking toward +Z, so +X is screen-left and -X is screen-right.
    const startXs = [3.9, 1.3, -1.3, -3.9];
    this.riders = roster.map((p, i) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? 'pizza',
      themeColor: p.themeColor ?? 'sky',
      isAi: p.isAi,
      x: startXs[i]!,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 12,
      yaw: 0,
      pitch: 0,
      roll: 0,
      steerInput: 0,
      throttleInput: 0.9,
      airborne: false,
      trickActive: false,
      trickSpin: 0,
      boostGauge: 45,
      boostTimer: 0,
      gatesCleared: 0,
      jumpsLanded: 0,
      score: 0,
      finished: false,
      finishTimeSec: null,
      rank: i + 1,
    }));

    this.passedGates = this.riders.map(() => new Set<number>());
    this.hitRamps = this.riders.map(() => new Set<number>());
    this.jumpCooldowns = this.riders.map(() => 0);

    // Proportional slalom buoy gates alternating gently across the bay (24 on 840m)
    this.gates = [];
    const gateCount = Math.max(10, Math.round(this.courseLengthM / 35));
    for (let i = 0; i < gateCount; i++) {
      const z = 32 + i * ((this.courseLengthM - 62) / Math.max(1, gateCount - 1));
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (2.0 + rand() * 3.2);
      this.gates.push({
        id: i + 1,
        x,
        z,
        halfGap: 2.45,
        color: i % 2 === 0 ? 'red' : 'green',
      });
    }

    // Proportional floating wave jump ramps placed between buoy gates (15 on 840m)
    this.ramps = [];
    const rampCount = Math.max(6, Math.round(this.courseLengthM / 55));
    for (let i = 0; i < rampCount; i++) {
      const z = 48 + i * ((this.courseLengthM - 90) / Math.max(1, rampCount - 1));
      const x = (rand() - 0.5) * 9.5;
      this.ramps.push({
        id: i + 1,
        x,
        z,
        width: 3.1,
        length: 4.8,
      });
    }
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: { name?: string; characterId?: CharacterId; themeColor?: ThemeColorId },
  ): void {
    const r = this.riders.find((x) => x.playerId === playerId);
    if (!r) return;
    if (meta.name) r.name = meta.name;
    if (meta.characterId) r.characterId = meta.characterId;
    if (meta.themeColor) r.themeColor = meta.themeColor;
  }

  private setCallout(text: string, sec = 1.15): void {
    this.lastCallout = text;
    this.calloutTimer = sec;
  }

  private triggerAction(idx: number, kind: 'jump' | 'boost', power: number): void {
    const r = this.riders[idx];
    if (!r || r.finished || this.phase !== 'racing') return;

    if (kind === 'boost') {
      if (r.boostGauge >= 35) {
        const maxSpeed = r.isAi ? 24.5 : 31.5;
        r.boostGauge = Math.max(0, r.boostGauge - 35);
        r.boostTimer = Math.max(r.boostTimer, r.isAi ? 1.3 : 1.85);
        r.vz = Math.min(maxSpeed, r.vz + (r.isAi ? 3.2 : 5.2));
        this.events.push({ type: 'TURBO_BOOST', playerIndex: idx });
        if (!r.isAi) this.setCallout('TURBO JET!', 0.9);
      }
      return;
    }

    // Jump / Wave Crest Trick!
    if ((this.jumpCooldowns[idx] ?? 0) > 0) return;
    const waveY = jetskiWaveHeight(r.x, r.z, this.elapsedSec);
    const nearRamp = this.ramps.some(
      (rm) => Math.abs(r.z - rm.z) <= rm.length * 0.75 && Math.abs(r.x - rm.x) <= rm.width * 0.65,
    );
    const onCrest = waveY >= 0.14;

    if (!r.airborne) {
      this.jumpCooldowns[idx] = 0.65;
      const p = clamp(power, 0.4, 1.0);
      r.airborne = true;
      const isSuper = nearRamp || onCrest;
      r.vy = isSuper ? 6.8 + p * 2.4 : 4.8 + p * 1.4;
      r.trickActive = isSuper;
      r.trickSpin = 0;
      this.events.push({ type: 'WAVE_JUMP', playerIndex: idx, trick: isSuper, x: r.x, z: r.z });
      if (!r.isAi && isSuper) this.setCallout('CREST JUMP!', 0.9);
    } else if (!r.trickActive && r.y > waveY + 0.55) {
      // Mid-air flick activates trick flip for landing boost!
      r.trickActive = true;
      this.events.push({ type: 'WAVE_JUMP', playerIndex: idx, trick: true, x: r.x, z: r.z });
    }
  }

  public applyInput(input: JetSkiInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.riders.filter((r) => !r.isAi) });
      return;
    }
    const idx = this.riders.findIndex((r) => r.playerId === input.playerId);
    if (idx < 0) return;
    const r = this.riders[idx]!;
    if (input.type === 'STEER') {
      r.steerInput = clamp(input.steer, -1, 1);
      if (input.throttle !== undefined) {
        r.throttleInput = clamp(input.throttle, 0.45, 1.0);
      }
    } else if (input.type === 'ACTION') {
      this.triggerAction(idx, input.action.kind, input.action.power);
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

    const finishedBefore = this.riders.filter((r) => r.finished).length;

    for (let i = 0; i < this.riders.length; i++) {
      const r = this.riders[i]!;
      this.jumpCooldowns[i] = Math.max(0, (this.jumpCooldowns[i] ?? 0) - dt);
      r.boostTimer = Math.max(0, r.boostTimer - dt);

      if (r.finished) {
        r.vz *= Math.max(0, 1 - dt * 1.8);
        r.vx *= Math.max(0, 1 - dt * 2.5);
        r.z += r.vz * dt;
        r.x += r.vx * dt;
        r.y = jetskiWaveHeight(r.x, r.z, this.elapsedSec);
        continue;
      }

      // Balanced AI riders carve imperfectly so human players can consistently beat them
      if (r.isAi) {
        const nextGate = this.gates.find((g) => g.z > r.z + 2 && g.z < r.z + 36);
        const nextRamp = this.ramps.find(
          (rm) => (rm.id + i) % 2 === 1 && rm.z > r.z + 1 && rm.z < r.z + 15 && Math.abs(rm.x - r.x) < 2.8,
        );
        const drift = Math.sin(this.elapsedSec * (0.9 + i * 0.25) + i * 2.1) * 1.9;
        const baseTargetX = nextRamp ? nextRamp.x : nextGate ? nextGate.x : 0;
        // +steerInput carves screen-right (-X), so targetX < r.x requires positive steerInput
        r.steerInput = clamp((r.x - (baseTargetX + drift)) * 0.18, -0.58, 0.58);
        r.throttleInput = 0.56 + (i % 3) * 0.05;
        if (nextRamp && Math.abs(r.z - nextRamp.z) < 2.2 && !r.airborne) {
          this.triggerAction(i, 'jump', 0.68);
        } else if (r.boostGauge >= 92 && r.boostTimer <= 0) {
          this.triggerAction(i, 'boost', 0.72);
        }
      }

      // Speed & carving physics (+steerInput -> screen-right = -X)
      const boostBonus = r.boostTimer > 0 ? (r.isAi ? 4.0 : 7.2) : 0;
      const maxSpeed = r.isAi ? 24.5 : 31.5;
      const baseTargetSpeed = 14.5 + r.throttleInput * 7.5 + boostBonus;
      const accelRate = r.airborne ? 0.3 : 2.1;
      r.vz += (baseTargetSpeed - r.vz) * Math.min(1, dt * accelRate);

      const carveForce = r.airborne ? -r.steerInput * 4.0 : -r.steerInput * 19.5;
      r.vx += carveForce * dt;
      r.vx *= Math.max(0, 1 - dt * (r.airborne ? 0.7 : 2.9));

      r.x = clamp(r.x + r.vx * dt, -JETSKI_HALF_WIDTH + 0.8, JETSKI_HALF_WIDTH - 0.8);
      r.z += r.vz * dt;
      r.boostGauge = Math.min(100, r.boostGauge + dt * 5.2);

      // Floating ramp launch detection
      const hitSet = this.hitRamps[i]!;
      for (const ramp of this.ramps) {
        if (hitSet.has(ramp.id)) continue;
        if (
          Math.abs(r.z - ramp.z) <= ramp.length * 0.5 &&
          Math.abs(r.x - ramp.x) <= ramp.width * 0.52 &&
          !r.airborne
        ) {
          hitSet.add(ramp.id);
          r.airborne = true;
          r.vy = 7.4;
          r.trickActive = true;
          r.trickSpin = 0;
          this.events.push({ type: 'WAVE_JUMP', playerIndex: i, trick: true, x: r.x, z: r.z });
          if (!r.isAi) this.setCallout('RAMP LAUNCH!', 0.9);
        }
      }

      // Vertical wave & airborne jump dynamics
      const waveY = jetskiWaveHeight(r.x, r.z, this.elapsedSec);
      const waveAhead = jetskiWaveHeight(r.x, r.z + 1.5, this.elapsedSec);
      if (r.airborne) {
        r.vy -= 18.5 * dt;
        r.y += r.vy * dt;
        if (r.trickActive) {
          r.trickSpin += dt * 7.5;
        }
        if (r.y <= waveY) {
          r.y = waveY;
          r.vy = 0;
          r.airborne = false;
          const didTrick = r.trickActive;
          r.trickActive = false;
          r.trickSpin = 0;
          if (didTrick) {
            r.jumpsLanded += 1;
            r.score += 150;
            r.boostGauge = Math.min(100, r.boostGauge + 32);
            r.boostTimer = Math.max(r.boostTimer, r.isAi ? 1.2 : 2.0);
            r.vz = Math.min(maxSpeed, r.vz + (r.isAi ? 3.2 : 5.6));
            this.events.push({ type: 'WAVE_LAND_BOOST', playerIndex: i, trick: true });
            if (!r.isAi) this.setCallout('WAVE BOOST!', 1.0);
          } else {
            this.events.push({ type: 'WAVE_LAND_BOOST', playerIndex: i, trick: false });
          }
        }
      } else {
        r.y = waveY;
      }

      // Slalom buoy gate scoring
      const passed = this.passedGates[i]!;
      for (const gate of this.gates) {
        if (passed.has(gate.id)) continue;
        if (r.z >= gate.z - 0.8 && r.z <= gate.z + 1.6 && Math.abs(r.x - gate.x) <= gate.halfGap) {
          passed.add(gate.id);
          r.gatesCleared += 1;
          r.score += 100;
          r.boostGauge = Math.min(100, r.boostGauge + 26);
          r.boostTimer = Math.max(r.boostTimer, r.isAi ? 0.65 : 0.95);
          r.vz = Math.min(maxSpeed, r.vz + (r.isAi ? 1.8 : 3.2));
          this.events.push({ type: 'BUOY_GATE', playerIndex: i, gatesCleared: r.gatesCleared });
          if (!r.isAi) this.setCallout(`GATE x${r.gatesCleared}!`, 0.85);
        }
      }

      // Expressive yaw, pitch (riding wave slope / jump nose-up), and bank roll
      const targetYaw = clamp(Math.atan2(r.vx, Math.max(6, r.vz)), -0.52, 0.52);
      const targetPitch = r.airborne
        ? clamp(r.vy * 0.065, -0.38, 0.45)
        : clamp((waveAhead - waveY) * 0.45 + (r.boostTimer > 0 ? 0.14 : 0), -0.32, 0.35);
      const targetRoll = clamp(r.steerInput * 0.46, -0.52, 0.52);
      r.yaw += (targetYaw - r.yaw) * Math.min(1, dt * 8);
      r.pitch += (targetPitch - r.pitch) * Math.min(1, dt * 8);
      r.roll += (targetRoll - r.roll) * Math.min(1, dt * 8);

      if (r.z >= this.courseLengthM) {
        r.finished = true;
        r.finishTimeSec = Number(this.elapsedSec.toFixed(2));
        const rankNow = this.riders.filter((o) => o.finished).length;
        r.rank = rankNow;
        r.score += Math.max(0, 500 - (rankNow - 1) * 120);
        this.events.push({
          type: 'PLAYER_FINISHED',
          playerIndex: i,
          rank: rankNow,
          timeSec: r.finishTimeSec,
        });
        if (rankNow === 1) {
          this.winnerPlayerId = r.playerId;
          this.setCallout(`${r.name.toUpperCase()} WINS!`, 2.0);
        }
      }
    }

    // Soft side-by-side separation between jet skis
    for (let i = 0; i < this.riders.length; i++) {
      for (let j = i + 1; j < this.riders.length; j++) {
        const a = this.riders[i]!;
        const b = this.riders[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.55 && dist > 0.001) {
          const push = (1.55 - dist) * 0.5;
          a.x -= (dx / dist) * push;
          b.x += (dx / dist) * push;
        }
      }
    }

    const ordered = [...this.riders].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeSec ?? 999) - (b.finishTimeSec ?? 999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.z - a.z;
    });
    ordered.forEach((rider, idx) => {
      rider.rank = idx + 1;
    });

    const finishedNow = this.riders.filter((r) => r.finished).length;
    if (finishedBefore === 0 && finishedNow > 0) {
      this.finishGraceTimer = 4.5;
    }
    if (this.finishGraceTimer !== null) {
      this.finishGraceTimer -= dt;
    }
    const allHumansFinished = this.riders.filter((r) => !r.isAi).every((r) => r.finished);
    if (
      allHumansFinished ||
      finishedNow === this.riders.length ||
      (this.finishGraceTimer !== null && this.finishGraceTimer <= 0) ||
      this.elapsedSec >= MAX_RACE_SECONDS
    ) {
      this.phase = 'game_over';
      this.winnerPlayerId = ordered[0]?.playerId ?? null;
      this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
    }
  }

  public getSnapshot(): JetSkiSnapshot {
    return {
      phase: this.phase,
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      courseLengthM: this.courseLengthM,
      riders: this.riders.map((r) => ({ ...r })),
      gates: this.gates,
      ramps: this.ramps,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
      winnerPlayerId: this.winnerPlayerId,
    };
  }

  public drainEvents(): JetSkiEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
