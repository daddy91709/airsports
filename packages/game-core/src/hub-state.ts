import {
  type CharacterId,
  type MinigameId,
  type PlayerSummary,
  type PostGameChoice,
  type ThemeColorId,
  getMinigameById,
} from '@airsports/protocol';

export const HUB_COUNTDOWN_SECONDS = 5;

export interface PlayerWinRecord {
  playerId: string;
  name: string;
  slot: number;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  connected: boolean;
  totalWins: number;
  winsByGame: Partial<Record<MinigameId, number>>;
}

export interface HubVoteEvaluation {
  votedCount: number;
  totalPlayers: number;
  allVoted: boolean;
  isTie: boolean;
  majorityGameId: MinigameId | null;
  tally: Partial<Record<MinigameId, number>>;
}

/**
 * Evaluates votes from currently connected players.
 * A game qualifies for the automatic 5s countdown only when ALL connected players
 * have voted AND a single playable game holds a strict plurality/majority (no tie).
 */
export function evaluateHubVotes(
  connectedPlayerIds: readonly string[],
  votes: Readonly<Record<string, MinigameId>>,
): HubVoteEvaluation {
  const tally: Partial<Record<MinigameId, number>> = {};
  let votedCount = 0;

  for (const pid of connectedPlayerIds) {
    const choice = votes[pid];
    if (!choice) continue;
    const spec = getMinigameById(choice);
    if (spec.id !== choice || !spec.playable) continue;
    votedCount++;
    tally[choice] = (tally[choice] ?? 0) + 1;
  }

  const totalPlayers = connectedPlayerIds.length;
  const allVoted = totalPlayers > 0 && votedCount === totalPlayers;

  const sorted = (Object.entries(tally) as Array<[MinigameId, number]>).sort(
    (a, b) => b[1] - a[1],
  );
  const top = sorted[0];
  const second = sorted[1];
  const isTie = Boolean(top && second && top[1] === second[1]);
  const majorityGameId = allVoted && top && !isTie ? top[0] : null;

  return {
    votedCount,
    totalPlayers,
    allVoted,
    isTie,
    majorityGameId,
    tally,
  };
}

export interface LeaderboardResult {
  leaderboard: PlayerWinRecord[];
  leaderPlayerId: string | null;
}

/**
 * Computes the top-4 party leaderboard sorted by total wins desc, then slot asc.
 * Assigns `leaderPlayerId` (Golden Crown) only once #1 has at least 1 win.
 */
export function computePartyLeaderboard(
  players: readonly PlayerSummary[],
  winStore: Readonly<Record<string, Partial<Record<MinigameId, number>>>>,
): LeaderboardResult {
  const records: PlayerWinRecord[] = players.map((p) => {
    const rawWins = winStore[p.playerId] ?? {};
    const winsByGame: Partial<Record<MinigameId, number>> = {};
    let totalWins = 0;
    for (const [gid, count] of Object.entries(rawWins) as Array<[MinigameId, number | undefined]>) {
      if (typeof count === 'number' && count > 0) {
        winsByGame[gid] = count;
        totalWins += count;
      }
    }
    return {
      playerId: p.playerId,
      name: p.name,
      slot: p.slot,
      characterId: p.characterId,
      themeColor: p.themeColor,
      connected: p.connected,
      totalWins,
      winsByGame,
    };
  });

  records.sort((a, b) => {
    if (b.totalWins !== a.totalWins) return b.totalWins - a.totalWins;
    return a.slot - b.slot;
  });

  const leaderboard = records.slice(0, 4);
  const leaderPlayerId =
    leaderboard.length > 0 && leaderboard[0]!.totalWins > 0 ? leaderboard[0]!.playerId : null;

  return { leaderboard, leaderPlayerId };
}

/**
 * Determines which player holds Party Host override authority:
 * lowest-slot connected player, or lowest-slot player if everyone is temporarily reconnecting.
 */
