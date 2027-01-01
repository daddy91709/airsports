import { describe, expect, it } from 'vitest';
import { FrisbeeSportModule, drawFrisbeeCourse, evaluateFrisbeeLanding } from './frisbee-module.js';
import { mulberry32 } from './random.js';

describe('FrisbeeSportModule', () => {
  it('scores bullseye, gold, sand, and ocean splash zones accurately', () => {
    expect(evaluateFrisbeeLanding(0.2, -14.5, 0, -14.5).points).toBe(100);
    expect(evaluateFrisbeeLanding(2.0, -14.5, 0, -14.5).points).toBe(60);
    expect(evaluateFrisbeeLanding(3.5, -14.5, 0, -14.5).points).toBe(30);
    expect(evaluateFrisbeeLanding(6.0, -14.5, 0, -14.5).isSplash).toBe(true);
  });

  it('draws four different targets, nearest first', () => {
    const targets = drawFrisbeeCourse(mulberry32(5));
    expect(new Set(targets.map((h) => h.name)).size).toBe(4);
    const distances = targets.map((h) => -h.targetZ);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it('glides disc smoothly onto Lagoon Sandbar target and finishes all 4 holes', () => {
    const game = new FrisbeeSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Kai' }] });

    for (let h = 0; h < 4; h++) {
      const hole = game.getSnapshot().hole;
      const aim = Math.atan2(hole.targetX, -hole.targetZ);
      const pwr = Math.min(0.95, Math.max(0.45, (-hole.targetZ - 8) / 15));
      game.applyInput({
        type: 'FRISBEE_THROW',
        throwPayload: { aimAngleRad: aim, power: pwr, tiltRad: -hole.windX * 0.2, source: 'touch', clientTimestampMs: h * 100 },
      });
      for (let t = 0; t < 240; t++) {
        game.step(0.05);
        if (game.getSnapshot().phase === 'aiming' || game.getSnapshot().isGameFinished) break;
      }
    }

    const fin = game.getSnapshot();
    expect(fin.isGameFinished).toBe(true);
    expect(fin.players[0]!.totalScore).toBeGreaterThanOrEqual(120);
  });
});
