import { describe, expect, it } from 'vitest';
import {
  AirHockeyMalletEngine,
  BaseballBatEngine,
  ChambaraDuelEngine,
  ComplementaryOrientationFilter,
  CurlingSlideEngine,
  FrisbeeThrowEngine,
  BoxingPunchEngine,
  PingPongPaddleEngine,
  HoldToBowlEngine,
  HoldToDartEngine,
  HoldToDrawEngine,
  HoldToPuttEngine,
  HoldToShootEngine,
  PointerTracker,
  TennisSwingEngine,
  ClayShootingEngine,
  CornholeMotionEngine,
  DogfightMotionEngine,
  ChefFlipMotionEngine,
  RaftingMotionEngine,
  SumoMotionEngine,
  JetSkiMotionEngine,
  detectMotionPlatform,
  detectRotationRateOrder,
  generateSyntheticBowlingTrace,
  replayImuTrace,
} from './index.js';

describe('@airsports/motion DSP & Hold-to-Bowl replay harness', () => {
  it('detects iOS vs Android user agents accurately', () => {
    expect(
      detectMotionPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    ).toBe('ios');
    expect(
      detectMotionPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0'),
    ).toBe('android');
    expect(detectMotionPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('generic');
  });

  it('prevents accidental release on a quick button tap / fumble without swinging', () => {
    const trace = generateSyntheticBowlingTrace({
      platform: 'android',
      forwardPeakDegPerSec: 0,
      forwardAccelPeak: 0,
      fumbleOnly: true,
    });
    const res = replayImuTrace(trace, 'android');
    expect(res.calibrated).toBe(true);
    expect(res.releases).toHaveLength(0);
    expect(res.fumbleCount).toBe(1);
  });

  it('extracts high speed and near-zero spin on a fast straight throw', () => {
    const trace = generateSyntheticBowlingTrace({
      platform: 'android',
      forwardPeakDegPerSec: 460,
      forwardAccelPeak: 13.5,
      wristTwistDegPerSec: 0,
    });
    const res = replayImuTrace(trace, 'android');
    expect(res.calibrated).toBe(true);
    expect(res.releases).toHaveLength(1);
    const rel = res.releases[0]!;
    expect(rel.speedMps).toBeGreaterThan(8.5);
    expect(Math.abs(rel.spinRpm)).toBeLessThan(40);
  });

  it('distinguishes soft slow throws from fast power throws', () => {
    const slowTrace = generateSyntheticBowlingTrace({
      forwardPeakDegPerSec: 170,
      forwardAccelPeak: 3.5,
    });
    const fastTrace = generateSyntheticBowlingTrace({
      forwardPeakDegPerSec: 480,
      forwardAccelPeak: 14.5,
    });
    const slowRes = replayImuTrace(slowTrace, 'android');
    const fastRes = replayImuTrace(fastTrace, 'android');

    expect(slowRes.releases).toHaveLength(1);
    expect(fastRes.releases).toHaveLength(1);
    expect(fastRes.releases[0]!.speedMps - slowRes.releases[0]!.speedMps).toBeGreaterThan(2.5);
  });

  it('extracts negative side-spin (leftward hook) on a right-handed wrist twist throw', () => {
    const hookTrace = generateSyntheticBowlingTrace({
      forwardPeakDegPerSec: 390,
      forwardAccelPeak: 10.0,
      wristTwistDegPerSec: -220,
    });
    const res = replayImuTrace(hookTrace, 'android');
    expect(res.releases).toHaveLength(1);
    expect(res.releases[0]!.spinRpm).toBeLessThan(-120);
  });

  it('produces identical release metrics across iOS and Android normalized traces', () => {
    const androidTrace = generateSyntheticBowlingTrace({
      platform: 'android',
      forwardPeakDegPerSec: 410,
      forwardAccelPeak: 11.0,
      wristTwistDegPerSec: -165,
    });
    const iosTrace = generateSyntheticBowlingTrace({
      platform: 'ios',
      forwardPeakDegPerSec: 410,
      forwardAccelPeak: 11.0,
      wristTwistDegPerSec: -165,
    });

    const androidRes = replayImuTrace(androidTrace, 'android');
    const iosRes = replayImuTrace(iosTrace, 'ios');

    expect(androidRes.releases).toHaveLength(1);
    expect(iosRes.releases).toHaveLength(1);
    expect(iosRes.releases[0]!.speedMps).toBeCloseTo(androidRes.releases[0]!.speedMps, 2);
    expect(iosRes.releases[0]!.spinRpm).toBeCloseTo(androidRes.releases[0]!.spinRpm, 1);
    expect(iosRes.releases[0]!.aimAngleRad).toBeCloseTo(androidRes.releases[0]!.aimAngleRad, 3);
  });

  it('prevents roll atan2 wraparound glitch during deep pitch backswing when accel.z goes negative', () => {
    const filter = new ComplementaryOrientationFilter(0.96, 0.35);
    filter.reset(0.8, 0, 0);
    let maxAbsRoll = 0;
    for (let i = 0; i < 40; i++) {
      const res = filter.update({ x: 0.05, y: 7.0, z: -6.8 }, { x: -3.5, y: 0, z: 0 }, 1 / 60);
      maxAbsRoll = Math.max(maxAbsRoll, Math.abs(res.roll));
    }
    expect(maxAbsRoll).toBeLessThan(0.05);
  });

  it('aborts a stale downswing if the player pauses stationary while holding the button', () => {
    const engine = new HoldToBowlEngine({ platform: 'android' });
    engine.startCalibration();
    let t = 0;
    const step = (ax: number, ay: number, az: number, gx: number, hold: boolean) => {
      const out = engine.processNormalizedSample({
        timestampMs: t,
        accel: { x: ax, y: ay, z: az },
        gyroRad: { x: gx, y: 0, z: 0 },
        holdButton: hold,
      });
      t += 16.67;
      return out;
    };

    // 750ms calibration
    for (let i = 0; i < 45; i++) step(0, 7.6, 6.2, 0, false);
    // Forward swing while holding
    for (let i = 0; i < 15; i++) step(0, 12, 10, 5.5, true);
    // Pause stationary for 1.0s while still holding (user changed their mind)
    for (let i = 0; i < 60; i++) step(0, 7.6, 6.2, 0, true);
    // Lift thumb -> should fumble harmlessly, NOT launch a phantom ball
    const finalOut = step(0, 7.6, 6.2, 0, false);
    expect(finalOut.release).toBeNull();
    expect(finalOut.fumbled).toBe(true);
  });

  it('detects browser rotationRate axis ordering accurately', () => {
    expect(
      detectRotationRateOrder(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('chromium-xyz');
    expect(
      detectRotationRateOrder(
        'Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0',
      ),
    ).toBe('w3c');
    expect(
      detectRotationRateOrder(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
      ),
    ).toBe('w3c');
  });

  it('maps pitch vs yaw accurately on Android Chrome (chromium-xyz) and locks aim when Hold is pressed', () => {
    const engine = new HoldToBowlEngine({
      platform: 'android',
      rotationRateOrder: 'chromium-xyz',
    });
    engine.startCalibration();
    let t = 0;
    const push = (alpha: number, beta: number, gamma: number, hold: boolean) => {
      const out = engine.processRawSample({
        timestampMs: t,
        accelIncludingGravity: { x: 0, y: 7.6, z: 6.2 },
        rotationRateDegPerSec: { alpha, beta, gamma },
        holdButton: hold,
      });
      t += 16.67;
      return out;
    };

    // Calibrate 750ms
    for (let i = 0; i < 45; i++) push(0, 0, 0, false);

    // Aiming freely before pressing Hold: pitch tip up/down (alpha = +220 deg/s in Chromium Android)
    let maxAbsYawDuringPitch = 0;
    let lastPitch = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(220, 0, 0, false);
      maxAbsYawDuringPitch = Math.max(maxAbsYawDuringPitch, Math.abs(out.aimYaw));
      lastPitch = out.pitch;
    }
    expect(Math.abs(lastPitch)).toBeGreaterThan(0.2);
    expect(maxAbsYawDuringPitch).toBeLessThan(0.01);

    // Rotate around phone's long axis (beta = +220 deg/s in Chromium Android)
    let maxAbsYawDuringRoll = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(0, 220, 0, false);
      maxAbsYawDuringRoll = Math.max(maxAbsYawDuringRoll, Math.abs(out.aimYaw));
    }
    expect(maxAbsYawDuringRoll).toBeLessThan(0.005);

    // Turn flat left/right (gamma = +120 deg/s in Chromium Android)
    let yawAfterTurn = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(0, 0, 120, false);
      yawAfterTurn = out.aimYaw;
    }
    expect(yawAfterTurn).toBeLessThan(-0.05);

    // Press Hold-to-Bowl: aim must stay strictly locked even under strong yaw rotation
    const lockedYaw = push(0, 0, 0, true).aimYaw;
    expect(lockedYaw).toBeCloseTo(yawAfterTurn, 5);
    for (let i = 0; i < 15; i++) {
      const out = push(0, 0, 200, true);
      expect(out.aimYaw).toBeCloseTo(lockedYaw, 5);
    }
  });

  it('maps pitch vs yaw accurately on iOS Safari (w3c) and locks aim when Hold is pressed', () => {
    const engine = new HoldToBowlEngine({
      platform: 'ios',
      rotationRateOrder: 'w3c',
    });
    engine.startCalibration();
    let t = 0;
    const push = (alpha: number, beta: number, gamma: number, hold: boolean) => {
      const out = engine.processRawSample({
        timestampMs: t,
        accelIncludingGravity: { x: 0, y: -7.6, z: -6.2 },
        rotationRateDegPerSec: { alpha, beta, gamma },
        holdButton: hold,
      });
      t += 16.67;
      return out;
    };

    // Calibrate 750ms
    for (let i = 0; i < 45; i++) push(0, 0, 0, false);

    // Aiming freely before pressing Hold: pitch tip up/down (beta = +220 deg/s in W3C / iOS Safari)
    let maxAbsYawDuringPitch = 0;
    let lastPitch = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(0, 220, 0, false);
      maxAbsYawDuringPitch = Math.max(maxAbsYawDuringPitch, Math.abs(out.aimYaw));
      lastPitch = out.pitch;
    }
    expect(Math.abs(lastPitch)).toBeGreaterThan(0.2);
    expect(maxAbsYawDuringPitch).toBeLessThan(0.01);

    // Rotate around phone's long axis (gamma = +220 deg/s in W3C / iOS Safari)
    let maxAbsYawDuringRoll = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(0, 0, 220, false);
      maxAbsYawDuringRoll = Math.max(maxAbsYawDuringRoll, Math.abs(out.aimYaw));
    }
    expect(maxAbsYawDuringRoll).toBeLessThan(0.005);

    // Turn flat left/right (alpha = +120 deg/s in W3C / iOS Safari)
    let yawAfterTurn = 0;
    for (let i = 0; i < 15; i++) {
      const out = push(120, 0, 0, false);
      yawAfterTurn = out.aimYaw;
    }
    expect(yawAfterTurn).toBeLessThan(-0.05);

    // Press Hold-to-Bowl: aim must stay strictly locked even under strong yaw rotation
    const lockedYaw = push(0, 0, 0, true).aimYaw;
    expect(lockedYaw).toBeCloseTo(yawAfterTurn, 5);
    for (let i = 0; i < 15; i++) {
      const out = push(200, 0, 0, true);
      expect(out.aimYaw).toBeCloseTo(lockedYaw, 5);
    }
  });

  it('uses OS-fused DeviceOrientationEvent identically on iOS and Android without drift, bleed, or calibration loss', () => {
    for (const platform of ['ios', 'android'] as const) {
      const accelSign = platform === 'ios' ? -1 : 1;
      const engine = new HoldToBowlEngine({
        platform,
        // Intentionally wrong rotationRateOrder to prove OS-fused orientation + vector norms are immune
        rotationRateOrder: platform === 'ios' ? 'chromium-xyz' : 'w3c',
      });
      engine.startCalibration();
      let t = 0;

      const push = (
        oriAlpha: number,
        oriBeta: number,
        oriGamma: number,
        hold: boolean,
        opts?: { ax?: number; ay?: number; az?: number; ra?: number; rb?: number; rg?: number },
      ) => {
        const out = engine.processRawSample({
          timestampMs: t,
          accelIncludingGravity: {
            x: (opts?.ax ?? 0) * accelSign,
            y: (opts?.ay ?? 7.6) * accelSign,
            z: (opts?.az ?? 6.2) * accelSign,
          },
          rotationRateDegPerSec: {
            alpha: opts?.ra ?? 0,
            beta: opts?.rb ?? 0,
            gamma: opts?.rg ?? 0,
          },
          orientationDeg: {
            alpha: oriAlpha,
            beta: oriBeta,
            gamma: oriGamma,
          },
          holdButton: hold,
        });
        t += 16.67;
        return out;
      };

      // 1. Calibrate facing TV (alpha=120, beta=20, gamma=0)
      for (let i = 0; i < 45; i++) push(120, 20, 0, false);
      expect(engine.isCalibrated()).toBe(true);

      // 2. Tip up/down (beta: 20 -> 70 -> -40) keeps aimYaw strictly ~0
      for (const b of [35, 55, 70, 40, 10, -20, -40, 20]) {
        const out = push(120, b, 0, false);
        expect(Math.abs(out.aimYaw)).toBeLessThan(0.001);
      }

      // 3. Long-axis roll (gamma: 0 -> +55 -> -55) keeps aimYaw strictly ~0
      for (const g of [15, 35, 55, 0, -25, -55, 0]) {
        const out = push(120, 20, g, false);
        expect(Math.abs(out.aimYaw)).toBeLessThan(0.001);
      }

      // 4. Point left (alpha: 120 -> 132) aims left; point right (120 -> 108) aims right
      expect(push(132, 20, 0, false).aimYaw).toBeLessThan(-0.18);
      expect(push(108, 20, 0, false).aimYaw).toBeGreaterThan(0.18);

      // 5. Turn 180 deg away and back to TV -> zero calibration loss!
      push(300, 20, 0, false);
      expect(Math.abs(push(120, 20, 0, false).aimYaw)).toBeLessThan(0.001);

      // 6. Aim left (alpha=130), press Hold (locks aim), swing back & forward while alpha shifts wildly
      const aimBeforeHold = push(130, 20, 0, false).aimYaw;
      expect(aimBeforeHold).toBeLessThan(-0.15);
      const lockedOut = push(130, 20, 0, true);
      expect(lockedOut.aimYaw).toBeCloseTo(aimBeforeHold, 4);

      // Backswing (beta: 20 -> -65)
      for (let i = 1; i <= 15; i++) {
        const b = 20 - (85 * i) / 15;
        const out = push(130 + i * 3, b, 0, true, { ra: -150, rb: -120, rg: -80 });
        expect(out.aimYaw).toBeCloseTo(aimBeforeHold, 4);
      }

      // Forward downswing (beta: -65 -> +45) with wild alpha shift & permuted raw gyro
      let release = null;
      for (let i = 1; i <= 15; i++) {
        const b = -65 + (110 * i) / 15;
        const out = push(175 - i * 4, b, 0, true, {
          ay: 14,
          az: 12,
          ra: 280,
          rb: 190,
          rg: 240,
        });
        expect(out.aimYaw).toBeCloseTo(aimBeforeHold, 4);
        if (out.release) release = out.release;
      }

      // Release at end of forward swing
      const relOut = push(115, 50, 0, false, { ay: 12, az: 10, ra: 200, rb: 100, rg: 150 });
      if (relOut.release) release = relOut.release;

      expect(release).not.toBeNull();
      expect(release!.speedMps).toBeGreaterThan(6.5);
      expect(release!.aimAngleRad).toBeCloseTo(aimBeforeHold, 3);

      // 7. After cooldown, returning phone to TV (alpha=120) stays centered at 0 without recalibrating
      for (let i = 0; i < 35; i++) push(120, 20, 0, false);
      expect(Math.abs(push(120, 20, 0, false).aimYaw)).toBeLessThan(0.001);
    }
  });
});

