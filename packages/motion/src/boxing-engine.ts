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

const PUNCH_COOLDOWN_MS = 420;
const DODGE_COOLDOWN_MS = 520;

/**
 * Boxing punch, tilt-slip & guard motion engine:
 * - Hold button -> Guard!
 * - Lateral tilt (>= 34 deg) -> Slip dodge (`dodge_left` / `dodge_right`) with hysteresis re-arm!
 * - Deliberate punch / hook / uppercut -> requires real dynamic accel + non-roll angular swing
 *   AND returning near rest before re-arming so gentle tilts or recoil never spam phantom punches.
 */
export class BoxingPunchEngine {
  private prevGuard = false;
  private lastPunchMs = -1000;
  private lastDodgeMs = -1000;
  private punchArmed = true;
  private dodgeArmed = true;
  private jabToggle = false;

  public reset(): void {
    this.prevGuard = false;
    this.lastPunchMs = -1000;
    this.lastDodgeMs = -1000;
    this.punchArmed = true;
    this.dodgeArmed = true;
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

    const { alpha, beta } = sample.rotationRateDegPerSec;
    const swingRate = Math.hypot(alpha, beta); // exclude wrist roll (gamma) so slips never punch!
    const { x, y, z } = sample.accelIncludingGravity;
    const dynAccel = Math.abs(Math.hypot(x, y, z) - 9.81);

    // Rest-gate: wait for follow-through / recoil to settle before allowing another punch
    if (!this.punchArmed && dynAccel < 3.5 && swingRate < 110) {
      this.punchArmed = true;
    }

    const realPunch = dynAccel >= 5.2 && (swingRate >= 175 || dynAccel >= 10.5);
    if (this.punchArmed && sample.timestampMs - this.lastPunchMs >= PUNCH_COOLDOWN_MS && realPunch) {
      this.punchArmed = false;
      this.lastPunchMs = sample.timestampMs;
      let kind: BoxingActionKind;
      if (beta > 145) {
        kind = 'uppercut';
      } else if (Math.abs(alpha) > 165) {
        kind = 'hook_right';
      } else {
        this.jabToggle = !this.jabToggle;
        kind = this.jabToggle ? 'jab_left' : 'hook_right';
      }
      const power = clamp(0.45 + (swingRate / 380) * 0.35 + (dynAccel / 18) * 0.25, 0.45, 1.0);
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

    const g = sample.orientationDeg?.gamma ?? 0;
    const tilt =
      g === 0 && Math.abs(x) > 1.5
        ? Math.atan2(x, Math.hypot(y, z)) * 57.3
        : g;
    if (Math.abs(tilt) < 18) {
      this.dodgeArmed = true;
    } else if (
      this.dodgeArmed &&
      Math.abs(tilt) >= 34 &&
      sample.timestampMs - this.lastDodgeMs >= DODGE_COOLDOWN_MS
    ) {
      this.dodgeArmed = false;
      this.lastDodgeMs = sample.timestampMs;
      return {
        phase: 'aiming',
        guardActive: false,
        action: {
          kind: tilt < 0 ? 'dodge_left' : 'dodge_right',
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        },
      };
    }

    return { phase: 'aiming', guardActive: false, action: null };
  }
}
