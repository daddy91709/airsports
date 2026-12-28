import { type ControllerPhase, type DartReleasePayload, clamp } from '@airsports/protocol';
import { PointerTracker } from './pointer-tracker.js';
import type { RawImuSample } from './types.js';

export interface DartMotionOutput {
  phase: ControllerPhase;
  aimX: number; // -0.24..+0.24 meters on board
  aimY: number; // -0.24..+0.24 meters on board
  normX: number; // -1..+1
  normY: number; // -1..+1
  powerPreview: number; // 0..1
  release: DartReleasePayload | null;
  fumbled: boolean;
}

const BOARD_AIM_HALF_RANGE_M = 0.24;
const MIN_FLICK_ACCEL = 3.2;
const MIN_FLICK_GYRO_DEG = 105;
const COOLDOWN_MS = 320;

/**
 * Hold-to-Throw motion engine for Darts.
 * Reuses the cross-platform `PointerTracker` for 2D crosshair aiming, locks aim cleanly
 * when the player holds the throw pad, and triggers a ballistic dart release on a crisp
 * forward wrist flick + thumb release (with anti-fumble protection).
 */
export class HoldToDartEngine {
  private pointer = new PointerTracker({
    headingHalfRangeRad: 0.21,
    pitchHalfRangeRad: 0.17,
    emaAlpha: 0.56,
    deadband: 0.0005,
  });
  private aimX = 0;
  private aimY = 0;
  private lockedAimX = 0;
  private lockedAimY = 0;
  private phase: ControllerPhase = 'aiming';
  private prevHold = false;
  private peakAccel = 0;
  private peakGyroDeg = 0;
  private cooldownUntilMs = 0;

  public recenter(): void {
    this.pointer.recenter();
    this.aimX = 0;
    this.aimY = 0;
    this.lockedAimX = 0;
    this.lockedAimY = 0;
  }

  public setManualAim(normX: number, normY: number): { aimX: number; aimY: number } {
    const nx = clamp(normX, -1, 1);
    const ny = clamp(normY, -1, 1);
    this.aimX = nx * BOARD_AIM_HALF_RANGE_M;
    this.aimY = ny * BOARD_AIM_HALF_RANGE_M;
    this.pointer.setManualPosition(0.5 + nx * 0.48, 0.5 - ny * 0.48, 0);
    return { aimX: this.aimX, aimY: this.aimY };
  }

  public getAim(): { aimX: number; aimY: number; normX: number; normY: number } {
    return {
      aimX: this.aimX,
      aimY: this.aimY,
      normX: clamp(this.aimX / BOARD_AIM_HALF_RANGE_M, -1, 1),
      normY: clamp(this.aimY / BOARD_AIM_HALF_RANGE_M, -1, 1),
    };
  }

  public processRawSample(sample: RawImuSample): DartMotionOutput {
    let release: DartReleasePayload | null = null;
    let fumbled = false;

    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (sample.timestampMs < this.cooldownUntilMs) {
      this.prevHold = sample.holdButton;
      return this.buildOutput(release, fumbled);
    }

    if (this.phase === 'released') {
      this.phase = 'aiming';
    }

    // Track 2D aim while NOT holding the throw pad
    if (!sample.holdButton && !holdReleased && sample.orientationDeg) {
      const ptr = this.pointer.updateOrientation(sample.orientationDeg);
      const nx = clamp((ptr.x - 0.5) / 0.48, -1, 1);
      const ny = clamp((0.5 - ptr.y) / 0.48, -1, 1);
      this.aimX = nx * BOARD_AIM_HALF_RANGE_M;
      this.aimY = ny * BOARD_AIM_HALF_RANGE_M;
    }

    if (holdPressed) {
      this.phase = 'backswing';
      this.lockedAimX = this.aimX;
      this.lockedAimY = this.aimY;
      this.peakAccel = 0;
      this.peakGyroDeg = 0;
    }

    if (sample.holdButton) {
      this.phase = 'downswing';
      const ax = sample.accelIncludingGravity.x;
      const ay = sample.accelIncludingGravity.y;
      const az = sample.accelIncludingGravity.z;
      const dynAccel = Math.abs(Math.hypot(ax, ay, az) - 9.81);
      const gyroMag = Math.hypot(
        sample.rotationRateDegPerSec.alpha,
        sample.rotationRateDegPerSec.beta,
        sample.rotationRateDegPerSec.gamma,
      );
      if (dynAccel > this.peakAccel) this.peakAccel = dynAccel;
      if (gyroMag > this.peakGyroDeg) this.peakGyroDeg = gyroMag;
      this.aimX = this.lockedAimX;
      this.aimY = this.lockedAimY;
    }

    if (holdReleased) {
      const hasEnoughEnergy =
        this.peakAccel >= MIN_FLICK_ACCEL || this.peakGyroDeg >= MIN_FLICK_GYRO_DEG;
      if (!hasEnoughEnergy) {
        fumbled = true;
        this.phase = 'aiming';
      } else {
        const accelScore = clamp((this.peakAccel - 2.0) / 14.0, 0, 1);
        const gyroScore = clamp((this.peakGyroDeg - 90.0) / 360.0, 0, 1);
        const power = clamp(0.42 + Math.max(accelScore, gyroScore) * 0.56, 0.35, 1.0);
        const stability = clamp(0.88 - Math.abs(power - 0.74) * 0.55, 0.50, 0.88);
        release = {
          aimX: Number(this.lockedAimX.toFixed(4)),
          aimY: Number(this.lockedAimY.toFixed(4)),
          power: Number(power.toFixed(3)),
          stability: Number(stability.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
        this.phase = 'released';
        this.cooldownUntilMs = sample.timestampMs + COOLDOWN_MS;
      }
      this.peakAccel = 0;
      this.peakGyroDeg = 0;
    }

    this.prevHold = sample.holdButton;
    return this.buildOutput(release, fumbled);
  }

  private buildOutput(release: DartReleasePayload | null, fumbled: boolean): DartMotionOutput {
    const accelPreview = clamp(this.peakAccel / 12, 0, 1);
    const gyroPreview = clamp(this.peakGyroDeg / 320, 0, 1);
    return {
      phase: this.phase,
      aimX: this.aimX,
      aimY: this.aimY,
      normX: clamp(this.aimX / BOARD_AIM_HALF_RANGE_M, -1, 1),
      normY: clamp(this.aimY / BOARD_AIM_HALF_RANGE_M, -1, 1),
      powerPreview: Math.max(accelPreview, gyroPreview),
      release,
      fumbled,
    };
  }
}
