import {
  type ArcheryReleasePayload,
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const ARCHERY_CONSTANTS = {
  MAX_ROUNDS: 4,
  ARROWS_PER_TURN: 3,
  TARGET_RADIUS_M: 0.61, // Olympic 122cm target face
  BULLSEYE_X_RADIUS_M: 0.045,
  SHOOTER_Z: 0.0,
  TARGET_CENTER_Y: 1.32,
  RELEASE_Y: 1.24,
  FLIGHT_DURATION_MIN_S: 0.42,
  FLIGHT_DURATION_MAX_S: 0.62,
  IMPACT_PAUSE_S: 0.56,
  ROUND_TURN_PAUSE_S: 0.85,
} as const;

export interface ArcheryRoundCondition {
  round: number;
  distanceM: number;
  windX: number; // m/s (+ right, - left)
  windY: number; // m/s (+ updraft, - downdraft)
  windSpeed: number; // m/s magnitude
  windLabel: string;
}

const ARCHERY_ROUND_DISTANCES = [12, 16, 20, 24] as const;

const EIGHT_WAY_ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'] as const;

function formatWindLabel(windX: number, windY: number): string {
  const speed = Math.hypot(windX, windY);
  if (speed < 0.35) return 'CALM';
  const angle = Math.atan2(windY, windX); // 0=+X right, +PI/2=+Y up
  const sector = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  const arrow = EIGHT_WAY_ARROWS[sector]!;
  const tier =
    speed >= 4.4 ? 'GALE' : speed >= 3.2 ? 'STRONG' : speed >= 2.0 ? 'GUST' : 'BREEZE';
  return `${tier} ${arrow}`;
}

function makeWindCondition(round: number, distanceM: number, windX: number, windY: number): ArcheryRoundCondition {
  const wx = Number(clamp(windX, -5.0, 5.0).toFixed(1));
  const wy = Number(clamp(windY, -5.0, 5.0).toFixed(1));
  return {
    round,
    distanceM,
    windX: wx,
    windY: wy,
    windSpeed: Number(Math.hypot(wx, wy).toFixed(1)),
    windLabel: formatWindLabel(wx, wy),
  };
}

/** Fallback round metadata (actual matches generate fresh randomized per-arrow diagonal gusts). */
export const ARCHERY_ROUND_CONDITIONS: readonly ArcheryRoundCondition[] = [
  makeWindCondition(1, 12, 0.0, 0.0),
  makeWindCondition(2, 16, 1.6, 0.9),
  makeWindCondition(3, 20, -2.5, -1.6),
  makeWindCondition(4, 24, 3.3, 2.2),
] as const;

/**
 * Generates a fresh 4-round x 3-arrow randomized diagonal wind schedule per match.
 * Every player in the same match faces identical conditions on `(round, arrowInTurn)` for fairness.
 * Horizontal component always predominates (`|windX| > |windY|`, within ±38° of East/West),
 * with ~75% crisp diagonal gusts and consecutive arrows shifting by >= 38°.
 */
function generateMatchWinds(): ArcheryRoundCondition[][] {
  const ranges: ReadonlyArray<readonly [number, number]> = [
    [0.9, 2.2],
    [1.8, 3.5],
    [2.8, 4.8],
    [3.6, 5.4],
  ];

  const schedule: ArcheryRoundCondition[][] = [];
  let prevAngle: number | null = null;

  for (let r = 0; r < ARCHERY_CONSTANTS.MAX_ROUNDS; r++) {
    const distanceM = ARCHERY_ROUND_DISTANCES[r] ?? 24;
    const [minSpd, maxSpd] = ranges[r] ?? [3.0, 5.0];
    const arrows: ArcheryRoundCondition[] = [];

    for (let a = 0; a < ARCHERY_CONSTANTS.ARROWS_PER_TURN; a++) {
      let angleRad = 0;
      for (let attempt = 0; attempt < 20; attempt++) {
        const baseDeg = Math.random() < 0.5 ? 0 : 180; // East or West
        const signY = Math.random() < 0.5 ? 1 : -1;
        const elevDeg =
          Math.random() < 0.75
            ? 18 + Math.random() * 20 // diagonal: ±[18°, 38°]
            : Math.random() * 18;     // near-horizontal: ±[0°, 18°]
        const cand = ((baseDeg + signY * elevDeg) * Math.PI) / 180;
        if (prevAngle === null) {
          angleRad = cand;
          break;
        }
        let delta = Math.abs(cand - prevAngle);
        while (delta > Math.PI) delta = Math.abs(delta - Math.PI * 2);
        if (delta >= (38 * Math.PI) / 180) {
          angleRad = cand;
          break;
        }
        angleRad = cand;
      }
      prevAngle = angleRad;
      const spd = minSpd + Math.random() * (maxSpd - minSpd);
      arrows.push(
        makeWindCondition(
          r + 1,
          distanceM,
          Math.cos(angleRad) * spd,
          Math.sin(angleRad) * spd,
        ),
      );
    }
    schedule.push(arrows);
  }
  return schedule;
}

export interface ArcheryArrowHit {
  x: number; // target face local X (m)
  y: number; // target face local Y (m)
  score: number; // 0..10
  isX: boolean; // inner 10-ring bullseye
  ringColor: 'gold' | 'red' | 'blue' | 'black' | 'white' | 'miss';
  label: string;
}

export function scoreArcheryHit(x: number, y: number): ArcheryArrowHit {
  const dist = Math.hypot(x, y);
  const rMax = ARCHERY_CONSTANTS.TARGET_RADIUS_M;
  if (dist > rMax) {
    return { x, y, score: 0, isX: false, ringColor: 'miss', label: 'MISS' };
  }
  const ringWidth = rMax / 10;
  const ringIdx = Math.min(9, Math.floor(dist / ringWidth));
  const score = 10 - ringIdx;
  const isX = dist <= ARCHERY_CONSTANTS.BULLSEYE_X_RADIUS_M;
  const ringColor: ArcheryArrowHit['ringColor'] =
    score >= 9
      ? 'gold'
      : score >= 7
        ? 'red'
        : score >= 5
          ? 'blue'
          : score >= 3
            ? 'black'
            : 'white';
  return {
    x,
    y,
    score,
    isX,
    ringColor,
    label: isX ? 'X' : String(score),
  };
}

/** Computes realistic arrow impact accounting for 2D diagonal wind drift & bow draw drop. */
export function computeArrowLanding(
  release: ArcheryReleasePayload,
  distanceM: number,
  windX: number,
  windY = 0,
): { x: number; y: number } {
  // Ideal drawPower is ~0.85; lower draw produces graceful gravity drop
  const powerDelta = 0.85 - release.drawPower;
  const dropY = powerDelta * (distanceM / 18) * 0.42;
  // 2D wind drift scales with distance squared
  const distFactor = distanceM / 20;
  const driftScale = distFactor * distFactor * 0.095;
  const windDriftX = windX * driftScale;
  const windDriftY = windY * driftScale;
  return {
    x: clamp(release.aimX + windDriftX, -1.1, 1.1),
    y: clamp(release.aimY + windDriftY - dropY, -1.1, 1.1),
  };
}

export interface ArcheryPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface ArcheryConfig {
  players: ArcheryPlayerConfig[];
}

export interface ArcheryArrowRecord {
  x: number;
  y: number;
  score: number;
  isX: boolean;
  label: string;
  themeColor: ThemeColorId;
}

export interface ArcheryPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  rounds: Array<Array<ArcheryArrowRecord>>;
  currentTurnScore: number;
  totalScore: number;
  xCount: number;
}

