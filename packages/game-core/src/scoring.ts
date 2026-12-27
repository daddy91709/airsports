import {
  CHARACTER_CATALOG,
  DEFAULT_SLOT_THEME_COLORS,
  type CharacterId,
  type ThemeColorId,
  isValidCharacterId,
  isValidThemeColorId,
} from '@airsports/protocol';

export interface PlayerConfig {
  playerId: string;
  name: string;
  accountId?: string | null;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

export interface FrameDisplay {
  frameNumber: number; // 1..10
  rolls: number[];
  symbols: string[]; // 'X', '/', '-', '1'..'9'
  cumulativeScore: number | null;
  isComplete: boolean;
  isSplit?: boolean;
  /** 0-based indices within `symbols` that represent a USBC split leave (e.g. [0] or [1] in frame 10). */
  splitRollIndices?: number[];
}

export interface PlayerScoreState {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  frames: FrameDisplay[];
  totalScore: number;
  currentFrame: number; // 1..10 (10 when complete)
  currentRollInFrame: number; // 1..3
  isFinished: boolean;
}

export type BowlingCallout =
  | 'STRIKE!'
  | 'DOUBLE!'
  | 'TURKEY!'
  | 'SPARE!'
  | 'SPLIT SPARE!'
  | 'SPLIT!'
  | 'GUTTER'
  | null;

export interface RollRecordResult {
  playerId: string;
  frameNumber: number;
  rollInFrame: number;
  pinsKnockedThisRoll: number;
  isStrike: boolean;
  isSpare: boolean;
  isSplit: boolean;
  isSplitSpare: boolean;
  isGutter: boolean;
  frameEnded: boolean;
  needsFullRackReset: boolean;
  gameFinished: boolean;
  nextPlayerId: string;
  callout: BowlingCallout;
}

/**
 * USBC Rule 2h non-split pin connectivity graph:
 * Two standing pins are connected (NOT a split) only if they are direct diagonal
 * front-to-back neighbors (e.g. 2-4, 2-5, 3-5, 3-6, 4-7, 4-8, 5-8, 5-9, 6-9, 6-10)
 * or straight-behind double-wood/sleeper pairs (1-5, 2-8, 3-9).
 * Same-row horizontal pairs (2-3, 4-5, 5-6, 7-8, 8-9, 9-10) are NOT connected
 * because a pin immediately ahead of them is down (USBC Rule 2h(2), e.g., 5-6).
 */
const PIN_NON_SPLIT_NEIGHBORS: Readonly<Record<number, readonly number[]>> = {
  1: [2, 3, 5],
  2: [1, 4, 5, 8],
  3: [1, 5, 6, 9],
  4: [2, 7, 8],
  5: [1, 2, 3, 8, 9],
  6: [3, 9, 10],
  7: [4],
  8: [2, 4, 5],
  9: [3, 5, 6],
  10: [6],
};

/**
 * Official USBC split detection for a fresh-rack roll leave.
 * A split requires:
 * 1) Headpin (pin 1) is knocked down,
 * 2) At least 2 valid pins (2..10) remain standing,
 * 3) Standing pins form 2 or more disconnected clusters in the non-split adjacency graph.
 */
export function isUsbcSplit(standingPinNumbers: readonly number[]): boolean {
  const standing = new Set<number>();
  for (const n of standingPinNumbers) {
    if (Number.isInteger(n) && n >= 1 && n <= 10) {
      standing.add(n);
    }
  }
  if (standing.size < 2 || standing.has(1)) {
    return false;
  }

  const start = standing.values().next().value as number;
  const visited = new Set<number>([start]);
  const queue: number[] = [start];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = PIN_NON_SPLIT_NEIGHBORS[cur];
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (standing.has(next) && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return visited.size < standing.size;
}

interface InternalPlayer {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  rolls: number[];
  frameRolls: number[][]; // 10 frames
  frameSplitRolls: number[][]; // 10 frames: roll indices (0..2) that left a USBC split
  currentFrameIdx: number; // 0..9
  finished: boolean;
  consecutiveStrikes: number;
  pendingSplit: boolean;
}

/**
 * Official 10-frame bowling scoring engine supporting 1..N players.
 */
export class BowlingScorer {
  private players: InternalPlayer[] = [];
  private activePlayerIdx = 0;

  constructor(players: PlayerConfig[] = [{ playerId: 'p1', name: 'Player 1' }]) {
    this.reset(players);
  }

  public reset(players: PlayerConfig[]): void {
    const list: PlayerConfig[] =
      players.length > 0 ? players : [{ playerId: 'p1', name: 'Player 1' }];
    this.players = list.map((p, idx) => ({
      playerId: p.playerId,
      name: p.name,
      characterId: isValidCharacterId(p.characterId)
        ? p.characterId
        : CHARACTER_CATALOG[idx % CHARACTER_CATALOG.length]!.id,
      themeColor: isValidThemeColorId(p.themeColor)
        ? p.themeColor
        : DEFAULT_SLOT_THEME_COLORS[idx % DEFAULT_SLOT_THEME_COLORS.length]!,
      rolls: [],
      frameRolls: Array.from({ length: 10 }, () => []),
      frameSplitRolls: Array.from({ length: 10 }, () => []),
      currentFrameIdx: 0,
      finished: false,
      consecutiveStrikes: 0,
      pendingSplit: false,
    }));
    this.activePlayerIdx = 0;
  }

  public updatePlayerMetadata(
    playerId: string,
    meta: Partial<Pick<PlayerConfig, 'name' | 'characterId' | 'themeColor'>>,
  ): boolean {
    const player = this.players.find((p) => p.playerId === playerId);
    if (!player) return false;
    if (typeof meta.name === 'string' && meta.name.trim()) {
      player.name = meta.name.trim().slice(0, 18);
    }
    if (isValidCharacterId(meta.characterId)) {
      player.characterId = meta.characterId;
    }
    if (isValidThemeColorId(meta.themeColor)) {
      player.themeColor = meta.themeColor;
    }
    return true;
  }

  public getActivePlayer(): PlayerScoreState {
    return this.buildPlayerState(this.players[this.activePlayerIdx]!);
  }

  public isGameFinished(): boolean {
    return this.players.every((p) => p.finished);
  }

  public getScoreboard(): {
    activePlayerIndex: number;
    activePlayerId: string;
    isGameFinished: boolean;
    players: PlayerScoreState[];
  } {
    return {
      activePlayerIndex: this.activePlayerIdx,
      activePlayerId: this.players[this.activePlayerIdx]?.playerId ?? 'p1',
      isGameFinished: this.isGameFinished(),
      players: this.players.map((p) => this.buildPlayerState(p)),
    };
  }

  /**
   * Records a roll for the currently active player.
   * `pinsKnockedThisRoll` is the number of pins felled on this roll (0..remaining).
   * `standingPinNumbers` optionally lists USBC pin numbers (1..10) left standing for split detection.
   */
  public recordRoll(
    pinsKnockedThisRoll: number,
    standingPinNumbers?: readonly number[],
  ): RollRecordResult {
    const player = this.players[this.activePlayerIdx];
    if (!player) {
      throw new Error('No players registered in BowlingScorer');
    }
    if (player.finished) {
      throw new Error(`Player ${player.playerId} has already finished all 10 frames`);
    }

    const frameIdx = player.currentFrameIdx;
    const frameNumber = frameIdx + 1;
    const frame = player.frameRolls[frameIdx]!;
    const rollInFrame = frame.length + 1;

    const maxAllowed = this.getMaxPinsForCurrentRoll(frameIdx, frame);
    const isFreshRackRoll = maxAllowed === 10;
    const safePins = Number.isFinite(pinsKnockedThisRoll) ? pinsKnockedThisRoll : 0;
    const pins = Math.max(0, Math.min(maxAllowed, Math.round(safePins)));

    player.rolls.push(pins);
    frame.push(pins);

    let isStrike = false;
    let isSpare = false;
    let isSplit = false;
    let isSplitSpare = false;
    const isGutter = pins === 0;
    let frameEnded = false;
    let needsFullRackReset = false;

    if (frameIdx < 9) {
      // Frames 1..9
      if (rollInFrame === 1 && pins === 10) {
        isStrike = true;
        frameEnded = true;
        needsFullRackReset = true;
      } else if (rollInFrame === 2) {
        if ((frame[0] ?? 0) + pins === 10) {
          isSpare = true;
        }
        frameEnded = true;
        needsFullRackReset = true;
      } else {
        frameEnded = false;
        needsFullRackReset = false;
      }
    } else {
      // Frame 10
      const r1 = frame[0] ?? 0;
      const r2 = frame[1];
      const r3 = frame[2];

      if (rollInFrame === 1) {
        if (r1 === 10) {
          isStrike = true;
          needsFullRackReset = true;
        }
      } else if (rollInFrame === 2 && r2 !== undefined) {
        if (r1 === 10) {
          if (r2 === 10) {
            isStrike = true;
            needsFullRackReset = true;
          }
        } else if (r1 + r2 === 10) {
          isSpare = true;
          needsFullRackReset = true;
        } else {
          // Open 10th frame ends after roll 2
          frameEnded = true;
          needsFullRackReset = true;
        }
      } else if (rollInFrame === 3 && r3 !== undefined) {
        if (r3 === 10 && ((r1 === 10 && r2 === 10) || (r1 < 10 && r1 + (r2 ?? 0) === 10))) {
          isStrike = true;
        } else if (r1 === 10 && (r2 ?? 0) < 10 && (r2 ?? 0) + r3 === 10) {
          isSpare = true;
        }
        frameEnded = true;
        needsFullRackReset = true;
      }
    }

    // Track USBC splits & split-spare conversions
    if (isFreshRackRoll) {
      if (!isStrike && !frameEnded && standingPinNumbers && isUsbcSplit(standingPinNumbers)) {
        isSplit = true;
        player.pendingSplit = true;
        player.frameSplitRolls[frameIdx]!.push(rollInFrame - 1);
      } else {
        player.pendingSplit = false;
      }
    } else {
      if (isSpare && player.pendingSplit) {
        isSplitSpare = true;
      }
      player.pendingSplit = false;
    }

    if (isStrike) {
      player.consecutiveStrikes++;
    } else {
      player.consecutiveStrikes = 0;
    }

    if (frameEnded) {
      player.pendingSplit = false;
      if (frameIdx < 9) {
        player.currentFrameIdx++;
      } else {
        player.finished = true;
      }
      this.advanceToNextPlayer();
    }

    let callout: BowlingCallout = null;
    if (isStrike) {
      if (player.consecutiveStrikes >= 3) callout = 'TURKEY!';
      else if (player.consecutiveStrikes === 2) callout = 'DOUBLE!';
      else callout = 'STRIKE!';
    } else if (isSplitSpare) {
      callout = 'SPLIT SPARE!';
    } else if (isSpare) {
      callout = 'SPARE!';
    } else if (isSplit) {
      callout = 'SPLIT!';
    } else if (isGutter) {
      callout = 'GUTTER';
    }

    return {
      playerId: player.playerId,
      frameNumber,
      rollInFrame,
      pinsKnockedThisRoll: pins,
      isStrike,
      isSpare,
      isSplit,
      isSplitSpare,
      isGutter,
      frameEnded,
      needsFullRackReset,
      gameFinished: this.isGameFinished(),
      nextPlayerId: this.players[this.activePlayerIdx]?.playerId ?? player.playerId,
      callout,
    };
  }

  private getMaxPinsForCurrentRoll(frameIdx: number, frame: number[]): number {
    if (frameIdx < 9) {
      if (frame.length === 0) return 10;
      return 10 - (frame[0] ?? 0);
    }
    // Frame 10
    if (frame.length === 0) return 10;
    const r1 = frame[0] ?? 0;
    if (frame.length === 1) {
      return r1 === 10 ? 10 : 10 - r1;
    }
    const r2 = frame[1] ?? 0;
    if (r1 === 10) {
      return r2 === 10 ? 10 : 10 - r2;
    }
    // Must have been a spare on r1 + r2
    return 10;
  }

  private advanceToNextPlayer(): void {
    if (this.isGameFinished()) return;
    const count = this.players.length;
    for (let offset = 1; offset <= count; offset++) {
      const idx = (this.activePlayerIdx + offset) % count;
      if (!this.players[idx]?.finished) {
        this.activePlayerIdx = idx;
        return;
      }
    }
  }

  private buildPlayerState(player: InternalPlayer): PlayerScoreState {
    const frames: FrameDisplay[] = [];
    let runningTotal = 0;
    let rollCursor = 0;

    for (let f = 0; f < 10; f++) {
      const fr = player.frameRolls[f]!;
      const symbols = this.formatFrameSymbols(f, fr);
      let cumulativeScore: number | null = null;
      let isComplete = false;

      if (f < 9) {
        if (fr.length === 1 && fr[0] === 10) {
          isComplete = true;
          const b1 = player.rolls[rollCursor + 1];
          const b2 = player.rolls[rollCursor + 2];
          if (b1 !== undefined && b2 !== undefined) {
            runningTotal += 10 + b1 + b2;
            cumulativeScore = runningTotal;
          }
          rollCursor += 1;
        } else if (fr.length === 2) {
          isComplete = true;
          const sum = (fr[0] ?? 0) + (fr[1] ?? 0);
          if (sum === 10) {
            const b1 = player.rolls[rollCursor + 2];
            if (b1 !== undefined) {
              runningTotal += 10 + b1;
              cumulativeScore = runningTotal;
            }
          } else {
            runningTotal += sum;
            cumulativeScore = runningTotal;
          }
          rollCursor += 2;
        } else {
          rollCursor += fr.length;
        }
      } else {
        // Frame 10
        const r1 = fr[0];
        const r2 = fr[1];
        const r3 = fr[2];
        const hasBonus = r1 === 10 || (r1 !== undefined && r2 !== undefined && r1 + r2 === 10);
        if ((!hasBonus && fr.length === 2) || (hasBonus && fr.length === 3)) {
          isComplete = true;
          runningTotal += (r1 ?? 0) + (r2 ?? 0) + (r3 ?? 0);
          cumulativeScore = runningTotal;
        }
        rollCursor += fr.length;
      }

      const splitRolls = player.frameSplitRolls[f]!;
      frames.push({
        frameNumber: f + 1,
        rolls: [...fr],
        symbols,
        cumulativeScore,
        isComplete,
        isSplit: splitRolls.length > 0 || undefined,
        splitRollIndices: splitRolls.length > 0 ? [...splitRolls] : undefined,
      });
    }

    const totalScore = frames.reduce(
      (acc, f) => (f.cumulativeScore !== null ? f.cumulativeScore : acc),
      0,
    );
    const activeFrame = player.frameRolls[player.currentFrameIdx]!;

    return {
      playerId: player.playerId,
      name: player.name,
      characterId: player.characterId,
      themeColor: player.themeColor,
      frames,
      totalScore,
      currentFrame: player.currentFrameIdx + 1,
      currentRollInFrame: player.finished ? 0 : activeFrame.length + 1,
      isFinished: player.finished,
    };
  }

  private formatFrameSymbols(frameIdx: number, rolls: number[]): string[] {
    if (rolls.length === 0) return [];
    const fmt = (n: number): string => (n === 0 ? '-' : String(n));

    if (frameIdx < 9) {
      const r1 = rolls[0]!;
      if (r1 === 10) return ['X'];
      if (rolls.length === 1) return [fmt(r1)];
      const r2 = rolls[1]!;
      if (r1 + r2 === 10) return [fmt(r1), '/'];
      return [fmt(r1), fmt(r2)];
    }

    // Frame 10
    const out: string[] = [];
    const r1 = rolls[0]!;
    out.push(r1 === 10 ? 'X' : fmt(r1));
    if (rolls.length >= 2) {
      const r2 = rolls[1]!;
      if (r1 === 10) {
        out.push(r2 === 10 ? 'X' : fmt(r2));
      } else if (r1 + r2 === 10) {
        out.push('/');
      } else {
        out.push(fmt(r2));
      }
    }
    if (rolls.length >= 3) {
      const r2 = rolls[1]!;
      const r3 = rolls[2]!;
      if (r1 === 10) {
        if (r2 === 10) {
          out.push(r3 === 10 ? 'X' : fmt(r3));
        } else if (r2 + r3 === 10) {
          out.push('/');
        } else {
          out.push(fmt(r3));
        }
      } else {
        // r1 + r2 was a spare
        out.push(r3 === 10 ? 'X' : fmt(r3));
      }
    }
    return out;
  }
}
