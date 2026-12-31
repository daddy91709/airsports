import { PROTOCOL_VERSION } from './constants.js';
import type { CharacterId, MinigameId, ThemeColorId } from './catalog.js';

export type HostMode = 'lobby' | 'hub' | 'briefing' | 'game';
export type PeerRole = 'host' | 'controller';
export type TransportMode = 'webrtc' | 'ws-fallback' | 'connecting' | 'disconnected';
export type ControllerPhase = 'idle' | 'calibrating' | 'aiming' | 'backswing' | 'downswing' | 'released';
export type HapticPattern =
  | 'connected'
  | 'calibrated'
  | 'hold'
  | 'release'
  | 'pin_hit'
  | 'strike'
  | 'spare'
  | 'gutter'
  | 'fumble';

export interface PlayerSummary {
  /** Ephemeral per-room peer/session identifier. */
  playerId: string;
  /** Optional explicit ephemeral session identifier (defaults to playerId). */
  sessionId?: string;
  /** Optional persistent user account ID when authenticated via Phone-as-Identity (null/undefined for guests). */
  accountId?: string | null;
  name: string;
  slot: number;
  connected: boolean;
  calibrated: boolean;
  transport: TransportMode;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

export interface BowlReleasePayload {
  /** Forward speed along the lane in meters/second (typically 3.5 - 11.5 m/s). */
  speedMps: number;
  /** Aim angle in radians (0 = straight down -Z; negative = left, positive = right). */
  aimAngleRad: number;
  /** Starting lateral offset across lane width in meters (-0.42..+0.42). */
  lateralOffsetM: number;
  /** Side spin in RPM; negative = right-hander hook (curves left), positive = curves right. */
  spinRpm: number;
  /** Loft/launch vertical impulse factor (0 = smooth floor release, 1 = high loft). */
  loft: number;
  /** Source of throw input. */
  source: 'imu' | 'touch' | 'keyboard';
  /** Monotonic throw sequence or client timestamp. */
  clientTimestampMs: number;
  /** Optional deterministic RNG seed for remote turn replication & Ghost Replays. */
  seed?: number;
  /** Optional match identifier for replay/remote match association. */
  matchId?: string;
}

/**
 * Unordered, unreliable 30-60Hz IMU aim/pose stream (`imu` DataChannel or WS relay).
 */
export interface DartReleasePayload {
  /** Horizontal board offset in meters (-0.26..+0.26, 0 = bullseye). */
  aimX: number;
  /** Vertical board offset in meters (-0.26..+0.26, 0 = bullseye). */
  aimY: number;
  /** Normalized flick power (0.25..1.0; ~0.72 hits dead-on aimed height). */
  power: number;
  /** Throw steadiness factor (0 = shaky, 1 = locked steady). */
  stability: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface GolfPuttPayload {
  /** Horizontal aim direction in radians (0 = straight down -Z, negative = left, positive = right). */
  aimAngleRad: number;
  /** Normalized putt power (0.12..1.0). */
  power: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface ArcheryReleasePayload {
  /** Horizontal aim offset on target face in meters (-0.72..+0.72). */
  aimX: number;
  /** Vertical aim offset on target face in meters (-0.72..+0.72). */
  aimY: number;
  /** Normalized bow draw power (0.25..1.0; ~0.85 hits dead-on aimed height). */
  drawPower: number;
  /** Breath steadiness factor (0 = shaky, 1 = locked steady). */
  stability: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface BasketballShotPayload {
  /** Horizontal aim offset in radians relative to hoop center (0 = dead-on rim). */
  aimAngleRad: number;
  /** Normalized shot power (0.3..1.0; ~0.72 drops clean swish through hoop). */
  power: number;
  /** Normalized arc loft (0.3..1.0). */
  arc: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export type ChambaraStrikeDir = 'left' | 'right' | 'down' | 'up' | 'diag_dl' | 'diag_dr' | 'thrust';
export type ChambaraGuardAngle = 'none' | 'horizontal' | 'vertical' | 'diag_left' | 'diag_right';

export interface ChambaraActionPayload {
  kind: 'slash' | 'guard';
  slashDir?: ChambaraStrikeDir;
  /** Optional continuous slash blade angle in radians (0 = horizontal, PI/2 = vertical). */
  slashAngleRad?: number;
  /** Normalized slash power (0.35..1.0). */
  power?: number;
  /** Guard stance: horizontal blocks overhead/thrust, vertical blocks left/right slashes, diag blocks opposite diagonal. */
  guardAngle?: ChambaraGuardAngle;
  /** Optional continuous guard blade angle in radians (0 = horizontal, PI/2 = vertical). */
  guardBladeAngleRad?: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface BaseballSwingPayload {
  /** Normalized bat swing power (0.35..1.0). */
  power: number;
  /** Launch elevation bias (-1..+1). */
  elevation: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface CurlingThrowPayload {
  /** Aim direction down the ice sheet (-0.22..+0.22 rad). */
  aimAngleRad: number;
  /** Normalized slide weight (0.25..1.0; ~0.67 lands dead on the Button!). */
  power: number;
  /** In-turn / out-turn curl spin (-1..+1). */
  curlSpin: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface FrisbeeThrowPayload {
  aimAngleRad: number;
  power: number;
  /** Bank angle in radians (-0.55..+0.55) creating aerodynamic hyzer/anhyzer curve. */
  tiltRad: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export type BoxingActionKind = 'jab_left' | 'hook_right' | 'uppercut' | 'guard' | 'dodge_left' | 'dodge_right';

export interface BoxingActionPayload {
  kind: BoxingActionKind;
  power?: number;
  guardActive?: boolean;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface ClayShotPayload {
  /** Normalized reticle horizontal aim (-1..+1). */
  aimX: number;
  /** Normalized reticle vertical aim (-1..+1). */
  aimY: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export type PingPongHandedness = 'right' | 'left';
export type PingPongStrokeSide = 'forehand' | 'backhand';

export interface PingPongStrokePayload {
  /** Horizontal placement across opponent table (-1 left .. +1 right). */
  aimX: number;
  /** Stroke speed / smash power (0.35..1.0). */
  power: number;
  /** Sidespin bias (-1..+1). */
  spin: number;
  /** Optional topspin/backspin bias (-1..+1). */
  topspin?: number;
  /** Optional forehand vs backhand swing classification. */
  strokeSide?: PingPongStrokeSide;
  /** True when player holds the phone button during swing to attempt Smash/Spin. */
  powerModifier?: boolean;
  /** Optional normalized lateral paddle position (-1..+1) at contact time. */
  paddleX?: number;
  /** Optional player handedness setup ('right' | 'left'). */
  handedness?: PingPongHandedness;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface ShuffleboardSlidePayload {
  aimAngleRad: number;
  power: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export type PostGameChoice = 'play_again' | 'main_menu';

export type TennisShotType = 'forehand' | 'backhand' | 'lob' | 'smash';

export interface TennisSwingPayload {
  /** Normalized horizontal target across opponent court (-1..+1). */
  aimX: number;
  /** Swing energy (0.3..1.0). */
  power: number;
  /** Shot archetype. */
  shotType: TennisShotType;
  /** Sidespin / slice hint (-1..+1). */
  spin: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface CornholeTossPayload {
  /** Horizontal aim angle in radians (-0.38..+0.38). */
  aimAngleRad: number;
  /** Toss strength (0.25..1.0). */
  power: number;
  /** Arc loft (0.25..0.95). */
  loft: number;
  /** Horizontal release offset (-0.35..+0.35 m). */
  lateralOffset: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface ChefFlipActionPayload {
  /** Upward wrist-flick strength (0.35..1.0). */
  power: number;
  /** Flip spin multiplier hint (1..3). */
  spinBoost: number;
  /** Optional directional throw vector X (-1..1, left/right). */
  dirX?: number;
  /** Optional directional throw vector Y (-1..1, back/forward). */
  dirY?: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface RaftingStrokePayload {
  /** Paddle stroke side ('left' pushes bow right, 'right' pushes bow left). */
  side: 'left' | 'right';
  /** Normalized stroke intensity (0.35..1.0). */
  power: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface SumoShovePayload {
  /** Desired dash/shove X direction (-1..1). */
  dirX: number;
  /** Desired dash/shove Z direction (-1..1). */
  dirZ: number;
  /** Normalized shove power (0.4..1.0). */
  power: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface JetSkiActionPayload {
  /** 'jump' = upward wave-crest flick / trick hop; 'boost' = turbo jet surge. */
  kind: 'jump' | 'boost';
  /** Normalized impulse strength (0.4..1.0). */
  power: number;
  source: 'imu' | 'touch' | 'keyboard';
  clientTimestampMs: number;
}

export interface ImuAimPoseMessage {
  type: 'IMU_AIM_POSE';
  v: typeof PROTOCOL_VERSION;
  seq: number;
  t: number;
  playerId?: string;
  phase: ControllerPhase;
  /** Normalized lane lateral offset (-1..1, mapped to lane width by host). */
  lateralOffset: number;
  /** Aim angle in radians (-0.35..0.35) or normalized X aim in Darts. */
  aimYaw: number;
  /** Optional vertical aim offset (-1..1) used by Darts. */
  aimY?: number;
  /** Filtered pitch angle in radians. */
  pitch: number;
  /** Filtered roll angle in radians (wrist tilt / spin preview). */
  roll: number;
  /** Visual swing gauge (0..1). */
  swingProgress: number;
  /** Estimated side-spin preview (-1..1). */
  spinHint: number;
}

/**
 * Unordered, unreliable ~33Hz pointer hand stream for the Party Hub menu.
 */
export interface PointerPoseMessage {
  type: 'POINTER_POSE';
  v: typeof PROTOCOL_VERSION;
  seq: number;
  t: number;
  playerId?: string;
  /** Normalized horizontal screen coordinate (0 = left, 1 = right). */
  x: number;
  /** Normalized vertical screen coordinate (0 = top, 1 = bottom). */
  y: number;
  /** Wrist roll in radians for playful hand tilt. */
  tiltRad: number;
  visible: boolean;
}

export type ImuChannelMessage = ImuAimPoseMessage | PointerPoseMessage;

/**
 * Reliable control messages (`ctrl` DataChannel or WS relay).
 */
export type CtrlMessage =
  | {
      type: 'CALIBRATED';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      quality: number;
      mode: 'imu' | 'touch';
      t: number;
    }
  | {
      type: 'BOWL_RELEASE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      release: BowlReleasePayload;
    }
  | {
      type: 'DART_RELEASE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      release: DartReleasePayload;
    }
  | {
      type: 'GOLF_PUTT';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      putt: GolfPuttPayload;
    }
  | {
      type: 'ARCHERY_RELEASE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      release: ArcheryReleasePayload;
    }
  | {
      type: 'BASKETBALL_SHOT';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      shot: BasketballShotPayload;
    }
  | {
      type: 'BASKETBALL_SELECT_RACK';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      rackIndex: number;
    }
  | {
      type: 'BASKETBALL_GRAB';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      holding: boolean;
    }
  | {
      type: 'CHAMBARA_ACTION';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      action: ChambaraActionPayload;
    }
  | {
      type: 'BASEBALL_SWING';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      swing: BaseballSwingPayload;
    }
  | {
      type: 'CURLING_THROW';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      throwPayload: CurlingThrowPayload;
    }
  | {
      type: 'CURLING_SWEEP';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      intensity: number;
    }
  | {
      type: 'FRISBEE_THROW';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      throwPayload: FrisbeeThrowPayload;
    }
  | {
      type: 'BOXING_ACTION';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      action: BoxingActionPayload;
    }
  | {
      type: 'PINGPONG_STROKE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      stroke: PingPongStrokePayload;
    }
  | {
      type: 'PINGPONG_HANDEDNESS';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      handedness: PingPongHandedness;
    }
  | {
      type: 'SHUFFLEBOARD_SLIDE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      slide: ShuffleboardSlidePayload;
    }
  | {
      type: 'TENNIS_SELECT_SLOT';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      slotIndex: 0 | 1 | 2 | 3;
    }
  | {
      type: 'TENNIS_START_MATCH';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
    }
  | {
      type: 'TENNIS_SWING';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      swing: TennisSwingPayload;
    }
  | {
      type: 'CLAY_SHOT';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      shot: ClayShotPayload;
    }
  | {
      type: 'CORNHOLE_TOSS';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      toss: CornholeTossPayload;
    }
  | {
      type: 'DOGFIGHT_FIRE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      firing: boolean;
    }
  | {
      type: 'CHEFFLIP_FLIP';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      flip: ChefFlipActionPayload;
    }
  | {
      type: 'RAFTING_STROKE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      stroke: RaftingStrokePayload;
    }
  | {
      type: 'SUMO_SHOVE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      shove: SumoShovePayload;
    }
  | {
      type: 'JETSKI_ACTION';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      action: JetSkiActionPayload;
    }
  | {
      type: 'UI_ACTION';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      action:
        | 'NUDGE_LEFT'
        | 'NUDGE_RIGHT'
        | 'RECALIBRATE'
        | 'START_GAME'
        | 'RESET_GAME'
        | 'TOGGLE_MUTE'
        | 'OPEN_HUB'
        | 'RETURN_TO_HUB'
        | 'START_FROM_BRIEFING'
        | 'HUB_PREV_PAGE'
        | 'HUB_NEXT_PAGE';
      value?: number;
    }
  | {
      type: 'HUB_STATE';
      v: typeof PROTOCOL_VERSION;
      mode: HostMode;
      activeGameId: MinigameId | null;
      isHost: boolean;
      page: number;
      totalPages: number;
      hoveredGameId: MinigameId | null;
      myVote: MinigameId | null;
      votedCount: number;
      totalPlayers: number;
      countdownSec: number | null;
      countdownGameId: MinigameId | null;
      leaderPlayerId: string | null;
      myWins: number;
      briefingReadyCount: number;
      briefingTotalPlayers: number;
      myBriefingReady: boolean;
      exitVoteCount: number;
      exitVoteTotal: number;
      myExitVote: boolean;
      postGamePlayAgainCount?: number;
      postGameMainMenuCount?: number;
      postGameTotalPlayers?: number;
      myPostGameVote?: PostGameChoice | null;
    }
  | {
      type: 'POSTGAME_VOTE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      choice: PostGameChoice;
    }
  | {
      type: 'POSTGAME_HOST_OVERRIDE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      choice: PostGameChoice;
    }
  | {
      type: 'BRIEFING_READY';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      ready: boolean;
    }
  | {
      type: 'EXIT_VOTE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      vote: boolean;
    }
  | {
      type: 'HUB_CLICK';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      x: number;
      y: number;
    }
  | {
      type: 'HUB_VOTE';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      gameId: MinigameId;
    }
  | {
      type: 'HUB_HOST_START';
      v: typeof PROTOCOL_VERSION;
      playerId?: string;
      gameId?: MinigameId;
    }
  | {
      type: 'TURN_STATE';
      v: typeof PROTOCOL_VERSION;
      sportId?: MinigameId;
      activePlayerId: string;
      activePlayerName: string;
      frame: number;
      roll: number;
      canThrow: boolean;
      phase: 'lobby' | 'picking' | 'aiming' | 'rolling' | 'settling' | 'resetting' | 'game_over';
      totalScore: number;
      lastCallout?: string;
      round?: number;
      maxRounds?: number;
      dartInTurn?: number;
      turnScore?: number;
      hole?: number;
      maxHoles?: number;
      par?: number;
      strokes?: number;
      distanceToCupM?: number;
      moneyRackIndex?: number;
      isMoneyBall?: boolean;
    }
  | {
      type: 'HAPTIC';
      v: typeof PROTOCOL_VERSION;
      pattern: HapticPattern;
      intensity?: number;
    }
  | {
      type: 'PING';
      v: typeof PROTOCOL_VERSION;
      id: number;
      t: number;
    }
  | {
      type: 'PONG';
      v: typeof PROTOCOL_VERSION;
      id: number;
      t: number;
      echoT: number;
    };

/** Seat data the host hands back when it has to recreate a room the server no longer knows. */
export interface ResumeSeat {
  playerId: string;
  guestId: string | null;
  name: string;
  slot: number;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

/**
 * Signaling & room broker messages exchanged with `apps/signaling`.
 */
export type SignalingMessage =
  | {
      type: 'CREATE_ROOM';
      v: typeof PROTOCOL_VERSION;
      preferredCode?: string;
      /** Secret from the previous `ROOM_CREATED`; proves this host owns `preferredCode`. */
      resumeToken?: string;
      /** Restores the players if the server restarted and lost the room. */
      seats?: ResumeSeat[];
    }
  | {
      type: 'ROOM_CREATED';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      hostId: string;
      resumeToken?: string;
      /** Seats already in the room when the host resumed it. */
      players?: PlayerSummary[];
    }
  | {
      type: 'JOIN_ROOM';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      playerName: string;
      /** Optional persistent guest identifier stored on smartphone. */
      guestId?: string;
      /** Optional short-lived Phone-as-Identity auth token for authenticated accounts. */
      authToken?: string;
      /** Optional chosen food character (must be unclaimed by other players). */
      characterId?: CharacterId;
      /** Optional chosen player theme color (tints ball and UI). */
      themeColor?: ThemeColorId;
      /** The phone only lost signaling: its WebRTC link to the host is still up. */
      keepRtc?: boolean;
    }
  | {
      type: 'ROOM_JOINED';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      playerId: string;
      hostId: string;
      slot: number;
      characterId: CharacterId;
      themeColor: ThemeColorId;
      reconnected?: boolean;
      players: PlayerSummary[];
    }
  | {
      type: 'PLAYER_JOINED';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      player: PlayerSummary;
      guestId?: string | null;
      keepRtc?: boolean;
    }
  | {
      type: 'PLAYER_LEFT';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      playerId: string;
      /** `left` = closed on purpose, `disconnected` = connection lost, `expired` = seat given away. */
      reason: 'left' | 'disconnected' | 'expired';
    }
  | {
      type: 'HOST_DISCONNECTED';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      /** `ended` = TV closed, `timeout` = the host's signaling link never came back. */
      reason?: 'ended' | 'timeout';
    }
  | {
      type: 'ROOM_ERROR';
      v: typeof PROTOCOL_VERSION;
      code:
        | 'INVALID_ROOM'
        | 'ROOM_FULL'
        | 'ALREADY_IN_ROOM'
        | 'BAD_MESSAGE'
        | 'PEER_NOT_FOUND'
        | 'SERVER_BUSY'
        | 'CHARACTER_TAKEN';
      message: string;
      takenCharacters?: CharacterId[];
    }
  | {
      type: 'RTC_OFFER';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      fromId: string;
      targetId: string;
      sdp: { type: 'offer'; sdp: string };
    }
  | {
      type: 'RTC_ANSWER';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      fromId: string;
      targetId: string;
      sdp: { type: 'answer'; sdp: string };
    }
  | {
      type: 'RTC_ICE_CANDIDATE';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      fromId: string;
      targetId: string;
      candidate: {
        candidate: string;
        sdpMid?: string | null;
        sdpMLineIndex?: number | null;
        usernameFragment?: string | null;
      };
    }
  | {
      type: 'RELAY_CTRL';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      fromId?: string;
      targetId?: string;
      payload: CtrlMessage;
    }
  | {
      type: 'RELAY_IMU';
      v: typeof PROTOCOL_VERSION;
      roomCode: string;
      fromId?: string;
      targetId?: string;
      payload: ImuChannelMessage;
    };

export type AnyWireMessage = SignalingMessage | CtrlMessage | ImuChannelMessage;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isImuAimPoseMessage(value: unknown): value is ImuAimPoseMessage {
  return (
    isRecord(value) &&
    value['type'] === 'IMU_AIM_POSE' &&
    typeof value['seq'] === 'number' &&
    Number.isFinite(value['seq']) &&
    typeof value['t'] === 'number' &&
    typeof value['aimYaw'] === 'number'
  );
}

export function isPointerPoseMessage(value: unknown): value is PointerPoseMessage {
  return (
    isRecord(value) &&
    value['type'] === 'POINTER_POSE' &&
    typeof value['seq'] === 'number' &&
    Number.isFinite(value['seq']) &&
    typeof value['x'] === 'number' &&
    Number.isFinite(value['x']) &&
    typeof value['y'] === 'number' &&
    Number.isFinite(value['y'])
  );
}

const CTRL_TYPES = new Set<CtrlMessage['type']>([
  'CALIBRATED',
  'BOWL_RELEASE',
  'DART_RELEASE',
  'GOLF_PUTT',
  'ARCHERY_RELEASE',
  'BASKETBALL_SHOT',
  'BASKETBALL_SELECT_RACK',
  'BASKETBALL_GRAB',
  'CHAMBARA_ACTION',
  'BASEBALL_SWING',
  'CURLING_THROW',
  'CURLING_SWEEP',
  'FRISBEE_THROW',
  'BOXING_ACTION',
  'PINGPONG_STROKE',
  'PINGPONG_HANDEDNESS',
  'SHUFFLEBOARD_SLIDE',
  'TENNIS_SELECT_SLOT',
  'TENNIS_START_MATCH',
  'TENNIS_SWING',
  'CLAY_SHOT',
  'CORNHOLE_TOSS',
  'DOGFIGHT_FIRE',
  'CHEFFLIP_FLIP',
  'RAFTING_STROKE',
  'SUMO_SHOVE',
  'JETSKI_ACTION',
  'UI_ACTION',
  'HUB_STATE',
  'HUB_CLICK',
  'HUB_VOTE',
  'HUB_HOST_START',
  'BRIEFING_READY',
  'EXIT_VOTE',
  'POSTGAME_VOTE',
  'POSTGAME_HOST_OVERRIDE',
  'TURN_STATE',
  'HAPTIC',
  'PING',
  'PONG',
]);

export function isCtrlMessage(value: unknown): value is CtrlMessage {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    CTRL_TYPES.has(value['type'] as CtrlMessage['type'])
  );
}

export function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}
