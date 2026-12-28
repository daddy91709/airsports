import { type ArcheryReleasePayload, type ControllerPhase, clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import type { RawImuSample } from './types.js';

export interface ArcheryMotionOutput {
  phase: ControllerPhase;
  normX: number; // -1..1
  normY: number; // -1..1
  aimX: number; // target meters (-0.72..+0.72)
  aimY: number;
  drawPower: number; // 0..1
  stability: number; // 0..1
  release: ArcheryReleasePayload | null;
  fumbled: boolean;
}

const DEG_TO_RAD = Math.PI / 180;
const AIM_RANGE_M = 0.72;
const FULL_DRAW_MS = 1050;
const FATIGUE_START_MS = 2400;
const MIN_DRAW_RELEASE = 0.25;

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Hold-to-Draw motion engine for Olympic Archery.
 * - Aim remains smoothly adjustable both before and while drawing the bowstring.
 * - Holding ramps `drawPower` 0 -> 1 over ~1.05s; holding past 2.4s gently adds breath sway.
 * - Releasing with `drawPower >= 0.25` fires an `ArcheryReleasePayload`.
 */
export class HoldToDrawEngine {
  private refHeadingRad: number | null = null;
  private refBetaDeg: number | null = null;
  private lastHeadingRad: number | null = null;
  private lastBetaDeg: number | null = null;

  private normX = 0;
  private normY = 0;
  private drawPower = 0;
  private stability = 1;
  private holdStartMs = 0;
  private prevHold = false;
  private phase: ControllerPhase = 'aiming';

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    if (this.lastBetaDeg !== null) this.refBetaDeg = this.lastBetaDeg;
    this.normX = 0;
    this.normY = 0;
  }

  public setManualAim(nx: number, ny: number): void {
    this.normX = clamp(nx, -1, 1);
    this.normY = clamp(ny, -1, 1);
  }

  public getAim(): { normX: number; normY: number; aimX: number; aimY: number; drawPower: number } {
    return {
      normX: this.normX,
      normY: this.normY,
      aimX: this.normX * AIM_RANGE_M,
      aimY: this.normY * AIM_RANGE_M,
      drawPower: this.drawPower,
    };
  }

  public processRawSample(sample: RawImuSample): ArcheryMotionOutput {
    let release: ArcheryReleasePayload | null = null;
    let fumbled = false;

    const holdPressed = sample.holdButton && !this.prevHold;
    const holdReleased = !sample.holdButton && this.prevHold;

    if (this.phase === 'released') {
      this.phase = 'aiming';
    }

    // Continuous 2D bow aiming (both idle and while drawing)
    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        if (this.refHeadingRad === null) this.refHeadingRad = h;
        this.normX = clamp(-wrapAngle(h - this.refHeadingRad) / 0.36, -1, 1);
      }
      this.lastBetaDeg = sample.orientationDeg.beta;
      if (this.refBetaDeg === null) this.refBetaDeg = sample.orientationDeg.beta;
      this.normY = clamp((sample.orientationDeg.beta - this.refBetaDeg) / 22, -1, 1);
    }

    if (holdPressed) {
      this.phase = 'backswing';
      this.holdStartMs = sample.timestampMs;
      this.drawPower = 0.08;
      this.stability = 1;
    } else if (sample.holdButton) {
      const heldMs = Math.max(0, sample.timestampMs - this.holdStartMs);
      this.phase = 'backswing';
      this.drawPower = clamp(heldMs / FULL_DRAW_MS, 0.08, 1);
      if (heldMs > FATIGUE_START_MS) {
        const overtime = (heldMs - FATIGUE_START_MS) / 1800;
        this.stability = clamp(1 - overtime * 0.45, 0.45, 1);
      } else {
        this.stability = 1;
      }
    } else if (holdReleased) {
      const finalDraw = this.drawPower;
      if (finalDraw >= MIN_DRAW_RELEASE) {
        release = {
          aimX: Number((this.normX * AIM_RANGE_M).toFixed(4)),
          aimY: Number((this.normY * AIM_RANGE_M).toFixed(4)),
          drawPower: Number(clamp(finalDraw, 0.25, 1).toFixed(3)),
          stability: Number(this.stability.toFixed(3)),
          source: 'imu',
          clientTimestampMs: sample.timestampMs,
        };
        this.phase = 'released';
      } else {
        fumbled = true;
        this.phase = 'aiming';
      }
      this.drawPower = 0;
      this.stability = 1;
    }

    this.prevHold = sample.holdButton;

    return {
      phase: this.phase,
      normX: this.normX,
      normY: this.normY,
      aimX: this.normX * AIM_RANGE_M,
      aimY: this.normY * AIM_RANGE_M,
      drawPower: this.drawPower,
      stability: this.stability,
      release,
      fumbled,
    };
  }
}
