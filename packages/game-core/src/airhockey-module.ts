import {
  type CharacterId,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';
import {
  cloneTournamentBracket,
  createSingleEliminationBracket,
  recordBracketMatchWinner,
  updateBracketMetadata,
  type TournamentBracketSlot,
  type TournamentBracketState,
} from './tournament.js';

export const AIRHOCKEY_CONSTANTS = {
  TABLE_HALF_W: 1.05,
  TABLE_HALF_L: 1.80,
  TABLE_Y: 0.78,
  GOAL_HALF_W: 0.36,
  PUCK_RADIUS: 0.095,
  MALLET_RADIUS: 0.145,
  PUCK_MAX_SPEED: 8.6,
  PUCK_DRAG_PER_S: 0.18,
  POINTS_TO_WIN: 7,
  GOAL_PAUSE_S: 1.25,
  BRACKET_AUTO_ADVANCE_S: 5.0,
} as const;

export interface AirHockeyPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface AirHockeyConfig {
  players: AirHockeyPlayerConfig[];
}

export interface AirHockeyPlayerSnapshot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  score: number;
  malletX: number;
  malletZ: number;
  malletVx: number;
  malletVz: number;
}

export type AirHockeyPhase =
  | 'bracket_intro'
  | 'playing'
  | 'goal_scored'
  | 'bracket_between'
  | 'game_over';

export interface AirHockeySnapshot {
  phase: AirHockeyPhase;
  players: [AirHockeyPlayerSnapshot, AirHockeyPlayerSnapshot];
  puckPos: { x: number; z: number };
  puckVel: { x: number; z: number };
  lastScorerIndex: 0 | 1 | null;
  lastCallout: string | null;
  tournament: TournamentBracketState | null;
  winnerPlayerId: string | null;
  isGameFinished: boolean;
}

export type AirHockeyInput =
  | {
      type: 'MALLET_POSE';
      playerId: string;
      /** Normalized -1..+1 across table width. */
      normX: number;
      /** Normalized -1 (back goal line) .. +1 (center line) within own half. */
      normY: number;
    }
  | { type: 'ADVANCE_BRACKET' }
  | { type: 'RESET_GAME'; players?: AirHockeyPlayerConfig[] };

export type AirHockeyEvent =
  | { type: 'MALLET_HIT'; playerIndex: 0 | 1; speed: number }
  | { type: 'WALL_HIT'; speed: number }
  | { type: 'GOAL_SCORED'; scorerIndex: 0 | 1; callout: string }
  | {
      type: 'GAME_OVER';
      winnerPlayerId: string;
      players: [AirHockeyPlayerSnapshot, AirHockeyPlayerSnapshot];
    };

const AI_CHARS: CharacterId[] = ['hotdog', 'burger', 'nigiri', 'carrot'];

/**
 * Deterministic 240Hz Top-Down Neon Air Hockey SportModule.
 * Supports 1P vs AI, 2P local 1v1, and 3–4P Single-Elimination Tournament Brackets.
 */
