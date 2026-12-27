import type { BowlReleasePayload, ControllerPhase } from '@airsports/protocol';

export type MotionPlatform = 'ios' | 'android' | 'generic';

export type RotationRateOrder = 'w3c' | 'chromium-xyz';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RawOrientationDeg {
  alpha: number; // Z-axis heading [0..360) deg
  beta: number;  // X-axis pitch [-180..180) deg
  gamma: number; // Y-axis roll [-90..90) deg
}

/**
 * Raw browser DeviceMotionEvent payload (platform-dependent signs & deg/s rotationRate).
 */
export interface RawImuSample {
  /** Timestamp in milliseconds (monotonic). */
  timestampMs: number;
  /** Raw accelerationIncludingGravity (m/s^2). */
  accelIncludingGravity: Vec3;
  /** Optional linear acceleration without gravity (m/s^2). */
  accelLinear?: Vec3 | null;
  /** Raw rotationRate in deg/s: alpha (Z), beta (X), gamma (Y). */
  rotationRateDegPerSec: {
    alpha: number; // around Z
    beta: number; // around X
    gamma: number; // around Y
  };
  /** Optional OS-fused DeviceOrientationEvent Euler angles in degrees. */
  orientationDeg?: RawOrientationDeg | null;
  /** Whether the user is currently holding the Hold-to-Bowl button. */
  holdButton: boolean;
}

/**
 * Canonical normalized IMU frame:
 * +X right, +Y top of phone, +Z out of screen; gravity = +9.81 along resting UP axis.
 * Gyro in rad/s right-handed about (X, Y, Z).
 */
export interface NormalizedImuSample {
  timestampMs: number;
  accel: Vec3;
  gyroRad: Vec3;
  orientationRad?: {
    alpha: number;
    beta: number;
    gamma: number;
  } | null;
  holdButton: boolean;
}

export interface CalibrationData {
  gyroBias: Vec3;
  restGravity: Vec3;
  restPitch: number;
  restRoll: number;
  restHeadingRad: number | null;
  quality: number; // 0..1
  sampleCount: number;
}

export interface MotionEngineOutput {
  phase: ControllerPhase;
  calibrationProgress: number; // 0..1
  calibrated: boolean;
  aimYaw: number;
  pitch: number;
  roll: number;
  swingProgress: number; // 0..1
  spinHint: number; // -1..1
  lateralOffsetM: number;
  release: BowlReleasePayload | null;
  fumbled: boolean;
  justCalibrated: CalibrationData | null;
}
