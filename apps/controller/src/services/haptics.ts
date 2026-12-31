import type { HapticPattern } from '@airsports/protocol';

const VIBRATE_PATTERNS: Record<HapticPattern, number | number[]> = {
  connected: [25, 40, 25],
  calibrated: [35, 30, 55],
  hold: 18,
  release: [45, 20, 25],
  pin_hit: 22,
  strike: [60, 40, 80, 40, 120],
  spare: [45, 35, 75],
  gutter: [90, 50, 40],
  fumble: [15, 25, 15],
};

/**
 * Cross-platform tactile feedback:
 * - Android: `navigator.vibrate()`
 * - iOS Safari fallback: tiny Web Audio tactile tick + visual flash hook
 */
export class HapticsService {
  private audioCtx: AudioContext | null = null;
  private onPulse?: (pattern: HapticPattern) => void;

  constructor(onPulse?: (pattern: HapticPattern) => void) {
    this.onPulse = onPulse;
  }

  public unlock(): void {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      try {
        this.audioCtx = new Ctx();
      } catch {
        this.audioCtx = null;
      }
    }
  }

  public trigger(pattern: HapticPattern): void {
    this.onPulse?.(pattern);
    // Browsers block vibration until the first tap, e.g. when a reloaded page rejoins by itself
    if (navigator.userActivation?.hasBeenActive === false) return;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(VIBRATE_PATTERNS[pattern]);
        return;
      } catch {
        // fall through to audio fallback
      }
    }

    // iOS / desktop Web Audio micro-feedback fallback
    this.playAudioFallback(pattern);
  }

  private playAudioFallback(pattern: HapticPattern): void {
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const freqMap: Record<HapticPattern, number> = {
      connected: 520,
      calibrated: 660,
      hold: 240,
      release: 420,
      pin_hit: 310,
      strike: 880,
      spare: 700,
      gutter: 160,
      fumble: 200,
    };

    osc.type = pattern === 'gutter' || pattern === 'fumble' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freqMap[pattern], now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (pattern === 'strike' ? 0.22 : 0.08));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (pattern === 'strike' ? 0.24 : 0.09));
  }
}
