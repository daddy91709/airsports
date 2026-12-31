import { describe, expect, it } from 'vitest';
import {
  ArcherySportModule,
  BaseballSportModule,
  BasketballSportModule,
  BowlingSportModule,
  BoxingSportModule,
  ChambaraSportModule,
  CornholeSportModule,
  CurlingSportModule,
  DartsSportModule,
  FrisbeeSportModule,
  GolfSportModule,
  PingPongSportModule,
  ShuffleboardSportModule,
  TennisSportModule,
} from '@airsports/game-core';
import type { MinigameId, PlayerSummary } from '@airsports/protocol';
import {
  ABSENT_GRACE_SEC,
  AbsentTurnWatcher,
  type SportInputMap,
  type SportSnapshotMap,
  buildAutoPlayInput,
  getAwaitedPlayerId,
  shouldRebuildRoster,
  topScorerIds,
} from './matchLifecycle.js';

const player = (playerId: string, connected = true): PlayerSummary =>
  ({ playerId, name: playerId, slot: 1, connected, characterId: 'pizza', themeColor: 'sky' }) as PlayerSummary;

const roster = (...ids: string[]) => ({ players: ids.map((id) => ({ playerId: id, name: id })) });

interface Playable {
  init(config: { players: { playerId: string; name: string }[] }): Promise<void>;
  reset(config: { players: { playerId: string; name: string }[] }): void;
  step(dt: number): void;
  applyInput(input: never): void;
  getSnapshot(): { phase: string };
}

describe('shouldRebuildRoster', () => {
  it.each([
    ['pingpong', () => new PingPongSportModule()],
    ['boxing', () => new BoxingSportModule()],
    ['chambara', () => new ChambaraSportModule()],
  ] as [('pingpong' | 'boxing' | 'chambara'), () => Playable][])(
    'keeps a %s tournament when someone joins between two matches',
    async (sport, create) => {
      const mod = create();
      await mod.init(roster('a', 'b', 'c', 'd'));
      const before = mod.getSnapshot() as SportSnapshotMap[typeof sport];
      const joined = ['a', 'b', 'c', 'd', 'e'].map((id) => player(id));
      expect(shouldRebuildRoster(sport, before, ['a', 'b', 'c', 'd'], joined)).toBe(true);

      const played = structuredClone(before);
      played.tournament!.matches[0]!.winnerId = 'a';
      expect(shouldRebuildRoster(sport, played, ['a', 'b', 'c', 'd'], joined)).toBe(false);
    },
  );

  it('ignores drops, reconnects and metadata changes on a fresh match', async () => {
    const mod = new DartsSportModule();
    await mod.init(roster('a', 'b'));
    const snap = mod.getSnapshot();
    expect(shouldRebuildRoster('darts', snap, ['a', 'b'], [player('a'), player('b', false)])).toBe(false);
    expect(shouldRebuildRoster('darts', snap, ['a', 'b'], [player('a'), player('b')])).toBe(false);
    expect(shouldRebuildRoster('darts', snap, ['a'], [player('a'), player('b')])).toBe(true);
    expect(shouldRebuildRoster('darts', snap, ['a'], [player('a'), player('b', false)])).toBe(false);
  });

  it('does not wipe a basketball turn whose shots all missed', async () => {
    const mod = new BasketballSportModule();
    await mod.init(roster('a'));
    const snap = structuredClone(mod.getSnapshot());
    snap.players[0]!.attempts = 1;
    expect(shouldRebuildRoster('basketball', snap, ['a'], [player('a'), player('b')])).toBe(false);
  });

  it('does not rebuild tennis for a fifth player', async () => {
    const mod = new TennisSportModule();
    await mod.init(roster('a', 'b', 'c', 'd'));
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => player(id));
    expect(shouldRebuildRoster('tennis', mod.getSnapshot(), ['a', 'b', 'c', 'd'], five)).toBe(false);
  });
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

describe('auto play', () => {
  it.each([
    ['bowling', () => new BowlingSportModule()],
    ['darts', () => new DartsSportModule()],
    ['golf', () => new GolfSportModule()],
    ['archery', () => new ArcherySportModule()],
    ['basketball', () => new BasketballSportModule()],
    ['baseball', () => new BaseballSportModule()],
    ['curling', () => new CurlingSportModule()],
    ['frisbee', () => new FrisbeeSportModule()],
    ['shuffleboard', () => new ShuffleboardSportModule()],
    ['cornhole', () => new CornholeSportModule()],
    ['pingpong', () => new PingPongSportModule()],
    ['tennis', () => new TennisSportModule()],
  ] as [MinigameId, () => Playable][])('finishes a %s match in which every player left', async (sport, create) => {
    const mod = create();
    await mod.init(roster('a', 'b'));
    if (sport === 'tennis') mod.applyInput({ type: 'START_MATCH' } as never);
    let simulatedSec = 0;
    let idleSec = 0;
    while (mod.getSnapshot().phase !== 'game_over' && simulatedSec < 1200) {
      const snap = mod.getSnapshot() as SportSnapshotMap[MinigameId];
      idleSec = getAwaitedPlayerId(sport, snap) === null ? 0 : idleSec + 0.05;
      if (idleSec > 0.2) {
        const aim = mod instanceof GolfSportModule ? mod.getBaseAimToCupRad() : 0;
        mod.applyInput(buildAutoPlayInput(sport, snap, aim) as SportInputMap[MinigameId] as never);
        idleSec = 0;
      }
      mod.step(0.05);
      simulatedSec += 0.05;
    }
    expect(mod.getSnapshot().phase).toBe('game_over');
  }, 60_000);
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
