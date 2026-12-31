import { type ControllerPhase, type CurlingThrowPayload, clamp } from '@airsports/protocol';
import { HeldAim } from './held-aim.js';
import type { RawImuSample } from './types.js';

export interface CurlingMotionOutput {
  phase: ControllerPhase;
  aimAngleRad: number;
  curlSpin: number;
  powerPreview: number;
  throwPayload: CurlingThrowPayload | null;
  sweepIntensity: number;
}

const MAX_AIM_RAD = 0.22;

/**
 * Dual-phase Curling motion engine:
 * 1. Aiming/Release: Hold thumb to lock aim, slide forward smoothly to release granite stone with wrist curl.
 * 2. Live Sweeping: When `sweepingMode = true`, rapid side-to-side broom shakes emit `sweepIntensity` (0..1)!
 */
export class CurlingSlideEngine {
  private readonly aim = new HeldAim(MAX_AIM_RAD);
  private curlSpin = 0;

  public recenter(): void {
    this.aim.recenter();
    this.curlSpin = 0;
  }

  public setAimAngle(rad: number): void {
    this.aim.setAim(rad);
  }

  public setCurlSpin(spin: number): void {
    this.curlSpin = clamp(spin, -1, 1);
  }

  public getAimAngle(): number {
    return this.aim.aimRad;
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
        aimAngleRad: this.aim.aimRad,
        curlSpin: this.curlSpin,
        powerPreview: sweepIntensity,
        throwPayload: null,
        sweepIntensity: Number(sweepIntensity.toFixed(2)),
      };
    }

    let throwPayload: CurlingThrowPayload | null = null;
    const stage = this.aim.update(sample);

    if (stage === 'aiming' && sample.orientationDeg) {
      this.curlSpin = clamp((sample.orientationDeg.gamma || 0) / 48, -1, 1);
    }

    if (stage === 'released' && (this.aim.peakGyro >= 35 || this.aim.peakAccel >= 1.2)) {
      const power = clamp(0.32 + (this.aim.peakAccel / 15) * 0.42 + (this.aim.peakGyro / 260) * 0.34, 0.32, 1.0);
      throwPayload = {
        aimAngleRad: Number(this.aim.lockedAimRad.toFixed(4)),
        power: Number(power.toFixed(3)),
        curlSpin: Number(this.curlSpin.toFixed(2)),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return {
      phase: throwPayload ? 'released' : sample.holdButton ? 'downswing' : 'aiming',
      aimAngleRad: this.aim.aimRad,
      curlSpin: this.curlSpin,
      powerPreview: sample.holdButton ? clamp(this.aim.peakAccel / 12 + this.aim.peakGyro / 240, 0.15, 1) : 0,
      throwPayload,
      sweepIntensity: 0,
    };
  }
}
