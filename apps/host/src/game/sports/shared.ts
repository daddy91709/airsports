import { isBracketPhase } from '@airsports/game-core';
import type { HapticPattern } from '@airsports/protocol';
import type { RecordEntry, TurnStateBody } from './types.js';

/** Roster id used when a match starts with no phone connected (`?autostart=1`). */
export const PLACEHOLDER_PLAYER_ID = 'p1';

/** Seconds into a timed duel during which a late joiner may still restart it. */
export const DUEL_JOIN_WINDOW_SEC = 12;

/** Origin fields of a move played by the host itself. */
export const HOST_MOVE = { source: 'keyboard' as const, clientTimestampMs: 0 };

type TurnPhase = TurnStateBody['phase'];

/** Joins the parts of a change-detection key. */
export const sig = (...parts: readonly unknown[]): string => parts.map((p) => p ?? '').join('|');

/** Percentage steps are enough to redraw a gauge. */
export const pct = (value: number): number => Math.round(value * 100);

/** Maps a module phase to the phase shown on phones. */
export const turnPhase = (
  phase: string,
  map: Readonly<Record<string, TurnPhase>>,
  fallback: TurnPhase = 'resetting',
): TurnPhase => (phase === 'game_over' ? 'game_over' : (map[phase] ?? fallback));

// ---------------------------------------------------------------- turn-based sports

interface TurnBasedPlayer {
  playerId: string;
  name: string;
  totalScore?: number;
}

interface TurnBasedSnapshot<P extends TurnBasedPlayer> {
  phase: string;
  players: readonly P[];
  activePlayerIndex: number;
  activePlayerId: string;
  lastCallout?: string | null;
}

export const isActivePlayer = (snap: { activePlayerId: string }, playerId: string): boolean =>
  snap.activePlayerId === playerId;

/** `aiming` is when these sports wait for a throw. */
export const awaitedWhileAiming = (snap: { phase: string; activePlayerId: string }): string | null =>
  snap.phase === 'aiming' ? snap.activePlayerId : null;

export function turnBasedState<P extends TurnBasedPlayer>(
  snap: TurnBasedSnapshot<P>,
  playerId: string,
  phase: TurnPhase,
  describe: (
    active: P,
    mine: P | undefined,
  ) => Pick<TurnStateBody, 'frame' | 'roll'> & Partial<TurnStateBody>,
): TurnStateBody | null {
  const active = snap.players[snap.activePlayerIndex];
  if (!active) return null;
  const mine = snap.players.find((p) => p.playerId === playerId);
  const { canThrow = snap.phase === 'aiming', ...rest } = describe(active, mine);
  return {
    activePlayerId: active.playerId,
    activePlayerName: active.name,
    canThrow: canThrow && playerId === active.playerId,
    phase,
    totalScore: mine?.totalScore ?? 0,
    lastCallout: snap.lastCallout ?? undefined,
    ...rest,
  };
}

/** The part of the change keys every turn-based sport shares. */
export const turnSig = (snap: TurnBasedSnapshot<TurnBasedPlayer>): string =>
  sig(snap.phase, snap.activePlayerId, snap.lastCallout, snap.players.map((p) => p.totalScore));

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

export const topScorers = (snap: {
  players: readonly { playerId: string; totalScore: number }[];
}) => ({ ids: topScorerIds(snap.players) });

/** Record of the sports with points: the highest total. */
export const highScore = {
  entries: (snap: { players: readonly { playerId: string; totalScore: number }[] }) =>
    snap.players.map((p) => ({ playerId: p.playerId, value: p.totalScore })),
  format: (value: number) => `${value} pts`,
};

/** Record of the sports won against the clock: the shortest time. */
export const formatSeconds = (value: number): string => `${value.toFixed(1)}s`;

export const raceTime = (
  racers: readonly { playerId: string; finishTimeSec: number | null }[],
): RecordEntry[] => racers.map((r) => ({ playerId: r.playerId, value: r.finishTimeSec }));

