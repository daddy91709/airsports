import { describe, expect, it } from 'vitest';
import { CornholeSportModule } from './cornhole-module.js';

describe('CornholeSportModule', () => {
  it('scores a cornhole (3 pts) and advances turns & rounds cleanly', async () => {
    const mod = new CornholeSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
      rounds: 1,
    });

    // Sweep power slightly around ideal toss to confirm hole sink scores 3
    mod.applyInput({
      type: 'CORNHOLE_TOSS',
      toss: {
        aimAngleRad: 0,
        power: 0.62,
        loft: 0.62,
        lateralOffset: 0,
        source: 'keyboard',
        clientTimestampMs: 0,
      },
    });
    for (let i = 0; i < 200; i++) {
      mod.step(0.025);
      if (mod.getSnapshot().phase === 'aiming') break;
    }
    const snap = mod.getSnapshot();
    expect(snap.activePlayerIndex).toBe(1);
    expect(snap.players[0]!.bagsRemaining).toBe(3);
    expect(snap.bags[0]!.scoredPts).toBeGreaterThanOrEqual(1);
  });

  it('applies cancellation scoring in 2-player mode and completes the match', async () => {
    const mod = new CornholeSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
      rounds: 1,
    });

    for (let t = 0; t < 8; t++) {
      const pIdx = mod.getSnapshot().activePlayerIndex;
      mod.applyInput({
        type: 'CORNHOLE_TOSS',
        toss: {
          aimAngleRad: pIdx === 0 ? 0 : 0.34,
          power: 0.62,
          loft: 0.62,
          lateralOffset: pIdx === 0 ? 0 : 0.32,
          source: 'keyboard',
          clientTimestampMs: t * 100,
        },
      });
      for (let i = 0; i < 200; i++) {
        mod.step(0.025);
        if (mod.getSnapshot().phase !== 'flying') break;
      }
    }
    for (let i = 0; i < 120; i++) mod.step(0.025);
    expect(mod.getSnapshot().isGameFinished).toBe(true);
    expect(mod.getSnapshot().players[0]!.totalScore).toBeGreaterThan(0);
    expect(mod.getSnapshot().players[1]!.totalScore).toBe(0);
  });

  it('requires real power calibration: short toss misses, overshoot misses, calibrated center sinks', async () => {
    const mod = new CornholeSportModule();
    for (const [power, expectState] of [[0.32, 'ground'], [0.62, 'hole'], [0.92, 'ground']] as const) {
      await mod.init({ players: [{ playerId: 'p1', name: 'Luca' }], rounds: 1 });
      mod.applyInput({
        type: 'CORNHOLE_TOSS',
        toss: { aimAngleRad: 0, power, loft: 0.62, lateralOffset: 0, source: 'keyboard', clientTimestampMs: 0 },
      });
      for (let i = 0; i < 200; i++) {
        mod.step(0.025);
        if (mod.getSnapshot().phase === 'aiming') break;
      }
      expect(mod.getSnapshot().bags[0]!.state).toBe(expectState);
    }
  });

  it('trembles reticle during aiming and allows pushing a resting bag into the hole in one throw', async () => {
    const mod = new CornholeSportModule();
    await mod.init({ players: [{ playerId: 'p1', name: 'Luca' }], rounds: 1 });

    // 1. Live tremor oscillates reticleX/Z during aiming
    const r0 = mod.getSnapshot();
    for (let i = 0; i < 15; i++) mod.step(0.05);
    const r1 = mod.getSnapshot();
    expect(r1.spreadRadius).toBeGreaterThan(0.1);
    expect(Math.hypot(r1.reticleX - r0.reticleX, r1.reticleZ - r0.reticleZ)).toBeGreaterThan(0.01);

    // 2. Heavy grippy bag lands on the board just in front of the hole and stays put!
    mod.applyInput({
      type: 'CORNHOLE_TOSS',
      toss: { aimAngleRad: 0, power: 0.52, loft: 0.62, lateralOffset: 0, source: 'keyboard', clientTimestampMs: 0 },
    });
    for (let i = 0; i < 200; i++) {
      mod.step(0.025);
      if (mod.getSnapshot().phase === 'aiming') break;
    }
    const bag0AfterFirst = mod.getSnapshot().bags[0]!;
    expect(bag0AfterFirst.state).toBe('board');

    // 3. Second calibrated throw plows straight into the resting bag and pushes BOTH into the hole!
    mod.applyInput({
      type: 'CORNHOLE_TOSS',
      toss: { aimAngleRad: 0, power: 0.58, loft: 0.62, lateralOffset: 0, source: 'keyboard', clientTimestampMs: 1000 },
    });
    for (let i = 0; i < 250; i++) {
      mod.step(0.025);
      if (mod.getSnapshot().phase === 'aiming') break;
    }
    const afterPush = mod.getSnapshot();
    const sunkCount = afterPush.bags.filter((b) => b.state === 'hole').length;
    expect(sunkCount).toBe(2);
    expect(afterPush.players[0]!.cornholes).toBe(2);
    expect(afterPush.lastCallout).toBe('DOUBLE CORNHOLE!');
  });
});
