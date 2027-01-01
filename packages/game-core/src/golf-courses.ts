import { draw, freshSeed, mulberry32 } from './random.js';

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
  name: string;
  par: number;
  teePos: { x: number; z: number; y: number };
  cupPos: { x: number; z: number; y: number };
  floorRects: FloorRect[];
  walls: RailWall[];
  bumpers: BumperPost[];
  waterHazards: WaterHazardRect[];
  movingObstacles: MovingObstacleDef[];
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

/** Floor and rails of a rectangular green centred on the origin. */
function rectGreen(w: number, d: number): Pick<GolfHoleDefinition, 'floorRects'> & { rails: RailWall[] } {
  const sideX = w / 2 + 0.05;
  const endZ = d / 2 + 0.05;
  return {
    floorRects: [{ x: 0, z: 0, w, d }],
    rails: [
      { x: -sideX, z: 0, length: d + 0.1, rotY: Math.PI / 2 },
      { x: sideX, z: 0, length: d + 0.1, rotY: Math.PI / 2 },
      { x: 0, z: endZ, length: w + 0.2 },
      { x: 0, z: -endZ, length: w + 0.2 },
    ],
  };
}

function hole(
  name: string,
  par: number,
  [w, d]: readonly [number, number],
  tee: readonly [number, number],
  cup: readonly [number, number],
  props: Partial<GolfHoleDefinition>,
): GolfHoleDefinition {
  const { floorRects, rails } = rectGreen(w, d);
  return {
    name,
    par,
    teePos: { x: tee[0], z: tee[1], y: 0 },
    cupPos: { x: cup[0], z: cup[1], y: 0 },
    floorRects,
    bumpers: [],
    waterHazards: [],
    movingObstacles: [],
    ...props,
    walls: [...rails, ...(props.walls ?? [])],
  };
}

const slidingGate = (
  id: string,
  x: number,
  z: number,
  w: number,
  motion: Pick<MovingObstacleDef, 'speed' | 'amplitude' | 'phaseOffset'>,
): MovingObstacleDef => ({ id, kind: 'sliding_gate', x, y: 0.14, z, w, h: 0.26, d: 0.12, ...motion });

const windmill = (z: number, speed: number): Partial<GolfHoleDefinition> => ({
  windmillPos: { x: 0, z },
  movingObstacles: [
    { id: 'windmill', kind: 'windmill_blade', x: 0, y: 0.56, z: z + 0.25, w: 0.18, h: 1.15, d: 0.1, speed, amplitude: 0 },
  ],
});

/** Holes in one match. */
const COURSE_LENGTH = 5;

