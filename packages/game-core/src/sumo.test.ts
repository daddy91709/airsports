import { describe, expect, it } from 'vitest';
import { SumoSportModule } from './sumo-module.js';

describe('SumoSportModule', () => {
  it('fills to 4 fighters, tilts plate under weight, shrinks arena, and resolves ring-outs', async () => {
    const mod = new SumoSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Kenji', characterId: 'onigiri', themeColor: 'sky' },
        { playerId: 'p2', name: 'Elena', characterId: 'gyoza', themeColor: 'coral' },
      ],
      maxRounds: 3,
    });

    const start = mod.getSnapshot();
    expect(start.fighters).toHaveLength(4);
    expect(start.phase).toBe('fighting');
    expect(start.round).toBe(1);
    const r0 = start.plateRadius;

    // Wait past initial 0.4s shove lock & shove P1 toward edge/rival
    for (let i = 0; i < 15; i++) mod.step(0.04);
    mod.applyInput({
      type: 'SHOVE',
      playerId: 'p1',
      shove: { dirX: 1, dirZ: 0, power: 1.0, source: 'touch', clientTimestampMs: 600 },
    });
    const afterShove = mod.getSnapshot().fighters[0]!;
    expect(afterShove.dashTimer).toBeGreaterThan(0);
    expect(afterShove.dashCooldown).toBeGreaterThan(0);

    // Keep both humans near center so Round 1 stays active past the 7s shrink threshold
    let minRadiusSeen = r0;
    let maxTiltSeen = 0;
    for (let i = 0; i < 240; i++) {
      const snap = mod.getSnapshot();
      for (const pid of ['p1', 'p2']) {
        const f = snap.fighters.find((x) => x.playerId === pid)!;
        mod.applyInput({ type: 'MOVE', playerId: pid, moveX: -f.x * 0.4, moveZ: -f.z * 0.4 });
      }
      mod.step(0.04);
      const after = mod.getSnapshot();
      minRadiusSeen = Math.min(minRadiusSeen, after.plateRadius);
      maxTiltSeen = Math.max(maxTiltSeen, Math.abs(after.plateTiltX) + Math.abs(after.plateTiltZ));
    }
    expect(minRadiusSeen).toBeLessThan(r0);
    expect(maxTiltSeen).toBeGreaterThan(0.01);

    // Drive P2 straight off the plate to confirm ring-out event
    let sawRingOut = false;
    mod.applyInput({ type: 'MOVE', playerId: 'p2', moveX: 1, moveZ: 1 });
    for (let i = 0; i < 300; i++) {
      mod.step(0.04);
      for (const ev of mod.drainEvents()) {
        if (ev.type === 'RING_OUT') sawRingOut = true;
      }
      if (sawRingOut) break;
    }
    expect(sawRingOut).toBe(true);
  });

  it('completes a Best-of-3 match and declares a champion', async () => {
    const mod = new SumoSportModule();
    await mod.init({
      players: [{ playerId: 'p1', name: 'Hero', characterId: 'pizza', themeColor: 'amber' }],
      maxRounds: 3,
    });

    // Let AI + shrinking plate play out until game_over
    for (let i = 0; i < 2600 && !mod.getSnapshot().isGameFinished; i++) {
      // Gently steer P1 toward center so rounds resolve swiftly
      const f0 = mod.getSnapshot().fighters[0]!;
      mod.applyInput({
        type: 'MOVE',
        playerId: 'p1',
        moveX: -f0.x * 0.2,
        moveZ: -f0.z * 0.2,
      });
      mod.step(0.05);
    }
    const done = mod.getSnapshot();
    expect(done.isGameFinished).toBe(true);
    expect(done.winnerPlayerId).toBeTruthy();
  });

  it('computes fighter height matching Three.js XYZ tilted plate surface and auto-aims neutral shoves', async () => {
    const mod = new SumoSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'A', characterId: 'pizza', themeColor: 'sky' },
        { playerId: 'p2', name: 'B', characterId: 'burger', themeColor: 'coral' },
      ],
      maxRounds: 3,
    });

    // Push P1 toward +X/+Z so plate tilts strongly under weight while staying on plate, then verify f.y matches Three.js R_x(tx)*R_z(tz)*[x,0,z]
    mod.applyInput({ type: 'MOVE', playerId: 'p1', moveX: 0.8, moveZ: 0.4 });
    for (let i = 0; i < 15; i++) mod.step(0.04);
    const tilted = mod.getSnapshot();
    const f0 = tilted.fighters[0]!;
    expect(f0.alive).toBe(true);
    const expectedY =
      f0.x * Math.sin(tilted.plateTiltZ) * Math.cos(tilted.plateTiltX) -
      f0.z * Math.sin(tilted.plateTiltX);
    expect(f0.y).toBeCloseTo(expectedY, 3);

    // Neutral shove (0, 0) auto-aims toward nearest living rival instead of blindly heading -Z
    const beforeVx = f0.vx;
    const beforeVz = f0.vz;
    mod.applyInput({
      type: 'SHOVE',
      playerId: 'p1',
      shove: { dirX: 0, dirZ: 0, power: 0.9, source: 'touch', clientTimestampMs: 1500 },
    });
    const after = mod.getSnapshot().fighters[0]!;
    const dvx = after.vx - beforeVx;
    const dvz = after.vz - beforeVz;
    // Find nearest living rival to f0 at shove time
    let nearest = tilted.fighters[1]!;
    let bestD = Infinity;
    for (let j = 1; j < tilted.fighters.length; j++) {
      const o = tilted.fighters[j]!;
      if (!o.alive) continue;
      const d = Math.hypot(o.x - f0.x, o.z - f0.z);
      if (d < bestD) {
        bestD = d;
        nearest = o;
      }
    }
    const dot = dvx * (nearest.x - f0.x) + dvz * (nearest.z - f0.z);
    expect(dot).toBeGreaterThan(0);
  });
});
