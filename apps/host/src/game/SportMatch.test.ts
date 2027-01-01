import { describe, expect, it, vi } from 'vitest';
import type { MinigameId, PlayerSummary } from '@airsports/protocol';
import { ABSENT_GRACE_SEC, AbsentTurnWatcher } from './AbsentTurnWatcher.js';
import { SportMatch } from './SportMatch.js';
import { topScorerIds } from './sports/shared.js';

const player = (playerId: string, connected = true): PlayerSummary =>
  ({ playerId, name: playerId, slot: 1, connected, characterId: 'pizza', themeColor: 'sky' }) as PlayerSummary;

const everyone = (...ids: string[]) => ids.map((id) => player(id));

async function startMatch<K extends MinigameId>(sport: K, ...ids: string[]): Promise<SportMatch<K>> {
  const match = new SportMatch(sport);
  await match.prepare(everyone(...ids));
  return match;
}

describe('SportMatch.shouldRestartFor', () => {
  it.each(['pingpong', 'boxing', 'chambara', 'airhockey', 'dogfight'] as const)(
    'keeps a %s tournament when someone joins between two matches',
    async (sport) => {
      const match = await startMatch(sport, 'a', 'b', 'c', 'd');
      const joined = everyone('a', 'b', 'c', 'd', 'e');
      expect(match.shouldRestartFor(joined)).toBe(true);

      const played = structuredClone(match.getSnapshot());
      played.tournament!.matches[0]!.winnerId = 'a';
      vi.spyOn(match, 'getSnapshot').mockReturnValue(played);
      expect(match.shouldRestartFor(joined)).toBe(false);
    },
  );

  it('ignores drops, reconnects and metadata changes on a fresh match', async () => {
    const match = await startMatch('darts', 'a', 'b');
    expect(match.shouldRestartFor([player('a'), player('b', false)])).toBe(false);
    expect(match.shouldRestartFor(everyone('a', 'b'))).toBe(false);

    const solo = await startMatch('darts', 'a');
    expect(solo.shouldRestartFor(everyone('a', 'b'))).toBe(true);
    expect(solo.shouldRestartFor([player('a'), player('b', false)])).toBe(false);
  });

  it('does not wipe a basketball turn whose shots all missed', async () => {
    const match = await startMatch('basketball', 'a');
    const snap = structuredClone(match.getSnapshot());
    snap.players[0]!.attempts = 1;
    vi.spyOn(match, 'getSnapshot').mockReturnValue(snap);
    expect(match.shouldRestartFor(everyone('a', 'b'))).toBe(false);
  });

  it('does not rebuild tennis for a fifth player', async () => {
    const match = await startMatch('tennis', 'a', 'b', 'c', 'd');
    expect(match.shouldRestartFor(everyone('a', 'b', 'c', 'd', 'e'))).toBe(false);
  });
});

describe('SportMatch.playAbsentTurn', () => {
  it.each([
    'bowling',
    'darts',
    'golf',
    'archery',
    'basketball',
    'baseball',
    'curling',
    'frisbee',
    'shuffleboard',
    'cornhole',
    'pingpong',
    'tennis',
    'airhockey',
  ] as const)(
    'finishes a %s match in which every player left',
    async (sport) => {
      const match: SportMatch = (await startMatch(sport, 'a', 'b')) as unknown as SportMatch;
      if (sport === 'tennis') match.applyInput({ type: 'START_MATCH' });
      for (let sec = 0; !match.isOver && sec < 1200; sec += 0.05) {
        // Time runs faster for the absence than for the game, only to keep the test short.
        match.playAbsentTurn(0.5, ['spectator']);
        match.step(0.05);
      }
      expect(match.isOver).toBe(true);
    },
    60_000,
  );
});

describe('AbsentTurnWatcher', () => {
  it('waits for the grace period, then keeps playing quickly until the player is back', () => {
    const w = new AbsentTurnWatcher();
    expect(w.update(ABSENT_GRACE_SEC - 0.1, 'b', ['a'])).toBe(false);
    expect(w.update(0.2, 'b', ['a'])).toBe(true);
    expect(w.update(1, 'b', ['a'])).toBe(false);
    expect(w.update(1, 'b', ['a'])).toBe(true);
    expect(w.update(60, 'b', ['a', 'b'])).toBe(false);
    expect(w.update(2, 'b', ['a'])).toBe(false);
  });

  it('never plays when the room is empty or nobody is awaited', () => {
    const w = new AbsentTurnWatcher();
    expect(w.update(999, 'b', [])).toBe(false);
    expect(w.update(999, null, ['a'])).toBe(false);
  });
});

describe('topScorerIds', () => {
  const p = (playerId: string, totalScore: number) => ({ playerId, totalScore });
  it('shares ties and gives no win when nobody scored, except solo', () => {
    expect(topScorerIds([p('a', 5), p('b', 5), p('c', 1)])).toEqual(['a', 'b']);
    expect(topScorerIds([p('a', 0), p('b', 0)])).toEqual([]);
    expect(topScorerIds([p('a', 0)])).toEqual(['a']);
    expect(topScorerIds([p('a', -9), p('b', -12)], true)).toEqual(['a']);
  });
});
