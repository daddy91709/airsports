import { type ControllerPhase, type CurlingThrowPayload, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface CurlingMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  curlSpin: number;
  powerPreview: number;
  throwPayload: CurlingThrowPayload | null;
  sweepIntensity: number;
}

const DEG_TO_RAD = Math.PI / 180;
const MAX_AIM_RAD = 0.22;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Dual-phase Curling motion engine:
 * 1. Aiming/Release: Hold thumb to lock aim, slide forward smoothly to release granite stone with wrist curl.
 * 2. Live Sweeping: When `sweepingMode = true`, rapid side-to-side broom shakes emit `sweepIntensity` (0..1)!
 */
export class CurlingSlideEngine {
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private aimAngleRad = 0;
  private lockedAimRad = 0;
  private aimOffsetRad = 0;
  private curlSpin = 0;
  private prevHold = false;
  private peakGyro = 0;
  private peakAccel = 0;

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    this.aimOffsetRad = 0;
    this.aimAngleRad = 0;
    this.lockedAimRad = 0;
    this.curlSpin = 0;
  }

  public setAimAngle(rad: number): void {
    this.aimOffsetRad = clamp(rad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.aimAngleRad = this.aimOffsetRad;
  }

  public setCurlSpin(spin: number): void {
    this.curlSpin = clamp(spin, -1, 1);
  }

  public getAimAngle(): number {
    return this.aimAngleRad;
  }

  public getCurlSpin(): number {
    return this.curlSpin;
  }

  public processRawSample(sample: RawImuSample, sweepingMode = false): CurlingMotionOutput {
    if (sweepingMode) {
      const shake =
        Math.hypot(sample.rotationRateDegPerSec.alpha, sample.rotationRateDegPerSec.gamma) / 240 +
        Math.abs(sample.accelIncludingGravity.x) / 14;
      const sweepIntensity = shake >= 0.42 ? clamp(shake, 0, 1) : 0;
      return {
        phase: 'released',
        aimAngleRad: this.aimAngleRad,
        curlSpin: this.curlSpin,
        powerPreview: sweepIntensity,
        throwPayload: null,
        sweepIntensity: Number(sweepIntensity.toFixed(2)),
      };
    }

    let throwPayload: CurlingThrowPayload | null = null;
    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (!sample.holdButton && !holdReleased && sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        this.aimAngleRad = clamp(this.aimOffsetRad - wrapAngle(h - this.refHeadingRad), -MAX_AIM_RAD, MAX_AIM_RAD);
      }
      this.curlSpin = clamp((sample.orientationDeg.gamma || 0) / 48, -1, 1);
    }

    if (holdPressed) {
      this.lockedAimRad = this.aimAngleRad;
      this.peakGyro = 0;
      this.peakAccel = 0;
    } else if (sample.holdButton) {
      const dynAccel = Math.abs(
        Math.hypot(
          sample.accelIncludingGravity.x,
          sample.accelIncludingGravity.y,
          sample.accelIncludingGravity.z,
        ) - 9.81,
      );
      const gyroMag = Math.hypot(
        sample.rotationRateDegPerSec.alpha,
        sample.rotationRateDegPerSec.beta,
        sample.rotationRateDegPerSec.gamma,
      );
      if (dynAccel > this.peakAccel) this.peakAccel = dynAccel;
      if (gyroMag > this.peakGyro) this.peakGyro = gyroMag;
      this.aimAngleRad = this.lockedAimRad;
    } else if (holdReleased) {
      if (this.peakGyro >= 35 || this.peakAccel >= 1.2) {
        const power = clamp(0.32 + (this.peakAccel / 15) * 0.42 + (this.peakGyro / 260) * 0.34, 0.32, 1.0);
        throwPayload = {
          aimAngleRad: Number(this.lockedAimRad.toFixed(4)),
          power: Number(power.toFixed(3)),
          curlSpin: Number(this.curlSpin.toFixed(2)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
      }
      this.peakGyro = 0;
      this.peakAccel = 0;
    }

    this.prevHold = sample.holdButton;

    return {
      phase: throwPayload ? 'released' : sample.holdButton ? 'downswing' : 'aiming',
      aimAngleRad: this.aimAngleRad,
      curlSpin: this.curlSpin,
      powerPreview: sample.holdButton ? clamp(this.peakAccel / 12 + this.peakGyro / 240, 0.15, 1) : 0,
      throwPayload,
      sweepIntensity: 0,
    };
  }
}