export type ArcheryPhase = 'aiming' | 'flying' | 'impact' | 'turn_pause' | 'game_over';

export interface ArcherySnapshot {
  phase: ArcheryPhase;
  round: number;
  maxRounds: number;
  distanceM: number;
  windX: number;
  windY: number;
  windSpeed: number;
  windLabel: string;
  arrowInTurn: number; // 1..3
  activePlayerIndex: number;
  activePlayerId: string;
  players: ArcheryPlayerSnapshot[];
  aimX: number;
  aimY: number;
  drawPreview: number;
  flyingArrow: {
    active: boolean;
    progress: number;
    startPos: { x: number; y: number; z: number };
    endPos: { x: number; y: number; z: number };
    pos: { x: number; y: number; z: number };
    pitchRad: number;
    yawRad: number;
    themeColor: ThemeColorId;
  };
  stuckArrows: ArcheryArrowRecord[];
  lastHit: ArcheryArrowHit | null;
  lastCallout: string | null;
  isGameFinished: boolean;
}

export type ArcheryInput =
  | { type: 'AIM_UPDATE'; aimX: number; aimY: number; drawPreview?: number }
  | { type: 'ARCHERY_RELEASE'; release: ArcheryReleasePayload }
  | { type: 'RESET_GAME'; players?: ArcheryPlayerConfig[] };

