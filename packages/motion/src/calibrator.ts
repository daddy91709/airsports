import { clamp } from '@airsports/protocol';
import type { CalibrationData, NormalizedImuSample, Vec3 } from './types.js';

export const CALIBRATION_DURATION_MS = 600;
const MIN_CALIBRATION_SAMPLES = 10;

/**
 * Computes the horizontal pointing heading of the top edge of the phone from OS-fused
 * DeviceOrientationEvent angles `(alpha, beta)` in radians.
 *
 * Returns `null` near the ±90° vertical singularity (`|cos(beta)| <= 0.18`).
 * Automatically flips by π when `cos(beta) < 0` so past-vertical tilts never invert heading.
 */
export function computeTipHeadingRad(alpha: number, beta: number): number | null {
  const cb = Math.cos(beta);
  if (Math.abs(cb) <= 0.18) return null;
  return Math.atan2(Math.sin(alpha) * cb, Math.cos(alpha) * cb);
}

/**
 * Collects 0.6s of stationary IMU samples to estimate gyroscope bias and neutral gravity pose.
 */
export class MotionCalibrator {
  private active = false;
  private startMs: number | null = null;
  private samples: NormalizedImuSample[] = [];
  private result: CalibrationData | null = null;

  public start(): void {
    this.active = true;
    this.startMs = null;
    this.samples = [];
    this.result = null;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getResult(): CalibrationData | null {
    return this.result;
  }

  public getProgress(nowMs: number): number {
    if (!this.active) return this.result ? 1 : 0;
    if (this.startMs === null) return 0;
    return clamp((nowMs - this.startMs) / CALIBRATION_DURATION_MS, 0, 1);
  }

  /**
   * Feeds a normalized sample during calibration. Returns CalibrationData once 0.6s has elapsed.
   */
  public push(sample: NormalizedImuSample): CalibrationData | null {
    if (!this.active) return null;
    if (this.startMs === null) {
      this.startMs = sample.timestampMs;
    }
    this.samples.push(sample);

    const elapsed = sample.timestampMs - this.startMs;
    if (elapsed < CALIBRATION_DURATION_MS || this.samples.length < MIN_CALIBRATION_SAMPLES) {
      return null;
    }

    const n = this.samples.length;
    const sumGyro: Vec3 = { x: 0, y: 0, z: 0 };
    const sumAccel: Vec3 = { x: 0, y: 0, z: 0 };
    let headingSin = 0;
    let headingCos = 0;
    let headingCount = 0;
    let betaSin = 0;
    let betaCos = 0;
    let gammaSin = 0;
    let gammaCos = 0;
    let oriCount = 0;

    for (const s of this.samples) {
      sumGyro.x += s.gyroRad.x;
      sumGyro.y += s.gyroRad.y;
      sumGyro.z += s.gyroRad.z;
      sumAccel.x += s.accel.x;
      sumAccel.y += s.accel.y;
      sumAccel.z += s.accel.z;
      if (s.orientationRad) {
        const ori = s.orientationRad;
        betaSin += Math.sin(ori.beta);
        betaCos += Math.cos(ori.beta);
        gammaSin += Math.sin(ori.gamma);
        gammaCos += Math.cos(ori.gamma);
        oriCount++;
        const h = computeTipHeadingRad(ori.alpha, ori.beta);
        if (h !== null) {
          headingSin += Math.sin(h);
          headingCos += Math.cos(h);
          headingCount++;
        }
      }
    }

    const gyroBias: Vec3 = {
      x: sumGyro.x / n,
      y: sumGyro.y / n,
      z: sumGyro.z / n,
    };
    const restGravity: Vec3 = {
      x: sumAccel.x / n,
      y: sumAccel.y / n,
      z: sumAccel.z / n,
    };

    // Measure stability (RMS gyro deviation during calibration)
    let gyroVarSum = 0;
    for (const s of this.samples) {
      const dx = s.gyroRad.x - gyroBias.x;
      const dy = s.gyroRad.y - gyroBias.y;
      const dz = s.gyroRad.z - gyroBias.z;
      gyroVarSum += dx * dx + dy * dy + dz * dz;
    }
    const rmsGyro = Math.sqrt(gyroVarSum / n);
    const quality = clamp(1 - rmsGyro / 1.5, 0.1, 1);

    const restPitch =
      oriCount > 0
        ? Math.atan2(betaSin, betaCos)
        : Math.atan2(restGravity.y, Math.hypot(restGravity.x, restGravity.z) || 1e-6);
    const restRoll =
      oriCount > 0
        ? Math.atan2(gammaSin, gammaCos)
        : Math.atan2(-restGravity.x, restGravity.z || 1e-6);
    const restHeadingRad = headingCount > 0 ? Math.atan2(headingSin, headingCos) : null;

    this.result = {
      gyroBias,
      restGravity,
      restPitch,
      restRoll,
      restHeadingRad,
      quality,
      sampleCount: n,
    };
    this.active = false;
    return this.result;
  }
}
