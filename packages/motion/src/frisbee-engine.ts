import { type ControllerPhase, type FrisbeeThrowPayload, clamp } from '@airsports/protocol';
import { HeldAim } from './held-aim.js';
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

/**
 * Backhand Frisbee wrist-flick motion engine:
 * Locks aim on Hold, reads wrist bank tilt (`tiltRad` for hyzer/anhyzer glide curve),
 * and emits `FrisbeeThrowPayload` on crisp flick release!
 */
export class FrisbeeThrowEngine {
  private readonly aim = new HeldAim(MAX_AIM_RAD);
  private tiltRad = 0;

  public recenter(): void {
    this.aim.recenter();
    this.tiltRad = 0;
  }

  public setAimAngle(rad: number): void {
    this.aim.setAim(rad);
  }

  public setTilt(rad: number): void {
    this.tiltRad = clamp(rad, -0.55, 0.55);
  }

  public getAimAngle(): number {
    return this.aim.aimRad;
  }

  public getTilt(): number {
    return this.tiltRad;
  }

  public processRawSample(sample: RawImuSample): FrisbeeMotionOutput {
    let throwPayload: FrisbeeThrowPayload | null = null;
    const stage = this.aim.update(sample);

    if (stage === 'aiming' && sample.orientationDeg) {
      this.tiltRad = clamp(((sample.orientationDeg.gamma || 0) * DEG_TO_RAD) * 0.7, -0.55, 0.55);
    }

    if (stage === 'released' && (this.aim.peakGyro >= 45 || this.aim.peakAccel >= 1.5)) {
      const power = clamp(0.32 + (this.aim.peakGyro / 280) * 0.45 + (this.aim.peakAccel / 16) * 0.25, 0.32, 1.0);
      throwPayload = {
        aimAngleRad: Number(this.aim.lockedAimRad.toFixed(4)),
        power: Number(power.toFixed(3)),
        tiltRad: Number(this.tiltRad.toFixed(3)),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return {
      phase: throwPayload ? 'released' : sample.holdButton ? 'downswing' : 'aiming',
      aimAngleRad: this.aim.aimRad,
      tiltRad: this.tiltRad,
      powerPreview: sample.holdButton ? clamp(this.aim.peakGyro / 220, 0.15, 1) : 0,
      throwPayload,
    };
  }
}
