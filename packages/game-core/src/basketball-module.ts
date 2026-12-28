import {
  type BasketballShotPayload,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const BASKETBALL_CONSTANTS = {
  HOOP_X: 0,
  HOOP_Y: 3.05,
  HOOP_Z: -4.2,
  BACKBOARD_Z: -4.62,
  BALL_RADIUS: 0.12,
  RELEASE_Y: 1.48,
  BALLS_PER_RACK: 3, // Last ball on regular racks is golden; ALL 3 balls on chosen Money Rack are golden (2 pts each!)
  IDEAL_POWER: 0.72,
  GRAB_DURATION_S: 0.28,
  FLIGHT_DURATION_S: 0.86,
  RESULT_PAUSE_S: 0.72,
  RIM_RADIUS: 0.265,
  RIM_TUBE_RADIUS: 0.022,
  BACKBOARD_PLANE_Z: -4.56,
  GRAVITY: 9.81,
} as const;

export interface BasketballSpotDef {
  index: number;
  name: string;
  x: number;
  z: number;
}

/** 5 iconic 3-point arc shootout racks around the Sunset Rooftop Street Court (behind the R=4.05m arc). */
export const BASKETBALL_SPOTS: readonly BasketballSpotDef[] = [
  { index: 0, name: 'Left Corner', x: -4.32, z: -3.65 },
  { index: 1, name: 'Left Wing', x: -3.12, z: -1.08 },
  { index: 2, name: 'Top of Key', x: 0.0, z: 0.22 },
  { index: 3, name: 'Right Wing', x: 3.12, z: -1.08 },
  { index: 4, name: 'Right Corner', x: 4.32, z: -3.65 },
] as const;

export type ShotOutcomeKind = 'swish' | 'bank' | 'money' | 'rim_out' | 'airball';

export interface ShotOutcome {
  made: boolean;
  points: number;
  kind: ShotOutcomeKind;
  callout: string;
  landX: number;
  landZ: number;
  pureSwish?: boolean;
}

export function evaluateBasketballShot(
  shot: BasketballShotPayload,
  isMoneyBall: boolean,
): ShotOutcome {
  const errAim = Math.abs(shot.aimAngleRad);
  const errPow = shot.power - BASKETBALL_CONSTANTS.IDEAL_POWER;
  const absPow = Math.abs(errPow);

  // Clean swish window (generous & fun party tuning!)
  if (errAim <= 0.085 && absPow <= 0.11) {
    return {
      made: true,
      points: isMoneyBall ? 2 : 1,
      kind: isMoneyBall ? 'money' : 'swish',
      callout: isMoneyBall ? 'MONEY BALL! +2' : 'SWISH! +1',
      landX: BASKETBALL_CONSTANTS.HOOP_X,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z,
    };
  }

  // Bank shot window (slightly long, straight!)
  if (errAim <= 0.095 && errPow > 0.11 && errPow <= 0.21) {
    return {
      made: true,
      points: isMoneyBall ? 2 : 1,
      kind: isMoneyBall ? 'money' : 'bank',
      callout: isMoneyBall ? 'BANK MONEY! +2' : 'BANK SHOT! +1',
      landX: BASKETBALL_CONSTANTS.HOOP_X,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z - 0.12,
    };
  }

  // Rim bounce out
  if (errAim <= 0.18 && absPow <= 0.26) {
    return {
      made: false,
      points: 0,
      kind: 'rim_out',
      callout: 'RIM OUT!',
      landX: Math.sign(shot.aimAngleRad || 1) * 0.65,
      landZ: BASKETBALL_CONSTANTS.HOOP_Z + 0.85,
    };
  }

  // Airball miss
  return {
    made: false,
    points: 0,
    kind: 'airball',
    callout: 'AIRBALL!',
    landX: Math.sin(shot.aimAngleRad) * 2.2,
    landZ: BASKETBALL_CONSTANTS.HOOP_Z + (errPow < 0 ? 1.45 : -0.9),
  };
}

export interface BasketballPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface BasketballConfig {
  players: BasketballPlayerConfig[];
}

export interface BasketballPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  moneyRackIndex: number | null; // 0..4 chosen from overhead court picker!
  rackScores: Array<number | null>; // length 5
  totalScore: number;
  streak: number;
  makes: number;
  attempts: number;
}

