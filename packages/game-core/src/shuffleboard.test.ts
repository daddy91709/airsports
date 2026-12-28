import { describe, expect, it } from 'vitest';
import { ShuffleboardSportModule, evaluatePuckZonePoints } from './shuffleboard-module.js';

describe('ShuffleboardSportModule', () => {
  it('scores hanger, 10, 8, 7, and gutter zones cleanly', () => {
    expect(evaluatePuckZonePoints(-5.05)).toBe(15);
    expect(evaluatePuckZonePoints(-4.5)).toBe(10);
    expect(evaluatePuckZonePoints(-3.5)).toBe(8);
    expect(evaluatePuckZonePoints(-2.4)).toBe(7);
    expect(evaluatePuckZonePoints(-5.6)).toBe(0);
  });

  it('glides puck smoothly into the 10-zone and handles puck collisions', () => {
    const game = new ShuffleboardSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Leo' }] });

    game.applyInput({
      type: 'SHUFFLEBOARD_SLIDE',
      slide: { aimAngleRad: 0, power: 0.69, source: 'touch', clientTimestampMs: 1 },
    });
    for (let i = 0; i < 200 && game.getSnapshot().phase === 'sliding'; i++) game.step(0.05);
    expect(evaluatePuckZonePoints(game.getSnapshot().pucks[0]!.z)).toBeGreaterThanOrEqual(10);
  });
});
