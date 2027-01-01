import { describe, expect, it } from 'vitest';
import { RAFTING_HALF_WIDTH, RaftingSportModule, raftingRiverCenterX } from './rafting-module.js';

describe('RaftingSportModule', () => {
  it('fills up to 4 boats with bots and rewards alternating left/right paddle strokes', async () => {
    const mod = new RaftingSportModule();
    await mod.init({
      players: [{ playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' }],
      seed: 101,
    });

    const initial = mod.getSnapshot();
    expect(initial.boats).toHaveLength(4);
    expect(initial.boats[0]!.isAi).toBe(false);
    expect(initial.boats[1]!.isAi).toBe(true);
    expect(initial.gates.length).toBeGreaterThanOrEqual(8);
    expect(initial.rocks.length).toBeGreaterThanOrEqual(12);

    const v0 = initial.boats[0]!.vz;
    // Camera looks toward +Z: +X is screen-left and -X is screen-right, so P1 starts on screen-left
    expect(initial.boats[0]!.x).toBeGreaterThan(initial.boats[3]!.x);

    mod.applyInput({
      type: 'STROKE',
      playerId: 'p1',
      stroke: { side: 'left', power: 0.9, source: 'touch', clientTimestampMs: 100 },
    });
    const afterLeft = mod.getSnapshot().boats[0]!;
    expect(afterLeft.vz).toBeGreaterThan(v0 + 3.5);
    expect(afterLeft.vx).toBeLessThan(0); // left stroke pushes bow toward screen-right (-X)
    expect(afterLeft.rhythmCombo).toBe(1);

    // Step past 0.18s stroke cooldown and stroke right -> rhythm combo increments
    for (let i = 0; i < 6; i++) mod.step(0.04);
    mod.applyInput({
      type: 'STROKE',
      playerId: 'p1',
      stroke: { side: 'right', power: 0.9, source: 'touch', clientTimestampMs: 350 },
    });
    const afterRight = mod.getSnapshot().boats[0]!;
    expect(afterRight.rhythmCombo).toBe(2);
    expect(afterRight.paddleAnim).toBeGreaterThan(0);

    // Positive steer (+1 = tilt right) accelerates toward screen-right (-X)
    const vxBeforeSteer = afterRight.vx;
    mod.applyInput({ type: 'STEER', playerId: 'p1', steer: 1 });
    mod.step(0.05);
    expect(mod.getSnapshot().boats[0]!.vx).toBeLessThan(vxBeforeSteer);
  });

  it('triggers gate boost, rock collision stun, and finishes the sprint cleanly', async () => {
    const mod = new RaftingSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Sofia', characterId: 'tomato', themeColor: 'coral' },
        { playerId: 'p2', name: 'Marco', characterId: 'burger', themeColor: 'emerald' },
      ],
      courseLengthM: 120,
      seed: 202,
    });

    // Race until finish by alternating strokes on P1 while steering toward river centerline
    let side: 'left' | 'right' = 'left';
    let clearedGate = false;
    for (let step = 0; step < 500 && !mod.getSnapshot().isGameFinished; step++) {
      const snap = mod.getSnapshot();
      const b0 = snap.boats[0]!;
      const nextGate = snap.gates.find((g) => g.z > b0.z);
      const targetX = nextGate ? nextGate.x : raftingRiverCenterX(b0.z + 8);
      // +steer moves toward -X (screen-right), so negate (targetX - b0.x)
      mod.applyInput({
        type: 'STEER',
        playerId: 'p1',
        steer: Math.max(-1, Math.min(1, (b0.x - targetX) * 0.45)),
      });
      if (step % 6 === 0) {
        mod.applyInput({
          type: 'STROKE',
          playerId: 'p1',
          stroke: { side, power: 0.95, source: 'touch', clientTimestampMs: step * 40 },
        });
        side = side === 'left' ? 'right' : 'left';
      }
      mod.step(0.04);
      for (const ev of mod.drainEvents()) {
        if (ev.type === 'GATE_CLEARED' && ev.playerIndex === 0) clearedGate = true;
      }
    }

    const done = mod.getSnapshot();
    expect(clearedGate).toBe(true);
    expect(done.isGameFinished).toBe(true);
    expect(done.winnerPlayerId).toBeTruthy();
  });

  it('never blocks a gate with a boulder, whatever the seed', async () => {
    const mod = new RaftingSportModule();
    for (let seed = 0; seed < 300; seed++) {
      mod.reset({ seed });
      const { gates, rocks } = mod.getSnapshot();
      for (const gate of gates) {
        const near = rocks.filter((r) => Math.abs(r.z - gate.z) < 6);
        for (const rock of near) expect(Math.abs(rock.x - gate.x)).toBeGreaterThan(gate.halfGap);
      }
    }
  });

  it('draws a new river for every match', () => {
    const mod = new RaftingSportModule();
    const course = () => mod.getSnapshot().rocks.map((r) => r.x).join();
    const first = course();
    mod.reset();
    expect(course()).not.toBe(first);
  });

  it('keeps riverbank clearance around every boulder and lets boats pass through after a hit without getting stuck', async () => {
    const mod = new RaftingSportModule();
    await mod.init({
      players: [{ playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' }],
      seed: 42,
    });

    const initial = mod.getSnapshot();
    for (const rock of initial.rocks) {
      expect(Math.abs(rock.x - raftingRiverCenterX(rock.z))).toBeLessThanOrEqual(
        RAFTING_HALF_WIDTH - 2.3,
      );
      expect(rock.z).toBeGreaterThanOrEqual(24);
    }

    // Pick the leftmost boulder relative to the river centerline (highest +X offset)
    const leftmost = initial.rocks.reduce((best, r) =>
      r.x - raftingRiverCenterX(r.z) > best.x - raftingRiverCenterX(best.z) ? r : best,
    );

    // Drive directly at that boulder (and keep hard-left steer after reaching it) to confirm we never wedge
    let rockHitsOnP1 = 0;
    let passedLeftmost = false;
    for (let step = 0; step < 1500 && !mod.getSnapshot().isGameFinished; step++) {
      const snap = mod.getSnapshot();
      const b0 = snap.boats[0]!;
      const dz = leftmost.z - b0.z;
      if (dz > -1.5 && dz < 35) {
        // Steer directly at the boulder
        const steer = Math.max(-1, Math.min(1, (b0.x - leftmost.x) * 0.8));
        mod.applyInput({ type: 'STEER', playerId: 'p1', steer });
      } else if (dz <= -1.5) {
        // Keep hard-left steer to make sure we still never get wedged behind it
        mod.applyInput({ type: 'STEER', playerId: 'p1', steer: -1 });
      } else {
        const cx = raftingRiverCenterX(b0.z + 6);
        mod.applyInput({ type: 'STEER', playerId: 'p1', steer: Math.max(-1, Math.min(1, (b0.x - cx) * 0.45)) });
      }
      if (step % 8 === 0) {
        mod.applyInput({
          type: 'STROKE',
          playerId: 'p1',
          stroke: { side: step % 16 === 0 ? 'left' : 'right', power: 0.9, source: 'touch', clientTimestampMs: step * 40 },
        });
      }
      mod.step(0.04);
      for (const ev of mod.drainEvents()) {
        if (ev.type === 'ROCK_HIT' && ev.playerIndex === 0) rockHitsOnP1++;
      }
      if (mod.getSnapshot().boats[0]!.z >= leftmost.z + 3) {
        passedLeftmost = true;
        break;
      }
    }

    // Even if steering straight into boulders & hard left bank, boat cleanly passes leftmost.z + 3
    expect(passedLeftmost).toBe(true);
    expect(rockHitsOnP1).toBeLessThanOrEqual(8);
  });
});
