import { describe, expect, it } from 'vitest';
import {
  CHAMBARA_CONSTANTS,
  ChambaraSportModule,
  doesGuardParrySlash,
} from './chambara-module.js';

describe('ChambaraSportModule', () => {
  it('evaluates matching guard stances for perfect parries', () => {
    expect(doesGuardParrySlash('horizontal', 'down')).toBe(true);
    expect(doesGuardParrySlash('horizontal', 'left')).toBe(false);
    expect(doesGuardParrySlash('vertical', 'left')).toBe(true);
    expect(doesGuardParrySlash('vertical', 'right')).toBe(true);
    expect(doesGuardParrySlash('vertical', 'down')).toBe(false);
    expect(doesGuardParrySlash('none', 'left')).toBe(false);
  });

  it('stuns attacker on perfect parry and awards ring-out victory after knocking opponent off platform', () => {
    const game = new ChambaraSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' },
        { playerId: 'p2', name: 'Elena', characterId: 'carrot', themeColor: 'coral' },
      ],
    });

    // P2 raises vertical guard -> P1 swings right -> P1 gets parried & stunned!
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardAngle: 'vertical', source: 'touch', clientTimestampMs: 10 },
    });
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p1',
      action: { kind: 'slash', slashDir: 'right', power: 0.85, source: 'touch', clientTimestampMs: 20 },
    });

    const events1 = game.drainEvents();
    expect(events1.some((e) => e.type === 'PARRY_CLASH')).toBe(true);
    const snapParry = game.getSnapshot();
    expect(snapParry.fighters[0].stunTimer).toBeGreaterThan(0.5);
    expect(snapParry.fighters[1].parries).toBe(1);

    // Let stun expire & drop P2 guard, then P1 drives P2 off the floating platform for Round 1 & Round 2!
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardAngle: 'none', source: 'touch', clientTimestampMs: 30 },
    });
    for (let i = 0; i < 40; i++) game.step(0.04);

    let ringOuts = 0;
    for (let t = 0; t < 240; t++) {
      if (game.getSnapshot().phase === 'fighting') {
        game.applyInput({
          type: 'CHAMBARA_ACTION',
          playerId: 'p1',
          action: { kind: 'slash', slashDir: 'down', power: 1.0, source: 'touch', clientTimestampMs: 100 + t * 50 },
        });
      }
      game.step(0.05);
      for (const ev of game.drainEvents()) {
        if (ev.type === 'RING_OUT') ringOuts++;
      }
      if (game.getSnapshot().isGameFinished) break;
    }

    const finalSnap = game.getSnapshot();
    expect(ringOuts).toBe(CHAMBARA_CONSTANTS.ROUNDS_TO_WIN);
    expect(finalSnap.isGameFinished).toBe(true);
    expect(finalSnap.winnerPlayerId).toBe('p1');
    expect(finalSnap.fighters[0].roundsWon).toBe(2);
  });
});
