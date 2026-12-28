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
  type ClayShotPayload,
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
  ClayShootingEngine,
  CurlingSlideEngine,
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
const pointerTracker = new PointerTracker();
const wakeLock = new WakeLockService();
let charPreview: CharacterPreview3D | null = null;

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
        const nameInput = document.getElementById('name-input') as HTMLInputElement | null;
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
  const pad = document.getElementById('hold-pad');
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowD,
          phase: dout.phase,
          lateralOffset: 0,
          aimYaw: dout.normX,
          aimY: dout.normY,
          pitch: 0,
          roll: 0,
          swingProgress: dout.powerPreview,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowG,
          phase: gout.phase,
          lateralOffset: 0,
          aimYaw: gout.aimAngleRad,
          pitch: 0,
          roll: 0,
          swingProgress: gout.powerPreview,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowA,
          phase: aout.phase,
          lateralOffset: 0,
          aimYaw: aout.normX,
          aimY: aout.normY,
          pitch: 0,
          roll: 0,
          swingProgress: aout.drawPower,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowB,
          phase: bout.phase,
          lateralOffset: 0,
          aimYaw: bout.aimAngleRad,
          pitch: 0,
          roll: 0,
          swingProgress: bout.powerPreview,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowC,
          phase: cout.phase,
          lateralOffset: 0,
          aimYaw: cout.swordYawRad,
          pitch: cout.swordPitchRad,
          roll: cout.swordRollRad,
          swingProgress: 0,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowCur,
          phase: co.phase,
          lateralOffset: 0,
          aimYaw: co.aimAngleRad,
          pitch: 0,
          roll: 0,
          swingProgress: co.powerPreview,
          spinHint: co.curlSpin,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowF,
          phase: fo.phase,
          lateralOffset: 0,
          aimYaw: fo.aimAngleRad,
          pitch: 0,
          roll: fo.tiltRad,
          swingProgress: fo.powerPreview,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowP,
          phase: ppo.phase,
          lateralOffset: ppo.paddleX,
          aimYaw: ppo.paddleYaw,
          pitch: ppo.paddlePitch,
          roll: ppo.paddleRoll,
          swingProgress: ppo.powerHeld ? 1 : 0,
          spinHint: ppo.strokeSide === 'backhand' ? -1 : 1,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowSh,
          phase: so.phase,
          lateralOffset: 0,
          aimYaw: so.aimAngleRad,
          pitch: 0,
          roll: 0,
          swingProgress: so.powerPreview,
          spinHint: 0,
        });
      }
      updateDynamicHud();
      return;
    }

    if (state.hub.activeGameId === 'airhockey') {
      const ao = airhockeyEngine.processRawSample(sample);
      const nowAh = performance.now();
      if (nowAh - lastImuSendMs >= 24 && state.canThrow) {
        lastImuSendMs = nowAh;
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowAh,
          phase: 'aiming',
          lateralOffset: ao.normX,
          aimYaw: 0,
          aimY: ao.normY,
          pitch: 0,
          roll: 0,
          swingProgress: 0,
          spinHint: 0,
        });
      }
      return;
    }

    if (state.hub.activeGameId === 'tennis') {
      if (state.turnPhase === 'picking') return;
      const to = tennisEngine.processRawSample({ ...sample, holdButton: state.holding });
      const nowTn = performance.now();
      if (nowTn - lastImuSendMs >= 28 && state.canThrow) {
        lastImuSendMs = nowTn;
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowTn,
          phase: to.phase,
          lateralOffset: to.moveX,
          aimYaw: 0,
          pitch: 0,
          roll: 0,
          swingProgress: state.holding ? 1 : 0,
          spinHint: 0,
        });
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
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: nowCs,
          phase: 'aiming',
          lateralOffset: co.normX,
          aimYaw: 0,
          aimY: co.normY,
          pitch: 0,
          roll: 0,
          swingProgress: 0,
          spinHint: 0,
        });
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

  const charLabel = document.getElementById('selected-char-label');
  if (charLabel) {
    const c = getCharacterById(state.characterId);
    charLabel.textContent = c.name;
  }

  const colorLabel = document.getElementById('selected-color-label');
  if (colorLabel) {
    const t = getThemeColorById(state.themeColor);
    colorLabel.textContent = t.name;
    colorLabel.style.color = t.hex;
    charPreview?.setThemeHex(t.hex);
  }
  if (charPreview && charPreview.getState().characterId !== state.characterId) {
    charPreview.setCharacter(state.characterId, false);
  }

  const rejoinHost = document.getElementById('rejoin-banner-host');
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
  const dot = document.getElementById('hub-cursor-dot');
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

  const badge = document.getElementById('transport-badge');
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
    const banner = document.getElementById('hub-banner');
    const big = document.getElementById('hub-status-big');
    const sub = document.getElementById('hub-status-sub');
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
    const hostLaunchBtn = document.getElementById('host-launch-btn');
    if (hostLaunchBtn) {
      const target = getMinigameById(getHostLaunchTargetGame());
      hostLaunchBtn.innerHTML = `<span>👑 HOST LAUNCH: ${escapeHtml(target.name.toUpperCase())}</span><small>Override votes &amp; start immediately</small>`;
    }
    updatePointerCursorDom();
    return;
  }

  if (state.hub.mode === 'briefing') {
    const rBtn = document.getElementById('briefing-ready-btn');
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

    const statusEl = document.getElementById('pg-status');
    if (statusEl) {
      statusEl.textContent = isTie
        ? `⚖️ Tie (${playCount}–${menuCount})! Flip a vote or Host decides`
        : total === 1
          ? 'Match Complete — Play Again or Main Menu?'
          : `Votes: ${voted}/${total} • Majority wins once all vote`;
    }

    const playBtn = document.getElementById('pg-play-btn');
    const menuBtn = document.getElementById('pg-menu-btn');
    const playCnt = document.getElementById('pg-play-count');
    const menuCnt = document.getElementById('pg-menu-count');
    const playSub = document.getElementById('pg-play-sub');
    const menuSub = document.getElementById('pg-menu-sub');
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
    const hostRow = document.getElementById('pg-host-row');
    if (hostRow) {
      hostRow.style.display = state.hub.isHost && total > 1 ? 'grid' : 'none';
    }
    return;
  }

  if (state.hub.activeGameId === 'golf') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `H${state.frame}/5`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `Putt ${state.roll || 1}`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const aimDot = document.getElementById('aim-dot');
    if (aimDot) {
      aimDot.style.left = `${50 + clamp(state.aimYaw / 0.9, -1, 1) * 44}%`;
    }
    const pFill = document.getElementById('swing-fill');
    if (pFill) {
      pFill.style.width = `${Math.round(state.swingProgress * 100)}%`;
    }
    const pad = document.getElementById('golf-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (pad && padBig && padHint) {
      const waitingOther = Boolean(
        state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId,
      );
      pad.classList.toggle('active', state.holding);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'ROUND COMPLETE!';
        padHint.textContent = `Total Strokes: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        pad.style.opacity = '0.62';
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`;
        padHint.textContent = 'Watch the green — your putt is next!';
      } else if (state.holding) {
        pad.style.opacity = '1';
        padBig.textContent = 'AIM LOCKED • PUTT!';
        padHint.textContent = 'Swing forward smoothly & lift thumb to putt!';
      } else {
        pad.style.opacity = '1';
        padBig.textContent = state.inputMode === 'imu' ? 'HOLD & PUTT SWING' : 'HOLD & RELEASE TO PUTT';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Tilt/turn to aim • Hold & swing gently like a putter!'
            : 'Drag left/right to aim • Pull back & lift to putt!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'archery') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `R${state.frame}/4`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `Arrow ${state.roll || 1}/3`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const dot = document.getElementById('arch-cursor-dot');
    if (dot) {
      const aim = archeryEngine.getAim();
      dot.style.left = `${(0.5 + aim.normX * 0.44) * 100}%`;
      dot.style.top = `${(0.5 - aim.normY * 0.44) * 100}%`;
    }
    const pFill = document.getElementById('swing-fill');
    if (pFill) pFill.style.width = `${Math.round(state.swingProgress * 100)}%`;
    const pad = document.getElementById('archery-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (pad && padBig && padHint) {
      const waitingOther = Boolean(
        state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId,
      );
      pad.classList.toggle('active', state.holding);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'TOURNAMENT DONE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        pad.style.opacity = '0.62';
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`;
        padHint.textContent = 'Watch the orchard — your arrows are next!';
      } else if (state.holding) {
        pad.style.opacity = '1';
        padBig.textContent = `DRAWING ${Math.round(state.swingProgress * 100)}%`;
        padHint.textContent = 'Keep steady & release to loose arrow!';
      } else {
        pad.style.opacity = '1';
        padBig.textContent = 'HOLD TO DRAW BOW';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Aim at rings • Hold to draw • Release to loose!'
            : 'Drag to aim • Hold ~1s to draw & lift to shoot!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'clayshooting') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `R${state.frame || 1}/3`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `${state.roll} shell${state.roll === 1 ? '' : 's'}`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'airhockey') {
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = `${state.totalScore}/7`;
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const isBr = state.callout.includes('TOURNAMENT BRACKET');
      const isSpec = !state.canThrow && state.turnPhase !== 'game_over' && state.turnPhase !== 'resetting';
      if (isBr) {
        padBig.textContent = '🏆 BRACKET ON TV!';
        padHint.textContent = state.hub.isHost ? 'Tap to start match!' : 'Watching bracket...';
      } else if (isSpec) {
        padBig.textContent = '🏒 WATCHING';
        padHint.textContent = state.activePlayerName || 'Next match soon!';
      } else {
        padBig.textContent = '🏒 MOVE MALLET';
        padHint.textContent = state.inputMode === 'imu' ? 'Tilt wrist to glide & strike!' : 'Drag finger to smash the puck!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'tennis') {
    if (state.turnPhase === 'picking') {
      updatePointerCursorDom();
      return;
    }
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = `${state.totalScore}/2`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `x${state.frame}`;
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'shuffleboard') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `Rd ${state.frame || 1}/2`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `${state.roll} left`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const pad = document.getElementById('shuffle-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const waitingOther = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
      if (pad) pad.style.opacity = waitingOther ? '0.62' : '1';
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'DECK DONE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S SLIDE`;
        padHint.textContent = 'Watch the deck — your puck is next!';
      } else {
        padBig.textContent = '🪙 SLIDE PUCK!';
        padHint.textContent = 'Drag to aim & set glide weight, lift to slide!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'pingpong') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `x${state.frame}`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = `${state.totalScore}/11`;
    const pad = document.getElementById('pingpong-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const isBracketWait = state.callout.includes('TOURNAMENT BRACKET');
      const isSpectating = !state.canThrow && state.turnPhase !== 'game_over' && state.turnPhase !== 'resetting';
      if (pad) pad.style.opacity = isSpectating || isBracketWait ? '0.68' : '1';
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'MATCH DONE!';
        padHint.textContent = 'Tap to Rematch!';
      } else if (isBracketWait) {
        padBig.textContent = '🏆 BRACKET ON TV!';
        padHint.textContent = state.hub.isHost ? 'Tap here to start match now!' : 'Watching tournament bracket...';
      } else if (isSpectating) {
        padBig.textContent = '🏟️ WATCHING MATCH';
        padHint.textContent = `${state.activePlayerName || 'Match'} • Your turn next!`;
      } else {
        padBig.textContent =
          state.inputMode === 'imu'
            ? state.holding
              ? '🔥 POWER READY — SWING!'
              : '🏓 MOVE & SWING!'
            : state.ppPowerMode
              ? '🔥 POWER DRAG & SWIPE!'
              : '🏓 DRAG & SWIPE!';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Hold pad while swinging for Spin / Smash!'
            : 'Drag to move paddle • Swipe to hit!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'boxing') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `${state.frame || 45}s`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = `${state.totalScore}%`;
    const pad = document.getElementById('boxing-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const isBracketWait = state.callout.includes('TOURNAMENT BRACKET');
      const isSpectating = !state.canThrow && state.turnPhase !== 'game_over' && state.turnPhase !== 'resetting';
      if (pad) pad.style.opacity = isSpectating || isBracketWait ? '0.68' : '1';
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'BOUT COMPLETE!';
        padHint.textContent = 'Tap to Rematch!';
      } else if (isBracketWait) {
        padBig.textContent = '🏆 BRACKET ON TV!';
        padHint.textContent = state.hub.isHost ? 'Tap here to start bout now!' : 'Watching tournament bracket...';
      } else if (isSpectating) {
        padBig.textContent = '🏟️ WATCHING BOUT';
        padHint.textContent = `${state.activePlayerName || 'Bout'} • Your turn next!`;
      } else if (state.holding) {
        padBig.textContent = '🛡️ GUARD UP!';
        padHint.textContent = 'Blocking incoming hooks!';
      } else {
        padBig.textContent = state.inputMode === 'imu' ? '🥊 PUNCH & WEAVE!' : '🥊 TAP / SWIPE TO PUNCH!';
        padHint.textContent = 'Tap = Jab • Swipe L/R = Hook • Swipe UP = Uppercut!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'frisbee') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `Hole ${state.frame || 1}/4`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const waitingOther = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'COVE COMPLETE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S THROW`;
        padHint.textContent = 'Watch the disc glide!';
      } else {
        padBig.textContent = '🥏 FLICK TO GLIDE!';
        padHint.textContent = 'Drag left/right to aim & set distance, lift to throw!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'curling') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `End ${state.frame || 1}/2`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `${state.roll} left`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const waitingOther = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'MATCH COMPLETE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S STONE`;
        padHint.textContent = 'Watch the ice sheet!';
      } else if (state.turnPhase === 'rolling') {
        padBig.textContent = '🧹 TAP / SHAKE TO SWEEP!';
        padHint.textContent = 'Scrub fast to melt ice and carry stone further!';
      } else {
        padBig.textContent = '🥌 SLIDE STONE!';
        padHint.textContent = 'Drag to aim & set power, then lift to release!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'baseball') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `${state.frame || 1}/5`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (padBig && padHint) {
      const waitingOther = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'DERBY DONE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()} AT BAT`;
        padHint.textContent = 'Watch the stadium — you are on deck!';
      } else {
        padBig.textContent = state.roll === 2 ? '🔥 GOLDEN BALL! SWING!' : '⚾ SWING BAT!';
        padHint.textContent = state.inputMode === 'imu' ? 'Swing phone like a bat when the ring turns GREEN!' : 'Tap or Swipe when the ring turns GREEN!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'chambara') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `Rd ${state.frame || 1}`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = `${state.totalScore}/2`;
    const bladeBar = document.getElementById('ch-sword-dot');
    if (bladeBar) {
      const sp = chambaraEngine.getSwordPose();
      const rotDeg =
        activeTouchGuardAngle === 'horizontal'
          ? 90
          : activeTouchGuardAngle === 'vertical'
            ? 0
            : Math.round(sp.rollRad * 57);
      bladeBar.style.left = `${50 + clamp(state.aimYaw / 1.2, -1, 1) * 42}%`;
      bladeBar.style.top = `${50 - clamp(sp.pitchRad / 1.1, -1, 1) * 32}%`;
      bladeBar.style.transform = `translate(-50%, -50%) rotate(${rotDeg}deg)`;
      if (state.holding) {
        bladeBar.style.background = '#fbbf24';
        bladeBar.style.width = '14px';
        bladeBar.style.boxShadow = '0 0 18px #fde047';
      } else {
        bladeBar.style.background = 'var(--accent)';
        bladeBar.style.width = '10px';
        bladeBar.style.boxShadow = '0 0 12px var(--accent)';
      }
    }
    const pad = document.getElementById('chambara-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (pad && padBig && padHint) {
      const isBracketWait = state.callout.includes('TOURNAMENT BRACKET');
      const isSpectating = !state.canThrow && state.turnPhase !== 'game_over' && state.turnPhase !== 'resetting';
      pad.classList.toggle('active', state.holding);
      pad.style.opacity = isSpectating || isBracketWait ? '0.68' : '1';
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'DUEL COMPLETE!';
        padHint.textContent = 'Tap to Rematch!';
      } else if (isBracketWait) {
        padBig.textContent = '🏆 BRACKET ON TV!';
        padHint.textContent = state.hub.isHost ? 'Tap here to start match now!' : 'Watching tournament bracket...';
      } else if (isSpectating) {
        padBig.textContent = '🏟️ WATCHING MATCH';
        padHint.textContent = `${state.activePlayerName || 'Duel'} • Your turn next!`;
      } else if (state.holding) {
        padBig.textContent = '🛡️ GUARD ACTIVE!';
        padHint.textContent = 'Rotate wrist to align shield • Release to slash!';
      } else {
        padBig.textContent = state.inputMode === 'imu' ? 'POINT TIP & SLASH!' : 'SWIPE ANY ANGLE TO SLASH!';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Slash FORWARD to strike • Hold pad to Guard!'
            : 'Swipe Left/Right/Up/Down/Diag • Hold Guard below!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'basketball') {
    if (state.turnPhase === 'picking') {
      updatePointerCursorDom();
      const calloutEl = document.getElementById('callout-text');
      if (calloutEl) calloutEl.textContent = 'Point at a rolling cart on TV & place your Money Rack!';
      return;
    }
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `Spot ${state.frame}/5`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = state.isMoneyBall ? '💰 Money' : `Ball ${state.roll || 1}/3`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const pad = document.getElementById('bball-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (pad && padBig && padHint) {
      const waitingOther = Boolean(
        state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId,
      );
      pad.classList.toggle('active', state.holding);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'SHOOTOUT DONE!';
        padHint.textContent = `Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        pad.style.opacity = '0.62';
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`;
        padHint.textContent = 'Watch the court — your shots are next!';
      } else if (state.holding) {
        pad.style.opacity = '1';
        padBig.textContent = state.isMoneyBall ? '💰 SWING & RELEASE (+2)!' : 'SWING UP & RELEASE!';
        padHint.textContent = 'Live swing sets direction & power!';
      } else {
        pad.style.opacity = '1';
        padBig.textContent = state.isMoneyBall ? '💰 HOLD TO GRAB GOLDEN BALL' : 'HOLD TO GRAB BALL';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Hold to pick up ball • Swing toward hoop & release!'
            : 'Hold to grab • Swipe upward toward hoop & lift!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  if (state.hub.activeGameId === 'darts') {
    const fVal = document.getElementById('stat-frame');
    if (fVal) fVal.textContent = `${state.frame}/5`;
    const rVal = document.getElementById('stat-roll');
    if (rVal) rVal.textContent = `Dart ${state.roll || 1}/3`;
    const sVal = document.getElementById('stat-score');
    if (sVal) sVal.textContent = String(state.totalScore);
    const dot = document.getElementById('dart-cursor-dot');
    if (dot) {
      const aim = dartEngine.getAim();
      dot.style.left = `${(0.5 + aim.normX * 0.44) * 100}%`;
      dot.style.top = `${(0.5 - aim.normY * 0.44) * 100}%`;
    }
    const pad = document.getElementById('dart-pad');
    const padBig = document.getElementById('pad-big');
    const padHint = document.getElementById('pad-hint');
    if (pad && padBig && padHint) {
      const waitingOther = Boolean(
        state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId,
      );
      pad.classList.toggle('active', state.holding);
      if (state.turnPhase === 'game_over') {
        padBig.textContent = 'DARTS COMPLETE!';
        padHint.textContent = `Final Score: ${state.totalScore} • Tap to Play Again`;
      } else if (waitingOther) {
        pad.style.opacity = '0.62';
        padBig.textContent = `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`;
        padHint.textContent = 'Watch the board — your darts are next!';
      } else if (state.holding) {
        pad.style.opacity = '1';
        padBig.textContent = 'AIM LOCKED • FLICK!';
        padHint.textContent = 'Flick forward toward the board & release!';
      } else {
        pad.style.opacity = '1';
        padBig.textContent = state.inputMode === 'imu' ? 'HOLD & FLICK DART' : 'DRAG & TAP TO THROW';
        padHint.textContent =
          state.inputMode === 'imu'
            ? 'Point to aim crosshair • Hold & flick to throw!'
            : 'Drag thumb to aim • Tap / lift to throw dart!';
      }
    }
    const calloutEl = document.getElementById('callout-text');
    if (calloutEl) calloutEl.textContent = state.callout;
    return;
  }

  const fVal = document.getElementById('stat-frame');
  if (fVal) fVal.textContent = `${state.frame}/10`;
  const rVal = document.getElementById('stat-roll');
  if (rVal) rVal.textContent = `Roll ${state.roll || '-'}`;
  const sVal = document.getElementById('stat-score');
  if (sVal) sVal.textContent = String(state.totalScore);

  const swingBar = document.getElementById('swing-fill');
  if (swingBar) {
    const pct = state.calibrated
      ? Math.round(state.swingProgress * 100)
      : Math.round(state.calProgress * 100);
    swingBar.style.width = `${pct}%`;
  }

  const aimDot = document.getElementById('aim-dot');
  if (aimDot) {
    const pct = 50 + clamp(state.aimYaw / 0.25, -1, 1) * 44;
    aimDot.style.left = `${pct}%`;
  }

  const spinDot = document.getElementById('spin-dot');
  if (spinDot) {
    const pct = 50 + clamp(state.spinHint, -1, 1) * 44;
    spinDot.style.left = `${pct}%`;
  }

  const calloutEl = document.getElementById('callout-text');
  if (calloutEl) calloutEl.textContent = state.callout;

  const imuDebug = document.getElementById('imu-debug');
  if (imuDebug) {
    if (latestOrientationDeg) {
      imuDebug.textContent = `ORI α:${Math.round(latestOrientationDeg.alpha)}° β:${Math.round(latestOrientationDeg.beta)}° γ:${Math.round(latestOrientationDeg.gamma)}°`;
    } else {
      imuDebug.textContent = `α:${state.rawGyro.alpha} β:${state.rawGyro.beta} γ:${state.rawGyro.gamma} °/s`;
    }
  }

  const pad = document.getElementById('hold-pad');
  const padBig = document.getElementById('pad-big');
  const padHint = document.getElementById('pad-hint');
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
  const root = document.getElementById('app');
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

    const roomInput = document.getElementById('room-input') as HTMLInputElement;
    const nameInput = document.getElementById('name-input') as HTMLInputElement;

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

    const previewCanvas = document.getElementById('char-preview-canvas') as HTMLCanvasElement | null;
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

    document.getElementById('char-prev-btn')?.addEventListener('click', () => stepChar(-1));
    document.getElementById('char-next-btn')?.addEventListener('click', () => stepChar(1));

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

    document.getElementById('connect-motion-btn')?.addEventListener('click', () => {
      void doConnect('imu');
    });
    document.getElementById('connect-touch-btn')?.addEventListener('click', () => {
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
    document.getElementById('open-hub-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      transport.sendCtrl({
        type: 'UI_ACTION',
        v: PROTOCOL_VERSION,
        action: 'OPEN_HUB',
      });
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.mode === 'briefing') {
    const gid = state.hub.activeGameId ?? 'bowling';
    const g = getMinigameById(gid);
    const stepsByGame: Record<MinigameId, [string, string, string]> = {
      bowling: [
        '1️⃣ Point phone at pins to <strong>Aim</strong>',
        '2️⃣ Press &amp; hold pad to <strong>Lock Direction</strong>',
        '3️⃣ <strong>Swing arm</strong> forward &amp; release thumb',
      ],
      chambara: [
        '1️⃣ <strong>Point phone tip</strong> to aim your 3D katana &amp; swing any angle',
        '2️⃣ <strong>Hold pad</strong> to Guard &amp; Parry (1.0s off-balance!)',
        '3️⃣ <strong>Ring-Out</strong> rival as rings shrink • 3–4P = BO3 Tournament!',
      ],
      darts: [
        '1️⃣ Point phone (or drag) to <strong>Aim Crosshair</strong>',
        '2️⃣ Press &amp; hold pad to <strong>Lock Aim</strong>',
        '3️⃣ <strong>Flick wrist</strong> forward &amp; release!',
      ],
      golf: [
        '1️⃣ Aim your <strong>Putt Line</strong> toward the cup',
        '2️⃣ Hold pad to <strong>Lock Direction</strong>',
        '3️⃣ Pendulum swing gently &amp; release to <strong>Putt!</strong>',
      ],
      archery: [
        '1️⃣ Check <strong>Wind</strong> &amp; aim at the Gold 10 ring',
        '2️⃣ Hold pad (~1s) to <strong>Draw Bowstring</strong>',
        '3️⃣ Lift thumb steady to <strong>Loose Arrow!</strong>',
      ],
      basketball: [
        '1️⃣ Point gloved hand to place your <strong>Money Rack!</strong>',
        '2️⃣ Hold pad to <strong>Grab Ball</strong> from the cart',
        '3️⃣ Swing upward &amp; release — live motion steers the shot!',
      ],
      baseball: [
        '1️⃣ Watch the pitcher &amp; <strong>Home Plate Ring</strong>',
        '2️⃣ Wait for the ring to glow <strong>BRIGHT GREEN</strong>',
        '3️⃣ Swing phone (or tap) to crush a <strong>Home Run!</strong>',
      ],
      curling: [
        '1️⃣ Aim &amp; add <strong>Curl Spin</strong> toward the Button',
        '2️⃣ Slide forward &amp; release the <strong>Granite Stone</strong>',
        '3️⃣ Shake phone (or tap) to <strong>Sweep Ice!</strong>',
      ],
      frisbee: [
        '1️⃣ Check <strong>Sea Breeze</strong> &amp; aim at the sandbar',
        '2️⃣ Tilt wrist to <strong>Bank Curve</strong> your glide',
        '3️⃣ Flick &amp; release into the <strong>100pt Bullseye!</strong>',
      ],
      boxing: [
        '1️⃣ Punch / swipe for <strong>Jabs, Hooks &amp; Uppercuts</strong>',
        '2️⃣ Hold Guard to block • Tap <strong>Weave</strong> to slip',
        '3️⃣ Land <strong>Counter Smashes</strong> &amp; 2 KDs for TKO!',
      ],
      pingpong: [
        '1️⃣ Pick <strong>Right / Left Hand</strong> &amp; move paddle freely',
        '2️⃣ Watch the ball&apos;s <strong>Green Return Halo</strong>',
        '3️⃣ <strong>Hold + Swing</strong> on perfect timing for Spin/Smash!',
      ],
      shuffleboard: [
        '1️⃣ Aim straight down the <strong>Maple Cruise Deck</strong>',
        '2️⃣ Set slide weight &amp; release your <strong>Puck</strong>',
        '3️⃣ Score 10 or the <strong>15pt Gold Hanger</strong> lip!',
      ],
      tennis: [
        '1️⃣ Point at a grey box to pick <strong>Team &amp; Side</strong>',
        '2️⃣ AI Bots fill empty slots (max 4 humans)',
        '3️⃣ Swipe/swing forehand, backhand, lob &amp; smash!',
      ],
      airhockey: [
        '1️⃣ Glide phone or drag pad to <strong>Steer Mallet</strong>',
        '2️⃣ Defend your neon goal &amp; counter fast',
        '3️⃣ First to 7 wins (3–4P = Bracket)!',
      ],
      clayshooting: [
        '1️⃣ Point phone / drag to <strong>Aim Reticle</strong>',
        '2️⃣ Steady pinpoint aim — <strong>zero shot spread!</strong>',
        '3️⃣ Tap to <strong>Fire!</strong> (2 shells per pull)',
      ],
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
    document.getElementById('briefing-ready-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({
        type: 'BRIEFING_READY',
        v: PROTOCOL_VERSION,
        ready: !state.hub.myBriefingReady,
      });
    });
    document.getElementById('briefing-start-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      transport.sendCtrl({
        type: 'UI_ACTION',
        v: PROTOCOL_VERSION,
        action: 'START_FROM_BRIEFING',
      });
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

    document.getElementById('hub-prev-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'HUB_PREV_PAGE' });
    });
    document.getElementById('hub-next-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'HUB_NEXT_PAGE' });
    });
    document.getElementById('hub-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      pointerTracker.recenter();
      sendPointerPoseNow();
    });
    document.getElementById('hub-mode-btn')?.addEventListener('click', async () => {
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
    document.getElementById('host-launch-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('connected');
      transport.sendCtrl({
        type: 'HUB_HOST_START',
        v: PROTOCOL_VERSION,
        gameId: getHostLaunchTargetGame(),
      });
    });

    const pPad = document.getElementById('pointer-pad');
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
    document.getElementById('pg-play-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'POSTGAME_VOTE', v: PROTOCOL_VERSION, choice: 'play_again' });
    });
    document.getElementById('pg-menu-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      transport.sendCtrl({ type: 'POSTGAME_VOTE', v: PROTOCOL_VERSION, choice: 'main_menu' });
    });
    document.getElementById('pg-host-play')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({ type: 'POSTGAME_HOST_OVERRIDE', v: PROTOCOL_VERSION, choice: 'play_again' });
    });
    document.getElementById('pg-host-menu')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      transport.sendCtrl({ type: 'POSTGAME_HOST_OVERRIDE', v: PROTOCOL_VERSION, choice: 'main_menu' });
    });
    updateDynamicHud();
    return;
  }

  if (state.hub.activeGameId === 'darts') {
    const aim = dartEngine.getAim();
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">${state.frame}/5</div></div>
          <div class="stat"><div class="k">Dart</div><div id="stat-roll" class="v">Dart ${state.roll}/3</div></div>
          <div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="dart-pad" class="pointer-pad" role="button" aria-label="Darts Aim & Throw Pad">
          <div style="position:relative;width:136px;height:136px;border-radius:999px;border:3px solid rgba(251,191,36,0.55);background:radial-gradient(circle,#dc2626 0 12%,#16a34a 12% 24%,#1e293b 24% 62%,#dc2626 62% 72%,#0f172a 72%);margin-bottom:10px;pointer-events:none;">
            <div id="dart-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + aim.normX * 0.44) * 100}%;top:${(0.5 - aim.normY * 0.44) * 100}%;width:18px;height:18px;"></div>
          </div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">${state.inputMode === 'imu' ? 'HOLD &amp; FLICK DART' : 'DRAG &amp; TAP TO THROW'}</div>
          <div id="pad-hint" class="pad-hint">Point to aim crosshair • Hold &amp; flick to throw!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr;">
          <button id="dart-center-btn" class="btn secondary small">Center Aim</button>
          <button id="dart-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch Pad' : 'IMU Flick'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('dart-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      dartEngine.recenter();
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' });
      updateDynamicHud();
    });
    document.getElementById('dart-mode-btn')?.addEventListener('click', async () => {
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
          dartEngine.recenter();
        }
      }
      render();
    });
    const dPad = document.getElementById('dart-pad');
    if (dPad) {
      let dragging = false;
      dPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
          transport.sendImu({
            type: 'IMU_AIM_POSE',
            v: PROTOCOL_VERSION,
            seq: ++imuSeq,
            t: performance.now(),
            phase: 'aiming',
            lateralOffset: 0,
            aimYaw: nx,
            aimY: ny,
            pitch: 0,
            roll: 0,
            swingProgress: 0,
            spinHint: 0,
          });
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
          transport.sendImu({
            type: 'IMU_AIM_POSE',
            v: PROTOCOL_VERSION,
            seq: ++imuSeq,
            t: now,
            phase: 'aiming',
            lateralOffset: 0,
            aimYaw: nx,
            aimY: ny,
            pitch: 0,
            roll: 0,
            swingProgress: 0,
            spinHint: 0,
          });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Hole</div><div id="stat-frame" class="v">H${state.frame}/5</div></div>
          <div class="stat"><div class="k">Stroke</div><div id="stat-roll" class="v">Putt ${state.roll}</div></div>
          <div class="stat"><div class="k">Total</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div class="meters">
          <div class="meter-row">
            <span>AIM</span>
            <div class="bar"><div id="aim-dot" class="aim-dot" style="left:50%"></div></div>
          </div>
          <div class="meter-row">
            <span>POWER</span>
            <div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div>
          </div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="golf-pad" class="pointer-pad" role="button" aria-label="Mini-Golf Putt Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">⛳</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">${state.inputMode === 'imu' ? 'HOLD &amp; PUTT SWING' : 'HOLD &amp; RELEASE TO PUTT'}</div>
          <div id="pad-hint" class="pad-hint">Drag left/right to aim • Pull back &amp; lift to putt!</div>
        </div>
        <div class="nudge-row">
          <button id="golf-left-btn" class="btn secondary small">&#9664; Aim L</button>
          <button id="golf-center-btn" class="btn secondary small">Center</button>
          <button id="golf-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
          <button id="golf-right-btn" class="btn secondary small">Aim R &#9654;</button>
        </div>
      </div>
    `;
    bindExitButton();
    const sendGolfAim = () => {
      transport.sendImu({
        type: 'IMU_AIM_POSE',
        v: PROTOCOL_VERSION,
        seq: ++imuSeq,
        t: performance.now(),
        phase: state.holding ? 'downswing' : 'aiming',
        lateralOffset: 0,
        aimYaw: golfEngine.getAimAngle(),
        pitch: 0,
        roll: 0,
        swingProgress: state.swingProgress,
        spinHint: 0,
      });
    };
    document.getElementById('golf-left-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      state.aimYaw = golfEngine.nudgeAim(0.14);
      sendGolfAim();
      updateDynamicHud();
    });
    document.getElementById('golf-right-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('hold');
      state.aimYaw = golfEngine.nudgeAim(-0.14);
      sendGolfAim();
      updateDynamicHud();
    });
    document.getElementById('golf-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      golfEngine.recenter(0);
      state.aimYaw = 0;
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' });
      updateDynamicHud();
    });
    document.getElementById('golf-mode-btn')?.addEventListener('click', async () => {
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
          golfEngine.recenter(0);
        }
      }
      render();
    });
    const gPad = document.getElementById('golf-pad');
    if (gPad) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startAim = 0;
      gPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">R${state.frame}/4</div></div>
          <div class="stat"><div class="k">Arrow</div><div id="stat-roll" class="v">Arrow ${state.roll}/3</div></div>
          <div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div class="meters">
          <div class="meter-row">
            <span>DRAW</span>
            <div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div>
          </div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="archery-pad" class="pointer-pad" role="button" aria-label="Archery Draw Pad">
          <div style="position:relative;width:136px;height:136px;border-radius:999px;background:radial-gradient(circle,#facc15 0 20%,#dc2626 20% 40%,#0284c7 40% 60%,#1e293b 60% 80%,#f8fafc 80%);margin-bottom:10px;pointer-events:none;border:2px solid rgba(250,204,21,0.5);">
            <div id="arch-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + aim.normX * 0.44) * 100}%;top:${(0.5 - aim.normY * 0.44) * 100}%;width:18px;height:18px;"></div>
          </div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">HOLD TO DRAW BOW</div>
          <div id="pad-hint" class="pad-hint">Drag to aim • Hold ~1s to draw &amp; lift to shoot!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr;">
          <button id="arch-center-btn" class="btn secondary small">Center Aim</button>
          <button id="arch-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch Pad' : 'IMU Bow'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('arch-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      archeryEngine.recenter();
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' });
      updateDynamicHud();
    });
    document.getElementById('arch-mode-btn')?.addEventListener('click', async () => {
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
          archeryEngine.recenter();
        }
      }
      render();
    });
    const aPad = document.getElementById('archery-pad');
    if (aPad) {
      let drawTimer: number | null = null;
      let holdStart = 0;
      let dragging = false;
      const sendArchAim = () => {
        const a = archeryEngine.getAim();
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: performance.now(),
          phase: state.holding ? 'backswing' : 'aiming',
          lateralOffset: 0,
          aimYaw: a.normX,
          aimY: a.normY,
          pitch: 0,
          roll: 0,
          swingProgress: state.swingProgress,
          spinHint: 0,
        });
      };
      aPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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

  if (state.hub.activeGameId === 'clayshooting') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">R${state.frame || 1}/3</div></div><div class="stat"><div class="k">Shells</div><div id="stat-roll" class="v">${state.roll} left</div></div><div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="clay-pad" class="pointer-pad" role="button"><div style="font-size:44px;margin-bottom:6px">🎯</div><div id="pad-big" class="pad-big" style="font-size:20px">AIM &amp; TAP TO FIRE!</div><div id="pad-hint" class="pad-hint">Drag/tilt reticle • Zero spread • Tap shoots!</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="cs-center" class="btn secondary small">Center</button><button id="cs-mode" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    document.getElementById('cs-center')?.addEventListener('click', () => { clayEngine.recenter(); transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' }); });
    document.getElementById('cs-mode')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') { state.inputMode = 'touch'; saveUserPreferences({ inputMode: 'touch' }); }
      else if ((await requestMotionPermissionsIfNeeded()) === 'granted') { state.inputMode = 'imu'; saveUserPreferences({ inputMode: 'imu' }); attachMotionListener(); clayEngine.recenter(); }
      render();
    });
    const cPad = document.getElementById('clay-pad');
    if (cPad) {
      let sx = 0, sy = 0, dr = false, mv = false;
      const pushAim = (ev: PointerEvent) => {
        const r = cPad.getBoundingClientRect();
        const o = clayEngine.setManualAim(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, 1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2);
        const now = performance.now();
        if (now - lastImuSendMs >= 24) { lastImuSendMs = now; transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: now, phase: 'aiming', lateralOffset: o.normX, aimYaw: 0, aimY: o.normY, pitch: 0, roll: 0, swingProgress: 0, spinHint: 0 }); }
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
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Goals</div><div id="stat-score" class="v">${state.totalScore}/7</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="airhockey-pad" class="pointer-pad" role="button"><div style="font-size:44px;margin-bottom:6px">🏒</div><div id="pad-big" class="pad-big" style="font-size:20px">🏒 MOVE MALLET</div><div id="pad-hint" class="pad-hint">Drag finger to smash the puck!</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="ah-center" class="btn secondary small">Center</button><button id="ah-mode" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    document.getElementById('ah-center')?.addEventListener('click', () => { airhockeyEngine.recenter(); transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' }); });
    document.getElementById('ah-mode')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') { state.inputMode = 'touch'; saveUserPreferences({ inputMode: 'touch' }); }
      else if ((await requestMotionPermissionsIfNeeded()) === 'granted') { state.inputMode = 'imu'; saveUserPreferences({ inputMode: 'imu' }); attachMotionListener(); airhockeyEngine.recenter(); }
      render();
    });
    const aPad = document.getElementById('airhockey-pad');
    if (aPad) {
      let drag = false;
      const send = (ev: PointerEvent) => {
        const r = aPad.getBoundingClientRect();
        const o = airhockeyEngine.setManualPosition(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, 1 - ((ev.clientY - r.top) / Math.max(1, r.height)) * 2);
        const now = performance.now();
        if (now - lastImuSendMs >= 20 && state.canThrow) { lastImuSendMs = now; transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: now, phase: 'aiming', lateralOffset: o.normX, aimYaw: 0, aimY: o.normY, pitch: 0, roll: 0, swingProgress: 0, spinHint: 0 }); }
      };
      aPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); haptics.unlock();
        if (state.callout.includes('TOURNAMENT BRACKET') && state.hub.isHost) { transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'START_GAME' }); return; }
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
      root.innerHTML = `<div class="screen">${topbarHtml}<div class="callout" style="color:#d9f99d;font-weight:900">🎾 Point at a grey box &amp; tap!</div><div id="pointer-pad" class="pointer-pad" style="position:relative;overflow:hidden"><div id="hub-cursor-dot" style="position:absolute;width:18px;height:18px;border-radius:999px;background:#bef264;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none;box-shadow:0 0 12px #bef264"></div><div class="pad-big" style="font-size:19px">PICK TEAM &amp; SIDE</div><div class="pad-hint">Drag hand • Tap to lock slot</div></div>${state.hub.isHost ? '<button id="tn-start" class="btn" style="background:#84cc16;color:#0f172a;font-weight:900">Start 2v2 Match →</button>' : ''}</div>`;
      bindExitButton();
      document.getElementById('tn-start')?.addEventListener('click', () => { haptics.unlock(); transport.sendCtrl({ type: 'TENNIS_START_MATCH', v: PROTOCOL_VERSION }); });
      const pPad = document.getElementById('pointer-pad');
      if (pPad) {
        let sx = 0, sy = 0, mv = false, dr = false;
        pPad.addEventListener('pointerdown', (ev) => { ev.preventDefault(); haptics.unlock(); pPad.setPointerCapture(ev.pointerId); dr = true; sx = ev.clientX; sy = ev.clientY; mv = false; if (state.inputMode === 'touch') { const r = pPad.getBoundingClientRect(); pointerTracker.setManualPosition((ev.clientX - r.left) / Math.max(1, r.width), (ev.clientY - r.top) / Math.max(1, r.height)); sendPointerPoseNow(); } });
        pPad.addEventListener('pointermove', (ev) => { if (!dr || state.inputMode !== 'touch') return; if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) mv = true; const r = pPad.getBoundingClientRect(); pointerTracker.setManualPosition((ev.clientX - r.left) / Math.max(1, r.width), (ev.clientY - r.top) / Math.max(1, r.height)); const n = performance.now(); if (n - lastPointerSendMs >= 28) { lastPointerSendMs = n; sendPointerPoseNow(); } });
        pPad.addEventListener('pointerup', () => { dr = false; const c = pointerTracker.getPosition(); if (!mv || state.inputMode === 'imu') { haptics.trigger('hold'); transport.sendCtrl({ type: 'HUB_CLICK', v: PROTOCOL_VERSION, x: c.x, y: c.y }); } });
      }
      updateDynamicHud();
      return;
    }
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hud-strip"><div class="stat"><div class="k">Rally</div><div id="stat-roll" class="v">x${state.frame}</div></div><div class="stat"><div class="k">Games</div><div id="stat-score" class="v">${state.totalScore}/2</div></div></div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="tennis-pad" class="pointer-pad" role="button"><div style="font-size:44px;margin-bottom:6px">🎾</div><div id="pad-big" class="pad-big" style="font-size:20px">SWIPE TO SWING!</div><div id="pad-hint" class="pad-hint">Swipe L/R Drive • Up Lob • Tap/Down Smash</div></div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="tn-center" class="btn secondary small">Center</button><button id="tn-mode" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
    bindExitButton();
    document.getElementById('tn-center')?.addEventListener('click', () => { tennisEngine.recenter(); transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' }); });
    document.getElementById('tn-mode')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') { state.inputMode = 'touch'; saveUserPreferences({ inputMode: 'touch' }); }
      else if ((await requestMotionPermissionsIfNeeded()) === 'granted') { state.inputMode = 'imu'; saveUserPreferences({ inputMode: 'imu' }); attachMotionListener(); tennisEngine.recenter(); }
      render();
    });
    const tPad = document.getElementById('tennis-pad');
    if (tPad) {
      let sx = 0, sy = 0, st = 0, dr = false;
      tPad.addEventListener('pointerdown', (ev) => { ev.preventDefault(); haptics.unlock(); tPad.setPointerCapture(ev.pointerId); state.holding = true; dr = true; sx = ev.clientX; sy = ev.clientY; st = performance.now(); });
      tPad.addEventListener('pointermove', (ev) => {
        if (!dr || state.inputMode !== 'touch') return;
        const r = tPad.getBoundingClientRect();
        const mx = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
        const n = performance.now();
        if (n - lastImuSendMs >= 28) { lastImuSendMs = n; transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: n, phase: 'aiming', lateralOffset: mx, aimYaw: 0, pitch: 0, roll: 0, swingProgress: 0, spinHint: 0 }); }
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">Rd ${state.frame || 1}/2</div></div>
          <div class="stat"><div class="k">Pucks</div><div id="stat-roll" class="v">${state.roll} left</div></div>
          <div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="shuffle-pad" class="pointer-pad" role="button" aria-label="Shuffleboard Slide Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">🪙</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">🪙 SLIDE PUCK!</div>
          <div id="pad-hint" class="pad-hint">Drag to aim &amp; set glide weight, lift to slide!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr;">
          <button id="sh-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Switch to Touch Slide' : 'Switch to IMU Slide'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('sh-mode-btn')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        curlingEngine.recenter();
      }
      render();
    });
    const sPad = document.getElementById('shuffle-pad');
    if (sPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      sPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
          transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: now, phase: 'downswing', lateralOffset: 0, aimYaw: aim, pitch: 0, roll: 0, swingProgress: state.swingProgress, spinHint: 0 });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Rally</div><div id="stat-frame" class="v">x${state.frame}</div></div>
          <div class="stat"><div class="k">Points</div><div id="stat-score" class="v">${state.totalScore}/11</div></div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr;">
          <button id="pp-hand-right" class="btn ${isRight ? '' : 'secondary'} small" style="${isRight ? 'background:#0ea5e9;color:#0f172a;font-weight:900;' : ''}">✋ Right</button>
          <button id="pp-hand-left" class="btn ${!isRight ? '' : 'secondary'} small" style="${!isRight ? 'background:#0ea5e9;color:#0f172a;font-weight:900;' : ''}">🤚 Left</button>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="pingpong-pad" class="pointer-pad" role="button" aria-label="Ping Pong Paddle Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">🏓</div>
          <div id="pad-big" class="pad-big" style="font-size:20px;">${state.inputMode === 'imu' ? 'MOVE &amp; SWING!' : 'DRAG &amp; SWIPE!'}</div>
          <div id="pad-hint" class="pad-hint">${state.inputMode === 'imu' ? 'Hold pad while swinging for Spin / Smash!' : 'Drag to position paddle • Swipe to hit!'}</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr;">
          <button id="pp-power-btn" class="btn ${state.ppPowerMode ? '' : 'secondary'} small" style="${state.ppPowerMode ? 'background:#f59e0b;color:#0f172a;font-weight:900;' : ''}">🔥 Smash/Spin</button>
          <button id="pp-center-btn" class="btn secondary small">Center</button>
          <button id="pp-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
        </div>
      </div>
    `;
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
    document.getElementById('pp-hand-right')?.addEventListener('click', () => applyHand('right'));
    document.getElementById('pp-hand-left')?.addEventListener('click', () => applyHand('left'));
    document.getElementById('pp-power-btn')?.addEventListener('click', () => {
      haptics.unlock();
      state.ppPowerMode = !state.ppPowerMode;
      haptics.trigger(state.ppPowerMode ? 'hold' : 'calibrated');
      render();
    });
    document.getElementById('pp-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      pingpongEngine.recenter();
      transport.sendImu({
        type: 'IMU_AIM_POSE',
        v: PROTOCOL_VERSION,
        seq: ++imuSeq,
        t: performance.now(),
        phase: 'aiming',
        lateralOffset: 0,
        aimYaw: 0,
        pitch: 0,
        roll: 0,
        swingProgress: state.ppPowerMode ? 1 : 0,
        spinHint: 1,
      });
    });
    document.getElementById('pp-mode-btn')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        pingpongEngine.reset();
        pingpongEngine.setHandedness(state.handedness);
      }
      render();
    });
    const pPad = document.getElementById('pingpong-pad');
    if (pPad) {
      let sx = 0;
      let sy = 0;
      let lastPaddleX = 0;
      let down = false;
      const sendTouchPose = (px: number, yaw: number, powerHeld: boolean) => {
        const handSign = state.handedness === 'right' ? 1 : -1;
        const sideHint = px * handSign >= -0.02 ? 1 : -1;
        transport.sendImu({
          type: 'IMU_AIM_POSE',
          v: PROTOCOL_VERSION,
          seq: ++imuSeq,
          t: performance.now(),
          phase: powerHeld ? 'downswing' : 'aiming',
          lateralOffset: px,
          aimYaw: yaw,
          pitch: 0,
          roll: yaw * 0.4,
          swingProgress: powerHeld ? 1 : 0,
          spinHint: sideHint,
        });
      };
      pPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET')) {
          if (state.hub.isHost) {
            transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'START_GAME' });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Bell</div><div id="stat-frame" class="v">${state.frame || 45}s</div></div>
          <div class="stat"><div class="k">Health</div><div id="stat-score" class="v">${state.totalScore}%</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="boxing-pad" class="pointer-pad" role="button" aria-label="Boxing Ring Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">🥊</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">🥊 TAP / SWIPE TO PUNCH!</div>
          <div id="pad-hint" class="pad-hint">Tap = Jab • Swipe L/R = Hook • Swipe UP = Uppercut!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr;">
          <button id="bx-dodge-btn" class="btn secondary small">💨 Weave</button>
          <button id="bx-guard-btn" class="btn secondary small">🛡️ Guard</button>
          <button id="bx-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    const sendBox = (action: BoxingActionPayload) =>
      transport.sendCtrl({ type: 'BOXING_ACTION', v: PROTOCOL_VERSION, action });
    let dodgeToggle = false;
    document.getElementById('bx-dodge-btn')?.addEventListener('click', () => {
      haptics.trigger('hold');
      dodgeToggle = !dodgeToggle;
      sendBox({ kind: dodgeToggle ? 'dodge_left' : 'dodge_right', source: 'touch', clientTimestampMs: performance.now() });
    });
    const gBtn = document.getElementById('bx-guard-btn');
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
    document.getElementById('bx-mode-btn')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        boxingEngine.reset();
      }
      render();
    });
    const bPad = document.getElementById('boxing-pad');
    if (bPad) {
      let sx = 0;
      let sy = 0;
      let down = false;
      bPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET')) {
          if (state.hub.isHost) {
            transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'START_GAME' });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Hole</div><div id="stat-frame" class="v">Hole ${state.frame || 1}/4</div></div>
          <div class="stat"><div class="k">Points</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="frisbee-pad" class="pointer-pad" role="button" aria-label="Frisbee Throw Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">🥏</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">🥏 FLICK TO GLIDE!</div>
          <div id="pad-hint" class="pad-hint">Drag left/right to aim &amp; set distance, lift to throw!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr;">
          <button id="fr-tilt-l" class="btn secondary small">↙ Bank L</button>
          <button id="fr-tilt-r" class="btn secondary small">↘ Bank R</button>
          <button id="fr-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    const sendFrisbeeAim = () => {
      transport.sendImu({
        type: 'IMU_AIM_POSE',
        v: PROTOCOL_VERSION,
        seq: ++imuSeq,
        t: performance.now(),
        phase: state.holding ? 'downswing' : 'aiming',
        lateralOffset: 0,
        aimYaw: frisbeeEngine.getAimAngle(),
        pitch: 0,
        roll: frisbeeEngine.getTilt(),
        swingProgress: state.swingProgress,
        spinHint: 0,
      });
    };
    document.getElementById('fr-tilt-l')?.addEventListener('click', () => {
      frisbeeEngine.setTilt(frisbeeEngine.getTilt() - 0.18);
      sendFrisbeeAim();
    });
    document.getElementById('fr-tilt-r')?.addEventListener('click', () => {
      frisbeeEngine.setTilt(frisbeeEngine.getTilt() + 0.18);
      sendFrisbeeAim();
    });
    document.getElementById('fr-mode-btn')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        frisbeeEngine.recenter();
      }
      render();
    });
    const fPad = document.getElementById('frisbee-pad');
    if (fPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      fPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">End</div><div id="stat-frame" class="v">End ${state.frame || 1}/2</div></div>
          <div class="stat"><div class="k">Stones</div><div id="stat-roll" class="v">${state.roll} left</div></div>
          <div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="curling-pad" class="pointer-pad" role="button" aria-label="Curling Slide & Sweep Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">🥌</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">🥌 SLIDE STONE!</div>
          <div id="pad-hint" class="pad-hint">Drag to aim &amp; set power, then lift to release!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr;">
          <button id="cur-curl-l" class="btn secondary small">↺ Curl L</button>
          <button id="cur-curl-r" class="btn secondary small">↻ Curl R</button>
          <button id="cur-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('cur-curl-l')?.addEventListener('click', () => {
      curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() - 0.35);
      transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: performance.now(), phase: 'aiming', lateralOffset: 0, aimYaw: curlingEngine.getAimAngle(), pitch: 0, roll: 0, swingProgress: 0, spinHint: curlingEngine.getCurlSpin() });
    });
    document.getElementById('cur-curl-r')?.addEventListener('click', () => {
      curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() + 0.35);
      transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: performance.now(), phase: 'aiming', lateralOffset: 0, aimYaw: curlingEngine.getAimAngle(), pitch: 0, roll: 0, swingProgress: 0, spinHint: curlingEngine.getCurlSpin() });
    });
    document.getElementById('cur-mode-btn')?.addEventListener('click', async () => {
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        curlingEngine.recenter();
      }
      render();
    });
    const curPad = document.getElementById('curling-pad');
    if (curPad) {
      let sx = 0;
      let sy = 0;
      let drag = false;
      curPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
          transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: now, phase: 'downswing', lateralOffset: 0, aimYaw: aim, pitch: 0, roll: 0, swingProgress: state.swingProgress, spinHint: curlingEngine.getCurlSpin() });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Pitch</div><div id="stat-frame" class="v">${state.frame || 1}/5</div></div>
          <div class="stat"><div class="k">Points</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="baseball-pad" class="pointer-pad" role="button" aria-label="Baseball Bat Pad">
          <div style="font-size:48px;line-height:1;margin-bottom:8px;">⚾</div>
          <div id="pad-big" class="pad-big" style="font-size:22px;">⚾ SWING BAT!</div>
          <div id="pad-hint" class="pad-hint">Tap or Swipe when the ring turns GREEN!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr;">
          <button id="bb-bat-mode" class="btn secondary small">${state.inputMode === 'imu' ? 'Switch to Touch Swing' : 'Switch to IMU Bat'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('bb-bat-mode')?.addEventListener('click', async () => {
      haptics.unlock();
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        baseballEngine.reset();
      }
      render();
    });
    document.getElementById('baseball-pad')?.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      haptics.unlock();
      if (state.turnPhase === 'game_over') {
        transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Round</div><div id="stat-frame" class="v">Rd ${state.frame || 1}</div></div>
          <div class="stat"><div class="k">Wins</div><div id="stat-score" class="v">${state.totalScore}/2</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="chambara-pad" class="pointer-pad" role="button" aria-label="Chambara Sword Pad">
          <div style="position:relative;width:136px;height:68px;border-radius:16px;border:2px solid rgba(251,191,36,0.4);background:rgba(15,23,42,0.55);margin-bottom:10px;pointer-events:none;overflow:hidden;">
            <div id="ch-sword-dot" style="position:absolute;left:50%;top:50%;width:10px;height:46px;border-radius:6px;background:var(--accent);box-shadow:0 0 12px var(--accent);transform:translate(-50%,-50%);"></div>
          </div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">${state.inputMode === 'imu' ? 'POINT TIP &amp; SLASH!' : 'SWIPE ANY ANGLE TO SLASH!'}</div>
          <div id="pad-hint" class="pad-hint">Swipe Left/Right/Up/Down/Diag • Hold Guard below!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr 1fr;">
          <button id="ch-guard-h" class="btn secondary small">🛡️ Top</button>
          <button id="ch-guard-v" class="btn secondary small">🛡️ Side</button>
          <button id="ch-center-btn" class="btn secondary small">Center</button>
          <button id="ch-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    const sendChambara = (action: ChambaraActionPayload) =>
      transport.sendCtrl({ type: 'CHAMBARA_ACTION', v: PROTOCOL_VERSION, action });
    document.getElementById('ch-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      chambaraEngine.recenter();
      state.aimYaw = 0;
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' });
      updateDynamicHud();
    });
    const bindGuardBtn = (id: string, angle: 'horizontal' | 'vertical') => {
      const btn = document.getElementById(id);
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
    document.getElementById('ch-mode-btn')?.addEventListener('click', async () => {
      haptics.unlock();
      activeTouchGuardAngle = null;
      if (state.inputMode === 'imu') {
        state.inputMode = 'touch';
        saveUserPreferences({ inputMode: 'touch' });
      } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
        state.inputMode = 'imu';
        saveUserPreferences({ inputMode: 'imu' });
        attachMotionListener();
        chambaraEngine.reset();
      }
      render();
    });
    const cPad = document.getElementById('chambara-pad');
    if (cPad) {
      let sx = 0;
      let sy = 0;
      let lx = 0;
      let ly = 0;
      let lastSlashMs = 0;
      let down = false;
      const bladeEl = document.getElementById('ch-sword-dot');
      cPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          activeTouchGuardAngle = null;
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
          return;
        }
        if (state.callout.includes('TOURNAMENT BRACKET') && state.hub.isHost) {
          activeTouchGuardAngle = null;
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'START_GAME' });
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
          <div id="bb-pick-pad" class="pointer-pad" role="button" aria-label="Money Rack Pointer Pad">
            <div id="hub-cursor-dot" style="position:absolute;left:50%;top:50%;width:18px;height:18px;border-radius:999px;background:#fde047;border:2px solid #fff;box-shadow:0 0 14px #facc15;transform:translate(-50%,-50%);pointer-events:none;"></div>
            <div style="font-size:44px;line-height:1;margin-bottom:8px;">💰</div>
            <div class="pad-big" style="font-size:20px;">POINT &amp; PLACE MONEY RACK</div>
            <div class="pad-hint">Drag here (or point phone) to steer the gloved hand on TV!</div>
          </div>
          <button id="bb-confirm-rack-btn" class="btn" style="background:linear-gradient(90deg,#f59e0b,#facc15);color:#0f172a;font-weight:900;">
            💰 PLACE MONEY RACK HERE!
          </button>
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
      document.getElementById('bb-confirm-rack-btn')?.addEventListener('click', () => {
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
      document.getElementById('bb-recenter-btn')?.addEventListener('click', () => {
        haptics.unlock();
        pointerTracker.recenter();
        sendPointerPoseNow();
      });
      document.getElementById('bb-mode-btn')?.addEventListener('click', async () => {
        haptics.unlock();
        if (state.inputMode === 'imu') {
          state.inputMode = 'touch';
          saveUserPreferences({ inputMode: 'touch' });
        } else if ((await requestMotionPermissionsIfNeeded()) === 'granted') {
          state.inputMode = 'imu';
          saveUserPreferences({ inputMode: 'imu' });
          attachMotionListener();
          pointerTracker.recenter();
        }
        render();
      });
      const pickPad = document.getElementById('bb-pick-pad');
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

    root.innerHTML = `
      <div class="screen">
        ${topbarHtml}
        <div class="hud-strip">
          <div class="stat"><div class="k">Spot</div><div id="stat-frame" class="v">Spot ${state.frame}/5</div></div>
          <div class="stat"><div class="k">Ball</div><div id="stat-roll" class="v">${state.isMoneyBall ? '💰 Money' : `Ball ${state.roll}/3`}</div></div>
          <div class="stat"><div class="k">Points</div><div id="stat-score" class="v">${state.totalScore}</div></div>
        </div>
        <div id="callout-text" class="callout">${escapeHtml(state.callout)}</div>
        <div id="bball-pad" class="pointer-pad" role="button" aria-label="Basketball Grab and Shoot Pad">
          <div style="font-size:52px;line-height:1;margin-bottom:8px;">${state.isMoneyBall ? '💰' : '🏀'}</div>
          <div id="pad-big" class="pad-big" style="font-size:21px;">HOLD TO GRAB BALL</div>
          <div id="pad-hint" class="pad-hint">Hold to pick up ball • Swing toward hoop &amp; release!</div>
        </div>
        <div class="nudge-row" style="grid-template-columns:1fr 1fr;">
          <button id="bb-center-btn" class="btn secondary small">Recenter</button>
          <button id="bb-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch Pad' : 'IMU Shot'}</button>
        </div>
      </div>
    `;
    bindExitButton();
    document.getElementById('bb-center-btn')?.addEventListener('click', () => {
      haptics.unlock();
      haptics.trigger('calibrated');
      basketballEngine.recenter();
      transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RECALIBRATE' });
      updateDynamicHud();
    });
    document.getElementById('bb-mode-btn')?.addEventListener('click', async () => {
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
          basketballEngine.recenter();
        }
      }
      render();
    });
    const bPad = document.getElementById('bball-pad');
    if (bPad) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startT = 0;
      bPad.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        haptics.unlock();
        if (state.turnPhase === 'game_over') {
          transport.sendCtrl({ type: 'UI_ACTION', v: PROTOCOL_VERSION, action: 'RESET_GAME' });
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
          transport.sendImu({ type: 'IMU_AIM_POSE', v: PROTOCOL_VERSION, seq: ++imuSeq, t: now, phase: 'downswing', lateralOffset: 0, aimYaw: nextAim, pitch: 0, roll: 0, swingProgress: livePow, spinHint: 0 });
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

        <div class="nudge-row">
          <button id="nudge-left" class="btn secondary small">&#9664; Left</button>
          <button id="recal-btn" class="btn secondary small">Recalibrate</button>
          <button id="mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Use Touch' : 'Use IMU'}</button>
          <button id="nudge-right" class="btn secondary small">Right &#9654;</button>
        </div>
      </div>
    </div>
  `;

  bindExitButton();
  document.getElementById('manual-reconn-btn')?.addEventListener('click', () => {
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

  document.getElementById('leave-room-btn')?.addEventListener('click', () => {
    sessionActive = false;
    stopAutoReconnect();
    state.reconnecting = false;
    transport.disconnect();
    state.screen = 'join';
    render();
  });

  document.getElementById('nudge-left')?.addEventListener('click', () => nudgeLateral(-0.07));
  document.getElementById('nudge-right')?.addEventListener('click', () => nudgeLateral(0.07));
  document.getElementById('recal-btn')?.addEventListener('click', () => {
    haptics.unlock();
    transport.sendCtrl({
      type: 'UI_ACTION',
      v: PROTOCOL_VERSION,
      action: 'RECALIBRATE',
    });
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
  document.getElementById('mode-btn')?.addEventListener('click', async () => {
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

  const pad = document.getElementById('hold-pad');
  if (pad) {
    pad.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      haptics.unlock();
      if (state.reconnecting) return;
      if (state.turnPhase === 'game_over') {
        haptics.trigger('connected');
        transport.sendCtrl({
          type: 'UI_ACTION',
          v: PROTOCOL_VERSION,
          action: 'RESET_GAME',
        });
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
  const btn = document.getElementById('exit-menu-btn');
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
  document.getElementById('exit-menu-btn')?.addEventListener('click', () => {
    haptics.unlock();
    if (state.hub.isHost) {
      haptics.trigger('connected');
      transport.sendCtrl({
        type: 'UI_ACTION',
        v: PROTOCOL_VERSION,
        action: 'RETURN_TO_HUB',
      });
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
    transport.sendImu({
      type: 'IMU_AIM_POSE',
      v: PROTOCOL_VERSION,
      seq: ++imuSeq,
      t: performance.now(),
      phase: pose.powerHeld ? 'downswing' : 'aiming',
      lateralOffset: pose.paddleX,
      aimYaw: pose.paddleYaw ?? 0,
      pitch: pose.paddlePitch ?? 0,
      roll: pose.paddleRoll ?? 0,
      swingProgress: pose.powerHeld ? 1 : 0,
      spinHint: pose.paddleX * (state.handedness === 'right' ? 1 : -1) >= -0.02 ? 1 : -1,
    });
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
    transport.sendImu({
      type: 'IMU_AIM_POSE',
      v: PROTOCOL_VERSION,
      seq: ++imuSeq,
      t: performance.now(),
      phase: 'aiming',
      lateralOffset: normX,
      aimYaw: 0,
      aimY: normY,
      pitch: 0,
      roll: 0,
      swingProgress: 0,
      spinHint: 0,
    });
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
  getCharPreviewState: () => charPreview?.getState() ?? null,
};

render();