export function resolvePartyHostId(players: readonly PlayerSummary[]): string | null {
  if (players.length === 0) return null;
  const connected = players.filter((p) => p.connected).sort((a, b) => a.slot - b.slot);
  if (connected.length > 0) return connected[0]!.playerId;
  const sorted = [...players].sort((a, b) => a.slot - b.slot);
  return sorted[0]?.playerId ?? null;
}

export interface ExitVoteEvaluation {
  exitVoteCount: number;
  totalPlayers: number;
  nonHostTotal: number;
  nonHostVotedCount: number;
  shouldExit: boolean;
}

/**
 * Evaluates mid-match votes to exit back to the Main Menu (match is NOT counted).
 * Triggers exit when ALL connected players vote to exit OR when there are >= 2
 * non-Host connected players and ALL of them unanimously vote to exit.
 */
export function evaluateExitVotes(
  players: readonly PlayerSummary[],
  partyHostId: string | null,
  exitVotes: Readonly<Record<string, boolean>>,
): ExitVoteEvaluation {
  const connected = players.filter((p) => p.connected);
  const totalPlayers = connected.length;
  let exitVoteCount = 0;
  let nonHostTotal = 0;
  let nonHostVotedCount = 0;

  for (const p of connected) {
    const voted = Boolean(exitVotes[p.playerId]);
    if (voted) exitVoteCount++;
    if (p.playerId !== partyHostId) {
      nonHostTotal++;
      if (voted) nonHostVotedCount++;
    }
  }

  const allVoted = totalPlayers > 0 && exitVoteCount === totalPlayers;
  const allNonHostVoted = nonHostTotal >= 2 && nonHostVotedCount === nonHostTotal;

  return {
    exitVoteCount,
    totalPlayers,
    nonHostTotal,
    nonHostVotedCount,
    shouldExit: allVoted || allNonHostVoted,
  };
}

export interface BriefingReadyEvaluation {
  readyCount: number;
  totalPlayers: number;
  allReady: boolean;
}

/**
 * Evaluates player readiness on the pre-game animated briefing infographic screen.
 */
export function evaluateBriefingReady(
  connectedPlayerIds: readonly string[],
  readyMap: Readonly<Record<string, boolean>>,
): BriefingReadyEvaluation {
  const totalPlayers = connectedPlayerIds.length;
  let readyCount = 0;
  for (const pid of connectedPlayerIds) {
    if (readyMap[pid]) readyCount++;
  }
  return {
    readyCount,
    totalPlayers,
    allReady: totalPlayers > 0 && readyCount === totalPlayers,
  };
}

export interface PostGameVoteEvaluation {
  playAgainCount: number;
  mainMenuCount: number;
  votedCount: number;
  totalPlayers: number;
  allVoted: boolean;
  isTie: boolean;
  winner: PostGameChoice | null;
}

/**
 * Evaluates end-of-match votes (`play_again` vs `main_menu`) from connected players.
 * Resolves to the majority choice once ALL connected players have voted (no tie).
 */
export function evaluatePostGameVotes(
  connectedPlayerIds: readonly string[],
  votes: Readonly<Record<string, PostGameChoice>>,
): PostGameVoteEvaluation {
  let playAgainCount = 0;
  let mainMenuCount = 0;
  let votedCount = 0;

  for (const pid of connectedPlayerIds) {
    const choice = votes[pid];
    if (choice === 'play_again') {
      playAgainCount++;
      votedCount++;
    } else if (choice === 'main_menu') {
      mainMenuCount++;
      votedCount++;
    }
  }

  const totalPlayers = connectedPlayerIds.length;
  const allVoted = totalPlayers > 0 && votedCount === totalPlayers;
  const isTie = allVoted && playAgainCount === mainMenuCount;
  const winner: PostGameChoice | null =
    allVoted && !isTie
      ? playAgainCount > mainMenuCount
        ? 'play_again'
        : 'main_menu'
      : null;

  return {
    playAgainCount,
    mainMenuCount,
    votedCount,
    totalPlayers,
    allVoted,
    isTie,
    winner,
  };
}
