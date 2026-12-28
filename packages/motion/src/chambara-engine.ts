import {
  type ChambaraActionPayload,
  type ChambaraGuardAngle,
  type ChambaraStrikeDir,
  type ControllerPhase,
  clamp,
} from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder, Vec3 } from './types.js';

export interface ChambaraDuelEngineConfig {
  platform?: MotionPlatform;
  rotationRateOrder?: RotationRateOrder;
}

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
const RAD_TO_DEG = 180 / Math.PI;
const SLASH_COOLDOWN_MS = 400;
const FORWARD_LATCH_WINDOW_MS = 120;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * 3D Chambara swordplay motion engine:
 * - Normalizes raw IMU samples across iOS Safari (w3c, inverted accel) and Android Chrome (chromium-xyz).
 * - Phone tip continuously drives the 3D sword orientation (`swordYawRad`, `swordPitchRad`, `swordRollRad`).
 * - Hold button -> raises Guard aligned to wrist roll (`horizontal`, `vertical`, `diag_left`, `diag_right`
 *   plus continuous `guardBladeAngleRad`).
 * - Swing FORWARD while not guarding -> requires both crisp directional angular velocity (excluding wrist roll)
 *   AND a positive TV-world forward linear acceleration impulse so aiming, winding up, rolling, or sideways shakes
 *   never emit phantom slashes.
 */
export class ChambaraDuelEngine {
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder: RotationRateOrder;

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

  private recentForwardPeak = 0;
  private recentForwardTimeMs = -1000;
  private estGravity: Vec3 = { x: 0, y: 0, z: 9.81 };

  constructor(config?: ChambaraDuelEngineConfig) {
    this.platform = config?.platform ?? 'generic';
    this.rotationRateOrder = config?.rotationRateOrder ?? 'w3c';
  }

  private clearForwardLatch(): void {
    this.recentForwardPeak = 0;
    this.recentForwardTimeMs = -1000;
  }

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    if (this.lastBetaDeg !== null) this.refBetaDeg = this.lastBetaDeg;
    this.swordYawRad = 0;
    this.swordPitchRad = 0;
    this.clearForwardLatch();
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
    this.estGravity = { x: 0, y: 0, z: 9.81 };
    this.clearForwardLatch();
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

  private computeForwardAccel(
    normAccel: Vec3,
    orientationDeg: RawImuSample['orientationDeg'],
  ): number {
    if (orientationDeg && this.refHeadingRad !== null) {
      const b = orientationDeg.beta * DEG_TO_RAD;
      const g = orientationDeg.gamma * DEG_TO_RAD;
      const alphaRad = orientationDeg.alpha * DEG_TO_RAD;

      // Expected resting gravity in canonical device frame
      const gxDev = -Math.cos(b) * Math.sin(g) * 9.81;
      const gyDev = Math.sin(b) * 9.81;
      const gzDev = Math.cos(b) * Math.cos(g) * 9.81;

      const lax = normAccel.x - gxDev;
      const lay = normAccel.y - gyDev;
      const laz = normAccel.z - gzDev;

      // Rotate device linear accel into TV-relative horizontal plane (+ = toward TV/opponent)
      const dA = wrapAngle(alphaRad - this.refHeadingRad);
      const vx = Math.cos(g) * lax + Math.sin(g) * laz;
      const vy =
        Math.sin(b) * Math.sin(g) * lax +
        Math.cos(b) * lay -
        Math.sin(b) * Math.cos(g) * laz;
      return Math.sin(dA) * vx + Math.cos(dA) * vy;
    }

    // Fallback when orientationDeg is unavailable: low-pass gravity estimate
    this.estGravity.x = this.estGravity.x * 0.85 + normAccel.x * 0.15;
    this.estGravity.y = this.estGravity.y * 0.85 + normAccel.y * 0.15;
    this.estGravity.z = this.estGravity.z * 0.85 + normAccel.z * 0.15;
    const lay = normAccel.y - this.estGravity.y;
    const laz = normAccel.z - this.estGravity.z;
    return lay - laz * 0.55;
  }

