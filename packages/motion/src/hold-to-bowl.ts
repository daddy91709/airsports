import { type BowlReleasePayload, type ControllerPhase, clamp } from '@airsports/protocol';
import { MotionCalibrator, computeTipHeadingRad } from './calibrator.js';
import { ComplementaryOrientationFilter, EmaVec3 } from './filters.js';
import { normalizeImuSample } from './normalize.js';
import type {
  CalibrationData,
  MotionEngineOutput,
  MotionPlatform,
  NormalizedImuSample,
  RawImuSample,
  RotationRateOrder,
} from './types.js';

export interface HoldToBowlConfig {
  platform?: MotionPlatform;
  /** Override browser `DeviceMotionEvent.rotationRate` axis ordering (`w3c` vs `chromium-xyz`). */
  rotationRateOrder?: RotationRateOrder;
  /** Minimum forward pitch angular velocity (rad/s) required to treat release as a real swing. */
  minForwardOmegaRad?: number;
  /** Minimum peak swing energy required to avoid fumble false-positives. */
  minSwingEnergy?: number;
  /** Cooldown in ms after a release before a new throw can begin. */
  releaseCooldownMs?: number;
}

const DEFAULT_CONFIG: Required<HoldToBowlConfig> = {
  platform: 'generic',
  rotationRateOrder: 'w3c',
  minForwardOmegaRad: 1.7,
  minSwingEnergy: 0.11,
  releaseCooldownMs: 450,
};

/**
 * Full motion pipeline:
 * Raw IMU -> Platform Normalization -> 0.6s Calibration -> EMA + Complementary Filter
 * -> Hold-to-Bowl Anti-Fumble State Machine -> Bowling Release Parameter Extraction.
 */
export class HoldToBowlEngine {
  private config: Required<HoldToBowlConfig>;
  private calibrator = new MotionCalibrator();
  private accelEma = new EmaVec3(0.32);
  private gyroEma = new EmaVec3(0.45);
  private orientation = new ComplementaryOrientationFilter(0.96, 0.35);

  private calibration: CalibrationData | null = null;
  private phase: ControllerPhase = 'idle';
  private lastTimestampMs: number | null = null;
  private cooldownUntilMs = 0;

  // Aim & lateral offset
  private lateralOffsetM = 0;
  private aimYaw = 0;
  private pitch = 0;
  private roll = 0;
  private refHeadingRad: number | null = null;
  private lastValidHeadingRad: number | null = null;
  private prevOriBeta: number | null = null;
  private prevOriGamma: number | null = null;
  private oriBetaRateEma = 0;
  private oriGammaRateEma = 0;

  // Swing telemetry accumulated during backswing + downswing
  private backswingPeakOmega = 0;
  private backswingDurationMs = 0;
  private downswingPeakOmega = 0;
  private downswingPeakAccel = 0;
  private downswingWristTwistSum = 0;
  private downswingSamples = 0;
  private lockedAimYaw = 0;
  private downswingIdleMs = 0;
  private swingProgress = 0;
  private prevHoldButton = false;

  constructor(config?: HoldToBowlConfig) {
    const platform = config?.platform ?? DEFAULT_CONFIG.platform;
    const rotationRateOrder =
      config?.rotationRateOrder ?? (platform === 'android' ? 'chromium-xyz' : 'w3c');
    this.config = { ...DEFAULT_CONFIG, ...config, platform, rotationRateOrder };
  }

  public setPlatform(platform: MotionPlatform, rotationRateOrder?: RotationRateOrder): void {
    this.config.platform = platform;
    if (rotationRateOrder) {
      this.config.rotationRateOrder = rotationRateOrder;
    }
  }

  public startCalibration(): void {
    this.calibrator.start();
    this.phase = 'calibrating';
    this.resetSwingMetrics();
  }

  public isCalibrated(): boolean {
    return this.calibration !== null;
  }

  public getCalibration(): CalibrationData | null {
    return this.calibration;
  }

  public nudgeLateral(deltaM: number): number {
    this.lateralOffsetM = clamp(this.lateralOffsetM + deltaM, -0.42, 0.42);
    return this.lateralOffsetM;
  }

  public setLateralOffset(offsetM: number): void {
    this.lateralOffsetM = clamp(offsetM, -0.42, 0.42);
  }

