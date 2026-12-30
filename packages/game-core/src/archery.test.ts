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

  it('applies 2D diagonal crosswind drift and low-draw gravity drop predictably', () => {
    const calm = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      0,
      0,
    );
    expect(calm.x).toBeCloseTo(0, 3);
    expect(calm.y).toBeCloseTo(0, 3);

    const windy = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      4.0,
      0,
    );
    expect(windy.x).toBeGreaterThan(0.25);
    expect(windy.y).toBeCloseTo(0, 3);

    const diag = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      -3.0,
      2.5,
    );
    expect(diag.x).toBeLessThan(-0.2);
    expect(diag.y).toBeGreaterThan(0.2);

    const underDraw = computeArrowLanding(
      { aimX: 0, aimY: 0, drawPower: 0.35, stability: 1, source: 'keyboard', clientTimestampMs: 0 },
      20,
      0,
      0,
    );
    expect(underDraw.y).toBeLessThan(-0.15);
  });

  it('generates randomized changing diagonal gusts per arrow and tracks PERFECT 30! when compensated', async () => {
    const arch = new ArcherySportModule();
    await arch.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    expect(arch.getSnapshot().distanceM).toBe(12);

    const seenWinds: string[] = [];
    for (let a = 0; a < 3; a++) {
      const s0 = arch.getSnapshot();
      seenWinds.push(`${s0.windX},${s0.windY}`);
      const distFactor = s0.distanceM / 20;
      const driftScale = distFactor * distFactor * 0.095;
      arch.applyInput({
        type: 'ARCHERY_RELEASE',
        release: {
          aimX: -s0.windX * driftScale,
          aimY: -s0.windY * driftScale,
          drawPower: 0.85,
          stability: 1,
          source: 'keyboard',
          clientTimestampMs: a * 1000,
        },
      });
      for (let s = 0; s < 120; s++) arch.step(1 / 60);
    }

    // Wind shifts between consecutive arrows within the turn
    expect(new Set(seenWinds).size).toBeGreaterThanOrEqual(2);
    const snap = arch.getSnapshot();
    expect(snap.activePlayerIndex).toBe(1);
    expect(snap.players[0]!.totalScore).toBe(30);
    expect(snap.players[0]!.xCount).toBe(3);

    // Next player in the same round faces the exact same fair gust sequence starting from arrow 1
    expect(`${snap.windX},${snap.windY}`).toBe(seenWinds[0]);

    // Across multiple resets, horizontal component always predominates (no near-vertical winds)
    for (let run = 0; run < 10; run++) {
      arch.reset({ players: [{ playerId: 'p1', name: 'Luca' }] });
      for (let r = 0; r < 4; r++) {
        for (let a = 0; a < 3; a++) {
          const s = arch.getSnapshot();
          expect(Math.abs(s.windX)).toBeGreaterThan(Math.abs(s.windY));
          arch.applyInput({
            type: 'ARCHERY_RELEASE',
            release: { aimX: 0, aimY: 0, drawPower: 0.85, stability: 1, source: 'keyboard', clientTimestampMs: a * 1000 },
          });
          for (let step = 0; step < 120; step++) arch.step(1 / 60);
        }
      }
    }
    arch.dispose();
  });
});
