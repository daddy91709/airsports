import {
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';
import {
  type TournamentBracketState,
  cloneTournamentBracket,
  createSingleEliminationBracket,
  recordBracketMatchWinner,
  updateBracketMetadata,
} from './tournament.js';

export type DogfightPhase =
  | 'bracket_intro'
  | 'fighting'
  | 'bracket_between'
  | 'game_over';

export interface DogfightPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface DogfightConfig {
  players: DogfightPlayerConfig[];
  roundSeconds?: number;
}

export interface DogfightPlaneSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  bank: number;
  speed: number;
  balloons: number; // starts at 3
  shieldTimer: number; // >0 protects remaining balloons
  heat: number; // 0..1 weapon heat
  overheated: boolean;
  reloadProgress: number; // 0..1 ring fills during overheat reload
  firing: boolean;
  inputRoll: number;
  inputPitch: number;
  shotsHit: number;
}

export interface DogfightBulletSnapshot {
  id: number;
  ownerIndex: 0 | 1;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
}

export interface DogfightSnapshot {
  phase: DogfightPhase;
  timeLeft: number;
  fighters: [DogfightPlaneSnapshot, DogfightPlaneSnapshot];
  bullets: DogfightBulletSnapshot[];
  tournament: TournamentBracketState | null;
  lastCallout: string | null;
  isGameFinished: boolean;
  winnerPlayerId: string | null;
}

export type DogfightInput =
  | { type: 'FLIGHT_INPUT'; playerId: string; roll: number; pitch: number; firing?: boolean }
  | { type: 'SET_FIRE'; playerId: string; firing: boolean }
  | { type: 'ADVANCE_BRACKET' }
  | { type: 'DEBUG_HIT'; targetIndex: 0 | 1 }
  | { type: 'RESET_GAME'; players?: DogfightPlayerConfig[] };

export type DogfightEvent =
  | { type: 'BULLET_FIRED'; ownerIndex: 0 | 1; x: number; y: number; z: number }
  | { type: 'BALLOON_POP'; targetIndex: 0 | 1; remaining: number; x: number; y: number; z: number }
  | { type: 'SHIELD_BLOCK'; targetIndex: 0 | 1 }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

const MAX_BALLOONS = 3;
const SHIELD_DURATION_SEC = 3.2;
const RELOAD_DURATION_SEC = 2.4;
const FIRE_INTERVAL_SEC = 0.12;
const HEAT_PER_SHOT = 0.085;
const COOL_RATE_PER_SEC = 0.42;
const ISLAND_RADIUS_LIMIT = 64;
const HIT_RADIUS = 5.4;

/**
 * Headless Sky Dogfight SportModule.
 * - 1P vs AI pilot
 * - 2P local split-screen
 * - 3-4P single-elimination tournament bracket
 * Features tilt steering, overheat/reload ring, 3 trailing balloons, and 3.2s post-hit invulnerability shield.
 */
