import { clamp } from '@airsports/protocol';
import { PointerTracker } from './pointer-tracker.js';
import type { RawImuSample } from './types.js';

export interface AirHockeyMalletOutput {
  normX: number; // -1..+1 across table width
  normY: number; // -1..+1 front-to-back within player's own half
}

/**
 * Direct, low-latency 2D mallet steering engine for Air Hockey.
 * Maps gentle wrist tilt (IMU) or direct touch drag onto table coordinates.
 */
export class AirHockeyMalletEngine {
  private pointer = new PointerTracker({
    headingHalfRangeRad: 0.34,
    pitchHalfRangeRad: 0.28,
    emaAlpha: 0.54,
    deadband: 0.0004,
  });
  private normX = 0;
  private normY = 0;

  public recenter(): void {
    this.pointer.recenter();
    this.normX = 0;
    this.normY = 0;
  }

  public setManualPosition(normX: number, normY: number): AirHockeyMalletOutput {
    this.normX = clamp(normX, -1, 1);
    this.normY = clamp(normY, -1, 1);
    this.pointer.setManualPosition(0.5 + this.normX * 0.48, 0.5 - this.normY * 0.48, 0);
    return { normX: this.normX, normY: this.normY };
  }

  public getPosition(): AirHockeyMalletOutput {
    return { normX: this.normX, normY: this.normY };
  }

  public processRawSample(sample: RawImuSample): AirHockeyMalletOutput {
    if (sample.orientationDeg) {
      const ptr = this.pointer.updateOrientation(sample.orientationDeg);
      this.normX = clamp((ptr.x - 0.5) / 0.48, -1, 1);
      this.normY = clamp((0.5 - ptr.y) / 0.48, -1, 1);
    }
    return { normX: this.normX, normY: this.normY };
  }
}
