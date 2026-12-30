import { type CornholeTossPayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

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
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder?: RotationRateOrder;
  private holding = false;
  private aimAngleRad = 0;
  private lateralOffset = 0;
  private peakForwardAccel = 0;
  private peakUpGyro = 0;
  private baseAlphaDeg: number | null = null;
  private baseGammaDeg: number | null = null;
  private swingProgress = 0;
  private holdStartedMs = 0;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.platform = opts?.platform ?? 'generic';
    this.rotationRateOrder = opts?.rotationRateOrder;
  }

  public recenter(): void {
    this.aimAngleRad = 0;
    this.lateralOffset = 0;
    this.baseAlphaDeg = null;
    this.baseGammaDeg = null;
    this.swingProgress = 0;
  }

  public setManualAim(aimAngleRad: number, lateralOffset = 0): void {
    this.aimAngleRad = clamp(aimAngleRad, -0.38, 0.38);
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
      aimAngleRad: clamp(aimAngleRad, -0.38, 0.38),
      power: clamp(power, 0.24, 1.0),
      loft: clamp(loft, 0.25, 0.95),
      lateralOffset: clamp(lateralOffset, -0.35, 0.35),
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
  }

  public processRawSample(sample: RawImuSample): CornholeMotionOutput {
    const n = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    const forwardMag = Math.hypot(n.accel.y, n.accel.z);
    const upGyro = Math.max(Math.abs(n.gyroRad.x), Math.abs(n.gyroRad.y)) * (180 / Math.PI);

    if (!sample.holdButton) {
      let toss: CornholeTossPayload | null = null;
      if (this.holding) {
        const heldMs = sample.timestampMs - this.holdStartedMs;
        if (heldMs >= 90 && (this.peakForwardAccel >= 3.2 || this.peakUpGyro >= 110)) {
          const aNorm = clamp((this.peakForwardAccel - 2.5) / 18, 0, 1);
          const gNorm = clamp((this.peakUpGyro - 90) / 420, 0, 1);
          const power = clamp(0.24 + Math.max(aNorm, gNorm) * 0.76, 0.24, 1.0);
          const loft = clamp(0.42 + gNorm * 0.42, 0.35, 0.92);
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
        const g = Number.isFinite(sample.orientationDeg.gamma) ? sample.orientationDeg.gamma : 0;
        if (this.baseAlphaDeg === null) this.baseAlphaDeg = a;
        if (this.baseGammaDeg === null) this.baseGammaDeg = g;
        let diffA = a - this.baseAlphaDeg;
        if (diffA > 180) diffA -= 360;
        if (diffA < -180) diffA += 360;
        const diffG = g - this.baseGammaDeg;
        this.aimAngleRad = clamp(-diffA * 0.018 + diffG * 0.004, -0.38, 0.38);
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
      Math.max((this.peakForwardAccel - 2.0) / 18, (this.peakUpGyro - 60) / 420),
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
