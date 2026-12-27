import { afterEach, describe, expect, it } from 'vitest';
import { BOWLING_CONSTANTS } from './constants.js';
import { BowlingPhysicsWorld } from './bowling-physics.js';
import { BowlingSportModule } from './bowling-module.js';

describe('BowlingPhysicsWorld (Rapier3D 120Hz deterministic)', () => {
  const worlds: BowlingPhysicsWorld[] = [];
  const modules: BowlingSportModule[] = [];

  afterEach(() => {
    for (const w of worlds) w.dispose();
    worlds.length = 0;
    for (const m of modules) m.dispose();
    modules.length = 0;
  });

  it('keeps all 10 USBC pins rock-solid at rest for 2 full seconds (240 fixed steps)', async () => {
    const world = new BowlingPhysicsWorld();
    worlds.push(world);
    await world.init();

    for (let i = 0; i < 240; i++) {
      world.stepFixed();
    }

    expect(world.getStandingPinCount()).toBe(10);
    expect(world.getFallenThisRollCount()).toBe(0);
    for (const pin of world.getPinSnapshots()) {
      expect(pin.fallen).toBe(false);
      expect(Math.abs(pin.position.y)).toBeLessThan(0.02);
    }
  });

  it('sends a wide throw into the gutter with 0 pins knocked down', async () => {
    const world = new BowlingPhysicsWorld();
    worlds.push(world);
    await world.init();

    world.launchBall({
      speedMps: 8.0,
      aimAngleRad: 0.14,
      lateralOffsetM: 0.35,
      spinRpm: 0,
      loft: 0,
    });

    let gutterDetected = false;
    for (let step = 0; step < 120 * 6; step++) {
      world.stepFixed();
      const impacts = world.drainImpacts();
      if (impacts.some((e) => e.kind === 'gutter')) {
        gutterDetected = true;
      }
      if (world.isRollSettled()) break;
    }

    expect(gutterDetected).toBe(true);
    expect(world.getBallSnapshot().inGutter).toBe(true);
    expect(world.getFallenThisRollCount()).toBe(0);
    expect(world.getStandingPinCount()).toBe(10);
  });

  it('curves measurably laterally when hook spin is applied on the oil/dry lane', async () => {
    const straightWorld = new BowlingPhysicsWorld();
    const hookWorld = new BowlingPhysicsWorld();
    worlds.push(straightWorld, hookWorld);
    await straightWorld.init();
    await hookWorld.init();

    straightWorld.launchBall({
      speedMps: 8.5,
      aimAngleRad: 0.015,
      lateralOffsetM: 0.12,
      spinRpm: 0,
      loft: 0,
    });
    hookWorld.launchBall({
      speedMps: 8.5,
      aimAngleRad: 0.015,
      lateralOffsetM: 0.12,
      spinRpm: -360, // right-hander hooks toward -X
      loft: 0,
    });

    // Advance until right before headpin (z ~= -17.5m)
    let straightX = 0;
    let hookX = 0;
    for (let step = 0; step < 120 * 3; step++) {
      straightWorld.stepFixed();
      hookWorld.stepFixed();
      const sb = straightWorld.getBallSnapshot();
      const hb = hookWorld.getBallSnapshot();
      if (sb.position.z <= -17.2) {
        straightX = sb.position.x;
        hookX = hb.position.x;
        break;
      }
    }

    // Hooked ball should be noticeably further left (-X) than straight ball
    expect(straightX - hookX).toBeGreaterThan(0.14);
  });

  it('knocks down a strike (or 9-10 pin pocket crush) on a calibrated 1-3 pocket shot', async () => {
    const world = new BowlingPhysicsWorld();
    worlds.push(world);
    await world.init();

    // Right-hander hook entering the 1-3 pocket (~+0.06m at headpin)
    world.launchBall({
      speedMps: 10.2,
      aimAngleRad: 0.008,
      lateralOffsetM: 0.15,
      spinRpm: -275,
      loft: 0,
    });

    let pinImpactCount = 0;
    for (let step = 0; step < 120 * 7; step++) {
      world.stepFixed();
      pinImpactCount += world.drainImpacts().filter((e) => e.kind !== 'gutter').length;
      if (world.isRollSettled()) break;
    }

    expect(pinImpactCount).toBeGreaterThan(0);
    expect(world.getFallenThisRollCount()).toBeGreaterThanOrEqual(9);
  });

  it('runs a full BowlingSportModule roll lifecycle from aiming -> rolling -> resetting -> aiming', async () => {
    const mod = new BowlingSportModule();
    modules.push(mod);
    await mod.init({ players: [{ playerId: 'p1', name: 'Tester', accountId: null }], seed: 424242 });
    mod.drainEvents();

    mod.applyInput({
      type: 'BOWL_RELEASE',
      release: {
        speedMps: 9.4,
        aimAngleRad: 0.0,
        lateralOffsetM: 0.06,
        spinRpm: -160,
        loft: 0,
        source: 'keyboard',
        clientTimestampMs: 1000,
      },
    });

    const rollingSnap = mod.getSnapshot();
    expect(rollingSnap.phase).toBe('rolling');
    expect(rollingSnap.matchSeed).toBe(424242);
    expect(rollingSnap.throwLog).toHaveLength(1);
    expect(rollingSnap.throwLog[0]!.seed).toBe(424242);

    let sawScored = false;
    let sawNextTurn = false;
    for (let frame = 0; frame < 60 * 10; frame++) {
      mod.step(1 / 60);
      for (const ev of mod.drainEvents()) {
        if (ev.type === 'ROLL_SCORED') sawScored = true;
        if (ev.type === 'TURN_READY') sawNextTurn = true;
      }
      if (sawScored && sawNextTurn) break;
    }

    expect(sawScored).toBe(true);
    expect(sawNextTurn).toBe(true);
    expect(mod.getSnapshot().phase).toBe('aiming');
    expect(BOWLING_CONSTANTS.LANE_LENGTH).toBe(18.29);
  });

  it('clears fallen pins between Roll 1 and Roll 2 and deterministically replays throwLog (Ghost Replay)', async () => {
    const runMatch = async (mod: BowlingSportModule, releases: Array<Parameters<BowlingSportModule['applyInput']>[0]>) => {
      for (const input of releases) {
        mod.applyInput(input);
        for (let frame = 0; frame < 60 * 12; frame++) {
          mod.step(1 / 60);
          if (mod.getSnapshot().phase === 'aiming' || mod.getSnapshot().phase === 'game_over') {
            break;
          }
        }
      }
      return mod.getSnapshot();
    };

    const m1 = new BowlingSportModule();
    modules.push(m1);
    await m1.init({ players: [{ playerId: 'p1', name: 'Ghost' }], seed: 202601 });

    // Roll 1: off-center partial knock -> Roll 2: spare attempt -> Roll 3: strike
    const inputs: Array<Parameters<BowlingSportModule['applyInput']>[0]> = [
      {
        type: 'BOWL_RELEASE',
        release: {
          speedMps: 8.4,
          aimAngleRad: -0.02,
          lateralOffsetM: -0.1,
          spinRpm: 140,
          loft: 0.05,
          source: 'keyboard',
          clientTimestampMs: 100,
        },
      },
      {
        type: 'BOWL_RELEASE',
        release: {
          speedMps: 9.0,
          aimAngleRad: 0.015,
          lateralOffsetM: 0.12,
          spinRpm: -120,
          loft: 0,
          source: 'keyboard',
          clientTimestampMs: 200,
        },
      },
      {
        type: 'BOWL_RELEASE',
        release: {
          speedMps: 10.2,
          aimAngleRad: 0.008,
          lateralOffsetM: 0.15,
          spinRpm: -275,
          loft: 0,
          source: 'keyboard',
          clientTimestampMs: 300,
        },
      },
    ];

    // Step Roll 1 separately to confirm partial pin clearing on Roll 2
    const afterRoll1 = await runMatch(m1, [inputs[0]!]);
    const r1Pins = afterRoll1.players[0]!.frames[0]!.rolls[0]!;
    expect(r1Pins).toBeGreaterThan(0);
    expect(r1Pins).toBeLessThan(10);
    const activePinsForRoll2 = afterRoll1.pins.filter((p) => p.active).length;
    expect(activePinsForRoll2).toBe(10 - r1Pins);

    const originalSnap = await runMatch(m1, [inputs[1]!, inputs[2]!]);
    expect(originalSnap.throwLog).toHaveLength(3);

    // Replay captured throwLog into a fresh BowlingSportModule with the same seed
    const ghostMod = new BowlingSportModule();
    modules.push(ghostMod);
    await ghostMod.init({
      players: [{ playerId: 'p1', name: 'Ghost' }],
      seed: originalSnap.matchSeed,
    });
    const ghostSnap = await runMatch(
      ghostMod,
      originalSnap.throwLog.map((entry) => ({
        type: 'BOWL_RELEASE' as const,
        release: entry.release,
      })),
    );

    expect(ghostSnap.players[0]!.frames.map((f) => f.rolls)).toEqual(
      originalSnap.players[0]!.frames.map((f) => f.rolls),
    );
    expect(ghostSnap.players[0]!.totalScore).toBe(originalSnap.players[0]!.totalScore);
  });
});
