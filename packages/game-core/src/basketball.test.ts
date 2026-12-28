import { describe, expect, it } from 'vitest';
import {
  BasketballSportModule,
  evaluateBasketballShot,
} from './basketball-module.js';

describe('Basketball 3-point shootout & Money Ball module', () => {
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

  it('completes a 3-ball rack (1 + 1 + 2 = 4 pts) and advances to Spot 2', async () => {
    const bb = new BasketballSportModule();
    await bb.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    expect(bb.getSnapshot().spotIndex).toBe(0);

    for (let b = 0; b < 3; b++) {
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: b * 1000 },
      });
      for (let s = 0; s < 140; s++) bb.step(1 / 60);
    }

    const snap = bb.getSnapshot();
    expect(snap.spotIndex).toBe(1);
    expect(snap.ballInRack).toBe(1);
    expect(snap.players[0]!.totalScore).toBe(4);
    expect(snap.players[0]!.rackScores[0]).toBe(4);
    bb.dispose();
  });
});
