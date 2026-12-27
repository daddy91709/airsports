import { describe, expect, it } from 'vitest';
import { BowlingScorer, isUsbcSplit } from './scoring.js';

describe('BowlingScorer (10-frame official rules)', () => {
  it('scores a perfect 300 game (12 strikes)', () => {
    const scorer = new BowlingScorer([{ playerId: 'p1', name: 'Alice' }]);
    for (let i = 0; i < 12; i++) {
      const res = scorer.recordRoll(10);
      expect(res.isStrike).toBe(true);
      if (i === 0) expect(res.callout).toBe('STRIKE!');
      if (i === 1) expect(res.callout).toBe('DOUBLE!');
      if (i >= 2) expect(res.callout).toBe('TURKEY!');
    }
    expect(scorer.isGameFinished()).toBe(true);
    const player = scorer.getScoreboard().players[0]!;
    expect(player.totalScore).toBe(300);
    expect(player.frames.map((f) => f.cumulativeScore)).toEqual([
      30, 60, 90, 120, 150, 180, 210, 240, 270, 300,
    ]);
    expect(player.frames[9]!.symbols).toEqual(['X', 'X', 'X']);
  });

  it('scores an all-gutter game as 0', () => {
    const scorer = new BowlingScorer();
    for (let i = 0; i < 20; i++) {
      const res = scorer.recordRoll(0);
      expect(res.isGutter).toBe(true);
      expect(res.callout).toBe('GUTTER');
    }
    expect(scorer.isGameFinished()).toBe(true);
    expect(scorer.getScoreboard().players[0]!.totalScore).toBe(0);
    expect(scorer.getScoreboard().players[0]!.frames[0]!.symbols).toEqual(['-', '-']);
  });

  it('scores all spares (5 + 5) with final 5 bonus as 150', () => {
    const scorer = new BowlingScorer();
    for (let i = 0; i < 21; i++) {
      scorer.recordRoll(5);
    }
    expect(scorer.isGameFinished()).toBe(true);
    const p = scorer.getScoreboard().players[0]!;
    expect(p.totalScore).toBe(150);
    expect(p.frames[0]!.symbols).toEqual(['5', '/']);
    expect(p.frames[9]!.symbols).toEqual(['5', '/', '5']);
  });

  it('handles 10th frame strike + open bonus rolls cleanly', () => {
    const scorer = new BowlingScorer();
    // 9 frames of open 4+3 = 7 -> 63
    for (let f = 0; f < 9; f++) {
      scorer.recordRoll(4);
      scorer.recordRoll(3);
    }
    // Frame 10: X, 7, 2 -> +19 = 82
    const r1 = scorer.recordRoll(10);
    expect(r1.needsFullRackReset).toBe(true);
    expect(r1.frameEnded).toBe(false);
    const r2 = scorer.recordRoll(7);
    expect(r2.needsFullRackReset).toBe(false);
    expect(r2.frameEnded).toBe(false);
    const r3 = scorer.recordRoll(2);
    expect(r3.frameEnded).toBe(true);
    expect(r3.gameFinished).toBe(true);

    const p = scorer.getScoreboard().players[0]!;
    expect(p.totalScore).toBe(82);
    expect(p.frames[9]!.symbols).toEqual(['X', '7', '2']);
  });

  it('defers unresolved strike/spare cumulative scores until bonus rolls arrive', () => {
    const scorer = new BowlingScorer();
    scorer.recordRoll(10); // Frame 1 strike
    expect(scorer.getScoreboard().players[0]!.frames[0]!.cumulativeScore).toBeNull();
    scorer.recordRoll(6); // Frame 2 roll 1
    expect(scorer.getScoreboard().players[0]!.frames[0]!.cumulativeScore).toBeNull();
    scorer.recordRoll(4); // Frame 2 spare
    expect(scorer.getScoreboard().players[0]!.frames[0]!.cumulativeScore).toBe(20);
    expect(scorer.getScoreboard().players[0]!.frames[1]!.cumulativeScore).toBeNull();
    scorer.recordRoll(3); // Frame 3 roll 1 resolves Frame 2 spare
    expect(scorer.getScoreboard().players[0]!.frames[1]!.cumulativeScore).toBe(33);
  });

  it('rotates turns across multiple players per frame', () => {
    const scorer = new BowlingScorer([
      { playerId: 'p1', name: 'One' },
      { playerId: 'p2', name: 'Two' },
    ]);
    expect(scorer.getActivePlayer().playerId).toBe('p1');
    scorer.recordRoll(10); // p1 strike ends frame 1 -> p2 turn
    expect(scorer.getActivePlayer().playerId).toBe('p2');
    scorer.recordRoll(4); // p2 roll 1 stays on p2
    expect(scorer.getActivePlayer().playerId).toBe('p2');
    scorer.recordRoll(5); // p2 roll 2 ends frame 1 -> back to p1 frame 2
    expect(scorer.getActivePlayer().playerId).toBe('p1');
    expect(scorer.getActivePlayer().currentFrame).toBe(2);
  });

  it('handles 10th-frame X/-/ and -//X bonus combos and sanitizes non-finite inputs', () => {
    const s1 = new BowlingScorer();
    for (let f = 0; f < 9; f++) {
      s1.recordRoll(0);
      s1.recordRoll(0);
    }
    s1.recordRoll(10);
    s1.recordRoll(Number.NaN); // sanitized to 0
    const r3 = s1.recordRoll(10);
    expect(r3.isSpare).toBe(true);
    expect(s1.isGameFinished()).toBe(true);
    const p1 = s1.getScoreboard().players[0]!;
    expect(p1.totalScore).toBe(20);
    expect(p1.frames[9]!.symbols).toEqual(['X', '-', '/']);

    const s2 = new BowlingScorer();
    for (let f = 0; f < 9; f++) {
      s2.recordRoll(0);
      s2.recordRoll(0);
    }
    s2.recordRoll(0);
    s2.recordRoll(10);
    const bonus = s2.recordRoll(10);
    expect(bonus.isStrike).toBe(true);
    expect(s2.getScoreboard().players[0]!.totalScore).toBe(20);
    expect(s2.getScoreboard().players[0]!.frames[9]!.symbols).toEqual(['-', '/', 'X']);
  });

  it('detects official USBC Rule 2h splits and excludes non-splits (washouts, sleepers, diagonal clusters)', () => {
    // Classic USBC splits (Rule 2h(1) missing pin between & Rule 2h(2) missing pin immediately ahead)
    expect(isUsbcSplit([7, 10])).toBe(true); // Bedposts / goalposts
    expect(isUsbcSplit([4, 6])).toBe(true); // Big Four core
    expect(isUsbcSplit([7, 9])).toBe(true);
    expect(isUsbcSplit([8, 10])).toBe(true);
    expect(isUsbcSplit([2, 7])).toBe(true); // Baby split
    expect(isUsbcSplit([3, 10])).toBe(true); // Baby split
    expect(isUsbcSplit([5, 6])).toBe(true); // Official USBC Rule 2h(2) example (3-pin down ahead)
    expect(isUsbcSplit([4, 5])).toBe(true); // 2-pin down ahead
    expect(isUsbcSplit([2, 3])).toBe(true); // 1-pin down ahead
    expect(isUsbcSplit([7, 8])).toBe(true); // 4-pin down ahead
    expect(isUsbcSplit([8, 9])).toBe(true); // 5-pin down ahead
    expect(isUsbcSplit([9, 10])).toBe(true); // 6-pin down ahead
    expect(isUsbcSplit([5, 7, 10])).toBe(true); // Lily / sour apple
    expect(isUsbcSplit([4, 7, 10])).toBe(true);
    expect(isUsbcSplit([4, 9])).toBe(true);
    expect(isUsbcSplit([6, 7])).toBe(true);

    // Non-splits per USBC rules
    expect(isUsbcSplit([1, 7, 10])).toBe(false); // Headpin standing (washout, NOT a split)
    expect(isUsbcSplit([2, 8])).toBe(false); // Sleeper / double wood
    expect(isUsbcSplit([3, 9])).toBe(false); // Sleeper / double wood
    expect(isUsbcSplit([2, 4])).toBe(false); // Diagonal front-to-back neighbor
    expect(isUsbcSplit([3, 6])).toBe(false); // Diagonal front-to-back neighbor
    expect(isUsbcSplit([3, 5, 6])).toBe(false); // 3-pin ahead connects 5 & 6
    expect(isUsbcSplit([2, 4, 5])).toBe(false); // 2-pin ahead connects 4 & 5
    expect(isUsbcSplit([4, 7, 8])).toBe(false); // 4-pin ahead connects 7 & 8
    expect(isUsbcSplit([2, 4, 7, 8])).toBe(false); // Connected cluster
    expect(isUsbcSplit([7])).toBe(false); // Single pin
    expect(isUsbcSplit([])).toBe(false); // Strike
  });

  it('emits SPLIT! and SPLIT SPARE! callouts and preserves character/theme metadata', () => {
    const scorer = new BowlingScorer([
      { playerId: 'p1', name: 'Chef', characterId: 'gyoza', themeColor: 'emerald' },
    ]);

    expect(scorer.getActivePlayer().characterId).toBe('gyoza');
    expect(scorer.getActivePlayer().themeColor).toBe('emerald');

    // Frame 1: leave 7-10 split (8 pins knocked), then convert it!
    const r1 = scorer.recordRoll(8, [7, 10]);
    expect(r1.isSplit).toBe(true);
    expect(r1.isSplitSpare).toBe(false);
    expect(r1.callout).toBe('SPLIT!');
    expect(scorer.getScoreboard().players[0]!.frames[0]!.isSplit).toBe(true);
    expect(scorer.getScoreboard().players[0]!.frames[0]!.splitRollIndices).toEqual([0]);

    const r2 = scorer.recordRoll(2, []);
    expect(r2.isSpare).toBe(true);
    expect(r2.isSplitSpare).toBe(true);
    expect(r2.callout).toBe('SPLIT SPARE!');

    // Frame 2: leave 4-6 split and miss it -> regular open roll on roll 2
    const r3 = scorer.recordRoll(8, [4, 6]);
    expect(r3.isSplit).toBe(true);
    expect(r3.callout).toBe('SPLIT!');
    const r4 = scorer.recordRoll(1, [6]);
    expect(r4.isSpare).toBe(false);
    expect(r4.isSplitSpare).toBe(false);
    expect(r4.callout).toBeNull();

    // Update metadata mid-match without losing frame scores
    expect(
      scorer.updatePlayerMetadata('p1', { name: 'Master Chef', characterId: 'broccoli', themeColor: 'mint' }),
    ).toBe(true);
    const updated = scorer.getScoreboard().players[0]!;
    expect(updated.name).toBe('Master Chef');
    expect(updated.characterId).toBe('broccoli');
    expect(updated.themeColor).toBe('mint');
    expect(updated.totalScore).toBe(27); // Frame 1: 10+8=18, Frame 2: 9 -> 27
  });

  it('detects split and split spare on 10th-frame bonus rack after a strike', () => {
    const scorer = new BowlingScorer([{ playerId: 'p1', name: 'Pro' }]);
    for (let f = 0; f < 9; f++) {
      scorer.recordRoll(0);
      scorer.recordRoll(0);
    }
    const strike = scorer.recordRoll(10, []);
    expect(strike.isStrike).toBe(true);
    const splitRoll = scorer.recordRoll(8, [2, 7]);
    expect(splitRoll.isSplit).toBe(true);
    expect(splitRoll.callout).toBe('SPLIT!');
    expect(scorer.getScoreboard().players[0]!.frames[9]!.splitRollIndices).toEqual([1]);
    const conv = scorer.recordRoll(2, []);
    expect(conv.isSpare).toBe(true);
    expect(conv.isSplitSpare).toBe(true);
    expect(conv.callout).toBe('SPLIT SPARE!');
    expect(conv.gameFinished).toBe(true);
  });
});
