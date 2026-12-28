export const DARTS_CONSTANTS = {
  /** Regulation dartboard front face Z coordinate (throwing oche at Z = 0). */
  BOARD_Z: -2.37,
  /** Regulation bullseye center height above floor (m). */
  BULL_Y: 1.73,
  /** Outer wooden cabinet surround radius (m). */
  BOARD_RADIUS: 0.2255,
  /** Inner double-ring outer radius (playable scoring surface, m). */
  DOUBLE_OUTER_R: 0.170,
  DOUBLE_INNER_R: 0.158,
  TRIPLE_OUTER_R: 0.107,
  TRIPLE_INNER_R: 0.095,
  OUTER_BULL_R: 0.0175,
  BULLSEYE_R: 0.0085,
  /** 5-round arcade party high-score format (3 darts per turn = 15 darts per player). */
  MAX_ROUNDS: 5,
  DARTS_PER_TURN: 3,
  FLIGHT_DURATION_S: 0.34,
  IMPACT_HOLD_S: 0.48,
  REACTION_IMPACT_HOLD_S: 1.45,
  TURN_END_HOLD_S: 1.75,
} as const;

/** Standard regulation dartboard sector order clockwise starting at 12 o'clock (+Y). */
export const DARTBOARD_SECTORS: readonly number[] = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

export type DartRing =
  | 'bullseye'
  | 'outer_bull'
  | 'triple'
  | 'double'
  | 'single'
  | 'miss';

export interface DartHitScore {
  score: number;
  sector: number;
  multiplier: 0 | 1 | 2 | 3;
  ring: DartRing;
  label: string;
}

export type DartsCallout =
  | '180!'
  | 'HIGH TON!'
  | 'BULLSEYE!'
  | 'TRIPLE!'
  | 'DOUBLE!'
  | 'BULL!'
  | 'MISS!';

/**
 * Computes exact regulation dartboard score from board-local `(x, y)` coordinates
 * relative to the bullseye `(0, 0)` where `+X` is right and `+Y` is up.
 */
export function scoreDartHit(x: number, y: number): DartHitScore {
  const r = Math.hypot(x, y);
  const C = DARTS_CONSTANTS;

  if (r <= C.BULLSEYE_R) {
    return { score: 50, sector: 25, multiplier: 2, ring: 'bullseye', label: 'BULL 50' };
  }
  if (r <= C.OUTER_BULL_R) {
    return { score: 25, sector: 25, multiplier: 1, ring: 'outer_bull', label: '25' };
  }
  if (r > C.DOUBLE_OUTER_R) {
    return { score: 0, sector: 0, multiplier: 0, ring: 'miss', label: 'MISS' };
  }

  // Clockwise angle from 12 o'clock (+Y)
  let deg = (Math.atan2(x, y) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  // Each sector spans 18 deg; sector 20 is centered at 0 deg ([-9°, +9°])
  const idx = Math.floor(((deg + 9) % 360) / 18);
  const sector = DARTBOARD_SECTORS[idx] ?? 20;

  if (r >= C.TRIPLE_INNER_R && r <= C.TRIPLE_OUTER_R) {
    return {
      score: sector * 3,
      sector,
      multiplier: 3,
      ring: 'triple',
      label: `T${sector}`,
    };
  }
  if (r >= C.DOUBLE_INNER_R && r <= C.DOUBLE_OUTER_R) {
    return {
      score: sector * 2,
      sector,
      multiplier: 2,
      ring: 'double',
      label: `D${sector}`,
    };
  }
  return {
    score: sector,
    sector,
    multiplier: 1,
    ring: 'single',
    label: String(sector),
  };
}
