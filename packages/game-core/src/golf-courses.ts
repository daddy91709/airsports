export const GOLF_CONSTANTS = {
  BALL_RADIUS: 0.045,
  CUP_RADIUS: 0.088,
  CUP_CAPTURE_DIST: 0.082,
  CUP_MAX_CAPTURE_SPEED: 3.6,
  MAX_PUTT_SPEED_MPS: 7.4,
  MIN_PUTT_SPEED_MPS: 1.1,
  RAIL_HEIGHT: 0.16,
  RAIL_THICKNESS: 0.10,
  FIXED_DT: 1 / 120,
} as const;

export interface FloorRect {
  x: number;
  z: number;
  w: number;
  d: number;
  y?: number;
  /** Optional slope angle around X (positive tilts +Z higher, negative tilts -Z higher). */
  slopeXRad?: number;
}

export interface RailWall {
  x: number;
  z: number;
  length: number;
  y?: number;
  height?: number;
  thickness?: number;
  /** Rotation around Y in radians (0 = aligned along X axis). */
  rotY?: number;
  color?: string;
}

export interface BumperPost {
  x: number;
  z: number;
  radius: number;
  y?: number;
  height?: number;
  color?: string;
}

export interface WaterHazardRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface MovingObstacleDef {
  id: string;
  kind: 'windmill_blade' | 'sliding_gate';
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  speed: number;
  amplitude: number; // for sliding_gate X range
  phaseOffset?: number;
}

export interface GolfHoleDefinition {
  number: number; // 1..5
  name: string;
  par: number;
  teePos: { x: number; z: number; y: number };
  cupPos: { x: number; z: number; y: number };
  defaultAimRad: number;
  floorRects: FloorRect[];
  walls: RailWall[];
  bumpers: BumperPost[];
  waterHazards: WaterHazardRect[];
  movingObstacles: MovingObstacleDef[];
  hasWindmill?: boolean;
  windmillPos?: { x: number; z: number };
}

export function evalMovingObstaclePose(
  obs: MovingObstacleDef,
  timeSec: number,
): { x: number; y: number; z: number; rotZ: number } {
  const phase = obs.phaseOffset ?? 0;
  if (obs.kind === 'windmill_blade') {
    return {
      x: obs.x,
      y: obs.y,
      z: obs.z,
      rotZ: timeSec * obs.speed + phase,
    };
  }
  return {
    x: obs.x + Math.sin(timeSec * obs.speed + phase) * obs.amplitude,
    y: obs.y,
    z: obs.z,
    rotZ: 0,
  };
}

/**
 * 5 distinct, fun, deterministic Mini Golf holes on "Sunny Snack Island".
 */
