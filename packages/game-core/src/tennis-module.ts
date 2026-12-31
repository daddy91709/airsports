import {
  type CharacterId,
  type TennisShotType,
  type TennisSwingPayload,
  type ThemeColorId,
  clamp,
} from '@airsports/protocol';
import type { SportModule } from './sport-module.js';

export const TENNIS_CONSTANTS = {
  COURT_HALF_W: 4.1,
  COURT_HALF_L: 7.4,
  NET_HEIGHT: 0.94,
  GRAVITY: 11.2,
  BALL_RADIUS: 0.068,
  GAMES_TO_WIN: 2,
  POINT_PAUSE_S: 1.35,
  MAX_HUMAN_PLAYERS: 4,
  /** Quadrant home positions [0: A-Left, 1: A-Right, 2: B-Left, 3: B-Right]. */
  SLOT_HOMES: [
    { x: -1.85, z: 5.55, team: 0 as 0 | 1, label: 'Team A • Left' },
    { x: 1.85, z: 5.55, team: 0 as 0 | 1, label: 'Team A • Right' },
    { x: -1.85, z: -5.55, team: 1 as 0 | 1, label: 'Team B • Left' },
    { x: 1.85, z: -5.55, team: 1 as 0 | 1, label: 'Team B • Right' },
  ],
} as const;

export interface TennisHumanConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface TennisConfig {
  players: TennisHumanConfig[];
}

export interface TennisSlotOccupant {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  isAi: boolean;
  team: 0 | 1;
  slotIndex: 0 | 1 | 2 | 3;
  x: number;
  z: number;
  moveOffset: number;
  swingTimer: number;
  lastShotType: TennisShotType;
}

export type TennisPhase = 'pick_slots' | 'serve' | 'rally' | 'point_scored' | 'game_over';

export interface TennisSnapshot {
  phase: TennisPhase;
  slots: [TennisSlotOccupant, TennisSlotOccupant, TennisSlotOccupant, TennisSlotOccupant];
  /** Raw picks during `pick_slots` (`null` = open grey box, filled with AI on start). */
  pickAssignments: [TennisSlotOccupant | null, TennisSlotOccupant | null, TennisSlotOccupant | null, TennisSlotOccupant | null];
  hoveredSlots: Record<string, number | null>;
  humanEntrants: TennisHumanConfig[];
  teamGames: [number, number];
  teamPointLabels: [string, string]; // "0", "15", "30", "40", "AD"
  serverSlot: 0 | 1 | 2 | 3;
  activeTeam: 0 | 1;
  ballPos: { x: number; y: number; z: number };
  ballVel: { x: number; y: number; z: number };
  rallyCount: number;
  lastShotType: TennisShotType | null;
  lastCallout: string | null;
  winnerTeam: 0 | 1 | null;
  isGameFinished: boolean;
}

export type TennisInput =
  | { type: 'SELECT_SLOT'; playerId: string; slotIndex: 0 | 1 | 2 | 3 }
  | { type: 'HOVER_SLOT'; playerId: string; slotIndex: number | null }
  | { type: 'START_MATCH' }
  | { type: 'PLAYER_MOVE'; playerId: string; moveX: number }
  | { type: 'TENNIS_SWING'; playerId: string; swing: TennisSwingPayload }
  | { type: 'RESET_GAME'; players?: TennisHumanConfig[] };

export type TennisEvent =
  | { type: 'SLOT_PICKED'; playerId: string; slotIndex: 0 | 1 | 2 | 3 }
  | { type: 'RACKET_HIT'; slotIndex: 0 | 1 | 2 | 3; shotType: TennisShotType }
  | { type: 'COURT_BOUNCE'; x: number; z: number }
  | { type: 'NET_HIT'; team: 0 | 1 }
  | { type: 'POINT_SCORED'; winnerTeam: 0 | 1; callout: string }
  | { type: 'GAME_WON'; winnerTeam: 0 | 1; games: [number, number] }
  | { type: 'GAME_OVER'; winnerTeam: 0 | 1; slots: TennisSlotOccupant[] };