export type ArcheryEvent =
  | { type: 'ARROW_LOOSED'; playerId: string; drawPower: number }
  | { type: 'ARROW_HIT'; playerId: string; hit: ArcheryArrowHit; callout: string }
  | { type: 'GAME_OVER'; winnerPlayerId: string; players: ArcheryPlayerSnapshot[] };

const DEFAULT_CHARS: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];

export class ArcherySportModule
  implements SportModule<ArcheryConfig, ArcheryInput, ArcherySnapshot, ArcheryEvent>
{
  public readonly id = 'archery';
  public readonly name = 'Archery';

  private players: ArcheryPlayerSnapshot[] = [];
  private activePlayerIndex = 0;
  private round = 1;
  private arrowInTurn = 1;
  private phase: ArcheryPhase = 'aiming';
  private phaseTimer = 0;
  private flightDuration = 0.48;

  private aimX = 0;
  private aimY = 0;
  private drawPreview = 0;

  private stuckArrows: ArcheryArrowRecord[] = [];
  private pendingHit: ArcheryArrowHit | null = null;
  private lastHit: ArcheryArrowHit | null = null;
  private lastCallout: string | null = null;

  private flyingStart: { x: number; y: number; z: number } = { x: 0, y: ARCHERY_CONSTANTS.RELEASE_Y, z: ARCHERY_CONSTANTS.SHOOTER_Z };
  private flyingEnd: { x: number; y: number; z: number } = { x: 0, y: ARCHERY_CONSTANTS.TARGET_CENTER_Y, z: -12 };
  private flyingPos: { x: number; y: number; z: number } = { x: 0, y: ARCHERY_CONSTANTS.RELEASE_Y, z: ARCHERY_CONSTANTS.SHOOTER_Z };
  private flyingDriftX = 0;
  private flyingDriftY = 0;
  private flyingPitch = 0;
  private flyingYaw = 0;
  private flyingColor: ThemeColorId = 'sky';
  private matchWinds: ArcheryRoundCondition[][] = generateMatchWinds();
  private events: ArcheryEvent[] = [];

  public async init(config?: ArcheryConfig): Promise<void> {
    this.reset(config);
  }

  public reset(config?: ArcheryConfig): void {
    const list: ArcheryPlayerConfig[] = config?.players?.length
      ? config.players
      : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    this.players = list.slice(0, 4).map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? DEFAULT_CHARS[idx % DEFAULT_CHARS.length]!,
      themeColor: p.themeColor ?? DEFAULT_COLORS[idx % DEFAULT_COLORS.length]!,
      rounds: [],
      currentTurnScore: 0,
      totalScore: 0,
      xCount: 0,
    }));
    this.activePlayerIndex = 0;
    this.round = 1;
    this.arrowInTurn = 1;
    this.phase = 'aiming';
    this.phaseTimer = 0;
    this.aimX = 0;
    this.aimY = 0;
    this.drawPreview = 0;
    this.stuckArrows = [];
    this.pendingHit = null;
    this.lastHit = null;
    this.lastCallout = null;
    this.matchWinds = generateMatchWinds();
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<ArcheryPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private getRoundCond(): ArcheryRoundCondition {
    const roundRow = this.matchWinds[Math.min(this.matchWinds.length - 1, Math.max(0, this.round - 1))];
    const arrowCond = roundRow?.[Math.min(roundRow.length - 1, Math.max(0, this.arrowInTurn - 1))];
    return (
      arrowCond ??
      ARCHERY_ROUND_CONDITIONS[
        Math.min(ARCHERY_ROUND_CONDITIONS.length - 1, Math.max(0, this.round - 1))
      ]!
    );
  }

  public applyInput(input: ArcheryInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }
    if (input.type === 'AIM_UPDATE') {
      if (this.phase !== 'aiming') return;
      this.aimX = clamp(input.aimX, -0.78, 0.78);
      this.aimY = clamp(input.aimY, -0.78, 0.78);
      if (input.drawPreview !== undefined) {
        this.drawPreview = clamp(input.drawPreview, 0, 1);
      }
      return;
    }
    if (input.type === 'ARCHERY_RELEASE') {
      if (this.phase !== 'aiming') return;
      const active = this.players[this.activePlayerIndex];
      if (!active) return;

      const cond = this.getRoundCond();
      const landing = computeArrowLanding(input.release, cond.distanceM, cond.windX, cond.windY);
      const hit = scoreArcheryHit(landing.x, landing.y);
      this.pendingHit = hit;

      const distFactor = cond.distanceM / 20;
      const driftScale = distFactor * distFactor * 0.095;
      this.flyingDriftX = cond.windX * driftScale;
      this.flyingDriftY = cond.windY * driftScale;

      this.flyingStart = {
        x: 0.06,
        y: ARCHERY_CONSTANTS.RELEASE_Y,
        z: ARCHERY_CONSTANTS.SHOOTER_Z,
      };
      this.flyingEnd = {
        x: landing.x,
        y: ARCHERY_CONSTANTS.TARGET_CENTER_Y + landing.y,
        z: -cond.distanceM,
      };
      this.flyingPos = { ...this.flyingStart };
      this.flyingColor = active.themeColor;
      this.flightDuration = clamp(
        ARCHERY_CONSTANTS.FLIGHT_DURATION_MIN_S +
          ((cond.distanceM - 12) / 12) *
            (ARCHERY_CONSTANTS.FLIGHT_DURATION_MAX_S - ARCHERY_CONSTANTS.FLIGHT_DURATION_MIN_S),
        0.4,
        0.65,
      );
      this.drawPreview = 0;
      this.phase = 'flying';
      this.phaseTimer = 0;
      this.events.push({
        type: 'ARROW_LOOSED',
        playerId: active.playerId,
        drawPower: input.release.drawPower,
      });
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if (this.phase === 'flying') {
      this.phaseTimer += dt;
      const t = clamp(this.phaseTimer / this.flightDuration, 0, 1);
      const cond = this.getRoundCond();
      const arcH = 0.24 + (cond.distanceM / 24) * 0.42;
      const nextX =
        this.flyingStart.x +
        (this.flyingEnd.x - this.flyingDriftX - this.flyingStart.x) * t +
        this.flyingDriftX * t * t;
      const nextY =
        this.flyingStart.y +
        (this.flyingEnd.y - this.flyingDriftY - this.flyingStart.y) * t +
        this.flyingDriftY * t * t +
        Math.sin(t * Math.PI) * arcH;
      const nextZ = this.flyingStart.z + (this.flyingEnd.z - this.flyingStart.z) * t;

      const dx = nextX - this.flyingPos.x;
      const dy = nextY - this.flyingPos.y;
      const dz = nextZ - this.flyingPos.z;
      if (Math.abs(dz) > 1e-4) {
        this.flyingPitch = Math.atan2(dy, Math.abs(dz));
        this.flyingYaw = Math.atan2(dx, Math.abs(dz));
      }
      this.flyingPos = { x: nextX, y: nextY, z: nextZ };

      if (t >= 1 && this.pendingHit) {
        this.onArrowLanded(this.pendingHit);
      }
      return;
    }

    if (this.phase === 'impact') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= ARCHERY_CONSTANTS.IMPACT_PAUSE_S) {
        this.phaseTimer = 0;
        if (this.arrowInTurn < ARCHERY_CONSTANTS.ARROWS_PER_TURN) {
          this.arrowInTurn++;
          this.phase = 'aiming';
        } else {
          this.phase = 'turn_pause';
        }
      }
      return;
    }

    if (this.phase === 'turn_pause') {
      this.phaseTimer += dt;
      if (this.phaseTimer >= ARCHERY_CONSTANTS.ROUND_TURN_PAUSE_S) {
        this.advanceTurnOrRound();
      }
    }
  }

  private onArrowLanded(hit: ArcheryArrowHit): void {
    const active = this.players[this.activePlayerIndex]!;
    const rec: ArcheryArrowRecord = {
      x: hit.x,
      y: hit.y,
      score: hit.score,
      isX: hit.isX,
      label: hit.label,
      themeColor: active.themeColor,
    };
    const rIdx = this.round - 1;
    if (!active.rounds[rIdx]) active.rounds[rIdx] = [];
    active.rounds[rIdx]!.push(rec);
    active.currentTurnScore += hit.score;
    active.totalScore += hit.score;
    if (hit.isX) active.xCount++;
    if (hit.score > 0) this.stuckArrows.push(rec);

    const turnFinishedPerfect =
      this.arrowInTurn === ARCHERY_CONSTANTS.ARROWS_PER_TURN && active.currentTurnScore === 30;
    const callout = turnFinishedPerfect
      ? 'PERFECT 30!'
      : hit.isX
        ? 'BULLSEYE X!'
        : hit.score === 10
          ? 'GOLD 10!'
          : hit.score === 9
            ? 'GREAT 9!'
            : hit.score === 0
              ? 'MISS!'
              : `${hit.score} PTS`;

    this.lastHit = hit;
    this.lastCallout = callout;
    this.pendingHit = null;
    this.phase = 'impact';
    this.phaseTimer = 0;
    this.events.push({ type: 'ARROW_HIT', playerId: active.playerId, hit, callout });
  }

  private advanceTurnOrRound(): void {
    const cur = this.players[this.activePlayerIndex];
    if (cur) cur.currentTurnScore = 0;
    this.stuckArrows = [];
    this.arrowInTurn = 1;
    this.phaseTimer = 0;

    if (this.activePlayerIndex + 1 < this.players.length) {
      this.activePlayerIndex++;
      this.phase = 'aiming';
      return;
    }

    if (this.round < ARCHERY_CONSTANTS.MAX_ROUNDS) {
      this.activePlayerIndex = 0;
      this.round++;
      this.phase = 'aiming';
      return;
    }

    this.phase = 'game_over';
    const sorted = [...this.players].sort((a, b) => b.totalScore - a.totalScore || b.xCount - a.xCount);
    this.lastCallout = `${sorted[0]?.name ?? 'Winner'} WINS!`;
    this.events.push({
      type: 'GAME_OVER',
      winnerPlayerId: sorted[0]?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rounds: p.rounds.map((r) => [...r]) })),
    });
  }

  public getSnapshot(): ArcherySnapshot {
    const cond = this.getRoundCond();
    const active = this.players[this.activePlayerIndex]!;
    return {
      phase: this.phase,
      round: this.round,
      maxRounds: ARCHERY_CONSTANTS.MAX_ROUNDS,
      distanceM: cond.distanceM,
      windX: cond.windX,
      windY: cond.windY,
      windSpeed: cond.windSpeed,
      windLabel: cond.windLabel,
      arrowInTurn: this.arrowInTurn,
      activePlayerIndex: this.activePlayerIndex,
      activePlayerId: active?.playerId ?? '',
      players: this.players.map((p) => ({ ...p, rounds: p.rounds.map((r) => [...r]) })),
      aimX: this.aimX,
      aimY: this.aimY,
      drawPreview: this.drawPreview,
      flyingArrow: {
        active: this.phase === 'flying',
        progress: this.phase === 'flying' ? clamp(this.phaseTimer / this.flightDuration, 0, 1) : 0,
        startPos: { ...this.flyingStart },
        endPos: { ...this.flyingEnd },
        pos: { ...this.flyingPos },
        pitchRad: this.flyingPitch,
        yawRad: this.flyingYaw,
        themeColor: this.flyingColor,
      },
      stuckArrows: [...this.stuckArrows],
      lastHit: this.lastHit,
      lastCallout: this.lastCallout,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): ArcheryEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
