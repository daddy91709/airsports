import {
  type ControllerPhase,
  type PingPongHandedness,
  type PingPongStrokePayload,
  type PingPongStrokeSide,
  clamp,
} from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import { normalizeImuSample } from './normalize.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface PingPongPaddleEngineConfig {
  platform?: MotionPlatform;
  rotationRateOrder?: RotationRateOrder;
  handedness?: PingPongHandedness;
}

export interface PingPongMotionOutput {
  phase: ControllerPhase;
  paddleX: number; // -1..+1 normalized table width
  paddleYaw: number; // -0.85..+0.85 rad
  paddlePitch: number; // -0.7..+0.7 rad
  paddleRoll: number; // -1.1..+1.1 rad
  strokeSide: PingPongStrokeSide;
  powerHeld: boolean;
  stroke: PingPongStrokePayload | null;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const STROKE_COOLDOWN_MS = 240;
const HEADING_HALF_RANGE_RAD = 0.48;
const EMA_ALPHA = 0.36;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Full 3D table tennis paddle motion engine:
 * - Cross-platform iOS Safari & Android Chrome IMU normalization
 * - Continuous live free paddle positioning (`paddleX`, `paddleYaw`, `paddlePitch`, `paddleRoll`)
 * - Right-handed & Left-handed forehand/backhand mirroring
 * - Hold + Swing high-risk Smash / Spin modifier (`powerModifier`)
 */
export class PingPongPaddleEngine {
  private readonly platform: MotionPlatform;
  private readonly rotationRateOrder: RotationRateOrder;
  private handedness: PingPongHandedness;

  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private refPitchRad: number | null = null;
  private lastPitchRad: number | null = null;

  private paddleX = 0;
  private paddleYaw = 0;
  private paddlePitch = 0;
  private paddleRoll = 0;
  private strokeSide: PingPongStrokeSide = 'forehand';
  private lastStrokeMs = -1000;

  constructor(config?: PingPongPaddleEngineConfig) {
    this.platform = config?.platform ?? 'generic';
    this.rotationRateOrder = config?.rotationRateOrder ?? 'w3c';
    this.handedness = config?.handedness ?? 'right';
  }

  public setHandedness(h: PingPongHandedness): void {
    this.handedness = h;
    const handSign = h === 'right' ? 1 : -1;
    this.strokeSide = this.paddleX * handSign >= -0.08 ? 'forehand' : 'backhand';
  }

  public getHandedness(): PingPongHandedness {
    return this.handedness;
  }

  public recenter(): void {
    this.refHeadingRad = this.lastHeadingRad;
    this.refPitchRad = this.lastPitchRad;
    this.paddleX = 0;
    this.paddleYaw = 0;
    this.paddlePitch = 0;
    this.paddleRoll = 0;
    this.strokeSide = 'forehand';
  }

  public reset(): void {
    this.lastStrokeMs = -1000;
    this.recenter();
  }

  public processRawSample(sample: RawImuSample): PingPongMotionOutput {
    const norm = normalizeImuSample(sample, this.platform, this.rotationRateOrder);
    const pitchRateDeg = norm.gyroRad.x * RAD_TO_DEG;
    const rollRateDeg = norm.gyroRad.y * RAD_TO_DEG;
    const yawRateDeg = norm.gyroRad.z * RAD_TO_DEG;

    const handSign = this.handedness === 'right' ? 1 : -1;

    // 1. Live free 3D paddle pose tracking from OS-fused orientation
    if (sample.orientationDeg) {
      const aRad = sample.orientationDeg.alpha * DEG_TO_RAD;
      const bRad = sample.orientationDeg.beta * DEG_TO_RAD;
      const gRad = sample.orientationDeg.gamma * DEG_TO_RAD;

      const h = computeTipHeadingRad(aRad, bRad);
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        const deltaH = wrapAngle(h - this.refHeadingRad);
        const rawX = clamp(-deltaH / HEADING_HALF_RANGE_RAD, -1, 1);
        const rawYaw = clamp(-deltaH * 1.45, -0.85, 0.85);
        this.paddleX += EMA_ALPHA * (rawX - this.paddleX);
        this.paddleYaw += EMA_ALPHA * (rawYaw - this.paddleYaw);
      }

      this.lastPitchRad = bRad;
      if (this.refPitchRad === null) this.refPitchRad = bRad;
      const deltaP = wrapAngle(bRad - this.refPitchRad);
      const rawPitch = clamp(deltaP * 1.05, -0.7, 0.7);
      const rawRoll = clamp(gRad * 0.9, -1.1, 1.1);
      this.paddlePitch += EMA_ALPHA * (rawPitch - this.paddlePitch);
      this.paddleRoll += EMA_ALPHA * (rawRoll - this.paddleRoll);
    }

    this.strokeSide = this.paddleX * handSign >= -0.08 ? 'forehand' : 'backhand';
    const powerHeld = Boolean(sample.holdButton);

    // 2. Forehand / Backhand swing detection
    const gyroMag = Math.hypot(pitchRateDeg, rollRateDeg, yawRateDeg);
    const dynAccel = Math.abs(Math.hypot(norm.accel.x, norm.accel.y, norm.accel.z) - 9.81);

    let stroke: PingPongStrokePayload | null = null;
    if (
      sample.timestampMs - this.lastStrokeMs >= STROKE_COOLDOWN_MS &&
      (gyroMag >= 135 || dynAccel >= 6.5)
    ) {
      this.lastStrokeMs = sample.timestampMs;

      // Determine forehand/backhand from swing direction when strong, else live paddle side
      const swingSide: PingPongStrokeSide =
        Math.abs(yawRateDeg) >= 45
          ? yawRateDeg * handSign >= 0
            ? 'forehand'
            : 'backhand'
          : this.strokeSide;
      this.strokeSide = swingSide;

      const aimX = clamp(-yawRateDeg / 280 + this.paddleYaw * 0.55, -1.1, 1.1);
      const power = clamp(0.45 + (gyroMag / 340) * 0.4 + (dynAccel / 16) * 0.2, 0.45, 1.0);
      const spin = clamp(rollRateDeg / 220 + this.paddleRoll * 0.35, -1, 1);
      const topspin = clamp(
        pitchRateDeg / 260 + (swingSide === 'forehand' ? 0.32 : 0.22) - this.paddlePitch * 0.35,
        -0.8,
        1.0,
      );

      stroke = {
        aimX: Number(aimX.toFixed(3)),
        power: Number(power.toFixed(3)),
        spin: Number(spin.toFixed(2)),
        topspin: Number(topspin.toFixed(2)),
        strokeSide: swingSide,
        powerModifier: powerHeld,
        paddleX: Number(this.paddleX.toFixed(3)),
        handedness: this.handedness,
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }

    return {
      phase: stroke ? 'released' : powerHeld ? 'downswing' : 'aiming',
      paddleX: Number(this.paddleX.toFixed(3)),
      paddleYaw: Number(this.paddleYaw.toFixed(3)),
      paddlePitch: Number(this.paddlePitch.toFixed(3)),
      paddleRoll: Number(this.paddleRoll.toFixed(3)),
      strokeSide: this.strokeSide,
      powerHeld,
      stroke,
    };
  }
}