describe('PointerTracker', () => {
  it('maps orientation heading/pitch into smoothed normalized TV coordinates and supports recenter & touchpad', () => {
    const tracker = new PointerTracker();
    const start = tracker.updateOrientation({ alpha: 100, beta: 20, gamma: 0 });
    expect(start.x).toBeCloseTo(0.5, 2);
    expect(start.y).toBeCloseTo(0.5, 2);

    let left = start;
    for (let i = 0; i < 15; i++) {
      left = tracker.updateOrientation({ alpha: 118, beta: 20, gamma: 10 });
    }
    expect(left.x).toBeLessThan(0.32);

    let up = left;
    for (let i = 0; i < 15; i++) {
      up = tracker.updateOrientation({ alpha: 100, beta: 36, gamma: 0 });
    }
    expect(up.y).toBeLessThan(0.32);

    tracker.recenter();
    const recentered = tracker.getPosition();
    expect(recentered.x).toBe(0.5);
    expect(recentered.y).toBe(0.5);

    const manual = tracker.setManualPosition(1.5, -0.4);
    expect(manual.x).toBe(0.98);
    expect(manual.y).toBe(0.02);
  });
});

describe('HoldToDartEngine', () => {
  it('locks aim on hold, releases on crisp wrist flick, and rejects weak fumbles', () => {
    const engine = new HoldToDartEngine();
    // Neutral center reference sample
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    // Aim upper-right
    for (let i = 1; i <= 15; i++) {
      engine.processRawSample({
        timestampMs: i * 16,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 84, beta: 36, gamma: 0 },
        holdButton: false,
      });
    }
    const lockedAim = engine.getAim();
    expect(lockedAim.aimX).toBeGreaterThan(0.05);
    expect(lockedAim.aimY).toBeGreaterThan(0.05);

    // Weak hold & release -> fumble
    engine.processRawSample({
      timestampMs: 300,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 88, beta: 32, gamma: 0 },
      holdButton: true,
    });
    const fumbleOut = engine.processRawSample({
      timestampMs: 380,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 10, beta: 10, gamma: 0 },
      orientationDeg: { alpha: 60, beta: 10, gamma: 0 },
      holdButton: false,
    });
    expect(fumbleOut.fumbled).toBe(true);
    expect(fumbleOut.release).toBeNull();

    // Real hold + forward flick -> release preserves locked aim!
    engine.processRawSample({
      timestampMs: 800,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 88, beta: 32, gamma: 0 },
      holdButton: true,
    });
    engine.processRawSample({
      timestampMs: 840,
      accelIncludingGravity: { x: 0, y: 15, z: 10 },
      rotationRateDegPerSec: { alpha: 180, beta: 160, gamma: 40 },
      orientationDeg: { alpha: 60, beta: 5, gamma: 0 },
      holdButton: true,
    });
    const throwOut = engine.processRawSample({
      timestampMs: 880,
      accelIncludingGravity: { x: 0, y: 11, z: 4 },
      rotationRateDegPerSec: { alpha: 80, beta: 60, gamma: 10 },
      orientationDeg: { alpha: 50, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(throwOut.release).not.toBeNull();
    expect(throwOut.release!.power).toBeGreaterThan(0.5);
  });

  it('uses heightened aiming sensitivity so small wrist tilts move the crosshair noticeably', () => {
    const engine = new HoldToDartEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    // Small 6 deg tilt right
    for (let i = 1; i <= 10; i++) {
      engine.processRawSample({
        timestampMs: i * 16,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 94, beta: 20, gamma: 0 },
        holdButton: false,
      });
    }
    expect(engine.getAim().aimX).toBeGreaterThan(0.09);
  });
});

