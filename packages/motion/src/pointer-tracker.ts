import { clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';

export interface PointerOutput {
  x: number;
  y: number;
  tiltRad: number;
  visible: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const EMA_ALPHA = 0.28;
const DEADBAND = 0.002;
const HEADING_HALF_RANGE_RAD = 0.44; // ~25 deg left/right spans the full TV screen
const PITCH_HALF_RANGE_RAD = 0.36;   // ~21 deg up/down spans the full TV screen

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Cross-platform pointing hand tracker using OS-fused DeviceOrientationEvent
 * angles (`alpha`, `beta`, `gamma`) with smooth EMA filtering and a manual touchpad mode.
 */
export class PointerTracker {
  private refHeadingRad: number | null = null;
  private refPitchRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private lastPitchRad: number | null = null;
  private x = 0.5;
  private y = 0.5;
  private tiltRad = 0;

  public getPosition(): PointerOutput {
    return { x: this.x, y: this.y, tiltRad: this.tiltRad, visible: true };
  }

  public recenter(): void {
    if (this.lastHeadingRad !== null) {
      this.refHeadingRad = this.lastHeadingRad;
    } else {
      this.refHeadingRad = null;
    }
    if (this.lastPitchRad !== null) {
      this.refPitchRad = this.lastPitchRad;
    } else {
      this.refPitchRad = null;
    }
    this.x = 0.5;
    this.y = 0.5;
    this.tiltRad = 0;
  }

  public setManualPosition(x: number, y: number, tiltRad = 0): PointerOutput {
    this.x = clamp(x, 0.02, 0.98);
    this.y = clamp(y, 0.02, 0.98);
    this.tiltRad = clamp(tiltRad, -0.55, 0.55);
    return this.getPosition();
  }

  public nudge(dx: number, dy: number): PointerOutput {
    return this.setManualPosition(this.x + dx, this.y + dy, this.tiltRad);
  }

  public updateOrientation(oriDeg: { alpha: number; beta: number; gamma: number }): PointerOutput {
    const alphaRad = oriDeg.alpha * DEG_TO_RAD;
    const betaRad = oriDeg.beta * DEG_TO_RAD;
    const gammaRad = oriDeg.gamma * DEG_TO_RAD;

    const heading = computeTipHeadingRad(alphaRad, betaRad);
    if (heading !== null) {
      this.lastHeadingRad = heading;
      if (this.refHeadingRad === null) {
        this.refHeadingRad = heading;
      }
    }
    this.lastPitchRad = betaRad;
    if (this.refPitchRad === null) {
      this.refPitchRad = betaRad;
    }

    let rawX = this.x;
    if (this.lastHeadingRad !== null && this.refHeadingRad !== null) {
      const deltaHeading = wrapAngle(this.lastHeadingRad - this.refHeadingRad);
      rawX = clamp(0.5 - (deltaHeading / HEADING_HALF_RANGE_RAD) * 0.48, 0.02, 0.98);
    }

    const deltaPitch = wrapAngle(betaRad - this.refPitchRad);
    const rawY = clamp(0.5 - (deltaPitch / PITCH_HALF_RANGE_RAD) * 0.48, 0.02, 0.98);
    const rawTilt = clamp(gammaRad * 0.55, -0.5, 0.5);

    if (Math.abs(rawX - this.x) > DEADBAND) {
      this.x += EMA_ALPHA * (rawX - this.x);
    }
    if (Math.abs(rawY - this.y) > DEADBAND) {
      this.y += EMA_ALPHA * (rawY - this.y);
    }
    if (Math.abs(rawTilt - this.tiltRad) > DEADBAND) {
      this.tiltRad += EMA_ALPHA * (rawTilt - this.tiltRad);
    }

    return this.getPosition();
  }
}
