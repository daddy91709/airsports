import { type BasketballShotPayload, type ControllerPhase, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface HoldToShootEngineConfig {
  platform?: MotionPlatform;
  rotationRateOrder?: RotationRateOrder;
}

export interface BasketballMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  powerPreview: number;
  shot: BasketballShotPayload | null;
  fumbled: boolean;
  grabbed: boolean;
  dropped: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const MAX_AIM_RAD = 0.42;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Pure motion-driven Grab -> Swing Up -> Release engine for 3-Point Basketball Shootout.
 * No aim locking! Direction and power are computed continuously from live controller movement.
 */
export class HoldToShootEngine {
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder: RotationRateOrder;

  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private baseHeadingAimRad = 0;
  private swingYawBias = 0;
  private aimAngleRad = 0;
  private aimOffsetRad = 0;
  private phase: ControllerPhase = 'aiming';
  private prevHold = false;
  private peakGyro = 0;
  private peakAccel = 0;
  private peakTimestampMs = -1000;
  private lastSampleMs = -1000;

  constructor(config?: HoldToShootEngineConfig) {
    this.platform = config?.platform ?? 'generic';
    this.rotationRateOrder = config?.rotationRateOrder ?? 'w3c';
  }

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    this.aimOffsetRad = 0;
    this.baseHeadingAimRad = 0;
    this.swingYawBias = 0;
    this.aimAngleRad = 0;
  }

  public nudgeAim(deltaRad: number): number {
    this.aimOffsetRad = clamp(this.aimOffsetRad + deltaRad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.baseHeadingAimRad = this.aimOffsetRad;
    this.aimAngleRad = clamp(this.baseHeadingAimRad + this.swingYawBias, -MAX_AIM_RAD, MAX_AIM_RAD);
    return this.aimAngleRad;
  }

  public setAimAngle(rad: number): void {
    this.aimOffsetRad = clamp(rad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.baseHeadingAimRad = this.aimOffsetRad;
    this.swingYawBias = 0;
    this.aimAngleRad = this.aimOffsetRad;
  }

  public getAimAngle(): number {
    return this.aimAngleRad;
  }

  public processRawSample(sample: RawImuSample): BasketballMotionOutput {
    let shot: BasketballShotPayload | null = null;
    let fumbled = false;
    let grabbed = false;
    let dropped = false;

    const norm = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    const pitchRateDeg = norm.gyroRad.x * RAD_TO_DEG;
    const rollRateDeg = norm.gyroRad.y * RAD_TO_DEG;
    const yawRateDeg = norm.gyroRad.z * RAD_TO_DEG;

    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (this.phase === 'released') this.phase = 'aiming';

    // Continuously track live unlocked phone heading BOTH before AND during hold!
    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        this.baseHeadingAimRad = clamp(
          this.aimOffsetRad - wrapAngle(h - this.refHeadingRad),
          -MAX_AIM_RAD,
          MAX_AIM_RAD,
        );
      }
    }

    if (holdPressed) {
      grabbed = true;
      this.phase = 'backswing';
      this.peakGyro = 0;
      this.peakAccel = 0;
      this.peakTimestampMs = -1000;
      this.lastSampleMs = sample.timestampMs;
      this.swingYawBias = 0;
      this.aimAngleRad = this.baseHeadingAimRad;
    } else if (sample.holdButton) {
      this.phase = 'downswing';
      const dynAccel = Math.abs(
        Math.hypot(norm.accel.x, norm.accel.y, norm.accel.z) - 9.81,
      );
      const gyroMag = Math.hypot(pitchRateDeg, yawRateDeg, rollRateDeg);

      // Blend live horizontal swing velocity directly into shot direction (NO aim locking!)
      this.swingYawBias = clamp(this.swingYawBias - yawRateDeg * 0.00018, -0.22, 0.22);
      this.aimAngleRad = clamp(this.baseHeadingAimRad + this.swingYawBias, -MAX_AIM_RAD, MAX_AIM_RAD);

      // Exponentially decay peak envelope (tau = 0.20s) so early windup spikes don't cause overthrows
      const dtSec =
        this.lastSampleMs > 0
          ? clamp((sample.timestampMs - this.lastSampleMs) / 1000, 0.001, 0.1)
          : 0.016;
      const decay = Math.exp(-dtSec / 0.2);
      this.peakGyro = Math.max(this.peakGyro * decay, gyroMag);
      this.peakAccel = Math.max(this.peakAccel * decay, dynAccel);
      if (gyroMag >= 55 || dynAccel >= 1.8) {
        this.peakTimestampMs = sample.timestampMs;
      }
      this.lastSampleMs = sample.timestampMs;
    } else if (holdReleased) {
      const fresh = sample.timestampMs - this.peakTimestampMs <= 280;
      if (fresh && (this.peakGyro >= 55 || this.peakAccel >= 1.8)) {
        // Soft-knee hyperbolic compression calibrated to real phone flicks (200-360 deg/s -> ~0.68-0.79 sweet spot)
        const rawIntensity = 0.62 * (this.peakGyro / 420) + 0.38 * (this.peakAccel / 18);
        const power = clamp(0.34 + 0.72 * (rawIntensity / (rawIntensity + 0.48)), 0.36, 1.0);
        shot = {
          aimAngleRad: Number(this.aimAngleRad.toFixed(4)),
          power: Number(power.toFixed(3)),
          arc: 0.68,
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
        this.phase = 'released';
      } else {
        fumbled = true;
        dropped = true;
        this.phase = 'aiming';
      }
      this.peakGyro = 0;
      this.peakAccel = 0;
      this.peakTimestampMs = -1000;
      this.lastSampleMs = -1000;
      this.swingYawBias = 0;
    } else {
      this.swingYawBias = 0;
      this.aimAngleRad = this.baseHeadingAimRad;
    }

    this.prevHold = sample.holdButton;

    const previewRaw = 0.62 * (this.peakGyro / 420) + 0.38 * (this.peakAccel / 18);
    const powerPreview = sample.holdButton
      ? clamp(previewRaw / (previewRaw + 0.48), 0.12, 1)
      : 0;

    return {
      phase: this.phase,
      aimAngleRad: this.aimAngleRad,
      powerPreview,
      shot,
      fumbled,
      grabbed,
      dropped,
    };
  }
}