describe('HoldToPuttEngine', () => {
  it('locks aim during hold and emits putt power on pendulum stroke release', () => {
    const engine = new HoldToPuttEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    engine.nudgeAim(0.18);
    engine.processRawSample({
      timestampMs: 40,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: true,
    });
    engine.processRawSample({
      timestampMs: 80,
      accelIncludingGravity: { x: 0, y: 12.5, z: 3 },
      rotationRateDegPerSec: { alpha: 90, beta: 100, gamma: 0 },
      orientationDeg: { alpha: 130, beta: 20, gamma: 0 },
      holdButton: true,
    });
    const out = engine.processRawSample({
      timestampMs: 120,
      accelIncludingGravity: { x: 0, y: 10.5, z: 1 },
      rotationRateDegPerSec: { alpha: 40, beta: 40, gamma: 0 },
      orientationDeg: { alpha: 140, beta: 20, gamma: 0 },
      holdButton: false,
    });
    expect(out.putt).not.toBeNull();
    expect(out.putt!.aimAngleRad).toBeCloseTo(0.18, 2);
    expect(out.putt!.power).toBeGreaterThan(0.2);
  });
});

describe('HoldToDrawEngine', () => {
  it('ramps bow draw power over hold duration and releases arrow payload', () => {
    const engine = new HoldToDrawEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });
    engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: true,
    });
    const drawing = engine.processRawSample({
      timestampMs: 950,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: true,
    });
    expect(drawing.drawPower).toBeGreaterThan(0.75);
    const out = engine.processRawSample({
      timestampMs: 1000,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });
    expect(out.release).not.toBeNull();
    expect(out.release!.drawPower).toBeGreaterThan(0.75);
    expect(out.release!.stability).toBe(1);
  });
});

