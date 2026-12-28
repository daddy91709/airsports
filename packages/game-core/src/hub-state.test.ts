import { describe, expect, it } from 'vitest';
import type { PlayerSummary } from '@airsports/protocol';
import {
  HUB_COUNTDOWN_SECONDS,
  computePartyLeaderboard,
  evaluateBriefingReady,
  evaluateExitVotes,
  evaluateHubVotes,
  evaluatePostGameVotes,
  resolvePartyHostId,
} from './hub-state.js';

function makePlayer(slot: number, connected = true): PlayerSummary {
  return {
    playerId: `p${slot}`,
    name: `Player ${slot}`,
    slot,
    connected,
    calibrated: true,
    transport: connected ? 'webrtc' : 'disconnected',
    characterId: slot === 1 ? 'pizza' : slot === 2 ? 'burger' : slot === 3 ? 'nigiri' : 'gyoza',
    themeColor: slot === 1 ? 'sky' : slot === 2 ? 'coral' : slot === 3 ? 'emerald' : 'amber',
  };
}

describe('hub-state', () => {
  it('uses a 5 second automatic countdown', () => {
    expect(HUB_COUNTDOWN_SECONDS).toBe(5);
  });

  it('requires all connected players to vote for automatic countdown', () => {
    const res = evaluateHubVotes(['p1', 'p2'], { p1: 'bowling' });
    expect(res.votedCount).toBe(1);
    expect(res.totalPlayers).toBe(2);
    expect(res.allVoted).toBe(false);
    expect(res.majorityGameId).toBeNull();
  });

  it('selects majority game when everyone connected votes for playable games', () => {
    const res = evaluateHubVotes(['p1', 'p2', 'p3'], {
      p1: 'bowling',
      p2: 'bowling',
      p3: 'bowling',
    });
    expect(res.allVoted).toBe(true);
    expect(res.isTie).toBe(false);
    expect(res.majorityGameId).toBe('bowling');
    expect(res.tally).toEqual({ bowling: 3 });
  });

  it('ignores non-playable games and disconnected players', () => {
    const res = evaluateHubVotes(['p1', 'p2'], {
      p1: 'bowling',
      p2: 'unknown_sport' as MinigameId, // coming soon / invalid -> ignored
      p3: 'bowling', // disconnected -> ignored
    });
    expect(res.votedCount).toBe(1);
    expect(res.allVoted).toBe(false);
    expect(res.majorityGameId).toBeNull();

    const afterDisconnect = evaluateHubVotes(['p1'], {
      p1: 'bowling',
      p2: 'bowling',
    });
    expect(afterDisconnect.totalPlayers).toBe(1);
    expect(afterDisconnect.allVoted).toBe(true);
    expect(afterDisconnect.majorityGameId).toBe('bowling');
  });

  it('computes top-4 leaderboard and assigns crown only once leader has >= 1 win', () => {
    const players = [makePlayer(1), makePlayer(2), makePlayer(3), makePlayer(4)];
    const zeroWins = computePartyLeaderboard(players, {});
    expect(zeroWins.leaderPlayerId).toBeNull();
    expect(zeroWins.leaderboard).toHaveLength(4);

    const withWins = computePartyLeaderboard(players, {
      p1: { bowling: 1 },
      p2: { bowling: 3 },
      p3: { bowling: 2 },
    });
    expect(withWins.leaderPlayerId).toBe('p2');
    expect(withWins.leaderboard.map((r) => r.playerId)).toEqual(['p2', 'p3', 'p1', 'p4']);
    expect(withWins.leaderboard[0]?.totalWins).toBe(3);
    expect(withWins.leaderboard[0]?.winsByGame).toEqual({ bowling: 3 });
  });

  it('resolves Party Host to lowest-slot connected player', () => {
    expect(resolvePartyHostId([])).toBeNull();
    expect(resolvePartyHostId([makePlayer(1), makePlayer(2)])).toBe('p1');
    expect(resolvePartyHostId([makePlayer(1, false), makePlayer(2, true)])).toBe('p2');
    expect(resolvePartyHostId([makePlayer(1, false), makePlayer(2, false)])).toBe('p1');
  });

  it('evaluates vote-to-exit across 2 and 3 connected players', () => {
    // 2 players (Host p1 + Guest p2): single guest voting exit does NOT force-quit host
    const twoP = evaluateExitVotes([makePlayer(1), makePlayer(2)], 'p1', { p2: true });
    expect(twoP.exitVoteCount).toBe(1);
    expect(twoP.totalPlayers).toBe(2);
    expect(twoP.shouldExit).toBe(false);

    // 3 players (Host p1 + Guests p2, p3): 1 guest voting -> stays in game
    const threePPartial = evaluateExitVotes(
      [makePlayer(1), makePlayer(2), makePlayer(3)],
      'p1',
      { p2: true },
    );
    expect(threePPartial.exitVoteCount).toBe(1);
    expect(threePPartial.nonHostVotedCount).toBe(1);
    expect(threePPartial.shouldExit).toBe(false);

    // 3 players: BOTH non-host guests voting -> exits automatically without host vote
    const threePUnanimousGuests = evaluateExitVotes(
      [makePlayer(1), makePlayer(2), makePlayer(3)],
      'p1',
      { p2: true, p3: true },
    );
    expect(threePUnanimousGuests.shouldExit).toBe(true);

    // All connected players voting -> exits
    const allExit = evaluateExitVotes([makePlayer(1), makePlayer(2)], 'p1', { p1: true, p2: true });
    expect(allExit.shouldExit).toBe(true);
  });

  it('evaluates pre-game briefing readiness', () => {
    expect(evaluateBriefingReady(['p1', 'p2'], { p1: true })).toEqual({
      readyCount: 1,
      totalPlayers: 2,
      allReady: false,
    });
    expect(evaluateBriefingReady(['p1', 'p2'], { p1: true, p2: true })).toEqual({
      readyCount: 2,
      totalPlayers: 2,
      allReady: true,
    });
    expect(evaluateBriefingReady([], {}).allReady).toBe(false);
  });

  it('evaluates post-game Play Again vs Main Menu majority voting and ties', () => {
    // 1P solo vote resolves immediately
    expect(evaluatePostGameVotes(['p1'], { p1: 'play_again' }).winner).toBe('play_again');
    expect(evaluatePostGameVotes(['p1'], { p1: 'main_menu' }).winner).toBe('main_menu');

    // 3P partial (2/3) waits for everyone to vote
    const partial = evaluatePostGameVotes(['p1', 'p2', 'p3'], {
      p1: 'play_again',
      p2: 'play_again',
    });
    expect(partial.allVoted).toBe(false);
    expect(partial.winner).toBeNull();

    // 3P all voted (2-1) resolves to majority
    const majority = evaluatePostGameVotes(['p1', 'p2', 'p3'], {
      p1: 'play_again',
      p2: 'main_menu',
      p3: 'play_again',
    });
    expect(majority.allVoted).toBe(true);
    expect(majority.isTie).toBe(false);
    expect(majority.winner).toBe('play_again');

    // 2P tie (1-1) stays open for flip or Host override
    const tie = evaluatePostGameVotes(['p1', 'p2'], {
      p1: 'play_again',
      p2: 'main_menu',
    });
    expect(tie.allVoted).toBe(true);
    expect(tie.isTie).toBe(true);
    expect(tie.winner).toBeNull();

    // Disconnected player ignored
    const afterDrop = evaluatePostGameVotes(['p1'], {
      p1: 'main_menu',
      p2: 'play_again',
    });
    expect(afterDrop.totalPlayers).toBe(1);
    expect(afterDrop.winner).toBe('main_menu');
  });
});
