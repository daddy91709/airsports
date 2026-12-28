import { describe, expect, it } from 'vitest';
import {
  BASKETBALL_CONSTANTS,
  BasketballSportModule,
  evaluateBasketballShot,
} from './basketball-module.js';

describe('Basketball 3-point shootout, Money Rack & Grab mechanics', () => {
  it('awards 1 pt for swish/bank, 2 pts for Golden Money Ball, 0 for rim-out/airball', () => {
    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: true, points: 1, kind: 'swish' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, true),
    ).toMatchObject({ made: true, points: 2, kind: 'money' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.88, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: true, points: 1, kind: 'bank' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0.14, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: false, points: 0, kind: 'rim_out' });
  });

  it('starts in pick_money_rack, animates grab -> hold -> drop, and scores Money Rack (6 pts) & regular rack (4 pts)', async () => {
    const bb = new BasketballSportModule();
    await bb.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    expect(bb.getSnapshot().phase).toBe('pick_money_rack');
    expect(bb.getSnapshot().rackBallsRemaining).toEqual([3, 3, 3, 3, 3]);

    // Hover & select Rack 0 (Left Corner) as ALL-GOLD Money Rack
    bb.applyInput({ type: 'HOVER_RACK', rackIndex: 0 });
    expect(bb.getSnapshot().hoveredRackIndex).toBe(0);
    bb.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: 0 });
    expect(bb.getSnapshot().phase).toBe('ready');
    expect(bb.getSnapshot().moneyRackIndex).toBe(0);
    expect(bb.getSnapshot().isMoneyBall).toBe(true);

    // Grab -> grabbing -> holding -> drop restores cart ball cleanly
    bb.applyInput({ type: 'GRAB_BALL' });
    expect(bb.getSnapshot().phase).toBe('grabbing');
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(2);
    for (let s = 0; s < 20; s++) bb.step(1 / 60);
    expect(bb.getSnapshot().phase).toBe('holding');
    bb.applyInput({ type: 'DROP_BALL' });
    expect(bb.getSnapshot().phase).toBe('ready');
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(3);

    // Shoot all 3 Golden Money Balls on Rack 0 -> 2 + 2 + 2 = 6 pts!
    for (let b = 0; b < 3; b++) {
      bb.applyInput({ type: 'GRAB_BALL' });
      for (let s = 0; s < 20; s++) bb.step(1 / 60);
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: b * 1000 },
      });
      for (let s = 0; s < 140; s++) bb.step(1 / 60);
    }
    expect(bb.getSnapshot().spotIndex).toBe(1);
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(0);
    expect(bb.getSnapshot().players[0]!.rackScores[0]).toBe(6);

    // Shoot all 3 balls on regular Rack 1 -> 1 + 1 + 2 = 4 pts!
    for (let b = 0; b < 3; b++) {
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 4000 + b * 1000 },
      });
      for (let s = 0; s < 140; s++) bb.step(1 / 60);
    }
    const snap = bb.getSnapshot();
    expect(snap.spotIndex).toBe(2);
    expect(snap.ballInRack).toBe(1);
    expect(snap.players[0]!.rackScores[1]).toBe(4);
    expect(snap.players[0]!.totalScore).toBe(10);
    bb.dispose();
  });
});
