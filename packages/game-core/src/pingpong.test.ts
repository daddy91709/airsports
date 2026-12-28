import { describe, expect, it } from 'vitest';
import { PingPongSportModule } from './pingpong-module.js';

describe('PingPongSportModule', () => {
  it('serves, rallies cleanly across the table, and awards points on smash winners', () => {
    const game = new PingPongSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Mina' }] });

    // Serve!
    game.applyInput({
      type: 'PINGPONG_STROKE',
      playerId: 'p1',
      stroke: { aimX: 0.3, power: 0.7, spin: 0.2, source: 'touch', clientTimestampMs: 1 },
    });
    expect(game.getSnapshot().phase).toBe('rally');
    expect(game.getSnapshot().rallyCount).toBe(1);

    let bounced = false;
    for (let t = 0; t < 180; t++) {
      game.step(0.04);
      for (const ev of game.drainEvents()) {
        if (ev.type === 'TABLE_BOUNCE') bounced = true;
      }
      const s = game.getSnapshot();
      if (s.phase === 'rally' && s.hitterIndex === 0 && s.inReturnWindow) {
        game.applyInput({
          type: 'PINGPONG_STROKE',
          playerId: 'p1',
          stroke: { aimX: -0.6, power: 0.98, spin: 0.5, source: 'touch', clientTimestampMs: 100 + t * 40 },
        });
      }
      if (s.players[0].score >= 1) break;
    }

    expect(bounced).toBe(true);
    expect(game.getSnapshot().players[0].score).toBeGreaterThanOrEqual(1);
  });
});
