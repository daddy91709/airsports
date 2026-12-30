import {
  type CharacterId,
  type ChefFlipActionPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export type ChefFlipPhase = 'playing' | 'game_over';
export type ChefDishKind = 'pancake' | 'burger' | 'steak' | 'golden_pancake';

export interface ChefFlipPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface ChefFlipConfig {
  players: ChefFlipPlayerConfig[];
  matchSeconds?: number;
}

export interface ChefStationSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  score: number;
  combo: number;
  dishesServed: number;
  dishKind: ChefDishKind;
  cookProgress: number; // 0..3 catches to serve
  tiltX: number; // -1..1
  tiltY: number; // -1..1
  panFlipAnim: number; // 0..1 upward snap
  foodState: 'cooking' | 'airborne' | 'dropped';
  foodX: number; // horizontal offset in meters relative to station center
  foodZ: number; // depth offset in meters relative to station center
  foodY: number; // height above pan in meters
  foodVx: number;
  foodVz: number;
  foodVy: number;
  panX: number; // player-steered pan X offset
  panZ: number; // player-steered pan Z offset
  foodRotX: number;
  foodSpinRate: number;
  plannedFlips: number;
  respawnTimer: number;
  lastBadge: string | null;
}

export interface ChefFlipSnapshot {
  phase: ChefFlipPhase;
  timeLeft: number;
  chefs: ChefStationSnapshot[];
  lastCallout: string | null;
  isGameFinished: boolean;
  winnerPlayerId: string | null;
}

export type ChefFlipInput =
  | { type: 'PAN_TILT'; playerId: string; tiltX: number; tiltY: number }
  | { type: 'PAN_FLIP'; playerId: string; flip: ChefFlipActionPayload }
  | { type: 'RESET_GAME'; players?: ChefFlipPlayerConfig[] };

export type ChefFlipEvent =
  | { type: 'FOOD_FLIPPED'; playerIndex: number; power: number; flips: number }
  | { type: 'FOOD_CAUGHT'; playerIndex: number; flips: number; combo: number; points: number }
  | { type: 'FOOD_DROPPED'; playerIndex: number }
  | { type: 'DISH_SERVED'; playerIndex: number; dishKind: ChefDishKind; dishesServed: number }
  | { type: 'GAME_OVER'; winnerPlayerId: string | null };

const DISH_ORDER: readonly ChefDishKind[] = ['pancake', 'burger', 'steak', 'golden_pancake'];
const CATCH_LEVEL_THRESHOLD = 0.55;
const CATCH_RADIUS_M = 0.40;
const FLIP_COOLDOWN_SEC = 0.32;
const GRAVITY = -11.5;

/**
 * Simultaneous 1-4 player Chef Flip culinary game module.
 * Flick phone upward to flip (1x/2x/3x) and keep the pan level to catch, build combos, and serve dishes.
 */
