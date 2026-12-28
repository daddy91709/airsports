import {
  type ControllerPhase,
  type TennisShotType,
  type TennisSwingPayload,
  clamp,
} from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface TennisSwingEngineConfig {
  platform?: MotionPlatform;
  rotationRateOrder?: RotationRateOrder;
}

export interface TennisMotionOutput {
  phase: ControllerPhase;
  moveX: number; // -1..+1 lateral court lean
  swing: TennisSwingPayload | null;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const COOLDOWN_MS = 280;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Full-swing Tennis 2v2 motion engine:
 * - Cross-platform iOS Safari & Android Chrome IMU normalization
 * - Continuous lateral lean (`moveX`)
 * - Detects Forehand, Backhand, high arcing Lob, and overhead Smash strokes!
 */
export class TennisSwingEngine {
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder: RotationRateOrder;
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private moveX = 0;
  private lastSwingMs = -1000;

  constructor(config?: TennisSwingEngineConfig) {
    this.platform = config?.platform ?? 'generic';
    this.rotationRateOrder = config?.rotationRateOrder ?? 'w3c';
  }

  public recenter(): void {
    this.refHeadingRad = this.lastHeadingRad;
    this.moveX = 0;
  }

  public reset(): void {
    this.lastSwingMs = -1000;
    this.recenter();
  }

  public processRawSample(sample: RawImuSample): TennisMotionOutput {
    const norm = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    const pitchRateDeg = norm.gyroRad.x * RAD_TO_DEG;
    const rollRateDeg = norm.gyroRad.y * RAD_TO_DEG;
    const yawRateDeg = norm.gyroRad.z * RAD_TO_DEG;

    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        const deltaH = wrapAngle(h - this.refHeadingRad);
        const rawX = clamp(-deltaH / 0.52, -1, 1);
        this.moveX += 0.36 * (rawX - this.moveX);
      }
    }

    const gyroMag = Math.hypot(pitchRateDeg, rollRateDeg, yawRateDeg);
    const dynAccel = Math.abs(Math.hypot(norm.accel.x, norm.accel.y, norm.accel.z) - 9.81);

    let swing: TennisSwingPayload | null = null;
    if (
      sample.timestampMs - this.lastSwingMs >= COOLDOWN_MS &&
      (gyroMag >= 145 || dynAccel >= 7.0)
    ) {
      this.lastSwingMs = sample.timestampMs;
      let shotType: TennisShotType;
      if (pitchRateDeg > 130 && Math.abs(yawRateDeg) < 160) {
        shotType = 'lob';
      } else if (pitchRateDeg < -130 || (sample.holdButton && gyroMag >= 190)) {
        shotType = 'smash';
      } else if (yawRateDeg >= 0) {
        shotType = 'forehand';
      } else {
        shotType = 'backhand';
      }

      const aimX = clamp(-yawRateDeg / 260 + this.moveX * 0.35, -1, 1);
      const power = clamp(
        (shotType === 'smash' ? 0.85 : shotType === 'lob' ? 0.52 : 0.62) +
          (gyroMag / 420) * 0.28,
        0.45,
        1.0,
      );
      const spin = clamp(rollRateDeg / 240, -1, 1);

      swing = {
        aimX: Number(aimX.toFixed(3)),
        power: Number(power.toFixed(3)),
        shotType,
        spin: Number(spin.toFixed(2)),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return {
      phase: swing ? 'released' : sample.holdButton ? 'downswing' : 'aiming',
      moveX: Number(this.moveX.toFixed(3)),
      swing,
    };
  }
}
