import { type BaseballSwingPayload, type ControllerPhase, clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface BaseballMotionOutput {
  phase: ControllerPhase;
  swingPowerPreview: number;
  swing: BaseballSwingPayload | null;
}

const SWING_COOLDOWN_MS = 420;

/**
 * Home Run Derby bat swing detector:
 * Detects a crisp horizontal bat swing from smartphone gyro yaw/roll + linear accel
 * and emits a `BaseballSwingPayload` with swing speed and launch elevation bias.
 */
export class BaseballBatEngine {
  private lastSwingMs = -1000;

  public reset(): void {
    this.lastSwingMs = -1000;
  }

  public processRawSample(sample: RawImuSample): BaseballMotionOutput {
    const { alpha, beta, gamma } = sample.rotationRateDegPerSec;
    const gyroMag = Math.hypot(alpha, beta, gamma);
    const dynAccel = Math.abs(
      Math.hypot(
        sample.accelIncludingGravity.x,
        sample.accelIncludingGravity.y,
        sample.accelIncludingGravity.z,
      ) - 9.81,
    );

    const ready = sample.timestampMs - this.lastSwingMs >= SWING_COOLDOWN_MS;
    if (ready && (gyroMag >= 150 || dynAccel >= 8.2)) {
      this.lastSwingMs = sample.timestampMs;
      const power = clamp(0.45 + (gyroMag / 340) * 0.4 + (dynAccel / 18) * 0.2, 0.45, 1.0);
      const betaDeg = sample.orientationDeg?.beta ?? 25;
      const elevation = clamp((betaDeg - 20) / 45, -0.6, 0.8);
      return {
        phase: 'released',
        swingPowerPreview: power,
        swing: {
          power: Number(power.toFixed(3)),
          elevation: Number(elevation.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        },
      };
    }

    return {
      phase: sample.holdButton ? 'backswing' : 'aiming',
      swingPowerPreview: clamp(gyroMag / 260, 0, 1),
      swing: null,
    };
  }
}
