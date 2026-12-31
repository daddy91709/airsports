import { clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

/** Shared baseline-relative pitch/roll tracker with 180-deg wraparound. */
export class TiltTracker {
  private b0: number | null = null;
  private g0: number | null = null;

  public reset(): void {
    this.b0 = null;
    this.g0 = null;
  }

  public delta(ori: RawImuSample['orientationDeg']): { db: number; dg: number; beta: number } | null {
    if (!ori) return null;
    if (this.b0 === null) this.b0 = ori.beta;
    if (this.g0 === null) this.g0 = ori.gamma;
    let dg = ori.gamma - this.g0;
    if (dg > 180) dg -= 360;
    if (dg < -180) dg += 360;
    return { db: ori.beta - this.b0, dg, beta: ori.beta };
  }

  public static dead(v: number, dz: number, scale: number): number {
    return Math.abs(v) < dz ? 0 : clamp(v / scale, -1, 1);
  }
}