describe('HoldToShootEngine', () => {
  it('grabs on press, tracks live unlocked swing direction, emits shot across iOS/Android, and drops stale pauses', () => {
    const ios = new HoldToShootEngine({ platform: 'ios', rotationRateOrder: 'w3c' });
    const android = new HoldToShootEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz' });

    ios.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    android.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });

    // Hold pressed -> emits grabbed signal!
    const gIos = ios.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: true,
    });
    const gAnd = android.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: true,
    });
    expect(gIos.grabbed).toBe(true);
    expect(gAnd.grabbed).toBe(true);

    // Move phone heading during hold (NO aim locking!) + swing upward
    ios.processRawSample({
      timestampMs: 110,
      accelIncludingGravity: { x: 0, y: -15, z: -5 },
      rotationRateDegPerSec: { alpha: 120, beta: 160, gamma: 20 },
      orientationDeg: { alpha: 112, beta: 40, gamma: 0 },
      holdButton: true,
    });
    android.processRawSample({
      timestampMs: 110,
      accelIncludingGravity: { x: 0, y: 15, z: 5 },
      // Chromium Android: alpha=X(pitch), beta=Y(roll), gamma=Z(yaw)
      rotationRateDegPerSec: { alpha: 160, beta: 20, gamma: 120 },
      orientationDeg: { alpha: 112, beta: 40, gamma: 0 },
      holdButton: true,
    });
    const outIos = ios.processRawSample({
      timestampMs: 160,
      accelIncludingGravity: { x: 0, y: -11, z: -2 },
      rotationRateDegPerSec: { alpha: 40, beta: 50, gamma: 10 },
      orientationDeg: { alpha: 112, beta: 48, gamma: 0 },
      holdButton: false,
    });
    const outAnd = android.processRawSample({
      timestampMs: 160,
      accelIncludingGravity: { x: 0, y: 11, z: 2 },
      rotationRateDegPerSec: { alpha: 50, beta: 10, gamma: 40 },
      orientationDeg: { alpha: 112, beta: 48, gamma: 0 },
      holdButton: false,
    });
    expect(outIos.shot).not.toBeNull();
    expect(outAnd.shot).not.toBeNull();
    expect(outIos.shot!.aimAngleRad).toBeLessThan(-0.15);
    expect(outIos.shot!.aimAngleRad).toBeCloseTo(outAnd.shot!.aimAngleRad, 3);
    expect(outIos.shot!.power).toBeCloseTo(outAnd.shot!.power, 3);

    // Stale hold & release -> dropped/fumbled harmlessly
    ios.processRawSample({
      timestampMs: 400,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: true,
    });
    const stale = ios.processRawSample({
      timestampMs: 900,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    expect(stale.shot).toBeNull();
    expect(stale.dropped).toBe(true);
    expect(stale.fumbled).toBe(true);
  });

  it('compresses natural wrist flicks into the sweet spot and decays early windup spikes', () => {
    const runFlick = (gyroBeta: number, accelY: number) => {
      const e = new HoldToShootEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz' });
      e.processRawSample({
        timestampMs: 0,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
        holdButton: true,
      });
      e.processRawSample({
        timestampMs: 40,
        accelIncludingGravity: { x: 0, y: 9.81 + accelY, z: 0 },
        rotationRateDegPerSec: { alpha: gyroBeta, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 100, beta: 35, gamma: 0 },
        holdButton: true,
      });
      return e.processRawSample({
        timestampMs: 60,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 100, beta: 40, gamma: 0 },
        holdButton: false,
      }).shot!;
    };

    // Natural medium wrist flick -> comfortable sweet spot
    const medium = runFlick(260, 10);
    expect(medium.power).toBeGreaterThanOrEqual(0.68);
    expect(medium.power).toBeLessThanOrEqual(0.79);

    // Hard flick -> stronger than medium, without prematurely clamping at 1.0
    const hard = runFlick(620, 23);
    expect(hard.power).toBeGreaterThan(0.84);
    expect(hard.power).toBeLessThan(1.0);

    // Early windup jerk decays over 360ms before gentle release flick
    const decayed = new HoldToShootEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz' });
    decayed.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: true,
    });
    decayed.processRawSample({
      timestampMs: 60,
      accelIncludingGravity: { x: 0, y: 28, z: 0 },
      rotationRateDegPerSec: { alpha: 550, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 0 },
      holdButton: true,
    });
    for (let t = 80; t <= 400; t += 20) {
      decayed.processRawSample({
        timestampMs: t,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
        holdButton: true,
      });
    }
    decayed.processRawSample({
      timestampMs: 420,
      accelIncludingGravity: { x: 0, y: 17.81, z: 0 },
      rotationRateDegPerSec: { alpha: 210, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 38, gamma: 0 },
      holdButton: true,
    });
    const rel = decayed.processRawSample({
      timestampMs: 440,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 42, gamma: 0 },
      holdButton: false,
    });
    expect(rel.shot).not.toBeNull();
    expect(rel.shot!.power).toBeLessThan(0.78);
  });
});

