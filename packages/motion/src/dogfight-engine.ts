import { clamp } from '@airsports/protocol';
import type { RawImuSample } from './types.js';

export interface DogfightControlOutput {
  /** -1 (bank left) .. +1 (bank right). */
  roll: number;
  /** -1 (dive down) .. +1 (climb up). */
  pitch: number;
  firing: boolean;
}

/**
 * Continuous tilt-to-fly motion engine for Sky Dogfight.
 * Maps phone roll (gamma) to banking/turning and pitch (beta) to climb/dive with smooth deadzone.
 */
export class DogfightMotionEngine {
  private roll = 0;
  private pitch = 0;
  private firing = false;
  private baseBeta: number | null = null;
  private baseGamma: number | null = null;

  public recenter(): void {
    this.roll = 0;
    this.pitch = 0;
    this.baseBeta = null;
    this.baseGamma = null;
  }

  public setManualInput(roll: number, pitch: number, firing = this.firing): DogfightControlOutput {
    this.roll = clamp(roll, -1, 1);
    this.pitch = clamp(pitch, -1, 1);
    this.firing = firing;
    return { roll: this.roll, pitch: this.pitch, firing: this.firing };
  }

  public setFiring(firing: boolean): void {
    this.firing = firing;
  }

  public getOutput(): DogfightControlOutput {
    return { roll: this.roll, pitch: this.pitch, firing: this.firing };
  }

  public processRawSample(sample: RawImuSample): DogfightControlOutput {
    this.firing = Boolean(sample.holdButton);
    if (sample.orientationDeg) {
      const beta = sample.orientationDeg.beta;
      const gamma = sample.orientationDeg.gamma;
      if (this.baseBeta === null) this.baseBeta = beta;
      if (this.baseGamma === null) this.baseGamma = gamma;

      let dGamma = gamma - this.baseGamma;
      if (dGamma > 180) dGamma -= 360;
      if (dGamma < -180) dGamma += 360;
      const dBeta = beta - this.baseBeta;

      const rawRoll = Math.abs(dGamma) < 4 ? 0 : clamp(dGamma / 34, -1, 1);
      const rawPitch = Math.abs(dBeta) < 4 ? 0 : clamp(dBeta / 28, -1, 1);

      // Silky EMA smoothing to prevent hand tremor from wobbling the plane
      this.roll += (rawRoll - this.roll) * 0.35;
      this.pitch += (rawPitch - this.pitch) * 0.35;
    }
    return { roll: this.roll, pitch: this.pitch, firing: this.firing };
  }
}
