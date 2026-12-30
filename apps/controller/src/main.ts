import './style.css';
import {
  CHARACTER_CATALOG,
  DEFAULT_PORTS,
  PROTOCOL_VERSION,
  THEME_COLOR_CATALOG,
  type ArcheryReleasePayload,
  type BaseballSwingPayload,
  type BasketballShotPayload,
  type BowlReleasePayload,
  type BoxingActionPayload,
  type ChambaraActionPayload,
  type CharacterId,
  type ChefFlipActionPayload,
  type ClayShotPayload,
  type ControllerPhase,
  type CornholeTossPayload,
  type CtrlMessage,
  type CurlingThrowPayload,
  type DartReleasePayload,
  type FrisbeeThrowPayload,
  type GolfPuttPayload,
  type PingPongHandedness,
  type PingPongStrokePayload,
  type ShuffleboardSlidePayload,
  type HostMode,
  type MinigameId,
  type PostGameChoice,
  type TennisSwingPayload,
  type ThemeColorId,
  type TransportMode,
  clamp,
  getCharacterById,
  getMinigameById,
  getThemeColorById,
  isValidCharacterId,
  isValidThemeColorId,
  normalizeRoomCode,
} from '@airsports/protocol';
import {
  AirHockeyMalletEngine,
  BaseballBatEngine,
  BoxingPunchEngine,
  ChambaraDuelEngine,
  ChefFlipMotionEngine,
  ClayShootingEngine,
  CornholeMotionEngine,
  CurlingSlideEngine,
  DogfightMotionEngine,
  FrisbeeThrowEngine,
  HoldToBowlEngine,
  HoldToDartEngine,
  HoldToDrawEngine,
  HoldToPuttEngine,
  HoldToShootEngine,
  PingPongPaddleEngine,
  PointerTracker,
  TennisSwingEngine,
  detectMotionPlatform,
  detectRotationRateOrder,
  type RawImuSample,
} from '@airsports/motion';
import { HapticsService } from './services/haptics.js';
import {
  type InputMode,
  loadUserPreferences,
  saveUserPreferences,
} from './services/preferences.js';
import { WakeLockService } from './services/wakelock.js';
import { ControllerTransport } from './services/transport.js';
import { CharacterPreview3D } from './services/characterPreview3d.js';

interface DeviceMotionConstructorWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

interface MySeatInfo {
  playerId: string;
  slot: number;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  connected: boolean;
}

interface HubClientState {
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
  postGamePlayAgainCount: number;
  postGameMainMenuCount: number;
  postGameTotalPlayers: number;
  myPostGameVote: PostGameChoice | null;
}

interface AppState {
  screen: 'join' | 'play';
  roomCode: string;
  playerName: string;
  signalingUrl: string;
  playerId: string;
  slot: number;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  takenCharacters: CharacterId[];
  mySeat: MySeatInfo | null;
  reconnecting: boolean;
  transport: TransportMode;
  rttMs: number | null;
  inputMode: InputMode;
  sensorStatus: 'unknown' | 'granted' | 'denied' | 'unavailable';
  calibrated: boolean;
  calProgress: number;
  holding: boolean;
  phaseText: string;
  frame: number;
  roll: number;
  totalScore: number;
  canThrow: boolean;
  activePlayerId: string;
  activePlayerName: string;
  turnPhase: 'lobby' | 'picking' | 'aiming' | 'rolling' | 'settling' | 'resetting' | 'game_over';
  moneyRackIndex: number | null;
  isMoneyBall: boolean;
  callout: string;
  errorText: string;
  lateralOffsetM: number;
  aimYaw: number;
  swingProgress: number;
  spinHint: number;
  handedness: PingPongHandedness;
  ppPowerMode: boolean;
  rawGyro: { alpha: number; beta: number; gamma: number };
  hub: HubClientState;
}

function resolveDefaultSignalingUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('sig');
  if (explicit) return explicit;
  const envSig = (import.meta.env['VITE_SIGNALING_URL'] as string | undefined)?.trim();
  if (envSig) return envSig;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (import.meta.env.DEV) {
    return `${proto}//${window.location.host}/ws`;
  }
  const host = window.location.hostname || 'localhost';
  return `${proto}//${host}:${DEFAULT_PORTS.signaling}`;
}

function resolveRoomApiUrl(signalingUrl: string, roomCode: string, gid: string): string {
  const qs = `guestId=${encodeURIComponent(gid)}`;
  if (import.meta.env.DEV && signalingUrl.endsWith('/ws')) {
    return `/api/room/${encodeURIComponent(roomCode)}?${qs}`;
  }
  const httpBase = signalingUrl
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/ws\/?$/i, '')
    .replace(/\/+$/, '');
  return `${httpBase}/room/${encodeURIComponent(roomCode)}?${qs}`;
}

function getInitialRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  return normalizeRoomCode(params.get('room') ?? '').slice(0, 4);
}

