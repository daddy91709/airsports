import type { CharacterId, ThemeColorId } from '@airsports/protocol';

export interface TournamentBracketSlot {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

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

export function createSingleEliminationBracket(
  players: readonly TournamentBracketSlot[],
  autoAdvanceSec = 5.0,
): TournamentBracketState {
  const p0 = players[0]!;
  const p1 = players[1]!;
  const p2 = players[2]!;

  if (players.length === 3) {
    const sf1: TournamentBracketMatch = {
      id: 'sf1',
      label: 'Semifinal 1',
      p1: { ...p0 },
      p2: null,
      p1Score: 0,
      p2Score: 0,
      winnerId: p0.playerId,
      isBye: true,
      status: 'done',
    };
    const sf2: TournamentBracketMatch = {
      id: 'sf2',
      label: 'Semifinal 2',
      p1: { ...p1 },
      p2: { ...p2 },
      p1Score: 0,
      p2Score: 0,
      winnerId: null,
      isBye: false,
      status: 'active',
    };
    const final: TournamentBracketMatch = {
      id: 'final',
      label: 'Grand Final',
      p1: { ...p0 },
      p2: null,
      p1Score: 0,
      p2Score: 0,
      winnerId: null,
      isBye: false,
      status: 'pending',
    };
    return {
      matches: [sf1, sf2, final],
      currentMatchIndex: 1,
      championId: null,
      autoAdvanceSec,
    };
  }

  const p3 = players[3]!;
  const sf1: TournamentBracketMatch = {
    id: 'sf1',
    label: 'Semifinal 1',
    p1: { ...p0 },
    p2: { ...p1 },
    p1Score: 0,
    p2Score: 0,
    winnerId: null,
    isBye: false,
    status: 'active',
  };
  const sf2: TournamentBracketMatch = {
    id: 'sf2',
    label: 'Semifinal 2',
    p1: { ...p2 },
    p2: { ...p3 },
    p1Score: 0,
    p2Score: 0,
    winnerId: null,
    isBye: false,
    status: 'pending',
  };
  const final: TournamentBracketMatch = {
    id: 'final',
    label: 'Grand Final',
    p1: null,
    p2: null,
    p1Score: 0,
    p2Score: 0,
    winnerId: null,
    isBye: false,
    status: 'pending',
  };
  return {
    matches: [sf1, sf2, final],
    currentMatchIndex: 0,
    championId: null,
    autoAdvanceSec,
  };
}

export function recordBracketMatchWinner(
  tournament: TournamentBracketState,
  winner: TournamentBracketSlot,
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
    tournament.matches[2].p1 = { ...winner };
    tournament.matches[1].status = 'active';
    tournament.currentMatchIndex = 1;
    tournament.autoAdvanceSec = autoAdvanceSec;
    return { finished: false, nextMatch: tournament.matches[1] };
  }

  if (tournament.currentMatchIndex === 1) {
    tournament.matches[2].p2 = { ...winner };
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
  meta: Partial<Pick<TournamentBracketSlot, 'name' | 'characterId' | 'themeColor'>>,
): void {
  if (!tournament) return;
  for (const m of tournament.matches) {
    for (const slot of [m.p1, m.p2]) {
      if (slot && slot.playerId === playerId) {
        if (meta.name) slot.name = meta.name;
        if (meta.characterId) slot.characterId = meta.characterId;
        if (meta.themeColor) slot.themeColor = meta.themeColor;
      }
    }
  }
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
