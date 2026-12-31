import { type ChefFlipActionPayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import { TiltTracker } from './tilt-tracker.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface ChefFlipMotionOutput {
  tiltX: number;
  tiltY: number;
  flip: ChefFlipActionPayload | null;
}

export class ChefFlipMotionEngine {
  private readonly p: MotionPlatform;
  private readonly o?: RotationRateOrder;
  private readonly tilt = new TiltTracker();
  private tiltX = 0;
  private tiltY = 0;
  private lastMs = -9999;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.p = opts?.platform ?? 'generic';
    this.o = opts?.rotationRateOrder;
  }

  public recenter(): void { this.tiltX = 0; this.tiltY = 0; this.tilt.reset(); }
  public setManualTilt(x: number, y: number): void { this.tiltX = clamp(x, -1, 1); this.tiltY = clamp(y, -1, 1); }
  public getTilt(): { tiltX: number; tiltY: number } { return { tiltX: this.tiltX, tiltY: this.tiltY }; }

  public createTouchFlip(power = 0.68, spinBoost = 1, dirX = this.tiltX, dirY = this.tiltY): ChefFlipActionPayload {
    return {
      power: clamp(power, 0.35, 1),
      spinBoost: clamp(Math.round(spinBoost), 1, 3),
      dirX: clamp(dirX, -1, 1),
      dirY: clamp(dirY, -1, 1),
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
  }

  public processRawSample(sample: RawImuSample): ChefFlipMotionOutput {
    const n = normalizeImuSample(sample, this.p, this.o);
    const d = this.tilt.delta(sample.orientationDeg);
    if (d) {
      this.tiltX += (TiltTracker.dead(d.dg, 3, 28) - this.tiltX) * 0.4;
      this.tiltY += (TiltTracker.dead(d.db, 3, 28) - this.tiltY) * 0.4;
    }
    const up = Math.max(Math.abs(n.accel.y) - 9.2, Math.abs(n.accel.z) - 8.5, Math.abs(n.gyroRad.x) * 1.45);
    let flip: ChefFlipActionPayload | null = null;
    if (up >= 7.2 && sample.timestampMs - this.lastMs >= 650) {
      this.lastMs = sample.timestampMs;
      const power = clamp(0.38 + clamp((up - 6.8) / 14, 0, 1) * 0.62, 0.38, 1);
      flip = {
        power,
        spinBoost: power >= 0.85 ? 3 : power >= 0.65 ? 2 : 1,
        dirX: clamp(this.tiltX * 1.15, -1, 1),
        dirY: clamp(this.tiltY * 1.15, -1, 1),
        source: 'imu',
        clientTimestampMs: sample.timestampMs,
      };
    }
    return { tiltX: this.tiltX, tiltY: this.tiltY, flip };
  }
}
