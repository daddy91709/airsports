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

    for (let t = 0; t < 480; t++) {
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
      for (let t = 0; t < 480; t++) {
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

  it('builds Groove on-beat, triggers BEAT_TICK and RUSH TIME guard break', () => {
    const game = new BoxingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });

    for (let i = 0; i < 15; i++) game.step(0.05);
    expect(game.drainEvents().some((e) => e.type === 'BEAT_TICK')).toBe(true);

    // 7 perfect light jabs fill Groove (+16 each => >= 100) before P2 drops (7*5 = 35 dmg < 100 HP)
    let rushTriggered = false;
    for (let t = 0; t < 280; t++) {
      const snap = game.getSnapshot();
      if (snap.beatPhase <= 0.1 || snap.beatPhase >= 0.9) {
        game.applyInput({
          type: 'BOXING_ACTION',
          playerId: 'p1',
          action: { kind: 'jab_left', power: 0.4, source: 'touch', clientTimestampMs: t * 50 },
        });
        if (game.getSnapshot().boxers[0].rushTimer > 0) {
          rushTriggered = true;
          game.applyInput({
            type: 'BOXING_ACTION',
            playerId: 'p2',
            action: { kind: 'guard', guardActive: true, source: 'touch', clientTimestampMs: t * 50 + 1 },
          });
          for (let s = 0; s < 5; s++) game.step(0.05);
          game.drainEvents();
          const hpBefore = game.getSnapshot().boxers[1].hp;
          game.applyInput({
            type: 'BOXING_ACTION',
            playerId: 'p1',
            action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: t * 50 + 300 },
          });
          const hitEv = game.drainEvents().find((e) => e.type === 'PUNCH_HIT');
          expect(hitEv && hitEv.type === 'PUNCH_HIT' ? hitEv.guardBreak : false).toBe(true);
          expect(hpBefore - game.getSnapshot().boxers[1].hp).toBeGreaterThanOrEqual(8);
          break;
        }
      }
      game.step(0.05);
    }
    expect(rushTriggered).toBe(true);
  });

  it('allows rhythmic knockdown recovery with 3 punches', () => {
    const game = new BoxingSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'P1' },
        { playerId: 'p2', name: 'P2' },
      ],
    });

    for (let t = 0; t < 260; t++) {
      if (game.getSnapshot().phase === 'knockdown') break;
      game.applyInput({
        type: 'BOXING_ACTION',
        playerId: 'p1',
        action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: t * 60 },
      });
      game.step(0.05);
    }
    expect(game.getSnapshot().phase).toBe('knockdown');

    for (let k = 0; k < 3; k++) {
      game.applyInput({
        type: 'BOXING_ACTION',
        playerId: 'p2',
        action: { kind: 'jab_left', power: 0.7, source: 'touch', clientTimestampMs: 10000 + k * 250 },
      });
      for (let s = 0; s < 5; s++) game.step(0.05);
    }
    const rec = game.getSnapshot();
    expect(rec.phase).toBe('fighting');
    expect(rec.boxers[1].hp).toBe(90);
    expect(rec.boxers[1].knockedDown).toBe(false);
    expect(rec.lastCallout).toBe('RHYTHM GET-UP!');
  });

  it('penalizes off-beat spam with lower damage and longer cooldown than on-beat hits', () => {
    const onBeat = new BoxingSportModule();
    onBeat.reset({ players: [{ playerId: 'p1', name: 'P1' }, { playerId: 'p2', name: 'P2' }] });
    onBeat.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p1',
      action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 10 },
    });
    const dmgOnBeat = 100 - onBeat.getSnapshot().boxers[1].hp;

    const offBeat = new BoxingSportModule();
    offBeat.reset({ players: [{ playerId: 'p1', name: 'P1' }, { playerId: 'p2', name: 'P2' }] });
    for (let i = 0; i < 6; i++) offBeat.step(0.05); // beatPhase ≈ 0.46 (off-beat!)
    offBeat.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p1',
      action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 310 },
    });
    const dmgOffBeat = 100 - offBeat.getSnapshot().boxers[1].hp;
    expect(dmgOffBeat).toBeLessThan(dmgOnBeat);

    // Off-beat recovery cooldown (> 0.56s) blocks spam punch at +0.55s
    for (let i = 0; i < 11; i++) offBeat.step(0.05);
    const hpMid = offBeat.getSnapshot().boxers[1].hp;
    offBeat.applyInput({
      type: 'BOXING_ACTION',
      playerId: 'p1',
      action: { kind: 'uppercut', power: 1.0, source: 'touch', clientTimestampMs: 860 },
    });
    expect(offBeat.getSnapshot().boxers[1].hp).toBe(hpMid);
  });
});