  public recenterAim(): void {
    if (this.lastValidHeadingRad !== null) {
      this.refHeadingRad = this.lastValidHeadingRad;
    }
    this.orientation.recenterYaw();
    this.aimYaw = 0;
  }

  public processRawSample(raw: RawImuSample): MotionEngineOutput {
    const normalized = normalizeImuSample(
      raw,
      this.config.platform,
      this.config.rotationRateOrder,
    );
    return this.processNormalizedSample(normalized);
  }

  public processNormalizedSample(sample: NormalizedImuSample): MotionEngineOutput {
    const dtMs =
      this.lastTimestampMs === null ? 16.67 : clamp(sample.timestampMs - this.lastTimestampMs, 1, 100);
    const dtSec = dtMs / 1000;
    this.lastTimestampMs = sample.timestampMs;

    let justCalibrated: CalibrationData | null = null;
    let release: BowlReleasePayload | null = null;
    let fumbled = false;

    // 1. Calibration state
    if (this.calibrator.isActive()) {
      this.phase = 'calibrating';
      const done = this.calibrator.push(sample);
      if (done) {
        this.calibration = done;
        justCalibrated = done;
        this.accelEma.reset(done.restGravity);
        this.gyroEma.reset({ x: 0, y: 0, z: 0 });
        this.orientation.reset(done.restPitch, done.restRoll, 0);
        this.refHeadingRad = done.restHeadingRad;
        this.lastValidHeadingRad = done.restHeadingRad;
        this.prevOriBeta = null;
        this.prevOriGamma = null;
        this.oriBetaRateEma = 0;
        this.oriGammaRateEma = 0;
        this.phase = 'idle';
      }
      this.prevHoldButton = sample.holdButton;
      return this.buildOutput(sample.timestampMs, release, fumbled, justCalibrated);
    }

    // Auto-start calibration if never calibrated
    if (!this.calibration) {
      this.startCalibration();
      this.calibrator.push(sample);
      this.prevHoldButton = sample.holdButton;
      return this.buildOutput(sample.timestampMs, release, fumbled, justCalibrated);
    }

    // 2. Bias removal + EMA filtering
    const unbiasedGyro = {
      x: sample.gyroRad.x - this.calibration.gyroBias.x,
      y: sample.gyroRad.y - this.calibration.gyroBias.y,
      z: sample.gyroRad.z - this.calibration.gyroBias.z,
    };

    const filtAccel = this.accelEma.update(sample.accel);
    const filtGyro = this.gyroEma.update(unbiasedGyro);

    // Linear acceleration magnitude relative to gravity
    const gravityMag = Math.hypot(
      this.calibration.restGravity.x,
      this.calibration.restGravity.y,
      this.calibration.restGravity.z,
    );
    const accelMag = Math.hypot(filtAccel.x, filtAccel.y, filtAccel.z);
    const dynamicAccel = Math.abs(accelMag - gravityMag);

    // 3. Complementary orientation filter (fallback) + OS-fused DeviceOrientationEvent primary path
    const isAimLocked = this.phase !== 'idle' || sample.holdButton;
    const orient = this.orientation.update(filtAccel, filtGyro, dtSec, {
      leakYaw: false,
      gravityMag,
      freezeYaw: isAimLocked,
    });
    const gyroSpeedMag = Math.hypot(filtGyro.x, filtGyro.y, filtGyro.z);

    let swingPitchRate = filtGyro.x;
    let wristTwistRate = filtGyro.y + filtGyro.z * 0.25;
    let effectiveForwardOmega = filtGyro.x;

    if (sample.orientationRad) {
      const ori = sample.orientationRad;
      const heading = computeTipHeadingRad(ori.alpha, ori.beta);
      if (heading !== null) {
        this.lastValidHeadingRad = heading;
        if (this.refHeadingRad === null) {
          this.refHeadingRad = heading;
        }
      }
      if (!isAimLocked && this.lastValidHeadingRad !== null && this.refHeadingRad !== null) {
        const deltaHeading = wrapAngle(this.lastValidHeadingRad - this.refHeadingRad);
        this.aimYaw = clamp(-deltaHeading, -0.25, 0.25);
      }

      this.pitch = wrapAngle(ori.beta - this.calibration.restPitch);
      this.roll = wrapAngle(ori.gamma - this.calibration.restRoll);

      if (this.prevOriBeta !== null && this.prevOriGamma !== null) {
        const rawBetaRate = clamp(wrapAngle(ori.beta - this.prevOriBeta) / dtSec, -18, 18);
        const rawGammaRate = clamp(wrapAngle(ori.gamma - this.prevOriGamma) / dtSec, -18, 18);
        this.oriBetaRateEma += 0.45 * (rawBetaRate - this.oriBetaRateEma);
        this.oriGammaRateEma += 0.45 * (rawGammaRate - this.oriGammaRateEma);
      }
      this.prevOriBeta = ori.beta;
      this.prevOriGamma = ori.gamma;

      swingPitchRate = this.oriBetaRateEma;
      wristTwistRate = this.oriGammaRateEma;
      effectiveForwardOmega = Math.max(swingPitchRate, gyroSpeedMag * 0.85);
    } else {
      this.pitch = orient.pitch - this.calibration.restPitch;
      this.roll = orient.roll - this.calibration.restRoll;
      this.aimYaw = clamp(-orient.yaw, -0.25, 0.25);
    }

    // 4. Cooldown after release
    if (this.phase === 'released') {
      if (sample.timestampMs >= this.cooldownUntilMs && !sample.holdButton) {
        this.phase = 'idle';
        // In OS-fused orientation mode, keep TV heading anchored across the whole match!
        // Only re-zero yaw in gyro-only fallback mode.
        if (this.refHeadingRad === null) {
          this.orientation.recenterYaw();
          this.aimYaw = 0;
        }
      }
      this.prevHoldButton = sample.holdButton;
      return this.buildOutput(sample.timestampMs, release, fumbled, justCalibrated);
    }

    // 5. Hold-to-Bowl Anti-Fumble State Machine
    const holdPressed = sample.holdButton && !this.prevHoldButton;
    const holdReleased = !sample.holdButton && this.prevHoldButton;

    if (this.phase === 'idle') {
      this.swingProgress = 0;
      if (sample.holdButton || holdPressed) {
        this.phase = 'aiming';
        this.resetSwingMetrics();
        this.lockedAimYaw = this.aimYaw;
      }
    } else if (this.phase === 'aiming') {
      this.swingProgress = 0.08;
      if (holdReleased || !sample.holdButton) {
        // Anti-fumble: released button without swinging -> cancel harmlessly
        fumbled = true;
        this.phase = 'idle';
        this.resetSwingMetrics();
      } else if (swingPitchRate < -1.15) {
        // Pendulum arm moving backward
        this.phase = 'backswing';
        this.backswingPeakOmega = Math.abs(swingPitchRate);
        this.backswingDurationMs = dtMs;
      } else if (swingPitchRate > 2.4 && dynamicAccel > 2.8) {
        // Direct forward throw without pronounced backswing
        this.phase = 'downswing';
        this.accumulateDownswing(effectiveForwardOmega, wristTwistRate, dynamicAccel);
      }
    } else if (this.phase === 'backswing') {
      this.backswingDurationMs += dtMs;
      if (swingPitchRate < 0) {
        this.backswingPeakOmega = Math.max(this.backswingPeakOmega, Math.abs(swingPitchRate));
      }
      this.swingProgress = clamp(0.15 + (this.backswingPeakOmega / 5.5) * 0.35, 0.15, 0.5);

      if (swingPitchRate > 1.35) {
        // Forward pendulum swing started!
        this.phase = 'downswing';
        this.accumulateDownswing(effectiveForwardOmega, wristTwistRate, dynamicAccel);
      } else if (holdReleased || !sample.holdButton) {
        // Anti-fumble: dropped thumb during backswing before swinging forward
        fumbled = true;
        this.phase = 'idle';
        this.resetSwingMetrics();
      }
    } else if (this.phase === 'downswing') {
      if (swingPitchRate > 0.4) {
        this.accumulateDownswing(effectiveForwardOmega, wristTwistRate, dynamicAccel);
        this.downswingIdleMs = 0;
      } else {
        this.downswingIdleMs += dtMs;
      }
      const energy = this.computeSwingEnergy();
      this.swingProgress = clamp(0.5 + energy * 0.5, 0.5, 1.0);

      if (holdReleased || !sample.holdButton) {
        if (
          this.downswingPeakOmega >= this.config.minForwardOmegaRad &&
          energy >= this.config.minSwingEnergy
        ) {
          release = this.extractReleasePayload(sample.timestampMs, energy);
          this.phase = 'released';
          this.cooldownUntilMs = sample.timestampMs + this.config.releaseCooldownMs;
          this.swingProgress = 1;
        } else {
          // Weak swing fumble -> cancel cleanly
          fumbled = true;
          this.phase = 'idle';
          this.resetSwingMetrics();
        }
      } else if (this.downswingIdleMs > 550) {
        // Player swung forward, paused/aborted without releasing -> reset back to aiming
        // so lifting thumb later cancels harmlessly instead of firing a phantom ball.
        this.phase = 'aiming';
        this.resetSwingMetrics();
      }
    }

    this.prevHoldButton = sample.holdButton;
    return this.buildOutput(sample.timestampMs, release, fumbled, justCalibrated);
  }

