import { describe, expect, it } from 'vitest';
import { DogfightSportModule } from './dogfight-module.js';

describe('DogfightSportModule', () => {
  it('steers, overheats weapon, fills reload ring, and unlocks cleanly', async () => {
    const mod = new DogfightSportModule();
    await mod.init({ players: [{ playerId: 'p1', name: 'Ace' }] });
    mod.applyInput({ type: 'FLIGHT_INPUT', playerId: 'p1', roll: 0.6, pitch: 0.3, firing: true });

    let sawOverheat = false;
    let maxReload = 0;
    for (let i = 0; i < 200; i++) {
      mod.step(0.03);
      const p0 = mod.getSnapshot().fighters[0];
      if (p0.overheated) {
        sawOverheat = true;
        maxReload = Math.max(maxReload, p0.reloadProgress);
      }
    }
    expect(sawOverheat).toBe(true);
    expect(maxReload).toBeGreaterThan(0.5);
  });

  it('pops 1 balloon on hit, grants invulnerability shield blocking immediate second hit, and finishes on KO', async () => {
    const mod = new DogfightSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });

    mod.applyInput({ type: 'DEBUG_HIT', targetIndex: 1 });
    expect(mod.getSnapshot().fighters[1].balloons).toBe(2);
    expect(mod.getSnapshot().fighters[1].shieldTimer).toBeGreaterThan(2.5);

    // Second hit immediately while shield is active must be blocked!
    mod.applyInput({ type: 'DEBUG_HIT', targetIndex: 1 });
    expect(mod.getSnapshot().fighters[1].balloons).toBe(2);

    // Wait out shield -> pop balloon 2
    for (let i = 0; i < 80; i++) mod.step(0.05);
    expect(mod.getSnapshot().fighters[1].shieldTimer).toBe(0);
    mod.applyInput({ type: 'DEBUG_HIT', targetIndex: 1 });
    expect(mod.getSnapshot().fighters[1].balloons).toBe(1);

    // Wait out shield -> pop balloon 3 -> KO!
    for (let i = 0; i < 80; i++) mod.step(0.05);
    mod.applyInput({ type: 'DEBUG_HIT', targetIndex: 1 });
    expect(mod.getSnapshot().isGameFinished).toBe(true);
    expect(mod.getSnapshot().winnerPlayerId).toBe('p1');
  });

  it('organizes 3+ players into a single-elimination tournament bracket', async () => {
    const mod = new DogfightSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
        { playerId: 'p3', name: 'P3' },
      ],
    });
    expect(mod.getSnapshot().phase).toBe('bracket_intro');
    expect(mod.getSnapshot().tournament).not.toBeNull();
    mod.applyInput({ type: 'ADVANCE_BRACKET' });
    expect(mod.getSnapshot().phase).toBe('fighting');
  });

  it('turns RIGHT (decreases yaw) on positive roll and never auto-fires from FLIGHT_INPUT without firing', async () => {
    const mod = new DogfightSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    const startYaw = mod.getSnapshot().fighters[0].yaw;
    mod.applyInput({ type: 'FLIGHT_INPUT', playerId: 'p1', roll: 0.8, pitch: 0 });
    for (let i = 0; i < 20; i++) mod.step(0.03);
    const after = mod.getSnapshot();
    expect(after.fighters[0].yaw).toBeLessThan(startYaw - 0.15);
    expect(after.fighters[0].firing).toBe(false);
    expect(after.bullets).toHaveLength(0);
  });
});
