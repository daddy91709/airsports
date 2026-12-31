import { type JetSkiActionPayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import { TiltTracker } from './tilt-tracker.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface JetSkiMotionOutput {
  steer: number;
  throttle: number;
  action: JetSkiActionPayload | null;
}

export class JetSkiMotionEngine {
  private readonly p: MotionPlatform;
  private readonly o?: RotationRateOrder;
  private readonly tilt = new TiltTracker();
  private steer = 0;
  private throttle = 0.85;
  private lastMs = -9999;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.p = opts?.platform ?? 'generic';
    this.o = opts?.rotationRateOrder;
  }

  public recenter(): void { this.steer = 0; this.throttle = 0.85; this.tilt.reset(); }
  public setManualInput(s: number, th = 0.9): void { this.steer = clamp(s, -1, 1); this.throttle = clamp(th, 0.4, 1); }
  public getOutput(): { steer: number; throttle: number } { return { steer: this.steer, throttle: this.throttle }; }

  public createTouchAction(kind: 'jump' | 'boost', power = 0.9): JetSkiActionPayload {
    return { kind, power: clamp(power, 0.4, 1), source: 'touch', clientTimestampMs: performance.now() };
  }

  public processRawSample(sample: RawImuSample): JetSkiMotionOutput {
    const n = normalizeImuSample(sample, this.p, this.o);
    const d = this.tilt.delta(sample.orientationDeg);
    if (d) {
      const rs = Math.abs(d.beta) > 68 ? clamp(-n.accel.x / 6.8, -1, 1) : TiltTracker.dead(d.dg, 4, 32);
      this.steer += (rs - this.steer) * 0.38;
      this.throttle += (clamp(0.85 - d.db / 65, 0.45, 1) - this.throttle) * 0.25;
    }
    const up = Math.max(Math.abs(n.accel.y) - 9.2, Math.abs(n.accel.z) - 8.5, Math.abs(n.gyroRad.x) * 1.7);
    let action: JetSkiActionPayload | null = null;
    if (up >= 6.8 && sample.timestampMs - this.lastMs >= 550) {
      this.lastMs = sample.timestampMs;
      action = { kind: 'jump', power: clamp(0.5 + ((up - 6.5) / 11) * 0.5, 0.5, 1), source: 'imu', clientTimestampMs: sample.timestampMs };
    }
    return { steer: this.steer, throttle: this.throttle, action };
  }
}
