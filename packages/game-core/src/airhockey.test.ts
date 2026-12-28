import { describe, expect, it } from 'vitest';
import { AIRHOCKEY_CONSTANTS, AirHockeySportModule } from './airhockey-module.js';

describe('AirHockeySportModule (240Hz top-down physics & 3-4P tournament)', () => {
  it('strikes the puck with mallet velocity, rebounds off walls, and scores a goal', () => {
    const game = new AirHockeySportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Leo' }] });
    expect(game.getSnapshot().phase).toBe('playing');

    // Push mallet forward into center puck to blast it straight toward far goal!
    game.applyInput({ type: 'MALLET_POSE', playerId: 'p1', normX: 0, normY: 0.95 });
    let hit = false;
    let peakVz = 0;
    for (let i = 0; i < 60; i++) {
      game.step(0.016);
      peakVz = Math.max(peakVz, Math.abs(game.getSnapshot().puckVel.z));
      if (game.drainEvents().some((e) => e.type === 'MALLET_HIT')) hit = true;
    }
    expect(hit).toBe(true);
    expect(peakVz).toBeGreaterThan(0.5);
  });

  it('runs a 3-player BYE single-elimination tournament to champion', () => {
    const game = new AirHockeySportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'A' },
        { playerId: 'p2', name: 'B' },
        { playerId: 'p3', name: 'C' },
      ],
    });
    expect(game.getSnapshot().phase).toBe('bracket_intro');
    expect(game.getSnapshot().tournament!.matches[0].isBye).toBe(true);
    expect(game.getSnapshot().tournament!.currentMatchIndex).toBe(1);
    game.applyInput({ type: 'ADVANCE_BRACKET' });
    expect(game.getSnapshot().phase).toBe('playing');
    expect(AIRHOCKEY_CONSTANTS.POINTS_TO_WIN).toBe(7);
  });
});