// ---------------------------------------------------------------- duels and brackets

interface Duelist {
  playerId: string;
  name: string;
  isAi: boolean;
}

interface Bracket {
  matches: readonly { isBye?: boolean; winnerId: string | null }[];
  currentMatchIndex: number;
  autoAdvanceSec?: number | null;
}

interface DuelSnapshot {
  phase: string;
  tournament: Bracket | null;
  lastCallout?: string | null;
}

export const hasBracketProgress = (t: Bracket | null): boolean =>
  Boolean(t && t.matches.some((m) => !m.isBye && m.winnerId !== null));

export const bracketSig = (t: Bracket | null): string =>
  t ? `${t.currentMatchIndex}:${Math.ceil(t.autoAdvanceSec ?? 0)}` : '';

/** The part of the change keys every duel shares. */
export const duelSig = (snap: DuelSnapshot, sides: readonly [Duelist, Duelist]): string =>
  sig(snap.phase, snap.lastCallout, sides[0].playerId, sides[1].playerId);

/** In the current duel. With no phone at match start, any phone drives the placeholder. */
export const isDuelist = (
  snap: DuelSnapshot,
  sides: readonly [Duelist, Duelist],
  playerId: string,
): boolean =>
  sides.some((s) => s.playerId === playerId) ||
  (!snap.tournament && sides[0].playerId === PLACEHOLDER_PLAYER_ID && sides[1].isAi);

export function duelState<D extends Duelist>(
  snap: DuelSnapshot,
  sides: readonly [D, D],
  playerId: string,
  phase: TurnPhase,
  describe: (me: D) => Pick<TurnStateBody, 'frame' | 'roll' | 'totalScore' | 'canThrow'>,
): TurnStateBody {
  const me = sides.find((s) => s.playerId === playerId) ?? sides[0];
  const plays = isDuelist(snap, sides, playerId);
  const bracket = isBracketPhase(snap.phase);
  const body = describe(me);
  return {
    ...body,
    activePlayerId: plays ? playerId : sides[0].playerId,
    activePlayerName: plays ? me.name : `${sides[0].name} vs ${sides[1].name}`,
    canThrow: body.canThrow && plays,
    phase,
    lastCallout: bracket ? 'TOURNAMENT BRACKET — WATCH TV!' : (snap.lastCallout ?? undefined),
    bracket,
  };
}

export const matchWinner = (
  winnerPlayerId: string | null,
  contenders: readonly { playerId: string; isAi: boolean }[],
) => ({ ids: [winnerPlayerId], contenders });

// ---------------------------------------------------------------- free-for-all sports

interface Entrant {
  playerId: string;
  name: string;
  isAi: boolean;
}

const findHuman = <E extends Entrant>(entrants: readonly E[], playerId: string): E | undefined =>
  entrants.find((e) => !e.isAi && e.playerId === playerId);

export const isHumanEntrant = (entrants: readonly Entrant[], playerId: string): boolean =>
  findHuman(entrants, playerId) !== undefined;

/** Everyone plays at once, so each phone is told about its own player. */
export function freeForAllState<E extends Entrant>(
  snap: { phase: string; lastCallout?: string | null },
  entrants: readonly E[],
  playerId: string,
  describe: (
    me: E | undefined,
  ) => Pick<TurnStateBody, 'frame' | 'roll' | 'totalScore' | 'canThrow' | 'activePlayerName'>,
): TurnStateBody {
  return {
    ...describe(findHuman(entrants, playerId)),
    activePlayerId: playerId,
    phase: turnPhase(snap.phase, {}, 'aiming'),
    lastCallout: snap.lastCallout ?? undefined,
  };
}

export const hapticToHuman = (
  fx: { hapticTo(playerId: string, pattern: HapticPattern): void },
  entrant: { playerId: string; isAi: boolean } | undefined,
  pattern: HapticPattern,
): void => {
  if (entrant && !entrant.isAi) fx.hapticTo(entrant.playerId, pattern);
};
