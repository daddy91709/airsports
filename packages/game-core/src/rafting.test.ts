import { describe, expect, it } from 'vitest';
import { RaftingSportModule, raftingRiverCenterX } from './rafting-module.js';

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
});