export class AirHockeySportModule
  implements SportModule<AirHockeyConfig, AirHockeyInput, AirHockeySnapshot, AirHockeyEvent>
{
  public readonly id = 'airhockey';
  public readonly name = 'Air Hockey';

  private players!: [AirHockeyPlayerSnapshot, AirHockeyPlayerSnapshot];
  private phase: AirHockeyPhase = 'playing';
  private tournament: TournamentBracketState | null = null;
  private targetPos: [{ x: number; z: number }, { x: number; z: number }] = [
    { x: 0, z: 1.38 },
    { x: 0, z: -1.38 },
  ];

  private puckPos = { x: 0, z: 0 };
  private puckVel = { x: 0, z: 0 };
  private physicsAccum = 0;
  private pauseTimer = 0;
  private lastScorerIndex: 0 | 1 | null = null;
  private lastCallout: string | null = 'PLAY!';
  private winnerPlayerId: string | null = null;
  private events: AirHockeyEvent[] = [];
  private aiCornerStuckTimer = 0;
  private aiBackoffTimer = 0;

  constructor() {
    this.reset();
  }

  public async init(config?: AirHockeyConfig): Promise<void> {
    this.reset(config);
  }

  private toSlot(p: AirHockeyPlayerConfig, fallbackIdx: number): TournamentBracketSlot {
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    return {
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[fallbackIdx % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[fallbackIdx % defaultColors.length]!,
    };
  }

  private loadPair(p0: TournamentBracketSlot, p1: TournamentBracketSlot, p1IsAi: boolean): void {
    this.players = [
      {
        playerId: p0.playerId,
        name: p0.name,
        characterId: p0.characterId,
        themeColor: p0.themeColor,
        isAi: false,
        score: 0,
        malletX: 0,
        malletZ: 1.38,
        malletVx: 0,
        malletVz: 0,
      },
      {
        playerId: p1.playerId,
        name: p1.name,
        characterId: p1.characterId,
        themeColor: p1.themeColor,
        isAi: p1IsAi,
        score: 0,
        malletX: 0,
        malletZ: -1.38,
        malletVx: 0,
        malletVz: 0,
      },
    ];
    this.targetPos = [
      { x: 0, z: 1.38 },
      { x: 0, z: -1.38 },
    ];
    this.resetPuck(0);
    this.physicsAccum = 0;
    this.pauseTimer = 0;
    this.lastScorerIndex = null;
    this.aiCornerStuckTimer = 0;
    this.aiBackoffTimer = 0;
  }

  private resetPuck(towardIdx: 0 | 1): void {
    this.puckPos = { x: 0, z: towardIdx === 0 ? 0.35 : -0.35 };
    this.puckVel = { x: 0, z: 0 };
    this.aiCornerStuckTimer = 0;
    this.aiBackoffTimer = 0;
  }

  public reset(config?: AirHockeyConfig): void {
    const rawList: AirHockeyPlayerConfig[] =
      config?.players && config.players.length > 0
        ? config.players
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];

    this.winnerPlayerId = null;
    this.events = [];

    if (rawList.length >= 3) {
      const slots = rawList.slice(0, 4).map((p, i) => this.toSlot(p, i));
      this.tournament = createSingleEliminationBracket(
        slots,
        AIRHOCKEY_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
      );
      const activeMatch = this.tournament.matches[this.tournament.currentMatchIndex];
      this.loadPair(activeMatch.p1!, activeMatch.p2!, false);
      this.phase = 'bracket_intro';
      this.lastCallout = 'TOURNAMENT BRACKET';
      return;
    }

    this.tournament = null;
    const p0 = this.toSlot(rawList[0]!, 0);
    const p1Raw = rawList[1];
    const aiChar = AI_CHARS.find((c) => c !== p0.characterId) ?? 'hotdog';
    const p1: TournamentBracketSlot = p1Raw
      ? this.toSlot(p1Raw, 1)
      : {
          playerId: 'ai_hockey',
          name: 'Chef Hot Dog',
          characterId: aiChar,
          themeColor: p0.themeColor === 'coral' ? 'amber' : 'coral',
        };
    this.loadPair(p0, p1, !p1Raw);
    this.phase = 'playing';
    this.lastCallout = 'FACE OFF!';
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<AirHockeyPlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    updateBracketMetadata(this.tournament, playerId, meta);
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (!p) return;
    if (meta.name) p.name = meta.name;
    if (meta.characterId) p.characterId = meta.characterId;
    if (meta.themeColor) p.themeColor = meta.themeColor;
  }

  private resolveIdx(playerId: string): 0 | 1 | null {
    if (this.players[0].playerId === playerId) return 0;
    if (this.players[1].playerId === playerId) return 1;
    if (this.tournament || !this.players[1].isAi) return null;
    return 0;
  }

  public applyInput(input: AirHockeyInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'ADVANCE_BRACKET') {
      if (this.phase === 'bracket_intro' || this.phase === 'bracket_between') {
        this.phase = 'playing';
        this.lastCallout = 'FACE OFF!';
      }
      return;
    }

    const idx = this.resolveIdx(input.playerId);
    if (idx === null) return;
    const hw = AIRHOCKEY_CONSTANTS.TABLE_HALF_W - AIRHOCKEY_CONSTANTS.MALLET_RADIUS - 0.02;
    const hl = AIRHOCKEY_CONSTANTS.TABLE_HALF_L - AIRHOCKEY_CONSTANTS.MALLET_RADIUS - 0.03;
    const ny = clamp(input.normY, -1, 1);
    const nx = clamp(input.normX, -1, 1);
    const tx = nx * hw;
    // Player 0 occupies near half (+Z), Player 1 occupies far half (-Z)
    const minCenterGap = AIRHOCKEY_CONSTANTS.MALLET_RADIUS + 0.04;
    const tz =
      idx === 0
        ? clamp(hl - ((ny + 1) * 0.5) * (hl - minCenterGap), minCenterGap, hl)
        : clamp(-hl + ((ny + 1) * 0.5) * (hl - minCenterGap), -hl, -minCenterGap);
    this.targetPos[idx] = { x: tx, z: tz };
  }

  private awardGoal(scorerIdx: 0 | 1): void {
    const scorer = this.players[scorerIdx];
    const loserIdx: 0 | 1 = scorerIdx === 0 ? 1 : 0;
    scorer.score++;
    this.lastScorerIndex = scorerIdx;
    this.lastCallout = `GOAL! ${scorer.name.toUpperCase()}!`;
    this.events.push({ type: 'GOAL_SCORED', scorerIndex: scorerIdx, callout: this.lastCallout });

    if (scorer.score >= AIRHOCKEY_CONSTANTS.POINTS_TO_WIN) {
      if (this.tournament) {
        const winnerSlot: TournamentBracketSlot = {
          playerId: scorer.playerId,
          name: scorer.name,
          characterId: scorer.characterId,
          themeColor: scorer.themeColor,
        };
        const res = recordBracketMatchWinner(
          this.tournament,
          winnerSlot,
          this.players[0].score,
          this.players[1].score,
          AIRHOCKEY_CONSTANTS.BRACKET_AUTO_ADVANCE_S,
        );
        if (!res.finished && res.nextMatch?.p1 && res.nextMatch.p2) {
          this.loadPair(res.nextMatch.p1, res.nextMatch.p2, false);
          this.phase = 'bracket_between';
          this.lastCallout = 'NEXT MATCH UP!';
          return;
        }
      }
      this.phase = 'game_over';
      this.winnerPlayerId = scorer.playerId;
      this.lastCallout = `🏆 ${scorer.name.toUpperCase()} WINS!`;
      this.events.push({
        type: 'GAME_OVER',
        winnerPlayerId: scorer.playerId,
        players: [{ ...this.players[0] }, { ...this.players[1] }],
      });
      return;
    }

    this.puckVel = { x: 0, z: 0 };
    this.phase = 'goal_scored';
    this.pauseTimer = AIRHOCKEY_CONSTANTS.GOAL_PAUSE_S;
    void loserIdx;
  }

  private stepPhysics(dt: number): void {
    const fixedDt = 1 / 240;
    this.physicsAccum += dt;
    const hw = AIRHOCKEY_CONSTANTS.TABLE_HALF_W;
    const hl = AIRHOCKEY_CONSTANTS.TABLE_HALF_L;
    const pr = AIRHOCKEY_CONSTANTS.PUCK_RADIUS;
    const mr = AIRHOCKEY_CONSTANTS.MALLET_RADIUS;
    const gw = AIRHOCKEY_CONSTANTS.GOAL_HALF_W;
    const minDist = pr + mr;

    while (this.physicsAccum >= fixedDt) {
      this.physicsAccum -= fixedDt;

      // 1. AI mallet tracking on Player 1 half (-Z) with anti-pin escape & active clearance
      const ai = this.players[1];
      if (ai.isAi) {
        const puckSpeed = Math.hypot(this.puckVel.x, this.puckVel.z);
        const puckInAiHalf = this.puckPos.z < 0.08;
        if (this.aiBackoffTimer > 0) {
          this.aiBackoffTimer = Math.max(0, this.aiBackoffTimer - fixedDt);
        }
        if (this.puckPos.z < -0.02 && puckSpeed < 0.75) {
          this.aiCornerStuckTimer += fixedDt;
        } else {
          this.aiCornerStuckTimer = 0;
        }
        if (this.aiCornerStuckTimer >= 0.45) {
          this.aiCornerStuckTimer = 0;
          this.aiBackoffTimer = 0.38;
          if (Math.abs(this.puckPos.x) > hw - 0.34 || this.puckPos.z < -(hl - 0.34)) {
            const inwardSign = this.puckPos.x === 0 ? 1 : -Math.sign(this.puckPos.x);
            this.puckVel.x += inwardSign * 1.9;
            this.puckVel.z = Math.max(this.puckVel.z, 2.5);
          }
        }

        let desiredX = clamp(this.puckPos.x * 0.65, -(hw - mr - 0.12), hw - mr - 0.12);
        let desiredZ = -1.36;
        let aiSpeed = 2.4;

        if (this.aiBackoffTimer > 0) {
          desiredX = -Math.sign(this.puckPos.x || 1) * 0.22;
          desiredZ = -0.82;
          aiSpeed = 3.6;
        } else if (puckInAiHalf) {
          const inDeepCorner =
            this.puckPos.z < -(hl - mr - pr - 0.14) ||
            (Math.abs(this.puckPos.x) > hw - 0.32 && this.puckPos.z < -1.15);
          if (inDeepCorner) {
            desiredX = clamp(
              this.puckPos.x - Math.sign(this.puckPos.x || 1) * 0.18,
              -(hw - mr - 0.08),
              hw - mr - 0.08,
            );
            desiredZ = clamp(this.puckPos.z + 0.12, -(hl - mr - 0.06), -(mr + 0.06));
            aiSpeed = 2.9;
          } else if (puckSpeed < 2.2 && ai.malletZ <= this.puckPos.z + 0.04) {
            desiredX = clamp(this.puckPos.x, -(hw - mr - 0.06), hw - mr - 0.06);
            desiredZ = clamp(this.puckPos.z + 0.16, -(hl - mr - 0.06), -(mr + 0.06));
            aiSpeed = 3.8;
          } else {
            desiredX = clamp(this.puckPos.x, -(hw - mr - 0.06), hw - mr - 0.06);
            desiredZ = clamp(this.puckPos.z - 0.18, -(hl - mr - 0.06), -(mr + 0.06));
            aiSpeed = 3.2;
          }
        }

        const dx = desiredX - this.targetPos[1].x;
        const dz = desiredZ - this.targetPos[1].z;
        const dLen = Math.hypot(dx, dz) || 1;
        const step = Math.min(dLen, aiSpeed * fixedDt);
        this.targetPos[1].x += (dx / dLen) * step;
        this.targetPos[1].z += (dz / dLen) * step;
      }

      // 2. Smooth mallet movement with real velocity for crisp elastic hits
      for (let i = 0; i < 2; i++) {
        const p = this.players[i]!;
        const t = this.targetPos[i]!;
        const k = Math.min(1, fixedDt * 22);
        const nx = p.malletX + (t.x - p.malletX) * k;
        const nz = p.malletZ + (t.z - p.malletZ) * k;
        p.malletVx = clamp((nx - p.malletX) / fixedDt, -6.5, 6.5);
        p.malletVz = clamp((nz - p.malletZ) / fixedDt, -6.5, 6.5);
        p.malletX = nx;
        p.malletZ = nz;
      }

      // 3. Integrate puck with subtle air-table drag
      const drag = Math.exp(-AIRHOCKEY_CONSTANTS.PUCK_DRAG_PER_S * fixedDt);
      this.puckVel.x *= drag;
      this.puckVel.z *= drag;
      this.puckPos.x += this.puckVel.x * fixedDt;
      this.puckPos.z += this.puckVel.z * fixedDt;

      // 4. Mallet-puck circle collisions
      for (let i = 0 as 0 | 1; i < 2; i = (i + 1) as 0 | 1) {
        const p = this.players[i]!;
        const dx = this.puckPos.x - p.malletX;
        const dz = this.puckPos.z - p.malletZ;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist) {
          const nx = dist > 0.0001 ? dx / dist : 0;
          const nz = dist > 0.0001 ? dz / dist : i === 0 ? -1 : 1;
          // Push puck out of overlap
          this.puckPos.x = p.malletX + nx * (minDist + 0.002);
          this.puckPos.z = p.malletZ + nz * (minDist + 0.002);
          // Relative velocity reflection + mallet impulse
          const rvx = this.puckVel.x - p.malletVx;
          const rvz = this.puckVel.z - p.malletVz;
          const vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            const j = -1.86 * vn;
            this.puckVel.x += j * nx;
            this.puckVel.z += j * nz;
          }
          // Add slight forward push so even light contacts feel punchy
          this.puckVel.x += p.malletVx * 0.28;
          this.puckVel.z += p.malletVz * 0.28;
          const spd = Math.hypot(this.puckVel.x, this.puckVel.z);
          if (spd > AIRHOCKEY_CONSTANTS.PUCK_MAX_SPEED) {
            const s = AIRHOCKEY_CONSTANTS.PUCK_MAX_SPEED / spd;
            this.puckVel.x *= s;
            this.puckVel.z *= s;
          }
          this.events.push({ type: 'MALLET_HIT', playerIndex: i, speed: spd });
        }
      }

      // 5. Side walls X
      if (this.puckPos.x < -(hw - pr)) {
        this.puckPos.x = -(hw - pr);
        this.puckVel.x = Math.abs(this.puckVel.x) * 0.94;
        this.events.push({ type: 'WALL_HIT', speed: Math.abs(this.puckVel.x) });
      } else if (this.puckPos.x > hw - pr) {
        this.puckPos.x = hw - pr;
        this.puckVel.x = -Math.abs(this.puckVel.x) * 0.94;
        this.events.push({ type: 'WALL_HIT', speed: Math.abs(this.puckVel.x) });
      }

      // 6. End walls Z with real goal mouths (|x| < GOAL_HALF_W)
      const inGoalMouth = Math.abs(this.puckPos.x) < gw - pr * 0.35;
      if (this.puckPos.z < -(hl - pr)) {
        if (inGoalMouth) {
          if (this.puckPos.z < -(hl + pr * 0.8)) {
            this.awardGoal(0); // Near player scores in far goal!
            return;
          }
        } else {
          this.puckPos.z = -(hl - pr);
          this.puckVel.z = Math.abs(this.puckVel.z) * 0.94;
          this.events.push({ type: 'WALL_HIT', speed: Math.abs(this.puckVel.z) });
        }
      } else if (this.puckPos.z > hl - pr) {
        if (inGoalMouth) {
          if (this.puckPos.z > hl + pr * 0.8) {
            this.awardGoal(1); // Far player scores in near goal!
            return;
          }
        } else {
          this.puckPos.z = hl - pr;
          this.puckVel.z = -Math.abs(this.puckVel.z) * 0.94;
          this.events.push({ type: 'WALL_HIT', speed: Math.abs(this.puckVel.z) });
        }
      }
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    if ((this.phase === 'bracket_intro' || this.phase === 'bracket_between') && this.tournament) {
      this.tournament.autoAdvanceSec = Math.max(0, this.tournament.autoAdvanceSec - dt);
      if (this.tournament.autoAdvanceSec <= 0) {
        this.phase = 'playing';
        this.lastCallout = 'FACE OFF!';
      }
      return;
    }

    if (this.phase === 'goal_scored') {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        const giveTo: 0 | 1 = this.lastScorerIndex === 0 ? 1 : 0;
        this.resetPuck(giveTo);
        this.phase = 'playing';
        this.lastCallout = 'FACE OFF!';
      }
      return;
    }

    if (this.phase !== 'playing') return;
    this.stepPhysics(dt);
  }

  public getSnapshot(): AirHockeySnapshot {
    return {
      phase: this.phase,
      players: [{ ...this.players[0] }, { ...this.players[1] }],
      puckPos: { ...this.puckPos },
      puckVel: { ...this.puckVel },
      lastScorerIndex: this.lastScorerIndex,
      lastCallout: this.lastCallout,
      tournament: cloneTournamentBracket(this.tournament),
      winnerPlayerId: this.winnerPlayerId,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): AirHockeyEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