describe('ChambaraDuelEngine', () => {
  it('tracks 3D sword orientation, holds guard by wrist angle (incl. diagonal), and emits 3D slash directions', () => {
    const engine = new ChambaraDuelEngine();
    // Neutral sample seeds tip heading & pitch reference
    const init = engine.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 45, gamma: 0 },
      holdButton: false,
    });
    expect(init.swordYawRad).toBeCloseTo(0, 3);
    expect(init.swordPitchRad).toBeCloseTo(0, 3);

    // Move phone tip right & up -> swordYawRad & swordPitchRad respond in 3D
    const aim = engine.processRawSample({
      timestampMs: 80,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 80, beta: 60, gamma: 10 },
      holdButton: false,
    });
    expect(aim.swordYawRad).toBeGreaterThan(0.15);
    expect(aim.swordPitchRad).toBeGreaterThan(0.15);

    // Hold upright -> vertical guard
    const gVert = engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 45, gamma: 5 },
      holdButton: true,
    });
    expect(gVert.action?.kind).toBe('guard');
    expect(gVert.action?.guardAngle).toBe('vertical');

    // Hold tilted at ~40deg -> diagonal guard with continuous blade angle
    const gDiag = engine.processRawSample({
      timestampMs: 130,
      accelIncludingGravity: { x: 5, y: 8, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 45, gamma: 40 },
      holdButton: true,
    });
    expect(gDiag.action?.guardAngle).toBe('diag_right');
    expect(gDiag.guardBladeAngleRad).toBeLessThan(gVert.guardBladeAngleRad);
    expect(gDiag.guardBladeAngleRad).toBeCloseTo(Math.PI / 2 - (40 * Math.PI) / 180, 1);

    // Tilt sideways while holding -> horizontal guard
    const gHoriz = engine.processRawSample({
      timestampMs: 160,
      accelIncludingGravity: { x: 8, y: 5, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 45, gamma: 68 },
      holdButton: true,
    });
    expect(gHoriz.action?.kind).toBe('guard');
    expect(gHoriz.action?.guardAngle).toBe('horizontal');

    // Release guard
    const rel = engine.processRawSample({
      timestampMs: 200,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 45, gamma: 0 },
      holdButton: false,
    });
    expect(rel.action?.guardAngle).toBe('none');

    // Downward overhead chop swing (with forward linear acceleration toward TV)
    const slash = engine.processRawSample({
      timestampMs: 520,
      accelIncludingGravity: { x: 0, y: 12, z: 4 },
      rotationRateDegPerSec: { alpha: 20, beta: -240, gamma: 15 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });
    expect(slash.action?.kind).toBe('slash');
    expect(slash.action?.slashDir).toBe('down');
    expect(slash.action?.power).toBeGreaterThan(0.5);

    // Cooldown (400ms) rejects rapid follow-up before 920ms
    const tooSoon = engine.processRawSample({
      timestampMs: 850,
      accelIncludingGravity: { x: 4, y: 11, z: 3 },
      rotationRateDegPerSec: { alpha: -180, beta: -165, gamma: 10 },
      orientationDeg: { alpha: 100, beta: 25, gamma: 0 },
      holdButton: false,
    });
    expect(tooSoon.action).toBeNull();

    // Diagonal down-right swing once cooldown expires
    const diagSlash = engine.processRawSample({
      timestampMs: 960,
      accelIncludingGravity: { x: 4, y: 11, z: 3 },
      rotationRateDegPerSec: { alpha: -180, beta: -165, gamma: 10 },
      orientationDeg: { alpha: 100, beta: 25, gamma: 0 },
      holdButton: false,
    });
    expect(diagSlash.action?.kind).toBe('slash');
    expect(diagSlash.action?.slashDir).toBe('diag_dr');
    expect(diagSlash.action?.slashAngleRad).toBeGreaterThan(2.0);
  });

  it('rejects non-forward false positives (roll, aiming, windup, sideways shake) and triggers forward thrust', () => {
    const engine = new ChambaraDuelEngine();
    // Reference facing TV (alpha=100, beta=0, gamma=0)
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 0 },
      holdButton: false,
    });

    // 1. Pure wrist roll with gravity only -> NO slash
    const rollOnly = engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 280 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 25 },
      holdButton: false,
    });
    expect(rollOnly.action).toBeNull();

    // 2. Slow aiming motion -> NO slash
    const slowAim = engine.processRawSample({
      timestampMs: 200,
      accelIncludingGravity: { x: 0, y: 0.8, z: 9.81 },
      rotationRateDegPerSec: { alpha: 90, beta: -80, gamma: 10 },
      orientationDeg: { alpha: 95, beta: 5, gamma: 0 },
      holdButton: false,
    });
    expect(slowAim.action).toBeNull();

    // 3. Backward pull / upward windup (negative forward accel) -> NO slash
    const windup = engine.processRawSample({
      timestampMs: 300,
      accelIncludingGravity: { x: 0, y: -5.5, z: 9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 260, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(windup.action).toBeNull();

    // 4. Sideways shake with zero forward projection -> NO slash
    const sideways = engine.processRawSample({
      timestampMs: 400,
      accelIncludingGravity: { x: 12.0, y: 0, z: 9.81 },
      rotationRateDegPerSec: { alpha: 260, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(sideways.action).toBeNull();

    // 5. Strong forward lunge -> thrust!
    const thrust = engine.processRawSample({
      timestampMs: 600,
      accelIncludingGravity: { x: 0, y: 10.5, z: 9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(thrust.action?.kind).toBe('slash');
    expect(thrust.action?.slashDir).toBe('thrust');
  });

  it('produces identical forward slashes on iOS Safari (w3c) and Android Chrome (chromium-xyz)', () => {
    const ios = new ChambaraDuelEngine({ platform: 'ios', rotationRateOrder: 'w3c' });
    const android = new ChambaraDuelEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz' });

    ios.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 0, z: -9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });
    android.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });

    const iosOut = ios.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: 0, y: -12, z: -4 },
      rotationRateDegPerSec: { alpha: 20, beta: -240, gamma: 15 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });
    const androidOut = android.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: 0, y: 12, z: 4 },
      // Chromium Android: alpha=X(pitch), beta=Y(roll), gamma=Z(yaw)
      rotationRateDegPerSec: { alpha: -240, beta: 15, gamma: 20 },
      orientationDeg: { alpha: 100, beta: 10, gamma: 0 },
      holdButton: false,
    });

    expect(iosOut.action?.kind).toBe('slash');
    expect(androidOut.action?.kind).toBe('slash');
    expect(iosOut.action?.slashDir).toBe('down');
    expect(androidOut.action?.slashDir).toBe('down');
    expect(iosOut.action?.power).toBeCloseTo(androidOut.action!.power!, 3);
  });
});

describe('BaseballBatEngine', () => {
  it('detects crisp horizontal bat swings and respects cooldown', () => {
    const engine = new BaseballBatEngine();
    const out = engine.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: 4, y: 10, z: 3 },
      rotationRateDegPerSec: { alpha: 260, beta: 30, gamma: 20 },
      orientationDeg: { alpha: 0, beta: 30, gamma: 0 },
      holdButton: false,
    });
    expect(out.swing).not.toBeNull();
    expect(out.swing!.power).toBeGreaterThan(0.6);

    // Cooldown rejects immediate duplicate sample
    const dup = engine.processRawSample({
      timestampMs: 650,
      accelIncludingGravity: { x: 4, y: 10, z: 3 },
      rotationRateDegPerSec: { alpha: 280, beta: 20, gamma: 10 },
      orientationDeg: { alpha: 0, beta: 30, gamma: 0 },
      holdButton: false,
    });
    expect(dup.swing).toBeNull();
  });
});

