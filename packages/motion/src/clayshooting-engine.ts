import { clamp } from '@airsports/protocol';
import { PointerTracker } from './pointer-tracker.js';
import type { RawImuSample } from './types.js';

export interface ClayShootingAimOutput {
  normX: number; // -1..+1 horizontal aim across trap field
  normY: number; // -1..+1 vertical aim across sky arc
}

/**
 * Pinpoint tracking aim engine for Clay Pigeon Shooting.
 * Maps smooth wrist pointing (IMU) or direct touch drag onto sky reticle coordinates.
 * Zero artificial spread: precision is controlled solely by player tracking + subtle game tremor.
 */
export class ClayShootingEngine {
  private pointer = new PointerTracker({
    headingHalfRangeRad: 0.44,
    pitchHalfRangeRad: 0.30,
    emaAlpha: 0.50,
    deadband: 0.0003,
  });
  private normX = 0;
  private normY = 0;

  public recenter(): void {
    this.pointer.recenter();
    this.normX = 0;
    this.normY = 0;
  }

  public setManualAim(normX: number, normY: number): ClayShootingAimOutput {
    this.normX = clamp(normX, -1, 1);
    this.normY = clamp(normY, -1, 1);
    this.pointer.setManualPosition(0.5 + this.normX * 0.48, 0.5 - this.normY * 0.48, 0);
    return { normX: this.normX, normY: this.normY };
  }

  public getAim(): ClayShootingAimOutput {
    return { normX: this.normX, normY: this.normY };
  }

  public processRawSample(sample: RawImuSample): ClayShootingAimOutput {
    if (sample.orientationDeg) {
      const ptr = this.pointer.updateOrientation(sample.orientationDeg);
      this.normX = clamp((ptr.x - 0.5) / 0.48, -1, 1);
      this.normY = clamp((0.5 - ptr.y) / 0.48, -1, 1);
    }
    return { normX: this.normX, normY: this.normY };
  }
}