  private accumulateDownswing(
    forwardOmega: number,
    wristTwistRate: number,
    dynamicAccel: number,
  ): void {
    this.downswingPeakOmega = Math.max(this.downswingPeakOmega, forwardOmega);
    this.downswingPeakAccel = Math.max(this.downswingPeakAccel, dynamicAccel);
    this.downswingWristTwistSum += wristTwistRate;
    this.downswingSamples++;
  }

  private computeSwingEnergy(): number {
    // Normalized 0..1 swing intensity blending peak forward angular rate and dynamic acceleration
    const omegaNorm = clamp((this.downswingPeakOmega - 1.3) / 7.2, 0, 1);
    const accelNorm = clamp((this.downswingPeakAccel - 0.8) / 13.5, 0, 1);
    const backswingBonus = clamp(this.backswingPeakOmega / 7.5, 0, 0.2);
    return clamp(omegaNorm * 0.65 + accelNorm * 0.35 + backswingBonus * 0.2, 0, 1);
  }

  private extractReleasePayload(timestampMs: number, energy: number): BowlReleasePayload {
    const speedMps = clamp(3.8 + energy * 7.4, 3.8, 11.2);
    const avgTwistRad =
      this.downswingSamples > 0 ? this.downswingWristTwistSum / this.downswingSamples : 0;

    // Combine deliberate wrist twist during downswing + release roll angle into side-spin RPM
    // Negative twist (counter-clockwise wrist turn by right-hander) -> negative spinRpm (hooks left)
    const rawSpinRpm = avgTwistRad * 115 + this.roll * 140;
    const spinRpm = clamp(Math.abs(rawSpinRpm) < 28 ? 0 : rawSpinRpm, -480, 480);

    // Aim direction stays strictly locked to the value captured when Hold-to-Bowl was pressed
    const aimAngleRad = clamp(this.lockedAimYaw, -0.24, 0.24);

    // Late/high upward pitch at release introduces slight loft
    const loft = clamp((this.pitch - 0.35) / 0.9, 0, 0.75);

    return {
      speedMps: Number(speedMps.toFixed(3)),
      aimAngleRad: Number(aimAngleRad.toFixed(4)),
      lateralOffsetM: Number(this.lateralOffsetM.toFixed(4)),
      spinRpm: Number(spinRpm.toFixed(1)),
      loft: Number(loft.toFixed(3)),
      source: 'imu',
      clientTimestampMs: timestampMs,
    };
  }

  private resetSwingMetrics(): void {
    this.backswingPeakOmega = 0;
    this.backswingDurationMs = 0;
    this.downswingPeakOmega = 0;
    this.downswingPeakAccel = 0;
    this.downswingWristTwistSum = 0;
    this.downswingSamples = 0;
    this.downswingIdleMs = 0;
    this.swingProgress = 0;
  }

  private buildOutput(
    timestampMs: number,
    release: BowlReleasePayload | null,
    fumbled: boolean,
    justCalibrated: CalibrationData | null,
  ): MotionEngineOutput {
    return {
      phase: this.phase,
      calibrationProgress: this.calibrator.getProgress(timestampMs),
      calibrated: this.calibration !== null,
      aimYaw: this.aimYaw,
      pitch: this.pitch,
      roll: this.roll,
      swingProgress: this.swingProgress,
      spinHint: clamp(this.roll / 0.85, -1, 1),
      lateralOffsetM: this.lateralOffsetM,
      release,
      fumbled,
      justCalibrated,
    };
  }
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
