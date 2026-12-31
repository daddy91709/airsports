import type { CtrlMessage, ImuAimPoseMessage, PointerPoseMessage } from './messages.js';
import { isRecord } from './messages.js';

/**
 * Full checks for what a phone sends to the host. Host-only: controllers keep the light
 * `isCtrlMessage`, so this table stays out of their bundle.
 */

/** Messages only the host sends; from a phone they are ignored. */
type HostOnlyCtrl = 'HUB_STATE' | 'TURN_STATE' | 'HAPTIC';
export type ControllerCtrlMessage = Exclude<CtrlMessage, { type: HostOnlyCtrl }>;

type Check = (value: unknown) => boolean;
type Shape = Record<string, Check>;

const within = (limit: number): Check => (v) => typeof v === 'number' && Math.abs(v) <= limit;
const finite: Check = (v) => Number.isFinite(v);
const bool: Check = (v) => typeof v === 'boolean';
const text: Check = (v) => typeof v === 'string';
const oneOf = (...allowed: unknown[]): Check => (v) => allowed.includes(v);
const optional = (check: Check): Check => (v) => v === undefined || check(v);
const matches = (value: unknown, shape: Shape): boolean =>
  isRecord(value) && Object.keys(shape).every((key) => shape[key]!(value[key]));
const object = (shape: Shape): Check => (v) => matches(v, shape);

// Generous limits: the sport modules clamp to their own range, these only stop absurd values.
const unit = within(2);
const angle = within(7);
const choice = oneOf('play_again', 'main_menu');
const hand = oneOf('left', 'right');

const SHAPES: Record<ControllerCtrlMessage['type'], Shape> = {
  CALIBRATED: { quality: finite },
  BOWL_RELEASE: {
    release: object({
      speedMps: within(50),
      aimAngleRad: angle,
      lateralOffsetM: unit,
      spinRpm: within(2000),
      loft: unit,
    }),
  },
  DART_RELEASE: { release: object({ aimX: unit, aimY: unit, power: unit, stability: unit }) },
  GOLF_PUTT: { putt: object({ aimAngleRad: angle, power: unit }) },
  ARCHERY_RELEASE: { release: object({ aimX: unit, aimY: unit, drawPower: unit, stability: unit }) },
  BASKETBALL_SHOT: { shot: object({ aimAngleRad: angle, power: unit, arc: unit }) },
  BASKETBALL_SELECT_RACK: { rackIndex: oneOf(0, 1, 2, 3, 4) },
  BASKETBALL_GRAB: { holding: bool },
  CHAMBARA_ACTION: {
    action: object({
      kind: oneOf('slash', 'guard'),
      slashDir: optional(oneOf('left', 'right', 'down', 'up', 'diag_dl', 'diag_dr', 'thrust')),
      slashAngleRad: optional(angle),
      power: optional(unit),
      guardAngle: optional(oneOf('none', 'horizontal', 'vertical', 'diag_left', 'diag_right')),
      guardBladeAngleRad: optional(angle),
    }),
  },
  BASEBALL_SWING: { swing: object({ power: unit, elevation: unit }) },
  CURLING_THROW: { throwPayload: object({ aimAngleRad: angle, power: unit, curlSpin: unit }) },
  CURLING_SWEEP: { intensity: finite },
  FRISBEE_THROW: { throwPayload: object({ aimAngleRad: angle, power: unit, tiltRad: angle }) },
  BOXING_ACTION: {
    action: object({
      kind: oneOf('jab_left', 'hook_right', 'uppercut', 'guard', 'dodge_left', 'dodge_right'),
      power: optional(unit),
      guardActive: optional(bool),
    }),
  },
  PINGPONG_STROKE: {
    stroke: object({
      aimX: unit,
      power: unit,
      spin: unit,
      topspin: optional(unit),
      strokeSide: optional(oneOf('forehand', 'backhand')),
      powerModifier: optional(bool),
      paddleX: optional(unit),
      handedness: optional(hand),
    }),
  },
  PINGPONG_HANDEDNESS: { handedness: hand },
  SHUFFLEBOARD_SLIDE: { slide: object({ aimAngleRad: angle, power: unit }) },
  TENNIS_SELECT_SLOT: { slotIndex: oneOf(0, 1, 2, 3) },
  TENNIS_START_MATCH: {},
  TENNIS_SWING: {
    swing: object({
      aimX: unit,
      power: unit,
      shotType: oneOf('forehand', 'backhand', 'lob', 'smash'),
      spin: unit,
    }),
  },
  CLAY_SHOT: { shot: object({ aimX: unit, aimY: unit }) },
  CORNHOLE_TOSS: { toss: object({ aimAngleRad: angle, power: unit, loft: unit, lateralOffset: unit }) },
  DOGFIGHT_FIRE: { firing: bool },
  CHEFFLIP_FLIP: {
    flip: object({ power: unit, spinBoost: within(5), dirX: optional(unit), dirY: optional(unit) }),
  },
  RAFTING_STROKE: { stroke: object({ side: hand, power: unit }) },
  SUMO_SHOVE: { shove: object({ dirX: unit, dirZ: unit, power: unit }) },
  JETSKI_ACTION: { action: object({ kind: oneOf('jump', 'boost'), power: unit }) },
  UI_ACTION: { action: text, value: optional(finite) },
  POSTGAME_VOTE: { choice },
  POSTGAME_HOST_OVERRIDE: { choice },
  BRIEFING_READY: { ready: bool },
  EXIT_VOTE: { vote: bool },
  HUB_CLICK: { x: finite, y: finite },
  HUB_VOTE: { gameId: text },
  HUB_HOST_START: { gameId: optional(text) },
  PING: { id: finite, t: finite },
  PONG: { id: finite, t: finite, echoT: finite },
};

/** True only for a complete, well-formed message a phone is allowed to send. */
export function isControllerCtrlMessage(value: unknown): value is ControllerCtrlMessage {
  if (!isRecord(value) || typeof value['type'] !== 'string') return false;
  const type = value['type'];
  return Object.prototype.hasOwnProperty.call(SHAPES, type) && matches(value, SHAPES[type as ControllerCtrlMessage['type']]);
}

const AIM_POSE: Shape = {
  type: oneOf('IMU_AIM_POSE'),
  seq: finite,
  t: finite,
  lateralOffset: finite,
  aimYaw: finite,
  aimY: optional(finite),
  pitch: finite,
  roll: finite,
  swingProgress: finite,
  spinHint: finite,
};

const POINTER_POSE: Shape = {
  type: oneOf('POINTER_POSE'),
  seq: finite,
  x: finite,
  y: finite,
  tiltRad: finite,
};

export function isImuAimPoseMessage(value: unknown): value is ImuAimPoseMessage {
  return matches(value, AIM_POSE);
}

export function isPointerPoseMessage(value: unknown): value is PointerPoseMessage {
  return matches(value, POINTER_POSE);
}
