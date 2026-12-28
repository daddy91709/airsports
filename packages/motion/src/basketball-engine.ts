import { type BasketballShotPayload, type ControllerPhase, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface BasketballMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  powerPreview: number;
  shot: BasketballShotPayload | null;
  fumbled: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const MAX_AIM_RAD = 0.42;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Hold-to-Shoot motion engine for 3-Point Basketball Shootout.
 * Locks horizontal aim when Hold is pressed, tracks upward jump-shot flick velocity,
 * and emits a `BasketballShotPayload` on release.
 */
export class HoldToShootEngine {
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private aimAngleRad = 0;
  private lockedAimRad = 0;
  private aimOffsetRad = 0;
  private phase: ControllerPhase = 'aiming';
  private prevHold = false;
  private peakGyro = 0;
  private peakAccel = 0;

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    this.aimOffsetRad = 0;
    this.aimAngleRad = 0;
    this.lockedAimRad = 0;
  }

  public nudgeAim(deltaRad: number): number {
    this.aimOffsetRad = clamp(this.aimOffsetRad + deltaRad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.aimAngleRad = this.aimOffsetRad;
    return this.aimAngleRad;
  }

  public setAimAngle(rad: number): void {
    this.aimOffsetRad = clamp(rad, -MAX_AIM_RAD, MAX_AIM_RAD);
    this.aimAngleRad = this.aimOffsetRad;
  }

  public getAimAngle(): number {
    return this.aimAngleRad;
  }

  public processRawSample(sample: RawImuSample): BasketballMotionOutput {
    let shot: BasketballShotPayload | null = null;
    let fumbled = false;

    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (this.phase === 'released') this.phase = 'aiming';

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
    }

    if (holdPressed) {
      this.phase = 'backswing';
      this.lockedAimRad = this.aimAngleRad;
      this.peakGyro = 0;
      this.peakAccel = 0;
    } else if (sample.holdButton) {
      this.phase = 'downswing';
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
        const power = clamp(0.35 + (this.peakGyro / 260) * 0.45 + (this.peakAccel / 16) * 0.25, 0.35, 1.0);
        shot = {
          aimAngleRad: Number(this.lockedAimRad.toFixed(4)),
          power: Number(power.toFixed(3)),
          arc: 0.68,
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
        this.phase = 'released';
      } else {
        fumbled = true;
        this.phase = 'aiming';
      }
      this.peakGyro = 0;
      this.peakAccel = 0;
    }

    this.prevHold = sample.holdButton;

    return {
      phase: this.phase,
      aimAngleRad: this.aimAngleRad,
      powerPreview: sample.holdButton ? clamp(this.peakGyro / 220, 0.15, 1) : 0,
      shot,
      fumbled,
    };
  }
}