function getOrCreateGuestId(): string {
  const key = 'airsports_guest_id';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && existing.length >= 8) return existing;
    const created = `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const guestId = getOrCreateGuestId();
const savedPrefs = loadUserPreferences();

const platform = detectMotionPlatform(navigator.userAgent);
const rotationRateOrder = detectRotationRateOrder(navigator.userAgent);
const motionEngine = new HoldToBowlEngine({ platform, rotationRateOrder });
const dartEngine = new HoldToDartEngine();
const golfEngine = new HoldToPuttEngine();
const archeryEngine = new HoldToDrawEngine();
const basketballEngine = new HoldToShootEngine({ platform, rotationRateOrder });
const chambaraEngine = new ChambaraDuelEngine({ platform, rotationRateOrder });
const baseballEngine = new BaseballBatEngine();
const curlingEngine = new CurlingSlideEngine();
const frisbeeEngine = new FrisbeeThrowEngine();
const boxingEngine = new BoxingPunchEngine();
const pingpongEngine = new PingPongPaddleEngine({
  platform,
  rotationRateOrder,
  handedness: savedPrefs.handedness,
});
const airhockeyEngine = new AirHockeyMalletEngine();
const tennisEngine = new TennisSwingEngine({ platform, rotationRateOrder });
const clayEngine = new ClayShootingEngine();
const cornholeEngine = new CornholeMotionEngine({ platform, rotationRateOrder });
const dogfightEngine = new DogfightMotionEngine({ platform, rotationRateOrder });
const chefflipEngine = new ChefFlipMotionEngine({ platform, rotationRateOrder });
const pointerTracker = new PointerTracker();
const wakeLock = new WakeLockService();
let charPreview: CharacterPreview3D | null = null;

const $ = (id: string): HTMLElement | null => document.getElementById(id);
const setTxt = (id: string, text: string): void => {
  const el = $(id);
  if (el) el.textContent = text;
};
type UiActionKind = Extract<CtrlMessage, { type: 'UI_ACTION' }>['action'];
function sendUi(action: UiActionKind, value?: number): void {
  transport.sendCtrl({
    type: 'UI_ACTION',
    v: PROTOCOL_VERSION,
    action,
    ...(value !== undefined ? { value } : {}),
  });
}

function emitAimPose(
  lateralOffset: number,
  aimYaw = 0,
  aimY = 0,
  swingProgress = 0,
  spinHint = 0,
  phase: ControllerPhase = 'aiming',
  pitch = 0,
  roll = 0,
): void {
  transport.sendImu({
    type: 'IMU_AIM_POSE',
    v: PROTOCOL_VERSION,
    seq: ++imuSeq,
    t: performance.now(),
    phase,
    lateralOffset,
    aimYaw,
    aimY,
    pitch,
    roll,
    swingProgress,
    spinHint,
  });
}

function bindModeBtn(id: string, onImu: () => void): void {
  $(id)?.addEventListener('click', async () => {
    if (state.inputMode === 'imu') {
      state.inputMode = 'touch';
      saveUserPreferences({ inputMode: 'touch' });
    } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
      state.inputMode = 'imu';
      saveUserPreferences({ inputMode: 'imu' });
      attachMotionListener();
      onImu();
    }
    render();
  });
}

function bindCenterMode(centerId: string, modeId: string, onCenter: () => void, onImu: () => void): void {
  $(centerId)?.addEventListener('click', () => {
    onCenter();
    sendUi('RECALIBRATE');
  });
  bindModeBtn(modeId, onImu);
}

function setTurnPad(
  padId: string,
  idleBig: string,
  idleHint: string,
  holdBig?: string,
  holdHint?: string,
  overBig = 'DONE!',
): void {
  const pad = $(padId);
  const wait = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
  if (pad) {
    pad.classList.toggle('active', state.holding);
    pad.style.opacity = wait ? '0.62' : '1';
  }
  const [b, h] =
    state.turnPhase === 'game_over'
      ? [overBig, `Score: ${state.totalScore} • Tap to Replay`]
      : wait
        ? [`${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`, 'Your turn is next!']
        : state.holding && holdBig
          ? [holdBig, holdHint ?? idleHint]
          : [idleBig, idleHint];
  setTxt('pad-big', b);
  setTxt('pad-hint', h);
  setTxt('callout-text', state.callout);
}

function setBracketPad(
  padId: string,
  idleBig: string,
  idleHint: string,
  overBig = 'MATCH DONE!',
): void {
  const pad = $(padId);
  const br = state.callout.includes('TOURNAMENT BRACKET');
  const spec = !state.canThrow && state.turnPhase !== 'game_over' && state.turnPhase !== 'resetting';
  if (pad) {
    pad.classList.toggle('active', state.holding);
    pad.style.opacity = spec || br ? '0.68' : '1';
  }
  const [b, h] =
    state.turnPhase === 'game_over'
      ? [overBig, 'Tap to Rematch!']
      : br
        ? ['BRACKET ON TV', state.hub.isHost ? 'Tap to start match' : 'Watching bracket...']
        : spec
          ? ['WATCHING MATCH', `${state.activePlayerName || 'Match'} • Next up!`]
          : [idleBig, idleHint];
  setTxt('pad-big', b);
  setTxt('pad-hint', h);
  setTxt('callout-text', state.callout);
}

function sportShell(
  topbar: string,
  stats: Array<[string, string, string]>,
  callout: string,
  padId: string,
  icon: string,
  big: string,
  hint: string,
  cId: string,
  mId: string,
  extra = '',
): string {
  const sHtml = stats
    .map(([k, id, v]) => `<div class="stat"><div class="k">${k}</div><div id="${id}" class="v">${v}</div></div>`)
    .join('');
  const mLbl = state.inputMode === 'imu' ? 'Touch' : 'IMU';
  return `<div class="screen">${topbar}<div class="hud-strip">${sHtml}</div><div id="callout-text" class="callout">${escapeHtml(callout)}</div><div id="${padId}" class="pointer-pad" role="button"><div style="font-size:44px;margin-bottom:6px">${icon}</div><div id="pad-big" class="pad-big" style="font-size:20px">${big}</div><div id="pad-hint" class="pad-hint">${hint}</div></div>${extra}<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="${cId}" class="btn secondary small">Center</button><button id="${mId}" class="btn secondary small">${mLbl}</button></div></div>`;
}

const state: AppState = {
  screen: 'join',
  roomCode: getInitialRoomCode(),
  playerName: savedPrefs.playerName,
  signalingUrl: resolveDefaultSignalingUrl(),
  playerId: '',
  slot: 1,
  characterId: savedPrefs.characterId,
  themeColor: savedPrefs.themeColor,
  takenCharacters: [],
  mySeat: null,
  reconnecting: false,
  transport: 'disconnected',
  rttMs: null,
  inputMode: savedPrefs.inputMode,
  sensorStatus: 'unknown',
  calibrated: false,
  calProgress: 0,
  holding: false,
  phaseText: 'Ready',
  frame: 1,
  roll: 1,
  totalScore: 0,
  canThrow: true,
  activePlayerId: '',
  activePlayerName: '',
  turnPhase: 'aiming',
  moneyRackIndex: null,
  isMoneyBall: false,
  callout: '',
  errorText: '',
  lateralOffsetM: 0,
  aimYaw: 0,
  swingProgress: 0,
  spinHint: 0,
  handedness: savedPrefs.handedness,
  ppPowerMode: false,
  rawGyro: { alpha: 0, beta: 0, gamma: 0 },
  hub: {
    mode: 'lobby',
    activeGameId: null,
    isHost: false,
    page: 0,
    totalPages: 2,
    hoveredGameId: null,
    myVote: null,
    votedCount: 0,
    totalPlayers: 0,
    countdownSec: null,
    countdownGameId: null,
    leaderPlayerId: null,
    myWins: 0,
    briefingReadyCount: 0,
    briefingTotalPlayers: 0,
    myBriefingReady: false,
    exitVoteCount: 0,
    exitVoteTotal: 0,
    myExitVote: false,
    postGamePlayAgainCount: 0,
    postGameMainMenuCount: 0,
    postGameTotalPlayers: 1,
    myPostGameVote: null,
  },
};

let imuSeq = 0;
let lastImuSendMs = 0;
let lastPointerSendMs = 0;
let pointerPadDragging = false;
let activeTouchGuardAngle: 'horizontal' | 'vertical' | null = null;
let motionListenerAttached = false;
let latestOrientationDeg: { alpha: number; beta: number; gamma: number } | null = null;
let sensorWatchdogTimer: number | null = null;
let receivedAnySensorEvent = false;
let pulseTimeout: number | null = null;

// Join-screen room polling & seamless reconnect state
let roomPollTimer: number | null = null;
let sessionActive = false;
let autoReconnectTimer: number | null = null;
let autoReconnectAttempt = 0;
let appliedMySeatCode = '';

// Touch-swipe tracking
let swipeActive = false;
let swipeStartX = 0;
let swipeStartY = 0;
let swipeStartT = 0;
let swipeMidX = 0;
let swipeMidY = 0;
let swipeHasMid = false;
let swipeLastX = 0;
let swipeLastY = 0;

function applyThemeAccent(): void {
  const spec = getThemeColorById(state.themeColor);
  document.documentElement.style.setProperty('--accent', spec.hex);
}

function isTakenByOther(id: CharacterId): boolean {
  if (!state.takenCharacters.includes(id)) return false;
  if (state.mySeat && state.mySeat.characterId === id) return false;
  return true;
}

function ensureValidSelectedCharacter(): void {
  if (!isTakenByOther(state.characterId)) return;
  for (const spec of CHARACTER_CATALOG) {
    if (!isTakenByOther(spec.id)) {
      state.characterId = spec.id;
      return;
    }
  }
}

function stopRoomPolling(): void {
  if (roomPollTimer !== null) {
    clearInterval(roomPollTimer);
    roomPollTimer = null;
  }
}

function stopAutoReconnect(): void {
  if (autoReconnectTimer !== null) {
    clearTimeout(autoReconnectTimer);
    autoReconnectTimer = null;
  }
  autoReconnectAttempt = 0;
}

async function fetchRoomInfo(code: string): Promise<void> {
  const norm = normalizeRoomCode(code);
  if (norm.length !== 4 || state.screen !== 'join') return;
  try {
    const res = await fetch(resolveRoomApiUrl(state.signalingUrl, norm, guestId));
    if (state.screen !== 'join' || normalizeRoomCode(state.roomCode) !== norm) return;
    if (!res.ok) {
      state.takenCharacters = [];
      state.mySeat = null;
      updateJoinPickerDom();
      return;
    }
    const data = (await res.json()) as {
      exists?: boolean;
      takenCharacters?: CharacterId[];
      mySeat?: MySeatInfo | null;
    };
    state.takenCharacters = Array.isArray(data.takenCharacters)
      ? data.takenCharacters.filter(isValidCharacterId)
      : [];
    state.mySeat = data.mySeat ?? null;

    // Restore player's reserved seat once per room code so reconnect feels effortless
    if (state.mySeat && appliedMySeatCode !== norm) {
      appliedMySeatCode = norm;
      state.characterId = state.mySeat.characterId;
      state.themeColor = state.mySeat.themeColor;
      if (!state.playerName) {
        state.playerName = state.mySeat.name;
        const nameInput = $('name-input') as HTMLInputElement | null;
        if (nameInput && !nameInput.value) {
          nameInput.value = state.playerName;
        }
      }
      applyThemeAccent();
    }

    ensureValidSelectedCharacter();
    updateJoinPickerDom();
  } catch {
    // Ignore transient network errors while polling room availability
  }
}

function startRoomPolling(): void {
  stopRoomPolling();
  if (state.screen !== 'join') return;
  if (normalizeRoomCode(state.roomCode).length === 4) {
    void fetchRoomInfo(state.roomCode);
  }
  roomPollTimer = window.setInterval(() => {
    if (state.screen === 'join' && normalizeRoomCode(state.roomCode).length === 4) {
      void fetchRoomInfo(state.roomCode);
    }
  }, 2500);
}

function scheduleAutoReconnect(): void {
  if (!sessionActive || state.screen !== 'play') return;
  if (autoReconnectTimer !== null) return;
  const delayMs = Math.min(3000, 700 + autoReconnectAttempt * 800);
  autoReconnectAttempt++;
  autoReconnectTimer = window.setTimeout(() => {
    autoReconnectTimer = null;
    if (!sessionActive || state.screen !== 'play' || transport.isSocketOpen()) return;
    transport.connect(
      state.signalingUrl,
      state.roomCode,
      state.playerName,
      guestId,
      state.characterId,
      state.themeColor,
    );
  }, delayMs);
}

const haptics = new HapticsService(() => {
  const pad = $('hold-pad');
  if (pad) {
    pad.classList.add('pulse');
    if (pulseTimeout !== null) clearTimeout(pulseTimeout);
    pulseTimeout = window.setTimeout(() => pad.classList.remove('pulse'), 180);
  }
});

const transport = new ControllerTransport({
  onJoined: ({ roomCode, playerId, slot, characterId, themeColor, reconnected }) => {
    stopRoomPolling();
    stopAutoReconnect();
    sessionActive = true;
    state.reconnecting = false;
    state.roomCode = roomCode;
    state.playerId = playerId;
    state.slot = slot;
    state.characterId = characterId;
    state.themeColor = themeColor;
    if (!state.playerName) {
      state.playerName = `Player ${slot}`;
    }
    // Never overwrite the user's saved favorite avatar if this room forced a fallback,
    // and never overwrite blank saved name with an auto-generated "Player N".
    applyThemeAccent();

    state.screen = 'play';
    state.errorText = '';
    if (reconnected) {
      state.callout = 'Reconnected! Your turn state is synced.';
    }
    haptics.trigger('connected');

    if (state.inputMode === 'touch' || (reconnected && state.calibrated)) {
      state.calibrated = true;
      state.calProgress = 1;
      state.phaseText = state.inputMode === 'touch' ? 'Swipe Up to Bowl' : 'Hold Button & Swing!';
      transport.sendCtrl({
        type: 'CALIBRATED',
        v: PROTOCOL_VERSION,
        quality: 1,
        mode: state.inputMode,
        t: Date.now(),
      });
    } else {
      startCalibrationFlow();
    }
    render();
  },
  onTransportChange: (mode) => {
    state.transport = mode;
    updateDynamicHud();
  },
  onCtrlMessage: (msg: CtrlMessage) => {
    if (msg.type === 'HUB_STATE') {
      const prevMode = state.hub.mode;
      const prevGame = state.hub.activeGameId;
      const prevIsHost = state.hub.isHost;
      const prevMyVote = state.hub.myVote;
      state.hub = {
        mode: msg.mode,
        activeGameId: msg.activeGameId,
        isHost: msg.isHost,
        page: msg.page,
        totalPages: msg.totalPages,
        hoveredGameId: msg.hoveredGameId,
        myVote: msg.myVote,
        votedCount: msg.votedCount,
        totalPlayers: msg.totalPlayers,
        countdownSec: msg.countdownSec,
        countdownGameId: msg.countdownGameId,
        leaderPlayerId: msg.leaderPlayerId,
        myWins: msg.myWins,
        briefingReadyCount: msg.briefingReadyCount,
        briefingTotalPlayers: msg.briefingTotalPlayers,
        myBriefingReady: msg.myBriefingReady,
        exitVoteCount: msg.exitVoteCount,
        exitVoteTotal: msg.exitVoteTotal,
        myExitVote: msg.myExitVote,
        postGamePlayAgainCount: msg.postGamePlayAgainCount ?? 0,
        postGameMainMenuCount: msg.postGameMainMenuCount ?? 0,
        postGameTotalPlayers: msg.postGameTotalPlayers ?? Math.max(1, msg.totalPlayers),
        myPostGameVote: msg.myPostGameVote ?? null,
      };
      if (
        state.screen === 'play' &&
        (prevMode !== msg.mode || prevGame !== msg.activeGameId || prevIsHost !== msg.isHost)
      ) {
        state.holding = false;
        if (msg.mode === 'hub') {
          pointerTracker.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'darts') {
          dartEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'golf') {
          golfEngine.recenter(0);
        } else if (msg.mode === 'game' && msg.activeGameId === 'archery') {
          archeryEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'basketball') {
          basketballEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'chambara') {
          chambaraEngine.reset();
        } else if (msg.mode === 'game' && msg.activeGameId === 'baseball') {
          baseballEngine.reset();
        } else if (msg.mode === 'game' && msg.activeGameId === 'curling') {
          curlingEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'frisbee') {
          frisbeeEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'boxing') {
          boxingEngine.reset();
        } else if (msg.mode === 'game' && msg.activeGameId === 'pingpong') {
          pingpongEngine.reset();
          pingpongEngine.setHandedness(state.handedness);
          transport.sendCtrl({
            type: 'PINGPONG_HANDEDNESS',
            v: PROTOCOL_VERSION,
            handedness: state.handedness,
          });
        } else if (msg.mode === 'game' && msg.activeGameId === 'shuffleboard') {
          curlingEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'airhockey') {
          airhockeyEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'tennis') {
          tennisEngine.reset();
          pointerTracker.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'clayshooting') {
          clayEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'cornhole') {
          cornholeEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'dogfight') {
          dogfightEngine.recenter();
        } else if (msg.mode === 'game' && msg.activeGameId === 'chefflip') {
          chefflipEngine.recenter();
        }
        render();
      } else if (state.screen === 'play' && prevMyVote !== msg.myVote) {
        updateDynamicHud();
      } else {
        updateDynamicHud();
      }
    } else if (msg.type === 'TURN_STATE') {
      const prevPhase = state.turnPhase;
      const prevFrame = state.frame;
      const prevRoll = state.roll;
      state.frame = msg.frame;
      state.roll = msg.roll;
      state.totalScore = msg.totalScore;
      state.canThrow = msg.canThrow;
      state.activePlayerId = msg.activePlayerId;
      state.activePlayerName = msg.activePlayerName;
      state.turnPhase = msg.phase;
      state.moneyRackIndex = msg.moneyRackIndex ?? null;
      state.isMoneyBall = Boolean(msg.isMoneyBall);
      state.callout = msg.lastCallout ?? '';
      if (
        state.hub.activeGameId === 'golf' &&
        msg.phase === 'aiming' &&
        (prevPhase !== 'aiming' || prevFrame !== msg.frame || prevRoll !== msg.roll)
      ) {
        golfEngine.recenter(0);
      }
      if (
        state.screen === 'play' &&
        state.hub.mode === 'game' &&
        (prevPhase === 'game_over') !== (msg.phase === 'game_over')
      ) {
        render();
      } else if (
        state.screen === 'play' &&
        (state.hub.activeGameId === 'basketball' || state.hub.activeGameId === 'tennis') &&
        (prevPhase === 'picking') !== (msg.phase === 'picking')
      ) {
        render();
      } else {
        updateDynamicHud();
      }
    } else if (msg.type === 'HAPTIC') {
      haptics.trigger(msg.pattern);
    }
  },
  onRttUpdate: (rttMs) => {
    state.rttMs = rttMs;
    updateDynamicHud();
  },
  onError: (message, code, takenCharacters) => {
    if (code === 'CHARACTER_TAKEN' && Array.isArray(takenCharacters)) {
      state.takenCharacters = takenCharacters.filter(isValidCharacterId);
      ensureValidSelectedCharacter();
    }
    if (state.screen === 'play' && state.reconnecting) {
      // Retry quietly while reconnecting unless the room was destroyed
      if (code === 'INVALID_ROOM') {
        sessionActive = false;
        stopAutoReconnect();
        state.reconnecting = false;
        state.errorText = message;
        state.screen = 'join';
        render();
        return;
      }
      scheduleAutoReconnect();
      return;
    }
    if (state.screen === 'join') {
      transport.disconnect();
    }
    state.errorText = message;
    render();
  },
  onDisconnect: (reason) => {
    if (sensorWatchdogTimer !== null) {
      clearTimeout(sensorWatchdogTimer);
      sensorWatchdogTimer = null;
    }
    state.holding = false;
    swipeActive = false;

    if (reason === 'Host ended the session' || !sessionActive || state.screen !== 'play') {
      sessionActive = false;
      stopAutoReconnect();
      state.reconnecting = false;
      state.errorText = reason;
      state.screen = 'join';
      render();
      return;
    }

    // Seamless mid-match recovery: stay on play screen and reconnect automatically!
    state.reconnecting = true;
    state.canThrow = false;
    state.callout = 'Connection lost — reconnecting...';
    render();
    scheduleAutoReconnect();
  },
});

// Automatically recover when player unlocks phone or switches back to browser tab
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sessionActive && state.screen === 'play') {
    if (!transport.probeConnection()) {
      state.reconnecting = true;
      updateDynamicHud();
      stopAutoReconnect();
      transport.connect(
        state.signalingUrl,
        state.roomCode,
        state.playerName,
        guestId,
        state.characterId,
        state.themeColor,
      );
    }
  }
});

async function requestMotionPermissionsIfNeeded(): Promise<'granted' | 'denied' | 'unavailable'> {
  if (typeof window.DeviceMotionEvent === 'undefined') {
    return 'unavailable';
  }
  if (
    !window.isSecureContext &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return 'unavailable';
  }

  const dm = window.DeviceMotionEvent as unknown as DeviceMotionConstructorWithPermission;
  const dor = (
    window as unknown as { DeviceOrientationEvent?: DeviceMotionConstructorWithPermission }
  ).DeviceOrientationEvent;

  try {
    const dmPromise =
      typeof dm.requestPermission === 'function'
        ? dm.requestPermission()
        : Promise.resolve('granted' as const);
    const dorPromise =
      dor && typeof dor.requestPermission === 'function'
        ? dor.requestPermission().catch(() => 'denied' as const)
        : Promise.resolve('granted' as const);

    const [dmResult] = await Promise.all([dmPromise, dorPromise]);
    return dmResult === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

function attachMotionListener(): void {
  if (motionListenerAttached) return;
  motionListenerAttached = true;

  window.addEventListener('deviceorientation', (ev: DeviceOrientationEvent) => {
    if (ev.alpha !== null && ev.beta !== null && ev.gamma !== null) {
      latestOrientationDeg = {
        alpha: ev.alpha,
        beta: ev.beta,
        gamma: ev.gamma,
      };
      receivedAnySensorEvent = true;

      if (
        state.screen === 'play' &&
        state.inputMode === 'imu' &&
        (state.hub.mode === 'hub' ||
          (state.hub.mode === 'game' &&
            (state.hub.activeGameId === 'basketball' || state.hub.activeGameId === 'tennis') &&
            state.turnPhase === 'picking'))
      ) {
        const ptr = pointerTracker.updateOrientation(latestOrientationDeg);
        const now = performance.now();
        if (now - lastPointerSendMs >= 30) {
          lastPointerSendMs = now;
          transport.sendImu({
            type: 'POINTER_POSE',
            v: PROTOCOL_VERSION,
            seq: ++imuSeq,
            t: now,
            x: ptr.x,
            y: ptr.y,
            tiltRad: ptr.tiltRad,
            visible: true,
          });
          updatePointerCursorDom();
        }
      }
    }
  });

  window.addEventListener('devicemotion', (ev: DeviceMotionEvent) => {
    if (state.inputMode !== 'imu' || state.screen !== 'play' || state.hub.mode !== 'game') return;
    const acc = ev.accelerationIncludingGravity;
    const rot = ev.rotationRate;
    if (!acc || (acc.x === null && acc.y === null && acc.z === null)) return;

    const rawAlpha = rot?.alpha ?? 0;
    const rawBeta = rot?.beta ?? 0;
    const rawGamma = rot?.gamma ?? 0;
    state.rawGyro = {
      alpha: Math.round(rawAlpha),
      beta: Math.round(rawBeta),
      gamma: Math.round(rawGamma),
    };

    receivedAnySensorEvent = true;
    const sample: RawImuSample = {
      timestampMs: performance.now(),
      accelIncludingGravity: {
        x: acc.x ?? 0,
        y: acc.y ?? 0,
        z: acc.z ?? 0,
      },
      rotationRateDegPerSec: {
        alpha: rawAlpha,
        beta: rawBeta,
        gamma: rawGamma,
      },
      orientationDeg: latestOrientationDeg,
      holdButton: state.holding && state.canThrow,
    };

    if (state.hub.activeGameId === 'darts') {
      const dout = dartEngine.processRawSample(sample);
      state.aimYaw = dout.normX;
      state.swingProgress = dout.powerPreview;
      if (dout.fumbled) {
        haptics.trigger('fumble');
        state.callout = 'Flick forward firmly!';
      }
      if (dout.release) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({
          type: 'DART_RELEASE',
          v: PROTOCOL_VERSION,
          release: dout.release,
        });
      }
      const nowD = performance.now();
      if (nowD - lastImuSendMs >= 26) {
        lastImuSendMs = nowD;
        emitAimPose(0, dout.normX, dout.normY, dout.powerPreview, 0, dout.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'golf') {
      const gout = golfEngine.processRawSample(sample);
      state.aimYaw = gout.aimAngleRad;
      state.swingProgress = gout.powerPreview;
      if (gout.fumbled) {
        haptics.trigger('fumble');
        state.callout = 'Swing gently back & forward to putt!';
      }
      if (gout.putt) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({
          type: 'GOLF_PUTT',
          v: PROTOCOL_VERSION,
          putt: gout.putt,
        });
      }
      const nowG = performance.now();
      if (nowG - lastImuSendMs >= 26) {
        lastImuSendMs = nowG;
        emitAimPose(0, gout.aimAngleRad, 0, gout.powerPreview, 0, gout.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'archery') {
      const aout = archeryEngine.processRawSample(sample);
      state.aimYaw = aout.normX;
      state.swingProgress = aout.drawPower;
      if (aout.fumbled) {
        haptics.trigger('fumble');
        state.callout = 'Hold longer to draw the bow!';
      }
      if (aout.release) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({
          type: 'ARCHERY_RELEASE',
          v: PROTOCOL_VERSION,
          release: aout.release,
        });
      }
      const nowA = performance.now();
      if (nowA - lastImuSendMs >= 26) {
        lastImuSendMs = nowA;
        emitAimPose(0, aout.normX, aout.normY, aout.drawPower, 0, aout.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'basketball') {
      if (state.turnPhase === 'picking') return;
      const bout = basketballEngine.processRawSample(sample);
      state.aimYaw = bout.aimAngleRad;
      state.swingProgress = bout.powerPreview;
      if (bout.grabbed && state.canThrow) {
        haptics.trigger('hold');
        transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding: true });
      }
      if ((bout.dropped || bout.fumbled) && state.canThrow) {
        haptics.trigger('fumble');
        transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding: false });
        state.callout = 'Swing upward & release to shoot!';
      }
      if (bout.shot && state.canThrow) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({
          type: 'BASKETBALL_SHOT',
          v: PROTOCOL_VERSION,
          shot: bout.shot,
        });
      }
      const nowB = performance.now();
      if (nowB - lastImuSendMs >= 26) {
        lastImuSendMs = nowB;
        emitAimPose(0, bout.aimAngleRad, 0, bout.powerPreview, 0, bout.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'chambara') {
      const cout = chambaraEngine.processRawSample(sample);
      state.aimYaw = cout.swordYawRad;
      if (cout.action && (state.canThrow || (cout.action.kind === 'guard' && cout.action.guardAngle === 'none'))) {
        haptics.trigger(cout.action.kind === 'slash' ? 'release' : 'hold');
        transport.sendCtrl({ type: 'CHAMBARA_ACTION', v: PROTOCOL_VERSION, action: cout.action });
      }
      const nowC = performance.now();
      if (nowC - lastImuSendMs >= 16) {
        lastImuSendMs = nowC;
        emitAimPose(0, cout.swordYawRad, 0, 0, 0, cout.phase, cout.swordPitchRad, cout.swordRollRad);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'baseball') {
      const bo = baseballEngine.processRawSample(sample);
      if (bo.swing && state.canThrow) {
        haptics.trigger('release');
        transport.sendCtrl({ type: 'BASEBALL_SWING', v: PROTOCOL_VERSION, swing: bo.swing });
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'curling') {
      const sliding = state.turnPhase === 'rolling';
      const co = curlingEngine.processRawSample(sample, sliding);
      state.aimYaw = co.aimAngleRad;
      state.swingProgress = co.powerPreview;
      if (sliding && co.sweepIntensity > 0.35 && state.canThrow) {
        haptics.trigger('hold');
        transport.sendCtrl({ type: 'CURLING_SWEEP', v: PROTOCOL_VERSION, intensity: co.sweepIntensity });
      } else if (!sliding && co.throwPayload && state.canThrow) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({ type: 'CURLING_THROW', v: PROTOCOL_VERSION, throwPayload: co.throwPayload });
      }
      const nowCur = performance.now();
      if (nowCur - lastImuSendMs >= 28) {
        lastImuSendMs = nowCur;
        emitAimPose(0, co.aimAngleRad, 0, co.powerPreview, co.curlSpin, co.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'frisbee') {
      const fo = frisbeeEngine.processRawSample(sample);
      state.aimYaw = fo.aimAngleRad;
      state.swingProgress = fo.powerPreview;
      if (fo.throwPayload && state.canThrow) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({ type: 'FRISBEE_THROW', v: PROTOCOL_VERSION, throwPayload: fo.throwPayload });
      }
      const nowF = performance.now();
      if (nowF - lastImuSendMs >= 28) {
        lastImuSendMs = nowF;
        emitAimPose(0, fo.aimAngleRad, 0, fo.powerPreview, 0, fo.phase, 0, fo.tiltRad);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'boxing') {
      const bxo = boxingEngine.processRawSample(sample);
      if (bxo.action && (state.canThrow || (bxo.action.kind === 'guard' && !bxo.action.guardActive))) {
        haptics.trigger(bxo.action.kind === 'guard' ? 'hold' : 'release');
        transport.sendCtrl({ type: 'BOXING_ACTION', v: PROTOCOL_VERSION, action: bxo.action });
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'pingpong') {
      const ppo = pingpongEngine.processRawSample(sample);
      const nowP = performance.now();
      if (nowP - lastImuSendMs >= 16) {
        lastImuSendMs = nowP;
        emitAimPose(ppo.paddleX, ppo.paddleYaw, 0, ppo.powerHeld ? 1 : 0, ppo.strokeSide === 'backhand' ? -1 : 1, ppo.phase, ppo.paddlePitch, ppo.paddleRoll);
      }
      if (ppo.stroke && state.canThrow) {
        haptics.trigger(ppo.stroke.powerModifier ? 'hold' : 'release');
        transport.sendCtrl({ type: 'PINGPONG_STROKE', v: PROTOCOL_VERSION, stroke: ppo.stroke });
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'shuffleboard') {
      const so = curlingEngine.processRawSample(sample, false);
      state.aimYaw = so.aimAngleRad;
      state.swingProgress = so.powerPreview;
      if (so.throwPayload && state.canThrow) {
        haptics.trigger('release');
        state.holding = false;
        transport.sendCtrl({
          type: 'SHUFFLEBOARD_SLIDE',
          v: PROTOCOL_VERSION,
          slide: { aimAngleRad: so.throwPayload.aimAngleRad, power: so.throwPayload.power, source: 'imu', clientTimestampMs: so.throwPayload.clientTimestampMs },
        });
      }
      const nowSh = performance.now();
      if (nowSh - lastImuSendMs >= 28) {
        lastImuSendMs = nowSh;
        emitAimPose(0, so.aimAngleRad, 0, so.powerPreview, 0, so.phase, 0, 0);
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'airhockey') {
      const ao = airhockeyEngine.processRawSample(sample);
      const nowAh = performance.now();
      if (nowAh - lastImuSendMs >= 24 && state.canThrow) {
        lastImuSendMs = nowAh;
        emitAimPose(ao.normX, 0, ao.normY, 0, 0, 'aiming', 0, 0);
      }
      return;
    }

    if (state.hub.activeGameId === 'tennis') {
      if (state.turnPhase === 'picking') return;
      const to = tennisEngine.processRawSample({ ...sample, holdButton: state.holding });
      const nowTn = performance.now();
      if (nowTn - lastImuSendMs >= 28 && state.canThrow) {
        lastImuSendMs = nowTn;
        emitAimPose(to.moveX, 0, 0, state.holding ? 1 : 0, 0, to.phase, 0, 0);
      }
      if (to.swing && state.canThrow) {
        haptics.trigger('release');
        transport.sendCtrl({ type: 'TENNIS_SWING', v: PROTOCOL_VERSION, swing: to.swing });
      }
      return;
    }

    if (state.hub.activeGameId === 'clayshooting') {
      const co = clayEngine.processRawSample(sample);
      const nowCs = performance.now();
      if (nowCs - lastImuSendMs >= 24) {
        lastImuSendMs = nowCs;
        emitAimPose(co.normX, 0, co.normY);
      }
      return;
    }

    if (state.hub.activeGameId === 'cornhole') {
      const co = cornholeEngine.processRawSample({ ...sample, holdButton: state.holding });
      const nowCh = performance.now();
      if (nowCh - lastImuSendMs >= 28 && state.canThrow) {
        lastImuSendMs = nowCh;
        emitAimPose(co.lateralOffset, co.aimAngleRad, 0, co.powerPreview, 0, co.holding ? 'backswing' : 'aiming');
      }
      if (co.toss && state.canThrow) {
        haptics.trigger('release');
        transport.sendCtrl({ type: 'CORNHOLE_TOSS', v: PROTOCOL_VERSION, toss: co.toss });
      }
      return;
    }

    if (state.hub.activeGameId === 'dogfight') {
      const dfo = dogfightEngine.processRawSample({ ...sample, holdButton: state.holding });
      const nowDf = performance.now();
      if (nowDf - lastImuSendMs >= 24 && state.canThrow) {
        lastImuSendMs = nowDf;
        emitAimPose(dfo.roll, 0, dfo.pitch);
      }
      return;
    }

    if (state.hub.activeGameId === 'chefflip') {
      const cfo = chefflipEngine.processRawSample(sample);
      const nowCf = performance.now();
      if (nowCf - lastImuSendMs >= 28 && state.canThrow) {
        lastImuSendMs = nowCf;
        emitAimPose(cfo.tiltX, 0, cfo.tiltY);
      }
      if (cfo.flip && state.canThrow) {
        haptics.trigger('release');
        transport.sendCtrl({ type: 'CHEFFLIP_FLIP', v: PROTOCOL_VERSION, flip: cfo.flip });
      }
      return;
    }

    const out = motionEngine.processRawSample(sample);
    state.calibrated = out.calibrated;
    state.calProgress = out.calibrationProgress;
    state.aimYaw = out.aimYaw;
    state.swingProgress = out.swingProgress;
    state.spinHint = out.spinHint;
    state.lateralOffsetM = out.lateralOffsetM;

    if (out.justCalibrated) {
      haptics.trigger('calibrated');
      state.phaseText = 'Hold Button & Swing!';
      transport.sendCtrl({
        type: 'CALIBRATED',
        v: PROTOCOL_VERSION,
        quality: out.justCalibrated.quality,
        mode: 'imu',
        t: Date.now(),
      });
    }

    if (out.fumbled) {
      haptics.trigger('fumble');
      state.callout = 'Hold & Swing Forward!';
    }

    if (out.release) {
      haptics.trigger('release');
      state.holding = false;
      state.phaseText = 'Nice Throw!';
      transport.sendCtrl({
        type: 'BOWL_RELEASE',
        v: PROTOCOL_VERSION,
        release: out.release,
      });
    }

    const now = performance.now();
    if (now - lastImuSendMs >= 22) {
      lastImuSendMs = now;
      transport.sendImu({
        type: 'IMU_AIM_POSE',
        v: PROTOCOL_VERSION,
        seq: ++imuSeq,
        t: now,
        phase: out.phase,
        lateralOffset: clamp(out.lateralOffsetM / 0.42, -1, 1),
        aimYaw: out.aimYaw,
        pitch: out.pitch,
        roll: out.roll,
        swingProgress: out.swingProgress,
        spinHint: out.spinHint,
      });
    }

    updateDynamicHud();
  });
}

function startCalibrationFlow(): void {
  state.calibrated = false;
  state.calProgress = 0;
  state.phaseText = 'Hold Still (0.6s)...';
  motionEngine.startCalibration();
  attachMotionListener();

  if (sensorWatchdogTimer !== null) clearTimeout(sensorWatchdogTimer);
  receivedAnySensorEvent = false;
  sensorWatchdogTimer = window.setTimeout(() => {
    if (!receivedAnySensorEvent && state.inputMode === 'imu' && state.screen === 'play') {
      state.inputMode = 'touch';
      state.calibrated = true;
      state.calProgress = 1;
      state.phaseText = 'Touch Mode: Swipe Up to Bowl';
      state.callout = 'No IMU detected — switched to Touch Swipe';
      transport.sendCtrl({
        type: 'CALIBRATED',
        v: PROTOCOL_VERSION,
        quality: 1,
        mode: 'touch',
        t: Date.now(),
      });
      render();
    }
  }, 1400);
}

function nudgeLateral(deltaM: number): void {
  state.lateralOffsetM = motionEngine.nudgeLateral(deltaM);
  haptics.trigger('hold');
  transport.sendCtrl({
    type: 'UI_ACTION',
    v: PROTOCOL_VERSION,
    action: deltaM < 0 ? 'NUDGE_LEFT' : 'NUDGE_RIGHT',
    value: state.lateralOffsetM,
  });
  sendImmediatePose();
  updateDynamicHud();
}

function sendImmediatePose(): void {
  const now = performance.now();
  transport.sendImu({
    type: 'IMU_AIM_POSE',
    v: PROTOCOL_VERSION,
    seq: ++imuSeq,
    t: now,
    phase: state.holding ? 'aiming' : 'idle',
    lateralOffset: clamp(state.lateralOffsetM / 0.42, -1, 1),
    aimYaw: state.aimYaw,
    pitch: 0,
    roll: state.spinHint * 0.7,
    swingProgress: state.swingProgress,
    spinHint: state.spinHint,
  });
}

function emitTouchRelease(dx: number, dy: number, curveX: number, durationMs: number): void {
  const distUp = Math.max(0, -dy);
  if (distUp < 45) {
    haptics.trigger('fumble');
    state.callout = 'Swipe higher to throw!';
    updateDynamicHud();
    return;
  }

  const pxPerSec = distUp / Math.max(0.08, durationMs / 1000);
  const speedMps = clamp(4.2 + (pxPerSec / 1400) * 6.8, 4.2, 11.0);
  const aimAngleRad = clamp((dx / 320) * 0.24, -0.22, 0.22);
  const spinRpm = clamp((curveX / 120) * 420, -450, 450);

  const release: BowlReleasePayload = {
    speedMps: Number(speedMps.toFixed(2)),
    aimAngleRad: Number(aimAngleRad.toFixed(4)),
    lateralOffsetM: Number(state.lateralOffsetM.toFixed(4)),
    spinRpm: Number(spinRpm.toFixed(1)),
    loft: 0.04,
    source: 'touch',
    clientTimestampMs: performance.now(),
  };

  haptics.trigger('release');
  state.callout = `${speedMps.toFixed(1)} m/s • ${Math.round(spinRpm)} RPM`;
  transport.sendCtrl({
    type: 'BOWL_RELEASE',
    v: PROTOCOL_VERSION,
    release,
  });
  updateDynamicHud();
}

function updateJoinPickerDom(): void {
  if (state.screen !== 'join') return;

  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-char-id]');
  buttons.forEach((btn) => {
    const id = btn.dataset['charId'] as CharacterId;
    const taken = isTakenByOther(id);
    const selected = state.characterId === id;
    btn.disabled = taken;
    btn.classList.toggle('taken', taken);
    btn.classList.toggle('selected', selected);
    const existingTag = btn.querySelector('.taken-tag');
    if (taken && !existingTag) {
      const tag = document.createElement('span');
      tag.className = 'taken-tag';
      tag.textContent = 'TAKEN';
      btn.appendChild(tag);
    } else if (!taken && existingTag) {
      existingTag.remove();
    }
  });

  const swatches = document.querySelectorAll<HTMLButtonElement>('[data-theme-color]');
  swatches.forEach((sw) => {
    const id = sw.dataset['themeColor'] as ThemeColorId;
    sw.classList.toggle('selected', state.themeColor === id);
  });

  const charLabel = $('selected-char-label');
  if (charLabel) {
    const c = getCharacterById(state.characterId);
    charLabel.textContent = c.name;
  }

  const colorLabel = $('selected-color-label');
  if (colorLabel) {
    const t = getThemeColorById(state.themeColor);
    colorLabel.textContent = t.name;
    colorLabel.style.color = t.hex;
    charPreview?.setThemeHex(t.hex);
  }
  if (charPreview && charPreview.getState().characterId !== state.characterId) {
    charPreview.setCharacter(state.characterId, false);
  }

  const rejoinHost = $('rejoin-banner-host');
  if (rejoinHost) {
    if (state.mySeat) {
      const sc = getCharacterById(state.mySeat.characterId);
      rejoinHost.innerHTML = `<div class="rejoin-banner">Welcome back! Reclaiming seat P${state.mySeat.slot} as ${sc.emoji} ${escapeHtml(state.mySeat.name)}.</div>`;
    } else {
      rejoinHost.innerHTML = '';
    }
  }
}

function sendPointerPoseNow(): void {
  const ptr = pointerTracker.getPosition();
  transport.sendImu({
    type: 'POINTER_POSE',
    v: PROTOCOL_VERSION,
    seq: ++imuSeq,
    t: performance.now(),
    x: ptr.x,
    y: ptr.y,
    tiltRad: ptr.tiltRad,
    visible: true,
  });
  updatePointerCursorDom();
}

function updatePointerCursorDom(): void {
  const dot = $('hub-cursor-dot');
  if (dot) {
    const ptr = pointerTracker.getPosition();
    dot.style.left = `${ptr.x * 100}%`;
    dot.style.top = `${ptr.y * 100}%`;
  }
}

function getHostLaunchTargetGame(): MinigameId {
  if (state.hub.hoveredGameId && getMinigameById(state.hub.hoveredGameId).playable) {
    return state.hub.hoveredGameId;
  }
  if (state.hub.myVote && getMinigameById(state.hub.myVote).playable) {
    return state.hub.myVote;
  }
  return 'bowling';
}

function updateDynamicHud(): void {
  if (state.screen !== 'play') return;

  const badge = $('transport-badge');
  if (badge) {
    if (state.reconnecting) {
      badge.textContent = 'Reconnecting...';
      badge.className = 'badge danger';
    } else {
      const rtt = state.rttMs !== null ? ` ${state.rttMs}ms` : '';
      if (state.transport === 'webrtc') {
        badge.textContent = `P2P${rtt}`;
        badge.className = 'badge ok';
      } else if (state.transport === 'ws-fallback') {
        badge.textContent = `WS Relay${rtt}`;
        badge.className = 'badge warn';
      } else {
        badge.textContent = state.transport;
        badge.className = 'badge';
      }
    }
  }

  if (state.hub.mode === 'hub') {
    const banner = $('hub-banner');
    const big = $('hub-status-big');
    const sub = $('hub-status-sub');
    if (banner && big && sub) {
      const hasCountdown = state.hub.countdownSec !== null && state.hub.countdownGameId !== null;
      banner.classList.toggle('countdown', hasCountdown);
      if (hasCountdown) {
        const g = getMinigameById(state.hub.countdownGameId);
        big.textContent = `Starting ${g.name} in ${state.hub.countdownSec}s!`;
        sub.textContent = 'Change your vote to cancel countdown';
      } else {
        const hovered = state.hub.hoveredGameId ? getMinigameById(state.hub.hoveredGameId) : null;
        const myVote = state.hub.myVote ? getMinigameById(state.hub.myVote) : null;
        big.textContent = hovered
          ? `Pointing at: ${hovered.name}`
          : 'Point at a game & tap Click!';
        sub.textContent = `Votes: ${state.hub.votedCount}/${state.hub.totalPlayers}${
          myVote ? ` • Your vote: ${myVote.name}` : ''
        } • Page ${state.hub.page + 1}/${state.hub.totalPages}`;
      }
    }
    const hostLaunchBtn = $('host-launch-btn');
    if (hostLaunchBtn) {
      const target = getMinigameById(getHostLaunchTargetGame());
      hostLaunchBtn.innerHTML = `<span>👑 HOST LAUNCH: ${escapeHtml(target.name.toUpperCase())}</span><small>Override votes &amp; start immediately</small>`;
    }
    updatePointerCursorDom();
    return;
  }

  if (state.hub.mode === 'briefing') {
    const rBtn = $('briefing-ready-btn');
    if (rBtn) {
      rBtn.classList.toggle('ready', state.hub.myBriefingReady);
      rBtn.textContent = state.hub.myBriefingReady
        ? `✓ READY! Waiting (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})`
        : `✅ I'M READY! (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})`;
    }
    syncExitButtonDom();
    return;
  }

  if (state.hub.mode === 'lobby') {
    return;
  }

  syncExitButtonDom();

  if (state.hub.mode === 'game' && state.turnPhase === 'game_over') {
    const playCount = state.hub.postGamePlayAgainCount;
    const menuCount = state.hub.postGameMainMenuCount;
    const total = Math.max(1, state.hub.postGameTotalPlayers);
    const voted = playCount + menuCount;
    const isTie = total > 1 && voted === total && playCount === menuCount;
    const myVote = state.hub.myPostGameVote;

    const statusEl = $('pg-status');
    if (statusEl) {
      statusEl.textContent = isTie
        ? `⚖️ Tie (${playCount}–${menuCount})! Flip a vote or Host decides`
        : total === 1
          ? 'Match Complete — Play Again or Main Menu?'
          : `Votes: ${voted}/${total} • Majority wins once all vote`;
    }

    const playBtn = $('pg-play-btn');
    const menuBtn = $('pg-menu-btn');
    const playCnt = $('pg-play-count');
    const menuCnt = $('pg-menu-count');
    const playSub = $('pg-play-sub');
    const menuSub = $('pg-menu-sub');
    if (playCnt) playCnt.textContent = `${playCount}/${total}`;
    if (menuCnt) menuCnt.textContent = `${menuCount}/${total}`;
    if (playSub) playSub.textContent = myVote === 'play_again' ? '✓ YOUR VOTE' : 'Tap to vote';
    if (menuSub) menuSub.textContent = myVote === 'main_menu' ? '✓ YOUR VOTE' : 'Tap to vote';
    if (playBtn) {
      playBtn.style.borderColor = myVote === 'play_again' ? '#4ade80' : 'rgba(74,222,128,0.45)';
      playBtn.style.boxShadow = myVote === 'play_again' ? '0 0 22px rgba(74,222,128,0.45)' : 'none';
      playBtn.style.background =
        myVote === 'play_again'
          ? 'linear-gradient(180deg, rgba(22,163,74,0.88), rgba(21,128,61,0.92))'
          : 'linear-gradient(180deg, rgba(22,101,52,0.72), rgba(15,23,42,0.92))';
    }
    if (menuBtn) {
      menuBtn.style.borderColor = myVote === 'main_menu' ? '#38bdf8' : 'rgba(56,189,248,0.45)';
      menuBtn.style.boxShadow = myVote === 'main_menu' ? '0 0 22px rgba(56,189,248,0.45)' : 'none';
      menuBtn.style.background =
        myVote === 'main_menu'
          ? 'linear-gradient(180deg, rgba(2,132,199,0.88), rgba(3,105,161,0.92))'
          : 'linear-gradient(180deg, rgba(12,74,110,0.72), rgba(15,23,42,0.92))';
    }
    const hostRow = $('pg-host-row');
    if (hostRow) {
      hostRow.style.display = state.hub.isHost && total > 1 ? 'grid' : 'none';
    }
    return;
  }

  if (state.hub.activeGameId === 'golf') {
    setTxt('stat-frame', `H${state.frame}/5`);
    setTxt('stat-roll', `Putt ${state.roll || 1}`);
    setTxt('stat-score', String(state.totalScore));
    const aimDot = $('aim-dot');
    if (aimDot) aimDot.style.left = `${50 + clamp(state.aimYaw / 0.9, -1, 1) * 44}%`;
    const pFill = $('swing-fill');
    if (pFill) pFill.style.width = `${Math.round(state.swingProgress * 100)}%`;
    setTurnPad('golf-pad', 'HOLD & PUTT', 'Aim • Pull back & lift', 'AIM LOCKED • PUTT!', 'Swing & release', 'ROUND DONE!');
    return;
  }

  if (state.hub.activeGameId === 'archery') {
    setTxt('stat-frame', `R${state.frame}/4`);
    setTxt('stat-roll', `Arrow ${state.roll || 1}/3`);
    setTxt('stat-score', String(state.totalScore));
    const dot = $('arch-cursor-dot');
    if (dot) {
      const aim = archeryEngine.getAim();
      dot.style.left = `${(0.5 + aim.normX * 0.44) * 100}%`;
      dot.style.top = `${(0.5 - aim.normY * 0.44) * 100}%`;
    }
    const pFill = $('swing-fill');
    if (pFill) pFill.style.width = `${Math.round(state.swingProgress * 100)}%`;
    setTurnPad('archery-pad', 'HOLD TO DRAW BOW', 'Drag to aim • Hold 1s & lift', `DRAWING ${Math.round(state.swingProgress * 100)}%`, 'Keep steady & release');
    return;
  }

  if (state.hub.activeGameId === 'clayshooting') {
    setTxt('stat-frame', `R${state.frame || 1}/3`);
    setTxt('stat-roll', `${state.roll} shell${state.roll === 1 ? '' : 's'}`);
    setTxt('stat-score', String(state.totalScore));
    setTxt('callout-text', state.callout);
    return;
  }

  if (state.hub.activeGameId === 'cornhole') {
    setTxt('stat-frame', `R${state.frame || 1}/3`);
    setTxt('stat-roll', `${state.roll} bag${state.roll === 1 ? '' : 's'}`);
    setTxt('stat-score', String(state.totalScore));
    setTxt('callout-text', state.callout);
    return;
  }

  if (state.hub.activeGameId === 'dogfight') {
    setTxt('stat-score', `${state.totalScore}/3`);
    setTxt('callout-text', state.callout);
    return;
  }

  if (state.hub.activeGameId === 'chefflip') {
    setTxt('stat-frame', `${state.frame}`);
    setTxt('stat-roll', `x${state.roll}`);
    setTxt('stat-score', String(state.totalScore));
    setTxt('callout-text', state.callout);
    return;
  }

  if (state.hub.activeGameId === 'airhockey') {
    setTxt('stat-score', `${state.totalScore}/7`);
    setBracketPad('airhockey-pad', 'MOVE MALLET', 'Drag or tilt to smash puck');
    return;
  }

  if (state.hub.activeGameId === 'tennis') {
    if (state.turnPhase === 'picking') {
      updatePointerCursorDom();
      return;
    }
    setTxt('stat-score', `${state.totalScore}/2`);
    setTxt('stat-roll', `x${state.frame}`);
    setTxt('callout-text', state.callout);
    return;
  }

  if (state.hub.activeGameId === 'shuffleboard') {
    setTxt('stat-frame', `Rd ${state.frame || 1}/2`);
    setTxt('stat-roll', `${state.roll}`);
    setTxt('stat-score', String(state.totalScore));
    setTurnPad('shuffle-pad', 'SLIDE PUCK', 'Drag & lift to slide', undefined, undefined, 'DECK DONE!');
    return;
  }

  if (state.hub.activeGameId === 'pingpong') {
    setTxt('stat-frame', `x${state.frame}`);
    setTxt('stat-score', `${state.totalScore}/11`);
    const pwr = state.inputMode === 'imu' ? state.holding : state.ppPowerMode;
    setBracketPad('pingpong-pad', pwr ? 'POWER SWING' : 'MOVE & SWIPE', 'Hold + swing for Spin/Smash');
    return;
  }

  if (state.hub.activeGameId === 'boxing') {
    setTxt('stat-frame', `${state.frame || 45}s`);
    setTxt('stat-score', `${state.totalScore}%`);
    setBracketPad('boxing-pad', state.holding ? 'GUARD UP' : 'TAP / SWIPE PUNCH', 'Tap Jab • L/R Hook • Up Upper', 'BOUT DONE!');
    return;
  }

  if (state.hub.activeGameId === 'frisbee') {
    setTxt('stat-frame', `H${state.frame || 1}/4`);
    setTxt('stat-score', String(state.totalScore));
    setTurnPad('frisbee-pad', 'FLICK TO GLIDE', 'Drag aim & lift to throw');
    return;
  }

  if (state.hub.activeGameId === 'curling') {
    setTxt('stat-frame', `End ${state.frame || 1}/2`);
    setTxt('stat-roll', `${state.roll}`);
    setTxt('stat-score', String(state.totalScore));
    const sw = state.turnPhase === 'rolling';
    setTurnPad('curling-pad', sw ? 'TAP / SHAKE TO SWEEP' : 'SLIDE STONE', sw ? 'Scrub fast to melt ice' : 'Drag & lift to release');
    return;
  }

  if (state.hub.activeGameId === 'baseball') {
    setTxt('stat-frame', `${state.frame || 1}/5`);
    setTxt('stat-score', String(state.totalScore));
    setTurnPad('baseball-pad', state.roll === 2 ? 'GOLDEN BALL • SWING!' : 'SWING BAT', 'Swing on GREEN ring', undefined, undefined, 'DERBY DONE!');
    return;
  }

  if (state.hub.activeGameId === 'chambara') {
    setTxt('stat-frame', `Rd ${state.frame || 1}`);
    setTxt('stat-score', `${state.totalScore}/2`);
    const bladeBar = $('ch-sword-dot');
    if (bladeBar) {
      const sp = chambaraEngine.getSwordPose();
      const rotDeg = activeTouchGuardAngle === 'horizontal' ? 90 : activeTouchGuardAngle === 'vertical' ? 0 : Math.round(sp.rollRad * 57);
      bladeBar.style.left = `${50 + clamp(state.aimYaw / 1.2, -1, 1) * 42}%`;
      bladeBar.style.top = `${50 - clamp(sp.pitchRad / 1.1, -1, 1) * 32}%`;
      bladeBar.style.transform = `translate(-50%,-50%) rotate(${rotDeg}deg)`;
      bladeBar.style.background = state.holding ? '#fbbf24' : 'var(--accent)';
      bladeBar.style.width = state.holding ? '14px' : '10px';
    }
    setBracketPad('chambara-pad', state.holding ? 'GUARD ACTIVE' : 'SLASH ANY ANGLE', 'Hold Guard • Forward slash', 'DUEL DONE!');
    return;
  }

  if (state.hub.activeGameId === 'basketball') {
    if (state.turnPhase === 'picking') {
      updatePointerCursorDom();
      setTxt('callout-text', 'Point at a cart to place Money Rack');
      return;
    }
    setTxt('stat-frame', `Spot ${state.frame}/5`);
    setTxt('stat-roll', state.isMoneyBall ? 'Money' : `Ball ${state.roll || 1}/3`);
    setTxt('stat-score', String(state.totalScore));
    setTurnPad('bball-pad', state.isMoneyBall ? 'GRAB GOLDEN BALL' : 'HOLD TO GRAB', 'Hold • Swing up & release', 'SWING & RELEASE', 'Live swing sets shot');
    return;
  }

  if (state.hub.activeGameId === 'darts') {
    setTxt('stat-frame', `${state.frame}/5`);
    setTxt('stat-roll', `${state.roll || 1}/3`);
    setTxt('stat-score', String(state.totalScore));
    const dot = $('dart-cursor-dot');
    if (dot) {
      const aim = dartEngine.getAim();
      dot.style.left = `${(0.5 + aim.normX * 0.44) * 100}%`;
      dot.style.top = `${(0.5 - aim.normY * 0.44) * 100}%`;
    }
    setTurnPad('dart-pad', 'HOLD & FLICK', 'Aim • Hold & flick', 'AIM LOCKED • FLICK', 'Flick forward & release', 'DARTS DONE!');
    return;
  }

  setTxt('stat-frame', `${state.frame}/10`);
  setTxt('stat-roll', `Roll ${state.roll || '-'}`);
  setTxt('stat-score', String(state.totalScore));

  const swingBar = $('swing-fill');
  if (swingBar) {
    const pct = state.calibrated
      ? Math.round(state.swingProgress * 100)
      : Math.round(state.calProgress * 100);
    swingBar.style.width = `${pct}%`;
  }

  const aimDot = $('aim-dot');
  if (aimDot) {
    const pct = 50 + clamp(state.aimYaw / 0.25, -1, 1) * 44;
    aimDot.style.left = `${pct}%`;
  }

  const spinDot = $('spin-dot');
  if (spinDot) {
    const pct = 50 + clamp(state.spinHint, -1, 1) * 44;
    spinDot.style.left = `${pct}%`;
  }

  setTxt('callout-text', state.callout);

  const imuDebug = $('imu-debug');
  if (imuDebug) {
    if (latestOrientationDeg) {
      imuDebug.textContent = `ORI α:${Math.round(latestOrientationDeg.alpha)}° β:${Math.round(latestOrientationDeg.beta)}° γ:${Math.round(latestOrientationDeg.gamma)}°`;
    } else {
      imuDebug.textContent = `α:${state.rawGyro.alpha} β:${state.rawGyro.beta} γ:${state.rawGyro.gamma} °/s`;
    }
  }

  const pad = $('hold-pad');
  const padBig = $('pad-big');
  const padHint = $('pad-hint');
  if (pad && padBig && padHint) {
    pad.classList.toggle('active', state.holding || swipeActive);
    const waitingOtherPlayer = Boolean(
      state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId,
    );
    if (state.reconnecting) {
      pad.style.opacity = '0.55';
      padBig.textContent = 'RECONNECTING...';
      padHint.textContent = 'Restoring your seat on the TV — hold tight!';
    } else if (state.turnPhase === 'game_over') {
      pad.style.opacity = '1';
      padBig.textContent = 'MATCH COMPLETE!';
      padHint.textContent = `Final Score: ${state.totalScore} • Tap here to Play Again`;
    } else if (waitingOtherPlayer) {
      pad.style.opacity = '0.62';
      padBig.textContent = `${(state.activePlayerName || 'OTHER PLAYER').toUpperCase()}'S TURN`;
      padHint.textContent = 'Watch the TV — your turn is up next!';
    } else if (!state.canThrow) {
      pad.style.opacity = '0.82';
      padBig.textContent = 'WAIT FOR PINS...';
      padHint.textContent = 'Pins are resetting on the TV';
    } else if (state.inputMode === 'touch') {
      pad.style.opacity = '1';
      padBig.textContent = 'SWIPE UP TO BOWL';
      padHint.textContent = 'Swipe speed = power • Curve left/right = hook spin';
    } else if (!state.calibrated) {
      pad.style.opacity = '1';
      padBig.textContent = `CALIBRATING ${Math.round(state.calProgress * 100)}%`;
      padHint.textContent = 'Hold phone steady facing the TV';
    } else if (state.holding) {
      pad.style.opacity = '1';
      padBig.textContent = 'AIM LOCKED • SWING!';
      padHint.textContent = 'Direction locked — swing back, forward & lift thumb to release';
    } else {
      pad.style.opacity = '1';
      padBig.textContent = 'HOLD TO BOWL';
      padHint.textContent = 'Press & hold thumb here while swinging your arm';
    }
  }
}

