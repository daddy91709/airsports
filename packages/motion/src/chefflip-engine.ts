import { type ChefFlipActionPayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface ChefFlipMotionOutput {
  /** Normalized pan tilt X (-1..1, roll left/right). */
  tiltX: number;
  /** Normalized pan tilt Y (-1..1, pitch forward/back). */
  tiltY: number;
  flip: ChefFlipActionPayload | null;
}

/**
 * Frying-pan wrist-flick + directional balance motion engine for Chef Flip.
 * Detects crisp upward flicks to launch food (1x/2x/3x spin + live direction) with 650ms anti-spam cooldown.
 */
export class ChefFlipMotionEngine {
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder?: RotationRateOrder;
  private tiltX = 0;
  private tiltY = 0;
  private baseBeta: number | null = null;
  private baseGamma: number | null = null;
  private lastFlipMs = -9999;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.platform = opts?.platform ?? 'generic';
    this.rotationRateOrder = opts?.rotationRateOrder;
  }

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

  public createTouchFlip(
    power = 0.68,
    spinBoost = 1,
    dirX = this.tiltX,
    dirY = this.tiltY,
  ): ChefFlipActionPayload {
    return {
      power: clamp(power, 0.35, 1.0),
      spinBoost: clamp(Math.round(spinBoost), 1, 3),
      dirX: clamp(dirX, -1, 1),
      dirY: clamp(dirY, -1, 1),
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
  }

  public processRawSample(sample: RawImuSample): ChefFlipMotionOutput {
    const n = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    if (sample.orientationDeg) {
      const beta = sample.orientationDeg.beta;
      const gamma = sample.orientationDeg.gamma;
      if (this.baseBeta === null) this.baseBeta = beta;
      if (this.baseGamma === null) this.baseGamma = gamma;

      let dGamma = gamma - this.baseGamma;
      if (dGamma > 180) dGamma -= 360;
      if (dGamma < -180) dGamma += 360;
      const dBeta = beta - this.baseBeta;

      const rawX = Math.abs(dGamma) < 3 ? 0 : clamp(dGamma / 28, -1, 1);
      const rawY = Math.abs(dBeta) < 3 ? 0 : clamp(dBeta / 28, -1, 1);
      this.tiltX += (rawX - this.tiltX) * 0.4;
      this.tiltY += (rawY - this.tiltY) * 0.4;
    }

    const absAccel = Math.abs(n.accel.y) - 9.2;
    const absZ = Math.abs(n.accel.z) - 8.5;
    const upFlick = Math.max(absAccel, absZ, Math.abs(n.gyroRad.x) * 1.45);
    let flip: ChefFlipActionPayload | null = null;
    if (upFlick >= 7.2 && sample.timestampMs - this.lastFlipMs >= 650) {
      this.lastFlipMs = sample.timestampMs;
      const pNorm = clamp((upFlick - 6.8) / 14.0, 0, 1);
      const power = clamp(0.38 + pNorm * 0.62, 0.38, 1.0);
      const spinBoost = power >= 0.85 ? 3 : power >= 0.65 ? 2 : 1;
      flip = {
        power,
        spinBoost,
        dirX: clamp(this.tiltX * 1.15, -1, 1),
        dirY: clamp(this.tiltY * 1.15, -1, 1),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return { tiltX: this.tiltX, tiltY: this.tiltY, flip };
  }
}