const BOT_NAMES = ['Bot Carrot', 'Bot Broccoli', 'Bot Nigiri', 'Bot Onigiri'];
const BOT_CHARS: CharacterId[] = ['carrot', 'broccoli', 'nigiri', 'onigiri'];
const BOT_COLORS: ThemeColorId[] = ['amber', 'emerald', 'coral', 'violet'];

export function formatTennisPoints(p0: number, p1: number): [string, string] {
  if (p0 >= 3 && p1 >= 3) {
    if (p0 === p1) return ['40', '40'];
    return p0 > p1 ? ['AD', '40'] : ['40', 'AD'];
  }
  const map = ['0', '15', '30', '40'];
  return [map[Math.min(3, p0)]!, map[Math.min(3, p1)]!];
}

/**
 * Single-camera 2v2 Doubles Tennis SportModule (strict 4-player max).
 * Starts in `pick_slots` top-down court view with 4 grey boxes so connected humans
 * choose their team & side with gloved pointer hands; empty slots auto-fill with AI bots.
 */
export class TennisSportModule
  implements SportModule<TennisConfig, TennisInput, TennisSnapshot, TennisEvent>
{
  public readonly id = 'tennis';
  public readonly name = 'Tennis';

  private humanEntrants: TennisHumanConfig[] = [];
  private pickAssignments: [
    TennisSlotOccupant | null,
    TennisSlotOccupant | null,
    TennisSlotOccupant | null,
    TennisSlotOccupant | null,
  ] = [null, null, null, null];
  private hoveredSlots: Record<string, number | null> = {};
  private slots!: [
    TennisSlotOccupant,
    TennisSlotOccupant,
    TennisSlotOccupant,
    TennisSlotOccupant,
  ];
  private phase: TennisPhase = 'pick_slots';

  private teamPoints: [number, number] = [0, 0];
  private teamGames: [number, number] = [0, 0];
  private serverSlot: 0 | 1 | 2 | 3 = 0;
  private lastHittingTeam: 0 | 1 = 0;
  private activeTeam: 0 | 1 = 0;
  private bouncedOnReceiverSide = false;
  private rallyCount = 0;
  private physicsAccum = 0;
  private pauseTimer = 0;
  private aiActionTimer = 0.75;
  private aiReactDelay = 0;

  private ballPos = { x: -1.85, y: 1.4, z: 5.55 };
  private ballVel = { x: 0, y: 0, z: 0 };
  private ballSpinSide = 0;
  private lastShotType: TennisShotType | null = null;
  private lastCallout: string | null = 'PICK YOUR POSITION!';
  private winnerTeam: 0 | 1 | null = null;
  private events: TennisEvent[] = [];

  constructor() {
    this.reset();
  }

  public async init(config?: TennisConfig): Promise<void> {
    this.reset(config);
  }

  private makeOccupant(
    human: TennisHumanConfig,
    slotIndex: 0 | 1 | 2 | 3,
    isAi: boolean,
  ): TennisSlotOccupant {
    const home = TENNIS_CONSTANTS.SLOT_HOMES[slotIndex]!;
    return {
      playerId: human.playerId,
      name: human.name,
      characterId: human.characterId ?? BOT_CHARS[slotIndex]!,
      themeColor: human.themeColor ?? (home.team === 0 ? 'sky' : 'coral'),
      isAi,
      team: home.team,
      slotIndex,
      x: home.x,
      z: home.z,
      moveOffset: 0,
      swingTimer: 0,
      lastShotType: 'forehand',
    };
  }

  private buildFilledPreview(): [
    TennisSlotOccupant,
    TennisSlotOccupant,
    TennisSlotOccupant,
    TennisSlotOccupant,
  ] {
    const usedChars = new Set<CharacterId>();
    for (const s of this.pickAssignments) {
      if (s) usedChars.add(s.characterId);
    }
    const out: TennisSlotOccupant[] = [];
    for (let i = 0 as 0 | 1 | 2 | 3; i < 4; i = (i + 1) as 0 | 1 | 2 | 3) {
      const picked = this.pickAssignments[i];
      if (picked) {
        out.push({ ...picked });
      } else {
        const chosenChar = BOT_CHARS.find((c) => !usedChars.has(c)) ?? BOT_CHARS[i]!;
        usedChars.add(chosenChar);
        out.push(
          this.makeOccupant(
            {
              playerId: `ai_tennis_${i}`,
              name: BOT_NAMES[i]!,
              characterId: chosenChar,
              themeColor: TENNIS_CONSTANTS.SLOT_HOMES[i]!.team === 0 ? 'mint' : BOT_COLORS[i]!,
            },
            i,
            true,
          ),
        );
      }
    }
    return out as [
      TennisSlotOccupant,
      TennisSlotOccupant,
      TennisSlotOccupant,
      TennisSlotOccupant,
    ];
  }

  public reset(config?: TennisConfig): void {
    const raw: TennisHumanConfig[] =
      config?.players && config.players.length > 0
        ? config.players.slice(0, TENNIS_CONSTANTS.MAX_HUMAN_PLAYERS)
        : [{ playerId: 'p1', name: 'Player 1', characterId: 'pizza', themeColor: 'sky' }];
    const defaultChars: CharacterId[] = ['pizza', 'burger', 'gyoza', 'hotdog'];
    const defaultColors: ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
    this.humanEntrants = raw.map((p, i) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: p.characterId ?? defaultChars[i % defaultChars.length]!,
      themeColor: p.themeColor ?? defaultColors[i % defaultColors.length]!,
    }));

    this.pickAssignments = [null, null, null, null];
    this.hoveredSlots = {};
    this.slots = this.buildFilledPreview();
    this.phase = 'pick_slots';
    this.teamPoints = [0, 0];
    this.teamGames = [0, 0];
    this.serverSlot = 0;
    this.lastHittingTeam = 0;
    this.activeTeam = 0;
    this.bouncedOnReceiverSide = false;
    this.rallyCount = 0;
    this.physicsAccum = 0;
    this.pauseTimer = 0;
    this.aiActionTimer = 0.75;
    this.aiReactDelay = 0;
    this.ballPos = { x: TENNIS_CONSTANTS.SLOT_HOMES[0]!.x, y: 1.4, z: TENNIS_CONSTANTS.SLOT_HOMES[0]!.z };
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.ballSpinSide = 0;
    this.lastShotType = null;
    this.lastCallout = 'PICK YOUR TEAM & POSITION!';
    this.winnerTeam = null;
    this.events = [];
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<TennisHumanConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): void {
    const h = this.humanEntrants.find((p) => p.playerId === playerId);
    if (h) {
      if (meta.name) h.name = meta.name;
      if (meta.characterId) h.characterId = meta.characterId;
      if (meta.themeColor) h.themeColor = meta.themeColor;
    }
    for (const s of [...this.pickAssignments, ...this.slots]) {
      if (s && s.playerId === playerId) {
        if (meta.name) s.name = meta.name;
        if (meta.characterId) s.characterId = meta.characterId;
        if (meta.themeColor) s.themeColor = meta.themeColor;
      }
    }
  }

  private finalizeSlotsAndStart(): void {
    // Auto-place any human who hasn't clicked a box yet into the first open slot
    for (const h of this.humanEntrants) {
      if (this.pickAssignments.some((s) => s?.playerId === h.playerId)) continue;
      const openIdx = this.pickAssignments.findIndex((s) => s === null);
      if (openIdx >= 0) {
        const slot = openIdx as 0 | 1 | 2 | 3;
        this.pickAssignments[slot] = this.makeOccupant(h, slot, false);
      }
    }
    this.slots = this.buildFilledPreview();
    this.serverSlot = 0;
    this.activeTeam = TENNIS_CONSTANTS.SLOT_HOMES[this.serverSlot]!.team;
    this.lastHittingTeam = this.activeTeam;
    const srv = this.slots[this.serverSlot]!;
    this.ballPos = { x: srv.x, y: 1.45, z: srv.z + (srv.team === 0 ? -0.45 : 0.45) };
    this.ballVel = { x: 0, y: 0, z: 0 };
    this.phase = 'serve';
    this.aiActionTimer = 0.85;
    this.lastCallout = `${srv.name.toUpperCase()} TO SERVE!`;
  }

  private launchBall(fromSlot: 0 | 1 | 2 | 3, swing: TennisSwingPayload, isServe: boolean): void {
    const shooter = this.slots[fromSlot]!;
    const targetTeam: 0 | 1 = shooter.team === 0 ? 1 : 0;
    shooter.swingTimer = 0.34;
    shooter.lastShotType = swing.shotType;

    const dirZ = targetTeam === 1 ? -1 : 1;
    const targetX = clamp(swing.aimX, -0.95, 0.95) * (TENNIS_CONSTANTS.COURT_HALF_W - 0.55);
    const pwr = clamp(swing.power, 0.38, 1.0);
    const targetZ =
      dirZ *
      (swing.shotType === 'smash'
        ? 4.6 + pwr * 1.4
        : swing.shotType === 'lob'
          ? 5.8
          : 4.1 + pwr * 2.1);
    const flightT =
      swing.shotType === 'smash'
        ? 0.62
        : swing.shotType === 'lob'
          ? 1.52
          : clamp(1.12 - pwr * 0.25, 0.82, 1.16);

    const sx = shooter.x;
    const sy = isServe ? 1.85 : clamp(this.ballPos.y, 0.95, 2.2);
    const sz = shooter.z + dirZ * 0.35;
    this.ballPos = { x: sx, y: sy, z: sz };
    this.ballSpinSide = clamp(swing.spin, -1, 1);

    const ax = this.ballSpinSide * 1.4;
    const g = TENNIS_CONSTANTS.GRAVITY;
    this.ballVel = {
      x: (targetX - sx - 0.5 * ax * flightT * flightT) / flightT,
      y: (TENNIS_CONSTANTS.BALL_RADIUS - sy + 0.5 * g * flightT * flightT) / flightT,
      z: (targetZ - sz) / flightT,
    };

    this.lastHittingTeam = shooter.team;
    this.activeTeam = targetTeam;
    this.bouncedOnReceiverSide = false;
    this.rallyCount++;
    this.lastShotType = swing.shotType;
    this.phase = 'rally';
    this.aiActionTimer = 0.5;
    // Give AI bots a realistic reaction delay so wide angles, smashes & lobs beat them cleanly!
    const extraHard =
      (swing.shotType === 'smash' || swing.shotType === 'lob' ? 0.18 : 0) +
      (Math.abs(swing.aimX) > 0.52 ? 0.14 : 0);
    this.aiReactDelay = 0.28 + extraHard;
    this.lastCallout =
      swing.shotType === 'smash'
        ? '💥 SMASH!'
        : swing.shotType === 'lob'
          ? '🌈 LOB!'
          : this.rallyCount >= 6
            ? `RALLY x${this.rallyCount}!`
            : null;
    this.events.push({ type: 'RACKET_HIT', slotIndex: fromSlot, shotType: swing.shotType });
  }

  private awardPoint(winnerTeam: 0 | 1, reason: string): void {
    this.teamPoints[winnerTeam]++;
    const [p0, p1] = this.teamPoints;
    const wonGame = (p0 >= 4 || p1 >= 4) && Math.abs(p0 - p1) >= 2;

    if (wonGame) {
      this.teamGames[winnerTeam]++;
      this.teamPoints = [0, 0];
      this.serverSlot = ((this.serverSlot + 1) % 4) as 0 | 1 | 2 | 3;
      this.events.push({
        type: 'GAME_WON',
        winnerTeam,
        games: [this.teamGames[0], this.teamGames[1]],
      });
      if (this.teamGames[winnerTeam] >= TENNIS_CONSTANTS.GAMES_TO_WIN) {
        this.phase = 'game_over';
        this.winnerTeam = winnerTeam;
        this.lastCallout = `🏆 TEAM ${winnerTeam === 0 ? 'A' : 'B'} WINS!`;
        this.events.push({
          type: 'GAME_OVER',
          winnerTeam,
          slots: this.slots.map((s) => ({ ...s })),
        });
        return;
      }
      this.lastCallout = `GAME TEAM ${winnerTeam === 0 ? 'A' : 'B'}!`;
    } else {
      this.lastCallout = reason;
    }

    this.events.push({ type: 'POINT_SCORED', winnerTeam, callout: this.lastCallout });
    this.phase = 'point_scored';
    this.pauseTimer = TENNIS_CONSTANTS.POINT_PAUSE_S;
  }

  public applyInput(input: TennisInput): void {
    if (input.type === 'RESET_GAME') {
      this.reset(input.players ? { players: input.players } : undefined);
      return;
    }

    if (input.type === 'HOVER_SLOT') {
      if (this.phase !== 'pick_slots') return;
      this.hoveredSlots[input.playerId] = input.slotIndex;
      return;
    }

    if (input.type === 'SELECT_SLOT') {
      if (this.phase !== 'pick_slots') return;
      const human = this.humanEntrants.find((p) => p.playerId === input.playerId);
      if (!human) return;
      const target = this.pickAssignments[input.slotIndex];
      if (target && target.playerId !== input.playerId) return; // Occupied by another player!

      // Remove player's previous pick
      for (let i = 0; i < 4; i++) {
        if (this.pickAssignments[i]?.playerId === input.playerId) {
          this.pickAssignments[i] = null;
        }
      }
      if (!target) {
        this.pickAssignments[input.slotIndex] = this.makeOccupant(human, input.slotIndex, false);
        this.events.push({ type: 'SLOT_PICKED', playerId: input.playerId, slotIndex: input.slotIndex });
      }
      this.slots = this.buildFilledPreview();

      // Auto-start once EVERY connected human has picked a slot!
      const allPicked =
        this.humanEntrants.length > 0 &&
        this.humanEntrants.every((h) => this.pickAssignments.some((s) => s?.playerId === h.playerId));
      if (allPicked) {
        this.finalizeSlotsAndStart();
      }
      return;
    }

    if (input.type === 'START_MATCH') {
      if (this.phase === 'pick_slots') {
        this.finalizeSlotsAndStart();
      }
      return;
    }

    const mySlotIdx = this.slots.findIndex((s) => s.playerId === input.playerId);
    if (mySlotIdx < 0) return;
    const slot = mySlotIdx as 0 | 1 | 2 | 3;
    const me = this.slots[slot]!;

    if (input.type === 'PLAYER_MOVE') {
      me.moveOffset = clamp(input.moveX, -1, 1);
      return;
    }

    if (input.type === 'TENNIS_SWING') {
      me.swingTimer = 0.34;
      me.lastShotType = input.swing.shotType;
      if (this.phase === 'serve' && slot === this.serverSlot) {
        this.launchBall(slot, input.swing, true);
        return;
      }
      if (this.phase === 'rally' && me.team === this.activeTeam) {
        const dist = Math.hypot(me.x - this.ballPos.x, me.z - this.ballPos.z);
        if (dist <= 3.1 && this.ballPos.y <= 3.2) {
          this.launchBall(slot, input.swing, false);
        }
      }
    }
  }

  private stepBall(dt: number): void {
    const fixedDt = 1 / 240;
    this.physicsAccum += dt;
    const g = TENNIS_CONSTANTS.GRAVITY;
    const r = TENNIS_CONSTANTS.BALL_RADIUS;
    const hw = TENNIS_CONSTANTS.COURT_HALF_W;
    const hl = TENNIS_CONSTANTS.COURT_HALF_L;

    while (this.physicsAccum >= fixedDt) {
      this.physicsAccum -= fixedDt;
      const prevZ = this.ballPos.z;
      this.ballVel.x += this.ballSpinSide * 1.4 * fixedDt;
      this.ballVel.y -= g * fixedDt;
      this.ballPos.x += this.ballVel.x * fixedDt;
      this.ballPos.y += this.ballVel.y * fixedDt;
      this.ballPos.z += this.ballVel.z * fixedDt;

      // Net check
      const crossedNet = (prevZ > 0 && this.ballPos.z <= 0) || (prevZ < 0 && this.ballPos.z >= 0);
      if (crossedNet && Math.abs(this.ballPos.x) <= hw + 0.6 && this.ballPos.y < TENNIS_CONSTANTS.NET_HEIGHT) {
        this.events.push({ type: 'NET_HIT', team: this.lastHittingTeam });
        this.awardPoint(this.lastHittingTeam === 0 ? 1 : 0, 'NET!');
        return;
      }

      // Court bounce check
      if (this.ballPos.y <= r && this.ballVel.y < 0) {
        this.ballPos.y = r;
        const inBounds = Math.abs(this.ballPos.x) <= hw + 0.15 && Math.abs(this.ballPos.z) <= hl + 0.15;
        const onReceiverHalf = this.lastHittingTeam === 0 ? this.ballPos.z < 0 : this.ballPos.z > 0;

        if (!inBounds && !this.bouncedOnReceiverSide) {
          this.awardPoint(this.lastHittingTeam === 0 ? 1 : 0, 'OUT!');
          return;
        }
        if (onReceiverHalf) {
          if (!this.bouncedOnReceiverSide) {
            this.bouncedOnReceiverSide = true;
            this.ballVel.y = -this.ballVel.y * 0.72;
            this.events.push({ type: 'COURT_BOUNCE', x: this.ballPos.x, z: this.ballPos.z });
          } else {
            this.awardPoint(this.lastHittingTeam, `POINT TEAM ${this.lastHittingTeam === 0 ? 'A' : 'B'}!`);
            return;
          }
        } else {
          this.awardPoint(this.lastHittingTeam === 0 ? 1 : 0, 'FAULT!');
          return;
        }
      }

      if (Math.abs(this.ballPos.z) > hl + 2.8) {
        this.awardPoint(
          this.bouncedOnReceiverSide ? this.lastHittingTeam : this.lastHittingTeam === 0 ? 1 : 0,
          this.bouncedOnReceiverSide ? `POINT TEAM ${this.lastHittingTeam === 0 ? 'A' : 'B'}!` : 'OUT!',
        );
        return;
      }

      // Update all 4 doubles players (assisted positioning + balanced beatable AI bots)
      if (this.aiReactDelay > 0) this.aiReactDelay = Math.max(0, this.aiReactDelay - fixedDt);
      for (let i = 0 as 0 | 1 | 2 | 3; i < 4; i = (i + 1) as 0 | 1 | 2 | 3) {
        const s = this.slots[i]!;
        const home = TENNIS_CONSTANTS.SLOT_HOMES[i]!;
        let targetX: number = home.x + s.moveOffset * 1.45;
        let targetZ: number = home.z;
        const aiWaiting = s.isAi && this.aiReactDelay > 0;
        if (!aiWaiting && s.team === this.activeTeam && this.ballPos.z * (s.team === 0 ? 1 : -1) > -1.0) {
          const sameSide = Math.abs(home.x - this.ballPos.x) < (s.isAi ? 2.75 : 3.6);
          if (sameSide) {
            targetX = clamp(this.ballPos.x + (s.isAi ? 0 : s.moveOffset * 0.9), -hw + 0.3, hw - 0.3);
            targetZ = clamp(home.z + (this.ballPos.z - home.z) * 0.28, s.team === 0 ? 1.8 : -7.0, s.team === 0 ? 7.0 : -1.8);
          }
        }
        const fatigue = s.isAi && this.rallyCount >= 3 ? 0.80 : 1.0;
        const spd = s.isAi ? 2.35 * fatigue : 5.4;
        s.x += clamp(targetX - s.x, -spd * fixedDt, spd * fixedDt);
        s.z += clamp(targetZ - s.z, -spd * fixedDt, spd * fixedDt);

        if (s.isAi && s.team === this.activeTeam && this.bouncedOnReceiverSide) {
          const dist = Math.hypot(s.x - this.ballPos.x, s.z - this.ballPos.z);
          if (dist < 0.78 && this.ballPos.y < 1.65) {
            // Deterministic fatigue miss/weak pop-up on long rallies or blistering smashes
            if (
              (this.lastShotType === 'smash' && (this.rallyCount + i) % 2 === 0) ||
              this.rallyCount >= 6
            ) {
              continue;
            }
            const shot: TennisShotType =
              this.rallyCount % 4 === 3 ? 'lob' : this.ballPos.x >= 0 ? 'forehand' : 'backhand';
            this.launchBall(
              i,
              {
                aimX: Math.sin(this.rallyCount * 2.1 + i) * 0.45,
                power: 0.50 + (this.rallyCount % 2) * 0.08,
                shotType: shot,
                spin: 0.08,
                source: 'keyboard',
                clientTimestampMs: 0,
              },
              false,
            );
            return;
          }
        }
      }
    }
  }

  public step(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));
    if (dt <= 0) return;

    for (const s of this.slots) {
      if (s.swingTimer > 0) s.swingTimer = Math.max(0, s.swingTimer - dt);
    }

    if (this.phase === 'point_scored') {
      this.pauseTimer -= dt;
      if (this.pauseTimer <= 0) {
        this.rallyCount = 0;
        this.bouncedOnReceiverSide = false;
        const srv = this.slots[this.serverSlot]!;
        this.activeTeam = srv.team;
        this.lastHittingTeam = srv.team;
        this.ballPos = { x: srv.x, y: 1.45, z: srv.z + (srv.team === 0 ? -0.45 : 0.45) };
        this.ballVel = { x: 0, y: 0, z: 0 };
        this.phase = 'serve';
        this.aiActionTimer = 0.85;
        this.lastCallout = `${srv.name.toUpperCase()} TO SERVE!`;
      }
      return;
    }

    if (this.phase === 'serve') {
      const srv = this.slots[this.serverSlot]!;
      if (srv.isAi) {
        this.aiActionTimer -= dt;
        if (this.aiActionTimer <= 0) {
          this.launchBall(
            this.serverSlot,
            { aimX: Math.sin(this.teamGames[0] + this.serverSlot) * 0.4, power: 0.62, shotType: 'forehand', spin: 0.1, source: 'keyboard', clientTimestampMs: 0 },
            true,
          );
        }
      }
      return;
    }

    if (this.phase !== 'rally') return;
    this.stepBall(dt);
  }

  public getSnapshot(): TennisSnapshot {
    return {
      phase: this.phase,
      slots: this.slots.map((s) => ({ ...s })) as [
        TennisSlotOccupant,
        TennisSlotOccupant,
        TennisSlotOccupant,
        TennisSlotOccupant,
      ],
      pickAssignments: this.pickAssignments.map((s) => (s ? { ...s } : null)) as [
        TennisSlotOccupant | null,
        TennisSlotOccupant | null,
        TennisSlotOccupant | null,
        TennisSlotOccupant | null,
      ],
      hoveredSlots: { ...this.hoveredSlots },
      humanEntrants: this.humanEntrants.map((h) => ({ ...h })),
      teamGames: [this.teamGames[0], this.teamGames[1]],
      teamPointLabels: formatTennisPoints(this.teamPoints[0], this.teamPoints[1]),
      serverSlot: this.serverSlot,
      activeTeam: this.activeTeam,
      ballPos: { ...this.ballPos },
      ballVel: { ...this.ballVel },
      rallyCount: this.rallyCount,
      lastShotType: this.lastShotType,
      lastCallout: this.lastCallout,
      winnerTeam: this.winnerTeam,
      isGameFinished: this.phase === 'game_over',
    };
  }

  public drainEvents(): TennisEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public dispose(): void {
    this.events = [];
  }
}
