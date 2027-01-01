import { MINIGAME_CATALOG, type PlayerSummary } from '@airsports/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadRecords, newRecord, saveRecords, type SportRecord } from './records.js';
import { SportMatch } from './SportMatch.js';

const player = (playerId: string): PlayerSummary =>
  ({ playerId, name: playerId.toUpperCase(), characterId: 'soda', themeColor: 'sky' }) as PlayerSummary;
const players = [player('a'), player('b')];
const held = (value: number): SportRecord => ({
  value,
  holder: 'OLD',
  characterId: 'pizza',
  themeColor: 'sky',
});

describe('newRecord', () => {
  it('keeps the best result with the name of who made it', () => {
    const entries = [
      { playerId: 'a', value: 120 },
      { playerId: 'b', value: 150 },
    ];
    expect(newRecord('bowling', entries, players, undefined)).toMatchObject({ value: 150, holder: 'B' });
    expect(newRecord('bowling', entries, players, held(149))).toMatchObject({ value: 150 });
    expect(newRecord('bowling', entries, players, held(150))).toBeNull();
  });

  it('prefers the lowest value in races and golf, even below zero', () => {
    const entries = [
      { playerId: 'a', value: -2 },
      { playerId: 'b', value: 0 },
    ];
    expect(newRecord('golf', entries, players, held(-1))).toMatchObject({ value: -2, holder: 'A' });
    expect(newRecord('jetski', [{ playerId: 'a', value: null }], players, undefined)).toBeNull();
  });

  it('ignores bots, absent players and empty scores', () => {
    const entries = [
      { playerId: 'ai-bot', value: 300 },
      { playerId: 'a', value: 0 },
    ];
    expect(newRecord('bowling', entries, players, undefined)).toBeNull();
  });

  it('names everyone who shares the feat', () => {
    const entries = players.map((p) => ({ playerId: p.playerId, value: 9 }));
    expect(newRecord('tennis', entries, players, undefined)?.holder).toBe('A & B');
  });
});

describe('saved records', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubStorage = (initial: string | null): void => {
    let saved = initial;
    vi.stubGlobal('localStorage', {
      getItem: () => saved,
      setItem: (_key: string, value: string) => (saved = value),
    });
  };

  it('survive a reload and drop damaged entries', () => {
    stubStorage(null);
    saveRecords({ darts: held(90) });
    expect(loadRecords()).toEqual({ darts: held(90) });

    stubStorage(JSON.stringify({ darts: { value: 'x' }, unknown: held(1), golf: held(-3) }));
    expect(loadRecords()).toEqual({ golf: held(-3) });
    stubStorage('{broken');
    expect(loadRecords()).toEqual({});
  });
});

it.each(MINIGAME_CATALOG.map((g) => g.id))('%s has no record before anyone plays', async (sport) => {
  const match = new SportMatch(sport);
  await match.prepare(players);
  if (sport === 'golf') return;
  expect(newRecord(sport, match.recordEntries(), players, undefined)).toBeNull();
});
