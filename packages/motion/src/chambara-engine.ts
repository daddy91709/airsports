import {
  type ChambaraActionPayload,
  type ChambaraGuardAngle,
  type ChambaraStrikeDir,
  type ControllerPhase,
  clamp,
} from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface ChambaraMotionOutput {
  phase: ControllerPhase;
  guardAngle: ChambaraGuardAngle;
  swordRollRad: number;
  swordPitchRad: number;
  action: ChambaraActionPayload | null;
}

const DEG_TO_RAD = Math.PI / 180;
const SLASH_COOLDOWN_MS = 260;

/**
 * Real-time Chambara swordplay motion engine:
 * - Hold button -> raises Guard (phone tilted sideways = horizontal guard vs downward chops;
 *   phone upright = vertical guard vs side slashes).
 * - Swing freely while not guarding -> detects directional sword slash (`left`, `right`, `down`, `thrust`).
 */
export class ChambaraDuelEngine {
  private prevGuard: ChambaraGuardAngle = 'none';
  private lastSlashMs = -1000;
  private swordRollRad = 0;
  private swordPitchRad = 0;

  public reset(): void {
    this.prevGuard = 'none';
    this.lastSlashMs = -1000;
    this.swordRollRad = 0;
    this.swordPitchRad = 0;
  }

  public processRawSample(sample: RawImuSample): ChambaraMotionOutput {
    let action: ChambaraActionPayload | null = null;

    if (sample.orientationDeg) {
      this.swordRollRad = clamp((sample.orientationDeg.gamma || 0) * DEG_TO_RAD, -1.35, 1.35);
      this.swordPitchRad = clamp(((sample.orientationDeg.beta || 0) - 45) * DEG_TO_RAD, -1.2, 1.2);
    }

    // 1. Guard stance while holding thumb
    if (sample.holdButton) {
      const angle: ChambaraGuardAngle =
        Math.abs(this.swordRollRad) >= 0.52 ? 'horizontal' : 'vertical';
      if (angle !== this.prevGuard) {
        this.prevGuard = angle;
        action = {
          kind: 'guard',
          guardAngle: angle,
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
      }
      return {
        phase: 'backswing',
        guardAngle: angle,
        swordRollRad: this.swordRollRad,
        swordPitchRad: this.swordPitchRad,
        action,
      };
    }

    // Released guard
    if (this.prevGuard !== 'none') {
      this.prevGuard = 'none';
      action = {
        kind: 'guard',
        guardAngle: 'none',
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
      return {
        phase: 'aiming',
        guardAngle: 'none',
        swordRollRad: this.swordRollRad,
        swordPitchRad: this.swordPitchRad,
        action,
      };
    }

    // 2. Detect crisp sword slash from gyroscope / forward thrust acceleration
    const { alpha, beta, gamma } = sample.rotationRateDegPerSec;
    const gyroMag = Math.hypot(alpha, beta, gamma);
    const dynAccel = Math.abs(
      Math.hypot(
        sample.accelIncludingGravity.x,
        sample.accelIncludingGravity.y,
        sample.accelIncludingGravity.z,
      ) - 9.81,
    );

    const ready = sample.timestampMs - this.lastSlashMs >= SLASH_COOLDOWN_MS;
    if (ready && (gyroMag >= 140 || dynAccel >= 7.5)) {
      this.lastSlashMs = sample.timestampMs;
      let slashDir: ChambaraStrikeDir = 'right';
      const absYaw = Math.abs(alpha);
      const absPitch = Math.abs(beta);
      const absRoll = Math.abs(gamma);
      if (gyroMag < 140 && dynAccel >= 7.5) {
        slashDir = 'thrust';
      } else if (absPitch >= absYaw && absPitch >= absRoll) {
        slashDir = 'down';
      } else if (absYaw >= absRoll) {
        slashDir = alpha >= 0 ? 'left' : 'right';
      } else {
        slashDir = gamma >= 0 ? 'right' : 'left';
      }

      const power = clamp(0.45 + (gyroMag / 340) * 0.4 + (dynAccel / 18) * 0.2, 0.45, 1.0);
      action = {
        kind: 'slash',
        slashDir,
        power: Number(power.toFixed(3)),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
      return {
        phase: 'released',
        guardAngle: 'none',
        swordRollRad: this.swordRollRad,
        swordPitchRad: this.swordPitchRad,
        action,
      };
    }

    return {
      phase: 'aiming',
      guardAngle: 'none',
      swordRollRad: this.swordRollRad,
      swordPitchRad: this.swordPitchRad,
      action: null,
    };
  }
}
