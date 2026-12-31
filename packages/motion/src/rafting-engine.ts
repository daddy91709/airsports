import { type RaftingStrokePayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import { TiltTracker } from './tilt-tracker.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface RaftingMotionOutput {
  steer: number;
  stroke: RaftingStrokePayload | null;
}

export class RaftingMotionEngine {
  private readonly p: MotionPlatform;
  private readonly o?: RotationRateOrder;
  private readonly tilt = new TiltTracker();
  private steer = 0;
  private lastMs = -9999;
  private lastSide: 'left' | 'right' = 'right';

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.p = opts?.platform ?? 'generic';
    this.o = opts?.rotationRateOrder;
  }

  public recenter(): void {
    this.steer = 0;
    this.tilt.reset();
  }
  public setManualSteer(s: number): void { this.steer = clamp(s, -1, 1); }
  public getSteer(): number { return this.steer; }

  public createTouchStroke(side: 'left' | 'right', power = 0.85): RaftingStrokePayload {
    this.lastSide = side;
    return { side, power: clamp(power, 0.35, 1), source: 'touch', clientTimestampMs: performance.now() };
  }

  public processRawSample(sample: RawImuSample): RaftingMotionOutput {
    const n = normalizeImuSample(sample, this.p, this.o);
    const d = this.tilt.delta(sample.orientationDeg);
    const dg = d ? d.dg : 0;
    if (d) this.steer += (TiltTracker.dead(dg, 5, 36) - this.steer) * 0.35;

    const lin = Math.max(0, Math.hypot(n.accel.x, n.accel.y, n.accel.z) - 9.81);
    const intensity = Math.max(lin, Math.hypot(n.gyroRad.x, n.gyroRad.y, n.gyroRad.z) * 1.8);
    let stroke: RaftingStrokePayload | null = null;
    if (intensity >= 5.6 && sample.timestampMs - this.lastMs >= 220) {
      this.lastMs = sample.timestampMs;
      const side: 'left' | 'right' =
        Math.abs(dg) >= 12 ? (dg < 0 ? 'left' : 'right') : Math.abs(n.gyroRad.y) >= 1.2 ? (n.gyroRad.y > 0 ? 'left' : 'right') : this.lastSide === 'left' ? 'right' : 'left';
      this.lastSide = side;
      stroke = { side, power: clamp(0.42 + ((intensity - 5.2) / 12) * 0.58, 0.42, 1), source: 'imu', clientTimestampMs: sample.timestampMs };
    }
    return { steer: this.steer, stroke };
  }
}