export class DogfightSportModule
  implements SportModule<DogfightConfig, DogfightInput, DogfightSnapshot, DogfightEvent>
{
  public readonly id = 'dogfight';
  public readonly name = 'Sky Dogfight';

  private phase: DogfightPhase = 'fighting';
  private timeLeft = 90;
  private roundSeconds = 90;
  private fighters!: [DogfightPlaneSnapshot, DogfightPlaneSnapshot];
  private bullets: DogfightBulletSnapshot[] = [];
  private fireCooldowns: [number, number] = [0, 0];
  private nextBulletId = 1;
  private tournament: TournamentBracketState | null = null;
  private allPlayers: DogfightPlayerConfig[] = [];
  private lastCallout: string | null = null;
  private winnerPlayerId: string | null = null;
  private aiPhase = 0;
  private events: DogfightEvent[] = [];

  public async init(config?: DogfightConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: DogfightConfig): void {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    this.roundSeconds = config?.roundSeconds ?? 90;
    const raw: DogfightPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.allPlayers = raw.map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[idx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[idx % defaultColors.length]!,
    }));

    this.events = [];
    this.winnerPlayerId = null;
    this.lastCallout = null;
    this.bullets = [];
    this.nextBulletId = 1;

    if (this.allPlayers.length >= 3) {
      this.tournament = createSingleEliminationBracket(
        this.allPlayers.slice(0, 4).map((p) => ({
          playerId: p.playerId,
          name: p.name,
          characterId: p.characterId ?? 'pizza',
          themeColor: p.themeColor ?? 'sky',
        })),
        5.0,
      );
      const m = this.tournament.matches[this.tournament.currentMatchIndex]!;
      this.spawnMatchPlanes(
        this.toPlaneSlot(m.p1!, false, -38, 25, 38, Math.PI * 0.75),
        this.toPlaneSlot(m.p2!, false, 38, 26, -38, -Math.PI * 0.25),
      );
      this.phase = 'bracket_intro';
    } else {
      this.tournament = null;
      const p0 = this.allPlayers[0]!;
      const p1: DogfightPlayerConfig = this.allPlayers[1] ?? {
        playerId: 'ai_pilot',
        name: 'Ace Bot',
        characterId: p0.characterId === 'burger' ? 'nigiri' : 'burger',
        themeColor: p0.themeColor === 'coral' ? 'sky' : 'coral',
      };
      this.spawnMatchPlanes(
        this.toPlaneSlot(p0, false, -38, 25, 38, Math.PI * 0.75),
        this.toPlaneSlot(p1, this.allPlayers.length < 2, 38, 26, -38, -Math.PI * 0.25),
      );
      this.phase = 'fighting';
    }
  }

  private toPlaneSlot(
    p: DogfightPlayerConfig,
    isAi: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
  ): DogfightPlaneSnapshot {
    return {
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? 'pizza',
      themeColor: p.themeColor ?? 'sky',
      isAi,
      x,
      y,
      z,
      yaw,
      pitch: 0,
      bank: 0,
      speed: 22,
      balloons: MAX_BALLOONS,
      shieldTimer: 0,
      heat: 0,
      overheated: false,
      reloadProgress: 0,
      firing: false,
      inputRoll: 0,
      inputPitch: 0,
      shotsHit: 0,
    };
  }

  private spawnMatchPlanes(a: DogfightPlaneSnapshot, b: DogfightPlaneSnapshot): void {
    this.fighters = [a, b];
    this.bullets = [];
    this.fireCooldowns = [0, 0];
    this.timeLeft = this.roundSeconds;
    this.lastCallout = null;
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<DogfightPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const f = this.fighters.find((pl) => pl.playerId === playerId);
    if (f) {
      if (meta.name) f.name = meta.name;
      if (meta.characterId) f.characterId = meta.characterId;
      if (meta.themeColor) f.themeColor = meta.themeColor;
    }
    updateBracketMetadata(this.tournament, playerId, meta);
  }

  public applyInput(input: DogfightInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.allPlayers, roundSeconds: this.roundSeconds });
      return;
    }
    if (input.type === 'ADVANCE_BRACKET') {
      this.advanceBracket();
      return;
    }
    if (input.type === 'DEBUG_HIT') {
      if (this.phase === 'fighting') this.applyHit(input.targetIndex);
      return;
    }
    const fighter = this.fighters.find((f) => f.playerId === input.playerId);
    if (!fighter) return;
    if (input.type === 'FLIGHT_INPUT') {
      fighter.inputRoll = clamp(input.roll, -1, 1);
      fighter.inputPitch = clamp(input.pitch, -1, 1);
      if (typeof input.firing === 'boolean') {
        fighter.firing = input.firing;
      }
    } else if (input.type === 'SET_FIRE') {
      fighter.firing = input.firing;
    }
  }

  private advanceBracket(): void {
    if (!this.tournament) {
      if (this.phase === 'bracket_intro') this.phase = 'fighting';
      return;
    }
    if (this.phase === 'bracket_intro') {
      this.phase = 'fighting';
      return;
    }
    if (this.phase === 'bracket_between') {
      const m = this.tournament.matches[this.tournament.currentMatchIndex]!;
      if (m.p1 && m.p2) {
        this.spawnMatchPlanes(
          this.toPlaneSlot(m.p1, false, -38, 25, 38, Math.PI * 0.75),
          this.toPlaneSlot(m.p2, false, 38, 26, -38, -Math.PI * 0.25),
        );
        this.phase = 'fighting';
      }
    }
  }

  public step(dt: number): void {
    const clamped = Math.min(0.05, Math.max(0.001, dt));

    if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
      if (this.tournament) {
        this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - clamped);
        if (this.tournament.autoAdvanceSec <= 0) {
          this.advanceBracket();
        }
      }
      return;
    }

    if (this.phase !== 'fighting') return;

    this.timeLeft = Math.max(0, this.timeLeft - clamped);
    this.aiPhase += clamped;

    // 1. Update AI pilot if fighter 1 is AI (fun & beatable weave, no aimbot!)
    if (this.fighters[1].isAi) {
      const me = this.fighters[1];
      const foe = this.fighters[0];
      const dx = foe.x - me.x;
      const dz = foe.z - me.z;
      const dy = foe.y - me.y;
      const desiredYaw = Math.atan2(dx, dz);
      let yawErr = desiredYaw - me.yaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;
      // Since yaw -= bank * k * dt, negative bank turns left (+yaw) and positive bank turns right (-yaw)
      me.inputRoll = clamp(-yawErr * 0.62 + Math.sin(this.aiPhase * 0.85) * 0.42, -0.58, 0.58);
      me.inputPitch = clamp(dy * 0.055, -0.45, 0.45);
      const dist = Math.hypot(dx, dy, dz);
      const burstWindow = Math.sin(this.aiPhase * 1.35) > 0.35;
      me.firing = burstWindow && Math.abs(yawErr) < 0.19 && dist < 40 && !me.overheated;
    }

    // 2. Integrate flight physics, shield cooldown, overheat/reload ring, and weapon firing
    for (let idx = 0; idx < 2; idx++) {
      const f = this.fighters[idx]!;
      const pIdx = idx as 0 | 1;

      if (f.shieldTimer > 0) {
        f.shieldTimer = Math.max(0, f.shieldTimer - clamped);
      }

      // Soft island boundary steering pull back toward origin
      const rad = Math.hypot(f.x, f.z);
      let effectiveRoll = f.inputRoll;
      if (rad > ISLAND_RADIUS_LIMIT) {
        const toCenter = Math.atan2(-f.x, -f.z);
        let diff = toCenter - f.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        // yaw decreases to turn right (+bank), so negate diff
        effectiveRoll = clamp(-diff * 1.5, -1, 1);
      }

      f.bank += (effectiveRoll * 0.85 - f.bank) * Math.min(1, 6.5 * clamped);
      f.pitch += (f.inputPitch * 0.58 - f.pitch) * Math.min(1, 5.5 * clamped);
      // Decreasing yaw rotates +Z nose toward -X (RIGHT), matching visual bank-right (-f.bank)!
      f.yaw -= f.bank * 1.55 * clamped;

      const fx = Math.sin(f.yaw) * Math.cos(f.pitch);
      const fy = Math.sin(f.pitch);
      const fz = Math.cos(f.yaw) * Math.cos(f.pitch);
      const baseSpeed = f.isAi ? 18.2 : 21.5;
      f.speed = baseSpeed + (f.pitch < -0.1 ? 4.5 : 0) - (f.pitch > 0.25 ? 2.8 : 0);

      f.x += fx * f.speed * clamped;
      f.y = clamp(f.y + fy * f.speed * clamped, 11.5, 44);
      f.z += fz * f.speed * clamped;

      // Weapon heat & circular reload ring logic
      this.fireCooldowns[pIdx] = Math.max(0, this.fireCooldowns[pIdx] - clamped);
      if (f.overheated) {
        f.reloadProgress = Math.min(1, f.reloadProgress + clamped / RELOAD_DURATION_SEC);
        f.heat = 1 - f.reloadProgress;
        if (f.reloadProgress >= 1) {
          f.overheated = false;
          f.reloadProgress = 0;
          f.heat = 0;
        }
      } else if (f.firing && this.fireCooldowns[pIdx] <= 0) {
        this.fireCooldowns[pIdx] = f.isAi ? 0.28 : FIRE_INTERVAL_SEC;
        const bSpeed = 95;
        const bx = f.x + fx * 2.8;
        const by = f.y + fy * 2.8;
        const bz = f.z + fz * 2.8;
        // Generous cone aim assist for HUMAN players only (AI fires straight along its nose!)
        let dirX = fx;
        let dirY = fy;
        let dirZ = fz;
        if (!f.isAi) {
          const foe = this.fighters[pIdx === 0 ? 1 : 0];
          const tdx = foe.x - bx;
          const tdy = foe.y - by;
          const tdz = foe.z - bz;
          const tLen = Math.hypot(tdx, tdy, tdz);
          if (tLen > 1 && tLen < 68) {
            const dot = (tdx * fx + tdy * fy + tdz * fz) / tLen;
            if (dot > 0.93) {
              dirX = tdx / tLen;
              dirY = tdy / tLen;
              dirZ = tdz / tLen;
            }
          }
        }
        this.bullets.push({
          id: this.nextBulletId++,
          ownerIndex: pIdx,
          x: bx,
          y: by,
          z: bz,
          vx: dirX * bSpeed,
          vy: dirY * bSpeed,
          vz: dirZ * bSpeed,
          ttl: 1.05,
        });
        this.events.push({ type: 'BULLET_FIRED', ownerIndex: pIdx, x: bx, y: by, z: bz });

        f.heat = Math.min(1, f.heat + HEAT_PER_SHOT);
        if (f.heat >= 1) {
          f.overheated = true;
          f.reloadProgress = 0;
          this.lastCallout = 'RELOAD!';
        }
      } else if (!f.firing && f.heat > 0) {
        f.heat = Math.max(0, f.heat - COOL_RATE_PER_SEC * clamped);
      }
    }

    // 3. Step tracer bullets & balloon hit detection
    const survivors: DogfightBulletSnapshot[] = [];
    for (const b of this.bullets) {
      b.x += b.vx * clamped;
      b.y += b.vy * clamped;
      b.z += b.vz * clamped;
      b.ttl -= clamped;
      if (b.ttl <= 0) continue;

      const targetIdx: 0 | 1 = b.ownerIndex === 0 ? 1 : 0;
      const target = this.fighters[targetIdx];
      // Trailing balloon cluster sits slightly behind target tail
      const tailX = target.x - Math.sin(target.yaw) * 3.4;
      const tailY = target.y + 0.6;
      const tailZ = target.z - Math.cos(target.yaw) * 3.4;
      const dPlane = Math.hypot(b.x - target.x, b.y - target.y, b.z - target.z);
      const dTail = Math.hypot(b.x - tailX, b.y - tailY, b.z - tailZ);
      if (Math.min(dPlane, dTail) <= HIT_RADIUS) {
        this.applyHit(targetIdx);
        continue;
      }
      survivors.push(b);
    }
    this.bullets = survivors;

    if (this.timeLeft <= 0 && this.phase === 'fighting') {
      const winnerIdx: 0 | 1 =
        this.fighters[0].balloons >= this.fighters[1].balloons ? 0 : 1;
      this.concludeMatch(winnerIdx);
    }
  }

  private applyHit(targetIdx: 0 | 1): void {
    const target = this.fighters[targetIdx];
    const attacker = this.fighters[targetIdx === 0 ? 1 : 0];
    if (target.shieldTimer > 0) {
      this.lastCallout = 'SHIELD!';
      this.events.push({ type: 'SHIELD_BLOCK', targetIndex: targetIdx });
      return;
    }
    target.balloons = Math.max(0, target.balloons - 1);
    target.shieldTimer = SHIELD_DURATION_SEC;
    attacker.shotsHit += 1;
    this.lastCallout = target.balloons === 0 ? 'KO!' : 'POP!';
    this.events.push({
      type: 'BALLOON_POP',
      targetIndex: targetIdx,
      remaining: target.balloons,
      x: target.x,
      y: target.y,
      z: target.z,
    });
    if (target.balloons === 0) {
      this.concludeMatch(targetIdx === 0 ? 1 : 0);
    }
  }

  private concludeMatch(winnerIdx: 0 | 1): void {
    const winner = this.fighters[winnerIdx];
    if (this.tournament) {
      const s0 = this.fighters[0].balloons;
      const s1 = this.fighters[1].balloons;
      const res = recordBracketMatchWinner(
        this.tournament,
        {
          playerId: winner.playerId,
          name: winner.name,
          characterId: winner.characterId,
          themeColor: winner.themeColor,
        },
        s0,
        s1,
        4.5,
      );
      if (res.finished) {
        this.winnerPlayerId = this.tournament.championId;
        this.phase = 'game_over';
        this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
      } else {
        this.phase = 'bracket_between';
      }
      return;
    }
    this.winnerPlayerId = winner.playerId;
    this.phase = 'game_over';
    this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
  }

  public getSnapshot(): DogfightSnapshot {
    return {
      phase: this.phase,
      timeLeft: this.timeLeft,
      fighters: [{ ...this.fighters[0] }, { ...this.fighters[1] }],
      bullets: this.bullets.map((b) => ({ ...b })),
      tournament: cloneTournamentBracket(this.tournament),
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
      winnerPlayerId: this.winnerPlayerId,
    };
  }

  public drainEvents(): DogfightEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    // Pure JS module
  }
}
