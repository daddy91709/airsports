/**
 * Monotonic sequence guard for unordered/unreliable IMU packets.
 * Drops stale or duplicate packets so jittery UDP/SCTP delivery never rewinds aim.
 */
export class SequenceGuard {
  private lastSeq = -1;
  private droppedCount = 0;
  private acceptedCount = 0;

  /**
   * Returns true if `seq` is strictly newer than the last accepted sequence number.
   */
  public accept(seq: number): boolean {
    if (!Number.isInteger(seq) || seq < 0) {
      this.droppedCount++;
      return false;
    }
    if (seq <= this.lastSeq) {
      this.droppedCount++;
      return false;
    }
    this.lastSeq = seq;
    this.acceptedCount++;
    return true;
  }

  public getStats(): { lastSeq: number; accepted: number; dropped: number } {
    return {
      lastSeq: this.lastSeq,
      accepted: this.acceptedCount,
      dropped: this.droppedCount,
    };
  }

  public reset(): void {
    this.lastSeq = -1;
    this.droppedCount = 0;
    this.acceptedCount = 0;
  }
}
