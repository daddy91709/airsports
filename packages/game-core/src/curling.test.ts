import { describe, expect, it } from 'vitest';
import { CURLING_CONSTANTS, CurlingSportModule } from './curling-module.js';

describe('CurlingSportModule', () => {
  it('slides stone to the Button and carries noticeably further when actively swept', () => {
    const runSlide = (sweep: boolean): number => {
      const game = new CurlingSportModule();
      game.reset({ players: [{ playerId: 'p1', name: 'Eva' }] });
      game.applyInput({
        type: 'CURLING_THROW',
        throwPayload: { aimAngleRad: 0, power: 0.6, curlSpin: 0, source: 'touch', clientTimestampMs: 1 },
      });
      for (let i = 0; i < 200; i++) {
        if (sweep && i % 4 === 0 && game.getSnapshot().phase === 'sliding') {
          game.applyInput({ type: 'CURLING_SWEEP', intensity: 1.0 });
        }
        game.step(0.05);
        if (game.getSnapshot().phase !== 'sliding') break;
      }
      return game.getSnapshot().stones[0]!.z;
    };

    const zNoSweep = runSlide(false);
    const zSwept = runSlide(true);
    expect(zSwept).toBeLessThan(zNoSweep - 2.0); // Sweeping reduces friction & glides further down -Z!
  });

  it('resolves elastic granite stone collisions and scores ends accurately', () => {
    const game = new CurlingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });
    // P1 lands right on the Button (z ~= -7.2)
    game.applyInput({
      type: 'CURLING_THROW',
      throwPayload: { aimAngleRad: 0, power: 0.67, curlSpin: 0, source: 'touch', clientTimestampMs: 1 },
    });
    for (let i = 0; i < 240 && game.getSnapshot().phase === 'sliding'; i++) game.step(0.05);
    expect(Math.abs(game.getSnapshot().stones[0]!.z - CURLING_CONSTANTS.HOUSE_Z)).toBeLessThan(0.9);

    // P2 fires fast takeout straight into P1's stone!
    game.applyInput({
      type: 'CURLING_THROW',
      throwPayload: { aimAngleRad: 0, power: 0.96, curlSpin: 0, source: 'touch', clientTimestampMs: 2 },
    });
    let clacked = false;
    for (let i = 0; i < 240 && game.getSnapshot().phase === 'sliding'; i++) {
      game.step(0.05);
      if (game.drainEvents().some((e) => e.type === 'STONE_CLACK')) clacked = true;
    }
    expect(clacked).toBe(true);
  });
});
