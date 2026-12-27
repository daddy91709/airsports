/**
 * USBC-grounded dimensions (meters, kilograms, seconds) and physics tuning constants.
 * Coordinate system: +X right, +Y up, -Z down the lane from foul line (z = 0) to headpin (z = -18.29).
 */
export const BOWLING_CONSTANTS = {
  FIXED_DT: 1 / 120,
  MAX_ACCUMULATED_DT: 0.1,
  GRAVITY: -9.81,

  // USBC Lane
  LANE_LENGTH: 18.29, // 60 ft foul line to headpin center
  LANE_WIDTH: 1.05, // ~41.5 inches
  LANE_HALF_WIDTH: 0.525,
  LANE_DECK_END_Z: -19.35, // behind 4th row pins
  APPROACH_START_Z: 1.8,
  GUTTER_WIDTH: 0.24,
  GUTTER_FLOOR_Y: -0.095,
  PIT_BACK_Z: -20.25,
  PIT_FLOOR_Y: -0.36,

  // Piecewise Oil / Dry Pattern (40ft house shot)
  OIL_END_DISTANCE: 12.2,
  OIL_TRANSITION_LENGTH: 1.2,
  OIL_FRICTION: 0.015,
  DRY_FRICTION: 0.28,
  HOOK_GRIP_GAIN: 3.1,

  // USBC Bowling Ball (~15 lb)
  BALL_RADIUS: 0.1085,
  BALL_MASS: 6.8,
  BALL_START_Z: -0.15,
  BALL_MIN_SPEED: 3.5,
  BALL_MAX_SPEED: 11.5,
  BALL_MAX_LATERAL_OFFSET: 0.42,
  BALL_MAX_AIM_RAD: 0.26,
  BALL_MAX_SPIN_RPM: 520,

  // USBC Bowling Pin
  PIN_HEIGHT: 0.381,
  PIN_MAX_RADIUS: 0.0603,
  PIN_BASE_RADIUS: 0.032,
  PIN_MASS: 1.53,
  PIN_SPACING: 0.3048, // 12 inches center-to-center
  PIN_ROW_SPACING: 0.3048 * (Math.sqrt(3) / 2), // ~0.26396m
  PIN_FALLEN_TILT_RAD: (28 * Math.PI) / 180,
  PIN_FALLEN_Y_THRESHOLD: -0.05,

  // Roll lifecycle timings
  SETTLE_VELOCITY_THRESHOLD: 0.18,
  SETTLE_ANGULAR_THRESHOLD: 0.45,
  SETTLE_HOLD_SECONDS: 0.55,
  MAX_ROLL_SECONDS: 6.5,
  SWEEP_DURATION_SECONDS: 2.5,
} as const;

export interface PinPlacement {
  pinNumber: number; // 1..10
  x: number;
  z: number;
}

/**
 * Standard 10-pin equilateral triangle rack (USBC numbering 1..10).
 * Row 1: 1 (headpin)
 * Row 2: 2, 3
 * Row 3: 4, 5, 6
 * Row 4: 7, 8, 9, 10
 */
export function getStandardPinRack(): PinPlacement[] {
  const s = BOWLING_CONSTANTS.PIN_SPACING;
  const r = BOWLING_CONSTANTS.PIN_ROW_SPACING;
  const z0 = -BOWLING_CONSTANTS.LANE_LENGTH;

  return [
    { pinNumber: 1, x: 0, z: z0 },
    { pinNumber: 2, x: -0.5 * s, z: z0 - r },
    { pinNumber: 3, x: 0.5 * s, z: z0 - r },
    { pinNumber: 4, x: -1.0 * s, z: z0 - 2 * r },
    { pinNumber: 5, x: 0, z: z0 - 2 * r },
    { pinNumber: 6, x: 1.0 * s, z: z0 - 2 * r },
    { pinNumber: 7, x: -1.5 * s, z: z0 - 3 * r },
    { pinNumber: 8, x: -0.5 * s, z: z0 - 3 * r },
    { pinNumber: 9, x: 0.5 * s, z: z0 - 3 * r },
    { pinNumber: 10, x: 1.5 * s, z: z0 - 3 * r },
  ];
}
