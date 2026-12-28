import { describe, expect, it } from 'vitest';
import {
  BasketballSportModule,
  evaluateBasketballShot,
} from './basketball-module.js';

describe('Basketball 3-point shootout, Money Rack, Grab & 3D Rim/Backboard Physics', () => {
  it('awards 1 pt for swish/bank, 2 pts for Golden Money Ball, 0 for rim-out/airball', () => {
    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: true, points: 1, kind: 'swish' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, true),
    ).toMatchObject({ made: true, points: 2, kind: 'money' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0, power: 0.88, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: true, points: 1, kind: 'bank' });

    expect(
      evaluateBasketballShot({ aimAngleRad: 0.14, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 }, false),
    ).toMatchObject({ made: false, points: 0, kind: 'rim_out' });
  });

  it('starts in pick_money_rack, animates grab -> hold -> drop, and scores Money Rack (6 pts) & regular rack (4 pts)', async () => {
    const bb = new BasketballSportModule();
    await bb.init({
      players: [
        { playerId: 'p1', name: 'Luca' },
        { playerId: 'p2', name: 'Elena' },
      ],
    });
    expect(bb.getSnapshot().phase).toBe('pick_money_rack');
    expect(bb.getSnapshot().ballVisible).toBe(false);
    expect(bb.getSnapshot().rackBallsRemaining).toEqual([3, 3, 3, 3, 3]);

    // Hover & select Rack 0 (Left Corner) as ALL-GOLD Money Rack
    bb.applyInput({ type: 'HOVER_RACK', rackIndex: 0 });
    expect(bb.getSnapshot().hoveredRackIndex).toBe(0);
    bb.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: 0 });
    expect(bb.getSnapshot().phase).toBe('ready');
    expect(bb.getSnapshot().moneyRackIndex).toBe(0);
    expect(bb.getSnapshot().isMoneyBall).toBe(true);

    // Grab -> grabbing -> holding -> drop restores cart ball cleanly
    bb.applyInput({ type: 'GRAB_BALL' });
    expect(bb.getSnapshot().phase).toBe('grabbing');
    expect(bb.getSnapshot().ballVisible).toBe(true);
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(2);
    for (let s = 0; s < 20; s++) bb.step(1 / 60);
    expect(bb.getSnapshot().phase).toBe('holding');
    bb.applyInput({ type: 'DROP_BALL' });
    expect(bb.getSnapshot().phase).toBe('ready');
    expect(bb.getSnapshot().ballVisible).toBe(false);
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(3);

    // Shoot all 3 Golden Money Balls on Rack 0 -> 2 + 2 + 2 = 6 pts, disappearing on floor touch!
    for (let b = 0; b < 3; b++) {
      bb.applyInput({ type: 'GRAB_BALL' });
      for (let s = 0; s < 20; s++) bb.step(1 / 60);
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: b * 1000 },
      });
      let sawBallHiddenAfterFloor = false;
      for (let s = 0; s < 220; s++) {
        bb.step(1 / 60);
        const cur = bb.getSnapshot();
        if (cur.phase === 'result' && !cur.ballVisible) sawBallHiddenAfterFloor = true;
        if (cur.phase === 'ready') break;
      }
      expect(sawBallHiddenAfterFloor).toBe(true);
    }
    expect(bb.getSnapshot().spotIndex).toBe(1);
    expect(bb.getSnapshot().rackBallsRemaining[0]).toBe(0);
    expect(bb.getSnapshot().players[0]!.rackScores[0]).toBe(6);

    // Shoot all 3 balls on regular Rack 1 -> 1 + 1 + 2 = 4 pts!
    for (let b = 0; b < 3; b++) {
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: 4000 + b * 1000 },
      });
      for (let s = 0; s < 220; s++) {
        bb.step(1 / 60);
        if (bb.getSnapshot().phase === 'ready') break;
      }
    }
    const snap = bb.getSnapshot();
    expect(snap.spotIndex).toBe(2);
    expect(snap.ballInRack).toBe(1);
    expect(snap.players[0]!.rackScores[1]).toBe(4);
    expect(snap.players[0]!.totalScore).toBe(10);
    bb.dispose();
  });

  it('bounces dynamically off the iron rim on rim-out, hits backboard on bank shots, and eliminates ball on floor touch', async () => {
    const bb = new BasketballSportModule();
    await bb.init({ players: [{ playerId: 'p1', name: 'Luca' }] });
    bb.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: 4 });
    bb.drainEvents();

    // 1. Rim-out shot from Left Corner (aim 0.068, power 0.70)
    bb.applyInput({
      type: 'BASKETBALL_SHOT',
      shot: { aimAngleRad: 0.068, power: 0.7, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 },
    });
    const rimEvents: string[] = [];
    let rimPosAfterBounce = { x: 0, y: 0, z: 0 };
    let sawRim = false;
    let movedAfterRim = false;
    let disappearedOnFloor = false;

    for (let s = 0; s < 240; s++) {
      bb.step(1 / 60);
      const evs = bb.drainEvents().map((e) => e.type);
      rimEvents.push(...evs);
      const cur = bb.getSnapshot();
      if (evs.includes('RIM_BOUNCE') && !sawRim) {
        sawRim = true;
        rimPosAfterBounce = { ...cur.ballPos };
      } else if (sawRim && cur.ballVisible) {
        const dist = Math.hypot(
          cur.ballPos.x - rimPosAfterBounce.x,
          cur.ballPos.y - rimPosAfterBounce.y,
          cur.ballPos.z - rimPosAfterBounce.z,
        );
        if (dist > 0.35) movedAfterRim = true;
      }
      if (cur.phase === 'result' && !cur.ballVisible) {
        disappearedOnFloor = true;
      }
      if (cur.phase === 'ready') break;
    }

    expect(rimEvents).toContain('RIM_BOUNCE');
    expect(rimEvents).toContain('SHOT_MISSED');
    expect(movedAfterRim).toBe(true); // Ball actively bounces instead of freezing in air!
    expect(disappearedOnFloor).toBe(true); // Ball removed on floor touch!
    expect(bb.getSnapshot().lastCallout).toBe('RIM OUT!');

    // 2. Bank shot off backboard at Top of Key (spotIndex = 2, aim 0, power 0.87)
    bb.applyInput({ type: 'RESET_GAME' });
    bb.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: 4 });
    // Advance through Spot 0 and Spot 1 to reach Top of Key (Spot 2)
    for (let r = 0; r < 2; r++) {
      for (let b = 0; b < 3; b++) {
        bb.applyInput({
          type: 'BASKETBALL_SHOT',
          shot: { aimAngleRad: 0, power: 0.72, arc: 0.7, source: 'keyboard', clientTimestampMs: r * 5000 + b * 1000 },
        });
        for (let s = 0; s < 240; s++) {
          bb.step(1 / 60);
          if (bb.getSnapshot().phase === 'ready') break;
        }
      }
    }
    expect(bb.getSnapshot().spotIndex).toBe(2);
    bb.drainEvents();

    bb.applyInput({
      type: 'BASKETBALL_SHOT',
      shot: { aimAngleRad: 0, power: 0.87, arc: 0.7, source: 'keyboard', clientTimestampMs: 12000 },
    });
    const bankEvents: string[] = [];
    for (let s = 0; s < 240; s++) {
      bb.step(1 / 60);
      bankEvents.push(...bb.drainEvents().map((e) => e.type));
      if (bb.getSnapshot().phase === 'ready') break;
    }
    expect(bankEvents).toContain('BACKBOARD_HIT');
    expect(bankEvents).toContain('BASKET_SCORED');
    expect(bb.getSnapshot().lastCallout).toBe('BANK SHOT! +1');
    bb.dispose();
  });

  it('provides a forgiving power sweet spot (0.68–0.80) while preserving airballs at extremes', async () => {
    const shootCorner = async (power: number) => {
      const bb = new BasketballSportModule();
      await bb.init({ players: [{ playerId: 'p1', name: 'Luca' }] });
      bb.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: 4 });
      bb.drainEvents();
      bb.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: { aimAngleRad: 0, power, arc: 0.7, source: 'keyboard', clientTimestampMs: 0 },
      });
      for (let s = 0; s < 240; s++) {
        bb.step(1 / 60);
        if (bb.getSnapshot().phase === 'ready') break;
      }
      const callout = bb.getSnapshot().lastCallout;
      bb.dispose();
      return callout;
    };

    for (const p of [0.68, 0.72, 0.76, 0.8]) {
      const callout = await shootCorner(p);
      expect(callout === 'SWISH! +1' || callout === 'RIM IN! +1').toBe(true);
    }
    expect(await shootCorner(0.44)).toBe('AIRBALL!');
    expect(await shootCorner(0.98)).toBe('AIRBALL!');
  });
});
