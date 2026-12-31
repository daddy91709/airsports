import { type SumoShovePayload, clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import { TiltTracker } from './tilt-tracker.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface SumoMotionOutput {
  moveX: number;
  moveZ: number;
  shove: SumoShovePayload | null;
}

export class SumoMotionEngine {
  private readonly p: MotionPlatform;
  private readonly o?: RotationRateOrder;
  private readonly tilt = new TiltTracker();
  private moveX = 0;
  private moveZ = 0;
  private lastMs = -9999;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.p = opts?.platform ?? 'generic';
    this.o = opts?.rotationRateOrder;
  }

  public recenter(): void { this.moveX = 0; this.moveZ = 0; this.tilt.reset(); }
  public setManualMove(x: number, z: number): void { this.moveX = clamp(x, -1, 1); this.moveZ = clamp(z, -1, 1); }
  public getMove(): { moveX: number; moveZ: number } { return { moveX: this.moveX, moveZ: this.moveZ }; }

  public createTouchShove(dx = this.moveX, dz = this.moveZ, power = 0.9): SumoShovePayload {
    const l = Math.hypot(dx, dz);
    return { dirX: clamp(l > 0.12 ? dx / l : 0, -1, 1), dirZ: clamp(l > 0.12 ? dz / l : 0, -1, 1), power: clamp(power, 0.4, 1), source: 'touch', clientTimestampMs: performance.now() };
  }

  public processRawSample(sample: RawImuSample): SumoMotionOutput {
    const n = normalizeImuSample(sample, this.p, this.o);
    const d = this.tilt.delta(sample.orientationDeg);
    if (d) {
      this.moveX += (TiltTracker.dead(d.dg, 4, 28) - this.moveX) * 0.38;
      this.moveZ += (TiltTracker.dead(d.db, 4, 26) - this.moveZ) * 0.38;
    }
    const thrust = Math.max(Math.max(0, Math.hypot(n.accel.x, n.accel.y, n.accel.z) - 9.81), Math.abs(n.gyroRad.x) * 1.9);
    let shove: SumoShovePayload | null = null;
    if (thrust >= 7.8 && sample.timestampMs - this.lastMs >= 750) {
      this.lastMs = sample.timestampMs;
      const l = Math.hypot(this.moveX, this.moveZ);
      shove = { dirX: l > 0.15 ? this.moveX / l : 0, dirZ: l > 0.15 ? this.moveZ / l : 0, power: clamp(0.55 + ((thrust - 7.5) / 10) * 0.45, 0.55, 1), source: 'imu', clientTimestampMs: sample.timestampMs };
    }
    return { moveX: this.moveX, moveZ: this.moveZ, shove };
  }
}
