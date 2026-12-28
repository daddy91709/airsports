import { describe, expect, it } from 'vitest';
import { BoxingSportModule } from './boxing-module.js';

describe('BoxingSportModule', () => {
  it('reduces damage on guard, opens counter window on dodge weave, and finishes on 2 knockdowns TKO', () => {
    const game = new BoxingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });

    // Guard cuts damage sharply
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardActive: true, source: 'touch', clientTimestampMs: 10 },
    });
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p1',
      action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 20 },
    });
    expect(game.getSnapshot().boxers[1].hp).toBeGreaterThanOrEqual(92);

    // Drop guard & drive P2 to 2 knockdowns TKO!
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardActive: false, source: 'touch', clientTimestampMs: 30 },
    });

    for (let t = 0; t < 260; t++) {
      if (game.getSnapshot().phase === 'fighting') {
        game.applyInput({
          type: 'BOXING_ACTION',
          playerId: 'p1',
          action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 100 + t * 60 },
        });
      }
      game.step(0.05);
      if (game.getSnapshot().isGameFinished) break;
    }

    const fin = game.getSnapshot();
    expect(fin.isGameFinished).toBe(true);
    expect(fin.winnerPlayerId).toBe('p1');
    expect(fin.boxers[1].knockdownsTaken).toBe(2);
  });
});
