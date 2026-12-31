import { clamp } from '@airsports/protocol';
import type { Vec3 } from './types.js';

/**
 * Exponential Moving Average (EMA) low-pass filter for 3D sensor vectors.
 */
export class EmaVec3 {
  private initialized = false;
  private state: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(private readonly alpha: number) {}

  public reset(initial?: Vec3): void {
    if (initial) {
      this.state = { ...initial };
      this.initialized = true;
    } else {
      this.initialized = false;
      this.state = { x: 0, y: 0, z: 0 };
    }
  }

  public update(input: Vec3): Vec3 {
    if (!this.initialized) {
      this.state = { ...input };
      this.initialized = true;
      return { ...this.state };
    }
    const a = this.alpha;
    this.state.x += a * (input.x - this.state.x);
    this.state.y += a * (input.y - this.state.y);
    this.state.z += a * (input.z - this.state.z);
    return { ...this.state };
  }

  public value(): Vec3 {
    return { ...this.state };
  }
}

/** Same angle in [-PI, PI]. */
export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Complementary orientation filter fusing high-frequency gyro integration
 * with low-frequency accelerometer tilt reference.
 */
export class ComplementaryOrientationFilter {
  private pitch = 0;
  private roll = 0;
  private yaw = 0;
  private initialized = false;

  constructor(
    private readonly gyroWeight = 0.96,
    private readonly yawLeakPerSec = 0.35,
  ) {}

  public reset(pitch = 0, roll = 0, yaw = 0): void {
    this.pitch = pitch;
    this.roll = roll;
    this.yaw = yaw;
    this.initialized = true;
  }

  public recenterYaw(): void {
    this.yaw = 0;
  }

  public update(
    accel: Vec3,
    gyroRad: Vec3,
    dtSeconds: number,
    options?: { leakYaw?: boolean; gravityMag?: number; freezeYaw?: boolean },
  ): { pitch: number; roll: number; yaw: number } {
    const accelMag = Math.hypot(accel.x, accel.y, accel.z);
    const accelPitch = Math.atan2(accel.y, Math.hypot(accel.x, accel.z) || 1e-6);
    const accelRoll = Math.atan2(-accel.x, accel.z || 1e-6);

    if (!this.initialized) {
      this.pitch = accelPitch;
      this.roll = rollOrZero(accelRoll);
      this.yaw = 0;
      this.initialized = true;
      return { pitch: this.pitch, roll: this.roll, yaw: this.yaw };
    }

    const dt = clamp(dtSeconds, 0, 0.1);

    // Attenuate accelerometer gravity correction during high linear swing acceleration
    // so centrifugal / tangential forces never corrupt pitch or roll estimates.
    const refG = options?.gravityMag ?? 9.81;
    const dynamicAccel = Math.abs(accelMag - refG);
    const accelTrust = clamp(1 - dynamicAccel / 3.0, 0, 1);
    const alphaPitch = (1 - this.gyroWeight) * accelTrust;

    // Roll from atan2(-ax, az) is singular/flips ±π when az <= 0 (phone tilted past vertical in backswing).
    // Gate roll gravity correction smoothly to 0 when az is small or negative.
    const rollZTrust = clamp((accel.z - 1.5) / 3.5, 0, 1);
    const alphaRoll = alphaPitch * rollZTrust;

    const gyroPitch = wrapAngle(this.pitch + gyroRad.x * dt);
    const gyroRoll = wrapAngle(this.roll + gyroRad.y * dt);

    // Use shortest angular delta to avoid ±π branch-cut wraparound jumps
    this.pitch = wrapAngle(gyroPitch + alphaPitch * wrapAngle(accelPitch - gyroPitch));
    this.roll = wrapAngle(gyroRoll + alphaRoll * wrapAngle(accelRoll - gyroRoll));

    // Pure Z-axis yaw (pointing tip left/right like a TV remote).
    // Explicitly excludes gyroRad.x (tip up/down) and gyroRad.y (long-axis roll)
    // so neither pitch nor wrist roll can hijack left/right aiming.
    // When freezeYaw is set (Hold-to-Bowl pressed), direction stays strictly locked.
    if (!options?.freezeYaw) {
      this.yaw += gyroRad.z * dt;
      if (options?.leakYaw) {
        this.yaw *= Math.exp(-this.yawLeakPerSec * dt);
      }
      this.yaw = clamp(this.yaw, -0.45, 0.45);
    }

    return { pitch: this.pitch, roll: this.roll, yaw: this.yaw };
  }
}

function rollOrZero(val: number): number {
  return Number.isFinite(val) ? val : 0;
}
