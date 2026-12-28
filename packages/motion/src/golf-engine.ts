import { type ControllerPhase, type GolfPuttPayload, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface GolfMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  powerPreview: number; // 0..1
  putt: GolfPuttPayload | null;
  fumbled: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const MIN_PUTT_GYRO_DEG = 55;
const MIN_PUTT_ACCEL = 1.6;
const COOLDOWN_MS = 400;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Hold-to-Putt motion engine for Mini Golf.
 * Smooth horizontal aim when idle, locks aim cleanly on Hold, measures gentle pendulum
 * putting velocity, and releases a precision `GolfPuttPayload` on thumb lift.
 */
export class HoldToPuttEngine {
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private aimAngleRad = 0;
  private lockedAimRad = 0;
  private aimOffsetRad = 0;
  private phase: ControllerPhase = 'aiming';
  private prevHold = false;
  private peakAccel = 0;
  private peakGyroDeg = 0;
  private cooldownUntilMs = 0;

  public recenter(defaultAimRad = 0): void {
    if (this.lastHeadingRad !== null) {
      this.refHeadingRad = this.lastHeadingRad;
    }
    this.aimOffsetRad = defaultAimRad;
    this.aimAngleRad = defaultAimRad;
    this.lockedAimRad = defaultAimRad;
  }

  public nudgeAim(deltaRad: number): number {
    this.aimOffsetRad = wrapAngle(this.aimOffsetRad + deltaRad);
    this.aimAngleRad = this.aimOffsetRad;
    return this.aimAngleRad;
  }

  public setAimAngle(angleRad: number): void {
    this.aimOffsetRad = wrapAngle(angleRad);
    this.aimAngleRad = this.aimOffsetRad;
  }

  public getAimAngle(): number {
    return this.aimAngleRad;
  }

  public processRawSample(sample: RawImuSample): GolfMotionOutput {
    let putt: GolfPuttPayload | null = null;
    let fumbled = false;

    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (sample.timestampMs < this.cooldownUntilMs) {
      this.prevHold = sample.holdButton;
      return this.buildOutput(putt, fumbled);
    }

    if (this.phase === 'released') {
      this.phase = 'aiming';
    }

    if (!sample.holdButton && !holdReleased && sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        const delta = wrapAngle(h - this.refHeadingRad);
        this.aimAngleRad = wrapAngle(this.aimOffsetRad - delta);
      }
    }

    if (holdPressed) {
      this.phase = 'backswing';
      this.lockedAimRad = this.aimAngleRad;
      this.peakAccel = 0;
      this.peakGyroDeg = 0;
    }

    if (sample.holdButton) {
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
      if (gyroMag > this.peakGyroDeg) this.peakGyroDeg = gyroMag;
      this.aimAngleRad = this.lockedAimRad;
    }

    if (holdReleased) {
      if (this.peakAccel < MIN_PUTT_ACCEL && this.peakGyroDeg < MIN_PUTT_GYRO_DEG) {
        fumbled = true;
        this.phase = 'aiming';
      } else {
        const accelP = clamp((this.peakAccel - 1.2) / 11.0, 0, 1);
        const gyroP = clamp((this.peakGyroDeg - 45) / 260, 0, 1);
        const power = clamp(0.18 + Math.max(accelP, gyroP) * 0.82, 0.14, 1.0);
        putt = {
          aimAngleRad: Number(this.lockedAimRad.toFixed(4)),
          power: Number(power.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
        this.phase = 'released';
        this.cooldownUntilMs = sample.timestampMs + COOLDOWN_MS;
      }
      this.peakAccel = 0;
      this.peakGyroDeg = 0;
    }

    this.prevHold = sample.holdButton;
    return this.buildOutput(putt, fumbled);
  }

  private buildOutput(putt: GolfPuttPayload | null, fumbled: boolean): GolfMotionOutput {
    return {
      phase: this.phase,
      aimAngleRad: this.aimAngleRad,
      powerPreview: clamp(Math.max(this.peakAccel / 10, this.peakGyroDeg / 240), 0, 1),
      putt,
      fumbled,
    };
  }
}