function render(): void {
  const root = $('app');
  if (!root) return;
  applyThemeAccent();
  if (charPreview) {
    charPreview.dispose();
    charPreview = null;
  }

  if (state.screen === 'join') {
    const insecureLan =
      !window.isSecureContext &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
    const selChar = getCharacterById(state.characterId);
    const selColor = getThemeColorById(state.themeColor);

    const charDotsHtml = CHARACTER_CATALOG.map((c) => {
      const taken = isTakenByOther(c.id);
      const selected = state.characterId === c.id;
      return `<button type="button" class="char-dot${selected ? ' selected' : ''}${taken ? ' taken' : ''}" data-char-id="${c.id}" ${taken ? 'disabled' : ''} aria-label="${escapeHtml(c.name)}">${c.emoji}${taken ? '<span class="taken-tag">TAKEN</span>' : ''}</button>`;
    }).join('');

    const colorSwatchesHtml = THEME_COLOR_CATALOG.map((col) => {
      const selected = state.themeColor === col.id;
      return `
        <button
          type="button"
          class="color-swatch${selected ? ' selected' : ''}"
          data-theme-color="${col.id}"
          style="background:${col.hex}"
          title="${escapeHtml(col.name)}"
          aria-label="Theme color ${escapeHtml(col.name)}"
        ></button>
      `;
    }).join('');

    root.innerHTML = `
      <div class="screen">
        <div class="topbar">
          <div class="brand">AIRSPORTS</div>
          <div class="badge">Party Controller</div>
        </div>
        <div class="join-wrap">
          <div class="card">
            <h1 class="title">Pair with TV</h1>
            <p class="sub">Choose your cute food bowler &amp; ball color, then connect!</p>

            <div class="row-2">
              <div class="field">
                <label for="room-input">Room Code</label>
                <input id="room-input" class="input code" maxlength="4" autocomplete="off" placeholder="ABCD" value="${escapeHtml(state.roomCode)}" />
              </div>
              <div class="field">
                <label for="name-input">Player Name</label>
                <input id="name-input" class="input" maxlength="16" placeholder="Auto (P1..4)" value="${escapeHtml(state.playerName)}" />
              </div>
            </div>

            <div id="rejoin-banner-host">
              ${
                state.mySeat
                  ? `<div class="rejoin-banner">Welcome back! Reclaiming seat P${state.mySeat.slot} as ${getCharacterById(state.mySeat.characterId).emoji} ${escapeHtml(state.mySeat.name)}.</div>`
                  : ''
              }
            </div>

            <div class="field">
              <div class="char-carousel">
                <button id="char-prev-btn" type="button" class="char-nav" aria-label="Previous character">◀</button>
                <div class="char-stage">
                  <canvas id="char-preview-canvas"></canvas>
                  <span class="char-spin-hint">↻ Drag to spin</span>
                </div>
                <button id="char-next-btn" type="button" class="char-nav" aria-label="Next character">▶</button>
              </div>
              <div id="selected-char-label" class="char-name-bar">${escapeHtml(selChar.name)}</div>
              <div class="char-dots">${charDotsHtml}</div>
            </div>

            <div class="field">
              <label>
                <span>Ball &amp; Theme Color</span>
                <span id="selected-color-label" style="color:${selColor.hex}">${escapeHtml(selColor.name)}</span>
              </label>
              <div class="color-row">${colorSwatchesHtml}</div>
            </div>

            <div class="field">
              <button id="connect-motion-btn" class="btn">Enable Motion &amp; Connect</button>
            </div>
            <div class="field">
              <button id="connect-touch-btn" class="btn secondary">Connect in Touch-Swipe Mode</button>
            </div>
            ${
              insecureLan
                ? `<div class="notice">Motion sensors on mobile require HTTPS over LAN. Run <code>npm run certs && npm run dev:https</code> or use Touch-Swipe Mode right now.</div>`
                : ''
            }
            ${state.errorText ? `<div class="error">${escapeHtml(state.errorText)}</div>` : ''}
          </div>
        </div>
      </div>
    `;

    const roomInput = $('room-input') as HTMLInputElement;
    const nameInput = $('name-input') as HTMLInputElement;

    roomInput.addEventListener('input', () => {
      const norm = normalizeRoomCode(roomInput.value).slice(0, 4);
      state.roomCode = norm;
      if (norm.length === 4) {
        void fetchRoomInfo(norm);
      } else {
        state.takenCharacters = [];
        state.mySeat = null;
        updateJoinPickerDom();
      }
    });

    nameInput.addEventListener('input', () => {
      state.playerName = nameInput.value.trim();
      saveUserPreferences({ playerName: state.playerName });
    });

    const previewCanvas = $('char-preview-canvas') as HTMLCanvasElement | null;
    if (previewCanvas) {
      charPreview = new CharacterPreview3D(previewCanvas, state.characterId, selColor.hex);
    }

    const selectChar = (id: CharacterId) => {
      if (!isValidCharacterId(id) || isTakenByOther(id)) return;
      state.characterId = id;
      saveUserPreferences({ characterId: id });
      haptics.trigger('hold');
      updateJoinPickerDom();
      charPreview?.setCharacter(id, true);
    };

    const stepChar = (dir: -1 | 1) => {
      const n = CHARACTER_CATALOG.length;
      const curIdx = Math.max(0, CHARACTER_CATALOG.findIndex((c) => c.id === state.characterId));
      for (let i = 1; i <= n; i++) {
        const cand = CHARACTER_CATALOG[(curIdx + dir * i + n) % n]!;
        if (!isTakenByOther(cand.id)) {
          selectChar(cand.id);
          return;
        }
      }
    };

    $('char-prev-btn')?.addEventListener('click', () => stepChar(-1));
    $('char-next-btn')?.addEventListener('click', () => stepChar(1));

    document.querySelectorAll<HTMLButtonElement>('[data-char-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectChar(btn.dataset['charId'] as CharacterId);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-theme-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset['themeColor'] as ThemeColorId;
        if (!isValidThemeColorId(id)) return;
        state.themeColor = id;
        saveUserPreferences({ themeColor: id });
        applyThemeAccent();
        haptics.trigger('hold');
        updateJoinPickerDom();
      });
    });

    const doConnect = async (preferredMode: InputMode) => {
      haptics.unlock();
      void wakeLock.enable();
      const code = normalizeRoomCode(roomInput.value);
      if (code.length !== 4) {
        state.errorText = 'Please enter a valid 4-character room code.';
        render();
        return;
      }
      state.roomCode = code;
      state.playerName = nameInput.value.trim();
      state.errorText = '';

      if (preferredMode === 'imu') {
        const perm = await requestMotionPermissionsIfNeeded();
        state.sensorStatus = perm;
        state.inputMode = perm === 'granted' ? 'imu' : 'touch';
        if (perm !== 'granted') {
          state.callout = 'Motion permission unavailable — using Touch Swipe';
        }
      } else {
        state.inputMode = 'touch';
      }

      saveUserPreferences({
        ...(state.playerName ? { playerName: state.playerName } : {}),
        themeColor: state.themeColor,
        inputMode: preferredMode,
      });

      transport.connect(
        state.signalingUrl,
        state.roomCode,
        state.playerName,
        guestId,
        state.characterId,
        state.themeColor,
      );
    };

    $('connect-motion-btn')?.addEventListener('click', () => {
      void doConnect('imu');
    });
    $('connect-touch-btn')?.addEventListener('click', () => {
      void doConnect('touch');
    });

    startRoomPolling();
    return;
  }

  // Play screen
  stopRoomPolling();
  const themeSpec = getThemeColorById(state.themeColor);
  const charSpec = getCharacterById(state.characterId);
  const isLeader = Boolean(state.hub.leaderPlayerId && state.hub.leaderPlayerId === state.playerId);

  const showExitBtn = state.hub.mode === 'game' || state.hub.mode === 'briefing';
  const exitBtnLabel = state.hub.isHost
    ? `🏠 Menu${state.hub.exitVoteCount > 0 ? ` (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})` : ''}`
    : state.hub.myExitVote
      ? `✓ Exit (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})`
      : `🚪 Exit${state.hub.exitVoteCount > 0 ? ` (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})` : ''}`;

  const topbarHtml = `
    <div class="topbar">
      <div class="brand" style="display:flex;align-items:center;gap:6px;min-width:0;">
        ${isLeader ? '<span title="Champion">👑</span>' : ''}
        <span style="font-size:18px;line-height:1;">${charSpec.emoji}</span>
        <span style="color:${themeSpec.hex};">P${state.slot}</span>
        <span style="color:#f8fafc;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(state.playerName || `Player ${state.slot}`)}</span>
      </div>
      <div class="badges">
        ${showExitBtn ? `<button id="exit-menu-btn" type="button" class="exit-btn${state.hub.isHost ? ' host' : state.hub.myExitVote ? ' voted' : ''}">${exitBtnLabel}</button>` : ''}
        ${!showExitBtn && state.hub.myWins > 0 ? `<span class="badge warn">🏆 ${state.hub.myWins}</span>` : ''}
        <span id="transport-badge" class="badge">Connecting</span>
      </div>
    </div>
  `;

  if (state.hub.mode === 'lobby') {
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hub-lobby-card">
          <div style="font-size:64px;line-height:1;">${isLeader ? '👑 ' : ''}${charSpec.emoji}</div>
          <h1 class="title" style="margin:0;">Connected to Party!</h1>
          ${
            state.hub.isHost
              ? '<span class="host-pill">👑 PARTY HOST</span>'
              : `<span class="badge">Room ${escapeHtml(state.roomCode)} • Seat P${state.slot}</span>`
          }
          <p class="sub" style="max-width:290px;">
            ${
              state.hub.isHost
                ? 'Wait for all friends to join, then open the Game Menu so everyone can point & vote!'
                : 'Waiting for the Party Host to open the Game Menu...'
            }
          </p>
          ${
            state.hub.isHost
              ? '<button id="open-hub-btn" class="btn" style="width:100%;max-width:300px;margin-top:6px;">Open Game Menu →</button>'
              : ''
          }
        </div>
      </div>
    `;
    $('open-hub-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      sendUi('OPEN_HUB');
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.mode === 'briefing') {
    const gid = state.hub.activeGameId ?? 'bowling';
    const g = getMinigameById(gid);
    const stepsByGame: Record<MinigameId, [string, string, string]> = {
      bowling: ['1. Aim at pins', '2. Hold to lock line', '3. Swing &amp; release'],
      chambara: ['1. Point phone to aim sword', '2. Hold to guard &amp; Parry', '3. Ring-Out rival (BO3 bracket)'],
      darts: ['1. Aim crosshair', '2. Hold to lock', '3. Flick &amp; release'],
      golf: ['1. Aim putt line', '2. Hold to lock', '3. Swing gently to putt'],
      archery: ['1. Check wind &amp; aim', '2. Hold 1s to draw bow', '3. Lift steady to loose'],
      basketball: ['1. Place Money Rack', '2. Hold to grab ball', '3. Swing up &amp; release'],
      baseball: ['1. Watch home ring', '2. Wait for green glow', '3. Swing for Home Run'],
      curling: ['1. Aim &amp; add curl', '2. Slide &amp; release stone', '3. Shake/tap to sweep'],
      frisbee: ['1. Check breeze &amp; aim', '2. Tilt to bank curve', '3. Flick to bullseye'],
      boxing: ['1. Swipe Jab/Hook/Upper', '2. Hold Guard or Weave', '3. 2 KDs for TKO'],
      pingpong: ['1. Pick L/R hand &amp; move', '2. Watch Green Return Halo', '3. Hold + swing for spin'],
      shuffleboard: ['1. Aim Maple Cruise Deck', '2. Set slide weight', '3. Release for 15pt lip'],
      tennis: ['1. Pick team box', '2. Bots fill empty slots', '3. Swipe drive/lob/smash'],
      airhockey: ['1. Glide to steer mallet', '2. Defend &amp; counter', '3. First to 7 wins'],
      clayshooting: ['1. Aim reticle', '2. Zero shot spread', '3. Tap to fire (2 shells)'],
      cornhole: ['1. Aim at board', '2. Hold &amp; swing low', '3. Release (+3 hole, +1 board)'],
      dogfight: ['1. Tilt to steer plane', '2. Hold to fire (reload ring)', '3. Pop 3 balloons (hit = shield)'],
      chefflip: ['1. Hold flat like pan', '2. Flick/tap to flip 1-3x', '3. Catch level (3 = dish)'],
    };
    const steps = stepsByGame[gid] ?? stepsByGame.bowling;
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hub-lobby-card">
          <div style="font-size:52px;line-height:1;">${g.emoji}</div>
          <h1 class="title" style="margin:0;">${escapeHtml(g.name)} — Watch TV!</h1>
          <div class="briefing-steps">
            <div>${steps[0]}</div>
            <div>${steps[1]}</div>
            <div>${steps[2]}</div>
          </div>
          <button id="briefing-ready-btn" class="ready-btn${state.hub.myBriefingReady ? ' ready' : ''}">
            ${
              state.hub.myBriefingReady
                ? `✓ READY! Waiting (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})`
                : `✅ I'M READY! (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})`
            }
          </button>
          ${
            state.hub.isHost
              ? `<button id="briefing-start-btn" class="host-launch-btn" style="width:100%;max-width:310px;">
                  <span>👑 START ${escapeHtml(g.name.toUpperCase())} NOW</span>
                  <small>Skip waiting &amp; begin immediately</small>
                </button>`
              : ''
          }
        </div>
      </div>
    `;
    bindExitButton();
    $('briefing-ready-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({
        type: 'BRIEFING_READY',
        v: PROTOCOL_VERSION,
        ready: !state.hub.myBriefingReady,
      });
    });
    $('briefing-start-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      sendUi('START_FROM_BRIEFING');
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.mode === 'hub') {
    const ptr = pointerTracker.getPosition();
    const targetGame = getMinigameById(getHostLaunchTargetGame());
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div id="hub-banner" class="hub-banner">
          <div id="hub-status-big" class="hub-status-big">Point at a game &amp; tap Click!</div>
          <div id="hub-status-sub" class="hub-status-sub">Votes: ${state.hub.votedCount}/${state.hub.totalPlayers} • Page ${state.hub.page + 1}/${state.hub.totalPages}</div>
        </div>

        <div id="pointer-pad" class="pointer-pad" role="button" aria-label="Pointer Pad">
          <div id="hub-cursor-dot" class="pointer-cursor-dot" style="left:${ptr.x * 100}%;top:${ptr.y * 100}%"></div>
          <div style="font-size:40px;line-height:1;margin-bottom:8px;">👆</div>
          <div class="pad-big" style="font-size:22px;">${state.inputMode === 'imu' ? 'POINT &amp; TAP TO VOTE' : 'DRAG HAND • TAP TO VOTE'}</div>
          <div class="pad-hint">
            ${
              state.inputMode === 'imu'
                ? 'Aim your phone at the TV to move your hand, then tap here to vote!'
                : 'Slide thumb here to move your hand on the TV, tap to click!'
            }
          </div>
        </div>

        <div class="nudge-row">
          <button id="hub-prev-btn" class="btn secondary small">&#9664; Page</button>
          <button id="hub-center-btn" class="btn secondary small">Center</button>
          <button id="hub-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch Pad' : 'IMU Hand'}</button>
          <button id="hub-next-btn" class="btn secondary small">Page &#9654;</button>
        </div>

        ${
          state.hub.isHost
            ? `<button id="host-launch-btn" class="host-launch-btn">
                <span>👑 HOST LAUNCH: ${escapeHtml(targetGame.name.toUpperCase())}</span>
                <small>Override votes &amp; start immediately</small>
              </button>`
            : ''
        }
      </div>
    `;

    $('hub-prev-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      sendUi('HUB_PREV_PAGE');
    });
    $('hub-next-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      sendUi('HUB_NEXT_PAGE');
    });
    $('hub-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      pointerTracker.recenter();
      sendPointerPoseNow();
    });
    $('hub-mode-btn')?.addEventListener('click', async () => {
      haptics.unlock();
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else {
        const perm = await requestMotionPermissionsIfNeeded();
        if (perm === 'granted') {
          state.inputMode = 'imu';
          saveUserPreferences({ inputMode: 'imu' });
          attachMotionListener();
          pointerTracker.recenter();
        }
      }
      render();
    });
    $('host-launch-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      transport.sendCtrl({
        type: 'HUB_HOST_START',
        v: PROTOCOL_VERSION,
        gameId: getHostLaunchTargetGame(),
      });
    });

    const pPad = $('pointer-pad');
    if (pPad) {
      let downX = 0;
      let downY = 0;
      let moved = false;
      pPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        pPad.setPointerCapture(ev.pointerId);
        pointerPadDragging = true;
        downX = ev.clientX;
        downY = ev.clientY;
        moved = false;
        pPad.classList.add('active');
        if (state.inputMode === 'touch') {
          const rect = pPad.getBoundingClientRect();
          pointerTracker.setManualPosition(
            (ev.clientX - rect.left) / Math.max(1, rect.width),
            (ev.clientY - rect.top) / Math.max(1, rect.height),
          );
          sendPointerPoseNow();
        }
      });
      pPad.addEventListener('pointermove', (ev) => {
        if (!pointerPadDragging || state.inputMode !== 'touch') return;
        if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) moved = true;
        const rect = pPad.getBoundingClientRect();
        pointerTracker.setManualPosition(
          (ev.clientX - rect.left) / Math.max(1, rect.width),
          (ev.clientY - rect.top) / Math.max(1, rect.height),
        );
        const now = performance.now();
        if (now - lastPointerSendMs >= 28) {
          lastPointerSendMs = now;
          sendPointerPoseNow();
        }
      });
      pPad.addEventListener('pointerup', () => {
        pointerPadDragging = false;
        pPad.classList.remove('active');
        const cur = pointerTracker.getPosition();
        if (!moved || state.inputMode === 'imu') {
          haptics.trigger('hold');
          transport.sendCtrl({
            type: 'HUB_CLICK',
            v: PROTOCOL_VERSION,
            x: cur.x,
            y: cur.y,
          });
        }
      });
      pPad.addEventListener('pointercancel', () => {
        pointerPadDragging = false;
        pPad.classList.remove('active');
      });
    }

    updateDynamicHud();
    return;
  }

  if (state.turnPhase === 'game_over') {
    const gameSpec = getMinigameById(state.hub.activeGameId ?? 'bowling');
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="callout" style="font-size:15px;font-weight:900;color:#fde68a;">
          🏆 ${escapeHtml(gameSpec.name)} Complete!
        </div>
        <div id="pg-status" style="text-align:center;font-size:12px;font-weight:800;color:#cbd5e1;margin-bottom:4px;"></div>
        <div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;min-height:240px;">
          <button id="pg-play-btn" type="button" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border-radius:26px;border:3px solid rgba(74,222,128,0.5);background:linear-gradient(180deg,rgba(22,101,52,0.72),rgba(15,23,42,0.92));color:#fff;cursor:pointer;padding:16px 10px;font-family:inherit;">
            <span style="font-size:44px;line-height:1;">🔄</span>
            <span style="font-size:18px;font-weight:900;letter-spacing:0.04em;text-align:center;">PLAY AGAIN</span>
            <span id="pg-play-count" style="font-size:15px;font-weight:900;padding:4px 12px;border-radius:999px;background:rgba(15,23,42,0.72);color:#86efac;">0/1</span>
            <span id="pg-play-sub" style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#bbf7d0;">Tap to vote</span>
          </button>
          <button id="pg-menu-btn" type="button" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border-radius:26px;border:3px solid rgba(56,189,248,0.5);background:linear-gradient(180deg,rgba(12,74,110,0.72),rgba(15,23,42,0.92));color:#fff;cursor:pointer;padding:16px 10px;font-family:inherit;">
            <span style="font-size:44px;line-height:1;">🏠</span>
            <span style="font-size:18px;font-weight:900;letter-spacing:0.04em;text-align:center;">MAIN MENU</span>
            <span id="pg-menu-count" style="font-size:15px;font-weight:900;padding:4px 12px;border-radius:999px;background:rgba(15,23,42,0.72);color:#7dd3fc;">0/1</span>
            <span id="pg-menu-sub" style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#bae6fd;">Tap to vote</span>
          </button>
        </div>
        <div id="pg-host-row" style="display:${state.hub.isHost && state.hub.postGameTotalPlayers > 1 ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:10px;margin-top:4px;">
          <button id="pg-host-play" class="btn small" style="background:#f59e0b;color:#0f172a;font-weight:900;">👑 Force Again</button>
          <button id="pg-host-menu" class="btn secondary small" style="border-color:#fbbf24;color:#fde68a;font-weight:900;">👑 Force Menu</button>
        </div>
      </div>
    `;
    bindExitButton();
    $('pg-play-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'POSTGAME_VOTE', v: PROTOCOL_VERSION, choice: 'play_again' });
    });
    $('pg-menu-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'POSTGAME_VOTE', v: PROTOCOL_VERSION, choice: 'main_menu' });
    });
    $('pg-host-play')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({ type: 'POSTGAME_HOST_OVERRIDE', v: PROTOCOL_VERSION, choice: 'play_again' });
    });
    $('pg-host-menu')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({ type: 'POSTGAME_HOST_OVERRIDE', v: PROTOCOL_VERSION, choice: 'main_menu' });
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'darts') {
    const aim = dartEngine.getAim();
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">${state.frame}/5</div></div><div class="stat"><div class="k">Dart</div><div id="stat-roll" class="v">${state.roll}/3</div></div><div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="dart-pad" class="pointer-pad" role="button"><div style="position:relative;width:136px;height:136px;border-radius:999px;border:3px solid #fbbf248c;background:radial-gradient(circle,#dc2626 0 12%,#16a34a 12% 24%,#1e293b 24% 62%,#dc2626 62% 72%,#0f172a 72%);margin-bottom:10px;pointer-events:none"><div id="dart-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + aim.normX * 0.44) * 100}%;top:${(0.5 - aim.normY * 0.44) * 100}%;width:18px;height:18px"></div></div><div id="pad-big" class="pad-big" style="font-size:21px">${state.inputMode === 'imu' ? 'HOLD &amp; FLICK' : 'DRAG &amp; TAP'}</div><div id="pad-hint" class="pad-hint">Aim • Hold &amp; flick</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="dart-center-btn" class="btn secondary small">Center</button><button id="dart-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    bindCenterMode('dart-center-btn', 'dart-mode-btn', () => { haptics.unlock(); haptics.trigger('calibrated'); dartEngine.recenter(); updateDynamicHud(); }, () => dartEngine.recenter());
    const dPad = $('dart-pad');
    if (dPad) {
      let dragging = false;
      dPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        dPad.setPointerCapture(ev.pointerId);
        if (state.inputMode === 'imu') {
          state.holding = true;
          haptics.trigger('hold');
        } else {
          dragging = true;
          const r = dPad.getBoundingClientRect();
          const nx = clamp((((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1) * 1.45, -1, 1);
          const ny = clamp((1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2) * 1.45, -1, 1);
          dartEngine.setManualAim(nx, ny);
          emitAimPose(0, nx, ny, 0, 0, 'aiming', 0, 0);
        }
        updateDynamicHud();
      });
      dPad.addEventListener('pointermove', (ev) => {
        if (!dragging || state.inputMode !== 'touch') return;
        const r = dPad.getBoundingClientRect();
        const nx = clamp((((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1) * 1.45, -1, 1);
        const ny = clamp((1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2) * 1.45, -1, 1);
        dartEngine.setManualAim(nx, ny);
        const now = performance.now();
        if (now - lastImuSendMs >= 26) {
          lastImuSendMs = now;
          emitAimPose(0, nx, ny, 0, 0, 'aiming', 0, 0);
        }
        updateDynamicHud();
      });
      dPad.addEventListener('pointerup', () => {
        if (state.inputMode === 'imu') {
          state.holding = false;
        } else if (dragging) {
          dragging = false;
          if (state.canThrow) {
            const aim = dartEngine.getAim();
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'DART_RELEASE',
              v: PROTOCOL_VERSION,
              release: {
                aimX: aim.aimX,
                aimY: aim.aimY,
                power: 0.74,
                stability: 0.78,
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
        updateDynamicHud();
      });
      dPad.addEventListener('pointercancel', () => {
        state.holding = false;
        dragging = false;
        updateDynamicHud();
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'golf') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Hole</div><div id="stat-frame" class="v">H${state.frame}/5</div></div><div class="stat"><div class="k">Putt</div><div id="stat-roll" class="v">${state.roll}</div></div><div class="stat"><div class="k">Total</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div class="meters"><div class="meter-row"><span>AIM</span><div class="bar"><div id="aim-dot" class="aim-dot" style="left:50%"></div></div></div><div class="meter-row"><span>PWR</span><div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="golf-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">⛳</div><div id="pad-big" class="pad-big" style="font-size:21px">PUTT</div><div id="pad-hint" class="pad-hint">Drag aim • Pull &amp; lift</div></div><div class="nudge-row"><button id="golf-left-btn" class="btn secondary small">&#9664;</button><button id="golf-center-btn" class="btn secondary small">Center</button><button id="golf-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button><button id="golf-right-btn" class="btn secondary small">&#9654;</button></div></div>`;
    bindExitButton();
    const sendGolfAim = () => {
      emitAimPose(0, golfEngine.getAimAngle(), 0, state.swingProgress, 0, state.holding ? 'downswing' : 'aiming', 0, 0);
    };
    $('golf-left-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      state.aimYaw = golfEngine.nudgeAim(0.14);
      sendGolfAim();
      updateDynamicHud();
    });
    $('golf-right-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      state.aimYaw = golfEngine.nudgeAim(-0.14);
      sendGolfAim();
      updateDynamicHud();
    });
    $('golf-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      golfEngine.recenter(0);
      state.aimYaw = 0;
      sendUi('RECALIBRATE');
      updateDynamicHud();
    });
    bindModeBtn('golf-mode-btn', () => golfEngine.recenter(0));
    const gPad = $('golf-pad');
    if (gPad) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startAim = 0;
      gPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        gPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        haptics.trigger('hold');
        if (state.inputMode === 'touch') {
          dragging = true;
          startX = ev.clientX;
          startY = ev.clientY;
          startAim = golfEngine.getAimAngle();
          state.swingProgress = 0.25;
        }
        updateDynamicHud();
      });
      gPad.addEventListener('pointermove', (ev) => {
        if (!dragging || state.inputMode !== 'touch') return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const nextAim = startAim - (dx / 180) * 0.65;
        golfEngine.setAimAngle(nextAim);
        state.aimYaw = nextAim;
        state.swingProgress = clamp(0.2 + Math.abs(dy) / 160, 0.2, 1);
        const now = performance.now();
        if (now - lastImuSendMs >= 26) {
          lastImuSendMs = now;
          sendGolfAim();
        }
        updateDynamicHud();
      });
      gPad.addEventListener('pointerup', () => {
        state.holding = false;
        if (dragging && state.inputMode === 'touch') {
          dragging = false;
          const power = clamp(state.swingProgress, 0.25, 1);
          state.swingProgress = 0;
          if (state.canThrow) {
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'GOLF_PUTT',
              v: PROTOCOL_VERSION,
              putt: {
                aimAngleRad: golfEngine.getAimAngle(),
                power,
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
        updateDynamicHud();
      });
      gPad.addEventListener('pointercancel', () => {
        state.holding = false;
        dragging = false;
        state.swingProgress = 0;
        updateDynamicHud();
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'archery') {
    const aim = archeryEngine.getAim();
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Rd</div><div id="stat-frame" class="v">R${state.frame}/4</div></div><div class="stat"><div class="k">Arrow</div><div id="stat-roll" class="v">${state.roll}/3</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div class="meters"><div class="meter-row"><span>DRAW</span><div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="archery-pad" class="pointer-pad" role="button"><div style="position:relative;width:136px;height:136px;border-radius:999px;background:radial-gradient(circle,#facc15 0 20%,#dc2626 20% 40%,#0284c7 40% 60%,#1e293b 60% 80%,#f8fafc 80%);margin-bottom:10px;pointer-events:none;border:2px solid #facc1580"><div id="arch-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + aim.normX * 0.44) * 100}%;top:${(0.5 - aim.normY * 0.44) * 100}%;width:18px;height:18px"></div></div><div id="pad-big" class="pad-big" style="font-size:21px">DRAW BOW</div><div id="pad-hint" class="pad-hint">Drag • Hold 1s &amp; lift</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="arch-center-btn" class="btn secondary small">Center</button><button id="arch-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    $('arch-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      archeryEngine.recenter();
      sendUi('RECALIBRATE');
      updateDynamicHud();
    });
    bindModeBtn('arch-mode-btn', () => archeryEngine.recenter());
    const aPad = $('archery-pad');
    if (aPad) {
      let drawTimer: number | null = null;
      let holdStart = 0;
      let dragging = false;
      const sendArchAim = () => {
        const a = archeryEngine.getAim();
        emitAimPose(0, a.normX, a.normY, state.swingProgress, 0, state.holding ? 'backswing' : 'aiming', 0, 0);
      };
      aPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        aPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        haptics.trigger('hold');
        if (state.inputMode === 'touch') {
          dragging = true;
          holdStart = performance.now();
          state.swingProgress = 0.1;
          const r = aPad.getBoundingClientRect();
          archeryEngine.setManualAim(
            ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
            1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2,
          );
          if (drawTimer !== null) clearInterval(drawTimer);
          drawTimer = window.setInterval(() => {
            if (!dragging) return;
            state.swingProgress = clamp((performance.now() - holdStart) / 950, 0.1, 1);
            sendArchAim();
            updateDynamicHud();
          }, 45);
        }
        updateDynamicHud();
      });
      aPad.addEventListener('pointermove', (ev) => {
        if (!dragging || state.inputMode !== 'touch') return;
        const r = aPad.getBoundingClientRect();
        archeryEngine.setManualAim(
          ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
          1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2,
        );
        sendArchAim();
        updateDynamicHud();
      });
      aPad.addEventListener('pointerup', () => {
        state.holding = false;
        if (drawTimer !== null) {
          clearInterval(drawTimer);
          drawTimer = null;
        }
        if (dragging && state.inputMode === 'touch') {
          dragging = false;
          const pwr = clamp(state.swingProgress, 0.35, 1);
          state.swingProgress = 0;
          if (state.canThrow) {
            const a = archeryEngine.getAim();
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'ARCHERY_RELEASE',
              v: PROTOCOL_VERSION,
              release: {
                aimX: a.aimX,
                aimY: a.aimY,
                drawPower: pwr,
                stability: 1,
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
        updateDynamicHud();
      });
      aPad.addEventListener('pointercancel', () => {
        state.holding = false;
        dragging = false;
        state.swingProgress = 0;
        if (drawTimer !== null) {
          clearInterval(drawTimer);
          drawTimer = null;
        }
        updateDynamicHud();
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'cornhole') {
    root.innerHTML = sportShell(topbarHtml, [['Round', 'stat-frame', `R${state.frame || 1}/3`], ['Bags', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], state.callout, 'ch-pad', '🫘', state.canThrow ? 'HOLD &amp; TOSS' : 'WAIT', state.inputMode === 'imu' ? 'Swing low' : 'Swipe up', 'ch-c', 'ch-m');
    bindExitButton();
    bindCenterMode('ch-c', 'ch-m', () => cornholeEngine.recenter(), () => cornholeEngine.recenter());
    const p = $('ch-pad');
    if (p) {
      let sx = 0, sy = 0, st = 0, dr = false;
      p.addEventListener('pointerdown', (e) => {
        e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId);
        state.holding = true; dr = true; sx = e.clientX; sy = e.clientY; st = performance.now();
      });
      p.addEventListener('pointermove', (e) => {
        if (!dr || state.inputMode !== 'touch') return;
        const r = p.getBoundingClientRect();
        const ax = clamp((((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1) * 0.36, -0.38, 0.38);
        cornholeEngine.setManualAim(ax, 0);
        const n = performance.now();
        if (n - lastImuSendMs >= 28 && state.canThrow) { lastImuSendMs = n; emitAimPose(0, ax, 0, 0.55, 0, 'backswing'); }
      });
      p.addEventListener('pointerup', (e) => {
        state.holding = false; if (!dr) return; dr = false;
        if (!state.canThrow || state.inputMode === 'imu') return;
        const dy = sy - e.clientY;
        if (dy < 24) return;
        const dx = e.clientX - sx;
        const dur = Math.max(90, performance.now() - st);
        const pwr = clamp(0.24 + (dy / dur) * 0.42 + dy / 520, 0.24, 1);
        const ax = clamp((dx / 150) * 0.36, -0.38, 0.38);
        haptics.trigger('release');
        transport.sendCtrl({ type: 'CORNHOLE_TOSS', v: PROTOCOL_VERSION, toss: cornholeEngine.createTouchToss(pwr, ax) });
      });
      p.addEventListener('pointercancel', () => { state.holding = false; dr = false; });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'dogfight') {
    const br = state.callout.includes('BRACKET') && state.hub.isHost;
    root.innerHTML = sportShell(topbarHtml, [['Balloons', 'stat-score', `${state.totalScore}/3`]], state.callout, 'df-pad', '✈️', br ? 'START' : 'HOLD TO FIRE', state.inputMode === 'imu' ? 'Tilt • Hold' : 'Drag • Hold', 'df-c', 'df-m');
    bindExitButton();
    bindCenterMode('df-c', 'df-m', () => dogfightEngine.recenter(), () => dogfightEngine.recenter());
    const p = $('df-pad');
    if (p) {
      let dr = false;
      const sendDf = (e: PointerEvent) => {
        const r = p.getBoundingClientRect();
        const o = dogfightEngine.setManualInput(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, 1 - ((e.clientY - r.top) / Math.max(1, r.height)) * 2);
        const n = performance.now();
        if (n - lastImuSendMs >= 24 && state.canThrow) { lastImuSendMs = n; emitAimPose(o.roll, 0, o.pitch); }
      };
      const stop = () => {
        if (!dr) return; dr = false; state.holding = false;
        transport.sendCtrl({ type: 'DOGFIGHT_FIRE', v: PROTOCOL_VERSION, firing: false });
      };
      p.addEventListener('pointerdown', (e) => {
        e.preventDefault(); haptics.unlock();
        if (br) { sendUi('START_GAME'); return; }
        p.setPointerCapture(e.pointerId); state.holding = true; dr = true;
        transport.sendCtrl({ type: 'DOGFIGHT_FIRE', v: PROTOCOL_VERSION, firing: true });
        if (state.inputMode === 'touch') sendDf(e);
      });
      p.addEventListener('pointermove', (e) => { if (dr && state.inputMode === 'touch') sendDf(e); });
      p.addEventListener('pointerup', stop);
      p.addEventListener('pointercancel', stop);
      p.addEventListener('lostpointercapture', stop);
      window.addEventListener('blur', stop, { once: true });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'chefflip') {
    root.innerHTML = sportShell(topbarHtml, [['Dishes', 'stat-frame', `${state.frame}`], ['Combo', 'stat-roll', `x${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], state.callout, 'cf-pad', '🍳', state.inputMode === 'imu' ? 'FLICK UP' : 'SWIPE UP', 'Tilt pan', 'cf-c', 'cf-m');
    bindExitButton();
    bindCenterMode('cf-c', 'cf-m', () => chefflipEngine.recenter(), () => chefflipEngine.recenter());
    const p = $('cf-pad');
    if (p) {
      let sx = 0, sy = 0, st = 0, dr = false;
      p.addEventListener('pointerdown', (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; sx = e.clientX; sy = e.clientY; st = performance.now(); });
      p.addEventListener('pointermove', (e) => {
        if (!dr || state.inputMode !== 'touch') return;
        const r = p.getBoundingClientRect();
        const tx = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
        const ty = clamp(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1);
        chefflipEngine.setManualTilt(tx, ty);
        const n = performance.now();
        if (n - lastImuSendMs >= 28 && state.canThrow) { lastImuSendMs = n; emitAimPose(tx, 0, ty); }
      });
      p.addEventListener('pointerup', (e) => {
        if (!dr) return; dr = false;
        if (state.inputMode === 'imu' || !state.canThrow) return;
        const dy = sy - e.clientY;
        if (dy < 42) return;
        const dx = e.clientX - sx;
        const dur = Math.max(90, performance.now() - st);
        const pw = clamp(0.40 + (dy / dur) * 0.45 + dy / 520, 0.40, 1);
        const sb = pw >= 0.85 ? 3 : pw >= 0.65 ? 2 : 1;
        haptics.trigger('release');
        transport.sendCtrl({ type: 'CHEFFLIP_FLIP', v: PROTOCOL_VERSION, flip: chefflipEngine.createTouchFlip(pw, sb, clamp(dx / 150, -1, 1), -0.2) });
      });
      p.addEventListener('pointercancel', () => { dr = false; });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'clayshooting') {
    root.innerHTML = sportShell(topbarHtml, [['Round', 'stat-frame', `R${state.frame || 1}/3`], ['Shells', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], state.callout, 'clay-pad', '🎯', 'AIM &amp; FIRE', 'Zero spread • Tap fires', 'cs-center', 'cs-mode');
    bindExitButton();
    bindCenterMode('cs-center', 'cs-mode', () => clayEngine.recenter(), () => clayEngine.recenter());
    const cPad = $('clay-pad');
    if (cPad) {
      let sx = 0, sy = 0, dr = false, mv = false;
      const pushAim = (ev: PointerEvent) => {
        const r = cPad.getBoundingClientRect();
        const o = clayEngine.setManualAim(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, 1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2);
        const now = performance.now();
        if (now - lastImuSendMs >= 24) { lastImuSendMs = now; emitAimPose(o.normX, 0, o.normY); }
      };
      cPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); haptics.unlock(); cPad.setPointerCapture(ev.pointerId);
        dr = true; sx = ev.clientX; sy = ev.clientY; mv = false;
        if (state.inputMode === 'touch') pushAim(ev);
      });
      cPad.addEventListener('pointermove', (ev) => {
        if (!dr || state.inputMode !== 'touch') return;
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) mv = true;
        pushAim(ev);
      });
      cPad.addEventListener('pointerup', () => {
        dr = false;
        if (!mv || state.inputMode === 'imu') {
          const a = clayEngine.getAim();
          haptics.trigger('release');
          transport.sendCtrl({ type: 'CLAY_SHOT', v: PROTOCOL_VERSION, shot: { aimX: a.normX, aimY: a.normY, source: state.inputMode === 'imu' ? 'imu' : 'touch', clientTimestampMs: performance.now() } });
        }
      });
      cPad.addEventListener('pointercancel', () => { dr = false; });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'airhockey') {
    root.innerHTML = sportShell(topbarHtml, [['Goals', 'stat-score', `${state.totalScore}/7`]], state.callout, 'airhockey-pad', '🏒', 'MALLET', 'Drag or tilt', 'ah-center', 'ah-mode');
    bindExitButton();
    bindCenterMode('ah-center', 'ah-mode', () => airhockeyEngine.recenter(), () => airhockeyEngine.recenter());
    const aPad = $('airhockey-pad');
    if (aPad) {
      let drag = false;
      const send = (ev: PointerEvent) => {
        const r = aPad.getBoundingClientRect();
        const o = airhockeyEngine.setManualPosition(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, 1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2);
        const now = performance.now();
        if (now - lastImuSendMs >= 20 && state.canThrow) { lastImuSendMs = now; emitAimPose(o.normX, 0, o.normY); }
      };
      aPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); haptics.unlock();
        if (state.callout.includes('TOURNAMENT BRACKET') && state.hub.isHost) { sendUi('START_GAME'); return; }
        aPad.setPointerCapture(ev.pointerId); drag = true; if (state.inputMode === 'touch') send(ev);
      });
      aPad.addEventListener('pointermove', (ev) => { if (drag && state.inputMode === 'touch') send(ev); });
      aPad.addEventListener('pointerup', () => { drag = false; });
      aPad.addEventListener('pointercancel', () => { drag = false; });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'tennis') {
    if (state.turnPhase === 'picking') {
      root.innerHTML = `<div class="screen">${topbarHtml}<div class="callout" style="color:#d9f99d;font-weight:900">Tap a box on TV</div><div id="pointer-pad" class="pointer-pad" style="position:relative;overflow:hidden"><div id="hub-cursor-dot" style="position:absolute;width:18px;height:18px;border-radius:999px;background:#bef264;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none;box-shadow:0 0 12px #bef264"></div><div class="pad-big" style="font-size:19px">PICK TEAM</div><div class="pad-hint">Drag &amp; tap</div></div>${state.hub.isHost ? '<button id="tn-start" class="btn" style="background:#84cc16;color:#0f172a;font-weight:900">Start 2v2</button>' : ''}</div>`;
      bindExitButton();
      $('tn-start')?.addEventListener('click', () => { haptics.unlock(); transport.sendCtrl({ type: 'TENNIS_START_MATCH', v: PROTOCOL_VERSION }); });
      const pPad = $('pointer-pad');
      if (pPad) {
        let sx = 0, sy = 0, mv = false, dr = false;
        pPad.addEventListener('pointerdown', (ev) => { ev.preventDefault(); haptics.unlock(); pPad.setPointerCapture(ev.pointerId); dr = true; sx = ev.clientX; sy = ev.clientY; mv = false; if (state.inputMode === 'touch') { const r = pPad.getBoundingClientRect(); pointerTracker.setManualPosition((ev.clientX - r.left) / Math.max(1, r.width), (ev.clientY - r.top) / Math.max(1, r.height)); sendPointerPoseNow(); } });
        pPad.addEventListener('pointermove', (ev) => { if (!dr || state.inputMode !== 'touch') return; if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) mv = true; const r = pPad.getBoundingClientRect(); pointerTracker.setManualPosition((ev.clientX - r.left) / Math.max(1, r.width), (ev.clientY - r.top) / Math.max(1, r.height)); const n = performance.now(); if (n - lastPointerSendMs >= 28) { lastPointerSendMs = n; sendPointerPoseNow(); } });
        pPad.addEventListener('pointerup', () => { dr = false; const c = pointerTracker.getPosition(); if (!mv || state.inputMode === 'imu') { haptics.trigger('hold'); transport.sendCtrl({ type: 'HUB_CLICK', v: PROTOCOL_VERSION, x: c.x, y: c.y }); } });
      }
      updateDynamicHud();
      return;
    }
    root.innerHTML = sportShell(topbarHtml, [['Rally', 'stat-roll', `x${state.frame}`], ['Games', 'stat-score', `${state.totalScore}/2`]], state.callout, 'tennis-pad', '🎾', 'SWING', 'L/R Drive • Up Lob • Down Smash', 'tn-center', 'tn-mode');
    bindExitButton();
    bindCenterMode('tn-center', 'tn-mode', () => tennisEngine.recenter(), () => tennisEngine.recenter());
    const tPad = $('tennis-pad');
    if (tPad) {
      let sx = 0, sy = 0, st = 0, dr = false;
      tPad.addEventListener('pointerdown', (ev) => { ev.preventDefault(); haptics.unlock(); tPad.setPointerCapture(ev.pointerId); state.holding = true; dr = true; sx = ev.clientX; sy = ev.clientY; st = performance.now(); });
      tPad.addEventListener('pointermove', (ev) => {
        if (!dr || state.inputMode !== 'touch') return;
        const r = tPad.getBoundingClientRect();
        const mx = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
        const n = performance.now();
        if (n - lastImuSendMs >= 28) { lastImuSendMs = n; emitAimPose(mx, 0, 0, 0, 0, 'aiming', 0, 0); }
      });
      tPad.addEventListener('pointerup', (ev) => {
        state.holding = false; if (!dr) return; dr = false;
        if (state.inputMode !== 'touch' || !state.canThrow) return;
        const dx = ev.clientX - sx, dy = ev.clientY - sy, dist = Math.hypot(dx, dy);
        const dur = Math.max(80, performance.now() - st);
        const shotType = dy < -48 && Math.abs(dx) < 60 ? 'lob' : (dist < 18 || dy > 52) ? 'smash' : dx >= 0 ? 'forehand' : 'backhand';
        const power = clamp(0.55 + (dist / dur) * 0.25, 0.5, 1);
        haptics.trigger('release');
        transport.sendCtrl({ type: 'TENNIS_SWING', v: PROTOCOL_VERSION, swing: { aimX: clamp(dx / 150, -0.9, 0.9), power, shotType, spin: clamp(dx / 240, -0.6, 0.6), source: 'touch', clientTimestampMs: performance.now() } });
      });
      tPad.addEventListener('pointercancel', () => { state.holding = false; dr = false; });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'shuffleboard') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Rd</div><div id="stat-frame" class="v">${state.frame || 1}/2</div></div><div class="stat"><div class="k">Pucks</div><div id="stat-roll" class="v">${state.roll}</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="shuffle-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">🪙</div><div id="pad-big" class="pad-big" style="font-size:21px">🪙 SLIDE!</div><div id="pad-hint" class="pad-hint">Drag &amp; lift to slide</div></div><div class="nudge-row" style="grid-template-columns:1fr"><button id="sh-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    bindModeBtn('sh-mode-btn', () => { curlingEngine.recenter(); });
    const sPad = $('shuffle-pad');
    if (sPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      sPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        sPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        if (state.inputMode === 'touch') {
          drag = true;
          sx = ev.clientX;
          sy = ev.clientY;
          state.swingProgress = 0.69;
        }
      });
      sPad.addEventListener('pointermove', (ev) => {
        if (!drag || state.inputMode !== 'touch') return;
        const aim = clamp(((ev.clientX - sx) / 220) * 0.22, -0.22, 0.22);
        curlingEngine.setAimAngle(aim);
        state.swingProgress = clamp(0.35 + Math.abs(sy - ev.clientY) / 260, 0.35, 1);
        const now = performance.now();
        if (now - lastImuSendMs >= 28) {
          lastImuSendMs = now;
          emitAimPose(0, aim, 0, state.swingProgress, 0, 'downswing', 0, 0);
        }
      });
      sPad.addEventListener('pointerup', () => {
        state.holding = false;
        if (drag && state.inputMode === 'touch') {
          drag = false;
          const pwr = clamp(state.swingProgress, 0.35, 1);
          state.swingProgress = 0;
          if (state.canThrow) {
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'SHUFFLEBOARD_SLIDE',
              v: PROTOCOL_VERSION,
              slide: { aimAngleRad: curlingEngine.getAimAngle(), power: pwr, source: 'touch', clientTimestampMs: performance.now() },
            });
          }
        }
      });
      sPad.addEventListener('pointercancel', () => {
        state.holding = false;
        drag = false;
        state.swingProgress = 0;
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'pingpong') {
    const isRight = state.handedness === 'right';
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Rally</div><div id="stat-frame" class="v">x${state.frame}</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}/11</div></div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="pp-hand-right" class="btn ${isRight ? '' : 'secondary'} small" style="${isRight ? 'background:#0ea5e9;color:#0f172a;font-weight:900' : ''}">Right</button><button id="pp-hand-left" class="btn ${!isRight ? '' : 'secondary'} small" style="${!isRight ? 'background:#0ea5e9;color:#0f172a;font-weight:900' : ''}">Left</button></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="pingpong-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">🏓</div><div id="pad-big" class="pad-big" style="font-size:20px">MOVE &amp; SWIPE</div><div id="pad-hint" class="pad-hint">Hold + swing for Spin/Smash</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr"><button id="pp-power-btn" class="btn ${state.ppPowerMode ? '' : 'secondary'} small" style="${state.ppPowerMode ? 'background:#f59e0b;color:#0f172a;font-weight:900' : ''}">Smash</button><button id="pp-center-btn" class="btn secondary small">Center</button><button id="pp-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    const applyHand = (h: PingPongHandedness) => {
      haptics.unlock();
      haptics.trigger('calibrated');
      state.handedness = h;
      pingpongEngine.setHandedness(h);
      saveUserPreferences({ handedness: h });
      transport.sendCtrl({ type: 'PINGPONG_HANDEDNESS', v: PROTOCOL_VERSION, handedness: h });
      render();
    };
    $('pp-hand-right')?.addEventListener('click', () => applyHand('right'));
    $('pp-hand-left')?.addEventListener('click', () => applyHand('left'));
    $('pp-power-btn')?.addEventListener('click', () => {
      haptics.unlock();
      state.ppPowerMode = !state.ppPowerMode;
      haptics.trigger(state.ppPowerMode ? 'hold' : 'calibrated');
      render();
    });
    $('pp-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      pingpongEngine.recenter();
      emitAimPose(0, 0, 0, state.ppPowerMode ? 1 : 0, 1, 'aiming', 0, 0);
    });
    bindModeBtn('pp-mode-btn', () => { pingpongEngine.reset(); pingpongEngine.setHandedness(state.handedness); });
    const pPad = $('pingpong-pad');
    if (pPad) {
      let sx = 0;
      let sy = 0;
      let lastPaddleX = 0;
      let down = false;
      const sendTouchPose = (px: number, yaw: number, powerHeld: boolean) => {
        const handSign = state.handedness === 'right' ? 1 : -1;
        const sideHint = px * handSign >= -0.02 ? 1 : -1;
        emitAimPose(px, yaw, 0, powerHeld ? 1 : 0, sideHint, powerHeld ? 'downswing' : 'aiming', 0, yaw * 0.4);
      };
      pPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET')) {
          if (state.hub.isHost) {
            sendUi('START_GAME');
          }
          return;
        }
        pPad.setPointerCapture(ev.pointerId);
        if (state.inputMode === 'imu') {
          state.holding = true;
          haptics.trigger('hold');
          updateDynamicHud();
          return;
        }
        down = true;
        sx = ev.clientX;
        sy = ev.clientY;
        const r = pPad.getBoundingClientRect();
        lastPaddleX = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -0.95, 0.95);
        sendTouchPose(lastPaddleX, 0, state.ppPowerMode);
      });
      pPad.addEventListener('pointermove', (ev) => {
        if (!down || state.inputMode !== 'touch') return;
        const r = pPad.getBoundingClientRect();
        const px = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -0.95, 0.95);
        const dx = ev.clientX - sx;
        const now = performance.now();
        lastPaddleX = px;
        if (now - lastImuSendMs >= 16) {
          lastImuSendMs = now;
          sendTouchPose(px, clamp(dx / 180, -0.85, 0.85), state.ppPowerMode);
        }
      });
      pPad.addEventListener('pointerup', (ev) => {
        if (state.inputMode === 'imu') {
          state.holding = false;
          updateDynamicHud();
          return;
        }
        if (!down) return;
        down = false;
        const dx = ev.clientX - sx;
        const dy = sy - ev.clientY;
        const handSign = state.handedness === 'right' ? 1 : -1;
        const side = (Math.abs(dx) >= 24 ? dx * handSign >= 0 : lastPaddleX * handSign >= -0.08)
          ? 'forehand'
          : 'backhand';
        const isPower = state.ppPowerMode || dy > 95;
        haptics.trigger(isPower ? 'hold' : 'release');
        transport.sendCtrl({
          type: 'PINGPONG_STROKE',
          v: PROTOCOL_VERSION,
          stroke: {
            aimX: clamp(dx / 140, -1.08, 1.08),
            power: clamp(0.62 + Math.hypot(dx, dy) / 360, 0.55, 1.0),
            spin: clamp(dx / 200, -0.95, 0.95),
            topspin: isPower ? 0.82 : 0.3,
            strokeSide: side,
            powerModifier: isPower,
            paddleX: lastPaddleX,
            handedness: state.handedness,
            source: 'touch',
            clientTimestampMs: performance.now(),
          },
        });
      });
      pPad.addEventListener('pointercancel', () => {
        down = false;
        state.holding = false;
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'boxing') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Bell</div><div id="stat-frame" class="v">${state.frame || 45}s</div></div><div class="stat"><div class="k">HP</div><div id="stat-score" class="v">${state.totalScore}%</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="boxing-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">🥊</div><div id="pad-big" class="pad-big" style="font-size:21px">🥊 PUNCH!</div><div id="pad-hint" class="pad-hint">Tap Jab • L/R Hook • Up Upper</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr"><button id="bx-dodge-btn" class="btn secondary small">Weave</button><button id="bx-guard-btn" class="btn secondary small">Guard</button><button id="bx-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    const sendBox = (action: BoxingActionPayload) =>
      transport.sendCtrl({ type: 'BOXING_ACTION', v: PROTOCOL_VERSION, action });
    let dodgeToggle = false;
    $('bx-dodge-btn')?.addEventListener('click', () => {
      haptics.trigger('hold');
      dodgeToggle = !dodgeToggle;
      sendBox({ kind: dodgeToggle ? 'dodge_left' : 'dodge_right', source: 'touch', clientTimestampMs: performance.now() });
    });
    const gBtn = $('bx-guard-btn');
    if (gBtn) {
      gBtn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        state.holding = true;
        sendBox({ kind: 'guard', guardActive: true, source: 'touch', clientTimestampMs: performance.now() });
        updateDynamicHud();
      });
      const rel = () => {
        if (!state.holding) return;
        state.holding = false;
        sendBox({ kind: 'guard', guardActive: false, source: 'touch', clientTimestampMs: performance.now() });
        updateDynamicHud();
      };
      gBtn.addEventListener('pointerup', rel);
      gBtn.addEventListener('pointercancel', rel);
    }
    bindModeBtn('bx-mode-btn', () => { boxingEngine.reset(); });
    const bPad = $('boxing-pad');
    if (bPad) {
      let sx = 0;
      let sy = 0;
      let down = false;
      bPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET')) {
          if (state.hub.isHost) {
            sendUi('START_GAME');
          }
          return;
        }
        bPad.setPointerCapture(ev.pointerId);
        if (state.inputMode === 'imu') {
          state.holding = true;
        } else {
          down = true;
          sx = ev.clientX;
          sy = ev.clientY;
        }
      });
      bPad.addEventListener('pointerup', (ev) => {
        if (state.inputMode === 'imu') {
          state.holding = false;
          return;
        }
        if (!down) return;
        down = false;
        const dx = ev.clientX - sx;
        const dy = sy - ev.clientY;
        const kind = dy > 28 ? 'uppercut' : dx > 22 ? 'hook_right' : 'jab_left';
        haptics.trigger('release');
        sendBox({ kind, power: 0.92, source: 'touch', clientTimestampMs: performance.now() });
      });
      bPad.addEventListener('pointercancel', () => {
        down = false;
        state.holding = false;
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'frisbee') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Hole</div><div id="stat-frame" class="v">${state.frame || 1}/4</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="frisbee-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">🥏</div><div id="pad-big" class="pad-big" style="font-size:21px">🥏 FLICK!</div><div id="pad-hint" class="pad-hint">Drag aim &amp; lift to glide</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr"><button id="fr-tilt-l" class="btn secondary small">↙ L</button><button id="fr-tilt-r" class="btn secondary small">↘ R</button><button id="fr-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    const sendFrisbeeAim = () => {
      emitAimPose(0, frisbeeEngine.getAimAngle(), 0, state.swingProgress, 0, state.holding ? 'downswing' : 'aiming', 0, frisbeeEngine.getTilt());
    };
    $('fr-tilt-l')?.addEventListener('click', () => {
      frisbeeEngine.setTilt(frisbeeEngine.getTilt() - 0.18);
      sendFrisbeeAim();
    });
    $('fr-tilt-r')?.addEventListener('click', () => {
      frisbeeEngine.setTilt(frisbeeEngine.getTilt() + 0.18);
      sendFrisbeeAim();
    });
    bindModeBtn('fr-mode-btn', () => { frisbeeEngine.recenter(); });
    const fPad = $('frisbee-pad');
    if (fPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      fPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        fPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        if (state.inputMode === 'touch') {
          drag = true;
          sx = ev.clientX;
          sy = ev.clientY;
          state.swingProgress = 0.65;
        }
      });
      fPad.addEventListener('pointermove', (ev) => {
        if (!drag || state.inputMode !== 'touch') return;
        frisbeeEngine.setAimAngle(clamp(((ev.clientX - sx) / 220) * 0.5, -0.5, 0.5));
        state.swingProgress = clamp(0.35 + Math.abs(sy - ev.clientY) / 260, 0.35, 1);
        const now = performance.now();
        if (now - lastImuSendMs >= 28) {
          lastImuSendMs = now;
          sendFrisbeeAim();
        }
      });
      fPad.addEventListener('pointerup', () => {
        state.holding = false;
        if (drag && state.inputMode === 'touch') {
          drag = false;
          const pwr = clamp(state.swingProgress, 0.35, 1);
          state.swingProgress = 0;
          if (state.canThrow) {
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'FRISBEE_THROW',
              v: PROTOCOL_VERSION,
              throwPayload: {
                aimAngleRad: frisbeeEngine.getAimAngle(),
                power: pwr,
                tiltRad: frisbeeEngine.getTilt(),
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
      });
      fPad.addEventListener('pointercancel', () => {
        state.holding = false;
        drag = false;
        state.swingProgress = 0;
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'curling') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">End</div><div id="stat-frame" class="v">${state.frame || 1}/2</div></div><div class="stat"><div class="k">Stones</div><div id="stat-roll" class="v">${state.roll}</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="curling-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">🥌</div><div id="pad-big" class="pad-big" style="font-size:21px">🥌 SLIDE!</div><div id="pad-hint" class="pad-hint">Drag &amp; lift • Tap to sweep</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr"><button id="cur-curl-l" class="btn secondary small">↺ L</button><button id="cur-curl-r" class="btn secondary small">↻ R</button><button id="cur-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    $('cur-curl-l')?.addEventListener('click', () => {
      curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() - 0.35);
      emitAimPose(0, curlingEngine.getAimAngle(), 0, 0, curlingEngine.getCurlSpin(), 'aiming', 0, 0);
    });
    $('cur-curl-r')?.addEventListener('click', () => {
      curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() + 0.35);
      emitAimPose(0, curlingEngine.getAimAngle(), 0, 0, curlingEngine.getCurlSpin(), 'aiming', 0, 0);
    });
    bindModeBtn('cur-mode-btn', () => { curlingEngine.recenter(); });
    const curPad = $('curling-pad');
    if (curPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      curPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (state.turnPhase === 'rolling' && state.canThrow) {
          haptics.trigger('hold');
          transport.sendCtrl({ type: 'CURLING_SWEEP', v: PROTOCOL_VERSION, intensity: 0.95 });
          return;
        }
        if (!state.canThrow) return;
        curPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        if (state.inputMode === 'touch') {
          drag = true;
          sx = ev.clientX;
          sy = ev.clientY;
          state.swingProgress = 0.67;
        }
      });
      curPad.addEventListener('pointermove', (ev) => {
        if (!drag || state.inputMode !== 'touch') return;
        const aim = clamp(((ev.clientX - sx) / 220) * 0.22, -0.22, 0.22);
        curlingEngine.setAimAngle(aim);
        state.swingProgress = clamp(0.35 + Math.abs(sy - ev.clientY) / 260, 0.35, 0.98);
        const now = performance.now();
        if (now - lastImuSendMs >= 28) {
          lastImuSendMs = now;
          emitAimPose(0, aim, 0, state.swingProgress, curlingEngine.getCurlSpin(), 'downswing', 0, 0);
        }
      });
      curPad.addEventListener('pointerup', () => {
        state.holding = false;
        if (drag && state.inputMode === 'touch') {
          drag = false;
          const pwr = clamp(state.swingProgress, 0.35, 0.98);
          state.swingProgress = 0;
          if (state.canThrow && state.turnPhase === 'aiming') {
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'CURLING_THROW',
              v: PROTOCOL_VERSION,
              throwPayload: {
                aimAngleRad: curlingEngine.getAimAngle(),
                power: pwr,
                curlSpin: curlingEngine.getCurlSpin(),
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
      });
      curPad.addEventListener('pointercancel', () => {
        state.holding = false;
        drag = false;
        state.swingProgress = 0;
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'baseball') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Pitch</div><div id="stat-frame" class="v">${state.frame || 1}/5</div></div><div class="stat"><div class="k">Pts</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="baseball-pad" class="pointer-pad" role="button"><div style="font-size:48px;margin-bottom:8px">⚾</div><div id="pad-big" class="pad-big" style="font-size:22px">⚾ SWING!</div><div id="pad-hint" class="pad-hint">Tap on green ring</div></div><div class="nudge-row" style="grid-template-columns:1fr"><button id="bb-bat-mode" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    bindModeBtn('bb-bat-mode', () => baseballEngine.reset());
    $('baseball-pad')?.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      haptics.unlock();
      if (state.turnPhase === 'game_over') {
        sendUi('RESET_GAME');
        return;
      }
      if (!state.canThrow) return;
      haptics.trigger('release');
      transport.sendCtrl({
        type: 'BASEBALL_SWING',
        v: PROTOCOL_VERSION,
        swing: { power: 0.94, elevation: 0.25, source: 'touch', clientTimestampMs: performance.now() },
      });
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'chambara') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Rd</div><div id="stat-frame" class="v">${state.frame || 1}</div></div><div class="stat"><div class="k">Wins</div><div id="stat-score" class="v">${state.totalScore}/2</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="chambara-pad" class="pointer-pad" role="button"><div style="position:relative;width:136px;height:68px;border-radius:16px;border:2px solid #fbbf2466;background:#0f172a8c;margin-bottom:10px;pointer-events:none;overflow:hidden"><div id="ch-sword-dot" style="position:absolute;left:50%;top:50%;width:10px;height:46px;border-radius:6px;background:var(--accent);box-shadow:0 0 12px var(--accent);transform:translate(-50%,-50%)"></div></div><div id="pad-big" class="pad-big" style="font-size:21px">${state.inputMode === 'imu' ? 'POINT &amp; SLASH' : 'SWIPE TO SLASH'}</div><div id="pad-hint" class="pad-hint">Swipe angle • Hold Guard</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr 1fr"><button id="ch-guard-h" class="btn secondary small">Top</button><button id="ch-guard-v" class="btn secondary small">Side</button><button id="ch-center-btn" class="btn secondary small">Center</button><button id="ch-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    const sendChambara = (action: ChambaraActionPayload) =>
      transport.sendCtrl({ type: 'CHAMBARA_ACTION', v: PROTOCOL_VERSION, action });
    $('ch-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      chambaraEngine.recenter();
      state.aimYaw = 0;
      sendUi('RECALIBRATE');
      updateDynamicHud();
    });
    const bindGuardBtn = (id: string, angle: 'horizontal' | 'vertical') => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        haptics.trigger('hold');
        state.holding = true;
        activeTouchGuardAngle = angle;
        sendChambara({ kind: 'guard', guardAngle: angle, source: 'touch', clientTimestampMs: performance.now() });
        updateDynamicHud();
      });
      const rel = () => {
        if (!state.holding) return;
        state.holding = false;
        activeTouchGuardAngle = null;
        sendChambara({ kind: 'guard', guardAngle: 'none', source: 'touch', clientTimestampMs: performance.now() });
        updateDynamicHud();
      };
      btn.addEventListener('pointerup', rel);
      btn.addEventListener('pointercancel', rel);
      btn.addEventListener('pointerleave', rel);
    };
    bindGuardBtn('ch-guard-h', 'horizontal');
    bindGuardBtn('ch-guard-v', 'vertical');
    bindModeBtn('ch-mode-btn', () => { activeTouchGuardAngle = null; chambaraEngine.reset(); });
    const cPad = $('chambara-pad');
    if (cPad) {
      let sx = 0;
      let sy = 0;
      let lx = 0;
      let ly = 0;
      let lastSlashMs = 0;
      let down = false;
      const bladeEl = $('ch-sword-dot');
      cPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          activeTouchGuardAngle = null;
          sendUi('RESET_GAME');
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET') && state.hub.isHost) {
          activeTouchGuardAngle = null;
          sendUi('START_GAME');
          return;
        }
        cPad.setPointerCapture(ev.pointerId);
        if (state.inputMode === 'imu') {
          state.holding = true;
        } else {
          down = true;
          sx = lx = ev.clientX;
          sy = ly = ev.clientY;
        }
        updateDynamicHud();
      });
      cPad.addEventListener('pointermove', (ev) => {
        if (!down || state.inputMode !== 'touch') return;
        const rect = cPad.getBoundingClientRect();
        const nx = clamp(((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1, -1, 1);
        const ny = clamp(1 - ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2, -1, 1);
        const dxStep = ev.clientX - lx;
        const dyStep = ev.clientY - ly;
        lx = ev.clientX;
        ly = ev.clientY;
        const roll = clamp(nx * 1.15, -1.5, 1.5);
        state.aimYaw = nx * 1.2;
        if (bladeEl) {
          bladeEl.style.left = `${50 + nx * 42}%`;
          bladeEl.style.top = `${50 - ny * 32}%`;
          bladeEl.style.transform = `translate(-50%, -50%) rotate(${Math.round(roll * 57)}deg)`;
        }
        const now = performance.now();
        if (now - lastImuSendMs >= 16) {
          lastImuSendMs = now;
          transport.sendImu({
            type: 'IMU_AIM_POSE',
            v: PROTOCOL_VERSION,
            seq: ++imuSeq,
            t: now,
            phase: 'aiming',
            lateralOffset: 0,
            aimYaw: nx * 1.25,
            pitch: ny * 1.05,
            roll,
            swingProgress: 0,
            spinHint: 0,
          });
        }
        // Trigger fluid slash mid-drag only on decisive flicks (gentle drags stay aiming)
        const stepDist = Math.hypot(dxStep, dyStep);
        if (stepDist > 42 && now - lastSlashMs >= 360) {
          lastSlashMs = now;
          const absX = Math.abs(dxStep);
          const absY = Math.abs(dyStep);
          const dir: ChambaraActionPayload['slashDir'] =
            absX > 12 && absY > 12 && absX / absY > 0.45 && absX / absY < 2.2
              ? dxStep >= 0 ? 'diag_dr' : 'diag_dl'
              : absY >= absX
                ? dyStep > 0 ? 'down' : 'up'
                : dxStep > 0 ? 'right' : 'left';
          haptics.trigger('release');
          sendChambara({
            kind: 'slash',
            slashDir: dir,
            slashAngleRad: Number(Math.atan2(absY, dxStep).toFixed(3)),
            power: clamp(0.65 + stepDist / 120, 0.65, 1.0),
            source: 'touch',
            clientTimestampMs: now,
          });
        }
      });
      cPad.addEventListener('pointerup', (ev) => {
        if (state.inputMode === 'imu') {
          state.holding = false;
          updateDynamicHud();
          return;
        }
        if (!down) return;
        down = false;
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        const dist = Math.hypot(dx, dy);
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        let dir: ChambaraActionPayload['slashDir'] = 'right';
        let slashAngleRad = 0;
        if (dist >= 18) {
          if (absX > 20 && absY > 20 && absX / absY > 0.45 && absX / absY < 2.2) {
            dir = dx >= 0 ? 'diag_dr' : 'diag_dl';
            slashAngleRad = Math.atan2(absY, dx);
          } else if (absY >= absX) {
            dir = dy > 0 ? 'down' : 'up';
            slashAngleRad = Math.PI / 2;
          } else {
            dir = dx > 0 ? 'right' : 'left';
            slashAngleRad = 0;
          }
        }
        haptics.trigger('release');
        sendChambara({
          kind: 'slash',
          slashDir: dir,
          slashAngleRad: Number(slashAngleRad.toFixed(3)),
          power: clamp(0.65 + dist / 320, 0.65, 1.0),
          source: 'touch',
          clientTimestampMs: performance.now(),
        });
      });
      cPad.addEventListener('pointercancel', () => {
        down = false;
        state.holding = false;
        updateDynamicHud();
      });
    }
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'basketball') {
    if (state.turnPhase === 'picking') {
      root.innerHTML = `
        <div class="screen">
          ${topbarHtml}
          <div id="callout-text" class="callout">Point at a rolling cart on TV &amp; place your Money Rack!</div>
          <div id="bb-pick-pad" class="pointer-pad" role="button"><div id="hub-cursor-dot" style="position:absolute;left:50%;top:50%;width:18px;height:18px;border-radius:999px;background:#fde047;border:2px solid #fff;box-shadow:0 0 14px #facc15;transform:translate(-50%,-50%);pointer-events:none"></div><div style="font-size:44px;margin-bottom:8px">💰</div><div class="pad-big" style="font-size:20px">PLACE MONEY RACK</div><div class="pad-hint">Drag hand to cart</div></div>
          <button id="bb-confirm-rack-btn" class="btn" style="background:linear-gradient(90deg,#f59e0b,#facc15);color:#0f172a;font-weight:900;">PLACE RACK</button>
          <div class="nudge-row" style="grid-template-columns:repeat(5,1fr);gap:6px;">
            <button data-bb-rack="0" class="btn secondary small">1 LC</button>
            <button data-bb-rack="1" class="btn secondary small">2 LW</button>
            <button data-bb-rack="2" class="btn secondary small">3 KEY</button>
            <button data-bb-rack="3" class="btn secondary small">4 RW</button>
            <button data-bb-rack="4" class="btn secondary small">5 RC</button>
          </div>
          <div class="nudge-row" style="grid-template-columns:1fr 1fr;">
            <button id="bb-recenter-btn" class="btn secondary small">Recenter Hand</button>
            <button id="bb-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch Pointer' : 'IMU Pointer'}</button>
          </div>
        </div>
      `;
      bindExitButton();
      const sendRackClick = () => {
        const ptr = pointerTracker.getPosition();
        haptics.trigger('calibrated');
        transport.sendCtrl({ type: 'HUB_CLICK', v: PROTOCOL_VERSION, x: ptr.x, y: ptr.y });
      };
      $('bb-confirm-rack-btn')?.addEventListener('click', () => {
        haptics.unlock();
        sendRackClick();
      });
      document.querySelectorAll<HTMLButtonElement>('[data-bb-rack]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptics.unlock();
          haptics.trigger('calibrated');
          const rackIndex = Number(btn.dataset['bbRack'] ?? '0');
          transport.sendCtrl({ type: 'BASKETBALL_SELECT_RACK', v: PROTOCOL_VERSION, rackIndex });
        });
      });
      $('bb-recenter-btn')?.addEventListener('click', () => {
        haptics.unlock();
        pointerTracker.recenter();
        sendPointerPoseNow();
      });
      bindModeBtn('bb-mode-btn', () => pointerTracker.recenter());
      const pickPad = $('bb-pick-pad');
      if (pickPad) {
        let moved = false;
        let downX = 0;
        let downY = 0;
        pickPad.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          haptics.unlock();
          pickPad.setPointerCapture(ev.pointerId);
          moved = false;
          downX = ev.clientX;
          downY = ev.clientY;
        });
        pickPad.addEventListener('pointermove', (ev) => {
          if (ev.buttons === 0 && ev.pointerType === 'mouse') return;
          if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) moved = true;
          const r = pickPad.getBoundingClientRect();
          pointerTracker.setManualPosition(
            (ev.clientX - r.left) / Math.max(1, r.width),
            (ev.clientY - r.top) / Math.max(1, r.height),
          );
          const now = performance.now();
          if (now - lastPointerSendMs >= 28) {
            lastPointerSendMs = now;
            sendPointerPoseNow();
          }
        });
        pickPad.addEventListener('pointerup', () => {
          if (!moved) sendRackClick();
        });
      }
      updateDynamicHud();
      return;
    }

    root.innerHTML = sportShell(topbarHtml, [['Spot', 'stat-frame', `${state.frame}/5`], ['Ball', 'stat-roll', state.isMoneyBall ? 'Money' : `${state.roll}/3`], ['Pts', 'stat-score', `${state.totalScore}`]], state.callout, 'bball-pad', state.isMoneyBall ? '💰' : '🏀', 'HOLD TO GRAB', 'Hold • Swing up &amp; release', 'bb-center-btn', 'bb-mode-btn');
    bindExitButton();
    bindCenterMode('bb-center-btn', 'bb-mode-btn', () => { haptics.unlock(); haptics.trigger('calibrated'); basketballEngine.recenter(); updateDynamicHud(); }, () => basketballEngine.recenter());
    const bPad = $('bball-pad');
    if (bPad) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startT = 0;
      bPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          sendUi('RESET_GAME');
          return;
        }
        if (!state.canThrow) return;
        bPad.setPointerCapture(ev.pointerId);
        state.holding = true;
        haptics.trigger('hold');
        if (state.inputMode === 'touch') {
          dragging = true;
          startX = ev.clientX;
          startY = ev.clientY;
          startT = performance.now();
          transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding: true });
        }
        updateDynamicHud();
      });
      bPad.addEventListener('pointermove', (ev) => {
        if (!dragging || state.inputMode !== 'touch') return;
        const dx = ev.clientX - startX;
        const dy = startY - ev.clientY;
        const nextAim = clamp(-(dx / 240) * 0.38, -0.38, 0.38);
        const livePow = clamp(Math.max(0, dy) / 260, 0.12, 1.0);
        basketballEngine.setAimAngle(nextAim);
        state.aimYaw = nextAim;
        state.swingProgress = livePow;
        const now = performance.now();
        if (now - lastImuSendMs >= 24) {
          lastImuSendMs = now;
          emitAimPose(0, nextAim, 0, livePow, 0, 'downswing', 0, 0);
        }
        updateDynamicHud();
      });
      bPad.addEventListener('pointerup', (ev) => {
        state.holding = false;
        if (dragging && state.inputMode === 'touch') {
          dragging = false;
          const dx = ev.clientX - startX;
          const dy = startY - ev.clientY;
          const dtSec = Math.max(0.08, (performance.now() - startT) / 1000);
          state.swingProgress = 0;
          if (!state.canThrow) {
            updateDynamicHud();
            return;
          }
          if (dy < 35) {
            haptics.trigger('fumble');
            state.callout = 'Swipe UP toward the hoop to shoot!';
            transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding: false });
          } else {
            const aimAngleRad = clamp(-(dx / 240) * 0.38, -0.38, 0.38);
            const speedPx = dy / dtSec;
            const rawTouch = speedPx / 1100;
            const power = clamp(0.34 + 0.72 * (rawTouch / (rawTouch + 0.62)), 0.38, 1.0);
            haptics.trigger('release');
            transport.sendCtrl({
              type: 'BASKETBALL_SHOT',
              v: PROTOCOL_VERSION,
              shot: {
                aimAngleRad: Number(aimAngleRad.toFixed(4)),
                power: Number(power.toFixed(3)),
                arc: 0.7,
                source: 'touch',
                clientTimestampMs: performance.now(),
              },
            });
          }
        }
        updateDynamicHud();
      });
      bPad.addEventListener('pointercancel', () => {
        state.holding = false;
        if (dragging && state.inputMode === 'touch') {
          transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding: false });
        }
        dragging = false;
        state.swingProgress = 0;
        updateDynamicHud();
      });
    }
    updateDynamicHud();
    return;
  }

  root.innerHTML = `
    <div class="screen">
      ${topbarHtml}

      ${
        state.reconnecting
          ? `<div class="reconnecting-bar">
              <span>Reconnecting to Room ${escapeHtml(state.roomCode)}...</span>
              <div style="display:flex;gap:6px;">
                <button id="manual-reconn-btn" class="btn small">Retry</button>
                <button id="leave-room-btn" class="btn secondary small">Leave</button>
              </div>
            </div>`
          : ''
      }

      <div class="hud-strip">
        <div class="stat"><div class="k">Frame</div><div id="stat-frame" class="v">${state.frame}/10</div></div>
        <div class="stat"><div class="k">Turn</div><div id="stat-roll" class="v">Roll ${state.roll}</div></div>
        <div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div>
      </div>

      <div class="meters">
        <div class="meter-row">
          <span>SWING</span>
          <div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div>
        </div>
        <div class="meter-row">
          <span>AIM</span>
          <div class="bar"><div id="aim-dot" class="aim-dot" style="left:50%"></div></div>
        </div>
        <div class="meter-row">
          <span>SPIN</span>
          <div class="bar"><div id="spin-dot" class="aim-dot" style="left:50%;background:#f97316"></div></div>
        </div>
        ${
          state.inputMode === 'imu'
            ? `<div id="imu-debug" style="font-family:monospace;font-size:10px;opacity:0.55;text-align:center;margin-top:2px;">α:${state.rawGyro.alpha} β:${state.rawGyro.beta} γ:${state.rawGyro.gamma} °/s</div>`
            : ''
        }
      </div>

      <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>

      <div class="play-zone">
        <div id="hold-pad" class="hold-pad" role="button" aria-label="Bowl Pad">
          <div id="pad-big" class="pad-big">HOLD TO BOWL</div>
          <div id="pad-hint" class="pad-hint">Press &amp; hold while swinging</div>
        </div>

        <div class="nudge-row"><button id="nudge-left" class="btn secondary small">&#9664;</button><button id="recal-btn" class="btn secondary small">Recalibrate</button><button id="mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button><button id="nudge-right" class="btn secondary small">&#9654;</button></div>
      </div>
    </div>
  `;

  bindExitButton();
  $('manual-reconn-btn')?.addEventListener('click', () => {
    stopAutoReconnect();
    transport.connect(
      state.signalingUrl,
      state.roomCode,
      state.playerName,
      guestId,
      state.characterId,
      state.themeColor,
    );
  });

  $('leave-room-btn')?.addEventListener('click', () => {
    sessionActive = false;
    stopAutoReconnect();
    state.reconnecting = false;
    transport.disconnect();
    state.screen = 'join';
    render();
  });

  $('nudge-left')?.addEventListener('click', () => nudgeLateral(-0.07));
  $('nudge-right')?.addEventListener('click', () => nudgeLateral(0.07));
  $('recal-btn')?.addEventListener('click', () => {
    haptics.unlock();
    sendUi('RECALIBRATE');
    if (state.inputMode === 'imu' && state.calibrated) {
      motionEngine.recenterAim();
      state.aimYaw = 0;
      state.callout = 'Aim Centered to TV!';
      haptics.trigger('calibrated');
      sendImmediatePose();
    } else if (state.inputMode === 'imu') {
      motionEngine.recenterAim();
      startCalibrationFlow();
    } else {
      motionEngine.recenterAim();
      state.aimYaw = 0;
      state.spinHint = 0;
      state.lateralOffsetM = 0;
      sendImmediatePose();
    }
    updateDynamicHud();
  });
  $('mode-btn')?.addEventListener('click', async () => {
    haptics.unlock();
    if (state.inputMode === 'imu') {
      state.inputMode = 'touch';
      saveUserPreferences({ inputMode: 'touch' });
      state.calibrated = true;
      state.callout = 'Touch-Swipe Mode active';
    } else {
      const perm = await requestMotionPermissionsIfNeeded();
      if (perm === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        startCalibrationFlow();
      } else {
        state.callout = 'Motion sensors unavailable on this browser';
      }
    }
    render();
  });

  const pad = $('hold-pad');
  if (pad) {
    pad.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      haptics.unlock();
      if (state.reconnecting) return;
      if (state.turnPhase === 'game_over') {
        haptics.trigger('connected');
        sendUi('RESET_GAME');
        return;
      }
      if (!state.canThrow) return;
      pad.setPointerCapture(ev.pointerId);

      if (state.inputMode === 'imu') {
        state.holding = true;
        haptics.trigger('hold');
      } else {
        swipeActive = true;
        swipeStartX = ev.clientX;
        swipeStartY = ev.clientY;
        swipeMidX = ev.clientX;
        swipeMidY = ev.clientY;
        swipeHasMid = false;
        swipeLastX = ev.clientX;
        swipeLastY = ev.clientY;
        swipeStartT = performance.now();
        haptics.trigger('hold');
      }
      updateDynamicHud();
    });

    const computeSwipeCurveX = (endX: number, endY: number): number => {
      if (!swipeHasMid) return 0;
      const midDy = swipeMidY - swipeStartY;
      const totalDy = endY - swipeStartY;
      if (Math.abs(midDy) < 12 || Math.abs(totalDy) < 30) return 0;
      const expectedEndX = swipeStartX + (totalDy / midDy) * (swipeMidX - swipeStartX);
      return endX - expectedEndX;
    };

    pad.addEventListener('pointermove', (ev) => {
      if (!swipeActive || state.inputMode !== 'touch') return;
      swipeLastX = ev.clientX;
      swipeLastY = ev.clientY;
      const dy = swipeStartY - ev.clientY;
      if (dy > 20 && dy < 110) {
        swipeMidX = ev.clientX;
        swipeMidY = ev.clientY;
        swipeHasMid = true;
      }
      const dx = ev.clientX - swipeStartX;
      const curveX = computeSwipeCurveX(swipeLastX, swipeLastY);
      state.aimYaw = clamp((dx / 300) * 0.24, -0.22, 0.22);
      state.swingProgress = clamp(dy / 220, 0, 1);
      state.spinHint = clamp(curveX / 120, -1, 1);
      sendImmediatePose();
      updateDynamicHud();
    });

    pad.addEventListener('pointerup', (ev) => {
      if (state.inputMode === 'imu') {
        state.holding = false;
      } else if (swipeActive) {
        swipeActive = false;
        const durationMs = performance.now() - swipeStartT;
        const dx = ev.clientX - swipeStartX;
        const dy = ev.clientY - swipeStartY;
        const curveX = computeSwipeCurveX(ev.clientX, ev.clientY);
        state.swingProgress = 0;
        if (state.canThrow) {
          emitTouchRelease(dx, dy, curveX, durationMs);
        }
      }
      updateDynamicHud();
    });

    pad.addEventListener('pointercancel', () => {
      state.holding = false;
      swipeActive = false;
      state.swingProgress = 0;
      updateDynamicHud();
    });
  }

  updateDynamicHud();
}

function syncExitButtonDom(): void {
  const btn = $('exit-menu-btn');
  if (!btn) return;
  const label = state.hub.isHost
    ? `🏠 Menu${state.hub.exitVoteCount > 0 ? ` (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})` : ''}`
    : state.hub.myExitVote
      ? `✓ Exit (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})`
      : `🚪 Exit${state.hub.exitVoteCount > 0 ? ` (${state.hub.exitVoteCount}/${state.hub.exitVoteTotal})` : ''}`;
  btn.textContent = label;
  btn.className = `exit-btn${state.hub.isHost ? ' host' : state.hub.myExitVote ? ' voted' : ''}`;
}

function bindExitButton(): void {
  $('exit-menu-btn')?.addEventListener('click', () => {
    haptics.unlock();
    if (state.hub.isHost) {
      haptics.trigger('connected');
      sendUi('RETURN_TO_HUB');
    } else {
      haptics.trigger('hold');
      transport.sendCtrl({
        type: 'EXIT_VOTE',
        v: PROTOCOL_VERSION,
        vote: !state.hub.myExitVote,
      });
    }
  });
}

// Expose a clean debug hook for E2E testing
(window as unknown as Record<string, unknown>)['__AIRSPORTS_CONTROLLER__'] = {
  getState: () => ({ ...state }),
  forceDisconnect: () => {
    transport.simulateDrop();
  },
  reconnect: () => {
    stopAutoReconnect();
    transport.connect(
      state.signalingUrl,
      state.roomCode,
      state.playerName,
      guestId,
      state.characterId,
      state.themeColor,
    );
  },
  simulateTouchThrow: (release?: Partial<BowlReleasePayload>) => {
    const payload: BowlReleasePayload = {
      speedMps: release?.speedMps ?? 10.2,
      aimAngleRad: release?.aimAngleRad ?? 0.008,
      lateralOffsetM: release?.lateralOffsetM ?? 0.15,
      spinRpm: release?.spinRpm ?? -275,
      loft: release?.loft ?? 0,
      source: 'touch',
      clientTimestampMs: performance.now(),
    };
    transport.sendCtrl({
      type: 'BOWL_RELEASE',
      v: PROTOCOL_VERSION,
      release: payload,
    });
  },
  sendUiAction: (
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
      | 'HUB_NEXT_PAGE',
  ) => {
    transport.sendCtrl({
      type: 'UI_ACTION',
      v: PROTOCOL_VERSION,
      action,
    });
  },
  sendBriefingReady: (ready = true) => {
    transport.sendCtrl({
      type: 'BRIEFING_READY',
      v: PROTOCOL_VERSION,
      ready,
    });
  },
  sendExitVote: (vote = true) => {
    transport.sendCtrl({
      type: 'EXIT_VOTE',
      v: PROTOCOL_VERSION,
      vote,
    });
  },
  sendPointerPose: (x: number, y: number, tiltRad = 0) => {
    pointerTracker.setManualPosition(x, y, tiltRad);
    sendPointerPoseNow();
  },
  sendHubClick: (x: number, y: number) => {
    transport.sendCtrl({
      type: 'HUB_CLICK',
      v: PROTOCOL_VERSION,
      x,
      y,
    });
  },
  sendHubVote: (gameId: MinigameId) => {
    transport.sendCtrl({
      type: 'HUB_VOTE',
      v: PROTOCOL_VERSION,
      gameId,
    });
  },
  sendHostForceStart: (gameId?: MinigameId) => {
    transport.sendCtrl({
      type: 'HUB_HOST_START',
      v: PROTOCOL_VERSION,
      gameId,
    });
  },
  simulateDartThrow: (release?: Partial<DartReleasePayload>) => {
    transport.sendCtrl({
      type: 'DART_RELEASE',
      v: PROTOCOL_VERSION,
      release: {
        aimX: release?.aimX ?? 0,
        aimY: release?.aimY ?? 0,
        power: release?.power ?? 0.74,
        stability: release?.stability ?? 1.0,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateGolfPutt: (putt?: Partial<GolfPuttPayload>) => {
    transport.sendCtrl({
      type: 'GOLF_PUTT',
      v: PROTOCOL_VERSION,
      putt: {
        aimAngleRad: putt?.aimAngleRad ?? 0,
        power: putt?.power ?? 0.65,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateArrowShot: (release?: Partial<ArcheryReleasePayload>) => {
    transport.sendCtrl({
      type: 'ARCHERY_RELEASE',
      v: PROTOCOL_VERSION,
      release: {
        aimX: release?.aimX ?? 0,
        aimY: release?.aimY ?? 0,
        drawPower: release?.drawPower ?? 0.85,
        stability: release?.stability ?? 1,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateBasketballSelectRack: (rackIndex: number) => {
    transport.sendCtrl({ type: 'BASKETBALL_SELECT_RACK', v: PROTOCOL_VERSION, rackIndex });
  },
  simulateBasketballGrab: (holding: boolean) => {
    transport.sendCtrl({ type: 'BASKETBALL_GRAB', v: PROTOCOL_VERSION, holding });
  },
  simulateBasketballShot: (shot?: Partial<BasketballShotPayload>) => {
    transport.sendCtrl({
      type: 'BASKETBALL_SHOT',
      v: PROTOCOL_VERSION,
      shot: {
        aimAngleRad: shot?.aimAngleRad ?? 0,
        power: shot?.power ?? 0.72,
        arc: shot?.arc ?? 0.7,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateChambaraAction: (action?: Partial<ChambaraActionPayload>) => {
    transport.sendCtrl({
      type: 'CHAMBARA_ACTION',
      v: PROTOCOL_VERSION,
      action: {
        kind: action?.kind ?? 'slash',
        slashDir: action?.slashDir ?? 'right',
        power: action?.power ?? 0.9,
        guardAngle: action?.guardAngle,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateBaseballSwing: (swing?: Partial<BaseballSwingPayload>) => {
    transport.sendCtrl({
      type: 'BASEBALL_SWING',
      v: PROTOCOL_VERSION,
      swing: {
        power: swing?.power ?? 0.94,
        elevation: swing?.elevation ?? 0.25,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateCurlingThrow: (t?: Partial<CurlingThrowPayload>) => {
    transport.sendCtrl({
      type: 'CURLING_THROW',
      v: PROTOCOL_VERSION,
      throwPayload: {
        aimAngleRad: t?.aimAngleRad ?? 0,
        power: t?.power ?? 0.67,
        curlSpin: t?.curlSpin ?? 0,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateCurlingSweep: () => {
    transport.sendCtrl({ type: 'CURLING_SWEEP', v: PROTOCOL_VERSION, intensity: 0.95 });
  },
  simulateFrisbeeThrow: (t?: Partial<FrisbeeThrowPayload>) => {
    transport.sendCtrl({
      type: 'FRISBEE_THROW',
      v: PROTOCOL_VERSION,
      throwPayload: {
        aimAngleRad: t?.aimAngleRad ?? 0,
        power: t?.power ?? 0.62,
        tiltRad: t?.tiltRad ?? 0,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateBoxingAction: (action?: Partial<BoxingActionPayload>) => {
    transport.sendCtrl({
      type: 'BOXING_ACTION',
      v: PROTOCOL_VERSION,
      action: {
        kind: action?.kind ?? 'uppercut',
        power: action?.power ?? 0.95,
        guardActive: action?.guardActive,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulatePingPongStroke: (stroke?: Partial<PingPongStrokePayload>) => {
    transport.sendCtrl({
      type: 'PINGPONG_STROKE',
      v: PROTOCOL_VERSION,
      stroke: {
        aimX: stroke?.aimX ?? 0.3,
        power: stroke?.power ?? 0.82,
        spin: stroke?.spin ?? 0.25,
        topspin: stroke?.topspin,
        strokeSide: stroke?.strokeSide,
        powerModifier: stroke?.powerModifier,
        paddleX: stroke?.paddleX,
        handedness: stroke?.handedness ?? state.handedness,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulatePingPongPose: (pose: { paddleX: number; paddleYaw?: number; paddlePitch?: number; paddleRoll?: number; powerHeld?: boolean }) => {
    emitAimPose(pose.paddleX, pose.paddleYaw ?? 0, 0, pose.powerHeld ? 1 : 0, pose.paddleX * (state.handedness === 'right' ? 1 : -1) >= -0.02 ? 1 : -1, pose.powerHeld ? 'downswing' : 'aiming', pose.paddlePitch ?? 0, pose.paddleRoll ?? 0);
  },
  setPingPongHandedness: (h: PingPongHandedness) => {
    state.handedness = h;
    pingpongEngine.setHandedness(h);
    transport.sendCtrl({ type: 'PINGPONG_HANDEDNESS', v: PROTOCOL_VERSION, handedness: h });
  },
  simulateShuffleboardSlide: (s?: Partial<ShuffleboardSlidePayload>) => {
    transport.sendCtrl({
      type: 'SHUFFLEBOARD_SLIDE',
      v: PROTOCOL_VERSION,
      slide: {
        aimAngleRad: s?.aimAngleRad ?? 0,
        power: s?.power ?? 0.69,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateAirHockeyPose: (normX: number, normY: number) => {
    emitAimPose(normX, 0, normY, 0, 0, 'aiming', 0, 0);
  },
  simulateTennisSelectSlot: (slotIndex: 0 | 1 | 2 | 3) => {
    transport.sendCtrl({ type: 'TENNIS_SELECT_SLOT', v: PROTOCOL_VERSION, slotIndex });
  },
  simulateTennisStartMatch: () => {
    transport.sendCtrl({ type: 'TENNIS_START_MATCH', v: PROTOCOL_VERSION });
  },
  simulateTennisSwing: (swing?: Partial<TennisSwingPayload>) => {
    transport.sendCtrl({
      type: 'TENNIS_SWING',
      v: PROTOCOL_VERSION,
      swing: {
        aimX: swing?.aimX ?? 0.15,
        power: swing?.power ?? 0.72,
        shotType: swing?.shotType ?? 'forehand',
        spin: swing?.spin ?? 0.1,
        source: 'touch',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateClayAim: (aimX: number, aimY: number) => {
    clayEngine.setManualAim(aimX, aimY);
    transport.sendImu({
      type: 'IMU_AIM_POSE',
      v: PROTOCOL_VERSION,
      seq: ++imuSeq,
      t: performance.now(),
      phase: 'aiming',
      lateralOffset: aimX,
      aimYaw: 0,
      aimY,
      pitch: 0,
      roll: 0,
      swingProgress: 0,
      spinHint: 0,
    });
  },
  simulateClayShot: (shot?: Partial<ClayShotPayload>) => {
    const cur = clayEngine.getAim();
    transport.sendCtrl({
      type: 'CLAY_SHOT',
      v: PROTOCOL_VERSION,
      shot: {
        aimX: shot?.aimX ?? cur.normX,
        aimY: shot?.aimY ?? cur.normY,
        source: shot?.source ?? 'keyboard',
        clientTimestampMs: performance.now(),
      },
    });
  },
  simulateCornholeToss: (toss?: Partial<CornholeTossPayload>) => {
    const base = cornholeEngine.createTouchToss(toss?.power ?? 0.62, toss?.aimAngleRad ?? 0, toss?.lateralOffset ?? 0, toss?.loft ?? 0.62);
    transport.sendCtrl({ type: 'CORNHOLE_TOSS', v: PROTOCOL_VERSION, toss: { ...base, ...toss } });
  },
  setDogfightControl: (roll: number, pitch: number, firing: boolean) => {
    dogfightEngine.setManualInput(roll, pitch, firing);
    emitAimPose(roll, 0, pitch, 0, firing ? 1 : 0);
    transport.sendCtrl({ type: 'DOGFIGHT_FIRE', v: PROTOCOL_VERSION, firing });
  },
  simulateChefFlip: (flip?: Partial<ChefFlipActionPayload>, tiltX = 0, tiltY = 0) => {
    chefflipEngine.setManualTilt(tiltX, tiltY);
    emitAimPose(tiltX, 0, tiltY);
    const base = chefflipEngine.createTouchFlip(flip?.power ?? 0.68, flip?.spinBoost ?? 1);
    transport.sendCtrl({ type: 'CHEFFLIP_FLIP', v: PROTOCOL_VERSION, flip: { ...base, ...flip } });
  },
  getCharPreviewState: () => charPreview?.getState() ?? null,
};

render();
