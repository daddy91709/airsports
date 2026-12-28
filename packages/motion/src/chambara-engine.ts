import {
  type ChambaraActionPayload,
  type ChambaraGuardAngle,
  type ChambaraStrikeDir,
  type ControllerPhase,
  clamp,
} from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface ChambaraMotionOutput {
  phase: ControllerPhase;
  guardAngle: ChambaraGuardAngle;
  guardBladeAngleRad: number;
  swordYawRad: number;
  swordPitchRad: number;
  swordRollRad: number;
  action: ChambaraActionPayload | null;
}

const DEG_TO_RAD = Math.PI / 180;
const SLASH_COOLDOWN_MS = 260;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * 3D Chambara swordplay motion engine:
 * - Phone tip continuously drives the 3D sword orientation (`swordYawRad`, `swordPitchRad`, `swordRollRad`).
 * - Hold button -> raises Guard aligned to wrist roll (`horizontal`, `vertical`, `diag_left`, `diag_right`
 *   plus continuous `guardBladeAngleRad`).
 * - Swing freely while not guarding -> detects 3D directional sword slashes
 *   (`left`, `right`, `down`, `up`, `diag_dl`, `diag_dr`, `thrust`) with continuous `slashAngleRad`.
 */
export class ChambaraDuelEngine {
  private refHeadingRad: number | null = null;
  private refBetaDeg: number | null = null;
  private lastHeadingRad: number | null = null;
  private lastBetaDeg: number | null = null;

