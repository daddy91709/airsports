import { type ControllerPhase, type FrisbeeThrowPayload, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface FrisbeeMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  tiltRad: number;
  powerPreview: number;
  throwPayload: FrisbeeThrowPayload | null;
}

const DEG_TO_RAD = Math.PI / 180;
const MAX_AIM_RAD = 0.55;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Backhand Frisbee wrist-flick motion engine:
 * Locks aim on Hold, reads wrist bank tilt (`tiltRad` for hyzer/anhyzer glide curve),
 * and emits `FrisbeeThrowPayload` on crisp flick release!
 */
export class FrisbeeThrowEngine {
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private aimAngleRad = 0;
  private lockedAimRad = 0;
  private aimOffsetRad = 0;
  private tiltRad = 0;
  private prevHold = false;
  private peakGyro = 0;
  private peakAccel = 0;

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    this.aimOffsetRad = 0;
    this.aimAngleRad = 0;
    this.lockedAimRad = 0;
    this.tiltRad = 0;
  }

  public setAimAngle(rad: number): void {
    this.aimOffsetRad = clamp(rad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.aimAngleRad = this.aimOffsetRad;
  }

  public setTilt(rad: number): void {
    this.tiltRad = clamp(rad, -0.55, 0.55);
  }

  public getAimAngle(): number {
    return this.aimAngleRad;
  }

  public getTilt(): number {
    return this.tiltRad;
  }

  public processRawSample(sample: RawImuSample): FrisbeeMotionOutput {
    let throwPayload: FrisbeeThrowPayload | null = null;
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
      this.tiltRad = clamp(((sample.orientationDeg.gamma || 0) * DEG_TO_RAD) * 0.7, -0.55, 0.55);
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
      if (this.peakGyro >= 45 || this.peakAccel >= 1.5) {
        const power = clamp(0.32 + (this.peakGyro / 280) * 0.45 + (this.peakAccel / 16) * 0.25, 0.32, 1.0);
        throwPayload = {
          aimAngleRad: Number(this.lockedAimRad.toFixed(4)),
          power: Number(power.toFixed(3)),
          tiltRad: Number(this.tiltRad.toFixed(3)),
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
      tiltRad: this.tiltRad,
      powerPreview: sample.holdButton ? clamp(this.peakGyro / 220, 0.15, 1) : 0,
      throwPayload,
    };
  }
}
