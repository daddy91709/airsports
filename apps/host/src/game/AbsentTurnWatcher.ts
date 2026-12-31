import { PLACEHOLDER_PLAYER_ID } from './sports/shared.js';

/** Time a dropped player has to come back before the host plays their turn. */
export const ABSENT_GRACE_SEC = 15;
/** Delay for each further move while the same player is still away. */
export const ABSENT_REPEAT_SEC = 1.5;

export class AbsentTurnWatcher {
  private waitedSec = 0;
  private waitingFor: string | null = null;
  private readonly standIns = new Set<string>();

  public reset(): void {
    this.waitedSec = 0;
    this.waitingFor = null;
    this.standIns.clear();
  }

  /** Returns true when the host should play for `awaitedId` now. */
  public update(dt: number, awaitedId: string | null, connectedIds: readonly string[]): boolean {
    for (const id of connectedIds) this.standIns.delete(id);
    if (
      awaitedId === null ||
      awaitedId === PLACEHOLDER_PLAYER_ID ||
      connectedIds.length === 0 ||
      connectedIds.includes(awaitedId)
    ) {
      this.waitedSec = 0;
      this.waitingFor = null;
      return false;
    }
    if (this.waitingFor !== awaitedId) {
      this.waitingFor = awaitedId;
      this.waitedSec = 0;
    }
    this.waitedSec += dt;
    if (this.waitedSec < (this.standIns.has(awaitedId) ? ABSENT_REPEAT_SEC : ABSENT_GRACE_SEC)) return false;
    this.waitedSec = 0;
    this.standIns.add(awaitedId);
    return true;
  }
}