/** Every hole of "Sunny Snack Island"; each match plays `COURSE_LENGTH` of them. */
export const GOLF_HOLES: readonly GolfHoleDefinition[] = [
  hole('Breezy Straight', 2, [1.9, 7], [0, 2.8], [0, -2.8], {
    walls: [
      // Angled corner deflectors guiding balls cleanly toward the cup
      { x: -0.78, z: -3.32, length: 0.65, rotY: Math.PI / 4, color: '#cbd5e1' },
      { x: 0.78, z: -3.32, length: 0.65, rotY: -Math.PI / 4, color: '#cbd5e1' },
    ],
    bumpers: [
      { x: -0.48, z: -0.4, radius: 0.14, color: '#fb7185' },
      { x: 0.48, z: -0.4, radius: 0.14, color: '#38bdf8' },
    ],
  }),

  {
    name: 'Dogleg Ricochet',
    par: 3,
    teePos: { x: -1.2, z: 2.8, y: 0 },
    cupPos: { x: 1.85, z: -1.8, y: 0 },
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
      // 45° bank for hole-in-one ricochets
      { x: -1.55, z: -2.18, length: 1.4, rotY: Math.PI / 4, color: '#fbbf24' },
    ],
    bumpers: [{ x: 0.55, z: -1.8, radius: 0.16, color: '#f97316' }],
    waterHazards: [],
    movingObstacles: [],
  },

  hole('Windmill Bridge', 3, [2, 7.6], [0, 3.1], [0, -3], windmill(-0.35, 1.45)),

  hole('Lagoon Bumpers', 3, [2.6, 7.4], [0, 3], [0, -3], {
    bumpers: [
      { x: -0.82, z: -1.3, radius: 0.18, color: '#f472b6' },
      { x: 0.82, z: -1.3, radius: 0.18, color: '#34d399' },
      { x: 0, z: -2.05, radius: 0.14, color: '#fbbf24' },
    ],
    waterHazards: [{ x: 0, z: 0.35, w: 0.92, d: 1.85 }],
  }),

  hole('Island Finale', 4, [2.8, 8], [-0.85, 3.2], [0.75, -3.2], {
    // S-shaped slalom with a gate in the middle
    walls: [
      { x: -0.55, z: 1.15, length: 1.75, color: '#fb923c' },
      { x: 0.55, z: -1.15, length: 1.75, color: '#38bdf8' },
    ],
    bumpers: [
      { x: -0.65, z: -2.6, radius: 0.18, color: '#fbbf24' },
      { x: 0.92, z: 2.1, radius: 0.16, color: '#fb7185' },
    ],
    waterHazards: [{ x: -0.95, z: -0.05, w: 0.72, d: 1.4 }],
    movingObstacles: [slidingGate('finale_gate', 0.15, 0, 0.72, { speed: 1.8, amplitude: 0.65, phaseOffset: 0.4 })],
  }),

  hole('Funnel Cake', 2, [2.6, 7], [0, 2.8], [0, -2.7], {
    walls: [
      { x: -0.8, z: -0.75, length: 1.45, rotY: Math.PI / 5, color: '#fbbf24' },
      { x: 0.8, z: -0.75, length: 1.45, rotY: -Math.PI / 5, color: '#fbbf24' },
    ],
    bumpers: [{ x: 0, z: 0.9, radius: 0.15, color: '#f472b6' }],
  }),

  hole('Jelly Narrows', 2, [2.6, 7.2], [0, 2.9], [0, -2.9], {
    waterHazards: [
      { x: -0.88, z: 0.2, w: 0.8, d: 2.6 },
      { x: 0.88, z: 0.2, w: 0.8, d: 2.6 },
    ],
    bumpers: [
      { x: -0.6, z: -2.1, radius: 0.15, color: '#a78bfa' },
      { x: 0.6, z: -2.1, radius: 0.15, color: '#a78bfa' },
    ],
  }),

  hole('Popcorn Pinball', 3, [2.6, 7.4], [0, 3], [0, -3], {
    bumpers: [
      { x: 0, z: 1.1, radius: 0.17, color: '#fbbf24' },
      { x: -0.62, z: 0.3, radius: 0.17, color: '#fb7185' },
      { x: 0.62, z: 0.3, radius: 0.17, color: '#38bdf8' },
      { x: 0, z: -0.5, radius: 0.17, color: '#34d399' },
      { x: -0.62, z: -1.4, radius: 0.17, color: '#a78bfa' },
      { x: 0.62, z: -1.4, radius: 0.17, color: '#f97316' },
    ],
  }),

  hole('Toaster Gates', 3, [2.2, 7.4], [0, 3], [0, -3], {
    movingObstacles: [
      slidingGate('front_gate', 0, 0.9, 0.9, { speed: 1.5, amplitude: 0.6 }),
      slidingGate('back_gate', 0, -1.1, 0.9, { speed: 1.5, amplitude: 0.6, phaseOffset: Math.PI }),
    ],
  }),

  hole('Syrup Mill', 3, [2.6, 7.6], [0, 3.1], [0, -3.1], {
    ...windmill(0.5, 1.15),
    waterHazards: [
      { x: -0.9, z: -1.5, w: 0.76, d: 1.3 },
      { x: 0.9, z: -1.5, w: 0.76, d: 1.3 },
    ],
  }),

  hole('Pretzel Slalom', 4, [2.8, 8], [0.9, 3.3], [-0.9, -3.3], {
    walls: [
      { x: 0.5, z: 1.9, length: 1.8, color: '#fb923c' },
      { x: -0.5, z: 0, length: 1.8, color: '#38bdf8' },
      { x: 0.5, z: -1.9, length: 1.8, color: '#f472b6' },
    ],
  }),

  hole('Hairpin Bay', 4, [2.8, 7.4], [-0.75, 3], [0.75, 2.6], {
    walls: [
      { x: 0, z: 0.85, length: 5.7, rotY: Math.PI / 2, color: '#fb923c' },
      { x: -1, z: -3.3, length: 1.15, rotY: Math.PI / 4, color: '#fbbf24' },
      { x: 1, z: -3.3, length: 1.15, rotY: -Math.PI / 4, color: '#fbbf24' },
    ],
    waterHazards: [{ x: 1.1, z: 0.2, w: 0.5, d: 1.2 }],
  }),
];

/** The holes of a match: different ones every time, easiest first. */
export function drawGolfCourse(rand = mulberry32(freshSeed())): GolfHoleDefinition[] {
  return draw(GOLF_HOLES, COURSE_LENGTH, rand).sort((a, b) => a.par - b.par);
}