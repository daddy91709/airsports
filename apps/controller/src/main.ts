import './style.css';
import {
  CHARACTER_CATALOG,
  DEFAULT_PORTS,
  PROTOCOL_VERSION,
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
  type JetSkiActionPayload,
  type PingPongHandedness,
  type PingPongStrokePayload,
  type RaftingStrokePayload,
  type ShuffleboardSlidePayload,
  type SumoShovePayload,
  type HostMode,
  type MinigameId,
  type PostGameChoice,
  type TennisSwingPayload,
  type ThemeColorId,
  type TransportMode,
  clamp,
  getCharacterById,
  isValidCharacterId,
  isValidThemeColorId,
  normalizeRoomCode,
} from '@airsports/protocol';

const THEME_META: ReadonlyArray<readonly [ThemeColorId, string, string]> = [
  ['sky', 'Sky', '#38bdf8'],
  ['coral', 'Coral', '#fb7185'],
  ['emerald', 'Emerald', '#34d399'],
  ['amber', 'Amber', '#fbbf24'],
  ['violet', 'Violet', '#a78bfa'],
  ['tangerine', 'Tangerine', '#fb923c'],
  ['mint', 'Mint', '#2dd4bf'],
  ['magenta', 'Magenta', '#f472b6'],
];
function themeInfo(id: ThemeColorId): { id: ThemeColorId; name: string; hex: string } {
  const m = THEME_META.find((t) => t[0] === id) ?? THEME_META[0]!;
  return { id: m[0], name: m[1], hex: m[2] };
}

const GAME_META: Record<MinigameId, [string, string, string, string, string]> = {
  bowling: ['Bowling', '🎳', '1. Aim pins', '2. Hold lock', '3. Swing &amp; lift'],
  chambara: ['Chambara', '⚔️', '1. Point sword', '2. Hold Parry Guard', '3. Slash Ring-Out'],
  darts: ['Darts', '🎯', '1. Aim target', '2. Hold lock', '3. Flick forward'],
  pingpong: ['Ping Pong', '🏓', '1. Pick L/R', '2. Green Return Halo', '3. Hold+swing'],
  tennis: ['Tennis', '🎾', '1. Pick box', '2. Bots fill', '3. Drive/lob/smash'],
  airhockey: ['Air Hockey', '🏒', '1. Move mallet', '2. Bank shots', '3. First to 7'],
  clayshooting: ['Clay Shooting', '🎯', '1. Track clay', '2. Zero spread', '3. Tap fire'],
  archery: ['Archery', '🏹', '1. Check wind', '2. Hold 1s draw', '3. Lift steady'],
  golf: ['Mini-Golf', '⛳', '1. Aim putt', '2. Hold lock', '3. Swing gently'],
  boxing: ['Boxing', '🥊', '1. Punch beat', '2. Slip / guard', '3. Rush smash'],
  frisbee: ['Frisbee', '🥏', '1. Read breeze', '2. Bank disc', '3. Flick glide'],
  baseball: ['Baseball', '⚾', '1. Watch ring', '2. Wait green', '3. Swing bat'],
  basketball: ['Basketball', '🏀', '1. Pick Rack', '2. Hold grab', '3. Swing up'],
  curling: ['Curling', '🥌', '1. Aim &amp; curl', '2. Slide stone', '3. Tap sweep'],
  shuffleboard: ['Shuffleboard', '🪙', '1. Aim Maple Cruise Deck', '2. Set weight', '3. Slide 15pt'],
  cornhole: ['Cornhole', '🫘', '1. Aim hole', '2. Hold swing', '3. +3/+1 pts'],
  dogfight: ['Sky Dogfight', '✈️', '1. Tilt fly', '2. Hold fire', '3. Pop 3 balloons'],
  chefflip: ['Chef Flip', '🍳', '1. Hold flat', '2. Flick 1-3x', '3. Catch level'],
  rafting: ['River Rafting', '🛶', '1. Paddle L/R', '2. Dodge rocks', '3. Gate boost'],
  sumo: ['Bumper Sumo', '🤼', '1. Tilt plate', '2. Tap SHOVE', '3. Ring-out'],
  jetski: ['Jet Ski', '🚤', '1. Tilt carve', '2. Flick UP', '3. Wave boost'],
};
function gameInfo(id: MinigameId | null | undefined) {
  const m = (id && GAME_META[id]) || GAME_META.bowling;
  return { name: m[0], emoji: m[1], steps: [m[2], m[3], m[4]] as const };
}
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
  JetSkiMotionEngine,
  PingPongPaddleEngine,
  PointerTracker,
  RaftingMotionEngine,
  SumoMotionEngine,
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
import { ControllerTransport, REPLACED_MESSAGE } from './services/transport.js';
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
  bracket: boolean;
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
const raftingEngine = new RaftingMotionEngine({ platform, rotationRateOrder });
const sumoEngine = new SumoMotionEngine({ platform, rotationRateOrder });
const jetskiEngine = new JetSkiMotionEngine({ platform, rotationRateOrder });
const pointerTracker = new PointerTracker();
const wakeLock = new WakeLockService();
const isFs = (): boolean => Boolean(document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement);
const lockPortrait = (): void => {
  try {
    const o = screen.orientation as { lock?: (v: string) => Promise<void> } | undefined;
    o?.lock?.('portrait-primary')?.catch(() => o.lock?.('portrait')?.catch(() => {}));
  } catch {}
};
const enterFsLock = (): void => {
  try {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
    if (!isFs()) (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.())?.catch?.(() => {});
  } catch {}
  lockPortrait();
};
const syncFsBtn = (): void => { const b = $('fs-btn'); if (b) b.textContent = isFs() ? '⤢' : '⛶'; };
const fsBtnHtml = (): string => `<button id="fs-btn" type="button" class="fs-btn" aria-label="Fullscreen">${isFs() ? '⤢' : '⛶'}</button>`;
const onFsChange = (): void => { if (isFs()) lockPortrait(); syncFsBtn(); };
document.addEventListener('fullscreenchange', onFsChange);
document.addEventListener('webkitfullscreenchange', onFsChange);
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement | null)?.id !== 'fs-btn') return;
  try {
    const d = document as Document & { webkitExitFullscreen?: () => void };
    if (isFs()) (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.())?.catch?.(() => {});
    else enterFsLock();
  } catch {}
});
let charPreview: CharacterPreview3D | null = null;

const $ = (id: string): HTMLElement | null => document.getElementById(id);
const onClick = (id: string, fn: () => void): void => { const el = $(id); if (el) el.onclick = fn; };
const setTxt = (id: string, text: string): void => {
  const el = $(id);
  if (el) el.textContent = text;
};
type UiActionKind = Extract<CtrlMessage, { type: 'UI_ACTION' }>['action'];
const nowMs = (): number => performance.now();
function sendC(msg: Record<string, unknown>): void {
  transport.sendCtrl({ ...msg, v: PROTOCOL_VERSION } as CtrlMessage);
}
function sendUi(action: UiActionKind, value?: number): void {
  sendC({ type: 'UI_ACTION', action, ...(value !== undefined ? { value } : {}) });
}
// The tab that connected last owns the seat; older ones must not take it back by themselves
const TAB_KEY = 'airsports_tab';
const tabId = String(Math.random());
function connectTransport(): void {
  try { localStorage.setItem(TAB_KEY, tabId); } catch {}
  transport.connect(state.signalingUrl, state.roomCode, state.playerName, guestId, state.characterId, state.themeColor);
}
function sendPoseThrottle(
  ms: number,
  lateralOffset: number,
  aimYaw = 0,
  aimY = 0,
  swingProgress = 0,
  spinHint = 0,
  phase: ControllerPhase = 'aiming',
  pitch = 0,
  roll = 0,
): void {
  const n = nowMs();
  if (n - lastImuSendMs >= ms) {
    lastImuSendMs = n;
    emitAimPose(lateralOffset, aimYaw, aimY, swingProgress, spinHint, phase, pitch, roll);
  }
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
  onClick(id, () => {
    void (async () => {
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
    })();
  });
}