  public processRawSample(sample: RawImuSample): ChambaraMotionOutput {
    let action: ChambaraActionPayload | null = null;
    const norm = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    const pitchRateDeg = norm.gyroRad.x * RAD_TO_DEG;
    const rollRateDeg = norm.gyroRad.y * RAD_TO_DEG;
    const yawRateDeg = norm.gyroRad.z * RAD_TO_DEG;

    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        const baseYaw = -wrapAngle(h - this.refHeadingRad);
        const leadYaw = clamp(-yawRateDeg * 0.0012, -0.25, 0.25);
        this.swordYawRad = clamp(baseYaw + leadYaw, -1.45, 1.45);
      }
      this.lastBetaDeg = sample.orientationDeg.beta;
      if (this.refBetaDeg === null) this.refBetaDeg = sample.orientationDeg.beta;
      const basePitch = (sample.orientationDeg.beta - this.refBetaDeg) * DEG_TO_RAD;
      const leadPitch = clamp(pitchRateDeg * 0.0012, -0.25, 0.25);
      this.swordPitchRad = clamp(basePitch + leadPitch, -1.30, 1.35);
      const baseRoll = (sample.orientationDeg.gamma || 0) * DEG_TO_RAD;
      const leadRoll = clamp(rollRateDeg * 0.0012, -0.25, 0.25);
      this.swordRollRad = clamp(baseRoll + leadRoll, -1.65, 1.65);
    }

    // 1. Guard stance while holding thumb
    if (sample.holdButton) {
      this.clearForwardLatch();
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
      this.clearForwardLatch();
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

    // 2. Track TV-world forward linear acceleration impulse (120ms latch window)
    const forwardAccel = this.computeForwardAccel(norm.accel, sample.orientationDeg);
    if (forwardAccel <= -3.5) {
      this.recentForwardPeak = 0;
    } else if (forwardAccel >= 1.5) {
      if (
        sample.timestampMs - this.recentForwardTimeMs > FORWARD_LATCH_WINDOW_MS ||
        forwardAccel >= this.recentForwardPeak
      ) {
        this.recentForwardPeak = forwardAccel;
        this.recentForwardTimeMs = sample.timestampMs;
      }
    }
    const activeForwardPeak =
      sample.timestampMs - this.recentForwardTimeMs <= FORWARD_LATCH_WINDOW_MS
        ? this.recentForwardPeak
        : 0;

    // 3. Strict forward-projected 3D sword slash (excludes pure wrist roll!)
    const swingGyroDeg = Math.hypot(yawRateDeg, pitchRateDeg);
    const absYaw = Math.abs(yawRateDeg);
    const absPitch = Math.abs(pitchRateDeg);
    const ready = sample.timestampMs - this.lastSlashMs >= SLASH_COOLDOWN_MS;

    let slashDir: ChambaraStrikeDir | null = null;
    let slashAngleRad = 0;

    if (ready) {
      if (swingGyroDeg >= 210 && activeForwardPeak >= 3.0) {
        if (absPitch > 1.3 * absYaw) {
          if (pitchRateDeg < 0) {
            slashDir = 'down';
            slashAngleRad = Math.PI / 2;
          } else if (activeForwardPeak >= 4.2) {
            // Rising cuts require stronger forward projection so lifting/windup never false-fires
            slashDir = 'up';
            slashAngleRad = Math.PI / 2;
          }
        } else if (absYaw > 1.3 * absPitch) {
          slashDir = yawRateDeg >= 0 ? 'left' : 'right';
          slashAngleRad = 0;
        } else {
          const goingRight = yawRateDeg < 0;
          slashDir = goingRight ? 'diag_dr' : 'diag_dl';
          const rawAng = Math.atan2(absPitch, absYaw);
          slashAngleRad = goingRight ? Math.PI - rawAng : rawAng;
        }
      } else if (activeForwardPeak >= 8.5 && forwardAccel >= 6.0) {
        slashDir = 'thrust';
        slashAngleRad = Math.PI / 2;
      }
    }

    if (slashDir !== null) {
      this.lastSlashMs = sample.timestampMs;
      const peakForPower = activeForwardPeak;
      this.clearForwardLatch();
      const power = clamp(0.45 + (swingGyroDeg / 380) * 0.38 + (peakForPower / 16) * 0.22, 0.45, 1.0);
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
