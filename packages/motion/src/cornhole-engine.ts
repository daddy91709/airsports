import { type CornholeTossPayload, clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface CornholeMotionOutput {
  aimAngleRad: number;
  lateralOffset: number;
  powerPreview: number;
  holding: boolean;
  toss: CornholeTossPayload | null;
}

/**
 * Underhand pendulum toss motion engine for Cornhole.
 * Hold to lock horizontal aim, swing gently upward, and release to loft a beanbag.
 */
export class CornholeMotionEngine {
  private holding = false;
  private aimAngleRad = 0;
  private lateralOffset = 0;
  private peakForwardAccel = 0;
  private peakUpGyro = 0;
  private baseAlphaDeg: number | null = null;
  private swingProgress = 0;
  private holdStartedMs = 0;

  public recenter(): void {
    this.aimAngleRad = 0;
    this.lateralOffset = 0;
    this.baseAlphaDeg = null;
    this.swingProgress = 0;
  }

  public setManualAim(aimAngleRad: number, lateralOffset = 0): void {
    this.aimAngleRad = clamp(aimAngleRad, -0.36, 0.36);
    this.lateralOffset = clamp(lateralOffset, -0.35, 0.35);
  }

  public getAim(): { aimAngleRad: number; lateralOffset: number; powerPreview: number } {
    return {
      aimAngleRad: this.aimAngleRad,
      lateralOffset: this.lateralOffset,
      powerPreview: this.swingProgress,
    };
  }

  public createTouchToss(
    power: number,
    aimAngleRad = this.aimAngleRad,
    lateralOffset = this.lateralOffset,
    loft = 0.62,
  ): CornholeTossPayload {
    return {
      aimAngleRad: clamp(aimAngleRad, -0.36, 0.36),
      power: clamp(power, 0.25, 1.0),
      loft: clamp(loft, 0.25, 0.95),
      lateralOffset: clamp(lateralOffset, -0.35, 0.35),
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
  }

  public processRawSample(sample: RawImuSample): CornholeMotionOutput {
    const accel = sample.accelIncludingGravity;
    const forwardMag = Math.hypot(accel.y, accel.z);
    const upGyro = Math.abs(sample.rotationRateDegPerSec.beta);

    if (!sample.holdButton) {
      let toss: CornholeTossPayload | null = null;
      if (this.holding) {
        const heldMs = sample.timestampMs - this.holdStartedMs;
        if (heldMs >= 90 && (this.peakForwardAccel >= 3.2 || this.peakUpGyro >= 110)) {
          const aNorm = clamp((this.peakForwardAccel - 2.5) / 14, 0, 1);
          const gNorm = clamp((this.peakUpGyro - 80) / 360, 0, 1);
          const power = clamp(0.28 + Math.max(aNorm, gNorm) * 0.68, 0.28, 0.98);
          const loft = clamp(0.45 + gNorm * 0.38, 0.35, 0.92);
          toss = {
            aimAngleRad: this.aimAngleRad,
            power,
            loft,
            lateralOffset: this.lateralOffset,
            source: 'imu',
            clientTimestampMs: sample.timestampMs,
          };
        }
        this.holding = false;
        this.swingProgress = 0;
        this.peakForwardAccel = 0;
        this.peakUpGyro = 0;
      }

      if (sample.orientationDeg && Number.isFinite(sample.orientationDeg.alpha)) {
        const a = sample.orientationDeg.alpha;
        if (this.baseAlphaDeg === null) this.baseAlphaDeg = a;
        let diff = a - this.baseAlphaDeg;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        this.aimAngleRad = clamp(-diff * 0.012, -0.36, 0.36);
      }

      return {
        aimAngleRad: this.aimAngleRad,
        lateralOffset: this.lateralOffset,
        powerPreview: 0,
        holding: false,
        toss,
      };
    }

    if (!this.holding) {
      this.holding = true;
      this.holdStartedMs = sample.timestampMs;
      this.peakForwardAccel = 0;
      this.peakUpGyro = 0;
    }

    this.peakForwardAccel = Math.max(this.peakForwardAccel, forwardMag);
    this.peakUpGyro = Math.max(this.peakUpGyro, upGyro);
    this.swingProgress = clamp(
      Math.max((this.peakForwardAccel - 2.0) / 14, (this.peakUpGyro - 60) / 360),
      0.08,
      1,
    );

    return {
      aimAngleRad: this.aimAngleRad,
      lateralOffset: this.lateralOffset,
      powerPreview: this.swingProgress,
      holding: true,
      toss: null,
    };
  }
}
