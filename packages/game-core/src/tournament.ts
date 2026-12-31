import {
  type SportPlayer,
  type SportPlayerConfig,
  type SportPlayerMetadata,
  applyPlayerMetadata,
  buildRoster,
  toSportPlayer,
} from './roster.js';

export type TournamentBracketSlot = SportPlayer;

export interface TournamentBracketMatch {
  id: 'sf1' | 'sf2' | 'final';
  label: string;
  p1: TournamentBracketSlot | null;
  p2: TournamentBracketSlot | null;
  p1Score: number;
  p2Score: number;
  winnerId: string | null;
  isBye: boolean;
  status: 'pending' | 'active' | 'done';
}

export interface TournamentBracketState {
  matches: [TournamentBracketMatch, TournamentBracketMatch, TournamentBracketMatch];
  currentMatchIndex: 0 | 1 | 2;
  championId: string | null;
  autoAdvanceSec: number;
}

/** Phases in which the TV shows the bracket and nobody is playing. */
export function isBracketPhase(phase: string): boolean {
  return phase === 'bracket_intro' || phase === 'bracket_between';
}

function createMatch(
  id: TournamentBracketMatch['id'],
  label: string,
  p1: SportPlayer | null,
  p2: SportPlayer | null,
): TournamentBracketMatch {
  return {
    id,
    label,
    p1: p1 && { ...p1 },
    p2: p2 && { ...p2 },
    p1Score: 0,
    p2Score: 0,
    winnerId: null,
    isBye: false,
    status: 'pending',
  };
}

/** Bracket for 3 or 4 players. With 3, the first one goes straight to the final. */
export function createSingleEliminationBracket(
  players: readonly SportPlayer[],
  autoAdvanceSec = 5.0,
): TournamentBracketState {
  const [p0, p1, p2, p3] = players as [SportPlayer, SportPlayer, SportPlayer, SportPlayer?];
  const hasBye = !p3;
  const sf1 = createMatch('sf1', 'Semifinal 1', p0, hasBye ? null : p1);
  const sf2 = createMatch('sf2', 'Semifinal 2', hasBye ? p1 : p2, p3 ?? p2);
  const final = createMatch('final', 'Grand Final', hasBye ? p0 : null, null);
  if (hasBye) {
    sf1.winnerId = p0.playerId;
    sf1.isBye = true;
    sf1.status = 'done';
    sf2.status = 'active';
  } else {
    sf1.status = 'active';
  }
  return {
    matches: [sf1, sf2, final],
    currentMatchIndex: hasBye ? 1 : 0,
    championId: null,
    autoAdvanceSec,
  };
}

/**
 * Decides who plays the first match of a 1v1 sport: the bracket with 3 or 4 players, a direct
 * duel with 2, a duel against the bot with 1.
 */
export function openDuel(
  players: readonly SportPlayerConfig[] | undefined,
  options: {
    autoAdvanceSec: number;
    createBot: (opponent: SportPlayer) => SportPlayer;
    chars?: readonly SportPlayer['characterId'][];
  },
): { tournament: TournamentBracketState | null; pair: [SportPlayer, SportPlayer]; vsBot: boolean } {
  const roster = buildRoster(players, { max: 4, chars: options.chars });
  if (roster.length >= 3) {
    const tournament = createSingleEliminationBracket(roster, options.autoAdvanceSec);
    const first = tournament.matches[tournament.currentMatchIndex];
    return { tournament, pair: [first.p1!, first.p2!], vsBot: false };
  }
  const [p0, p1] = roster as [SportPlayer, SportPlayer?];
  return { tournament: null, pair: [p0, p1 ?? options.createBot(p0)], vsBot: !p1 };
}

/**
 * Side a player controls in the current match, or `null` for who is waiting for its turn. Against
 * the bot any phone controls the human, so a rejoin with a new id keeps working.
 */
export function resolveDuelSide(
  sides: readonly [{ playerId: string }, { playerId: string; isAi: boolean }],
  tournament: TournamentBracketState | null,
  playerId: string,
): 0 | 1 | null {
  if (sides[0].playerId === playerId) return 0;
  if (sides[1].playerId === playerId) return 1;
  return !tournament && sides[1].isAi ? 0 : null;
}

/** Counts down to the next match; true when it is time to start it. */
export function stepBracketCountdown(tournament: TournamentBracketState, dt: number): boolean {
  tournament.autoAdvanceSec = Math.max(0, tournament.autoAdvanceSec - dt);
  return tournament.autoAdvanceSec <= 0;
}

export function recordBracketMatchWinner(
  tournament: TournamentBracketState,
  winner: SportPlayer,
  p1Score: number,
  p2Score: number,
  autoAdvanceSec = 5.0,
): { finished: boolean; nextMatch: TournamentBracketMatch | null } {
  const cur = tournament.matches[tournament.currentMatchIndex];
  cur.p1Score = p1Score;
  cur.p2Score = p2Score;
  cur.winnerId = winner.playerId;
  cur.status = 'done';

  if (tournament.currentMatchIndex === 0) {
    tournament.matches[2].p1 = toSportPlayer(winner);
    tournament.matches[1].status = 'active';
    tournament.currentMatchIndex = 1;
    tournament.autoAdvanceSec = autoAdvanceSec;
    return { finished: false, nextMatch: tournament.matches[1] };
  }

  if (tournament.currentMatchIndex === 1) {
    tournament.matches[2].p2 = toSportPlayer(winner);
    tournament.matches[2].status = 'active';
    tournament.currentMatchIndex = 2;
    tournament.autoAdvanceSec = autoAdvanceSec;
    return { finished: false, nextMatch: tournament.matches[2] };
  }

  tournament.championId = winner.playerId;
  tournament.autoAdvanceSec = 0;
  return { finished: true, nextMatch: null };
}

export function updateBracketMetadata(
  tournament: TournamentBracketState | null,
  playerId: string,
  meta: SportPlayerMetadata,
): void {
  if (!tournament) return;
  applyPlayerMetadata(tournament.matches.flatMap((m) => [m.p1, m.p2]), playerId, meta);
}

export function cloneTournamentBracket(
  tournament: TournamentBracketState | null,
): TournamentBracketState | null {
  if (!tournament) return null;
  return {
    currentMatchIndex: tournament.currentMatchIndex,
    championId: tournament.championId,
    autoAdvanceSec: Number(tournament.autoAdvanceSec.toFixed(1)),
    matches: tournament.matches.map((m) => ({
      ...m,
      p1: m.p1 ? { ...m.p1 } : null,
      p2: m.p2 ? { ...m.p2 } : null,
    })) as [TournamentBracketMatch, TournamentBracketMatch, TournamentBracketMatch],
  };
}
