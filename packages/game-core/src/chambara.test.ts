import { describe, expect, it } from 'vitest';
import {
  CHAMBARA_CONSTANTS,
  ChambaraSportModule,
  doesGuardParrySlash,
} from './chambara-module.js';

describe('ChambaraSportModule', () => {
  it('evaluates matching guard stances & continuous 3D angles for perfect parries', () => {
    expect(doesGuardParrySlash('horizontal', 'down')).toBe(true);
    expect(doesGuardParrySlash('horizontal', 'up')).toBe(true);
    expect(doesGuardParrySlash('horizontal', 'left')).toBe(false);
    expect(doesGuardParrySlash('vertical', 'left')).toBe(true);
    expect(doesGuardParrySlash('vertical', 'right')).toBe(true);
    expect(doesGuardParrySlash('vertical', 'down')).toBe(false);
    expect(doesGuardParrySlash('diag_left', 'diag_dr')).toBe(true);
    expect(doesGuardParrySlash('diag_right', 'diag_dl')).toBe(true);
    expect(doesGuardParrySlash('none', 'left')).toBe(false);
    // Continuous 3D perpendicular blade check
    expect(doesGuardParrySlash('vertical', 'down', 0, Math.PI / 2)).toBe(true);
  });

  it('inflicts exact 1.0s off-balance stun on parry and awards ring-out victory after knocking opponent off platform', () => {
    const game = new ChambaraSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Luca', characterId: 'pizza', themeColor: 'sky' },
        { playerId: 'p2', name: 'Elena', characterId: 'carrot', themeColor: 'coral' },
      ],
    });

    // P2 raises vertical guard -> continuous SWORD_POSE updates blade angle smoothly without re-pressing!
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardAngle: 'vertical', source: 'touch', clientTimestampMs: 10 },
    });
    game.applyInput({
      type: 'SWORD_POSE',
      playerId: 'p2',
      yawRad: 0.25,
      pitchRad: -0.1,
      rollRad: 0.65,
    });
    expect(game.getSnapshot().fighters[1].hasLivePose).toBe(true);
    expect(game.getSnapshot().fighters[1].guardAngle).toBe('diag_right');
    expect(game.getSnapshot().fighters[1].guardBladeAngleRad).toBeCloseTo(Math.PI / 2 - 0.65, 2);
    // Return upright for vertical parry test below
    game.applyInput({
      type: 'SWORD_POSE',
      playerId: 'p2',
      yawRad: 0,
      pitchRad: 0,
      rollRad: 0,
    });
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p1',
      action: { kind: 'slash', slashDir: 'right', power: 0.85, source: 'touch', clientTimestampMs: 20 },
    });

    const events1 = game.drainEvents();
    expect(events1.some((e) => e.type === 'PARRY_CLASH')).toBe(true);
    const snapParry = game.getSnapshot();
    expect(snapParry.fighters[0].stunTimer).toBeCloseTo(CHAMBARA_CONSTANTS.STUN_DURATION_S, 2);
    expect(snapParry.fighters[0].stunTimer).toBeCloseTo(1.0, 2);
    expect(snapParry.fighters[1].parries).toBe(1);

    // P2 immediately punishes stunned P1 while off-balance -> Counter Blast & still vulnerable briefly!
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p2',
      action: { kind: 'slash', slashDir: 'down', power: 0.9, source: 'touch', clientTimestampMs: 30 },
    });
    const afterPunish = game.getSnapshot();
    expect(afterPunish.lastCallout).toBe('COUNTER BLAST!');
    expect(afterPunish.fighters[0].stunTimer).toBeCloseTo(0.65, 2);

    // Let stun expire & drop P2 guard, then P1 drives P2 off the floating platform for Best-of-3!
    game.applyInput({
      type: 'CHAMBARA_ACTION',
      playerId: 'p2',
      action: { kind: 'guard', guardAngle: 'none', source: 'touch', clientTimestampMs: 40 },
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

  it('shrinks arena rings at 10s (2.50m) and 20s (1.85m) with warning flashes', () => {
    const game = new ChambaraSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    // Advance 8.5s -> warning active for outer ring
    for (let i = 0; i < 170; i++) game.step(0.05);
    expect(game.getSnapshot().ringStage).toBe(0);
    expect(game.getSnapshot().ringWarning).toBe(true);

    // Advance past 10s -> stage 1 (2.50m)
    for (let i = 0; i < 40; i++) game.step(0.05);
    expect(game.getSnapshot().ringStage).toBe(1);
    expect(game.getSnapshot().currentRingRadius).toBeCloseTo(CHAMBARA_CONSTANTS.RING_STAGE_1_RADIUS, 2);

    // Advance past 20s -> stage 2 (1.85m)
    for (let i = 0; i < 200; i++) game.step(0.05);
    expect(game.getSnapshot().ringStage).toBe(2);
    expect(game.getSnapshot().currentRingRadius).toBeCloseTo(CHAMBARA_CONSTANTS.RING_STAGE_2_RADIUS, 2);
  });

  it('runs a 3-player BYE single-elimination tournament bracket (Best of 3)', () => {
    const game = new ChambaraSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Kenji' },
        { playerId: 'p2', name: 'Yuki' },
        { playerId: 'p3', name: 'Marco' },
      ],
    });

    const intro = game.getSnapshot();
    expect(intro.phase).toBe('bracket_intro');
    expect(intro.tournament).not.toBeNull();
    expect(intro.tournament!.matches[0].isBye).toBe(true);
    expect(intro.tournament!.matches[0].winnerId).toBe('p1');
    expect(intro.tournament!.currentMatchIndex).toBe(1);
    expect(intro.fighters[0].playerId).toBe('p2');
    expect(intro.fighters[1].playerId).toBe('p3');
  });

  it('runs a full 4-player single-elimination Best-of-3 tournament to champion', () => {
    const game = new ChambaraSportModule();
    game.reset({
      players: [
        { playerId: 'p1', name: 'Kenji' },
        { playerId: 'p2', name: 'Yuki' },
        { playerId: 'p3', name: 'Marco' },
        { playerId: 'p4', name: 'Sofia' },
      ],
    });

    const driveMatch = (winnerId: string) => {
      game.applyInput({ type: 'ADVANCE_BRACKET' });
      for (let t = 0; t < 400; t++) {
        const s = game.getSnapshot();
        if (s.phase === 'bracket_between' || s.phase === 'game_over') return;
        if (s.phase === 'fighting') {
          game.applyInput({
            type: 'CHAMBARA_ACTION',
            playerId: winnerId,
            action: { kind: 'slash', slashDir: 'down', power: 1.0, source: 'touch', clientTimestampMs: t * 50 },
          });
        }
        game.step(0.05);
      }
    };

    expect(game.getSnapshot().phase).toBe('bracket_intro');
    // SF1: Kenji defeats Yuki
    driveMatch('p1');
    const afterSf1 = game.getSnapshot();
    expect(afterSf1.phase).toBe('bracket_between');
    expect(afterSf1.tournament!.matches[0].winnerId).toBe('p1');
    expect(afterSf1.tournament!.matches[2].p1?.playerId).toBe('p1');
    expect(afterSf1.tournament!.currentMatchIndex).toBe(1);

    // SF2: Sofia defeats Marco
    driveMatch('p4');
    const afterSf2 = game.getSnapshot();
    expect(afterSf2.phase).toBe('bracket_between');
    expect(afterSf2.tournament!.matches[1].winnerId).toBe('p4');
    expect(afterSf2.tournament!.matches[2].p2?.playerId).toBe('p4');
    expect(afterSf2.tournament!.currentMatchIndex).toBe(2);

    // Grand Final: Sofia beats Kenji -> Champion!
    driveMatch('p4');
    const fin = game.getSnapshot();
    expect(fin.phase).toBe('game_over');
    expect(fin.isGameFinished).toBe(true);
    expect(fin.winnerPlayerId).toBe('p4');
    expect(fin.tournament!.championId).toBe('p4');
  });
});