describe('CurlingSlideEngine', () => {
  it('emits stone slide throw on forward push release and live sweep intensity during scrub shakes', () => {
    const engine = new CurlingSlideEngine();
    engine.setAimAngle(0.05);
    engine.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 15 },
      holdButton: true,
    });
    engine.processRawSample({
      timestampMs: 120,
      accelIncludingGravity: { x: 0, y: 12, z: 7 },
      rotationRateDegPerSec: { alpha: 90, beta: 40, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 25, gamma: 15 },
      holdButton: true,
    });
    const rel = engine.processRawSample({
      timestampMs: 180,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 25, gamma: 15 },
      holdButton: false,
    });
    expect(rel.throwPayload).not.toBeNull();
    expect(rel.throwPayload!.power).toBeGreaterThan(0.45);

    const sweep = engine.processRawSample(
      {
        timestampMs: 300,
        accelIncludingGravity: { x: 9.5, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 180, beta: 10, gamma: 150 },
        orientationDeg: { alpha: 100, beta: 20, gamma: 20 },
        holdButton: false,
      },
      true,
    );
    expect(sweep.sweepIntensity).toBeGreaterThan(0.6);
  });
});

describe('FrisbeeThrowEngine', () => {
  it('captures wrist bank tilt and emits backhand frisbee throw on flick release', () => {
    const engine = new FrisbeeThrowEngine();
    engine.setAimAngle(-0.1);
    engine.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 25 },
      holdButton: false,
    });
    engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 25 },
      holdButton: true,
    });
    engine.processRawSample({
      timestampMs: 160,
      accelIncludingGravity: { x: 6, y: 12, z: 5 },
      rotationRateDegPerSec: { alpha: 220, beta: 40, gamma: 30 },
      orientationDeg: { alpha: 120, beta: 25, gamma: 25 },
      holdButton: true,
    });
    const rel = engine.processRawSample({
      timestampMs: 210,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 125, beta: 25, gamma: 25 },
      holdButton: false,
    });
    expect(rel.throwPayload).not.toBeNull();
    expect(rel.throwPayload!.tiltRad).toBeGreaterThan(0.2);
    expect(rel.throwPayload!.power).toBeGreaterThan(0.6);
  });
});

describe('BoxingPunchEngine', () => {
  it('toggles guard on hold and detects punch flicks with cooldown', () => {
    const engine = new BoxingPunchEngine();
    const gOn = engine.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 0 },
      holdButton: true,
    });
    expect(gOn.action?.kind).toBe('guard');
    expect(gOn.action?.guardActive).toBe(true);

    engine.processRawSample({
      timestampMs: 120,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 0 },
      holdButton: false,
    });

    const up = engine.processRawSample({
      timestampMs: 420,
      accelIncludingGravity: { x: 2, y: 15, z: 4 },
      rotationRateDegPerSec: { alpha: 30, beta: 210, gamma: 10 },
      orientationDeg: { alpha: 0, beta: 60, gamma: 0 },
      holdButton: false,
    });
    expect(up.action?.kind).toBe('uppercut');
    expect(up.action?.power).toBeGreaterThan(0.5);
  });

  it('emits tilt-to-slip dodge_left and dodge_right with hysteresis re-arm', () => {
    const engine = new BoxingPunchEngine();
    const tiltL = engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: -4.5, y: 8.5, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: -38 },
      holdButton: false,
    });
    expect(tiltL.action?.kind).toBe('dodge_left');

    // Holding tilt does not re-fire before returning near center
    const stillL = engine.processRawSample({
      timestampMs: 700,
      accelIncludingGravity: { x: -4.5, y: 8.5, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: -37 },
      holdButton: false,
    });
    expect(stillL.action).toBeNull();

    // Return near center to re-arm
    engine.processRawSample({
      timestampMs: 850,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 4 },
      holdButton: false,
    });

    const tiltR = engine.processRawSample({
      timestampMs: 1000,
      accelIncludingGravity: { x: 4.5, y: 8.5, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 38 },
      holdButton: false,
    });
    expect(tiltR.action?.kind).toBe('dodge_right');
  });

  it('rejects gentle wrist wiggles and recoil follow-through without settling', () => {
    const engine = new BoxingPunchEngine();
    // Gentle wrist movement / roll must never trigger a punch
    const wiggle = engine.processRawSample({
      timestampMs: 200,
      accelIncludingGravity: { x: 1.5, y: 11.2, z: 0 },
      rotationRateDegPerSec: { alpha: 110, beta: 100, gamma: 180 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 10 },
      holdButton: false,
    });
    expect(wiggle.action).toBeNull();

    // Real punch fires cleanly
    const punch = engine.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: 2, y: 15.5, z: 4 },
      rotationRateDegPerSec: { alpha: 185, beta: 40, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 0 },
      holdButton: false,
    });
    expect(punch.action?.kind).toBe('hook_right');

    // Immediate recoil after 450ms WITHOUT returning near rest must NOT re-fire!
    const recoil = engine.processRawSample({
      timestampMs: 960,
      accelIncludingGravity: { x: 2, y: 15.5, z: 4 },
      rotationRateDegPerSec: { alpha: 185, beta: 40, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 0 },
      holdButton: false,
    });
    expect(recoil.action).toBeNull();

    // Once phone settles near rest, next punch is allowed
    engine.processRawSample({
      timestampMs: 1100,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 10, beta: 10, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 45, gamma: 0 },
      holdButton: false,
    });
    const next = engine.processRawSample({
      timestampMs: 1250,
      accelIncludingGravity: { x: 2, y: 15.5, z: 4 },
      rotationRateDegPerSec: { alpha: 20, beta: 210, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 55, gamma: 0 },
      holdButton: false,
    });
    expect(next.action?.kind).toBe('uppercut');
  });
});