export const GOLF_HOLES: readonly GolfHoleDefinition[] = [
  // HOLE 1: Breezy Straight (Par 2) — clean straight fairway with angled corner stone banks
  {
    number: 1,
    name: 'Breezy Straight',
    par: 2,
    teePos: { x: 0, z: 2.8, y: 0 },
    cupPos: { x: 0, z: -2.8, y: 0 },
    defaultAimRad: 0,
    floorRects: [{ x: 0, z: 0, w: 1.9, d: 7.0, y: 0 }],
    walls: [
      { x: -1.0, z: 0, length: 7.1, rotY: Math.PI / 2 },
      { x: 1.0, z: 0, length: 7.1, rotY: Math.PI / 2 },
      { x: 0, z: 3.55, length: 2.1 },
      { x: 0, z: -3.55, length: 2.1 },
      // Angled corner deflectors guiding balls cleanly toward the cup
      { x: -0.78, z: -3.32, length: 0.65, rotY: -Math.PI / 4, color: '#cbd5e1' },
      { x: 0.78, z: -3.32, length: 0.65, rotY: Math.PI / 4, color: '#cbd5e1' },
    ],
    bumpers: [
      { x: -0.48, z: -0.4, radius: 0.14, color: '#fb7185' },
      { x: 0.48, z: -0.4, radius: 0.14, color: '#38bdf8' },
    ],
    waterHazards: [],
    movingObstacles: [],
  },

  // HOLE 2: Dogleg Ricochet (Par 3) — 90-degree bank turn!
  {
    number: 2,
    name: 'Dogleg Ricochet',
    par: 3,
    teePos: { x: -1.2, z: 2.8, y: 0 },
    cupPos: { x: 1.85, z: -1.8, y: 0 },
    defaultAimRad: 0,
    floorRects: [
      { x: -1.2, z: 0.4, w: 1.65, d: 5.8, y: 0 },
      { x: 0.85, z: -1.8, w: 3.6, d: 1.7, y: 0 },
    ],
    walls: [
      { x: -2.07, z: 0.4, length: 5.9, rotY: Math.PI / 2 },
      { x: -0.32, z: 1.2, length: 4.3, rotY: Math.PI / 2 },
      { x: -1.2, z: 3.35, length: 1.85 },
      { x: 0.4, z: -2.7, length: 5.0 },
      { x: 1.2, z: -0.9, length: 3.1 },
      { x: 2.7, z: -1.8, length: 1.9, rotY: Math.PI / 2 },
      // 45° glossy bank rail for epic hole-in-one ricochets!
      { x: -1.55, z: -2.18, length: 1.4, rotY: -Math.PI / 4, color: '#fbbf24' },
    ],
    bumpers: [{ x: 0.55, z: -1.8, radius: 0.16, color: '#f97316' }],
    waterHazards: [],
    movingObstacles: [],
  },

  // HOLE 3: Windmill Bridge (Par 3) — iconic spinning red-cream windmill gate!
  {
    number: 3,
    name: 'Windmill Bridge',
    par: 3,
    teePos: { x: 0, z: 3.1, y: 0 },
    cupPos: { x: 0, z: -3.0, y: 0 },
    defaultAimRad: 0,
    floorRects: [{ x: 0, z: 0, w: 2.0, d: 7.6, y: 0 }],
    walls: [
      { x: -1.05, z: 0, length: 7.7, rotY: Math.PI / 2 },
      { x: 1.05, z: 0, length: 7.7, rotY: Math.PI / 2 },
      { x: 0, z: 3.85, length: 2.2 },
      { x: 0, z: -3.85, length: 2.2 },
    ],
    bumpers: [],
    waterHazards: [],
    hasWindmill: true,
    windmillPos: { x: 0, z: -0.35 },
    movingObstacles: [
      {
        id: 'windmill_1',
        kind: 'windmill_blade',
        x: 0,
        y: 0.56,
        z: -0.10,
        w: 0.18,
        h: 1.15,
        d: 0.10,
        speed: 1.45,
        amplitude: 0,
        phaseOffset: 0,
      },
    ],
  },

  // HOLE 4: Twin Bumpers Lagoon (Par 3) — center turquoise water hazard & bouncy posts!
  {
    number: 4,
    name: 'Lagoon Bumpers',
    par: 3,
    teePos: { x: 0, z: 3.0, y: 0 },
    cupPos: { x: 0, z: -3.0, y: 0 },
    defaultAimRad: 0,
    floorRects: [{ x: 0, z: 0, w: 2.6, d: 7.4, y: 0 }],
    walls: [
      { x: -1.35, z: 0, length: 7.5, rotY: Math.PI / 2 },
      { x: 1.35, z: 0, length: 7.5, rotY: Math.PI / 2 },
      { x: 0, z: 3.75, length: 2.8 },
      { x: 0, z: -3.75, length: 2.8 },
    ],
    bumpers: [
      { x: -0.82, z: -1.3, radius: 0.18, color: '#f472b6' },
      { x: 0.82, z: -1.3, radius: 0.18, color: '#34d399' },
      { x: 0, z: -2.05, radius: 0.14, color: '#fbbf24' },
    ],
    waterHazards: [{ x: 0, z: 0.35, w: 0.92, d: 1.85 }],
    movingObstacles: [],
  },

  // HOLE 5: Snack Crown Finale (Par 4) — S-channel + sliding gate + corner bumpers!
  {
    number: 5,
    name: 'Island Finale',
    par: 4,
    teePos: { x: -0.85, z: 3.2, y: 0 },
    cupPos: { x: 0.75, z: -3.2, y: 0 },
    defaultAimRad: 0.18,
    floorRects: [{ x: 0, z: 0, w: 2.8, d: 8.0, y: 0 }],
    walls: [
      { x: -1.45, z: 0, length: 8.1, rotY: Math.PI / 2 },
      { x: 1.45, z: 0, length: 8.1, rotY: Math.PI / 2 },
      { x: 0, z: 4.05, length: 3.0 },
      { x: 0, z: -4.05, length: 3.0 },
      // Mid dividers forming S-slalom
      { x: -0.55, z: 1.15, length: 1.75, color: '#fb923c' },
      { x: 0.55, z: -1.15, length: 1.75, color: '#38bdf8' },
    ],
    bumpers: [
      { x: -0.65, z: -2.6, radius: 0.18, color: '#fbbf24' },
      { x: 0.92, z: 2.1, radius: 0.16, color: '#fb7185' },
    ],
    waterHazards: [{ x: -0.95, z: -0.05, w: 0.72, d: 1.4 }],
    movingObstacles: [
      {
        id: 'finale_gate',
        kind: 'sliding_gate',
        x: 0.15,
        y: 0.14,
        z: 0.0,
        w: 0.72,
        h: 0.26,
        d: 0.12,
        speed: 1.8,
        amplitude: 0.65,
        phaseOffset: 0.4,
      },
    ],
  },
] as const;
