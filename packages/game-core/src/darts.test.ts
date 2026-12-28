import { describe, expect, it } from 'vitest';
import { DARTS_CONSTANTS, scoreDartHit } from './darts-scoring.js';
import { DartsSportModule } from './darts-module.js';

describe('Darts scoring & SportModule', () => {
  it('scores regulation polar sectors accurately', () => {
    expect(scoreDartHit(0, 0).score).toBe(50);
    expect(scoreDartHit(0, 0).ring).toBe('bullseye');

    expect(scoreDartHit(0.012, 0).score).toBe(25);
    expect(scoreDartHit(0.012, 0).ring).toBe('outer_bull');

    // Top 12 o'clock triple ring = T20 (60)
    const t20 = scoreDartHit(0, 0.101);
    expect(t20.score).toBe(60);
    expect(t20.label).toBe('T20');

    // Right 3 o'clock double ring = D6 (12)
    const d6 = scoreDartHit(0.164, 0);
    expect(d6.score).toBe(12);
    expect(d6.label).toBe('D6');

    // Bottom 6 o'clock single = 3
    const s3 = scoreDartHit(0, -0.05);
    expect(s3.score).toBe(3);
    expect(s3.multiplier).toBe(1);

    // Outside double ring = MISS
    expect(scoreDartHit(0.20, 0).score).toBe(0);
    expect(scoreDartHit(0.20, 0).ring).toBe('miss');
  });

  it('throws 3 darts, triggers 180!, rotates players, and finishes cleanly', async () => {
    const darts = new DartsSportModule();
    await darts.init({
      maxRounds: 1,
      players: [
        { playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' },
        { playerId: 'p2', name: 'Elena', characterId: 'burger', themeColor: 'coral' },
      ],
    });

    // P1 throws three exact T20s -> 180!
    for (let d = 0; d < 3; d++) {
      darts.applyInput({
        type: 'DART_RELEASE',
        release: {
          aimX: 0,
          aimY: 0.101,
          power: 0.74, // neutral vertical bias -> dead center on T20
          stability: 1.0,
          source: 'keyboard',
          clientTimestampMs: d * 1000,
        },
      });
      for (let i = 0; i < 95; i++) darts.step(0.02);
    }

    const afterP1 = darts.getSnapshot();
    expect(afterP1.players[0]?.totalScore).toBe(180);
    expect(afterP1.lastCallout).toBe('180!');
    expect(afterP1.phase).toBe('turn_end');

    // Wait past turn_end timer -> rotates to P2 with cleared board
    for (let i = 0; i < 40; i++) darts.step(0.05);
    const p2Turn = darts.getSnapshot();
    expect(p2Turn.activePlayerId).toBe('p2');
    expect(p2Turn.stuckDarts).toHaveLength(0);

    // P2 throws three bullseyes -> 150
    for (let d = 0; d < 3; d++) {
      darts.applyInput({
        type: 'DART_RELEASE',
        release: {
          aimX: 0,
          aimY: 0,
          power: 0.74,
          stability: 1.0,
          source: 'keyboard',
          clientTimestampMs: 4000 + d * 1000,
        },
      });
      for (let i = 0; i < 95; i++) darts.step(0.02);
    }
    for (let i = 0; i < 40; i++) darts.step(0.05);

    const endSnap = darts.getSnapshot();
    expect(endSnap.phase).toBe('game_over');
    expect(endSnap.players[1]?.totalScore).toBe(150);
    expect(DARTS_CONSTANTS.MAX_ROUNDS).toBe(5);
  });

  it('holds longer in impact phase for bullseye and miss than regular single hits', async () => {
    const darts = new DartsSportModule();
    await darts.init({
      maxRounds: 1,
      players: [{ playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' }],
    });

    // Regular single 20 -> short impact hold
    darts.applyInput({
      type: 'DART_RELEASE',
      release: {
        aimX: 0,
        aimY: 0.06,
        power: 0.74,
        stability: 1.0,
        source: 'keyboard',
        clientTimestampMs: 0,
      },
    });
    for (let i = 0; i < 48; i++) darts.step(0.02); // 0.96s > 0.34 + 0.48
    expect(darts.getSnapshot().phase).toBe('aiming');

    // Bullseye -> extended reaction impact hold
    darts.applyInput({
      type: 'DART_RELEASE',
      release: {
        aimX: 0,
        aimY: 0,
        power: 0.74,
        stability: 1.0,
        source: 'keyboard',
        clientTimestampMs: 1000,
      },
    });
    for (let i = 0; i < 48; i++) darts.step(0.02); // still showcasing reaction
    expect(darts.getSnapshot().phase).toBe('impact');
    for (let i = 0; i < 47; i++) darts.step(0.02); // total 1.90s > 0.34 + 1.45
    expect(darts.getSnapshot().phase).toBe('aiming');

    // Restart and verify miss also uses extended reaction impact hold
    darts.reset();
    darts.applyInput({
      type: 'DART_RELEASE',
      release: {
        aimX: 0.21,
        aimY: 0,
        power: 0.74,
        stability: 1.0,
        source: 'keyboard',
        clientTimestampMs: 2000,
      },
    });
    for (let i = 0; i < 48; i++) darts.step(0.02);
    expect(darts.getSnapshot().phase).toBe('impact');
    expect(darts.getSnapshot().lastHit?.ring).toBe('miss');
    for (let i = 0; i < 47; i++) darts.step(0.02);
    expect(darts.getSnapshot().phase).toBe('aiming');
  });

  it('adds base hand-tremor sway and scatters real throws inside the wider reticle', async () => {
    const darts = new DartsSportModule();
    await darts.init({
      maxRounds: 1,
      players: [{ playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' }],
    });

    const t0 = darts.getSnapshot();
    expect(t0.spreadRadius).toBeGreaterThan(0.03);
    for (let i = 0; i < 20; i++) darts.step(0.025);
    const t1 = darts.getSnapshot();
    expect(Math.hypot(t1.aimX - t0.aimX, t1.aimY - t0.aimY)).toBeGreaterThan(0.002);

    // Real imperfect throw (stability 0.78) lands noticeably off exact (0, 0) within reticle radius
    darts.applyInput({
      type: 'DART_RELEASE',
      release: {
        aimX: 0,
        aimY: 0,
        power: 0.74,
        stability: 0.78,
        source: 'touch',
        clientTimestampMs: 1234,
      },
    });
    const fd = darts.getSnapshot().flyingDart!;
    const offset = Math.hypot(fd.targetX, fd.targetY - DARTS_CONSTANTS.BULL_Y);
    expect(offset).toBeGreaterThan(0.002);
    expect(offset).toBeLessThan(0.05);
  });
});
