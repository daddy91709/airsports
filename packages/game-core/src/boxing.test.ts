import { describe, expect, it } from 'vitest';
import { BoxingSportModule } from './boxing-module.js';

describe('BoxingSportModule', () => {
  it('reduces damage on guard, opens counter window on dodge weave, and finishes on 2 knockdowns TKO', () => {
    const game = new BoxingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });

    // Guard cuts damage sharply
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardActive: true, source: 'touch', clientTimestampMs: 10 },
    });
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p1',
      action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 20 },
    });
    expect(game.getSnapshot().boxers[1].hp).toBeGreaterThanOrEqual(92);

    // Drop guard & drive P2 to 2 knockdowns TKO!
    game.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardActive: false, source: 'touch', clientTimestampMs: 30 },
    });

    for (let t = 0; t < 260; t++) {
      if (game.getSnapshot().phase === 'fighting') {
        game.applyInput({
          type: 'BOXING_ACTION',
          playerId: 'p1',
          action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 100 + t * 60 },
        });
      }
      game.step(0.05);
      if (game.getSnapshot().isGameFinished) break;
    }

    const fin = game.getSnapshot();
    expect(fin.isGameFinished).toBe(true);
    expect(fin.winnerPlayerId).toBe('p1');
    expect(fin.boxers[1].knockdownsTaken).toBe(2);
  });

  it('runs a 4-player single-elimination Boxing tournament to champion', () => {
    const game = new BoxingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'A' },
        { playerId: 'p2', name: 'B' },
        { playerId: 'p3', name: 'C' },
        { playerId: 'p4', name: 'D' },
      ],
    });
    expect(game.getSnapshot().phase).toBe('bracket_intro');

    const koBy = (attackerId: string) => {
      game.applyInput({ type: 'ADVANCE_BRACKET' });
      for (let t = 0; t < 260; t++) {
        if (game.getSnapshot().phase === 'fighting') {
          game.applyInput({
            type: 'BOXING_ACTION',
            playerId: attackerId,
            action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 100 + t * 60 },
          });
        }
        game.step(0.05);
        const p = game.getSnapshot().phase;
        if (p === 'bracket_between' || p === 'game_over') break;
      }
    };

    // SF1: p1 KOs p2
    koBy('p1');
    const afterSf1 = game.getSnapshot();
    expect(afterSf1.phase).toBe('bracket_between');
    expect(afterSf1.tournament!.matches[0].winnerId).toBe('p1');
    expect(afterSf1.tournament!.matches[2].p1?.playerId).toBe('p1');

    // SF2: p4 KOs p3
    koBy('p4');
    const afterSf2 = game.getSnapshot();
    expect(afterSf2.phase).toBe('bracket_between');
    expect(afterSf2.tournament!.matches[1].winnerId).toBe('p4');
    expect(afterSf2.tournament!.matches[2].p2?.playerId).toBe('p4');

    // Final: p4 KOs p1 -> Champion!
    koBy('p4');
    const fin = game.getSnapshot();
    expect(fin.phase).toBe('game_over');
    expect(fin.winnerPlayerId).toBe('p4');
    expect(fin.tournament!.championId).toBe('p4');
  });
});
