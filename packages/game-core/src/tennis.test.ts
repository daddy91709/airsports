import { describe, expect, it } from 'vitest';
import { TennisSportModule, formatTennisPoints } from './tennis-module.js';

describe('TennisSportModule (2v2 slot picking, AI bot autofill & classic scoring)', () => {
  it('formats standard tennis points including deuce & advantage', () => {
    expect(formatTennisPoints(0, 0)).toEqual(['0', '0']);
    expect(formatTennisPoints(2, 1)).toEqual(['30', '15']);
    expect(formatTennisPoints(3, 3)).toEqual(['40', '40']);
    expect(formatTennisPoints(4, 3)).toEqual(['AD', '40']);
    expect(formatTennisPoints(3, 4)).toEqual(['40', 'AD']);
  });

  it('supports 2v2 slot picking, rejects occupied slots, autofills AI bots, and caps humans at 4', () => {
    const game = new TennisSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Sofia' },
        { playerId: 'p3', name: 'Kai' },
        { playerId: 'p4', name: 'Mina' },
        { playerId: 'p5', name: 'Extra' },
      ],
    });
    expect(game.getSnapshot().phase).toBe('pick_slots');
    expect(game.getSnapshot().humanEntrants).toHaveLength(4);

    // P1 claims slot 0 (Team A Left)
    game.applyInput({ type: 'SELECT_SLOT', playerId: 'p1', slotIndex: 0 });
    expect(game.getSnapshot().pickAssignments[0]?.playerId).toBe('p1');

    // P2 tries to steal slot 0 -> rejected!
    game.applyInput({ type: 'SELECT_SLOT', playerId: 'p2', slotIndex: 0 });
    expect(game.getSnapshot().pickAssignments[0]?.playerId).toBe('p1');

    // Host forces early start -> remaining 2 slots filled with humans & bots cleanly
    game.applyInput({ type: 'START_MATCH' });
    const started = game.getSnapshot();
    expect(started.phase).toBe('serve');
    expect(started.slots).toHaveLength(4);

    // 1P solo mode fills 3 AI bots automatically when player selects a slot
    game.reset({ players: [{ playerId: 'p1', name: 'Solo' }] });
    game.applyInput({ type: 'SELECT_SLOT', playerId: 'p1', slotIndex: 1 });
    const soloSnap = game.getSnapshot();
    expect(soloSnap.phase).toBe('serve');
    expect(soloSnap.slots.filter((s) => s.isAi)).toHaveLength(3);
  });

  it('serves, rallies with lob/smash, and scores points cleanly', () => {
    const game = new TennisSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Luca' }] });
    game.applyInput({ type: 'SELECT_SLOT', playerId: 'p1', slotIndex: 0 });
    expect(game.getSnapshot().phase).toBe('serve');

    game.applyInput({
      type: 'TENNIS_SWING',
      playerId: 'p1',
      swing: { aimX: 0.25, power: 0.72, shotType: 'forehand', spin: 0.1, source: 'touch', clientTimestampMs: 1 },
    });
    expect(game.getSnapshot().phase).toBe('rally');

    let hitCount = 0;
    for (let i = 0; i < 400; i++) {
      game.step(0.02);
      for (const ev of game.drainEvents()) {
        if (ev.type === 'RACKET_HIT') hitCount++;
      }
      if (game.getSnapshot().phase === 'point_scored') break;
    }
    expect(hitCount).toBeGreaterThanOrEqual(1);
  });

  it('keeps AI bots beatable so wide smashes and rallies end crisply instead of endless loops', () => {
    const game = new TennisSportModule();
    game.reset({ players: [{ playerId: 'p1', name: 'Luca' }] });
    game.applyInput({ type: 'SELECT_SLOT', playerId: 'p1', slotIndex: 0 });

    // Sharp wide smash straight past the AI bot
    game.applyInput({
      type: 'TENNIS_SWING',
      playerId: 'p1',
      swing: { aimX: -0.92, power: 1.0, shotType: 'smash', spin: -0.5, source: 'touch', clientTimestampMs: 1 },
    });

    for (let i = 0; i < 400; i++) {
      game.step(0.02);
      if (game.getSnapshot().phase === 'point_scored') break;
    }
    const snap = game.getSnapshot();
    expect(snap.phase).toBe('point_scored');
    expect(snap.teamPointLabels).toEqual(['15', '0']);
    expect(snap.rallyCount).toBeLessThanOrEqual(6);
  });
});
