import { clamp } from '@airsports/protocol';
import { computeTipHeadingRad } from './calibrator.js';
import { wrapAngle } from './filters.js';
import type { RawImuSample } from './types.js';

const DEG_TO_RAD = Math.PI / 180;

/**
 * Aim for throws made with a held button: the phone heading aims while the button is up, the aim
 * stays locked while it is down, and releasing it reports how strong the movement was.
 */
export class HeldAim {
  private refHeadingRad: number | null = null;
  private lastHeadingRad: number | null = null;
  private aimOffsetRad = 0;
  private prevHold = false;

  public aimRad = 0;
  public lockedAimRad = 0;
  public peakGyro = 0;
  public peakAccel = 0;

  constructor(private readonly maxAimRad: number) {}

  public recenter(): void {
    if (this.lastHeadingRad !== null) this.refHeadingRad = this.lastHeadingRad;
    this.aimOffsetRad = 0;
    this.aimRad = 0;
    this.lockedAimRad = 0;
  }

  public setAim(rad: number): void {
    this.aimOffsetRad = clamp(rad, -this.maxAimRad, this.maxAimRad);
    this.aimRad = this.aimOffsetRad;
  }

  /** `aiming`: the wrist can still change the shot. `released`: the button went up on this sample. */
  public update(sample: RawImuSample): 'aiming' | 'holding' | 'released' {
    const wasHeld = this.prevHold;
    this.prevHold = sample.holdButton;

    if (sample.holdButton) {
      if (!wasHeld) {
        this.lockedAimRad = this.aimRad;
        this.peakGyro = 0;
        this.peakAccel = 0;
      } else {
        const { accelIncludingGravity: a, rotationRateDegPerSec: g } = sample;
        this.peakAccel = Math.max(this.peakAccel, Math.abs(Math.hypot(a.x, a.y, a.z) - 9.81));
        this.peakGyro = Math.max(this.peakGyro, Math.hypot(g.alpha, g.beta, g.gamma));
        this.aimRad = this.lockedAimRad;
      }
      return 'holding';
    }
    if (wasHeld) return 'released';

    if (sample.orientationDeg) {
      const h = computeTipHeadingRad(
        sample.orientationDeg.alpha * DEG_TO_RAD,
        sample.orientationDeg.beta * DEG_TO_RAD,
      );
      if (h !== null) {
        this.lastHeadingRad = h;
        this.refHeadingRad ??= h;
        this.aimRad = clamp(
          this.aimOffsetRad - wrapAngle(h - this.refHeadingRad),
          -this.maxAimRad,
          this.maxAimRad,
        );
      }
    }
    return 'aiming';
  }
}
