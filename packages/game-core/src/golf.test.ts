import { describe, expect, it } from 'vitest';
import { GOLF_HOLES, drawGolfCourse, evalMovingObstaclePose } from './golf-courses.js';
import { GolfSportModule } from './golf-module.js';
import { mulberry32 } from './random.js';

const holes = GOLF_HOLES.slice(0, 5);

describe('Mini Golf course', () => {
  it('draws five different holes, easiest first, and other ones with another seed', () => {
    const names = (seed: number) => drawGolfCourse(mulberry32(seed)).map((h) => h.name);
    expect(new Set(names(1)).size).toBe(5);
    expect(names(1)).toEqual(names(1));
    expect(names(1)).not.toEqual(names(2));
    const pars = drawGolfCourse(mulberry32(3)).map((h) => h.par);
    expect(pars).toEqual([...pars].sort());
  });

  it.each(GOLF_HOLES)('$name has tee and cup on the green, clear of obstacles', (hole) => {
    for (const spot of [hole.teePos, hole.cupPos]) {
      const inside = (r: { x: number; z: number; w: number; d: number }, margin: number) =>
        Math.abs(spot.x - r.x) < r.w / 2 + margin && Math.abs(spot.z - r.z) < r.d / 2 + margin;
      expect(hole.floorRects.some((f) => inside(f, -0.2))).toBe(true);
      expect(hole.waterHazards.some((w) => inside(w, 0.2))).toBe(false);
      for (const b of hole.bumpers) {
        expect(Math.hypot(spot.x - b.x, spot.z - b.z)).toBeGreaterThan(b.radius + 0.15);
      }
    }
  });
});

describe('Mini Golf Rapier3D physics', () => {
  it('spins the windmill blades', () => {
    const p0 = evalMovingObstaclePose(GOLF_HOLES[2]!.movingObstacles[0]!, 0);
    const p1 = evalMovingObstaclePose(GOLF_HOLES[2]!.movingObstacles[0]!, 1);
    expect(p1.rotZ).not.toBeCloseTo(p0.rotZ, 2);
  });

  it('sinks a straight Hole 1 putt for a HOLE IN ONE! and advances to Hole 2', async () => {
    const golf = new GolfSportModule();
    await golf.init({ holes, players: [{ playerId: 'p1', name: 'Luca' }] });
    expect(golf.getSnapshot().holeNumber).toBe(1);

    golf.applyInput({
      type: 'GOLF_PUTT',
      putt: { aimAngleRad: 0, power: 0.45, source: 'keyboard', clientTimestampMs: 0 },
    });

    let sunk = false;
    for (let i = 0; i < 600; i++) {
      golf.step(1 / 60);
      if (golf.getSnapshot().phase === 'cup_drop') {
        sunk = true;
        break;
      }
    }
    expect(sunk).toBe(true);
    expect(golf.getSnapshot().lastCallout).toBe('HOLE IN ONE!');
    expect(golf.getSnapshot().players[0]!.totalStrokes).toBe(1);

    // Wait past cup_drop pause -> moves to Hole 2
    for (let i = 0; i < 100; i++) golf.step(1 / 60);
    expect(golf.getSnapshot().holeNumber).toBe(2);
    golf.dispose();
  });

  it('applies +1 penalty stroke on water hazard reset (Hole 4)', async () => {
    const golf = new GolfSportModule();
    await golf.init({ holes, startHole: 4, players: [{ playerId: 'p1', name: 'Elena' }] });
    golf.applyInput({
      type: 'GOLF_PUTT',
      putt: { aimAngleRad: 0, power: 0.40, source: 'keyboard', clientTimestampMs: 0 },
    });

    let hitWater = false;
    for (let i = 0; i < 300; i++) {
      golf.step(1 / 60);
      if (golf.getSnapshot().phase === 'water_reset') {
        hitWater = true;
        break;
      }
    }
    expect(hitWater).toBe(true);
    expect(golf.getSnapshot().players[0]!.currentHoleStrokes).toBe(2);
    golf.dispose();
  });

  it('always re-orients aimAngleRad toward the cup on Hole 2 dogleg and after a short putt', async () => {
    const golf = new GolfSportModule();
    await golf.init({ holes, startHole: 2, players: [{ playerId: 'p1', name: 'Luca' }] });
    const h2 = golf.getSnapshot();
    const expectedH2 = Math.atan2(
      h2.holeDef.cupPos.x - h2.holeDef.teePos.x,
      -(h2.holeDef.cupPos.z - h2.holeDef.teePos.z),
    );
    expect(h2.aimAngleRad).toBeCloseTo(expectedH2, 4);
    expect(h2.baseAimToCupRad).toBeCloseTo(expectedH2, 4);

    // Hit a short angled putt on Hole 1 and verify Stroke 2 aims straight back at the cup
    golf.loadHole(0);
    golf.applyInput({
      type: 'GOLF_PUTT',
      putt: { aimAngleRad: 0.28, power: 0.16, source: 'touch', clientTimestampMs: 1 },
    });
    for (let i = 0; i < 400; i++) {
      golf.step(1 / 60);
      if (golf.getSnapshot().phase === 'aiming') break;
    }
    const s2 = golf.getSnapshot();
    expect(s2.phase).toBe('aiming');
    expect(s2.players[0]!.currentHoleStrokes).toBe(1);
    const expectedS2 = Math.atan2(
      s2.holeDef.cupPos.x - s2.ballPos.x,
      -(s2.holeDef.cupPos.z - s2.ballPos.z),
    );
    expect(s2.aimAngleRad).toBeCloseTo(expectedS2, 4);
    expect(s2.baseAimToCupRad).toBeCloseTo(expectedS2, 4);
    golf.dispose();
  });
});