export class ChefFlipSportModule
  implements SportModule<ChefFlipConfig, ChefFlipInput, ChefFlipSnapshot, ChefFlipEvent>
{
  public readonly id = 'chefflip';
  public readonly name = 'Chef Flip';

  private phase: ChefFlipPhase = 'playing';
  private matchSeconds = 60;
  private timeLeft = 60;
  private chefs: ChefStationSnapshot[] = [];
  private aiTimers: number[] = [];
  private flipCooldowns: number[] = [];
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private winnerPlayerId: string | null = null;
  private events: ChefFlipEvent[] = [];

  public async init(config?: ChefFlipConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: ChefFlipConfig): void {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    this.matchSeconds = config?.matchSeconds ?? 60;
    this.timeLeft = this.matchSeconds;
    this.phase = 'playing';
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.winnerPlayerId = null;
    this.events = [];

    const raw: ChefFlipPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players.slice(0, 4)
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    const list: Array<ChefFlipPlayerConfig & { isAi: boolean }> = raw.map((p, i) => ({
      ...p,
      characterId: p.characterId ?? defaultChars[i % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[i % defaultColors.length]!,
      isAi: false,
    }));
    if (list.length === 1) {
      const c0 = list[0]!;
      list.push({
        playerId: 'ai_chef',
        name: 'Chef Bot',
        characterId: (c0.characterId === 'burger' ? 'nigiri' : 'burger') as CharacterId,
        themeColor: (c0.themeColor === 'coral' ? 'sky' : 'coral') as ThemeColorId,
        isAi: true,
      });
    }

    this.chefs = list.map((p) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? 'pizza',
      themeColor: p.themeColor ?? 'sky',
      isAi: p.isAi,
      score: 0,
      combo: 0,
      dishesServed: 0,
      dishKind: 'pancake',
      cookProgress: 0,
      tiltX: 0,
      tiltY: 0,
      panFlipAnim: 0,
      foodState: 'cooking',
      foodX: 0,
      foodZ: 0,
      foodY: 0,
      foodVx: 0,
      foodVz: 0,
      foodVy: 0,
      panX: 0,
      panZ: 0,
      foodRotX: 0,
      foodSpinRate: 0,
      plannedFlips: 1,
      respawnTimer: 0,
      lastBadge: null,
    }));
    this.aiTimers = this.chefs.map(() => 1.1);
    this.flipCooldowns = this.chefs.map(() => 0);
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ChefFlipPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const c = this.chefs.find((ch) => ch.playerId === playerId);
    if (!c) return;
    if (meta.name) c.name = meta.name;
    if (meta.characterId) c.characterId = meta.characterId;
    if (meta.themeColor) c.themeColor = meta.themeColor;
  }

  public applyInput(input: ChefFlipInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset({ players: input.players ?? this.chefs, matchSeconds: this.matchSeconds });
      return;
    }
    if (this.phase !== 'playing') return;
    const idx = this.chefs.findIndex((c) => c.playerId === input.playerId);
    if (idx < 0) return;
    const c = this.chefs[idx]!;
    if (input.type === 'PAN_TILT') {
      c.tiltX = clamp(input.tiltX, -1, 1);
      c.tiltY = clamp(input.tiltY, -1, 1);
      c.panX = c.tiltX * 0.52;
      c.panZ = c.tiltY * 0.42;
      if (c.foodState === 'cooking') {
        c.foodX = c.panX;
        c.foodZ = c.panZ;
      }
    } else if (input.type === 'PAN_FLIP') {
      this.launchFlip(idx, input.flip.power, input.flip.spinBoost, input.flip.dirX, input.flip.dirY);
    }
  }

  private launchFlip(
    idx: number,
    rawPower: number,
    rawSpinBoost: number,
    dirX?: number,
    dirY?: number,
  ): void {
    const c = this.chefs[idx]!;
    if (c.foodState !== 'cooking' || (this.flipCooldowns[idx] ?? 0) > 0) return;
    const power = clamp(rawPower, 0.35, 1.0);
    const flips = clamp(Math.round(rawSpinBoost || (power >= 0.85 ? 3 : power >= 0.65 ? 2 : 1)), 1, 3);
    c.foodState = 'airborne';
    c.foodX = c.panX;
    c.foodZ = c.panZ;
    c.foodY = 0.04;
    c.foodVy = 4.4 + power * 3.4;
    c.foodVx = clamp(dirX ?? c.tiltX * 0.8, -1, 1) * (0.45 + power * 0.42);
    c.foodVz = clamp(dirY ?? c.tiltY * 0.8, -1, 1) * (0.38 + power * 0.34);
    const flightTime = (2 * c.foodVy) / Math.abs(GRAVITY);
    c.foodSpinRate = (flips * Math.PI * 2) / Math.max(0.45, flightTime);
    c.foodRotX = 0;
    c.plannedFlips = flips;
    c.panFlipAnim = 1.0;
    this.events.push({ type: 'FOOD_FLIPPED', playerIndex: idx, power, flips });
  }

  public step(dt: number): void {
    const clamped = Math.min(0.05, Math.max(0.001, dt));
    if (this.phase !== 'playing') return;

    this.timeLeft = Math.max(0, this.timeLeft - clamped);
    if (this.calloutTimer > 0) {
      this.calloutTimer -= clamped;
      if (this.calloutTimer <= 0) this.lastCallout = null;
    }

    for (let idx = 0; idx < this.chefs.length; idx++) {
      const c = this.chefs[idx]!;
      c.panFlipAnim = Math.max(0, c.panFlipAnim - clamped * 4.2);
      if ((this.flipCooldowns[idx] ?? 0) > 0) {
        this.flipCooldowns[idx] = Math.max(0, (this.flipCooldowns[idx] ?? 0) - clamped);
      }

      // Gentle friendly AI chef rhythm
      if (c.isAi && c.foodState === 'cooking' && (this.flipCooldowns[idx] ?? 0) <= 0) {
        this.aiTimers[idx] = (this.aiTimers[idx] ?? 1.0) - clamped;
        c.tiltX *= 0.85;
        c.tiltY *= 0.85;
        c.panX = c.tiltX * 0.52;
        c.panZ = c.tiltY * 0.42;
        if (this.aiTimers[idx]! <= 0) {
          this.aiTimers[idx] = 0.95 + (idx % 2) * 0.25;
          const p = (this.timeLeft * 1.7) % 1 > 0.65 ? 0.78 : 0.56;
          this.launchFlip(idx, p, p > 0.7 ? 2 : 1, 0, 0);
        }
      }

      if (c.foodState === 'dropped') {
        c.respawnTimer -= clamped;
        if (c.respawnTimer <= 0) {
          c.foodState = 'cooking';
          c.foodX = c.panX;
          c.foodZ = c.panZ;
          c.foodY = 0;
          c.foodVx = 0;
          c.foodVz = 0;
          c.foodVy = 0;
          c.foodRotX = 0;
          c.lastBadge = null;
        }
        continue;
      }

      if (c.foodState === 'airborne') {
        c.foodVy += GRAVITY * clamped;
        c.foodX += c.foodVx * clamped;
        c.foodZ += c.foodVz * clamped;
        c.foodY += c.foodVy * clamped;
        c.foodRotX += c.foodSpinRate * clamped;

        if (c.foodY <= 0 && c.foodVy < 0) {
          const tiltMag = Math.hypot(c.tiltX, c.tiltY);
          const distFromPan = Math.hypot(c.foodX - c.panX, c.foodZ - c.panZ);
          if (tiltMag <= CATCH_LEVEL_THRESHOLD && distFromPan <= CATCH_RADIUS_M) {
            // Clean level catch inside pan!
            c.foodState = 'cooking';
            c.foodX = c.panX;
            c.foodZ = c.panZ;
            c.foodY = 0;
            c.foodVx = 0;
            c.foodVz = 0;
            c.foodVy = 0;
            c.foodRotX = 0;
            this.flipCooldowns[idx] = FLIP_COOLDOWN_SEC;
            c.combo += 1;
            const dishBonus = c.dishKind === 'golden_pancake' ? 2 : c.dishKind === 'steak' ? 1.5 : 1;
            const pts = Math.round(100 * c.plannedFlips * Math.min(4, 1 + (c.combo - 1) * 0.25) * dishBonus);
            c.score += pts;
            c.cookProgress += 1;
            c.lastBadge = c.plannedFlips >= 3 ? 'TRIPLE!' : c.plannedFlips === 2 ? 'DOUBLE!' : 'NICE!';
            if (c.plannedFlips >= 3) {
              this.lastCallout = 'TRIPLE FLIP!';
              this.calloutTimer = 1.1;
            }
            this.events.push({
              type: 'FOOD_CAUGHT',
              playerIndex: idx,
              flips: c.plannedFlips,
              combo: c.combo,
              points: pts,
            });

            if (c.cookProgress >= 3) {
              c.cookProgress = 0;
              c.dishesServed += 1;
              c.score += 300;
              c.dishKind = DISH_ORDER[c.dishesServed % DISH_ORDER.length]!;
              c.lastBadge = 'SERVED!';
              this.lastCallout = 'PERFECT DISH!';
              this.calloutTimer = 1.3;
              this.events.push({
                type: 'DISH_SERVED',
                playerIndex: idx,
                dishKind: c.dishKind,
                dishesServed: c.dishesServed,
              });
            }
          } else {
            // Pan too tilted OR food drifted off the pan -> dropped!
            c.foodState = 'dropped';
            c.foodY = -0.35;
            c.foodVx = 0;
            c.foodVz = 0;
            c.combo = 0;
            c.cookProgress = 0;
            c.respawnTimer = 0.75;
            c.lastBadge = 'DROP!';
            this.events.push({ type: 'FOOD_DROPPED', playerIndex: idx });
          }
        }
      }
    }

    if (this.timeLeft <= 0) {
      this.phase = 'game_over';
      let best = this.chefs[0] ?? null;
      for (const c of this.chefs) {
        if (best && c.score > best.score) best = c;
      }
      this.winnerPlayerId = best?.playerId ?? null;
      this.events.push({ type: 'GAME_OVER', winnerPlayerId: this.winnerPlayerId });
    }
  }

  public getSnapshot(): ChefFlipSnapshot {
    return {
      phase: this.phase,
      timeLeft: this.timeLeft,
      chefs: this.chefs.map((c) => ({ ...c })),
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
      winnerPlayerId: this.winnerPlayerId,
    };
  }

  public drainEvents(): ChefFlipEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    // Pure JS module
  }
}
