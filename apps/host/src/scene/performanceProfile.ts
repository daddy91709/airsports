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

/**
 * Dynamic Resolution Scaling (DRS) controller for WebGLRenderer.
 * Steps pixelRatio down if sustained average FPS drops below 46, and steps back up
 * smoothly after 4 seconds at >= 57 FPS.
 */
export class DynamicResolutionController {
  private readonly ladder: number[];
  private levelIdx = 0;
  private accumTime = 0;
  private accumFrames = 0;
  private highFpsStreak = 0;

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
    this.accumFrames = 0;
    this.highFpsStreak = 0;
  }

  public recordFrame(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.accumTime += dt;
    this.accumFrames += 1;
    if (this.accumTime < 2.0) return;

    const avgFps = this.accumFrames / this.accumTime;
    this.accumTime = 0;
    this.accumFrames = 0;

    if (avgFps < 46 && this.levelIdx < this.ladder.length - 1) {
      this.levelIdx += 1;
      this.highFpsStreak = 0;
      this.renderer.setPixelRatio(this.ladder[this.levelIdx]!);
    } else if (avgFps >= 57 && this.levelIdx > 0) {
      this.highFpsStreak += 1;
      if (this.highFpsStreak >= 2) {
        this.levelIdx -= 1;
        this.highFpsStreak = 0;
        this.renderer.setPixelRatio(this.ladder[this.levelIdx]!);
      }
    } else {
      this.highFpsStreak = 0;
    }
  }
}
