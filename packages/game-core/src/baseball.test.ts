import { describe, expect, it } from 'vitest';
import { BaseballSportModule, evaluateBaseballSwing } from './baseball-module.js';

describe('BaseballSportModule', () => {
  it('scores sweet-spot home runs and doubles golden fireball points', () => {
    const hr = evaluateBaseballSwing(0.1, { power: 0.9, elevation: 0.2, source: 'touch', clientTimestampMs: 1 }, false);
    expect(hr.kind).toBe('homerun');
    expect(hr.points).toBe(3);
    expect(hr.distanceM).toBeGreaterThan(110);

    const goldenHr = evaluateBaseballSwing(-0.15, { power: 0.95, elevation: 0.2, source: 'touch', clientTimestampMs: 2 }, true);
    expect(goldenHr.kind).toBe('homerun');
    expect(goldenHr.points).toBe(6);

    const miss = evaluateBaseballSwing(-6.0, { power: 0.8, elevation: 0, source: 'touch', clientTimestampMs: 3 }, false);
    expect(miss.kind).toBe('strike');
    expect(miss.points).toBe(0);
  });

  it('plays a complete 5-pitch derby and finishes with winner event', () => {
    const game = new BaseballSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Slugger' }] });

    for (let t = 0; t < 500; t++) {
      const snap = game.getSnapshot();
      if (snap.isGameFinished) break;
      if (snap.phase === 'pitching' && Math.abs(snap.ballPos.z) < 0.7) {
        game.applyInput({
          type: 'BASEBALL_SWING',
          swing: { power: 0.92, elevation: 0.2, source: 'touch', clientTimestampMs: t * 50 },
        });
      }
      game.step(0.05);
    }

    const fin = game.getSnapshot();
    expect(fin.isGameFinished).toBe(true);
    expect(fin.players[0]!.homeRuns).toBe(5);
    expect(fin.players[0]!.totalScore).toBe(18); // 4*3 + 1*6 golden ball!
  });
});
