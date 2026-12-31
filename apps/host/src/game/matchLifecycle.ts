import type { MinigameId, PlayerSummary } from '@airsports/protocol';
import { BOXING_CONSTANTS, CHAMBARA_CONSTANTS } from '@airsports/game-core';
import type {
  AirHockeyInput,
  AirHockeySnapshot,
  ArcheryInput,
  ArcherySnapshot,
  BaseballInput,
  BaseballSnapshot,
  BasketballInput,
  BasketballSnapshot,
  BowlingInput,
  BowlingSnapshot,
  BoxingInput,
  BoxingSnapshot,
  ChambaraInput,
  ChambaraSnapshot,
  ChefFlipInput,
  ChefFlipSnapshot,
  ClayShootingInput,
  ClayShootingSnapshot,
  CornholeInput,
  CornholeSnapshot,
  CurlingInput,
  CurlingSnapshot,
  DartsInput,
  DartsSnapshot,
  DogfightInput,
  DogfightSnapshot,
  FrisbeeInput,
  FrisbeeSnapshot,
  GolfInput,
  GolfSnapshot,
  JetSkiInput,
  JetSkiSnapshot,
  PingPongInput,
  PingPongSnapshot,
  RaftingInput,
  RaftingSnapshot,
  ShuffleboardSnapshot,
  ShuffleInput,
  SumoInput,
  SumoSnapshot,
  TennisInput,
  TennisSnapshot,
  TournamentBracketState,
} from '@airsports/game-core';

export interface SportSnapshotMap {
  bowling: BowlingSnapshot;
  darts: DartsSnapshot;
  golf: GolfSnapshot;
  archery: ArcherySnapshot;
  basketball: BasketballSnapshot;
  chambara: ChambaraSnapshot;
  baseball: BaseballSnapshot;
  curling: CurlingSnapshot;
  frisbee: FrisbeeSnapshot;
  boxing: BoxingSnapshot;
  pingpong: PingPongSnapshot;
  shuffleboard: ShuffleboardSnapshot;
  airhockey: AirHockeySnapshot;
  tennis: TennisSnapshot;
  clayshooting: ClayShootingSnapshot;
  cornhole: CornholeSnapshot;
  dogfight: DogfightSnapshot;
  chefflip: ChefFlipSnapshot;
  rafting: RaftingSnapshot;
  sumo: SumoSnapshot;
  jetski: JetSkiSnapshot;
}

export interface SportInputMap {
  bowling: BowlingInput;
  darts: DartsInput;
  golf: GolfInput;
  archery: ArcheryInput;
  basketball: BasketballInput;
  chambara: ChambaraInput;
  baseball: BaseballInput;
  curling: CurlingInput;
  frisbee: FrisbeeInput;
  boxing: BoxingInput;
  pingpong: PingPongInput;
  shuffleboard: ShuffleInput;
  airhockey: AirHockeyInput;
  tennis: TennisInput;
  clayshooting: ClayShootingInput;
  cornhole: CornholeInput;
  dogfight: DogfightInput;
  chefflip: ChefFlipInput;
  rafting: RaftingInput;
  sumo: SumoInput;
  jetski: JetSkiInput;
}

/** Roster id used when a match starts with no phone connected (`?autostart=1`). */
export const PLACEHOLDER_PLAYER_ID = 'p1';

/** Tennis 2v2 seats at most four humans. */
export const rosterLimit = (sport: MinigameId): number =>
  sport === 'tennis' ? 4 : Number.POSITIVE_INFINITY;

const hasBracketProgress = (t: Pick<TournamentBracketState, 'matches'> | null): boolean =>
  Boolean(t && t.matches.some((m) => !m.isBye && m.winnerId !== null));

type PristineChecks = { [K in MinigameId]: (snap: SportSnapshotMap[K]) => boolean };

/** Seconds into a timed duel during which a late joiner may still restart it. */
const DUEL_JOIN_WINDOW_SEC = 12;

