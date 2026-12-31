import { describe, expect, it } from 'vitest';
import { BaseballSportModule, evaluateBaseballSwing } from './baseball-module.js';

describe('BaseballSportModule', () => {
  it('scores tightened sweet-spot home runs, rejects marginal timing, and doubles golden fireball points', () => {
    const hr = evaluateBaseballSwing(0.1, { power: 0.9, elevation: 0.2, source: 'touch', clientTimestampMs: 1 }, false);
    expect(hr.kind).toBe('homerun');
    expect(hr.points).toBe(3);
    expect(hr.distanceM).toBeGreaterThan(110);

    // Marginal timing (0.85m off plate) is no longer an easy Home Run!
    const marginal = evaluateBaseballSwing(0.85, { power: 0.9, elevation: 0.2, source: 'touch', clientTimestampMs: 1 }, false);
    expect(marginal.kind).not.toBe('homerun');

    const goldenHr = evaluateBaseballSwing(-0.15, { power: 0.95, elevation: 0.2, source: 'touch', clientTimestampMs: 2 }, true);
    expect(goldenHr.kind).toBe('homerun');
    expect(goldenHr.points).toBe(6);

    const miss = evaluateBaseballSwing(-6.0, { power: 0.8, elevation: 0, source: 'touch', clientTimestampMs: 3 }, false);
    expect(miss.kind).toBe('strike');
    expect(miss.points).toBe(0);
  });

  it('pauses in batter_ready for each player and requires BATTER_READY before pitching', () => {
    const game = new BaseballSportModule();
    game.reset({
      seed: 77,
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Sofia' },
      ],
    });

    // Starts in batter_ready and never auto-pitches
    expect(game.getSnapshot().phase).toBe('batter_ready');
    for (let i = 0; i < 60; i++) game.step(0.05);
    expect(game.getSnapshot().phase).toBe('batter_ready');
    expect(game.getSnapshot().readyAnimProgress).toBe(1);

    // Ready Batter 1 and play through all 5 pitches
    game.applyInput({ type: 'BATTER_READY' });
    expect(game.getSnapshot().phase).toBe('windup');

    const seenKinds = new Set<string>();
    for (let t = 0; t < 1200; t++) {
      const snap = game.getSnapshot();
      if (snap.activePlayerIndex === 1) break;
      if (snap.phase === 'pitching') seenKinds.add(snap.pitchKind);
      game.step(0.02);
    }

    // Should include surprise fast/trick pitches and pause cleanly in batter_ready for Batter 2!
    const p2Start = game.getSnapshot();
    expect(p2Start.activePlayerIndex).toBe(1);
    expect(p2Start.phase).toBe('batter_ready');
    expect(seenKinds.has('turbo_heater')).toBe(true);
    expect(seenKinds.has('golden')).toBe(true);

    // Confirm Batter 2 stays waiting until ready tap
    for (let i = 0; i < 40; i++) game.step(0.05);
    expect(game.getSnapshot().phase).toBe('batter_ready');
    game.applyInput({ type: 'BATTER_READY' });
    expect(game.getSnapshot().phase).toBe('windup');
  });

  it('plays a complete 5-pitch derby with tighter timing and finishes cleanly', () => {
    const game = new BaseballSportModule();
    game.reset({ seed: 123, players: [{ playerId: 'p1', name: 'Slugger' }] });
    game.applyInput({ type: 'BATTER_READY' });

    for (let t = 0; t < 2000; t++) {
      const snap = game.getSnapshot();
      if (snap.isGameFinished) break;
      if (snap.phase === 'pitching' && Math.abs(snap.ballPos.z) < 0.48) {
        game.applyInput({
          type: 'BASEBALL_SWING',
          swing: { power: 0.92, elevation: 0.2, source: 'touch', clientTimestampMs: t * 20 },
        });
      }
      game.step(0.016);
    }

    const fin = game.getSnapshot();
    expect(fin.isGameFinished).toBe(true);
    expect(fin.players[0]!.homeRuns).toBe(5);
    expect(fin.players[0]!.totalScore).toBe(18); // 4*3 + 1*6 golden ball!
  });
});
