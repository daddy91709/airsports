import { describe, expect, it } from 'vitest';
import { JetSkiSportModule, jetskiWaveHeight } from './jetski-module.js';

describe('JetSkiSportModule', () => {
  it('supports carving steer, crest jump trick boost, turbo boost, and buoy gate scoring', async () => {
    const mod = new JetSkiSportModule();
    await mod.init({
      players: [{ playerId: 'p1', name: 'Marco', characterId: 'soda', themeColor: 'sky' }],
      courseLengthM: 180,
      seed: 303,
    });

    const initSnap = mod.getSnapshot();
    expect(initSnap.riders).toHaveLength(4);
    expect(initSnap.gates.length).toBeGreaterThanOrEqual(8);
    expect(initSnap.ramps.length).toBeGreaterThanOrEqual(6);
    expect(Math.abs(jetskiWaveHeight(0, 10, 1))).toBeLessThan(1.0);
    // Camera looks toward +Z: +X is screen-left and -X is screen-right, so P1 starts on screen-left
    expect(initSnap.riders[0]!.x).toBeGreaterThan(initSnap.riders[3]!.x);

    // Positive steer (+1 = right) carves toward screen-right (-X) and banks right (+roll)
    mod.applyInput({ type: 'STEER', playerId: 'p1', steer: 1, throttle: 1 });
    for (let i = 0; i < 6; i++) mod.step(0.04);
    const afterRightCarve = mod.getSnapshot().riders[0]!;
    expect(afterRightCarve.vx).toBeLessThan(-1);
    expect(afterRightCarve.roll).toBeGreaterThan(0.1);

    // Trigger turbo boost with initial 45 boost gauge
    mod.applyInput({
      type: 'ACTION',
      playerId: 'p1',
      action: { kind: 'boost', power: 1, source: 'touch', clientTimestampMs: 100 },
    });
    expect(mod.getSnapshot().riders[0]!.boostTimer).toBeGreaterThan(1.0);
    expect(mod.getSnapshot().riders[0]!.boostGauge).toBeLessThan(25);

    // Trigger wave jump
    mod.applyInput({
      type: 'ACTION',
      playerId: 'p1',
      action: { kind: 'jump', power: 0.95, source: 'imu', clientTimestampMs: 200 },
    });
    expect(mod.getSnapshot().riders[0]!.airborne).toBe(true);

    // Steer through upcoming gates until finish (+steer moves toward -X)
    let clearedGate = false;
    let landedJump = false;
    for (let i = 0; i < 400 && !mod.getSnapshot().isGameFinished; i++) {
      const snap = mod.getSnapshot();
      const r0 = snap.riders[0]!;
      const nextGate = snap.gates.find((g) => g.z > r0.z);
      if (nextGate) {
        mod.applyInput({
          type: 'STEER',
          playerId: 'p1',
          steer: Math.max(-1, Math.min(1, (r0.x - nextGate.x) * 0.45)),
          throttle: 1.0,
        });
      }
      mod.step(0.04);
      for (const ev of mod.drainEvents()) {
        if (ev.type === 'BUOY_GATE' && ev.playerIndex === 0) clearedGate = true;
        if (ev.type === 'WAVE_LAND_BOOST' && ev.playerIndex === 0) landedJump = true;
      }
    }

    const done = mod.getSnapshot();
    expect(clearedGate).toBe(true);
    expect(landedJump).toBe(true);
    expect(done.isGameFinished).toBe(true);
    expect(done.winnerPlayerId).toBeTruthy();
  });

  it('uses an 840m island course with balanced AI bots that a skilled human beats cleanly', async () => {
    const mod = new JetSkiSportModule();
    await mod.init({
      players: [{ playerId: 'p1', name: 'Marco', characterId: 'soda', themeColor: 'sky' }],
      seed: 505,
    });

    const init = mod.getSnapshot();
    expect(init.courseLengthM).toBe(840);
    expect(init.gates.length).toBeGreaterThanOrEqual(20);
    expect(init.ramps.length).toBeGreaterThanOrEqual(12);

    for (let i = 0; i < 1500 && !mod.getSnapshot().isGameFinished; i++) {
      const snap = mod.getSnapshot();
      const r0 = snap.riders[0]!;
      const nextGate = snap.gates.find((g) => g.z > r0.z);
      if (nextGate) {
        mod.applyInput({
          type: 'STEER',
          playerId: 'p1',
          steer: Math.max(-1, Math.min(1, (r0.x - nextGate.x) * 0.45)),
          throttle: 1.0,
        });
      }
      if (r0.boostGauge >= 45 && r0.boostTimer <= 0) {
        mod.applyInput({
          type: 'ACTION',
          playerId: 'p1',
          action: { kind: 'boost', power: 1, source: 'touch', clientTimestampMs: i * 40 },
        });
      }
      mod.step(0.04);
    }

    const done = mod.getSnapshot();
    expect(done.isGameFinished).toBe(true);
    expect(done.winnerPlayerId).toBe('p1');
    expect(done.riders[0]!.rank).toBe(1);
  });
});