const PRISTINE: PristineChecks = {
  bowling: (s) => s.phase === 'aiming' && s.throwLog.length === 0,
  darts: (s) =>
    s.phase === 'aiming' && s.stuckDarts.length === 0 && s.players.every((p) => p.rounds.length === 0),
  golf: (s) =>
    s.phase === 'aiming' &&
    s.holeIndex === 0 &&
    s.players.every((p) => p.totalStrokes === 0 && p.currentHoleStrokes === 0),
  archery: (s) =>
    s.phase === 'aiming' && s.stuckArrows.length === 0 && s.players.every((p) => p.rounds.length === 0),
  basketball: (s) =>
    s.spotIndex === 0 &&
    s.phase !== 'flying' &&
    s.phase !== 'game_over' &&
    s.players.every((p) => p.attempts === 0),
  chambara: (s) =>
    !hasBracketProgress(s.tournament) &&
    s.round === 1 &&
    s.fighters.every((f) => f.hitsLanded === 0 && f.roundsWon === 0) &&
    (s.phase === 'bracket_intro' || s.roundTimeLeft > CHAMBARA_CONSTANTS.ROUND_TIME_S - DUEL_JOIN_WINDOW_SEC),
  baseball: (s) =>
    s.phase === 'batter_ready' && s.players.every((p) => p.pitchPoints.every((pts) => pts === null)),
  curling: (s) => s.phase === 'aiming' && s.end === 1 && s.stones.length === 0,
  frisbee: (s) =>
    s.phase === 'aiming' && s.players.every((p) => p.holeScores.every((score) => score === null)),
  boxing: (s) =>
    !hasBracketProgress(s.tournament) &&
    s.boxers.every((b) => b.punchesLanded === 0) &&
    (s.phase === 'bracket_intro' || s.timeLeft > BOXING_CONSTANTS.MATCH_TIME_S - DUEL_JOIN_WINDOW_SEC),
  pingpong: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'serve' || s.phase === 'bracket_intro') &&
    s.rallyCount === 0 &&
    s.players.every((p) => p.score === 0),
  shuffleboard: (s) => s.phase === 'aiming' && s.round === 1 && s.pucks.length === 0,
  airhockey: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'bracket_intro' || s.tournament === null) &&
    s.players.every((p) => p.score === 0),
  tennis: (s) => s.phase === 'pick_slots' && s.pickAssignments.every((slot) => slot === null),
  clayshooting: (s) => s.round === 1 && s.players.every((p) => p.claysTotal === 0),
  cornhole: (s) => s.phase === 'aiming' && s.round === 1 && s.bags.length === 0,
  dogfight: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'bracket_intro' || (s.timeLeft >= 89 && s.fighters.every((f) => f.shotsHit === 0))),
  chefflip: (s) => s.timeLeft >= 59 && s.chefs.every((c) => c.score === 0),
  rafting: (s) => s.elapsedSec < 1.5,
  sumo: (s) => s.round === 1 && s.roundTimeLeft > 40.5,
  jetski: (s) => s.elapsedSec < 1.5,
};

/** These run on their own clock, so the empty-room placeholder is swapped out at any time. */
const REPLACES_PLACEHOLDER_ANYTIME: ReadonlySet<MinigameId> = new Set([
  'chambara',
  'boxing',
  'airhockey',
  'dogfight',
  'chefflip',
  'rafting',
  'sumo',
  'jetski',
]);

/** True while nothing worth keeping has happened in the current match. */
export function isMatchPristine<K extends MinigameId>(sport: K, snapshot: SportSnapshotMap[K]): boolean {
  return PRISTINE[sport](snapshot);
}

/**
 * A running match is rebuilt only when a connected player is missing from its roster and the
 * match has not really begun. Drops, reconnects, renames and transport changes never restart it.
 */
export function shouldRebuildRoster<K extends MinigameId>(
  sport: K,
  snapshot: SportSnapshotMap[K],
  rosterIds: readonly string[],
  players: readonly PlayerSummary[],
): boolean {
  const connected = players.filter((p) => p.connected).slice(0, rosterLimit(sport));
  if (!connected.some((p) => !rosterIds.includes(p.playerId))) return false;
  if (REPLACES_PLACEHOLDER_ANYTIME.has(sport) && rosterIds.includes(PLACEHOLDER_PLAYER_ID)) return true;
  return isMatchPristine(sport, snapshot);
}

/** Id of the human the match is blocked on, or `null` when it advances on its own. */
export function getAwaitedPlayerId<K extends MinigameId>(
  sport: K,
  snapshot: SportSnapshotMap[K],
): string | null {
  switch (sport) {
    case 'bowling':
    case 'darts':
    case 'golf':
    case 'archery':
    case 'curling':
    case 'frisbee':
    case 'shuffleboard':
    case 'cornhole': {
      const s = snapshot as { phase: string; activePlayerId: string };
      return s.phase === 'aiming' ? s.activePlayerId : null;
    }
    case 'baseball': {
      const s = snapshot as BaseballSnapshot;
      return s.phase === 'batter_ready' ? s.activePlayerId : null;
    }
    case 'basketball': {
      const s = snapshot as BasketballSnapshot;
      return s.phase === 'flying' || s.phase === 'result' || s.phase === 'game_over'
        ? null
        : s.activePlayerId;
    }
    case 'pingpong': {
      const s = snapshot as PingPongSnapshot;
      const server = s.players[s.serverIndex];
      return s.phase === 'serve' && !server.isAi ? server.playerId : null;
    }
    case 'tennis': {
      const s = snapshot as TennisSnapshot;
      const server = s.slots[s.serverSlot];
      return s.phase === 'serve' && !server.isAi ? server.playerId : null;
    }
    default:
      return null;
  }
}

type AutoPlayers = {
  [K in MinigameId]?: (snap: SportSnapshotMap[K], golfBaseAimRad: number) => SportInputMap[K];
};

