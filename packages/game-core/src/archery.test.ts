import { describe, expect, it } from 'vitest';
import {
  ArcherySportModule,
  computeArrowLanding,
  scoreArcheryHit,
} from './archery-module.js';

describe('Archery scoring & Royal Orchard module', () => {
  it('scores regulation Olympic 10-ring distances accurately', () => {
    expect(scoreArcheryHit(0, 0).score).toBe(10);
    expect(scoreArcheryHit(0, 0).isX).toBe(true);
    expect(scoreArcheryHit(0.055, 0).score).toBe(10);
    expect(scoreArcheryHit(0.055, 0).isX).toBe(false);
    expect(scoreArcheryHit(0.08, 0).score).toBe(9);
    expect(scoreArcheryHit(0.20, 0).score).toBe(7);
    expect(scoreArcheryHit(0.58, 0).score).toBe(1);
    expect(scoreArcheryHit(0.65, 0).score).toBe(0);
    expect(scoreArcheryHit(0.65, 0).ringColor).toBe('miss');
  });

  it('applies crosswind drift and low-draw gravity drop predictably', () => {
    const calm = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      0,
    );
    expect(calm.x).toBeCloseTo(0, 3);
    expect(calm.y).toBeCloseTo(0, 3);

    const windy = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      4.0,
    );
    expect(windy.x).toBeGreaterThan(0.25);

    const underDraw = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.35, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      0,
    );
    expect(underDraw.y).toBeLessThan(-0.15);
  });

  it('fires 3 arrows per turn, tracks PERFECT 30!, and rotates to player 2', async () => {
    const arch = new ArcherySportModule();
    await arch.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    expect(arch.getSnapshot().distanceM).toBe(12);
    expect(arch.getSnapshot().windX).toBe(0);

    for (let a = 0; a < 3; a++) {
      arch.applyInput({
        type: 'ARCHERY_RELEASE',
        release: {
          aimX: 0,
          aimY: 0,
          drawPower: 0.85,
          stability: 1,
          source: 'keyboard',
          clientTimestampMs: a * 1000,
        },
      });
      for (let s = 0; s < 120; s++) arch.step(1 / 60);
    }

    const snap = arch.getSnapshot();
    expect(snap.activePlayerIndex).toBe(1);
    expect(snap.players[0]!.totalScore).toBe(30);
    expect(snap.players[0]!.xCount).toBe(3);
    arch.dispose();
  });
});