  private prevGuard: ChambaraGuardAngle = 'none';
  private lastSlashMs = -1000;
  private swordYawRad = 0;
  private swordPitchRad = 0;
  private swordRollRad = 0;
  private guardBladeAngleRad = Math.PI / 2;

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    if (this.lastBetaDeg !== null) this.refBetaDeg = this.lastBetaDeg;
    this.swordYawRad = 0;
    this.swordPitchRad = 0;
  }

  public reset(): void {
    this.refHeadingRad = null;
    this.refBetaDeg = null;
    this.lastHeadingRad = null;
    this.lastBetaDeg = null;
    this.prevGuard = 'none';
    this.lastSlashMs = -1000;
    this.swordYawRad = 0;
    this.swordPitchRad = 0;
    this.swordRollRad = 0;
    this.guardBladeAngleRad = Math.PI / 2;
  }

  public getSwordPose(): { yawRad: number; pitchRad: number; rollRad: number; guardBladeAngleRad: number } {
    return {
      yawRad: this.swordYawRad,
      pitchRad: this.swordPitchRad,
      rollRad: this.swordRollRad,
      guardBladeAngleRad: this.guardBladeAngleRad,
    };
  }

  private classifyGuard(rollRad: number): { angle: ChambaraGuardAngle; bladeAngleRad: number } {
    const absRoll = Math.abs(rollRad);
    // Continuous 1:1 guard blade angle from live wrist roll (no snapping to fixed notches!)
    const bladeAngleRad = clamp(Math.PI / 2 - rollRad, 0, Math.PI);
    if (absRoll >= 0.95) {
      return { angle: 'horizontal', bladeAngleRad };
    }
    if (absRoll <= 0.42) {
      return { angle: 'vertical', bladeAngleRad };
    }
    if (rollRad > 0.42) {
      return { angle: 'diag_right', bladeAngleRad };
    }
    return { angle: 'diag_left', bladeAngleRad };
  }

  public processRawSample(sample: RawImuSample): ChambaraMotionOutput {
    let action: ChambaraActionPayload | null = null;
    const { alpha, beta, gamma } = sample.rotationRateDegPerSec;

    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        const baseYaw = -wrapAngle(h - this.refHeadingRad);
        const leadYaw = clamp(-alpha * 0.0012, -0.25, 0.25);
        this.swordYawRad = clamp(baseYaw + leadYaw, -1.45, 1.45);
      }
      this.lastBetaDeg = sample.orientationDeg.beta;
      if (this.refBetaDeg === null) this.refBetaDeg = sample.orientationDeg.beta;
      const basePitch = (sample.orientationDeg.beta - this.refBetaDeg) * DEG_TO_RAD;
      const leadPitch = clamp(beta * 0.0012, -0.25, 0.25);
      this.swordPitchRad = clamp(basePitch + leadPitch, -1.30, 1.35);
      const baseRoll = (sample.orientationDeg.gamma || 0) * DEG_TO_RAD;
      const leadRoll = clamp(gamma * 0.0012, -0.25, 0.25);
      this.swordRollRad = clamp(baseRoll + leadRoll, -1.65, 1.65);
    }

    // 1. Guard stance while holding thumb
    if (sample.holdButton) {
      const { angle, bladeAngleRad } = this.classifyGuard(this.swordRollRad);
      this.guardBladeAngleRad = bladeAngleRad;
      if (angle !== this.prevGuard) {
        this.prevGuard = angle;
        action = {
          kind: 'guard',
          guardAngle: angle,
          guardBladeAngleRad: Number(bladeAngleRad.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
      }
      return {
        phase: 'backswing',
        guardAngle: angle,
        guardBladeAngleRad: this.guardBladeAngleRad,
        swordYawRad: this.swordYawRad,
        swordPitchRad: this.swordPitchRad,
        swordRollRad: this.swordRollRad,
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
        guardBladeAngleRad: this.guardBladeAngleRad,
        swordYawRad: this.swordYawRad,
        swordPitchRad: this.swordPitchRad,
        swordRollRad: this.swordRollRad,
        action,
      };
    }

    // 2. Detect crisp 3D sword slash from gyroscope / forward thrust acceleration
    const gyroMag = Math.hypot(alpha, beta, gamma);
    const dynAccel = Math.abs(
      Math.hypot(
        sample.accelIncludingGravity.x,
        sample.accelIncludingGravity.y,
        sample.accelIncludingGravity.z,
      ) - 9.81,
    );

    const ready = sample.timestampMs - this.lastSlashMs >= SLASH_COOLDOWN_MS;
    if (ready && (gyroMag >= 135 || dynAccel >= 7.0)) {
      this.lastSlashMs = sample.timestampMs;
      let slashDir: ChambaraStrikeDir = 'right';
      let slashAngleRad = 0;
      const absYaw = Math.abs(alpha);
      const absPitch = Math.abs(beta);
      const absRoll = Math.abs(gamma);

      if (gyroMag < 135 && dynAccel >= 7.0) {
        slashDir = 'thrust';
        slashAngleRad = Math.PI / 2;
      } else if (absPitch > 1.3 * absYaw && absPitch >= absRoll * 0.7) {
        slashDir = beta < 0 ? 'down' : 'up';
        slashAngleRad = Math.PI / 2;
      } else if (absYaw > 1.3 * absPitch && absYaw >= absRoll * 0.7) {
        slashDir = alpha >= 0 ? 'left' : 'right';
        slashAngleRad = 0;
      } else if (absYaw > 25 && absPitch > 25) {
        // Combined diagonal slash following 3D phone motion
        const goingRight = alpha < 0;
        slashDir = goingRight ? 'diag_dr' : 'diag_dl';
        const rawAng = Math.atan2(absPitch, absYaw);
        slashAngleRad = goingRight ? Math.PI - rawAng : rawAng;
      } else {
        slashDir = gamma >= 0 ? 'right' : 'left';
        slashAngleRad = 0;
      }

      const power = clamp(0.45 + (gyroMag / 340) * 0.4 + (dynAccel / 18) * 0.2, 0.45, 1.0);
      action = {
        kind: 'slash',
        slashDir,
        slashAngleRad: Number(slashAngleRad.toFixed(3)),
        power: Number(power.toFixed(3)),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
      return {
        phase: 'released',
        guardAngle: 'none',
        guardBladeAngleRad: this.guardBladeAngleRad,
        swordYawRad: this.swordYawRad,
        swordPitchRad: this.swordPitchRad,
        swordRollRad: this.swordRollRad,
        action,
      };
    }

    return {
      phase: 'aiming',
      guardAngle: 'none',
      guardBladeAngleRad: this.guardBladeAngleRad,
      swordYawRad: this.swordYawRad,
      swordPitchRad: this.swordPitchRad,
      swordRollRad: this.swordRollRad,
      action: null,
    };
  }
}
