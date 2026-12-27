import type { BowlReleasePayload } from '@airsports/protocol';
import { HoldToBowlEngine } from './hold-to-bowl.js';
import type {
  MotionEngineOutput,
  MotionPlatform,
  RawImuSample,
  RotationRateOrder,
} from './types.js';

export interface ReplaySummary {
  outputs: MotionEngineOutput[];
  releases: BowlReleasePayload[];
  fumbleCount: number;
  calibrated: boolean;
}

/**
 * Deterministic replay harness running recorded/synthetic IMU traces through HoldToBowlEngine.
 */
export function replayImuTrace(
  samples: RawImuSample[],
  platform: MotionPlatform = 'android',
  rotationRateOrder?: RotationRateOrder,
): ReplaySummary {
  const engine = new HoldToBowlEngine({ platform, rotationRateOrder });
  engine.startCalibration();

  const outputs: MotionEngineOutput[] = [];
  const releases: BowlReleasePayload[] = [];
  let fumbleCount = 0;

  for (const sample of samples) {
    const out = engine.processRawSample(sample);
    outputs.push(out);
    if (out.release) releases.push(out.release);
    if (out.fumbled) fumbleCount++;
  }

  return {
    outputs,
    releases,
    fumbleCount,
    calibrated: engine.isCalibrated(),
  };
}

export interface SyntheticThrowSpec {
  platform?: MotionPlatform;
  rotationRateOrder?: RotationRateOrder;
  sampleRateHz?: number;
  gyroBiasDeg?: { alpha: number; beta: number; gamma: number };
  /** Peak forward swing speed in deg/s around X (pitch). */
  forwardPeakDegPerSec: number;
  /** Peak dynamic forward accel (m/s^2). */
  forwardAccelPeak: number;
  /** Wrist roll rate (deg/s around Y) during downswing; negative = right-hander hook. */
  wristTwistDegPerSec?: number;
  /** Yaw turn (deg/s around Z) during aiming before backswing. */
  aimYawRateDegPerSec?: number;
  /** Release during aiming without swinging (fumble test). */
  fumbleOnly?: boolean;
}

/**
 * Generates realistic synthetic DeviceMotionEvent sequences (60Hz) including:
 * 1) 700ms stationary calibration window with configurable gyro bias
 * 2) 300ms aiming phase with hold button pressed
 * 3) Optional backswing (400ms) + downswing (320ms) + release + follow-through
 */
export function generateSyntheticBowlingTrace(spec: SyntheticThrowSpec): RawImuSample[] {
  const platform = spec.platform ?? 'android';
  const order = spec.rotationRateOrder ?? (platform === 'android' ? 'chromium-xyz' : 'w3c');
  const accelSign = platform === 'ios' ? -1 : 1;
  const hz = spec.sampleRateHz ?? 60;
  const dtMs = 1000 / hz;
  const bias = spec.gyroBiasDeg ?? { alpha: 1.4, beta: -0.9, gamma: 0.7 };

  const samples: RawImuSample[] = [];
  let t = 0;

  const pushSample = (
    ax: number,
    ay: number,
    az: number,
    pitchDeg: number,
    rollDeg: number,
    yawDeg: number,
    holdButton: boolean,
  ) => {
    const rotationRateDegPerSec =
      order === 'chromium-xyz'
        ? {
            alpha: pitchDeg + bias.alpha,
            beta: rollDeg + bias.beta,
            gamma: yawDeg + bias.gamma,
          }
        : {
            beta: pitchDeg + bias.beta,
            gamma: rollDeg + bias.gamma,
            alpha: yawDeg + bias.alpha,
          };

    samples.push({
      timestampMs: t,
      accelIncludingGravity: {
        x: ax * accelSign,
        y: ay * accelSign,
        z: az * accelSign,
      },
      rotationRateDegPerSec,
      holdButton,
    });
    t += dtMs;
  };

  // Phase 1: 720ms stationary calibration (phone held comfortably upright/tilted)
  const calSteps = Math.round(0.72 * hz);
  for (let i = 0; i < calSteps; i++) {
    pushSample(0, 7.6, 6.2, 0, 0, 0, false);
  }

  // Phase 2: 320ms aiming with button held
  const aimSteps = Math.round(0.32 * hz);
  for (let i = 0; i < aimSteps; i++) {
    pushSample(0, 7.6, 6.2, 0, 0, spec.aimYawRateDegPerSec ?? 0, true);
  }

  if (spec.fumbleOnly) {
    // Release thumb without swinging -> should trigger anti-fumble, zero releases
    for (let i = 0; i < 15; i++) {
      pushSample(0, 7.6, 6.2, 0, 0, 0, false);
    }
    return samples;
  }

  // Phase 3: 400ms backswing (negative beta angular velocity)
  const backSteps = Math.round(0.4 * hz);
  for (let i = 0; i < backSteps; i++) {
    const u = Math.sin((Math.PI * i) / backSteps);
    pushSample(0, 7.2, 6.6 + u * 1.4, -210 * u, 0, 0, true);
  }

  // Phase 4: 320ms downswing (strong positive beta + dynamic accel + wrist twist)
  const downSteps = Math.round(0.32 * hz);
  for (let i = 0; i < downSteps; i++) {
    const u = Math.sin((Math.PI * i) / downSteps);
    const accelBoost = spec.forwardAccelPeak * u;
    const twist = (spec.wristTwistDegPerSec ?? 0) * u;
    pushSample(0, 7.6 + accelBoost * 0.55, 6.2 + accelBoost * 0.85, spec.forwardPeakDegPerSec * u, twist, 0, true);
  }

  // Phase 5: Button released at follow-through + 300ms settling
  const postSteps = Math.round(0.3 * hz);
  for (let i = 0; i < postSteps; i++) {
    pushSample(0, 8.2, 5.5, 25 * Math.exp(-i / 5), 0, 0, false);
  }

  return samples;
}
