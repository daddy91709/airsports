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
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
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
