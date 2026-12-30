import { type ChefFlipActionPayload, clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface ChefFlipMotionOutput {
  /** Normalized pan tilt X (-1..1, roll left/right). */
  tiltX: number;
  /** Normalized pan tilt Y (-1..1, pitch forward/back). */
  tiltY: number;
  flip: ChefFlipActionPayload | null;
}

/**
 * Frying-pan wrist-flick + level-balance motion engine for Chef Flip.
 * Detects crisp upward flicks to launch food (1x/2x/3x spin) while continuously tracking pan tilt.
 */
export class ChefFlipMotionEngine {
  private tiltX = 0;
  private tiltY = 0;
  private baseBeta: number | null = null;
  private baseGamma: number | null = null;
  private lastFlipMs = -9999;

  public recenter(): void {
    this.tiltX = 0;
    this.tiltY = 0;
    this.baseBeta = null;
    this.baseGamma = null;
  }

  public setManualTilt(tiltX: number, tiltY: number): void {
    this.tiltX = clamp(tiltX, -1, 1);
    this.tiltY = clamp(tiltY, -1, 1);
  }

  public getTilt(): { tiltX: number; tiltY: number } {
    return { tiltX: this.tiltX, tiltY: this.tiltY };
  }

  public createTouchFlip(power = 0.68, spinBoost = 1): ChefFlipActionPayload {
    return {
      power: clamp(power, 0.35, 1.0),
      spinBoost: clamp(Math.round(spinBoost), 1, 3),
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
  }

  public processRawSample(sample: RawImuSample): ChefFlipMotionOutput {
    if (sample.orientationDeg) {
      const beta = sample.orientationDeg.beta;
      const gamma = sample.orientationDeg.gamma;
      if (this.baseBeta === null) this.baseBeta = beta;
      if (this.baseGamma === null) this.baseGamma = gamma;

      let dGamma = gamma - this.baseGamma;
      if (dGamma > 180) dGamma -= 360;
      if (dGamma < -180) dGamma += 360;
      const dBeta = beta - this.baseBeta;

      const rawX = Math.abs(dGamma) < 3 ? 0 : clamp(dGamma / 32, -1, 1);
      const rawY = Math.abs(dBeta) < 3 ? 0 : clamp(dBeta / 32, -1, 1);
      this.tiltX += (rawX - this.tiltX) * 0.4;
      this.tiltY += (rawY - this.tiltY) * 0.4;
    }

    const accel = sample.accelIncludingGravity;
    const upFlick = Math.max(accel.y - 9.2, accel.z - 8.5, Math.abs(sample.rotationRateDegPerSec.alpha) / 40);
    let flip: ChefFlipActionPayload | null = null;
    if (upFlick >= 6.8 && sample.timestampMs - this.lastFlipMs >= 320) {
      this.lastFlipMs = sample.timestampMs;
      const pNorm = clamp((upFlick - 6.0) / 14.0, 0, 1);
      const power = clamp(0.45 + pNorm * 0.55, 0.45, 1.0);
      const spinBoost = power >= 0.84 ? 3 : power >= 0.64 ? 2 : 1;
      flip = {
        power,
        spinBoost,
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return { tiltX: this.tiltX, tiltY: this.tiltY, flip };
  }
}