describe('PingPongPaddleEngine', () => {
  it('detects forehand/backhand paddle swings and extracts aim placement & spin', () => {
    const engine = new PingPongPaddleEngine();
    const out = engine.processRawSample({
      timestampMs: 400,
      accelIncludingGravity: { x: 4, y: 11, z: 3 },
      rotationRateDegPerSec: { alpha: -180, beta: 30, gamma: 95 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 10 },
      holdButton: false,
    });
    expect(out.stroke).not.toBeNull();
    expect(out.stroke!.aimX).toBeGreaterThan(0.3);
    expect(out.stroke!.spin).toBeGreaterThan(0.2);
    expect(out.stroke!.powerModifier).toBe(false);
  });

  it('tracks live 3D paddle pose, mirrors forehand/backhand for left-handed players, and flags powerModifier', () => {
    const right = new PingPongPaddleEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz', handedness: 'right' });
    const left = new PingPongPaddleEngine({ platform: 'ios', rotationRateOrder: 'w3c', handedness: 'left' });

    // Seed center reference
    right.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    left.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });

    // Move paddle right (+X): forehand for right-handed, backhand for left-handed!
    let rPose = right.processRawSample({
      timestampMs: 32,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 82, beta: 26, gamma: 18 },
      holdButton: true,
    });
    let lPose = left.processRawSample({
      timestampMs: 32,
      accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 82, beta: 26, gamma: 18 },
      holdButton: true,
    });
    for (let i = 2; i <= 8; i++) {
      rPose = right.processRawSample({
        timestampMs: i * 32,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 82, beta: 26, gamma: 18 },
        holdButton: true,
      });
      lPose = left.processRawSample({
        timestampMs: i * 32,
        accelIncludingGravity: { x: 0, y: -9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 82, beta: 26, gamma: 18 },
        holdButton: true,
      });
    }
    expect(rPose.paddleX).toBeGreaterThan(0.4);
    expect(rPose.strokeSide).toBe('forehand');
    expect(lPose.strokeSide).toBe('backhand');
    expect(rPose.powerHeld).toBe(true);
    expect(rPose.paddleRoll).toBeGreaterThan(0.15);

    // Swing while holding -> powerModifier: true
    const rSwing = right.processRawSample({
      timestampMs: 400,
      accelIncludingGravity: { x: 3, y: 12, z: 3 },
      rotationRateDegPerSec: { alpha: 20, beta: 60, gamma: -180 },
      orientationDeg: { alpha: 82, beta: 26, gamma: 18 },
      holdButton: true,
    });
    expect(rSwing.stroke).not.toBeNull();
    expect(rSwing.stroke!.powerModifier).toBe(true);
    expect(rSwing.stroke!.handedness).toBe('right');
    expect(rSwing.stroke!.paddleX).toBeGreaterThan(0.3);
  });
});

describe('AirHockeyMalletEngine', () => {
  it('tracks clamped manual 2D positions and centers cleanly', () => {
    const engine = new AirHockeyMalletEngine();
    const out = engine.setManualPosition(1.4, -0.5);
    expect(out.normX).toBe(1);
    expect(out.normY).toBe(-0.5);
    engine.recenter();
    expect(engine.getPosition()).toEqual({ normX: 0, normY: 0 });
  });

  it('maps gentle wrist tilt orientation onto mallet table coordinates', () => {
    const engine = new AirHockeyMalletEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    let pos = engine.getPosition();
    for (let i = 1; i <= 10; i++) {
      pos = engine.processRawSample({
        timestampMs: i * 16,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 88, beta: 30, gamma: 0 },
        holdButton: false,
      });
    }
    expect(pos.normX).toBeGreaterThan(0.15);
    expect(pos.normY).toBeGreaterThan(0.15);
  });
});

describe('TennisSwingEngine', () => {
  it('detects forehand, backhand, lob, and smash strokes with cooldown', () => {
    const engine = new TennisSwingEngine({ platform: 'android', rotationRateOrder: 'chromium-xyz' });
    const baseAccel = { x: 0, y: 9.81, z: 0 };
    const baseOrient = { alpha: 100, beta: 20, gamma: 0 };
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: baseAccel,
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: baseOrient,
      holdButton: false,
    });

    // Forehand (positive yaw rate -> gamma on w3c)
    const fh = engine.processRawSample({
      timestampMs: 400,
      accelIncludingGravity: { x: 2, y: 12, z: 4 },
      rotationRateDegPerSec: { alpha: 20, beta: 40, gamma: 210 },
      orientationDeg: baseOrient,
      holdButton: false,
    });
    expect(fh.swing?.shotType).toBe('forehand');

    // Immediate sample inside cooldown ignored
    const cooled = engine.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: 2, y: 12, z: 4 },
      rotationRateDegPerSec: { alpha: 20, beta: 40, gamma: -220 },
      orientationDeg: baseOrient,
      holdButton: false,
    });
    expect(cooled.swing).toBeNull();

    // Lob (positive pitch rate -> alpha on w3c)
    const lob = engine.processRawSample({
      timestampMs: 850,
      accelIncludingGravity: { x: 0, y: 12, z: 2 },
      rotationRateDegPerSec: { alpha: 190, beta: 10, gamma: 20 },
      orientationDeg: baseOrient,
      holdButton: false,
    });
    expect(lob.swing?.shotType).toBe('lob');

    // Smash (negative pitch rate)
    const smash = engine.processRawSample({
      timestampMs: 1300,
      accelIncludingGravity: { x: 0, y: 16, z: 5 },
      rotationRateDegPerSec: { alpha: -210, beta: 10, gamma: 0 },
      orientationDeg: baseOrient,
      holdButton: true,
    });
    expect(smash.swing?.shotType).toBe('smash');
    expect(smash.swing!.power).toBeGreaterThanOrEqual(0.8);
  });
});

describe('ClayShootingEngine', () => {
  it('tracks clamped manual sky aim and recenters cleanly', () => {
    const engine = new ClayShootingEngine();
    const out = engine.setManualAim(-1.3, 0.65);
    expect(out.normX).toBe(-1);
    expect(out.normY).toBe(0.65);
    engine.recenter();
    expect(engine.getAim()).toEqual({ normX: 0, normY: 0 });
  });

  it('tracks wrist orientation smoothly onto sky reticle coordinates', () => {
    const engine = new ClayShootingEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 100, beta: 20, gamma: 0 },
      holdButton: false,
    });
    let aim = engine.getAim();
    for (let i = 1; i <= 12; i++) {
      aim = engine.processRawSample({
        timestampMs: i * 16,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 84, beta: 32, gamma: 0 },
        holdButton: false,
      });
    }
    expect(aim.normX).toBeGreaterThan(0.2);
    expect(aim.normY).toBeGreaterThan(0.2);
  });
});

describe('CornholeMotionEngine', () => {
  it('emits an underhand toss on swing release and ignores tiny taps', () => {
    const engine = new CornholeMotionEngine();
    // Tiny tap -> no toss
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 1, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 10, gamma: 0 },
      holdButton: true,
    });
    const tapOut = engine.processRawSample({
      timestampMs: 50,
      accelIncludingGravity: { x: 0, y: 1, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 10, gamma: 0 },
      holdButton: false,
    });
    expect(tapOut.toss).toBeNull();

    // Real underhand toss -> emits toss
    engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 6, z: 4 },
      rotationRateDegPerSec: { alpha: 0, beta: 190, gamma: 0 },
      holdButton: true,
    });
    const rel = engine.processRawSample({
      timestampMs: 260,
      accelIncludingGravity: { x: 0, y: 2, z: 2 },
      rotationRateDegPerSec: { alpha: 0, beta: 20, gamma: 0 },
      holdButton: false,
    });
    expect(rel.toss).not.toBeNull();
    expect(rel.toss!.power).toBeGreaterThan(0.35);
    expect(rel.toss!.loft).toBeGreaterThan(0.4);
  });
});