export type BasketballPhase =
  | 'pick_money_rack'
  | 'ready'
  | 'grabbing'
  | 'holding'
  | 'flying'
  | 'result'
  | 'game_over';

export interface BasketballSnapshot {
  phase: BasketballPhase;
  spotIndex: number; // 0..4
  spotName: string;
  spotPos: { x: number; z: number };
  ballInRack: number; // 1..3
  isMoneyBall: boolean;
  moneyRackIndex: number | null;
  hoveredRackIndex: number | null;
  grabProgress: number; // 0..1 pickup animation progress
  rackBallsRemaining: [number, number, number, number, number];
  activePlayerIndex: number;
  activePlayerId: string;
  players: BasketballPlayerSnapshot[];
  aimAngleRad: number;
  powerPreview: number;
  ballPos: { x: number; y: number; z: number };
  ballRotX: number;
  ballVisible: boolean;
  lastCallout: string | null;
  lastOutcome: ShotOutcome | null;
  isGameFinished: boolean;
}

export type BasketballInput =
  | { type: 'HOVER_RACK'; rackIndex: number | null }
  | { type: 'SELECT_MONEY_RACK'; rackIndex: number }
  | { type: 'GRAB_BALL' }
  | { type: 'DROP_BALL' }
  | { type: 'AIM_UPDATE'; aimAngleRad: number; powerPreview?: number }
  | { type: 'BASKETBALL_SHOT'; shot: BasketballShotPayload }
  | { type: 'RESET_GAME'; players?: BasketballPlayerConfig[] };

