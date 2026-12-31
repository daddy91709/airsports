import type * as THREE from 'three';

const LOW_POWER_TV_UA_RE =
  /Silk\/|AFT[A-Z0-9]+|Android TV|GoogleTV|SMART-TV|SmartTV|Tizen|Web0S|CrKey/i;

export function detectLowPowerTvDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const perf = params.get('perf')?.toLowerCase();
  if (perf === 'low') return true;
  if (perf === 'high') return false;
  return LOW_POWER_TV_UA_RE.test(navigator.userAgent || '');
}

/** Consecutive 2 s windows at full frame rate required before raising the resolution. */
const MIN_STEP_UP_STREAK = 2;
const MAX_STEP_UP_STREAK = 32;

/**
 * Dynamic Resolution Scaling (DRS) controller for WebGLRenderer.
 * Steps pixelRatio down if sustained average FPS drops below 46, and steps back up after
 * 4 seconds at the display's own refresh rate (capped at 60, so 50 Hz TVs recover too).
 * Each step up that has to be undone doubles the wait before the next attempt.
 */
export class DynamicResolutionController {
  private readonly ladder: number[];
  private levelIdx = 0;
  private accumTime = 0;
  private frameTimes: number[] = [];
  private highFpsStreak = 0;
  private stepUpStreak = MIN_STEP_UP_STREAK;
  private steppedUp = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    public readonly isLowPowerTv: boolean,
  ) {
    if (isLowPowerTv) {
      this.ladder = [1.0, 0.85, 0.72];
    } else {
      const nativeDpr =
        typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
      const raw = [Number(nativeDpr.toFixed(2)), 1.0, 0.85, 0.75];
      this.ladder = [];
      for (const d of raw) {
        if (!this.ladder.some((x) => Math.abs(x - d) < 0.03)) {
          this.ladder.push(d);
        }
      }
      if (this.ladder.length === 0) {
        this.ladder.push(1.0);
      }
    }
    this.renderer.setPixelRatio(this.ladder[0]!);
  }

  public getCurrentPixelRatio(): number {
    return this.ladder[this.levelIdx]!;
  }

  public resetWindow(): void {
    this.accumTime = 0;
    this.frameTimes = [];
    this.highFpsStreak = 0;
  }

  public recordFrame(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.accumTime += dt;
    this.frameTimes.push(dt);
    if (this.accumTime < 2.0) return;

    const avgFps = this.frameTimes.length / this.accumTime;
    const sorted = this.frameTimes.sort((a, b) => a - b);
    const refreshHz = Math.min(60, 1 / sorted[Math.floor(sorted.length / 4)]!);
    this.accumTime = 0;
    this.frameTimes = [];

    if (avgFps < 46 && this.levelIdx < this.ladder.length - 1) {
      if (this.steppedUp) this.stepUpStreak = Math.min(this.stepUpStreak * 2, MAX_STEP_UP_STREAK);
      this.steppedUp = false;
      this.highFpsStreak = 0;
      this.setLevel(this.levelIdx + 1);
    } else if (avgFps >= 46 && avgFps >= refreshHz * 0.95 && this.levelIdx > 0) {
      this.highFpsStreak += 1;
      if (this.highFpsStreak >= this.stepUpStreak) {
        this.steppedUp = true;
        this.highFpsStreak = 0;
        this.setLevel(this.levelIdx - 1);
      }
    } else {
      this.highFpsStreak = 0;
    }
  }

  private setLevel(idx: number): void {
    this.levelIdx = idx;
    this.renderer.setPixelRatio(this.ladder[idx]!);
  }
}
