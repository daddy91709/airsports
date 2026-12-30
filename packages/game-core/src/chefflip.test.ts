import { describe, expect, it } from 'vitest';
import { ChefFlipSportModule } from './chefflip-module.js';

describe('ChefFlipSportModule', () => {
  it('auto-adds an AI chef in 1P mode and awards combos & dishes on level catches', async () => {
    const mod = new ChefFlipSportModule();
    await mod.init({ players: [{ playerId: 'p1', name: 'Luca' }], matchSeconds: 10 });
    expect(mod.getSnapshot().chefs).toHaveLength(2);
    expect(mod.getSnapshot().chefs[1]!.isAi).toBe(true);

    // Perform 3 level flips to complete a dish
    for (let f = 0; f < 3; f++) {
      mod.applyInput({
        type: 'PAN_TILT',
        playerId: 'p1',
        tiltX: 0.05,
        tiltY: 0.05,
      });
      mod.applyInput({
        type: 'PAN_FLIP',
        playerId: 'p1',
        flip: { power: 0.72, spinBoost: 2, source: 'keyboard', clientTimestampMs: f * 1000 },
      });
      for (let i = 0; i < 60; i++) mod.step(0.03);
    }

    const p1 = mod.getSnapshot().chefs[0]!;
    expect(p1.dishesServed).toBe(1);
    expect(p1.combo).toBe(3);
    expect(p1.score).toBeGreaterThan(700);
  });

  it('drops food and resets combo when pan is tilted too far during catch', async () => {
    const mod = new ChefFlipSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
      matchSeconds: 15,
    });

    mod.applyInput({
      type: 'PAN_TILT',
      playerId: 'p1',
      tiltX: 0.9,
      tiltY: 0.6,
    });
    mod.applyInput({
      type: 'PAN_FLIP',
      playerId: 'p1',
      flip: { power: 0.6, spinBoost: 1, source: 'keyboard', clientTimestampMs: 0 },
    });
    for (let i = 0; i < 60; i++) mod.step(0.03);

    const events = mod.drainEvents();
    expect(events.some((e) => e.type === 'FOOD_DROPPED')).toBe(true);
    expect(mod.getSnapshot().chefs[0]!.combo).toBe(0);
  });

  it('drifts off-pan on directional flick if pan does not follow and enforces anti-spam cooldown', async () => {
    const mod = new ChefFlipSportModule();
    await mod.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
      matchSeconds: 15,
    });
    // Strong sideways flick while leaving pan stationary at center -> food drifts off & drops!
    mod.applyInput({
      type: 'PAN_FLIP',
      playerId: 'p1',
      flip: { power: 0.72, spinBoost: 2, dirX: 0.95, dirY: 0, source: 'imu', clientTimestampMs: 0 },
    });
    for (let i = 0; i < 60; i++) mod.step(0.03);
    expect(mod.drainEvents().some((e) => e.type === 'FOOD_DROPPED')).toBe(true);

    // Wait out 0.75s respawn timer before catching a clean flip
    for (let i = 0; i < 40; i++) mod.step(0.025);
    expect(mod.getSnapshot().chefs[0]!.foodState).toBe('cooking');

    // Catch a clean flip and try spamming immediately within 0.32s cooldown
    mod.applyInput({
      type: 'PAN_FLIP',
      playerId: 'p1',
      flip: { power: 0.5, spinBoost: 1, dirX: 0, dirY: 0, source: 'imu', clientTimestampMs: 2000 },
    });
    for (let i = 0; i < 50; i++) {
      mod.step(0.025);
      if (mod.getSnapshot().chefs[0]!.foodState === 'cooking') break;
    }
    expect(mod.getSnapshot().chefs[0]!.combo).toBe(1);
    // Immediate spam right after catch -> must be ignored!
    mod.applyInput({
      type: 'PAN_FLIP',
      playerId: 'p1',
      flip: { power: 0.5, spinBoost: 1, dirX: 0, dirY: 0, source: 'imu', clientTimestampMs: 3200 },
    });
    expect(mod.getSnapshot().chefs[0]!.foodState).toBe('cooking');
  });
});