export type BasketballEvent =
  | { type: 'MONEY_RACK_SELECTED'; playerId: string; rackIndex: number }
  | { type: 'BALL_GRABBED'; playerId: string; isMoneyBall: boolean }
  | { type: 'BALL_SHOT'; playerId: string; isMoneyBall: boolean }
  | { type: 'RIM_BOUNCE'; playerId: string }
  | { type: 'BACKBOARD_HIT'; playerId: string }
  | { type: 'BASKET_SCORED'; playerId: string; outcome: ShotOutcome }
  | { type: 'SHOT_MISSED'; playerId: string; outcome: ShotOutcome }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: BasketballPlayerSnapshot[] };

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class BasketballSportModule
  implements SportModule<BasketballConfig, BasketballInput, BasketballSnapshot, BasketballEvent>
{
  public readonly id = 'basketball';
  public readonly name = 'Basketball';

  private players: BasketballPlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private spotIndex = 0;
  private ballInRack = 1;
  private phase: BasketballPhase = 'pick_money_rack';
  private phaseTimer = 0;
  private hoveredRackIndex: number | null = null;
  private grabProgress = 0;
  private rackBallsRemaining: [number, number, number, number, number] = [3, 3, 3, 3, 3];

  private aimAngleRad = 0;
  private powerPreview = 0;
  private ballPos: { x: number; y: number; z: number } = { x: -3.6, y: 1.48, z: -2.9 };
  private ballVel: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
  private ballRotX = 0;
  private ballVisible = false;
  private flightElapsed = 0;
  private hitRim = false;
  private hitBackboard = false;
  private scored = false;
  private rimSoundCooldown = 0;
  private physicsAccum = 0;

  private lastOutcome: ShotOutcome | null = null;
  private lastCallout: string | null = null;
  private events: BasketballEvent[] = [];

  public async init(config?: BasketballConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: BasketballConfig): void {
    const list: BasketballPlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      moneyRackIndex: null,
      rackScores: [null, null, null, null, null],
      totalScore: 0,
      streak: 0,
      makes: 0,
      attempts: 0,
    }));
    this.activePlayerIndex = 0;
    this.spotIndex = 0;
    this.ballInRack = 1;
    this.phase = 'pick_money_rack';
    this.phaseTimer = 0;
    this.hoveredRackIndex = null;
    this.grabProgress = 0;
    this.rackBallsRemaining = [3, 3, 3, 3, 3];
    this.aimAngleRad = 0;
    this.powerPreview = 0;
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.ballVisible = false;
    this.flightElapsed = 0;
    this.hitRim = false;
    this.hitBackboard = false;
    this.scored = false;
    this.rimSoundCooldown = 0;
    this.physicsAccum = 0;
    this.lastOutcome = null;
    this.lastCallout = null;
    this.events = [];
    this.parkBallAtSpot();
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<BasketballPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private isCurrentBallMoney(): boolean {
    const active = this.players[this.activePlayerIndex];
    if (active?.moneyRackIndex !== null && active?.moneyRackIndex !== undefined && this.spotIndex === active.moneyRackIndex) {
      return true;
    }
    return this.ballInRack === BASKETBALL_CONSTANTS.BALLS_PER_RACK;
  }

  private parkBallAtSpot(): void {
    const s = BASKETBALL_SPOTS[this.spotIndex]!;
    this.ballPos = { x: s.x, y: BASKETBALL_CONSTANTS.RELEASE_Y, z: s.z };
    this.ballVel = { x: 0, y: 0, z: 0 };
  }

  public applyInput(input: BasketballInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'HOVER_RACK') {
      if (this.phase !== 'pick_money_rack') return;
      this.hoveredRackIndex =
        input.rackIndex === null
          ? null
          : clamp(Math.round(input.rackIndex), 0, BASKETBALL_SPOTS.length - 1);
      return;
    }
    if (input.type === 'SELECT_MONEY_RACK') {
      if (this.phase !== 'pick_money_rack') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;
      const idx = clamp(Math.round(input.rackIndex), 0, BASKETBALL_SPOTS.length - 1);
      active.moneyRackIndex = idx;
      this.hoveredRackIndex = null;
      this.phase = 'ready';
      this.phaseTimer = 0;
      this.grabProgress = 0;
      this.lastCallout = `MONEY RACK: ${BASKETBALL_SPOTS[idx]!.name.toUpperCase()}!`;
      this.events.push({ type: 'MONEY_RACK_SELECTED', playerId: active.playerId, rackIndex: idx });
      return;
    }
    if (input.type === 'GRAB_BALL') {
      if (this.phase !== 'ready') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;
      this.rackBallsRemaining[this.spotIndex] = Math.max(
        0,
        this.rackBallsRemaining[this.spotIndex]! - 1,
      );
      this.phase = 'grabbing';
      this.phaseTimer = 0;
      this.grabProgress = 0;
      this.ballVisible = true;
      this.events.push({
        type: 'BALL_GRABBED',
        playerId: active.playerId,
        isMoneyBall: this.isCurrentBallMoney(),
      });
      return;
    }
    if (input.type === 'DROP_BALL') {
      if (this.phase !== 'grabbing' && this.phase !== 'holding') return;
      this.rackBallsRemaining[this.spotIndex] = Math.min(
        BASKETBALL_CONSTANTS.BALLS_PER_RACK,
        this.rackBallsRemaining[this.spotIndex]! + 1,
      );
      this.powerPreview = 0;
      this.grabProgress = 0;
      this.ballVisible = false;
      this.phase = 'ready';
      this.phaseTimer = 0;
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'ready' && this.phase !== 'grabbing' && this.phase !== 'holding') return;
      this.aimAngleRad = clamp(input.aimAngleRad, -0.42, 0.42);
      if (input.powerPreview !== undefined) {
        this.powerPreview = clamp(input.powerPreview, 0, 1);
      }
      return;
    }
    if (input.type === 'BASKETBALL_SHOT') {
      if (this.phase !== 'ready' && this.phase !== 'grabbing' && this.phase !== 'holding') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      if (this.phase === 'ready') {
        this.rackBallsRemaining[this.spotIndex] = Math.max(
          0,
          this.rackBallsRemaining[this.spotIndex]! - 1,
        );
      }

      const isMoney = this.isCurrentBallMoney();
      this.parkBallAtSpot();

      // Compute true 3D ballistic launch velocity from spot -> hoop rotated by live aimAngleRad!
      const spot = BASKETBALL_SPOTS[this.spotIndex]!;
      const dx = BASKETBALL_CONSTANTS.HOOP_X - spot.x;
      const dz = BASKETBALL_CONSTANTS.HOOP_Z - spot.z;
      const dist = Math.hypot(dx, dz) || 1;
      const fx = dx / dist;
      const fz = dz / dist;
      const cosA = Math.cos(input.shot.aimAngleRad);
      const sinA = Math.sin(input.shot.aimAngleRad);
      const dirX = fx * cosA - fz * sinA;
      const dirZ = fx * sinA + fz * cosA;

      const tIdeal = 1.18;
      const vHorizIdeal = (dist + 0.02) / tIdeal;
      const vyIdeal =
        (BASKETBALL_CONSTANTS.HOOP_Y -
          BASKETBALL_CONSTANTS.RELEASE_Y +
          0.5 * BASKETBALL_CONSTANTS.GRAVITY * tIdeal * tIdeal) /
        tIdeal;
      const dp = input.shot.power - BASKETBALL_CONSTANTS.IDEAL_POWER;
      const hScale = 1 + dp * 0.28;
      const vScale = 1 + dp * 0.14;

      this.ballVel = {
        x: dirX * vHorizIdeal * hScale,
        y: vyIdeal * vScale,
        z: dirZ * vHorizIdeal * hScale,
      };
      this.ballVisible = true;
      this.flightElapsed = 0;
      this.hitRim = false;
      this.hitBackboard = false;
      this.scored = false;
      this.rimSoundCooldown = 0;
      this.physicsAccum = 0;
      this.powerPreview = 0;
      this.grabProgress = 0;
      this.phase = 'flying';
      this.phaseTimer = 0;
      this.events.push({ type: 'BALL_SHOT', playerId: active.playerId, isMoneyBall: isMoney });
    }
  }

  private stepBallPhysics(dt: number): void {
    if (!this.ballVisible) return;
    const active = this.players[this.activePlayerIndex];
    const playerId = active?.playerId ?? '';
    // Fixed 240Hz deterministic physics so 20 FPS TVs & 120 FPS monitors behave 100% identically!
    const fixedDt = 1 / 240;
    this.physicsAccum += dt;
    const g = BASKETBALL_CONSTANTS.GRAVITY;
    const rBall = BASKETBALL_CONSTANTS.BALL_RADIUS;
    const rRim = BASKETBALL_CONSTANTS.RIM_RADIUS;
    const rTube = BASKETBALL_CONSTANTS.RIM_TUBE_RADIUS;
    const minRimDist = rBall + rTube;
    const hoopX = BASKETBALL_CONSTANTS.HOOP_X;
    const hoopY = BASKETBALL_CONSTANTS.HOOP_Y;
    const hoopZ = BASKETBALL_CONSTANTS.HOOP_Z;
    const zPlane = BASKETBALL_CONSTANTS.BACKBOARD_PLANE_Z;

    while (this.physicsAccum >= fixedDt) {
      this.physicsAccum -= fixedDt;
      const subDt = fixedDt;
      this.rimSoundCooldown = Math.max(0, this.rimSoundCooldown - subDt);
      const prevY = this.ballPos.y;
      const prevZ = this.ballPos.z;

      this.ballVel.y -= g * subDt;
      this.ballPos.x += this.ballVel.x * subDt;
      this.ballPos.y += this.ballVel.y * subDt;
      this.ballPos.z += this.ballVel.z * subDt;
      this.ballRotX -= subDt * (8 + Math.hypot(this.ballVel.x, this.ballVel.z));

      // 1. Backboard collision (generous streetball backboard plane!)
      if (
        Math.abs(this.ballPos.x) <= 0.95 &&
        this.ballPos.y >= 2.85 &&
        this.ballPos.y <= 4.05 &&
        this.ballPos.z - rBall < zPlane &&
        prevZ - rBall >= zPlane - 0.2 &&
        this.ballVel.z < 0
      ) {
        this.ballPos.z = zPlane + rBall;
        this.ballVel.z = -this.ballVel.z * 0.34;
        this.ballVel.x *= 0.82;
        this.ballVel.y *= 0.86;
        if ((!this.hitBackboard || this.rimSoundCooldown <= 0) && playerId) {
          this.events.push({ type: 'BACKBOARD_HIT', playerId });
          this.rimSoundCooldown = 0.1;
        }
        this.hitBackboard = true;
      }

      // 2. Circular Iron Rim Torus collision (skipped once ball passes through net!)
      if (!this.scored) {
        const rx = this.ballPos.x - hoopX;
        const rz = this.ballPos.z - hoopZ;
        const rDist = Math.hypot(rx, rz);
        if (rDist > 0.001) {
          const cx = hoopX + (rx / rDist) * rRim;
          const cz = hoopZ + (rz / rDist) * rRim;
          const nx = this.ballPos.x - cx;
          const ny = this.ballPos.y - hoopY;
          const nz = this.ballPos.z - cz;
          const d = Math.hypot(nx, ny, nz);
          if (d < minRimDist && d > 0.0001) {
            const unx = nx / d;
            const uny = ny / d;
            const unz = nz / d;
            this.ballPos.x = cx + unx * minRimDist;
            this.ballPos.y = hoopY + uny * minRimDist;
            this.ballPos.z = cz + unz * minRimDist;
            const vn = this.ballVel.x * unx + this.ballVel.y * uny + this.ballVel.z * unz;
            if (vn < 0) {
              const e = 0.55;
              // Decompose velocity into normal + tangential for realistic rim spin/bounce damping
              const tx = this.ballVel.x - vn * unx;
              const ty = this.ballVel.y - vn * uny;
              const tz = this.ballVel.z - vn * unz;
              this.ballVel.x = tx * 0.86 - vn * e * unx;
              this.ballVel.y = ty * 0.86 - vn * e * uny;
              this.ballVel.z = tz * 0.86 - vn * e * unz;
            }
            this.hitRim = true;
            if (this.rimSoundCooldown <= 0 && playerId) {
              this.events.push({ type: 'RIM_BOUNCE', playerId });
              this.rimSoundCooldown = 0.09;
            }
          }
        }
      }

      // 3. Scoring cylinder check (ball falling cleanly downward through hoop plane!)
      if (!this.scored && prevY >= hoopY && this.ballPos.y < hoopY && this.ballVel.y < 0) {
        const rDist = Math.hypot(this.ballPos.x - hoopX, this.ballPos.z - hoopZ);
        if (rDist <= rRim - 0.015) {
          this.scored = true;
          this.ballVel.x *= 0.22;
          this.ballVel.z *= 0.22;
          this.ballVel.y = Math.max(this.ballVel.y * 0.65, -3.5);
          const isMoney = this.isCurrentBallMoney();
          const kind: ShotOutcomeKind = isMoney ? 'money' : this.hitBackboard ? 'bank' : 'swish';
          const callout = isMoney
            ? this.hitBackboard
              ? 'BANK MONEY! +2'
              : 'MONEY BALL! +2'
            : this.hitBackboard
              ? 'BANK SHOT! +1'
              : this.hitRim
                ? 'RIM IN! +1'
                : 'SWISH! +1';
          this.finishShot({
            made: true,
            points: isMoney ? 2 : 1,
            kind,
            callout,
            landX: this.ballPos.x,
            landZ: this.ballPos.z,
            pureSwish: !this.hitRim && !this.hitBackboard,
          });
        }
      }

      // 4. Floor touch -> eliminate ball immediately to save rendering resources!
      if (this.ballPos.y <= rBall) {
        this.ballPos.y = rBall;
        this.ballVisible = false;
        if (!this.scored && this.phase === 'flying') {
          const hitMetal = this.hitRim || this.hitBackboard;
          this.finishShot({
            made: false,
            points: 0,
            kind: hitMetal ? 'rim_out' : 'airball',
            callout: hitMetal ? 'RIM OUT!' : 'AIRBALL!',
            landX: this.ballPos.x,
            landZ: this.ballPos.z,
          });
        }
        return;
      }
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'grabbing') {
      this.phaseTimer += dt;
      this.grabProgress = clamp(this.phaseTimer / BASKETBALL_CONSTANTS.GRAB_DURATION_S, 0, 1);
      if (this.phaseTimer >= BASKETBALL_CONSTANTS.GRAB_DURATION_S) {
        this.grabProgress = 1;
        this.phase = 'holding';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.phase === 'flying') {
      this.flightElapsed += dt;
      this.stepBallPhysics(dt);
      if (this.phase === 'flying' && this.flightElapsed >= 2.8) {
        this.ballVisible = false;
        const hitMetal = this.hitRim || this.hitBackboard;
        this.finishShot({
          made: false,
          points: 0,
          kind: hitMetal ? 'rim_out' : 'airball',
          callout: hitMetal ? 'RIM OUT!' : 'AIRBALL!',
          landX: this.ballPos.x,
          landZ: this.ballPos.z,
        });
      }
      return;
    }

    if (this.phase === 'result') {
      // Let ball continue bouncing/falling under gravity until it hits the floor & disappears!
      if (this.ballVisible) {
        this.stepBallPhysics(dt);
      }
      this.phaseTimer += dt;
      if (this.phaseTimer >= BASKETBALL_CONSTANTS.RESULT_PAUSE_S && !this.ballVisible) {
        this.advanceAfterShot();
      } else if (this.phaseTimer >= 1.8) {
        this.ballVisible = false;
        this.advanceAfterShot();
      }
    }
  }

  private finishShot(out: ShotOutcome): void {
    const active = this.players[this.activePlayerIndex]!;
    active.attempts++;
    const curRack = active.rackScores[this.spotIndex] ?? 0;
    if (out.made) {
      active.makes++;
      active.streak++;
      active.totalScore += out.points;
      active.rackScores[this.spotIndex] = curRack + out.points;
      this.events.push({ type: 'BASKET_SCORED', playerId: active.playerId, outcome: out });
    } else {
      active.streak = 0;
      active.rackScores[this.spotIndex] = curRack;
      this.events.push({ type: 'SHOT_MISSED', playerId: active.playerId, outcome: out });
    }
    this.lastOutcome = out;
    this.lastCallout = out.callout;
    this.phase = 'result';
    this.phaseTimer = 0;
  }

  private advanceAfterShot(): void {
    this.phaseTimer = 0;
    this.grabProgress = 0;
    this.ballVisible = false;
    if (this.ballInRack < BASKETBALL_CONSTANTS.BALLS_PER_RACK) {
      this.ballInRack++;
      this.phase = 'ready';
      this.parkBallAtSpot();
      return;
    }

    this.ballInRack = 1;
    if (this.spotIndex + 1 < BASKETBALL_SPOTS.length) {
      this.spotIndex++;
      this.phase = 'ready';
      this.parkBallAtSpot();
      return;
    }

    this.spotIndex = 0;
    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.rackBallsRemaining = [3, 3, 3, 3, 3];
      this.hoveredRackIndex = null;
      this.phase = 'pick_money_rack';
      this.parkBallAtSpot();
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rackScores: [...p.rackScores] })),
    });
  }

  public getSnapshot(): BasketballSnapshot {
    const spot = BASKETBALL_SPOTS[this.spotIndex]!;
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      spotIndex: this.spotIndex,
      spotName: spot.name,
      spotPos: { x: spot.x, z: spot.z },
      ballInRack: this.ballInRack,
      isMoneyBall: this.isCurrentBallMoney(),
      moneyRackIndex: active?.moneyRackIndex ?? null,
      hoveredRackIndex: this.hoveredRackIndex,
      grabProgress: this.grabProgress,
      rackBallsRemaining: [...this.rackBallsRemaining] as [number, number, number, number, number],
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rackScores: [...p.rackScores] })),
      aimAngleRad: this.aimAngleRad,
      powerPreview: this.powerPreview,
      ballPos: { ...this.ballPos },
      ballRotX: this.ballRotX,
      ballVisible: this.ballVisible,
      lastCallout: this.lastCallout,
      lastOutcome: this.lastOutcome,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): BasketballEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