function bindCenterMode(centerId: string, modeId: string, onCenter: () => void, onImu: () => void): void {
  onClick(centerId, () => { onCenter(); sendUi('RECALIBRATE'); });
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
  const br = state.bracket;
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

function padNorm(el: HTMLElement, ev: PointerEvent): [number, number] {
  const r = el.getBoundingClientRect();
  return [
    clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1),
    clamp(((ev.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1),
  ];
}

function mountSport(
  root: HTMLElement,
  topbar: string,
  stats: Array<[string, string, string]>,
  padId: string,
  icon: string,
  big: string,
  hint: string,
  onCenter: () => void,
  onImu: () => void = onCenter,
  extra = '',
): HTMLElement | null {
  const sHtml = stats
    .map(([k, id, v]) => `<div class="stat"><div class="k">${k}</div><div id="${id}" class="v">${v}</div></div>`)
    .join('');
  root.innerHTML = `<div class="screen">${topbar}<div class="hud-strip">${sHtml}</div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div id="${padId}" class="pointer-pad" role="button"><div style="font-size:44px;margin-bottom:6px">${icon}</div><div id="pad-big" class="pad-big" style="font-size:20px">${big}</div><div id="pad-hint" class="pad-hint">${hint}</div></div>${extra}<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="c-btn" class="btn secondary small">Center</button><button id="m-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
  bindExitButton();
  bindCenterMode('c-btn', 'm-btn', onCenter, onImu);
  return $(padId);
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
  bracket: false,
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
  document.documentElement.style.setProperty('--accent', themeInfo(state.themeColor).hex);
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

// Per tab, so a page reload takes the seat back without asking again
const ROOM_KEY = 'airsports_room';
function saveActiveRoom(on: boolean): void {
  try {
    if (!on) { sessionStorage.removeItem(ROOM_KEY); return; }
    const { roomCode, characterId, themeColor } = state;
    sessionStorage.setItem(ROOM_KEY, JSON.stringify({ roomCode, characterId, themeColor }));
    const url = new URL(location.href);
    url.searchParams.set('room', roomCode);
    history.replaceState(null, '', url);
  } catch {}
}

function replacedByOtherTab(): boolean {
  try { return (localStorage.getItem(TAB_KEY) ?? tabId) !== tabId; } catch { return false; }
}

function leaveSession(message = ''): void {
  sessionActive = false;
  stopAutoReconnect();
  saveActiveRoom(false);
  void wakeLock.disable();
  state.reconnecting = false;
  state.errorText = message;
  state.screen = 'join';
  render();
}

async function resumeAfterReload(): Promise<void> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null') as Partial<AppState> | null;
    if (!saved || saved.roomCode !== state.roomCode) return;
    const { characterId, themeColor } = saved;
    if (isValidCharacterId(characterId)) state.characterId = characterId;
    if (isValidThemeColorId(themeColor)) state.themeColor = themeColor;
    render();
    if (state.inputMode === 'imu') {
      state.sensorStatus = await requestMotionPermissionsIfNeeded();
      // iOS may ask for a tap first: leave the filled-in form to the player
      if (state.sensorStatus === 'denied') return;
      if (state.sensorStatus === 'unavailable') state.inputMode = 'touch';
    }
    void wakeLock.enable();
    connectTransport();
  } catch {}
}

function scheduleAutoReconnect(): void {
  if (!sessionActive || state.screen !== 'play') return;
  if (autoReconnectTimer !== null) return;
  const delayMs = Math.min(3000, 700 + autoReconnectAttempt * 800);
  autoReconnectAttempt++;
  autoReconnectTimer = window.setTimeout(() => {
    autoReconnectTimer = null;
    if (!sessionActive || state.screen !== 'play' || transport.isSocketOpen()) return;
    if (replacedByOtherTab()) { leaveSession(REPLACED_MESSAGE); return; }
    connectTransport();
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
    saveActiveRoom(true);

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
      sendC({ type: 'CALIBRATED', quality: 1, mode: state.inputMode, t: Date.now() });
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
      const { mode: prevMode, activeGameId: prevGame, isHost: prevIsHost } = state.hub;
      if (msg.mode !== 'hub' || prevMode !== 'hub') lastHoveredGameId = null;
      if (msg.hoveredGameId) lastHoveredGameId = msg.hoveredGameId;
      state.hub = {
        ...msg,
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
        } else if (msg.mode === 'game') {
          const resetters: Partial<Record<MinigameId, () => void>> = {
            darts: () => dartEngine.recenter(),
            golf: () => golfEngine.recenter(0),
            archery: () => archeryEngine.recenter(),
            basketball: () => basketballEngine.recenter(),
            chambara: () => chambaraEngine.reset(),
            baseball: () => baseballEngine.reset(),
            curling: () => curlingEngine.recenter(),
            frisbee: () => frisbeeEngine.recenter(),
            boxing: () => boxingEngine.reset(),
            pingpong: () => {
              pingpongEngine.reset();
              pingpongEngine.setHandedness(state.handedness);
              sendC({ type: 'PINGPONG_HANDEDNESS', handedness: state.handedness });
            },
            shuffleboard: () => curlingEngine.recenter(),
            airhockey: () => airhockeyEngine.recenter(),
            tennis: () => { tennisEngine.reset(); pointerTracker.recenter(); },
            clayshooting: () => clayEngine.recenter(),
            cornhole: () => cornholeEngine.recenter(),
            dogfight: () => dogfightEngine.recenter(),
            chefflip: () => chefflipEngine.recenter(),
            rafting: () => raftingEngine.recenter(),
            sumo: () => sumoEngine.recenter(),
            jetski: () => jetskiEngine.recenter(),
          };
          if (msg.activeGameId) resetters[msg.activeGameId]?.();
        }
        render();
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
      state.bracket = Boolean(msg.bracket);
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
      // Retry quietly: after a server restart the TV needs a moment to reopen the room
      if (code === 'INVALID_ROOM' && autoReconnectAttempt > 12) {
        leaveSession(message);
        return;
      }
      scheduleAutoReconnect();
      return;
    }
    if (state.screen === 'join') {
      transport.disconnect();
      if (code === 'INVALID_ROOM') saveActiveRoom(false);
    }
    state.errorText = message;
    render();
  },
  onDisconnect: (reason, final) => {
    if (sensorWatchdogTimer !== null) {
      clearTimeout(sensorWatchdogTimer);
      sensorWatchdogTimer = null;
    }
    state.holding = false;
    swipeActive = false;

    if (final || !sessionActive || state.screen !== 'play') {
      leaveSession(reason);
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
      connectTransport();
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
        pointerTracker.updateOrientation(latestOrientationDeg);
        const now = nowMs();
        if (now - lastPointerSendMs >= 30) { lastPointerSendMs = now; sendPointerPoseNow(); }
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

    const gid = state.hub.activeGameId;
    if (gid === 'darts') {
      const o = dartEngine.processRawSample(sample);
      state.aimYaw = o.normX; state.swingProgress = o.powerPreview;
      if (o.fumbled) { haptics.trigger('fumble'); state.callout = 'Flick forward firmly!'; }
      if (o.release) { haptics.trigger('release'); state.holding = false; sendC({ type: 'DART_RELEASE', release: o.release }); }
      sendPoseThrottle(26, 0, o.normX, o.normY, o.powerPreview, 0, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'golf') {
      const o = golfEngine.processRawSample(sample);
      state.aimYaw = o.aimAngleRad; state.swingProgress = o.powerPreview;
      if (o.fumbled) { haptics.trigger('fumble'); state.callout = 'Swing gently back & forward to putt!'; }
      if (o.putt) { haptics.trigger('release'); state.holding = false; sendC({ type: 'GOLF_PUTT', putt: o.putt }); }
      sendPoseThrottle(26, 0, o.aimAngleRad, 0, o.powerPreview, 0, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'archery') {
      const o = archeryEngine.processRawSample(sample);
      state.aimYaw = o.normX; state.swingProgress = o.drawPower;
      if (o.fumbled) { haptics.trigger('fumble'); state.callout = 'Hold longer to draw the bow!'; }
      if (o.release) { haptics.trigger('release'); state.holding = false; sendC({ type: 'ARCHERY_RELEASE', release: o.release }); }
      sendPoseThrottle(26, 0, o.normX, o.normY, o.drawPower, 0, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'basketball') {
      if (state.turnPhase === 'picking') return;
      const o = basketballEngine.processRawSample(sample);
      state.aimYaw = o.aimAngleRad; state.swingProgress = o.powerPreview;
      if (o.grabbed && state.canThrow) { haptics.trigger('hold'); sendC({ type: 'BASKETBALL_GRAB', holding: true }); }
      if ((o.dropped || o.fumbled) && state.canThrow) { haptics.trigger('fumble'); sendC({ type: 'BASKETBALL_GRAB', holding: false }); state.callout = 'Swing upward & release to shoot!'; }
      if (o.shot && state.canThrow) { haptics.trigger('release'); state.holding = false; sendC({ type: 'BASKETBALL_SHOT', shot: o.shot }); }
      sendPoseThrottle(26, 0, o.aimAngleRad, 0, o.powerPreview, 0, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'chambara') {
      const o = chambaraEngine.processRawSample(sample);
      state.aimYaw = o.swordYawRad;
      if (o.action && (state.canThrow || (o.action.kind === 'guard' && o.action.guardAngle === 'none'))) {
        haptics.trigger(o.action.kind === 'slash' ? 'release' : 'hold');
        sendC({ type: 'CHAMBARA_ACTION', action: o.action });
      }
      sendPoseThrottle(16, 0, o.swordYawRad, 0, 0, 0, o.phase, o.swordPitchRad, o.swordRollRad);
      updateDynamicHud(); return;
    }
    if (gid === 'baseball') {
      const o = baseballEngine.processRawSample(sample);
      if (o.swing && state.canThrow && state.turnPhase !== 'picking') { haptics.trigger('release'); sendC({ type: 'BASEBALL_SWING', swing: o.swing }); }
      updateDynamicHud(); return;
    }
    if (gid === 'curling') {
      const sl = state.turnPhase === 'rolling';
      const o = curlingEngine.processRawSample(sample, sl);
      state.aimYaw = o.aimAngleRad; state.swingProgress = o.powerPreview;
      if (sl && o.sweepIntensity > 0.35 && state.canThrow) { haptics.trigger('hold'); sendC({ type: 'CURLING_SWEEP', intensity: o.sweepIntensity }); }
      else if (!sl && o.throwPayload && state.canThrow) { haptics.trigger('release'); state.holding = false; sendC({ type: 'CURLING_THROW', throwPayload: o.throwPayload }); }
      sendPoseThrottle(28, 0, o.aimAngleRad, 0, o.powerPreview, o.curlSpin, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'frisbee') {
      const o = frisbeeEngine.processRawSample(sample);
      state.aimYaw = o.aimAngleRad; state.swingProgress = o.powerPreview;
      if (o.throwPayload && state.canThrow) { haptics.trigger('release'); state.holding = false; sendC({ type: 'FRISBEE_THROW', throwPayload: o.throwPayload }); }
      sendPoseThrottle(28, 0, o.aimAngleRad, 0, o.powerPreview, 0, o.phase, 0, o.tiltRad);
      updateDynamicHud(); return;
    }
    if (gid === 'boxing') {
      const o = boxingEngine.processRawSample(sample);
      if (o.action && (state.canThrow || (o.action.kind === 'guard' && !o.action.guardActive))) {
        haptics.trigger(o.action.kind === 'guard' ? 'hold' : 'release');
        sendC({ type: 'BOXING_ACTION', action: o.action });
      }
      updateDynamicHud(); return;
    }
    if (gid === 'pingpong') {
      const o = pingpongEngine.processRawSample(sample);
      sendPoseThrottle(16, o.paddleX, o.paddleYaw, 0, o.powerHeld ? 1 : 0, o.strokeSide === 'backhand' ? -1 : 1, o.phase, o.paddlePitch, o.paddleRoll);
      if (o.stroke && state.canThrow) { haptics.trigger(o.stroke.powerModifier ? 'hold' : 'release'); sendC({ type: 'PINGPONG_STROKE', stroke: o.stroke }); }
      updateDynamicHud(); return;
    }
    if (gid === 'shuffleboard') {
      const o = curlingEngine.processRawSample(sample, false);
      state.aimYaw = o.aimAngleRad; state.swingProgress = o.powerPreview;
      if (o.throwPayload && state.canThrow) {
        haptics.trigger('release'); state.holding = false;
        sendC({ type: 'SHUFFLEBOARD_SLIDE', slide: { aimAngleRad: o.throwPayload.aimAngleRad, power: o.throwPayload.power, source: 'imu', clientTimestampMs: o.throwPayload.clientTimestampMs } });
      }
      sendPoseThrottle(28, 0, o.aimAngleRad, 0, o.powerPreview, 0, o.phase);
      updateDynamicHud(); return;
    }
    if (gid === 'airhockey') {
      const o = airhockeyEngine.processRawSample(sample);
      if (state.canThrow) sendPoseThrottle(24, o.normX, 0, o.normY);
      return;
    }
    if (gid === 'tennis') {
      if (state.turnPhase === 'picking') return;
      const o = tennisEngine.processRawSample({ ...sample, holdButton: state.holding });
      if (state.canThrow) sendPoseThrottle(28, o.moveX, 0, 0, state.holding ? 1 : 0, 0, o.phase);
      if (o.swing && state.canThrow) { haptics.trigger('release'); sendC({ type: 'TENNIS_SWING', swing: o.swing }); }
      return;
    }
    if (gid === 'clayshooting') {
      const o = clayEngine.processRawSample(sample);
      sendPoseThrottle(24, o.normX, 0, o.normY);
      return;
    }
    if (gid === 'cornhole') {
      const o = cornholeEngine.processRawSample({ ...sample, holdButton: state.holding });
      if (state.canThrow) sendPoseThrottle(28, o.lateralOffset, o.aimAngleRad, 0, o.powerPreview, 0, o.holding ? 'backswing' : 'aiming');
      if (o.toss && state.canThrow) { haptics.trigger('release'); sendC({ type: 'CORNHOLE_TOSS', toss: o.toss }); }
      return;
    }
    if (gid === 'dogfight') {
      const o = dogfightEngine.processRawSample({ ...sample, holdButton: state.holding });
      if (state.canThrow) sendPoseThrottle(24, o.roll, 0, o.pitch);
      return;
    }
    if (gid === 'chefflip') {
      const o = chefflipEngine.processRawSample(sample);
      if (state.canThrow) sendPoseThrottle(28, o.tiltX, 0, o.tiltY);
      if (o.flip && state.canThrow) { haptics.trigger('release'); sendC({ type: 'CHEFFLIP_FLIP', flip: o.flip }); }
      return;
    }
    if (gid === 'rafting') {
      const o = raftingEngine.processRawSample(sample);
      if (state.canThrow) sendPoseThrottle(28, o.steer);
      if (o.stroke && state.canThrow) { haptics.trigger('hold'); sendC({ type: 'RAFTING_STROKE', stroke: o.stroke }); }
      return;
    }
    if (gid === 'sumo') {
      const o = sumoEngine.processRawSample(sample);
      if (state.canThrow) sendPoseThrottle(24, o.moveX, 0, o.moveZ);
      if (o.shove && state.canThrow) { haptics.trigger('release'); sendC({ type: 'SUMO_SHOVE', shove: o.shove }); }
      return;
    }
    if (gid === 'jetski') {
      const o = jetskiEngine.processRawSample(sample);
      if (state.canThrow) sendPoseThrottle(24, o.steer, 0, 0, o.throttle);
      if (o.action && state.canThrow) { haptics.trigger('release'); sendC({ type: 'JETSKI_ACTION', action: o.action }); }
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
      sendC({ type: 'CALIBRATED', quality: out.justCalibrated.quality, mode: 'imu', t: Date.now() });
    }
    if (out.fumbled) { haptics.trigger('fumble'); state.callout = 'Hold & Swing Forward!'; }
    if (out.release) {
      haptics.trigger('release'); state.holding = false; state.phaseText = 'Nice Throw!';
      sendC({ type: 'BOWL_RELEASE', release: out.release });
    }
    sendPoseThrottle(22, clamp(out.lateralOffsetM / 0.42, -1, 1), out.aimYaw, 0, out.swingProgress, out.spinHint, out.phase, out.pitch, out.roll);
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
      state.inputMode = 'touch'; state.calibrated = true; state.calProgress = 1;
      state.phaseText = 'Swipe Up to Bowl';
      state.callout = 'No IMU — Touch Swipe active';
      sendC({ type: 'CALIBRATED', quality: 1, mode: 'touch', t: Date.now() });
      render();
    }
  }, 1400);
}

function nudgeLateral(deltaM: number): void {
  state.lateralOffsetM = motionEngine.nudgeLateral(deltaM);
  haptics.trigger('hold');
  sendUi(deltaM < 0 ? 'NUDGE_LEFT' : 'NUDGE_RIGHT', state.lateralOffsetM);
  sendImmediatePose();
  updateDynamicHud();
}

function sendImmediatePose(): void {
  emitAimPose(clamp(state.lateralOffsetM / 0.42, -1, 1), state.aimYaw, 0, state.swingProgress, state.spinHint, state.holding ? 'aiming' : 'idle', 0, state.spinHint * 0.7);
}

function emitTouchRelease(dx: number, dy: number, curveX: number, durationMs: number): void {
  const distUp = Math.max(0, -dy);
  if (distUp < 45) { haptics.trigger('fumble'); state.callout = 'Swipe higher to throw!'; updateDynamicHud(); return; }
  const speedMps = clamp(4.2 + (distUp / Math.max(0.08, durationMs / 1000) / 1400) * 6.8, 4.2, 11);
  const aimAngleRad = clamp((dx / 320) * 0.24, -0.22, 0.22);
  const spinRpm = clamp((curveX / 120) * 420, -450, 450);
  haptics.trigger('release');
  state.callout = `${speedMps.toFixed(1)} m/s • ${Math.round(spinRpm)} RPM`;
  sendC({ type: 'BOWL_RELEASE', release: { speedMps: Number(speedMps.toFixed(2)), aimAngleRad: Number(aimAngleRad.toFixed(4)), lateralOffsetM: Number(state.lateralOffsetM.toFixed(4)), spinRpm: Number(spinRpm.toFixed(1)), loft: 0.04, source: 'touch', clientTimestampMs: nowMs() } });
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
    const t = themeInfo(state.themeColor);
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

let lastHoveredGameId: MinigameId | null = null;
function getHostLaunchTargetGame(): MinigameId {
  return state.hub.myVote ?? state.hub.hoveredGameId ?? lastHoveredGameId ?? 'bowling';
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
        const g = gameInfo(state.hub.countdownGameId);
        big.textContent = `Starting ${g.name} in ${state.hub.countdownSec}s!`;
        sub.textContent = 'Change vote to cancel';
      } else {
        const hovered = state.hub.hoveredGameId ? gameInfo(state.hub.hoveredGameId) : null;
        const myVote = state.hub.myVote ? gameInfo(state.hub.myVote) : null;
        big.textContent = hovered ? `Pointing at: ${hovered.name}` : 'Point at a game & tap!';
        sub.textContent = `Votes: ${state.hub.votedCount}/${state.hub.totalPlayers}${myVote ? ` • Vote: ${myVote.name}` : ''} • Pg ${state.hub.page + 1}/${state.hub.totalPages}`;
      }
    }
    if ($('host-launch-lbl')) {
      const target = gameInfo(getHostLaunchTargetGame());
      setTxt('host-launch-lbl', `👑 HOST LAUNCH: ${target.name.toUpperCase()}`);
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
    const pc = state.hub.postGamePlayAgainCount, mc = state.hub.postGameMainMenuCount, tot = Math.max(1, state.hub.postGameTotalPlayers);
    const v = pc + mc, my = state.hub.myPostGameVote;
    setTxt('pg-status', tot > 1 && v === tot && pc === mc ? `⚖️ Tie (${pc}–${mc})! Flip or Host decides` : tot === 1 ? 'Play Again or Main Menu?' : `Votes: ${v}/${tot}`);
    setTxt('pg-play-count', `${pc}/${tot}`); setTxt('pg-menu-count', `${mc}/${tot}`);
    setTxt('pg-play-sub', my === 'play_again' ? '✓ YOUR VOTE' : 'Tap to vote');
    setTxt('pg-menu-sub', my === 'main_menu' ? '✓ YOUR VOTE' : 'Tap to vote');
    const stylePg = (id: string, on: boolean, hi: string, lo: string, bgOn: string, bgOff: string) => {
      const el = $(id); if (!el) return;
      el.style.borderColor = on ? hi : lo;
      el.style.boxShadow = on ? `0 0 22px ${lo}` : 'none';
      el.style.background = on ? bgOn : bgOff;
    };
    stylePg('pg-play-btn', my === 'play_again', '#4ade80', '#4ade8073', 'linear-gradient(180deg,#16a34ae0,#15803deb)', 'linear-gradient(180deg,#166534b8,#0f172aeb)');
    stylePg('pg-menu-btn', my === 'main_menu', '#38bdf8', '#38bdf873', 'linear-gradient(180deg,#0284c7e0,#0369a1eb)', 'linear-gradient(180deg,#0c4a6eb8,#0f172aeb)');
    const hr = $('pg-host-row'); if (hr) hr.style.display = state.hub.isHost && tot > 1 ? 'grid' : 'none';
    return;
  }

  const g = state.hub.activeGameId;
  const simpleHud: Partial<Record<MinigameId, [string?, string?, string?]>> = {
    clayshooting: [`R${state.frame || 1}/3`, `${state.roll} shell${state.roll === 1 ? '' : 's'}`, `${state.totalScore}`],
    cornhole: [`R${state.frame || 1}/3`, `${state.roll} bag${state.roll === 1 ? '' : 's'}`, `${state.totalScore}`],
    chefflip: [`${state.frame}`, `x${state.roll}`, `${state.totalScore}`],
    rafting: [`#${state.frame || 1}`, `${state.roll}G`, `${state.totalScore}m`],
    sumo: [`R${state.frame || 1}/3`, `${state.roll}W`, `${state.totalScore} KO`],
    jetski: [`#${state.frame || 1}`, `${state.roll}%`, `${state.totalScore}`],
  };
  const sh = g ? simpleHud[g] : undefined;
  if (sh) {
    if (sh[0] !== undefined) setTxt('stat-frame', sh[0]);
    if (sh[1] !== undefined) setTxt('stat-roll', sh[1]);
    if (sh[2] !== undefined) setTxt('stat-score', sh[2]);
    setTxt('callout-text', state.callout);
    return;
  }

  if (g === 'golf') {
    setTxt('stat-frame', `H${state.frame}/5`); setTxt('stat-roll', `Putt ${state.roll || 1}`); setTxt('stat-score', `${state.totalScore}`);
    const ad = $('aim-dot'); if (ad) ad.style.left = `${50 + clamp(state.aimYaw / 0.9, -1, 1) * 44}%`;
    const pf = $('swing-fill'); if (pf) pf.style.width = `${Math.round(state.swingProgress * 100)}%`;
    setTurnPad('golf-pad', 'HOLD & PUTT', 'Aim • Pull & lift', 'AIM LOCKED • PUTT!', 'Swing & release', 'ROUND DONE!'); return;
  }
  if (g === 'archery') {
    setTxt('stat-frame', `R${state.frame}/4`); setTxt('stat-roll', `Arrow ${state.roll || 1}/3`); setTxt('stat-score', `${state.totalScore}`);
    const dot = $('arch-cursor-dot'); if (dot) { const a = archeryEngine.getAim(); dot.style.left = `${(0.5 + a.normX * 0.44) * 100}%`; dot.style.top = `${(0.5 - a.normY * 0.44) * 100}%`; }
    const pf = $('swing-fill'); if (pf) pf.style.width = `${Math.round(state.swingProgress * 100)}%`;
    setTurnPad('archery-pad', 'HOLD TO DRAW BOW', 'Drag • Hold 1s & lift', `DRAWING ${Math.round(state.swingProgress * 100)}%`, 'Keep steady & release'); return;
  }
  if (g === 'tennis') { if (state.turnPhase === 'picking') { updatePointerCursorDom(); return; } setTxt('stat-score', `${state.totalScore}/2`); setTxt('stat-roll', `x${state.frame}`); setTxt('callout-text', state.callout); return; }
  const setStats = (f?: string, r?: string, s?: string) => { if (f) setTxt('stat-frame', f); if (r) setTxt('stat-roll', r); if (s) setTxt('stat-score', s); };
  if (g === 'dogfight') { setStats(undefined, undefined, `${state.totalScore}/3`); setBracketPad('df-pad', 'HOLD TO FIRE', 'Tilt or drag'); return; }
  if (g === 'airhockey') { setStats(undefined, undefined, `${state.totalScore}/7`); setBracketPad('airhockey-pad', 'MOVE MALLET', 'Drag or tilt'); return; }
  if (g === 'shuffleboard') { setStats(`Rd ${state.frame || 1}/2`, `${state.roll}`, `${state.totalScore}`); setTurnPad('shuffle-pad', 'SLIDE PUCK', 'Drag & lift', undefined, undefined, 'DECK DONE!'); return; }
  if (g === 'pingpong') { setStats(`x${state.frame}`, undefined, `${state.totalScore}/11`); setBracketPad('pingpong-pad', (state.inputMode === 'imu' ? state.holding : state.ppPowerMode) ? 'POWER SWING' : 'MOVE & SWIPE', 'Hold+swing for Spin/Smash'); return; }
  if (g === 'boxing') { setStats(`${state.frame || 45}s`, undefined, `${state.totalScore}%`); setBracketPad('boxing-pad', state.holding ? 'GUARD UP' : 'PUNCH ON BEAT!', 'On-beat • Tilt Slip', 'BOUT DONE!'); return; }
  if (g === 'frisbee') { setStats(`H${state.frame || 1}/4`, undefined, `${state.totalScore}`); setTurnPad('frisbee-pad', 'FLICK TO GLIDE', 'Drag aim & lift'); return; }
  if (g === 'curling') { setStats(`End ${state.frame || 1}/2`, `${state.roll}`, `${state.totalScore}`); const sw = state.turnPhase === 'rolling'; setTurnPad('curling-pad', sw ? 'TAP / SHAKE TO SWEEP' : 'SLIDE STONE', sw ? 'Scrub fast!' : 'Drag & lift'); return; }
  if (g === 'baseball') { setStats(`${state.frame || 1}/5`, undefined, `${state.totalScore}`); const rdy = state.turnPhase === 'picking'; setTurnPad('baseball-pad', rdy ? 'TAP WHEN READY!' : state.roll === 2 ? 'GOLDEN BALL • SWING!' : 'SWING BAT', rdy ? 'Step up to bat' : 'Swing on GREEN ring', undefined, undefined, 'DERBY DONE!'); return; }
  if (g === 'chambara') {
    setStats(`Rd ${state.frame || 1}`, undefined, `${state.totalScore}/2`);
    const b = $('ch-sword-dot');
    if (b) {
      const sp = chambaraEngine.getSwordPose();
      const rot = activeTouchGuardAngle === 'horizontal' ? 90 : activeTouchGuardAngle === 'vertical' ? 0 : Math.round(sp.rollRad * 57);
      b.style.left = `${50 + clamp(state.aimYaw / 1.2, -1, 1) * 42}%`;
      b.style.top = `${50 - clamp(sp.pitchRad / 1.1, -1, 1) * 32}%`;
      b.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`;
      b.style.background = state.holding ? '#fbbf24' : 'var(--accent)';
      b.style.width = state.holding ? '14px' : '10px';
    }
    setBracketPad('chambara-pad', state.holding ? 'GUARD ACTIVE' : 'SLASH ANY ANGLE', 'Hold Guard • Slash', 'DUEL DONE!'); return;
  }
  if (g === 'basketball') {
    if (state.turnPhase === 'picking') { updatePointerCursorDom(); setTxt('callout-text', 'Point at a cart to place Money Rack'); return; }
    setStats(`Spot ${state.frame}/5`, state.isMoneyBall ? 'Money' : `Ball ${state.roll || 1}/3`, `${state.totalScore}`);
    setTurnPad('bball-pad', state.isMoneyBall ? 'GRAB GOLDEN BALL' : 'HOLD TO GRAB', 'Hold • Swing up', 'SWING & RELEASE', 'Live swing sets shot'); return;
  }
  if (g === 'darts') {
    setStats(`${state.frame}/5`, `${state.roll || 1}/3`, `${state.totalScore}`);
    const dot = $('dart-cursor-dot'); if (dot) { const a = dartEngine.getAim(); dot.style.left = `${(0.5 + a.normX * 0.44) * 100}%`; dot.style.top = `${(0.5 - a.normY * 0.44) * 100}%`; }
    setTurnPad('dart-pad', 'HOLD & FLICK', 'Aim • Hold & flick', 'AIM LOCKED • FLICK', 'Flick & release', 'DARTS DONE!'); return;
  }

  setTxt('stat-frame', `${state.frame}/10`);
  setTxt('stat-roll', `Roll ${state.roll || '-'}`);
  setTxt('stat-score', String(state.totalScore));
  const sb = $('swing-fill'); if (sb) sb.style.width = `${Math.round((state.calibrated ? state.swingProgress : state.calProgress) * 100)}%`;
  const ad = $('aim-dot'); if (ad) ad.style.left = `${50 + clamp(state.aimYaw / 0.25, -1, 1) * 44}%`;
  const sd = $('spin-dot'); if (sd) sd.style.left = `${50 + clamp(state.spinHint, -1, 1) * 44}%`;
  setTxt('callout-text', state.callout);
  const dbg = $('imu-debug');
  if (dbg) dbg.textContent = latestOrientationDeg ? `ORI α:${Math.round(latestOrientationDeg.alpha)}° β:${Math.round(latestOrientationDeg.beta)}° γ:${Math.round(latestOrientationDeg.gamma)}°` : `α:${state.rawGyro.alpha} β:${state.rawGyro.beta} γ:${state.rawGyro.gamma} °/s`;

  const pad = $('hold-pad');
  if (pad) {
    pad.classList.toggle('active', state.holding || swipeActive);
    const wait = Boolean(state.activePlayerId && state.playerId && state.activePlayerId !== state.playerId);
    const [op, b, h] = state.reconnecting ? ['0.55', 'RECONNECTING...', 'Restoring seat...']
      : state.turnPhase === 'game_over' ? ['1', 'MATCH COMPLETE!', `Score: ${state.totalScore} • Tap Replay`]
      : wait ? ['0.62', `${(state.activePlayerName || 'PLAYER').toUpperCase()}'S TURN`, 'Your turn is up next!']
      : !state.canThrow ? ['0.82', 'WAIT FOR PINS...', 'Resetting pins...']
      : state.inputMode === 'touch' ? ['1', 'SWIPE UP TO BOWL', 'Speed = power • Curve = spin']
      : !state.calibrated ? ['1', `CALIBRATING ${Math.round(state.calProgress * 100)}%`, 'Hold steady facing TV']
      : state.holding ? ['1', 'AIM LOCKED • SWING!', 'Swing & lift thumb to release']
      : ['1', 'HOLD TO BOWL', 'Hold & swing arm'];
    pad.style.opacity = op;
    setTxt('pad-big', b); setTxt('pad-hint', h);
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
    const insecureLan = !window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
    const selChar = getCharacterById(state.characterId);
    const selColor = themeInfo(state.themeColor);
    const charDotsHtml = CHARACTER_CATALOG.map((c) => {
      const tk = isTakenByOther(c.id), sl = state.characterId === c.id;
      return `<button type="button" class="char-dot${sl ? ' selected' : ''}${tk ? ' taken' : ''}" data-char-id="${c.id}" ${tk ? 'disabled' : ''} aria-label="${escapeHtml(c.name)}">${c.emoji}${tk ? '<span class="taken-tag">TAKEN</span>' : ''}</button>`;
    }).join('');
    const colorSwatchesHtml = THEME_META.map(([id, name, hex]) => `<button type="button" class="color-swatch${state.themeColor === id ? ' selected' : ''}" data-theme-color="${id}" style="background:${hex}" title="${name}" aria-label="${name}"></button>`).join('');

    const ro = platform === 'ios' ? ' readonly' : '';
    root.innerHTML = `<div class="screen"><div class="topbar"><div class="brand">AIRSPORTS</div><div class="badges"><div class="badge">Party Controller</div>${fsBtnHtml()}</div></div><div class="join-wrap"><div class="card"><h1 class="title">Pair with TV</h1><p class="sub">Pick your food character &amp; color, then connect!</p><div class="row-2"><div class="field"><label for="room-input">Room Code</label><input id="room-input" class="input code" maxlength="4" autocomplete="off" placeholder="ABCD" value="${escapeHtml(state.roomCode)}"${ro}/></div><div class="field"><label for="name-input">Player Name</label><input id="name-input" class="input" maxlength="16" placeholder="Auto (P1..4)" value="${escapeHtml(state.playerName)}"${ro}/></div></div><div id="rejoin-banner-host">${state.mySeat ? `<div class="rejoin-banner">Welcome back! Seat P${state.mySeat.slot} as ${getCharacterById(state.mySeat.characterId).emoji} ${escapeHtml(state.mySeat.name)}.</div>` : ''}</div><div class="field"><div class="char-carousel"><button id="char-prev-btn" type="button" class="char-nav" aria-label="Previous">◀</button><div class="char-stage"><canvas id="char-preview-canvas"></canvas><span class="char-spin-hint">↻ Drag</span></div><button id="char-next-btn" type="button" class="char-nav" aria-label="Next">▶</button></div><div id="selected-char-label" class="char-name-bar">${escapeHtml(selChar.name)}</div><div class="char-dots">${charDotsHtml}</div></div><div class="field"><label><span>Theme Color</span><span id="selected-color-label" style="color:${selColor.hex}">${escapeHtml(selColor.name)}</span></label><div class="color-row">${colorSwatchesHtml}</div></div><div class="field"><button id="connect-motion-btn" class="btn">Enable Motion &amp; Connect</button></div><div class="field"><button id="connect-touch-btn" class="btn secondary">Connect in Touch-Swipe Mode</button></div>${insecureLan ? '<div class="notice">Motion requires HTTPS over LAN, or use Touch-Swipe Mode.</div>' : ''}${state.errorText ? `<div class="error">${escapeHtml(state.errorText)}</div>` : ''}</div></div></div>`;

    const roomInput = $('room-input') as HTMLInputElement;
    const nameInput = $('name-input') as HTMLInputElement;
    const setRoom = (raw: string) => {
      const norm = normalizeRoomCode(raw).slice(0, 4);
      roomInput.value = state.roomCode = norm;
      if (norm.length === 4) void fetchRoomInfo(norm);
      else { state.takenCharacters = []; state.mySeat = null; updateJoinPickerDom(); }
    };
    const setName = (raw: string) => {
      const v = raw.trim().slice(0, 16);
      nameInput.value = state.playerName = v;
      saveUserPreferences({ playerName: v });
    };
    roomInput.oninput = () => setRoom(roomInput.value);
    nameInput.oninput = () => setName(nameInput.value);
    if (ro) {
      roomInput.onclick = () => { const v = prompt('Room Code (4 letters)', state.roomCode); if (v !== null) setRoom(v); };
      nameInput.onclick = () => { const v = prompt('Player Name', state.playerName); if (v !== null) setName(v); };
    }
    const previewCanvas = $('char-preview-canvas') as HTMLCanvasElement | null;
    if (previewCanvas) charPreview = new CharacterPreview3D(previewCanvas, state.characterId, selColor.hex);

    const selectChar = (id: CharacterId) => {
      if (!isValidCharacterId(id) || isTakenByOther(id)) return;
      state.characterId = id; saveUserPreferences({ characterId: id }); haptics.trigger('hold');
      updateJoinPickerDom(); charPreview?.setCharacter(id, true);
    };
    const stepChar = (dir: -1 | 1) => {
      const n = CHARACTER_CATALOG.length, curIdx = Math.max(0, CHARACTER_CATALOG.findIndex((c) => c.id === state.characterId));
      for (let i = 1; i <= n; i++) { const cand = CHARACTER_CATALOG[(curIdx + dir * i + n) % n]!; if (!isTakenByOther(cand.id)) { selectChar(cand.id); return; } }
    };
    onClick('char-prev-btn', () => stepChar(-1));
    onClick('char-next-btn', () => stepChar(1));
    document.querySelectorAll<HTMLButtonElement>('[data-char-id]').forEach((b) => { b.onclick = () => selectChar(b.dataset['charId'] as CharacterId); });
    document.querySelectorAll<HTMLButtonElement>('[data-theme-color]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset['themeColor'] as ThemeColorId;
        if (!isValidThemeColorId(id)) return;
        state.themeColor = id; saveUserPreferences({ themeColor: id }); applyThemeAccent(); haptics.trigger('hold'); updateJoinPickerDom();
      };
    });

    const doConnect = async (preferredMode: InputMode) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      window.getSelection?.()?.removeAllRanges();
      haptics.unlock(); void wakeLock.enable(); enterFsLock();
      const code = normalizeRoomCode(roomInput.value);
      if (code.length !== 4) { state.errorText = 'Enter a 4-character room code.'; render(); return; }
      state.roomCode = code; state.playerName = nameInput.value.trim(); state.errorText = '';
      if (preferredMode === 'imu') {
        const perm = await requestMotionPermissionsIfNeeded();
        state.sensorStatus = perm; state.inputMode = perm === 'granted' ? 'imu' : 'touch';
        if (perm !== 'granted') state.callout = 'Motion unavailable — Touch Swipe';
      } else state.inputMode = 'touch';
      saveUserPreferences({ ...(state.playerName ? { playerName: state.playerName } : {}), themeColor: state.themeColor, inputMode: preferredMode });
      connectTransport();
    };
    onClick('connect-motion-btn', () => { void doConnect('imu'); });
    onClick('connect-touch-btn', () => { void doConnect('touch'); });
    startRoomPolling();
    return;
  }

  // Play screen
  stopRoomPolling();
  const themeSpec = themeInfo(state.themeColor);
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
        ${fsBtnHtml()}
      </div>
    </div>
  `;

  if (state.hub.mode === 'lobby') {
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hub-lobby-card"><div style="font-size:64px;line-height:1">${isLeader ? '👑 ' : ''}${charSpec.emoji}</div><h1 class="title" style="margin:0">Connected to Party!</h1>${state.hub.isHost ? '<span class="host-pill">👑 PARTY HOST</span>' : `<span class="badge">Room ${escapeHtml(state.roomCode)} • P${state.slot}</span>`}<p class="sub" style="max-width:290px">${state.hub.isHost ? 'Open the Game Menu so everyone can point &amp; vote!' : 'Waiting for Party Host...'}</p>${state.hub.isHost ? '<button id="open-hub-btn" class="btn" style="width:100%;max-width:300px;margin-top:6px">Open Game Menu →</button>' : ''}</div></div>`;
    onClick('open-hub-btn', () => { haptics.unlock(); haptics.trigger('connected'); sendUi('OPEN_HUB'); });
    updateDynamicHud(); return;
  }

  if (state.hub.mode === 'briefing') {
    const g = gameInfo(state.hub.activeGameId ?? 'bowling');
    const steps = g.steps;
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="hub-lobby-card"><div style="font-size:52px;line-height:1">${g.emoji}</div><h1 class="title" style="margin:0">${escapeHtml(g.name)} — Watch TV!</h1><div class="briefing-steps"><div>${steps[0]}</div><div>${steps[1]}</div><div>${steps[2]}</div></div><button id="briefing-ready-btn" class="ready-btn${state.hub.myBriefingReady ? ' ready' : ''}">${state.hub.myBriefingReady ? `✓ READY! Waiting (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})` : `✅ I'M READY! (${state.hub.briefingReadyCount}/${state.hub.briefingTotalPlayers})`}</button>${state.hub.isHost ? `<button id="briefing-start-btn" class="host-launch-btn" style="width:100%;max-width:310px"><span>👑 START ${escapeHtml(g.name.toUpperCase())} NOW</span><small>Begin now</small></button>` : ''}</div></div>`;
    bindExitButton();
    onClick('briefing-ready-btn', () => { haptics.unlock(); haptics.trigger('calibrated'); sendC({ type: 'BRIEFING_READY', ready: !state.hub.myBriefingReady }); });
    onClick('briefing-start-btn', () => { haptics.unlock(); haptics.trigger('connected'); sendUi('START_FROM_BRIEFING'); });
    updateDynamicHud();
    return;
  }

  if (state.hub.mode === 'hub') {
    const ptr = pointerTracker.getPosition();
    const targetGame = gameInfo(getHostLaunchTargetGame());
    root.innerHTML = `<div class="screen">${topbarHtml}<div id="hub-banner" class="hub-banner"><div id="hub-status-big" class="hub-status-big">Point at a game &amp; tap!</div><div id="hub-status-sub" class="hub-status-sub">Votes: ${state.hub.votedCount}/${state.hub.totalPlayers} • Pg ${state.hub.page + 1}/${state.hub.totalPages}</div></div><div id="pointer-pad" class="pointer-pad" role="button" aria-label="Pointer Pad"><div id="hub-cursor-dot" class="pointer-cursor-dot" style="left:${ptr.x * 100}%;top:${ptr.y * 100}%"></div><div style="font-size:40px;line-height:1;margin-bottom:8px">👆</div><div class="pad-big" style="font-size:22px">${state.inputMode === 'imu' ? 'POINT &amp; TAP' : 'DRAG &amp; TAP'}</div><div class="pad-hint">${state.inputMode === 'imu' ? 'Aim phone at TV &amp; tap' : 'Slide thumb &amp; tap'}</div></div><div class="nudge-row"><button id="hub-prev-btn" class="btn secondary small">&#9664; Page</button><button id="hub-center-btn" class="btn secondary small">Center</button><button id="hub-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button><button id="hub-next-btn" class="btn secondary small">Page &#9654;</button></div>${state.hub.isHost ? `<button id="host-launch-btn" class="host-launch-btn"><span id="host-launch-lbl">👑 HOST LAUNCH: ${escapeHtml(targetGame.name.toUpperCase())}</span><small>Start now</small></button>` : ''}</div>`;
    onClick('hub-prev-btn', () => { haptics.unlock(); haptics.trigger('hold'); sendUi('HUB_PREV_PAGE'); });
    onClick('hub-next-btn', () => { haptics.unlock(); haptics.trigger('hold'); sendUi('HUB_NEXT_PAGE'); });
    onClick('hub-center-btn', () => { haptics.unlock(); haptics.trigger('calibrated'); pointerTracker.recenter(); sendPointerPoseNow(); });
    bindModeBtn('hub-mode-btn', () => pointerTracker.recenter());
    onClick('host-launch-btn', () => { haptics.unlock(); haptics.trigger('connected'); sendC({ type: 'HUB_HOST_START', gameId: getHostLaunchTargetGame() }); });
    const pPad = $('pointer-pad');
    if (pPad) {
      let dx0 = 0, dy0 = 0, mv = false;
      const setPtr = (e: PointerEvent) => { const r = pPad.getBoundingClientRect(); pointerTracker.setManualPosition((e.clientX - r.left) / Math.max(1, r.width), (e.clientY - r.top) / Math.max(1, r.height)); };
      pPad.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); pPad.setPointerCapture(e.pointerId); pointerPadDragging = true; dx0 = e.clientX; dy0 = e.clientY; mv = false; pPad.classList.add('active'); if (state.inputMode === 'touch') { setPtr(e); sendPointerPoseNow(); } };
      pPad.onpointermove = (e) => { if (!pointerPadDragging || state.inputMode !== 'touch') return; if (Math.hypot(e.clientX - dx0, e.clientY - dy0) > 10) mv = true; setPtr(e); const n = nowMs(); if (n - lastPointerSendMs >= 28) { lastPointerSendMs = n; sendPointerPoseNow(); } };
      pPad.onpointerup = () => { pointerPadDragging = false; pPad.classList.remove('active'); const cur = pointerTracker.getPosition(); if (!mv || state.inputMode === 'imu') { haptics.trigger('hold'); sendC({ type: 'HUB_CLICK', x: cur.x, y: cur.y }); } };
      pPad.onpointercancel = () => { pointerPadDragging = false; pPad.classList.remove('active'); };
    }
    updateDynamicHud(); return;
  }

  if (state.turnPhase === 'game_over') {
    const gameSpec = gameInfo(state.hub.activeGameId);
    const pgBtn = (id: string, bdr: string, bg: string, ico: string, lbl: string, cid: string, cc: string, sid: string, sc: string) =>
      `<button id="${id}" type="button" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;border-radius:26px;border:3px solid ${bdr};background:${bg};color:#fff;cursor:pointer;padding:16px 10px;font-family:inherit"><span style="font-size:44px;line-height:1">${ico}</span><span style="font-size:18px;font-weight:900;text-align:center">${lbl}</span><span id="${cid}" style="font-size:15px;font-weight:900;padding:4px 12px;border-radius:999px;background:#0f172ab8;color:${cc}">0/1</span><span id="${sid}" style="font-size:11px;font-weight:800;text-transform:uppercase;color:${sc}">Tap to vote</span></button>`;
    root.innerHTML = `<div class="screen">${topbarHtml}<div class="callout" style="font-size:15px;font-weight:900;color:#fde68a">🏆 ${escapeHtml(gameSpec.name)} Complete!</div><div id="pg-status" style="text-align:center;font-size:12px;font-weight:800;color:#cbd5e1;margin-bottom:4px"></div><div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;min-height:240px">${pgBtn('pg-play-btn', '#4ade8080', 'linear-gradient(180deg,#166534b8,#0f172aeb)', '🔄', 'PLAY AGAIN', 'pg-play-count', '#86efac', 'pg-play-sub', '#bbf7d0')}${pgBtn('pg-menu-btn', '#38bdf880', 'linear-gradient(180deg,#0c4a6eb8,#0f172aeb)', '🏠', 'MAIN MENU', 'pg-menu-count', '#7dd3fc', 'pg-menu-sub', '#bae6fd')}</div><div id="pg-host-row" style="display:${state.hub.isHost && state.hub.postGameTotalPlayers > 1 ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:10px;margin-top:4px"><button id="pg-host-play" class="btn small" style="background:#f59e0b;color:#0f172a;font-weight:900">👑 Force Again</button><button id="pg-host-menu" class="btn secondary small" style="border-color:#fbbf24;color:#fde68a;font-weight:900">👑 Force Menu</button></div></div>`;
    bindExitButton();
    onClick('pg-play-btn', () => { haptics.unlock(); haptics.trigger('hold'); sendC({ type: 'POSTGAME_VOTE', choice: 'play_again' }); });
    onClick('pg-menu-btn', () => { haptics.unlock(); haptics.trigger('hold'); sendC({ type: 'POSTGAME_VOTE', choice: 'main_menu' }); });
    onClick('pg-host-play', () => { haptics.unlock(); haptics.trigger('calibrated'); sendC({ type: 'POSTGAME_HOST_OVERRIDE', choice: 'play_again' }); });
    onClick('pg-host-menu', () => { haptics.unlock(); haptics.trigger('calibrated'); sendC({ type: 'POSTGAME_HOST_OVERRIDE', choice: 'main_menu' }); });
    updateDynamicHud();
    return;
  }

  const g = state.hub.activeGameId;
  if (g === 'darts') {
    const a = dartEngine.getAim();
    const target = `<div style="position:relative;width:136px;height:136px;border-radius:999px;border:3px solid #fbbf248c;background:radial-gradient(circle,#dc2626 0 12%,#16a34a 12% 24%,#1e293b 24% 62%,#dc2626 62% 72%,#0f172a 72%);margin-bottom:10px;pointer-events:none"><div id="dart-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + a.normX * 0.44) * 100}%;top:${(0.5 - a.normY * 0.44) * 100}%;width:18px;height:18px"></div></div>`;
    const p = mountSport(root, topbarHtml, [['Round', 'stat-frame', `${state.frame}/5`], ['Dart', 'stat-roll', `${state.roll}/3`], ['Score', 'stat-score', `${state.totalScore}`]], 'dart-pad', target, state.inputMode === 'imu' ? 'HOLD &amp; FLICK' : 'DRAG &amp; TAP', 'Aim • Hold &amp; flick', () => { haptics.unlock(); haptics.trigger('calibrated'); dartEngine.recenter(); updateDynamicHud(); }, () => dartEngine.recenter());
    if (p) {
      let dr = false;
      const aimAt = (e: PointerEvent) => { const [x, y] = padNorm(p, e); const nx = clamp(x * 1.45, -1, 1), ny = clamp(-y * 1.45, -1, 1); dartEngine.setManualAim(nx, ny); return [nx, ny] as const; };
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return; p.setPointerCapture(e.pointerId); if (state.inputMode === 'imu') { state.holding = true; haptics.trigger('hold'); } else { dr = true; const [nx, ny] = aimAt(e); emitAimPose(0, nx, ny); } updateDynamicHud(); };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; const [nx, ny] = aimAt(e); sendPoseThrottle(26, 0, nx, ny); updateDynamicHud(); };
      p.onpointerup = () => { if (state.inputMode === 'imu') state.holding = false; else if (dr) { dr = false; if (state.canThrow) { const cur = dartEngine.getAim(); haptics.trigger('release'); sendC({ type: 'DART_RELEASE', release: { aimX: cur.aimX, aimY: cur.aimY, power: 0.74, stability: 0.78, source: 'touch', clientTimestampMs: nowMs() } }); } } updateDynamicHud(); };
      p.onpointercancel = () => { state.holding = dr = false; updateDynamicHud(); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'golf') {
    const meters = '<div class="meters"><div class="meter-row"><span>AIM</span><div class="bar"><div id="aim-dot" class="aim-dot" style="left:50%"></div></div></div><div class="meter-row"><span>PWR</span><div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div></div></div>';
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="golf-left-btn" class="btn secondary small">&#9664;</button><button id="golf-right-btn" class="btn secondary small">&#9654;</button></div>';
    const p = mountSport(root, topbarHtml, [['Hole', 'stat-frame', `H${state.frame}/5`], ['Putt', 'stat-roll', `${state.roll}`], ['Total', 'stat-score', `${state.totalScore}`]], 'golf-pad', '⛳', 'PUTT', 'Drag aim • Pull &amp; lift', () => { haptics.unlock(); haptics.trigger('calibrated'); golfEngine.recenter(0); state.aimYaw = 0; updateDynamicHud(); }, () => golfEngine.recenter(0), meters + extra);
    const sendG = () => emitAimPose(0, golfEngine.getAimAngle(), 0, state.swingProgress, 0, state.holding ? 'downswing' : 'aiming');
    const nudgeG = (d: number) => { haptics.unlock(); haptics.trigger('hold'); state.aimYaw = golfEngine.nudgeAim(d); sendG(); updateDynamicHud(); };
    onClick('golf-left-btn', () => nudgeG(0.14));
    onClick('golf-right-btn', () => nudgeG(-0.14));
    if (p) {
      let dr = false, sx = 0, sy = 0, sa = 0;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return; p.setPointerCapture(e.pointerId); state.holding = true; haptics.trigger('hold'); if (state.inputMode === 'touch') { dr = true; sx = e.clientX; sy = e.clientY; sa = golfEngine.getAimAngle(); state.swingProgress = 0.25; } updateDynamicHud(); };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; const na = sa - ((e.clientX - sx) / 180) * 0.65; golfEngine.setAimAngle(na); state.aimYaw = na; state.swingProgress = clamp(0.2 + Math.abs(e.clientY - sy) / 160, 0.2, 1); sendPoseThrottle(26, 0, na, 0, state.swingProgress, 0, 'downswing'); updateDynamicHud(); };
      p.onpointerup = () => { state.holding = false; if (dr && state.inputMode === 'touch') { dr = false; const pw = clamp(state.swingProgress, 0.25, 1); state.swingProgress = 0; if (state.canThrow) { haptics.trigger('release'); sendC({ type: 'GOLF_PUTT', putt: { aimAngleRad: golfEngine.getAimAngle(), power: pw, source: 'touch', clientTimestampMs: nowMs() } }); } } updateDynamicHud(); };
      p.onpointercancel = () => { state.holding = dr = false; state.swingProgress = 0; updateDynamicHud(); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'archery') {
    const a = archeryEngine.getAim();
    const target = `<div style="position:relative;width:136px;height:136px;border-radius:999px;background:radial-gradient(circle,#facc15 0 20%,#dc2626 20% 40%,#0284c7 40% 60%,#1e293b 60% 80%,#f8fafc 80%);margin-bottom:10px;pointer-events:none;border:2px solid #facc1580"><div id="arch-cursor-dot" class="pointer-cursor-dot" style="left:${(0.5 + a.normX * 0.44) * 100}%;top:${(0.5 - a.normY * 0.44) * 100}%;width:18px;height:18px"></div></div>`;
    const meters = '<div class="meters"><div class="meter-row"><span>DRAW</span><div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div></div></div>';
    const p = mountSport(root, topbarHtml, [['Rd', 'stat-frame', `R${state.frame}/4`], ['Arrow', 'stat-roll', `${state.roll}/3`], ['Pts', 'stat-score', `${state.totalScore}`]], 'archery-pad', target, 'DRAW BOW', 'Drag • Hold 1s &amp; lift', () => { haptics.unlock(); haptics.trigger('calibrated'); archeryEngine.recenter(); updateDynamicHud(); }, () => archeryEngine.recenter(), meters);
    if (p) {
      let tm: number | null = null, hs = 0, dr = false;
      const sendA = () => { const cur = archeryEngine.getAim(); emitAimPose(0, cur.normX, cur.normY, state.swingProgress, 0, state.holding ? 'backswing' : 'aiming'); };
      const clr = () => { if (tm !== null) { clearInterval(tm); tm = null; } };
      p.onpointerdown = (e) => {
        e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return;
        p.setPointerCapture(e.pointerId); state.holding = true; haptics.trigger('hold');
        if (state.inputMode === 'touch') {
          dr = true; hs = nowMs(); state.swingProgress = 0.1;
          const [x, y] = padNorm(p, e); archeryEngine.setManualAim(x, -y);
          clr(); tm = window.setInterval(() => { if (!dr) return; state.swingProgress = clamp((nowMs() - hs) / 950, 0.1, 1); sendA(); updateDynamicHud(); }, 45);
        }
        updateDynamicHud();
      };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; const [x, y] = padNorm(p, e); archeryEngine.setManualAim(x, -y); sendA(); updateDynamicHud(); };
      p.onpointerup = () => { state.holding = false; clr(); if (dr && state.inputMode === 'touch') { dr = false; const pw = clamp(state.swingProgress, 0.35, 1); state.swingProgress = 0; if (state.canThrow) { const cur = archeryEngine.getAim(); haptics.trigger('release'); sendC({ type: 'ARCHERY_RELEASE', release: { aimX: cur.aimX, aimY: cur.aimY, drawPower: pw, stability: 1, source: 'touch', clientTimestampMs: nowMs() } }); } } updateDynamicHud(); };
      p.onpointercancel = () => { state.holding = dr = false; state.swingProgress = 0; clr(); updateDynamicHud(); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'cornhole') {
    const p = mountSport(root, topbarHtml, [['Round', 'stat-frame', `R${state.frame || 1}/3`], ['Bags', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], 'ch-pad', '🫘', state.canThrow ? 'HOLD &amp; TOSS' : 'WAIT', state.inputMode === 'imu' ? 'Swing low' : 'Swipe up', () => cornholeEngine.recenter());
    if (p) {
      let sx = 0, sy = 0, st = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); state.holding = dr = true; sx = e.clientX; sy = e.clientY; st = nowMs(); };
      p.onpointermove = (e) => {
        if (!dr || state.inputMode !== 'touch') return;
        const ax = clamp(padNorm(p, e)[0] * 0.36, -0.38, 0.38);
        cornholeEngine.setManualAim(ax, 0);
        if (state.canThrow) sendPoseThrottle(28, 0, ax, 0, 0.55, 0, 'backswing');
      };
      p.onpointerup = (e) => {
        state.holding = false; if (!dr) return; dr = false;
        if (!state.canThrow || state.inputMode === 'imu') return;
        const dy = sy - e.clientY; if (dy < 24) return;
        const pwr = clamp(0.24 + (dy / Math.max(90, nowMs() - st)) * 0.42 + dy / 520, 0.24, 1);
        haptics.trigger('release');
        sendC({ type: 'CORNHOLE_TOSS', toss: cornholeEngine.createTouchToss(pwr, clamp(((e.clientX - sx) / 150) * 0.36, -0.38, 0.38)) });
      };
      p.onpointercancel = () => { state.holding = dr = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'dogfight') {
    const p = mountSport(root, topbarHtml, [['Balloons', 'stat-score', `${state.totalScore}/3`]], 'df-pad', '✈️', 'HOLD TO FIRE', state.inputMode === 'imu' ? 'Tilt • Hold' : 'Drag • Hold', () => dogfightEngine.recenter());
    if (p) {
      let dr = false;
      const sendDf = (e: PointerEvent) => {
        const [x, y] = padNorm(p, e);
        const o = dogfightEngine.setManualInput(x, -y);
        if (state.canThrow) sendPoseThrottle(24, o.roll, 0, o.pitch);
      };
      const stop = () => { if (!dr) return; dr = state.holding = false; sendC({ type: 'DOGFIGHT_FIRE', firing: false }); };
      p.onpointerdown = (e) => {
        e.preventDefault(); haptics.unlock();
        if (state.bracket) { if (state.hub.isHost) sendUi('START_GAME'); return; }
        p.setPointerCapture(e.pointerId); state.holding = dr = true;
        sendC({ type: 'DOGFIGHT_FIRE', firing: true });
        if (state.inputMode === 'touch') sendDf(e);
      };
      p.onpointermove = (e) => { if (dr && state.inputMode === 'touch') sendDf(e); };
      p.onpointerup = p.onpointercancel = p.onlostpointercapture = stop;
      window.addEventListener('blur', stop, { once: true });
    }
    updateDynamicHud(); return;
  }

  if (g === 'chefflip') {
    const p = mountSport(root, topbarHtml, [['Dishes', 'stat-frame', `${state.frame}`], ['Combo', 'stat-roll', `x${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], 'cf-pad', '🍳', state.inputMode === 'imu' ? 'FLICK UP' : 'SWIPE UP', 'Tilt pan', () => chefflipEngine.recenter());
    if (p) {
      let sx = 0, sy = 0, st = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; sx = e.clientX; sy = e.clientY; st = nowMs(); };
      p.onpointermove = (e) => {
        if (!dr || state.inputMode !== 'touch') return;
        const [tx, ty] = padNorm(p, e);
        chefflipEngine.setManualTilt(tx, ty);
        if (state.canThrow) sendPoseThrottle(28, tx, 0, ty);
      };
      p.onpointerup = (e) => {
        if (!dr) return; dr = false;
        if (state.inputMode === 'imu' || !state.canThrow) return;
        const dy = sy - e.clientY; if (dy < 42) return;
        const pw = clamp(0.4 + (dy / Math.max(90, nowMs() - st)) * 0.45 + dy / 520, 0.4, 1);
        haptics.trigger('release');
        sendC({ type: 'CHEFFLIP_FLIP', flip: chefflipEngine.createTouchFlip(pw, pw >= 0.85 ? 3 : pw >= 0.65 ? 2 : 1, clamp((e.clientX - sx) / 150, -1, 1), -0.2) });
      };
      p.onpointercancel = () => { dr = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'rafting') {
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="rf-l" class="btn">◀ PADDLE L</button><button id="rf-r" class="btn">PADDLE R ▶</button></div>';
    const rp = mountSport(root, topbarHtml, [['Rank', 'stat-frame', `#${state.frame || 1}`], ['Gates', 'stat-roll', `${state.roll}G`], ['Dist', 'stat-score', `${state.totalScore}m`]], 'rf-pad', '🛶', 'ROW L / R', state.inputMode === 'imu' ? 'Dip L/R' : 'Tap L &amp; R', () => raftingEngine.recenter(), undefined, extra);
    const stroke = (side: 'left' | 'right') => { haptics.unlock(); haptics.trigger('hold'); if (state.canThrow) sendC({ type: 'RAFTING_STROKE', stroke: raftingEngine.createTouchStroke(side, 0.92) }); };
    const rl = $('rf-l'), rr = $('rf-r');
    if (rl) rl.onpointerdown = (e) => { e.preventDefault(); stroke('left'); };
    if (rr) rr.onpointerdown = (e) => { e.preventDefault(); stroke('right'); };
    if (rp) rp.onpointerdown = (e) => { e.preventDefault(); stroke(padNorm(rp, e)[0] < 0 ? 'left' : 'right'); };
    updateDynamicHud(); return;
  }

  if (g === 'sumo') {
    const extra = '<button id="sm-shove" class="btn" style="background:#f97316;color:#fff;font-weight:900">💥 SHOVE!</button>';
    const p = mountSport(root, topbarHtml, [['Round', 'stat-frame', `R${state.frame || 1}/3`], ['Wins', 'stat-roll', `${state.roll}W`], ['KOs', 'stat-score', `${state.totalScore} KO`]], 'sm-pad', '🤼', state.inputMode === 'imu' ? 'TILT &amp; THRUST' : 'DRAG TO MOVE', 'Stay on plate!', () => sumoEngine.recenter(), undefined, extra);
    const sb = $('sm-shove');
    if (sb) sb.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); haptics.trigger('release'); if (state.canThrow) sendC({ type: 'SUMO_SHOVE', shove: sumoEngine.createTouchShove() }); };
    if (p) {
      let dr = false;
      const push = (e: PointerEvent) => { const [mx, mz] = padNorm(p, e); sumoEngine.setManualMove(mx, mz); if (state.canThrow) sendPoseThrottle(24, mx, 0, mz); };
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; if (state.inputMode === 'touch') push(e); };
      p.onpointermove = (e) => { if (dr && state.inputMode === 'touch') push(e); };
      p.onpointerup = p.onpointercancel = () => { if (!dr) return; dr = false; sumoEngine.setManualMove(0, 0); emitAimPose(0, 0, 0); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'jetski') {
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="js-jmp" class="btn" style="background:#facc15;color:#0f172a;font-weight:900">🌊 JUMP</button><button id="js-bst" class="btn" style="background:#0284c7;color:#fff;font-weight:900">⚡ BOOST</button></div>';
    const p = mountSport(root, topbarHtml, [['Rank', 'stat-frame', `#${state.frame || 1}`], ['Boost', 'stat-roll', `${state.roll}%`], ['Pts', 'stat-score', `${state.totalScore}`]], 'js-pad', '🚤', state.inputMode === 'imu' ? 'TILT &amp; FLICK UP' : 'DRAG L/R', 'Jump crests!', () => jetskiEngine.recenter(), undefined, extra);
    const fire = (kind: 'jump' | 'boost') => { haptics.unlock(); haptics.trigger('release'); if (state.canThrow) sendC({ type: 'JETSKI_ACTION', action: jetskiEngine.createTouchAction(kind, 0.92) }); };
    const jb = $('js-jmp'), bb = $('js-bst');
    if (jb) jb.onpointerdown = (e) => { e.preventDefault(); fire('jump'); };
    if (bb) bb.onpointerdown = (e) => { e.preventDefault(); fire('boost'); };
    if (p) {
      let dr = false;
      const push = (e: PointerEvent) => { const st = padNorm(p, e)[0]; jetskiEngine.setManualInput(st, 0.95); if (state.canThrow) sendPoseThrottle(24, st, 0, 0, 0.95); };
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; if (state.inputMode === 'touch') push(e); };
      p.onpointermove = (e) => { if (dr && state.inputMode === 'touch') push(e); };
      p.onpointerup = p.onpointercancel = () => { if (!dr) return; dr = false; jetskiEngine.setManualInput(0, 0.9); emitAimPose(0, 0, 0, 0.9); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'clayshooting') {
    const p = mountSport(root, topbarHtml, [['Round', 'stat-frame', `R${state.frame || 1}/3`], ['Shells', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], 'clay-pad', '🎯', 'AIM &amp; FIRE', 'Zero spread • Tap fires', () => clayEngine.recenter());
    if (p) {
      let sx = 0, sy = 0, dr = false, mv = false;
      const push = (e: PointerEvent) => { const [x, y] = padNorm(p, e); const o = clayEngine.setManualAim(x, -y); sendPoseThrottle(24, o.normX, 0, o.normY); };
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; sx = e.clientX; sy = e.clientY; mv = false; if (state.inputMode === 'touch') push(e); };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) mv = true; push(e); };
      p.onpointerup = () => { dr = false; if (!mv || state.inputMode === 'imu') { const a = clayEngine.getAim(); haptics.trigger('release'); sendC({ type: 'CLAY_SHOT', shot: { aimX: a.normX, aimY: a.normY, source: state.inputMode === 'imu' ? 'imu' : 'touch', clientTimestampMs: nowMs() } }); } };
      p.onpointercancel = () => { dr = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'airhockey') {
    const p = mountSport(root, topbarHtml, [['Goals', 'stat-score', `${state.totalScore}/7`]], 'airhockey-pad', '🏒', 'MALLET', 'Drag or tilt', () => airhockeyEngine.recenter());
    if (p) {
      let dr = false;
      const push = (e: PointerEvent) => { const [x, y] = padNorm(p, e); const o = airhockeyEngine.setManualPosition(x, -y); if (state.canThrow) sendPoseThrottle(20, o.normX, 0, o.normY); };
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.bracket && state.hub.isHost) { sendUi('START_GAME'); return; } p.setPointerCapture(e.pointerId); dr = true; if (state.inputMode === 'touch') push(e); };
      p.onpointermove = (e) => { if (dr && state.inputMode === 'touch') push(e); };
      p.onpointerup = p.onpointercancel = () => { dr = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'tennis') {
    if (state.turnPhase === 'picking') {
      root.innerHTML = `<div class="screen">${topbarHtml}<div class="callout" style="color:#d9f99d;font-weight:900">Tap a box on TV</div><div id="pointer-pad" class="pointer-pad"><div id="hub-cursor-dot" class="pointer-cursor-dot" style="background:#bef264;left:50%;top:50%"></div><div class="pad-big" style="font-size:19px">PICK TEAM</div><div class="pad-hint">Drag &amp; tap</div></div>${state.hub.isHost ? '<button id="tn-start" class="btn" style="background:#84cc16;color:#0f172a;font-weight:900">Start 2v2</button>' : ''}</div>`;
      bindExitButton();
      onClick('tn-start', () => { haptics.unlock(); sendC({ type: 'TENNIS_START_MATCH' }); });
      const p = $('pointer-pad');
      if (p) {
        let sx = 0, sy = 0, mv = false, dr = false;
        const setP = (e: PointerEvent) => { const r = p.getBoundingClientRect(); pointerTracker.setManualPosition((e.clientX - r.left) / Math.max(1, r.width), (e.clientY - r.top) / Math.max(1, r.height)); };
        p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); dr = true; sx = e.clientX; sy = e.clientY; mv = false; if (state.inputMode === 'touch') { setP(e); sendPointerPoseNow(); } };
        p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) mv = true; setP(e); const n = nowMs(); if (n - lastPointerSendMs >= 28) { lastPointerSendMs = n; sendPointerPoseNow(); } };
        p.onpointerup = () => { dr = false; const c = pointerTracker.getPosition(); if (!mv || state.inputMode === 'imu') { haptics.trigger('hold'); sendC({ type: 'HUB_CLICK', x: c.x, y: c.y }); } };
      }
      updateDynamicHud(); return;
    }
    const p = mountSport(root, topbarHtml, [['Rally', 'stat-roll', `x${state.frame}`], ['Games', 'stat-score', `${state.totalScore}/2`]], 'tennis-pad', '🎾', 'SWING', 'L/R Drive • Up Lob • Down Smash', () => tennisEngine.recenter());
    if (p) {
      let sx = 0, sy = 0, st = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); state.holding = dr = true; sx = e.clientX; sy = e.clientY; st = nowMs(); };
      p.onpointermove = (e) => { if (dr && state.inputMode === 'touch') sendPoseThrottle(28, padNorm(p, e)[0]); };
      p.onpointerup = (e) => {
        state.holding = false; if (!dr) return; dr = false;
        if (state.inputMode !== 'touch' || !state.canThrow) return;
        const dx = e.clientX - sx, dy = e.clientY - sy, dist = Math.hypot(dx, dy);
        const shotType = dy < -48 && Math.abs(dx) < 60 ? 'lob' : (dist < 18 || dy > 52) ? 'smash' : dx >= 0 ? 'forehand' : 'backhand';
        haptics.trigger('release');
        sendC({ type: 'TENNIS_SWING', swing: { aimX: clamp(dx / 150, -0.9, 0.9), power: clamp(0.55 + (dist / Math.max(80, nowMs() - st)) * 0.25, 0.5, 1), shotType, spin: clamp(dx / 240, -0.6, 0.6), source: 'touch', clientTimestampMs: nowMs() } });
      };
      p.onpointercancel = () => { state.holding = dr = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'shuffleboard') {
    const p = mountSport(root, topbarHtml, [['Rd', 'stat-frame', `${state.frame || 1}/2`], ['Pucks', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], 'shuffle-pad', '🪙', '🪙 SLIDE!', 'Drag &amp; lift', () => curlingEngine.recenter());
    if (p) {
      let sx = 0, sy = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return; p.setPointerCapture(e.pointerId); state.holding = true; if (state.inputMode === 'touch') { dr = true; sx = e.clientX; sy = e.clientY; state.swingProgress = 0.69; } };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; const aim = clamp(((e.clientX - sx) / 220) * 0.22, -0.22, 0.22); curlingEngine.setAimAngle(aim); state.swingProgress = clamp(0.35 + Math.abs(sy - e.clientY) / 260, 0.35, 1); sendPoseThrottle(28, 0, aim, 0, state.swingProgress, 0, 'downswing'); };
      p.onpointerup = () => { state.holding = false; if (dr && state.inputMode === 'touch') { dr = false; const pwr = clamp(state.swingProgress, 0.35, 1); state.swingProgress = 0; if (state.canThrow) { haptics.trigger('release'); sendC({ type: 'SHUFFLEBOARD_SLIDE', slide: { aimAngleRad: curlingEngine.getAimAngle(), power: pwr, source: 'touch', clientTimestampMs: nowMs() } }); } } };
      p.onpointercancel = () => { state.holding = dr = false; state.swingProgress = 0; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'pingpong') {
    const r = state.handedness === 'right';
    const hi = 'background:#0ea5e9;color:#0f172a;font-weight:900';
    const extra = `<div class="nudge-row" style="grid-template-columns:1fr 1fr 1fr"><button id="pp-hand-right" class="btn ${r ? '' : 'secondary'} small" style="${r ? hi : ''}">Right</button><button id="pp-hand-left" class="btn ${!r ? '' : 'secondary'} small" style="${!r ? hi : ''}">Left</button><button id="pp-power-btn" class="btn ${state.ppPowerMode ? '' : 'secondary'} small" style="${state.ppPowerMode ? 'background:#f59e0b;color:#0f172a;font-weight:900' : ''}">Smash</button></div>`;
    const p = mountSport(root, topbarHtml, [['Rally', 'stat-frame', `x${state.frame}`], ['Pts', 'stat-score', `${state.totalScore}/11`]], 'pingpong-pad', '🏓', 'MOVE &amp; SWIPE', 'Hold + swing for Spin/Smash', () => { haptics.unlock(); haptics.trigger('calibrated'); pingpongEngine.recenter(); emitAimPose(0, 0, 0, state.ppPowerMode ? 1 : 0, 1); }, () => { pingpongEngine.reset(); pingpongEngine.setHandedness(state.handedness); }, extra);
    const applyHand = (h: PingPongHandedness) => { haptics.unlock(); haptics.trigger('calibrated'); state.handedness = h; pingpongEngine.setHandedness(h); saveUserPreferences({ handedness: h }); sendC({ type: 'PINGPONG_HANDEDNESS', handedness: h }); render(); };
    onClick('pp-hand-right', () => applyHand('right'));
    onClick('pp-hand-left', () => applyHand('left'));
    onClick('pp-power-btn', () => { haptics.unlock(); state.ppPowerMode = !state.ppPowerMode; haptics.trigger(state.ppPowerMode ? 'hold' : 'calibrated'); render(); });
    if (p) {
      let sx = 0, sy = 0, lx = 0, dn = false;
      const sendPose = (px: number, yaw: number, pw: boolean) => emitAimPose(px, yaw, 0, pw ? 1 : 0, px * (state.handedness === 'right' ? 1 : -1) >= -0.02 ? 1 : -1, pw ? 'downswing' : 'aiming', 0, yaw * 0.4);
      p.onpointerdown = (e) => {
        e.preventDefault(); haptics.unlock();
        if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; }
        if (state.bracket) { if (state.hub.isHost) sendUi('START_GAME'); return; }
        p.setPointerCapture(e.pointerId);
        if (state.inputMode === 'imu') { state.holding = true; haptics.trigger('hold'); updateDynamicHud(); return; }
        dn = true; sx = e.clientX; sy = e.clientY; lx = clamp(padNorm(p, e)[0], -0.95, 0.95); sendPose(lx, 0, state.ppPowerMode);
      };
      p.onpointermove = (e) => {
        if (!dn || state.inputMode !== 'touch') return;
        lx = clamp(padNorm(p, e)[0], -0.95, 0.95);
        const n = nowMs(); if (n - lastImuSendMs >= 16) { lastImuSendMs = n; sendPose(lx, clamp((e.clientX - sx) / 180, -0.85, 0.85), state.ppPowerMode); }
      };
      p.onpointerup = (e) => {
        if (state.inputMode === 'imu') { state.holding = false; updateDynamicHud(); return; }
        if (!dn) return; dn = false;
        const dx = e.clientX - sx, dy = sy - e.clientY, hs = state.handedness === 'right' ? 1 : -1;
        const isPower = state.ppPowerMode || dy > 95;
        haptics.trigger(isPower ? 'hold' : 'release');
        sendC({ type: 'PINGPONG_STROKE', stroke: { aimX: clamp(dx / 140, -1.08, 1.08), power: clamp(0.62 + Math.hypot(dx, dy) / 360, 0.55, 1), spin: clamp(dx / 200, -0.95, 0.95), topspin: isPower ? 0.82 : 0.3, strokeSide: (Math.abs(dx) >= 24 ? dx * hs >= 0 : lx * hs >= -0.08) ? 'forehand' : 'backhand', powerModifier: isPower, paddleX: lx, handedness: state.handedness, source: 'touch', clientTimestampMs: nowMs() } });
      };
      p.onpointercancel = () => { dn = state.holding = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'boxing') {
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="bx-dodge-btn" class="btn secondary small">Slip</button><button id="bx-guard-btn" class="btn secondary small">Guard</button></div>';
    const p = mountSport(root, topbarHtml, [['Bell', 'stat-frame', `${state.frame || 60}s`], ['HP', 'stat-score', `${state.totalScore}%`]], 'boxing-pad', '🥊', '🥊 PUNCH!', 'On-beat • Tilt Slip', () => boxingEngine.reset(), undefined, extra);
    const sendBox = (action: BoxingActionPayload) => sendC({ type: 'BOXING_ACTION', action });
    let dtog = false;
    onClick('bx-dodge-btn', () => { haptics.trigger('hold'); dtog = !dtog; sendBox({ kind: dtog ? 'dodge_left' : 'dodge_right', source: 'touch', clientTimestampMs: nowMs() }); });
    const gb = $('bx-guard-btn');
    if (gb) {
      gb.onpointerdown = (e) => { e.preventDefault(); state.holding = true; sendBox({ kind: 'guard', guardActive: true, source: 'touch', clientTimestampMs: nowMs() }); updateDynamicHud(); };
      gb.onpointerup = gb.onpointercancel = () => { if (!state.holding) return; state.holding = false; sendBox({ kind: 'guard', guardActive: false, source: 'touch', clientTimestampMs: nowMs() }); updateDynamicHud(); };
    }
    if (p) {
      let sx = 0, sy = 0, dn = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (state.bracket) { if (state.hub.isHost) sendUi('START_GAME'); return; } p.setPointerCapture(e.pointerId); if (state.inputMode === 'imu') state.holding = true; else { dn = true; sx = e.clientX; sy = e.clientY; } };
      p.onpointerup = (e) => { if (state.inputMode === 'imu') { state.holding = false; return; } if (!dn) return; dn = false; const dx = e.clientX - sx, dy = sy - e.clientY; haptics.trigger('release'); sendBox({ kind: dy > 28 ? 'uppercut' : dx > 22 ? 'hook_right' : 'jab_left', power: 0.92, source: 'touch', clientTimestampMs: nowMs() }); };
      p.onpointercancel = () => { dn = state.holding = false; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'frisbee') {
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="fr-tilt-l" class="btn secondary small">↙ L</button><button id="fr-tilt-r" class="btn secondary small">↘ R</button></div>';
    const p = mountSport(root, topbarHtml, [['Hole', 'stat-frame', `${state.frame || 1}/4`], ['Pts', 'stat-score', `${state.totalScore}`]], 'frisbee-pad', '🥏', '🥏 FLICK!', 'Drag aim &amp; lift', () => frisbeeEngine.recenter(), undefined, extra);
    const sendFr = () => emitAimPose(0, frisbeeEngine.getAimAngle(), 0, state.swingProgress, 0, state.holding ? 'downswing' : 'aiming', 0, frisbeeEngine.getTilt());
    onClick('fr-tilt-l', () => { frisbeeEngine.setTilt(frisbeeEngine.getTilt() - 0.18); sendFr(); });
    onClick('fr-tilt-r', () => { frisbeeEngine.setTilt(frisbeeEngine.getTilt() + 0.18); sendFr(); });
    if (p) {
      let sx = 0, sy = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return; p.setPointerCapture(e.pointerId); state.holding = true; if (state.inputMode === 'touch') { dr = true; sx = e.clientX; sy = e.clientY; state.swingProgress = 0.65; } };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; frisbeeEngine.setAimAngle(clamp(((e.clientX - sx) / 220) * 0.5, -0.5, 0.5)); state.swingProgress = clamp(0.35 + Math.abs(sy - e.clientY) / 260, 0.35, 1); const n = nowMs(); if (n - lastImuSendMs >= 28) { lastImuSendMs = n; sendFr(); } };
      p.onpointerup = () => { state.holding = false; if (dr && state.inputMode === 'touch') { dr = false; const pwr = clamp(state.swingProgress, 0.35, 1); state.swingProgress = 0; if (state.canThrow) { haptics.trigger('release'); sendC({ type: 'FRISBEE_THROW', throwPayload: { aimAngleRad: frisbeeEngine.getAimAngle(), power: pwr, tiltRad: frisbeeEngine.getTilt(), source: 'touch', clientTimestampMs: nowMs() } }); } } };
      p.onpointercancel = () => { state.holding = dr = false; state.swingProgress = 0; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'curling') {
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="cur-curl-l" class="btn secondary small">↺ L</button><button id="cur-curl-r" class="btn secondary small">↻ R</button></div>';
    const p = mountSport(root, topbarHtml, [['End', 'stat-frame', `${state.frame || 1}/2`], ['Stones', 'stat-roll', `${state.roll}`], ['Pts', 'stat-score', `${state.totalScore}`]], 'curling-pad', '🥌', '🥌 SLIDE!', 'Drag &amp; lift • Tap sweep', () => curlingEngine.recenter(), undefined, extra);
    onClick('cur-curl-l', () => { curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() - 0.35); emitAimPose(0, curlingEngine.getAimAngle(), 0, 0, curlingEngine.getCurlSpin()); });
    onClick('cur-curl-r', () => { curlingEngine.setCurlSpin(curlingEngine.getCurlSpin() + 0.35); emitAimPose(0, curlingEngine.getAimAngle(), 0, 0, curlingEngine.getCurlSpin()); });
    if (p) {
      let sx = 0, sy = 0, dr = false;
      p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (state.turnPhase === 'rolling' && state.canThrow) { haptics.trigger('hold'); sendC({ type: 'CURLING_SWEEP', intensity: 0.95 }); return; } if (!state.canThrow) return; p.setPointerCapture(e.pointerId); state.holding = true; if (state.inputMode === 'touch') { dr = true; sx = e.clientX; sy = e.clientY; state.swingProgress = 0.67; } };
      p.onpointermove = (e) => { if (!dr || state.inputMode !== 'touch') return; const aim = clamp(((e.clientX - sx) / 220) * 0.22, -0.22, 0.22); curlingEngine.setAimAngle(aim); state.swingProgress = clamp(0.35 + Math.abs(sy - e.clientY) / 260, 0.35, 0.98); sendPoseThrottle(28, 0, aim, 0, state.swingProgress, curlingEngine.getCurlSpin(), 'downswing'); };
      p.onpointerup = () => { state.holding = false; if (dr && state.inputMode === 'touch') { dr = false; const pwr = clamp(state.swingProgress, 0.35, 0.98); state.swingProgress = 0; if (state.canThrow && state.turnPhase === 'aiming') { haptics.trigger('release'); sendC({ type: 'CURLING_THROW', throwPayload: { aimAngleRad: curlingEngine.getAimAngle(), power: pwr, curlSpin: curlingEngine.getCurlSpin(), source: 'touch', clientTimestampMs: nowMs() } }); } } };
      p.onpointercancel = () => { state.holding = dr = false; state.swingProgress = 0; };
    }
    updateDynamicHud(); return;
  }

  if (g === 'baseball') {
    const p = mountSport(root, topbarHtml, [['Pitch', 'stat-frame', `${state.frame || 1}/5`], ['Pts', 'stat-score', `${state.totalScore}`]], 'baseball-pad', '⚾', '⚾ SWING!', 'Tap on green ring', () => baseballEngine.reset());
    if (p) p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return; if (state.turnPhase === 'picking') { haptics.trigger('calibrated'); sendUi('START_GAME'); return; } haptics.trigger('release'); sendC({ type: 'BASEBALL_SWING', swing: { power: 0.94, elevation: 0.25, source: 'touch', clientTimestampMs: nowMs() } }); };
    updateDynamicHud(); return;
  }

  if (g === 'chambara') {
    const blade = '<div style="position:relative;width:136px;height:68px;border-radius:16px;border:2px solid #fbbf2466;background:#0f172a8c;margin-bottom:10px;pointer-events:none;overflow:hidden"><div id="ch-sword-dot" style="position:absolute;left:50%;top:50%;width:10px;height:46px;border-radius:6px;background:var(--accent);box-shadow:0 0 12px var(--accent);transform:translate(-50%,-50%)"></div></div>';
    const extra = '<div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="ch-guard-h" class="btn secondary small">Top</button><button id="ch-guard-v" class="btn secondary small">Side</button></div>';
    const p = mountSport(root, topbarHtml, [['Rd', 'stat-frame', `${state.frame || 1}`], ['Wins', 'stat-score', `${state.totalScore}/2`]], 'chambara-pad', blade, state.inputMode === 'imu' ? 'POINT &amp; SLASH' : 'SWIPE TO SLASH', 'Swipe angle • Hold Guard', () => { haptics.unlock(); haptics.trigger('calibrated'); chambaraEngine.recenter(); state.aimYaw = 0; updateDynamicHud(); }, () => { activeTouchGuardAngle = null; chambaraEngine.reset(); }, extra);
    const sendCh = (action: ChambaraActionPayload) => sendC({ type: 'CHAMBARA_ACTION', action });
    for (const [id, angle] of [['ch-guard-h', 'horizontal'], ['ch-guard-v', 'vertical']] as const) {
      const b = $(id);
      if (!b) continue;
      b.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); haptics.trigger('hold'); state.holding = true; activeTouchGuardAngle = angle; sendCh({ kind: 'guard', guardAngle: angle, source: 'touch', clientTimestampMs: nowMs() }); updateDynamicHud(); };
      b.onpointerup = b.onpointercancel = b.onpointerleave = () => { if (!state.holding) return; state.holding = false; activeTouchGuardAngle = null; sendCh({ kind: 'guard', guardAngle: 'none', source: 'touch', clientTimestampMs: nowMs() }); updateDynamicHud(); };
    }
    if (p) {
      let sx = 0, sy = 0, lx = 0, ly = 0, lastSlashMs = 0, dn = false;
      const bladeEl = $('ch-sword-dot');
      const classify = (dx: number, dy: number): [ChambaraActionPayload['slashDir'], number] => {
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax > 16 && ay > 16 && ax / ay > 0.45 && ax / ay < 2.2) return [dx >= 0 ? 'diag_dr' : 'diag_dl', Math.atan2(ay, dx)];
        return ay >= ax ? [dy > 0 ? 'down' : 'up', Math.PI / 2] : [dx > 0 ? 'right' : 'left', 0];
      };
      p.onpointerdown = (e) => {
        e.preventDefault(); haptics.unlock();
        if (state.turnPhase === 'game_over') { activeTouchGuardAngle = null; sendUi('RESET_GAME'); return; }
        if (state.bracket && state.hub.isHost) { activeTouchGuardAngle = null; sendUi('START_GAME'); return; }
        p.setPointerCapture(e.pointerId);
        if (state.inputMode === 'imu') state.holding = true; else { dn = true; sx = lx = e.clientX; sy = ly = e.clientY; }
        updateDynamicHud();
      };
      p.onpointermove = (e) => {
        if (!dn || state.inputMode !== 'touch') return;
        const [nx, ry] = padNorm(p, e), ny = -ry;
        const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
        const roll = clamp(nx * 1.15, -1.5, 1.5); state.aimYaw = nx * 1.2;
        if (bladeEl) { bladeEl.style.left = `${50 + nx * 42}%`; bladeEl.style.top = `${50 - ny * 32}%`; bladeEl.style.transform = `translate(-50%,-50%) rotate(${Math.round(roll * 57)}deg)`; }
        sendPoseThrottle(16, 0, nx * 1.25, 0, 0, 0, 'aiming', ny * 1.05, roll);
        const dist = Math.hypot(dx, dy), n = nowMs();
        if (dist > 42 && n - lastSlashMs >= 360) {
          lastSlashMs = n; const [dir, ang] = classify(dx, dy); haptics.trigger('release');
          sendCh({ kind: 'slash', slashDir: dir, slashAngleRad: Number(ang.toFixed(3)), power: clamp(0.65 + dist / 120, 0.65, 1), source: 'touch', clientTimestampMs: n });
        }
      };
      p.onpointerup = (e) => {
        if (state.inputMode === 'imu') { state.holding = false; updateDynamicHud(); return; }
        if (!dn) return; dn = false;
        const dx = e.clientX - sx, dy = e.clientY - sy, dist = Math.hypot(dx, dy);
        const [dir, ang] = dist >= 18 ? classify(dx, dy) : (['right', 0] as const);
        haptics.trigger('release');
        sendCh({ kind: 'slash', slashDir: dir, slashAngleRad: Number(ang.toFixed(3)), power: clamp(0.65 + dist / 320, 0.65, 1), source: 'touch', clientTimestampMs: nowMs() });
      };
      p.onpointercancel = () => { dn = state.holding = false; updateDynamicHud(); };
    }
    updateDynamicHud(); return;
  }

  if (g === 'basketball') {
    if (state.turnPhase === 'picking') {
      const racks = ['1 LC', '2 LW', '3 KEY', '4 RW', '5 RC'].map((l, i) => `<button data-bb-rack="${i}" class="btn secondary small">${l}</button>`).join('');
      root.innerHTML = `<div class="screen">${topbarHtml}<div id="callout-text" class="callout">Point at a cart to place Money Rack!</div><div id="bb-pick-pad" class="pointer-pad" role="button"><div id="hub-cursor-dot" class="pointer-cursor-dot" style="background:#fde047;left:50%;top:50%"></div><div style="font-size:44px;margin-bottom:8px">💰</div><div class="pad-big" style="font-size:20px">PLACE MONEY RACK</div><div class="pad-hint">Drag hand to cart</div></div><button id="bb-confirm-rack-btn" class="btn" style="background:linear-gradient(90deg,#f59e0b,#facc15);color:#0f172a;font-weight:900">PLACE RACK</button><div class="nudge-row" style="grid-template-columns:repeat(5,1fr);gap:6px">${racks}</div><div class="nudge-row" style="grid-template-columns:1fr 1fr"><button id="bb-recenter-btn" class="btn secondary small">Recenter</button><button id="bb-mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button></div></div>`;
      bindExitButton();
      const sendRack = () => { const ptr = pointerTracker.getPosition(); haptics.trigger('calibrated'); sendC({ type: 'HUB_CLICK', x: ptr.x, y: ptr.y }); };
      onClick('bb-confirm-rack-btn', () => { haptics.unlock(); sendRack(); });
      document.querySelectorAll<HTMLButtonElement>('[data-bb-rack]').forEach((b) => { b.onclick = () => { haptics.unlock(); haptics.trigger('calibrated'); sendC({ type: 'BASKETBALL_SELECT_RACK', rackIndex: Number(b.dataset['bbRack'] ?? '0') }); }; });
      onClick('bb-recenter-btn', () => { haptics.unlock(); pointerTracker.recenter(); sendPointerPoseNow(); });
      bindModeBtn('bb-mode-btn', () => pointerTracker.recenter());
      const p = $('bb-pick-pad');
      if (p) {
        let mv = false, dx0 = 0, dy0 = 0;
        p.onpointerdown = (e) => { e.preventDefault(); haptics.unlock(); p.setPointerCapture(e.pointerId); mv = false; dx0 = e.clientX; dy0 = e.clientY; };
        p.onpointermove = (e) => {
          if (e.buttons === 0 && e.pointerType === 'mouse') return;
          if (Math.hypot(e.clientX - dx0, e.clientY - dy0) > 6) mv = true;
          const r = p.getBoundingClientRect();
          pointerTracker.setManualPosition((e.clientX - r.left) / Math.max(1, r.width), (e.clientY - r.top) / Math.max(1, r.height));
          const n = nowMs(); if (n - lastPointerSendMs >= 28) { lastPointerSendMs = n; sendPointerPoseNow(); }
        };
        p.onpointerup = () => { if (!mv) sendRack(); };
      }
      updateDynamicHud(); return;
    }

    const p = mountSport(root, topbarHtml, [['Spot', 'stat-frame', `${state.frame}/5`], ['Ball', 'stat-roll', state.isMoneyBall ? 'Money' : `${state.roll}/3`], ['Pts', 'stat-score', `${state.totalScore}`]], 'bball-pad', state.isMoneyBall ? '💰' : '🏀', 'HOLD TO GRAB', 'Hold • Swing up &amp; release', () => { haptics.unlock(); haptics.trigger('calibrated'); basketballEngine.recenter(); updateDynamicHud(); }, () => basketballEngine.recenter());
    if (p) {
      let dr = false, sx = 0, sy = 0, st = 0;
      p.onpointerdown = (e) => {
        e.preventDefault(); haptics.unlock(); if (state.turnPhase === 'game_over') { sendUi('RESET_GAME'); return; } if (!state.canThrow) return;
        p.setPointerCapture(e.pointerId); state.holding = true; haptics.trigger('hold');
        if (state.inputMode === 'touch') { dr = true; sx = e.clientX; sy = e.clientY; st = nowMs(); sendC({ type: 'BASKETBALL_GRAB', holding: true }); }
        updateDynamicHud();
      };
      p.onpointermove = (e) => {
        if (!dr || state.inputMode !== 'touch') return;
        const na = clamp(-((e.clientX - sx) / 240) * 0.38, -0.38, 0.38);
        const lp = clamp(Math.max(0, sy - e.clientY) / 260, 0.12, 1);
        basketballEngine.setAimAngle(na); state.aimYaw = na; state.swingProgress = lp;
        sendPoseThrottle(24, 0, na, 0, lp, 0, 'downswing');
        updateDynamicHud();
      };
      p.onpointerup = (e) => {
        state.holding = false;
        if (dr && state.inputMode === 'touch') {
          dr = false; const dx = e.clientX - sx, dy = sy - e.clientY; state.swingProgress = 0;
          if (state.canThrow) {
            if (dy < 35) { haptics.trigger('fumble'); state.callout = 'Swipe UP to shoot!'; sendC({ type: 'BASKETBALL_GRAB', holding: false }); }
            else {
              const rt = dy / Math.max(0.08, (nowMs() - st) / 1000) / 1100;
              haptics.trigger('release');
              sendC({ type: 'BASKETBALL_SHOT', shot: { aimAngleRad: Number(clamp(-(dx / 240) * 0.38, -0.38, 0.38).toFixed(4)), power: Number(clamp(0.34 + 0.72 * (rt / (rt + 0.62)), 0.38, 1).toFixed(3)), arc: 0.7, source: 'touch', clientTimestampMs: nowMs() } });
            }
          }
        }
        updateDynamicHud();
      };
      p.onpointercancel = () => { state.holding = false; if (dr && state.inputMode === 'touch') sendC({ type: 'BASKETBALL_GRAB', holding: false }); dr = false; state.swingProgress = 0; updateDynamicHud(); };
    }
    updateDynamicHud(); return;
  }

  root.innerHTML = `<div class="screen">${topbarHtml}${state.reconnecting ? `<div class="reconnecting-bar"><span>Reconnecting ${escapeHtml(state.roomCode)}...</span><div style="display:flex;gap:6px"><button id="manual-reconn-btn" class="btn small">Retry</button><button id="leave-room-btn" class="btn secondary small">Leave</button></div></div>` : ''}<div class="hud-strip"><div class="stat"><div class="k">Frame</div><div id="stat-frame" class="v">${state.frame}/10</div></div><div class="stat"><div class="k">Turn</div><div id="stat-roll" class="v">Roll ${state.roll}</div></div><div class="stat"><div class="k">Score</div><div id="stat-score" class="v">${state.totalScore}</div></div></div><div class="meters"><div class="meter-row"><span>SWING</span><div class="bar"><div id="swing-fill" class="bar-fill" style="width:0%"></div></div></div><div class="meter-row"><span>AIM</span><div class="bar"><div id="aim-dot" class="aim-dot" style="left:50%"></div></div></div><div class="meter-row"><span>SPIN</span><div class="bar"><div id="spin-dot" class="aim-dot" style="left:50%;background:#f97316"></div></div></div>${state.inputMode === 'imu' ? `<div id="imu-debug" style="font-family:monospace;font-size:10px;opacity:0.55;text-align:center;margin-top:2px">α:${state.rawGyro.alpha} β:${state.rawGyro.beta} γ:${state.rawGyro.gamma} °/s</div>` : ''}</div><div id="callout-text" class="callout">${escapeHtml(state.callout)}</div><div class="play-zone"><div id="hold-pad" class="hold-pad" role="button" aria-label="Bowl Pad"><div id="pad-big" class="pad-big">HOLD TO BOWL</div><div id="pad-hint" class="pad-hint">Press &amp; hold while swinging</div></div><div class="nudge-row"><button id="nudge-left" class="btn secondary small">&#9664;</button><button id="recal-btn" class="btn secondary small">Recalibrate</button><button id="mode-btn" class="btn secondary small">${state.inputMode === 'imu' ? 'Touch' : 'IMU'}</button><button id="nudge-right" class="btn secondary small">&#9654;</button></div></div></div>`;

  bindExitButton();
  onClick('manual-reconn-btn', () => { stopAutoReconnect(); connectTransport(); });
  onClick('leave-room-btn', () => { transport.disconnect(); leaveSession(); });
  onClick('nudge-left', () => nudgeLateral(-0.07));
  onClick('nudge-right', () => nudgeLateral(0.07));
  onClick('recal-btn', () => {
    haptics.unlock(); sendUi('RECALIBRATE'); motionEngine.recenterAim();
    if (state.inputMode === 'imu' && !state.calibrated) startCalibrationFlow();
    else { state.aimYaw = 0; if (state.inputMode !== 'imu') state.spinHint = state.lateralOffsetM = 0; else { state.callout = 'Aim Centered!'; haptics.trigger('calibrated'); } sendImmediatePose(); }
    updateDynamicHud();
  });
  onClick('mode-btn', () => {
    void (async () => {
      haptics.unlock();
      if (state.inputMode === 'imu') { state.inputMode = 'touch'; saveUserPreferences({ inputMode: 'touch' }); state.calibrated = true; state.callout = 'Touch Mode'; }
      else if ((await requestMotionPermissionsIfNeeded()) === 'granted') { state.inputMode = 'imu'; saveUserPreferences({ inputMode: 'imu' }); startCalibrationFlow(); }
      else state.callout = 'Motion unavailable';
      render();
    })();
  });

  const pad = $('hold-pad');
  if (pad) {
    const curve = (ex: number, ey: number) => {
      if (!swipeHasMid) return 0;
      const md = swipeMidY - swipeStartY, td = ey - swipeStartY;
      return Math.abs(md) < 12 || Math.abs(td) < 30 ? 0 : ex - (swipeStartX + (td / md) * (swipeMidX - swipeStartX));
    };
    pad.onpointerdown = (e) => {
      e.preventDefault(); haptics.unlock(); if (state.reconnecting) return;
      if (state.turnPhase === 'game_over') { haptics.trigger('connected'); sendUi('RESET_GAME'); return; }
      if (!state.canThrow) return;
      pad.setPointerCapture(e.pointerId); haptics.trigger('hold');
      if (state.inputMode === 'imu') state.holding = true;
      else { swipeActive = true; swipeStartX = swipeMidX = swipeLastX = e.clientX; swipeStartY = swipeMidY = swipeLastY = e.clientY; swipeHasMid = false; swipeStartT = nowMs(); }
      updateDynamicHud();
    };
    pad.onpointermove = (e) => {
      if (!swipeActive || state.inputMode !== 'touch') return;
      swipeLastX = e.clientX; swipeLastY = e.clientY;
      const dy = swipeStartY - e.clientY;
      if (dy > 20 && dy < 110) { swipeMidX = e.clientX; swipeMidY = e.clientY; swipeHasMid = true; }
      state.aimYaw = clamp(((e.clientX - swipeStartX) / 300) * 0.24, -0.22, 0.22);
      state.swingProgress = clamp(dy / 220, 0, 1);
      state.spinHint = clamp(curve(swipeLastX, swipeLastY) / 120, -1, 1);
      sendImmediatePose(); updateDynamicHud();
    };
    pad.onpointerup = (e) => {
      if (state.inputMode === 'imu') state.holding = false;
      else if (swipeActive) { swipeActive = false; state.swingProgress = 0; if (state.canThrow) emitTouchRelease(e.clientX - swipeStartX, e.clientY - swipeStartY, curve(e.clientX, e.clientY), nowMs() - swipeStartT); }
      updateDynamicHud();
    };
    pad.onpointercancel = () => { state.holding = swipeActive = false; state.swingProgress = 0; updateDynamicHud(); };
  }

  updateDynamicHud();
}

