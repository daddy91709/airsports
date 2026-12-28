import { type ControllerPhase, type PingPongStrokePayload, clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface PingPongMotionOutput {
  phase: ControllerPhase;
  stroke: PingPongStrokePayload | null;
}

const STROKE_COOLDOWN_MS = 260;

/**
 * Forehand / backhand table tennis paddle swing detector.
 */
export class PingPongPaddleEngine {
  private lastStrokeMs = -1000;

  public reset(): void {
    this.lastStrokeMs = -1000;
  }

  public processRawSample(sample: RawImuSample): PingPongMotionOutput {
    const { alpha, beta, gamma } = sample.rotationRateDegPerSec;
    const gyroMag = Math.hypot(alpha, beta, gamma);
    const dynAccel = Math.abs(
      Math.hypot(
        sample.accelIncludingGravity.x,
        sample.accelIncludingGravity.y,
        sample.accelIncludingGravity.z,
      ) - 9.81,
    );

    if (sample.timestampMs - this.lastStrokeMs >= STROKE_COOLDOWN_MS && (gyroMag >= 135 || dynAccel >= 6.8)) {
      this.lastStrokeMs = sample.timestampMs;
      const aimX = clamp(-alpha / 280, -0.9, 0.9);
      const power = clamp(0.45 + (gyroMag / 340) * 0.4 + (dynAccel / 16) * 0.2, 0.45, 1.0);
      const spin = clamp(gamma / 220, -1, 1);
      return {
        phase: 'released',
        stroke: {
          aimX: Number(aimX.toFixed(3)),
          power: Number(power.toFixed(3)),
          spin: Number(spin.toFixed(2)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        },
      };
    }

    return { phase: 'aiming', stroke: null };
  }
}
