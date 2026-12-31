import {
  type CharacterId,
  type SumoShovePayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type SumoPhase = 'fighting' | 'round_over' | 'game_over';

export interface SumoPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface SumoConfig {
  players: SumoPlayerConfig[];
  maxRounds?: number;
}

export interface SumoFighterSnapshot {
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
  moveX: number;
  moveZ: number;
  alive: boolean;
  dashTimer: number;
  dashCooldown: number;
  turboTimer: number;
  roundWins: number;
  kos: number;
  lastHitterIndex: number | null;
}

export interface SumoPowerupSnapshot {
  active: boolean;
  x: number;
  z: number;
}

export interface SumoSnapshot {
  phase: SumoPhase;
  round: number;
  maxRounds: number;
  roundTimeLeft: number;
  plateRadius: number;
  initialRadius: number;
  plateTiltX: number;
  plateTiltZ: number;
  shrinking: boolean;
  fighters: SumoFighterSnapshot[];
  powerup: SumoPowerupSnapshot;
  roundWinnerId: string | null;
  winnerPlayerId: string | null;
  lastCallout: string | null;
  isGameFinished: boolean;
}

export type SumoInput =
  | { type: 'MOVE'; playerId: string; moveX: number; moveZ: number }
  | { type: 'SHOVE'; playerId: string; shove: SumoShovePayload }
  | { type: 'RESET_GAME'; players?: SumoPlayerConfig[] };

export type SumoEvent =
  | { type: 'SUMO_SHOVE'; playerIndex: number; turbo: boolean }
  | { type: 'FIGHTER_BUMP'; aIndex: number; bIndex: number; heavy: boolean; x: number; z: number }
  | { type: 'POWERUP_PICKUP'; playerIndex: number; x: number; z: number }
  | { type: 'RING_OUT'; victimIndex: number; attackerIndex: number | null; x: number; z: number }
  | { type: 'ROUND_OVER'; round: number; roundWinnerId: string | null }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

const INITIAL_RADIUS = 6.2;
const MIN_RADIUS = 3.1;
const FIGHTER_RADIUS = 0.62;
const ROUND_SECONDS = 42;
const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza', 'onigiri', 'tomato'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
const BOT_NAMES = ['Yokozuna Bot', 'Mochi Bot', 'Bento Bot'];

/**
 * Simultaneous 1–4P Bumper Sumo / Smash Plate SportModule.
 * Food characters battle on a dynamically tilting & shrinking floating sumo plate!
 * Tilt to scurry and thrust/shove to knock rivals off the edge (Best of 3 rounds).
 */
export class SumoSportModule
  implements SportModule<SumoConfig, SumoInput, SumoSnapshot, SumoEvent>
{
  public readonly id = 'sumo';
  public readonly name = 'Bumper Sumo';

  private phase: SumoPhase = 'fighting';
  private round = 1;
  private maxRounds = 3;
  private roundTimeLeft = ROUND_SECONDS;
  private roundElapsed = 0;
  private roundOverTimer = 0;
  private plateRadius = INITIAL_RADIUS;
  private plateTiltX = 0;
  private plateTiltZ = 0;
  private fighters: SumoFighterSnapshot[] = [];
  private powerup: SumoPowerupSnapshot = { active: false, x: 0, z: 0 };
  private powerupTimer = 7.5;
  private aiDecisionTimers: number[] = [];
  private roundWinnerId: string | null = null;
  private winnerPlayerId: string | null = null;
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private events: SumoEvent[] = [];

  public async init(config?: SumoConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: SumoConfig): void {
    this.maxRounds = config?.maxRounds ?? 3;
    this.round = 1;
    this.winnerPlayerId = null;
    this.roundWinnerId = null;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.events = [];

    const humans: SumoPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players.slice(0, 4)
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    const usedChars = new Set<CharacterId>();
    const usedColors = new Set<ThemeColorId>();
    const roster: Array<SumoPlayerConfig & { isAi: boolean }> = humans.map((p, i) => {
      const ch = p.characterId ?? DEFAULT_CHARS[i % DEFAULT_CHARS.length]!;
      const col = p.themeColor ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length]!;
      usedChars.add(ch);
      usedColors.add(col);
      return { ...p, characterId: ch, themeColor: col, isAi: false };
    });

    let botIdx = 0;
    while (roster.length < 4) {
      const ch = DEFAULT_CHARS.find((c) => !usedChars.has(c)) ?? 'onigiri';
      const col = DEFAULT_COLORS.find((c) => !usedColors.has(c)) ?? 'amber';
      usedChars.add(ch);
      usedColors.add(col);
      roster.push({
        playerId: `ai_sumo_${botIdx + 1}`,
        name: BOT_NAMES[botIdx % BOT_NAMES.length]!,
        characterId: ch,
        themeColor: col,
        isAi: true,
      });
      botIdx++;
    }

    this.fighters = roster.map((p) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? 'pizza',
      themeColor: p.themeColor ?? 'sky',
      isAi: p.isAi,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      moveX: 0,
      moveZ: 0,
      alive: true,
      dashTimer: 0,
      dashCooldown: 0,
      turboTimer: 0,
      roundWins: 0,
      kos: 0,
      lastHitterIndex: null,
    }));
    this.aiDecisionTimers = this.fighters.map((_, i) => 0.35 + i * 0.15);
    this.startRound(1);
  }

  private startRound(roundNum: number): void {
    this.round = roundNum;
    this.phase = 'fighting';
    this.roundTimeLeft = ROUND_SECONDS;
    this.roundElapsed = 0;
    this.roundOverTimer = 0;
    this.roundWinnerId = null;
    this.plateRadius = INITIAL_RADIUS;
    this.plateTiltX = 0;
    this.plateTiltZ = 0;
    this.powerup = { active: false, x: 0, z: 0 };
    this.powerupTimer = 7.0;

    const spawnR = 3.2;
    this.fighters.forEach((f, i) => {
      const ang = (i / this.fighters.length) * Math.PI * 2 + Math.PI * 0.25;
      f.x = Math.cos(ang) * spawnR;
      f.z = Math.sin(ang) * spawnR;
      f.y = 0;
      f.vx = 0;
      f.vy = 0;
      f.vz = 0;
      f.yaw = Math.atan2(-f.x, -f.z);
      f.moveX = 0;
      f.moveZ = 0;
      f.alive = true;
      f.dashTimer = 0;
      f.dashCooldown = 0;
      f.turboTimer = 0;
      f.lastHitterIndex = null;
    });
    this.setCallout(`ROUND ${roundNum} — HAKKEYOI!`, 1.4);
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: { name?: string; characterId?: CharacterId; themeColor?: ThemeColorId },
  ): void {
    const f = this.fighters.find((x) => x.playerId === playerId);
    if (!f) return;
    if (meta.name) f.name = meta.name;
    if (meta.characterId) f.characterId = meta.characterId;
    if (meta.themeColor) f.themeColor = meta.themeColor;
  }

  private setCallout(text: string, sec = 1.15): void {
    this.lastCallout = text;
    this.calloutTimer = sec;
  }

  private performShove(idx: number, dirX: number, dirZ: number, power: number): void {
    const f = this.fighters[idx];
    if (!f || !f.alive || this.phase !== 'fighting' || f.dashCooldown > 0) return;

    let nx = dirX;
    let nz = dirZ;
    let len = Math.hypot(nx, nz);
    if (len < 0.12) {
      // Aim toward nearest living rival if player shoved from neutral!
      let nearestDist = Infinity;
      for (let j = 0; j < this.fighters.length; j++) {
        if (j === idx) continue;
        const o = this.fighters[j]!;
        if (!o.alive) continue;
        const d = Math.hypot(o.x - f.x, o.z - f.z);
        if (d < nearestDist) {
          nearestDist = d;
          nx = o.x - f.x;
          nz = o.z - f.z;
        }
      }
      len = Math.hypot(nx, nz) || 1;
    }
    nx /= len;
    nz /= len;

    const p = clamp(power, 0.4, 1.0);
    const turboMult = f.turboTimer > 0 ? 1.22 : 1.0;
    const impulse = (6.2 + p * 2.6) * turboMult;
    f.vx += nx * impulse;
    f.vz += nz * impulse;
    f.yaw = Math.atan2(nx, nz);
    f.dashTimer = 0.28;
    f.dashCooldown = 1.2;

    this.events.push({ type: 'SUMO_SHOVE', playerIndex: idx, turbo: f.turboTimer > 0 });
  }

  public applyInput(input: SumoInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.fighters.filter((f) => !f.isAi) });
      return;
    }
    const idx = this.fighters.findIndex((f) => f.playerId === input.playerId);
    if (idx < 0) return;
    const f = this.fighters[idx]!;
    if (input.type === 'MOVE') {
      f.moveX = clamp(input.moveX, -1, 1);
      f.moveZ = clamp(input.moveZ, -1, 1);
    } else if (input.type === 'SHOVE') {
      this.performShove(idx, input.shove.dirX, input.shove.dirZ, input.shove.power);
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (this.phase === 'game_over') return;

    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.lastCallout = null;
    }

    if (this.phase === 'round_over') {
      // Keep falling fighters animating smoothly during round-over celebration
      for (const f of this.fighters) {
        if (!f.alive) {
          f.vy -= 18 * dt;
          f.y = Math.max(-5.5, f.y + f.vy * dt);
          f.x += f.vx * dt;
          f.z += f.vz * dt;
        }
      }
      this.roundOverTimer -= dt;
      if (this.roundOverTimer <= 0) {
        const winsNeeded = Math.ceil(this.maxRounds / 2);
        const champ = this.fighters.find((f) => f.roundWins >= winsNeeded);
        if (champ || this.round >= this.maxRounds) {
          const sorted = [...this.fighters].sort((a, b) =>
            b.roundWins !== a.roundWins ? b.roundWins - a.roundWins : b.kos - a.kos,
          );
          this.winnerPlayerId = sorted[0]?.playerId ?? null;
          this.phase = 'game_over';
          this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
        } else {
          this.startRound(this.round + 1);
        }
      }
      return;
    }

    this.roundElapsed += dt;
    this.roundTimeLeft = Math.max(0, this.roundTimeLeft - dt);

    // Shrink the smash plate after 4.5s so rounds escalate smoothly
    if (this.roundElapsed > 4.5) {
      this.plateRadius = Math.max(MIN_RADIUS, this.plateRadius - 0.14 * dt);
    }

    // Power-up Golden Onigiri Orb spawns near center periodically
    if (!this.powerup.active) {
      this.powerupTimer -= dt;
      if (this.powerupTimer <= 0) {
        const ang = this.roundElapsed * 2.1 + this.round;
        const r = Math.min(1.6, this.plateRadius * 0.35);
        this.powerup = { active: true, x: Math.cos(ang) * r, z: Math.sin(ang) * r };
        this.powerupTimer = 11.5;
      }
    }

    // Compute dynamic plate tilt from combined fighter weight torque + periodic wobble wave
    let torqueX = 0;
    let torqueZ = 0;
    for (const f of this.fighters) {
      if (!f.alive) continue;
      torqueX += f.x / INITIAL_RADIUS;
      torqueZ += f.z / INITIAL_RADIUS;
    }
    const waveAmp = this.roundElapsed > 10 ? 0.055 : 0.015;
    const targetTiltZ = clamp(
      -torqueX * 0.085 + Math.sin(this.roundElapsed * 1.15) * waveAmp,
      -0.23,
      0.23,
    );
    const targetTiltX = clamp(
      torqueZ * 0.085 + Math.cos(this.roundElapsed * 0.92) * waveAmp,
      -0.23,
      0.23,
    );
    this.plateTiltX += (targetTiltX - this.plateTiltX) * Math.min(1, dt * 3.4);
    this.plateTiltZ += (targetTiltZ - this.plateTiltZ) * Math.min(1, dt * 3.4);

    // Gravity slope acceleration from tilted smash plate
    const slopeAccelX = -Math.sin(this.plateTiltZ) * 14.5;
    const slopeAccelZ = Math.sin(this.plateTiltX) * 14.5;

    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i]!;
      f.dashTimer = Math.max(0, f.dashTimer - dt);
      f.dashCooldown = Math.max(0, f.dashCooldown - dt);
      f.turboTimer = Math.max(0, f.turboTimer - dt);

      if (!f.alive) {
        f.vy -= 18 * dt;
        f.y = Math.max(-5.5, f.y + f.vy * dt);
        f.x += f.vx * dt;
        f.z += f.vz * dt;
        continue;
      }

      // Smart AI Sumo Fighters: stay away from edge, chase powerup or push nearest rival out!
      if (f.isAi) {
        this.aiDecisionTimers[i] = (this.aiDecisionTimers[i] ?? 0.2) - dt;
        const distCenter = Math.hypot(f.x, f.z);
        if (distCenter > this.plateRadius * 0.68) {
          // Recover back toward center urgently
          const len = distCenter || 1;
          f.moveX = -f.x / len;
          f.moveZ = -f.z / len;
        } else if (this.powerup.active) {
          const dx = this.powerup.x - f.x;
          const dz = this.powerup.z - f.z;
          const len = Math.hypot(dx, dz) || 1;
          f.moveX = dx / len;
          f.moveZ = dz / len;
        } else {
          // Target nearest living opponent
          let bestIdx = -1;
          let bestD = Infinity;
          for (let j = 0; j < this.fighters.length; j++) {
            if (j === i || !this.fighters[j]!.alive) continue;
            const d = Math.hypot(this.fighters[j]!.x - f.x, this.fighters[j]!.z - f.z);
            if (d < bestD) {
              bestD = d;
              bestIdx = j;
            }
          }
          if (bestIdx >= 0) {
            const target = this.fighters[bestIdx]!;
            const dx = target.x - f.x;
            const dz = target.z - f.z;
            const len = Math.hypot(dx, dz) || 1;
            f.moveX = (dx / len) * 0.85;
            f.moveZ = (dz / len) * 0.85;
            if (bestD < 2.6 && f.dashCooldown <= 0 && (this.aiDecisionTimers[i] ?? 0) <= 0) {
              this.aiDecisionTimers[i] = 0.75 + (i % 3) * 0.25;
              this.performShove(i, dx / len, dz / len, 0.76);
            }
          }
        }
      }

      const moveSpeed = f.turboTimer > 0 ? 15.8 : 13.4;
      f.vx += (f.moveX * moveSpeed + slopeAccelX) * dt;
      f.vz += (f.moveZ * moveSpeed + slopeAccelZ) * dt;

      // Ground friction
      const drag = f.dashTimer > 0 ? 2.4 : 3.8;
      f.vx *= Math.max(0, 1 - drag * dt);
      f.vz *= Math.max(0, 1 - drag * dt);

      f.x += f.vx * dt;
      f.z += f.vz * dt;
      // Exact height of tilted plate surface under Three.js XYZ Euler (plateTiltX, 0, plateTiltZ)
      f.y =
        f.x * Math.sin(this.plateTiltZ) * Math.cos(this.plateTiltX) -
        f.z * Math.sin(this.plateTiltX);

      if (Math.hypot(f.vx, f.vz) > 0.35) {
        const targetYaw = Math.atan2(f.vx, f.vz);
        let diff = targetYaw - f.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        f.yaw += diff * Math.min(1, dt * 10);
      }

      // Golden power-up pickup
      if (this.powerup.active) {
        if (Math.hypot(f.x - this.powerup.x, f.z - this.powerup.z) < FIGHTER_RADIUS + 0.55) {
          this.powerup.active = false;
          f.turboTimer = 4.5;
          this.events.push({ type: 'POWERUP_PICKUP', playerIndex: i, x: f.x, z: f.z });
          this.setCallout('GOLDEN SUMO!', 1.0);
        }
      }
    }

    // Elastic bumper-to-bumper Sumo collisions!
    for (let i = 0; i < this.fighters.length; i++) {
      const a = this.fighters[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < this.fighters.length; j++) {
        const b = this.fighters[j]!;
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minDist = FIGHTER_RADIUS * 2;
        if (dist < minDist && dist > 0.0001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          a.x -= nx * overlap * 0.52;
          a.z -= nz * overlap * 0.52;
          b.x += nx * overlap * 0.52;
          b.z += nz * overlap * 0.52;

          const relVx = b.vx - a.vx;
          const relVz = b.vz - a.vz;
          const sepVel = relVx * nx + relVz * nz;

          const aDashing = a.dashTimer > 0;
          const bDashing = b.dashTimer > 0;
          const aHeavy = aDashing || a.turboTimer > 0;
          const bHeavy = bDashing || b.turboTimer > 0;

          if (sepVel < 0) {
            const impulse = -sepVel * 1.18 + 1.8;
            a.vx -= nx * impulse * (bHeavy ? 1.3 : 0.85);
            a.vz -= nz * impulse * (bHeavy ? 1.3 : 0.85);
            b.vx += nx * impulse * (aHeavy ? 1.3 : 0.85);
            b.vz += nz * impulse * (aHeavy ? 1.3 : 0.85);
          }

          if (aDashing) {
            const extra = a.turboTimer > 0 ? 6.0 : 4.2;
            b.vx += nx * extra;
            b.vz += nz * extra;
            b.lastHitterIndex = i;
            a.dashTimer = 0;
          }
          if (bDashing) {
            const extra = b.turboTimer > 0 ? 6.0 : 4.2;
            a.vx -= nx * extra;
            a.vz -= nz * extra;
            a.lastHitterIndex = j;
            b.dashTimer = 0;
          }
          if (!aDashing && !bDashing) {
            a.lastHitterIndex = j;
            b.lastHitterIndex = i;
          }

          this.events.push({
            type: 'FIGHTER_BUMP',
            aIndex: i,
            bIndex: j,
            heavy: aHeavy || bHeavy,
            x: (a.x + b.x) * 0.5,
            z: (a.z + b.z) * 0.5,
          });
        }
      }
    }

    // Ring-out checks
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i]!;
      if (!f.alive) continue;
      if (Math.hypot(f.x, f.z) > this.plateRadius + 0.18) {
        f.alive = false;
        f.vy = -1.2;
        const attacker = f.lastHitterIndex;
        if (attacker !== null && attacker !== i && this.fighters[attacker]) {
          this.fighters[attacker]!.kos += 1;
        }
        this.events.push({
          type: 'RING_OUT',
          victimIndex: i,
          attackerIndex: attacker,
          x: f.x,
          z: f.z,
        });
        this.setCallout('RING OUT!', 1.0);
      }
    }

    // Check round end
    const standing = this.fighters.filter((f) => f.alive);
    if (standing.length <= 1 || this.roundTimeLeft <= 0) {
      let winner: SumoFighterSnapshot | null = null;
      if (standing.length === 1) {
        winner = standing[0]!;
      } else if (standing.length > 1) {
        // Sudden-death tiebreaker: closest to plate center wins!
        winner = [...standing].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]!;
      }
      if (winner) {
        winner.roundWins += 1;
        this.roundWinnerId = winner.playerId;
        this.setCallout(`${winner.name.toUpperCase()} WINS ROUND ${this.round}!`, 2.0);
      } else {
        this.roundWinnerId = null;
        this.setCallout('DOUBLE RING OUT!', 1.8);
      }
      this.phase = 'round_over';
      this.roundOverTimer = 2.1;
      this.events.push({
        type: 'ROUND_OVER',
        round: this.round,
        roundWinnerId: this.roundWinnerId,
      });
    }
  }

  public getSnapshot(): SumoSnapshot {
    return {
      phase: this.phase,
      round: this.round,
      maxRounds: this.maxRounds,
      roundTimeLeft: Number(this.roundTimeLeft.toFixed(1)),
      plateRadius: Number(this.plateRadius.toFixed(3)),
      initialRadius: INITIAL_RADIUS,
      plateTiltX: Number(this.plateTiltX.toFixed(4)),
      plateTiltZ: Number(this.plateTiltZ.toFixed(4)),
      shrinking: this.roundElapsed > 4.5 && this.plateRadius > MIN_RADIUS + 0.05,
      fighters: this.fighters.map((f) => ({ ...f })),
      powerup: { ...this.powerup },
      roundWinnerId: this.roundWinnerId,
      winnerPlayerId: this.winnerPlayerId,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): SumoEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
