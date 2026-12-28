import {
  type BoxingActionKind,
  type BoxingActionPayload,
  type ControllerPhase,
  clamp,
} from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface BoxingMotionOutput {
  phase: ControllerPhase;
  guardActive: boolean;
  action: BoxingActionPayload | null;
}

const PUNCH_COOLDOWN_MS = 240;

/**
 * Boxing punch, weave & guard motion engine:
 * - Hold button -> Guard!
 * - Snappy forward punch / hook / uppercut flick -> emits `jab_left`, `hook_right`, or `uppercut`.
 */
export class BoxingPunchEngine {
  private prevGuard = false;
  private lastPunchMs = -1000;
  private jabToggle = false;

  public reset(): void {
    this.prevGuard = false;
    this.lastPunchMs = -1000;
    this.jabToggle = false;
  }

  public processRawSample(sample: RawImuSample): BoxingMotionOutput {
    if (sample.holdButton !== this.prevGuard) {
      this.prevGuard = sample.holdButton;
      return {
        phase: sample.holdButton ? 'backswing' : 'aiming',
        guardActive: sample.holdButton,
        action: {
          kind: 'guard',
          guardActive: sample.holdButton,
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        },
      };
    }

    if (sample.holdButton) {
      return { phase: 'backswing', guardActive: true, action: null };
    }

    const { alpha, beta, gamma } = sample.rotationRateDegPerSec;
    const gyroMag = Math.hypot(alpha, beta, gamma);
    const dynAccel = Math.abs(
      Math.hypot(
        sample.accelIncludingGravity.x,
        sample.accelIncludingGravity.y,
        sample.accelIncludingGravity.z,
      ) - 9.81,
    );

    if (sample.timestampMs - this.lastPunchMs >= PUNCH_COOLDOWN_MS && (gyroMag >= 145 || dynAccel >= 7.2)) {
      this.lastPunchMs = sample.timestampMs;
      let kind: BoxingActionKind;
      if (beta > 135) {
        kind = 'uppercut';
      } else if (Math.abs(alpha) > 155) {
        kind = 'hook_right';
      } else {
        this.jabToggle = !this.jabToggle;
        kind = this.jabToggle ? 'jab_left' : 'hook_right';
      }
      const power = clamp(0.45 + (gyroMag / 340) * 0.35 + (dynAccel / 16) * 0.25, 0.45, 1.0);
      return {
        phase: 'released',
        guardActive: false,
        action: {
          kind,
          power: Number(power.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        },
      };
    }

    return { phase: 'aiming', guardActive: false, action: null };
  }
}
