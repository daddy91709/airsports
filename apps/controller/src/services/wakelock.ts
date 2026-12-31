/**
 * Keeps the smartphone screen awake during play using the Screen Wake Lock API,
 * automatically re-acquiring when the page becomes visible again.
 */
export class WakeLockService {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;
  private boundVisibility = () => {
    if (document.visibilityState === 'visible' && this.wanted) {
      void this.acquire();
    }
  };

  constructor() {
    document.addEventListener('visibilitychange', this.boundVisibility);
  }

  public async enable(): Promise<boolean> {
    this.wanted = true;
    return this.acquire();
  }

  private async acquire(): Promise<boolean> {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return false;
    if (this.sentinel) return true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      // The player left, or a parallel request won, while this one was pending
      if (!this.wanted || this.sentinel) {
        await sentinel.release();
        return this.wanted;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
      });
      return true;
    } catch {
      return false;
    }
  }

  public async disable(): Promise<void> {
    this.wanted = false;
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // ignore
      }
      this.sentinel = null;
    }
  }

  public dispose(): void {
    document.removeEventListener('visibilitychange', this.boundVisibility);
    void this.disable();
  }
}