describe('DogfightMotionEngine', () => {
  it('maps phone tilt smoothly to roll/pitch and respects firing state', () => {
    const engine = new DogfightMotionEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.8, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 0 },
      holdButton: false,
    });
    let out = engine.getOutput();
    for (let i = 1; i <= 10; i++) {
      out = engine.processRawSample({
        timestampMs: i * 16,
        accelIncludingGravity: { x: 0, y: 9.8, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 0, beta: 38, gamma: 24 },
        holdButton: true,
      });
    }
    expect(out.roll).toBeGreaterThan(0.5);
    expect(out.pitch).toBeGreaterThan(0.5);
    expect(out.firing).toBe(true);
    engine.recenter();
    expect(engine.getOutput().roll).toBe(0);
    expect(engine.getOutput().pitch).toBe(0);
  });
});

describe('ChefFlipMotionEngine', () => {
  it('detects upward wrist flick with cooldown and tracks pan tilt', () => {
    const engine = new ChefFlipMotionEngine();
    const first = engine.processRawSample({
      timestampMs: 1000,
      accelIncludingGravity: { x: 0, y: 24, z: 0 },
      rotationRateDegPerSec: { alpha: 180, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(first.flip).not.toBeNull();
    expect(first.flip!.spinBoost).toBeGreaterThanOrEqual(2);

    // Immediate second sample within cooldown -> suppressed
    const cooled = engine.processRawSample({
      timestampMs: 1100,
      accelIncludingGravity: { x: 0, y: 26, z: 0 },
      rotationRateDegPerSec: { alpha: 200, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 0, gamma: 0 },
      holdButton: false,
    });
    expect(cooled.flip).toBeNull();
  });
});

describe('RaftingMotionEngine', () => {
  it('detects left/right paddle strokes with cooldown and tracks lean steering', () => {
    const engine = new RaftingMotionEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 0 },
      holdButton: false,
    });

    const leftOut = engine.processRawSample({
      timestampMs: 500,
      accelIncludingGravity: { x: -4, y: 18, z: 2 },
      rotationRateDegPerSec: { alpha: 0, beta: 140, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: -20 },
      holdButton: false,
    });
    expect(leftOut.stroke).not.toBeNull();
    expect(leftOut.stroke!.side).toBe('left');
    expect(leftOut.steer).toBeLessThan(0);

    // Within 220ms cooldown -> ignored
    const suppressed = engine.processRawSample({
      timestampMs: 600,
      accelIncludingGravity: { x: 4, y: 19, z: 2 },
      rotationRateDegPerSec: { alpha: 0, beta: -140, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 20 },
      holdButton: false,
    });
    expect(suppressed.stroke).toBeNull();

    // After cooldown -> right stroke detected
    const rightOut = engine.processRawSample({
      timestampMs: 800,
      accelIncludingGravity: { x: 4, y: 19, z: 2 },
      rotationRateDegPerSec: { alpha: 0, beta: -140, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 22 },
      holdButton: false,
    });
    expect(rightOut.stroke).not.toBeNull();
    expect(rightOut.stroke!.side).toBe('right');
  });
});

describe('SumoMotionEngine', () => {
  it('maps 2D phone tilt to movement and detects forward thrust shove with cooldown', () => {
    const engine = new SumoMotionEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 20, gamma: 0 },
      holdButton: false,
    });

    let out = engine.processRawSample({
      timestampMs: 100,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 38, gamma: 20 },
      holdButton: false,
    });
    for (let i = 0; i < 6; i++) {
      out = engine.processRawSample({
        timestampMs: 120 + i * 20,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 0, beta: 38, gamma: 20 },
        holdButton: false,
      });
    }
    expect(out.moveX).toBeGreaterThan(0.5);
    expect(out.moveZ).toBeGreaterThan(0.5);
    expect(out.shove).toBeNull();

    const shoved = engine.processRawSample({
      timestampMs: 1000,
      accelIncludingGravity: { x: 3, y: 20, z: 8 },
      rotationRateDegPerSec: { alpha: 240, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 38, gamma: 20 },
      holdButton: false,
    });
    expect(shoved.shove).not.toBeNull();
    expect(shoved.shove!.power).toBeGreaterThanOrEqual(0.55);

    const cooled = engine.processRawSample({
      timestampMs: 1200,
      accelIncludingGravity: { x: 3, y: 22, z: 8 },
      rotationRateDegPerSec: { alpha: 260, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 38, gamma: 20 },
      holdButton: false,
    });
    expect(cooled.shove).toBeNull();

    // Neutral touch shove sends (0, 0) so game-core can auto-aim toward the nearest rival
    engine.recenter();
    const neutralTouch = engine.createTouchShove();
    expect(neutralTouch.dirX).toBe(0);
    expect(neutralTouch.dirZ).toBe(0);
  });
});

describe('JetSkiMotionEngine', () => {
  it('maps handlebar tilt to carving steer and detects upward crest jump with cooldown', () => {
    const engine = new JetSkiMotionEngine();
    engine.processRawSample({
      timestampMs: 0,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 25, gamma: 0 },
      holdButton: false,
    });
    let out = engine.processRawSample({
      timestampMs: 20,
      accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
      rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 25, gamma: -26 },
      holdButton: false,
    });
    for (let i = 0; i < 6; i++) {
      out = engine.processRawSample({
        timestampMs: 40 + i * 16,
        accelIncludingGravity: { x: 0, y: 9.81, z: 0 },
        rotationRateDegPerSec: { alpha: 0, beta: 0, gamma: 0 },
        orientationDeg: { alpha: 0, beta: 25, gamma: -26 },
        holdButton: false,
      });
    }
    expect(out.steer).toBeLessThan(-0.6);

    const jumpOut = engine.processRawSample({
      timestampMs: 1000,
      accelIncludingGravity: { x: 0, y: 23, z: 0 },
      rotationRateDegPerSec: { alpha: 230, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 25, gamma: 0 },
      holdButton: false,
    });
    expect(jumpOut.action).not.toBeNull();
    expect(jumpOut.action!.kind).toBe('jump');

    const cooled = engine.processRawSample({
      timestampMs: 1150,
      accelIncludingGravity: { x: 0, y: 24, z: 0 },
      rotationRateDegPerSec: { alpha: 240, beta: 0, gamma: 0 },
      orientationDeg: { alpha: 0, beta: 25, gamma: 0 },
      holdButton: false,
    });
    expect(cooled.action).toBeNull();
  });
});