const stamp = { source: 'keyboard' as const, clientTimestampMs: 0 };

const AUTO_PLAY: AutoPlayers = {
  bowling: () => ({
    type: 'BOWL_RELEASE',
    release: { speedMps: 7.5, aimAngleRad: 0, lateralOffsetM: 0.1, spinRpm: 0, loft: 0, ...stamp },
  }),
  darts: () => ({
    type: 'DART_RELEASE',
    release: { aimX: 0.05, aimY: 0.06, power: 0.72, stability: 0.6, ...stamp },
  }),
  golf: (_s, golfBaseAimRad) => ({
    type: 'GOLF_PUTT',
    putt: { aimAngleRad: golfBaseAimRad, power: 0.55, ...stamp },
  }),
  archery: () => ({
    type: 'ARCHERY_RELEASE',
    release: { aimX: 0.18, aimY: 0.18, drawPower: 0.85, stability: 0.6, ...stamp },
  }),
  basketball: (s) =>
    s.phase === 'pick_money_rack'
      ? { type: 'SELECT_MONEY_RACK', rackIndex: 2 }
      : { type: 'BASKETBALL_SHOT', shot: { aimAngleRad: 0, power: 0.66, arc: 0.7, ...stamp } },
  baseball: () => ({ type: 'BATTER_READY' }),
  curling: () => ({
    type: 'CURLING_THROW',
    throwPayload: { aimAngleRad: 0, power: 0.6, curlSpin: 0, ...stamp },
  }),
  frisbee: () => ({
    type: 'FRISBEE_THROW',
    throwPayload: { aimAngleRad: 0, power: 0.6, tiltRad: 0, ...stamp },
  }),
  shuffleboard: () => ({
    type: 'SHUFFLEBOARD_SLIDE',
    slide: { aimAngleRad: 0, power: 0.55, ...stamp },
  }),
  cornhole: () => ({
    type: 'CORNHOLE_TOSS',
    toss: { aimAngleRad: 0, power: 0.55, loft: 0.6, lateralOffset: 0, ...stamp },
  }),
  pingpong: (s) => ({
    type: 'PINGPONG_STROKE',
    playerId: s.players[s.serverIndex].playerId,
    stroke: { aimX: 0, power: 0.55, spin: 0, ...stamp },
  }),
  tennis: (s) => ({
    type: 'TENNIS_SWING',
    playerId: s.slots[s.serverSlot].playerId,
    swing: { aimX: 0, power: 0.6, shotType: 'forehand', spin: 0, ...stamp },
  }),
};

/** A plain, valid move that unblocks the match on behalf of an absent player. */
export function buildAutoPlayInput<K extends MinigameId>(
  sport: K,
  snapshot: SportSnapshotMap[K],
  golfBaseAimRad = 0,
): SportInputMap[K] | null {
  const play = AUTO_PLAY[sport] as
    | ((snap: SportSnapshotMap[K], aim: number) => SportInputMap[K])
    | undefined;
  return play ? play(snapshot, golfBaseAimRad) : null;
}

/** Time a dropped player has to come back before the host plays their turn. */
export const ABSENT_GRACE_SEC = 15;
/** Delay for each further move while the same player is still away. */
export const ABSENT_REPEAT_SEC = 1.5;

export class AbsentTurnWatcher {
  private waitedSec = 0;
  private waitingFor: string | null = null;
  private readonly standIns = new Set<string>();

  public reset(): void {
    this.waitedSec = 0;
    this.waitingFor = null;
    this.standIns.clear();
  }

  /** Returns true when the host should play for `awaitedId` now. */
  public update(dt: number, awaitedId: string | null, connectedIds: readonly string[]): boolean {
    for (const id of connectedIds) this.standIns.delete(id);
    if (
      awaitedId === null ||
      awaitedId === PLACEHOLDER_PLAYER_ID ||
      connectedIds.length === 0 ||
      connectedIds.includes(awaitedId)
    ) {
      this.waitedSec = 0;
      this.waitingFor = null;
      return false;
    }
    if (this.waitingFor !== awaitedId) {
      this.waitingFor = awaitedId;
      this.waitedSec = 0;
    }
    this.waitedSec += dt;
    if (this.waitedSec < (this.standIns.has(awaitedId) ? ABSENT_REPEAT_SEC : ABSENT_GRACE_SEC)) return false;
    this.waitedSec = 0;
    this.standIns.add(awaitedId);
    return true;
  }
}

/**
 * Winners of a score-based match: everyone tied on the best score. A party where nobody scored
 * has no winner; a solo player always completes the match.
 */
export function topScorerIds(
  players: readonly { playerId: string; totalScore: number }[],
  allowNonPositive = false,
): string[] {
  if (players.length === 0) return [];
  const best = Math.max(...players.map((p) => p.totalScore));
  if (best <= 0 && players.length > 1 && !allowNonPositive) return [];
  return players.filter((p) => p.totalScore === best).map((p) => p.playerId);
}
