import { describe, expect, it } from 'vitest';
import {
  CLAYSHOOTING_CONSTANTS,
  ClayShootingSportModule,
  clayAimToRay,
  worldPointToClayAim,
} from './clayshooting-module.js';

describe('ClayShootingSportModule', () => {
  it('round-trips clay aim ray projection accurately', () => {
    const ray = clayAimToRay(0.32, 0.28);
    const probe = {
      x: ray.origin.x + ray.dir.x * 16,
      y: ray.origin.y + ray.dir.y * 16,
      z: ray.origin.z + ray.dir.z * 16,
    };
    const back = worldPointToClayAim(probe);
    expect(back.aimX).toBeCloseTo(0.32, 3);
    expect(back.aimY).toBeCloseTo(0.28, 3);
  });

  it('launches animated clays with zero spread and shatters on exact ray hit', () => {
    const mod = new ClayShootingSportModule();
    mod.reset({ players: [{ playerId: 'p1', name: 'Luca' }] });
    expect(mod.getSnapshot().phase).toBe('pull_ready');

    // Step past pull anticipation (step clamps dt <= 0.05s) -> clay launched!
    for (let i = 0; i < 14; i++) mod.step(0.05);
    let snap = mod.getSnapshot();
    expect(snap.phase).toBe('flying');
    expect(snap.clays).toHaveLength(1);
    const clay = snap.clays[0]!;
    expect(snap.trapKickTimers[clay.trap]).toBeGreaterThan(0);

    // Exact miss shoots away from clay
    mod.applyInput({
      type: 'CLAY_SHOT',
      shot: { aimX: 0.95, aimY: 0.9, source: 'keyboard', clientTimestampMs: 1 },
    });
    expect(mod.getSnapshot().players[0]!.totalScore).toBe(0);
    expect(mod.getSnapshot().shellsLeft).toBe(1);

    // Exact hit using inverse projection (proves zero random spread!)
    const exact = worldPointToClayAim(clay.pos);
    mod.applyInput({
      type: 'CLAY_SHOT',
      shot: { aimX: exact.aimX, aimY: exact.aimY, source: 'keyboard', clientTimestampMs: 2 },
    });
    snap = mod.getSnapshot();
    expect(snap.players[0]!.totalScore).toBe(100);
    expect(snap.players[0]!.claysHit).toBe(1);
    expect(snap.phase).toBe('result');
  });

  it('offers the same clays and gold clays in every match', () => {
    for (let match = 0; match < 12; match++) {
      const mod = new ClayShootingSportModule();
      let launched = 0;
      let gold = 0;
      for (let i = 0; i < 1200 && !mod.getSnapshot().isGameFinished; i++) {
        mod.step(0.05);
        for (const ev of mod.drainEvents()) {
          if (ev.type !== 'TRAP_LAUNCH') continue;
          launched++;
          if (ev.hasGold) gold++;
        }
      }
      expect({ launched, gold }).toEqual({ launched: 9, gold: 2 });
    }
  });

  it('keeps the reticle completely steady with zero tremor', () => {
    const mod = new ClayShootingSportModule();
    mod.applyInput({ type: 'AIM_UPDATE', aimX: 0.25, aimY: -0.15 });
    mod.step(0.05);
    mod.step(0.05);
    mod.step(0.05);
    const s = mod.getSnapshot();
    expect(s.swayX).toBe(0);
    expect(s.swayY).toBe(0);
    expect(s.effectiveAimX).toBe(s.aimX);
    expect(s.effectiveAimY).toBe(s.aimY);
  });

  it('supports multiplayer turns and completes cleanly with a winner', () => {
    const mod = new ClayShootingSportModule();
    mod.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });
    for (let i = 0; i < 1200; i++) {
      const s = mod.getSnapshot();
      if (s.phase === 'game_over') break;
      if (s.phase === 'flying' && s.clays.some((c) => c.alive)) {
        const target = s.clays.find((c) => c.alive)!;
        const aim = worldPointToClayAim(target.pos);
        // P1 hits every clay, P2 misses
        if (s.activePlayerId === 'p1') {
          mod.applyInput({
            type: 'CLAY_SHOT',
            shot: { aimX: aim.aimX, aimY: aim.aimY, source: 'keyboard', clientTimestampMs: i },
          });
        }
      }
      mod.step(0.05);
    }
    const final = mod.getSnapshot();
    expect(final.isGameFinished).toBe(true);
    expect(final.winnerPlayerId).toBe('p1');
    expect(final.players[0]!.totalScore).toBeGreaterThan(final.players[1]!.totalScore);
  });
});