function syncExitButtonDom(): void {
  const btn = $('exit-menu-btn');
  if (!btn) return;
  const c = state.hub.exitVoteCount, t = state.hub.exitVoteTotal, v = c > 0 ? ` (${c}/${t})` : '';
  btn.textContent = state.hub.isHost ? `🏠 Menu${v}` : state.hub.myExitVote ? `✓ Exit (${c}/${t})` : `🚪 Exit${v}`;
  btn.className = `exit-btn${state.hub.isHost ? ' host' : state.hub.myExitVote ? ' voted' : ''}`;
}

function bindExitButton(): void {
  onClick('exit-menu-btn', () => {
    haptics.unlock();
    if (state.hub.isHost) { haptics.trigger('connected'); sendUi('RETURN_TO_HUB'); }
    else { haptics.trigger('hold'); sendC({ type: 'EXIT_VOTE', vote: !state.hub.myExitVote }); }
  });
}

// Expose a clean debug hook for E2E testing
(window as unknown as Record<string, unknown>)['__AIRSPORTS_CONTROLLER__'] = {
  getState: () => ({ ...state }),
  forceDisconnect: () => transport.simulateDrop(),
  reconnect: () => { stopAutoReconnect(); connectTransport(); },
  simulateTouchThrow: (r?: Partial<BowlReleasePayload>) => sendC({ type: 'BOWL_RELEASE', release: { speedMps: r?.speedMps ?? 10.2, aimAngleRad: r?.aimAngleRad ?? 0.008, lateralOffsetM: r?.lateralOffsetM ?? 0.15, spinRpm: r?.spinRpm ?? -275, loft: r?.loft ?? 0, source: 'touch', clientTimestampMs: nowMs() } }),
  sendUiAction: (action: UiActionKind) => sendUi(action),
  sendBriefingReady: (ready = true) => sendC({ type: 'BRIEFING_READY', ready }),
  sendExitVote: (vote = true) => sendC({ type: 'EXIT_VOTE', vote }),
  sendPointerPose: (x: number, y: number, tiltRad = 0) => { pointerTracker.setManualPosition(x, y, tiltRad); sendPointerPoseNow(); },
  sendHubClick: (x: number, y: number) => sendC({ type: 'HUB_CLICK', x, y }),
  sendHubVote: (gameId: MinigameId) => sendC({ type: 'HUB_VOTE', gameId }),
  sendHostForceStart: (gameId?: MinigameId) => sendC({ type: 'HUB_HOST_START', gameId }),
  simulateDartThrow: (r?: Partial<DartReleasePayload>) => sendC({ type: 'DART_RELEASE', release: { aimX: r?.aimX ?? 0, aimY: r?.aimY ?? 0, power: r?.power ?? 0.74, stability: r?.stability ?? 1, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateGolfPutt: (p?: Partial<GolfPuttPayload>) => sendC({ type: 'GOLF_PUTT', putt: { aimAngleRad: p?.aimAngleRad ?? 0, power: p?.power ?? 0.65, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateArrowShot: (r?: Partial<ArcheryReleasePayload>) => sendC({ type: 'ARCHERY_RELEASE', release: { aimX: r?.aimX ?? 0, aimY: r?.aimY ?? 0, drawPower: r?.drawPower ?? 0.85, stability: r?.stability ?? 1, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateBasketballSelectRack: (rackIndex: number) => sendC({ type: 'BASKETBALL_SELECT_RACK', rackIndex }),
  simulateBasketballGrab: (holding: boolean) => sendC({ type: 'BASKETBALL_GRAB', holding }),
  simulateBasketballShot: (s?: Partial<BasketballShotPayload>) => sendC({ type: 'BASKETBALL_SHOT', shot: { aimAngleRad: s?.aimAngleRad ?? 0, power: s?.power ?? 0.72, arc: s?.arc ?? 0.7, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateChambaraAction: (a?: Partial<ChambaraActionPayload>) => sendC({ type: 'CHAMBARA_ACTION', action: { kind: a?.kind ?? 'slash', slashDir: a?.slashDir ?? 'right', power: a?.power ?? 0.9, guardAngle: a?.guardAngle, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateBaseballSwing: (s?: Partial<BaseballSwingPayload>) => sendC({ type: 'BASEBALL_SWING', swing: { power: s?.power ?? 0.94, elevation: s?.elevation ?? 0.25, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateCurlingThrow: (t?: Partial<CurlingThrowPayload>) => sendC({ type: 'CURLING_THROW', throwPayload: { aimAngleRad: t?.aimAngleRad ?? 0, power: t?.power ?? 0.67, curlSpin: t?.curlSpin ?? 0, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateCurlingSweep: () => sendC({ type: 'CURLING_SWEEP', intensity: 0.95 }),
  simulateFrisbeeThrow: (t?: Partial<FrisbeeThrowPayload>) => sendC({ type: 'FRISBEE_THROW', throwPayload: { aimAngleRad: t?.aimAngleRad ?? 0, power: t?.power ?? 0.62, tiltRad: t?.tiltRad ?? 0, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateBoxingAction: (a?: Partial<BoxingActionPayload>) => sendC({ type: 'BOXING_ACTION', action: { kind: a?.kind ?? 'uppercut', power: a?.power ?? 0.95, guardActive: a?.guardActive, source: 'touch', clientTimestampMs: nowMs() } }),
  simulatePingPongStroke: (s?: Partial<PingPongStrokePayload>) => sendC({ type: 'PINGPONG_STROKE', stroke: { aimX: s?.aimX ?? 0.3, power: s?.power ?? 0.82, spin: s?.spin ?? 0.25, topspin: s?.topspin, strokeSide: s?.strokeSide, powerModifier: s?.powerModifier, paddleX: s?.paddleX, handedness: s?.handedness ?? state.handedness, source: 'touch', clientTimestampMs: nowMs() } }),
  simulatePingPongPose: (p: { paddleX: number; paddleYaw?: number; paddlePitch?: number; paddleRoll?: number; powerHeld?: boolean }) => emitAimPose(p.paddleX, p.paddleYaw ?? 0, 0, p.powerHeld ? 1 : 0, p.paddleX * (state.handedness === 'right' ? 1 : -1) >= -0.02 ? 1 : -1, p.powerHeld ? 'downswing' : 'aiming', p.paddlePitch ?? 0, p.paddleRoll ?? 0),
  setPingPongHandedness: (h: PingPongHandedness) => { state.handedness = h; pingpongEngine.setHandedness(h); sendC({ type: 'PINGPONG_HANDEDNESS', handedness: h }); },
  simulateShuffleboardSlide: (s?: Partial<ShuffleboardSlidePayload>) => sendC({ type: 'SHUFFLEBOARD_SLIDE', slide: { aimAngleRad: s?.aimAngleRad ?? 0, power: s?.power ?? 0.69, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateAirHockeyPose: (x: number, y: number) => emitAimPose(x, 0, y),
  simulateTennisSelectSlot: (slotIndex: 0 | 1 | 2 | 3) => sendC({ type: 'TENNIS_SELECT_SLOT', slotIndex }),
  simulateTennisStartMatch: () => sendC({ type: 'TENNIS_START_MATCH' }),
  simulateTennisSwing: (s?: Partial<TennisSwingPayload>) => sendC({ type: 'TENNIS_SWING', swing: { aimX: s?.aimX ?? 0.15, power: s?.power ?? 0.72, shotType: s?.shotType ?? 'forehand', spin: s?.spin ?? 0.1, source: 'touch', clientTimestampMs: nowMs() } }),
  simulateClayAim: (x: number, y: number) => { clayEngine.setManualAim(x, y); emitAimPose(x, 0, y); },
  simulateClayShot: (s?: Partial<ClayShotPayload>) => { const c = clayEngine.getAim(); sendC({ type: 'CLAY_SHOT', shot: { aimX: s?.aimX ?? c.normX, aimY: s?.aimY ?? c.normY, source: s?.source ?? 'keyboard', clientTimestampMs: nowMs() } }); },
  simulateCornholeToss: (t?: Partial<CornholeTossPayload>) => sendC({ type: 'CORNHOLE_TOSS', toss: { ...cornholeEngine.createTouchToss(t?.power ?? 0.62, t?.aimAngleRad ?? 0, t?.lateralOffset ?? 0, t?.loft ?? 0.62), ...t } }),
  setDogfightControl: (roll: number, pitch: number, firing: boolean) => { dogfightEngine.setManualInput(roll, pitch, firing); emitAimPose(roll, 0, pitch, 0, firing ? 1 : 0); sendC({ type: 'DOGFIGHT_FIRE', firing }); },
  simulateChefFlip: (f?: Partial<ChefFlipActionPayload>, tx = 0, ty = 0) => { chefflipEngine.setManualTilt(tx, ty); emitAimPose(tx, 0, ty); sendC({ type: 'CHEFFLIP_FLIP', flip: { ...chefflipEngine.createTouchFlip(f?.power ?? 0.68, f?.spinBoost ?? 1), ...f } }); },
  simulateRaftingStroke: (side: 'left' | 'right', power = 0.9) => sendC({ type: 'RAFTING_STROKE', stroke: raftingEngine.createTouchStroke(side, power) }),
  simulateSumoShove: (dx = 0, dz = -1, power = 0.95) => { sumoEngine.setManualMove(dx, dz); emitAimPose(dx, 0, dz); sendC({ type: 'SUMO_SHOVE', shove: sumoEngine.createTouchShove(dx, dz, power) }); },
  simulateJetSkiAction: (kind: 'jump' | 'boost', power = 0.95) => sendC({ type: 'JETSKI_ACTION', action: jetskiEngine.createTouchAction(kind, power) }),
  getCharPreviewState: () => charPreview?.getState() ?? null,
};

render();
void resumeAfterReload();
