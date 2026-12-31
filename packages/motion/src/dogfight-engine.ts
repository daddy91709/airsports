import { clamp } from '@airsports/protocol';
import { normalizeImuSample } from './normalize.js';
import { TiltTracker } from './tilt-tracker.js';
import type { MotionPlatform, RawImuSample, RotationRateOrder } from './types.js';

export interface DogfightControlOutput {
  roll: number;
  pitch: number;
  firing: boolean;
}

export class DogfightMotionEngine {
  private readonly p: MotionPlatform;
  private readonly o?: RotationRateOrder;
  private readonly tilt = new TiltTracker();
  private roll = 0;
  private pitch = 0;
  private firing = false;

  constructor(opts?: { platform?: MotionPlatform; rotationRateOrder?: RotationRateOrder }) {
    this.p = opts?.platform ?? 'generic';
    this.o = opts?.rotationRateOrder;
  }

  public recenter(): void { this.roll = 0; this.pitch = 0; this.tilt.reset(); }
  public setManualInput(r: number, p: number, f = this.firing): DogfightControlOutput {
    this.roll = clamp(r, -1, 1); this.pitch = clamp(p, -1, 1); this.firing = f;
    return this.getOutput();
  }
  public setFiring(f: boolean): void { this.firing = f; }
  public getOutput(): DogfightControlOutput { return { roll: this.roll, pitch: this.pitch, firing: this.firing }; }

  public processRawSample(sample: RawImuSample): DogfightControlOutput {
    this.firing = Boolean(sample.holdButton);
    const n = normalizeImuSample(sample, this.p, this.o);
    const d = this.tilt.delta(sample.orientationDeg);
    if (d) {
      const rr = Math.abs(d.beta) > 68 ? clamp(-n.accel.x / 6.8, -1, 1) : TiltTracker.dead(d.dg, 5, 34);
      this.roll += (rr - this.roll) * 0.35;
      this.pitch += (TiltTracker.dead(d.db, 5, 28) - this.pitch) * 0.35;
    }
    return this.getOutput();
  }
}
