import './index.css';
import { render } from 'preact';
import * as THREE from 'three';
import {
  AirHockeySportModule,
  ArcherySportModule,
  BaseballSportModule,
  BasketballSportModule,
  BowlingSportModule,
  BoxingSportModule,
  ChambaraSportModule,
  ChefFlipSportModule,
  ClayShootingSportModule,
  CornholeSportModule,
  CurlingSportModule,
  DartsSportModule,
  DogfightSportModule,
  FrisbeeSportModule,
  GolfSportModule,
  JetSkiSportModule,
  PingPongSportModule,
  RaftingSportModule,
  ShuffleboardSportModule,
  SumoSportModule,
  TennisSportModule,
  HUB_COUNTDOWN_SECONDS,
  computePartyLeaderboard,
  evaluateBriefingReady,
  evaluateExitVotes,
  evaluateHubVotes,
  evaluatePostGameVotes,
  resolvePartyHostId,
  type AirHockeySnapshot,
  type ArcherySnapshot,
  type BaseballSnapshot,
  type BasketballSnapshot,
  type BowlingSnapshot,
  type BoxingSnapshot,
  type ChambaraSnapshot,
  type ChefFlipSnapshot,
  type ClayShootingSnapshot,
  type CornholeSnapshot,
  type CurlingSnapshot,
  type DartsSnapshot,
  type DogfightSnapshot,
  type FrisbeeSnapshot,
  type GolfSnapshot,
  type JetSkiSnapshot,
  type PingPongSnapshot,
  type RaftingSnapshot,
  type ShuffleboardSnapshot,
  type SumoSnapshot,
  type TennisSnapshot,
} from '@airsports/game-core';
import {
  DEFAULT_PORTS,
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  PROTOCOL_VERSION,
  type ArcheryReleasePayload,
  type BasketballShotPayload,
  type BowlReleasePayload,
  type ChambaraActionPayload,
  type CharacterId,
  type ChefFlipActionPayload,
  type ClayShotPayload,
  type CornholeTossPayload,
  type DartReleasePayload,
  type GolfPuttPayload,
  type HostMode,
  type JetSkiActionPayload,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  type PostGameChoice,
  type RaftingStrokePayload,
  type SumoShovePayload,
  type TennisSwingPayload,
  clamp,
  getMinigameById,
  isValidMinigameId,
} from '@airsports/protocol';
import { AudioEngine } from './audio/AudioEngine.js';
import { HostTransport } from './network/HostTransport.js';
import type { BowlingScene, RenderTelemetry } from './scene/BowlingScene.js';
import { CharacterAssetCache } from './scene/characterAssets.js';
import type { CharacterReaction } from './scene/characters.js';
import {
  DynamicResolutionController,
  detectLowPowerTvDevice,
} from './scene/performanceProfile.js';
import {
  type AnySportScene,
  type SportSceneMap,
  createSportScene,
} from './scene/sceneRegistry.js';
import { App, type HostHudState } from './ui/App.js';
import type { HubPointerView } from './ui/PartyHub.js';

function getSceneTelemetry(scene: AnySportScene): RenderTelemetry {
  return 'getRenderTelemetry' in scene ? scene.getRenderTelemetry() : scene.getTelemetry();
}

function resolveSignalingUrl(): string {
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

function resolveControllerUrl(roomCode: string, signalingUrl: string): string {
  if (!roomCode) return '';
  const params = new URLSearchParams(window.location.search);
  const explicitOrigin = params.get('controller');
  const envCtrl = (import.meta.env['VITE_CONTROLLER_URL'] as string | undefined)?.trim();
  const envSig = (import.meta.env['VITE_SIGNALING_URL'] as string | undefined)?.trim();
  const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
  const host = window.location.hostname || 'localhost';
  const isRemoteHost = !import.meta.env.DEV && host !== 'localhost' && host !== '127.0.0.1';
  const rawBase =
    explicitOrigin ||
    envCtrl ||
    (isRemoteHost
      ? `${window.location.origin}${import.meta.env.BASE_URL}controller`
      : `${proto}//${host}:${DEFAULT_PORTS.controller}`);
  const base = rawBase.replace(/\/+$/, '');
  if (params.get('sig') || envSig || !import.meta.env.DEV) {
    return `${base}/?room=${encodeURIComponent(roomCode)}&sig=${encodeURIComponent(signalingUrl)}`;
  }
  return `${base}/?room=${encodeURIComponent(roomCode)}`;
}

const TOTAL_HUB_PAGES = Math.max(1, Math.ceil(MINIGAME_CATALOG.length / HUB_CHANNELS_PER_PAGE));

interface HitResult {
  hoveredGameId: MinigameId | null;
  hoveredTarget: string | null;
}

interface CachedHubRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  hoveredGameId: MinigameId | null;
  hoveredTarget: string | null;
}

let cachedHubRects: CachedHubRect[] | null = null;
let cachedViewportW = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
let cachedViewportH = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;

function invalidateHubHitRects(): void {
  cachedHubRects = null;
  if (typeof window !== 'undefined') {
    cachedViewportW = window.innerWidth || 1280;
    cachedViewportH = window.innerHeight || 720;
  }
}

function hitTestHubPoint(xNorm: number, yNorm: number): HitResult {
  if (cachedHubRects === null) {
    cachedViewportW = window.innerWidth || 1280;
    cachedViewportH = window.innerHeight || 720;
    const next: CachedHubRect[] = [];

    const targetEls = document.querySelectorAll<HTMLElement>('[data-hub-target]');
    for (const el of targetEls) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        next.push({
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          hoveredGameId: null,
          hoveredTarget: el.dataset['hubTarget'] ?? null,
        });
      }
    }

    const gameEls = document.querySelectorAll<HTMLElement>('[data-hub-game]');
    for (const el of gameEls) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const id = el.dataset['hubGame'];
        if (isValidMinigameId(id)) {
          next.push({
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            hoveredGameId: id,
            hoveredTarget: null,
          });
        }
      }
    }

    cachedHubRects = next;
  }

  const px = clamp(xNorm, 0, 1) * cachedViewportW;
  const py = clamp(yNorm, 0, 1) * cachedViewportH;

  for (const r of cachedHubRects) {
    if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
      return { hoveredGameId: r.hoveredGameId, hoveredTarget: r.hoveredTarget };
    }
  }

  return { hoveredGameId: null, hoveredTarget: null };
}

async function bootstrap(): Promise<void> {
  const canvasRoot = document.getElementById('canvas-root')!;
  const hudRoot = document.getElementById('hud-root')!;

  const audio = new AudioEngine();
  const game = new BowlingSportModule();
  const dartsGame = new DartsSportModule();
  const golfGame = new GolfSportModule();
  const archeryGame = new ArcherySportModule();
  const basketballGame = new BasketballSportModule();
  const chambaraGame = new ChambaraSportModule();
  const baseballGame = new BaseballSportModule();
  const curlingGame = new CurlingSportModule();
  const frisbeeGame = new FrisbeeSportModule();
  const boxingGame = new BoxingSportModule();
  const pingpongGame = new PingPongSportModule();
  const shuffleboardGame = new ShuffleboardSportModule();
  const airhockeyGame = new AirHockeySportModule();
  const tennisGame = new TennisSportModule();
  const clayGame = new ClayShootingSportModule();
  const cornholeGame = new CornholeSportModule();
  const dogfightGame = new DogfightSportModule();
  const chefflipGame = new ChefFlipSportModule();
  const raftingGame = new RaftingSportModule();
  const sumoGame = new SumoSportModule();
  const jetskiGame = new JetSkiSportModule();
  await dartsGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await archeryGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await basketballGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await chambaraGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await baseballGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await curlingGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await frisbeeGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await boxingGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await pingpongGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await shuffleboardGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await airhockeyGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await tennisGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await clayGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await cornholeGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await dogfightGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await chefflipGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await raftingGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await sumoGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await jetskiGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });

  // Single shared WebGLRenderer & CharacterAssetCache across ALL sports (zero context leaks!)
  const isLowPowerTv = detectLowPowerTvDevice();
  const sharedRenderer = new THREE.WebGLRenderer({
    antialias: !isLowPowerTv,
    powerPreference: 'high-performance',
    alpha: false,
  });
  const drs = new DynamicResolutionController(sharedRenderer, isLowPowerTv);
  sharedRenderer.setSize(
    canvasRoot.clientWidth || window.innerWidth,
    canvasRoot.clientHeight || window.innerHeight,
  );
  sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
  sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  sharedRenderer.toneMappingExposure = 1.12;
  canvasRoot.appendChild(sharedRenderer.domElement);

  const charCache = new CharacterAssetCache();
  charCache.loadAllBlenderGlbs();

  let bowlingReady = false;
  let bowlingInitPromise: Promise<void> | null = null;
  let golfReady = false;
  let golfInitPromise: Promise<void> | null = null;
  let activeSceneId: MinigameId | null = null;
  let activeScene: AnySportScene | null = null;
  let sceneLoadEpoch = 0;
  let sceneLoadingId: MinigameId | null = null;
  let sceneLoadingPromise: Promise<void> | null = null;
  let lastTelemetry: RenderTelemetry = {
    drawCalls: 0,
    triangles: 0,
    fps: 60,
    cameraMode: 'aiming',
  };

  window.addEventListener('resize', () => {
    const w = canvasRoot.clientWidth || window.innerWidth;
    const h = Math.max(1, canvasRoot.clientHeight || window.innerHeight);
    sharedRenderer.setSize(w, h);
    if (activeScene && 'resize' in activeScene && typeof activeScene.resize === 'function') {
      activeScene.resize(w, h);
    }
  });

  const signalingUrl = resolveSignalingUrl();
  const params = new URLSearchParams(window.location.search);
  const initialSportParam = params.get('sport');
  const initialGameId: MinigameId =
    initialSportParam === 'darts'
      ? 'darts'
      : initialSportParam === 'golf'
        ? 'golf'
        : initialSportParam === 'archery'
          ? 'archery'
          : initialSportParam === 'basketball'
            ? 'basketball'
            : initialSportParam === 'chambara'
              ? 'chambara'
              : initialSportParam === 'baseball'
                ? 'baseball'
                : initialSportParam === 'curling'
                  ? 'curling'
                  : initialSportParam === 'frisbee'
                    ? 'frisbee'
                    : initialSportParam === 'boxing'
                      ? 'boxing'
                      : initialSportParam === 'pingpong'
                        ? 'pingpong'
                        : initialSportParam === 'shuffleboard'
                          ? 'shuffleboard'
                          : initialSportParam === 'airhockey'
                            ? 'airhockey'
                            : initialSportParam === 'tennis'
                              ? 'tennis'
                              : initialSportParam === 'clayshooting'
                                ? 'clayshooting'
                                : initialSportParam === 'cornhole'
                                  ? 'cornhole'
                                  : initialSportParam === 'dogfight'
                                    ? 'dogfight'
                                    : initialSportParam === 'chefflip'
                                      ? 'chefflip'
                                      : initialSportParam === 'rafting'
                                        ? 'rafting'
                                        : initialSportParam === 'sumo'
                                          ? 'sumo'
                                          : initialSportParam === 'jetski'
                                            ? 'jetski'
                                            : 'bowling';
  const initialMode: HostMode = params.get('autostart') === '1' ? 'game' : 'lobby';

  // Persistent per-session party win store (keyed by playerId)
  const winStore: Record<string, Partial<Record<MinigameId, number>>> = {};
  let matchWinAwarded = false;

  // Live pointer state per player (display* values are smoothed directly on GPU transforms)
  const pointerMap = new Map<
    string,
    {
      x: number;
      y: number;
      tiltRad: number;
      displayX: number;
      displayY: number;
      displayTiltRad: number;
      visible: boolean;
      hoveredGameId: MinigameId | null;
      hoveredTarget: string | null;
    }
  >();

  // Cached DOM references for direct GPU-composited pointer hand transforms (Hub, Basketball, Tennis)
  const overlayHandElMap = new Map<string, HTMLElement>();
  let overlayHandSelector = '';
  const refreshOverlayHandEls = (selector: string, datasetKey: string) => {
    overlayHandElMap.clear();
    overlayHandSelector = selector;
    const els = document.querySelectorAll<HTMLElement>(selector);
    for (const el of els) {
      const id = el.dataset[datasetKey];
      if (id) overlayHandElMap.set(id, el);
    }
  };
  const applyOverlayPointerTransforms = (dt: number, force: boolean) => {
    if (overlayHandElMap.size === 0) return;
    const alpha = force ? 1 : 1 - Math.exp(-32 * dt);
    const vw = cachedViewportW;
    const vh = cachedViewportH;
    for (const [playerId, el] of overlayHandElMap) {
      const ptr = pointerMap.get(playerId);
      if (!ptr || !ptr.visible) continue;
      const dx = ptr.x - ptr.displayX;
      const dy = ptr.y - ptr.displayY;
      const dtilt = ptr.tiltRad - ptr.displayTiltRad;
      const moved =
        Math.abs(dx) > 0.0004 || Math.abs(dy) > 0.0004 || Math.abs(dtilt) > 0.002;
      if (!force && !moved) continue;
      ptr.displayX = Math.abs(dx) <= 0.0004 ? ptr.x : ptr.displayX + dx * alpha;
      ptr.displayY = Math.abs(dy) <= 0.0004 ? ptr.y : ptr.displayY + dy * alpha;
      ptr.displayTiltRad =
        Math.abs(dtilt) <= 0.002 ? ptr.tiltRad : ptr.displayTiltRad + dtilt * alpha;
      const px = ptr.displayX * vw - 11.5;
      const py = ptr.displayY * vh - 5.6;
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) rotate(${ptr.displayTiltRad.toFixed(3)}rad)`;
    }
  };
  const refreshHubHandEls = () => refreshOverlayHandEls('[data-hub-hand]', 'hubHand');
  const applyHubPointerTransforms = (dt: number, force: boolean) => {
    if (overlayHandSelector !== '[data-hub-hand]') refreshHubHandEls();
    applyOverlayPointerTransforms(dt, force);
  };
  window.addEventListener('resize', invalidateHubHitRects);

  let hubToastTimer: number | null = null;
  let lastCountdownCeil: number | null = null;

  const hudState: HostHudState = {
    mode: initialMode,
    activeGameId: initialGameId,
    snapshot: null,
    dartsSnapshot: dartsGame.getSnapshot(),
    golfSnapshot: null,
    archerySnapshot: archeryGame.getSnapshot(),
    basketballSnapshot: basketballGame.getSnapshot(),
    chambaraSnapshot: chambaraGame.getSnapshot(),
    baseballSnapshot: baseballGame.getSnapshot(),
    curlingSnapshot: curlingGame.getSnapshot(),
    frisbeeSnapshot: frisbeeGame.getSnapshot(),
    boxingSnapshot: boxingGame.getSnapshot(),
    pingpongSnapshot: pingpongGame.getSnapshot(),
    shuffleboardSnapshot: shuffleboardGame.getSnapshot(),
    airhockeySnapshot: airhockeyGame.getSnapshot(),
    tennisSnapshot: tennisGame.getSnapshot(),
    clayshootingSnapshot: clayGame.getSnapshot(),
    cornholeSnapshot: cornholeGame.getSnapshot(),
    dogfightSnapshot: dogfightGame.getSnapshot(),
    chefflipSnapshot: chefflipGame.getSnapshot(),
    raftingSnapshot: raftingGame.getSnapshot(),
    sumoSnapshot: sumoGame.getSnapshot(),
    jetskiSnapshot: jetskiGame.getSnapshot(),
    roomCode: '',
    controllerUrl: resolveControllerUrl('', signalingUrl),
    signalingStatus: 'connecting',
    connectedPlayers: [],
    partyHostId: null,
    qrModalOpen: false,
    muted: false,
    showTelemetry: false,
    telemetry: lastTelemetry,
    hubPage: 0,
    hubTotalPages: TOTAL_HUB_PAGES,
    hubVotes: {},
    hubVotedCount: 0,
    hubTotalVoters: 0,
    hubIsTie: false,
    hubCountdownSec: null,
    hubCountdownGameId: null,
    hubToast: null,
    hubPointers: [],
    basketballRackScreenPositions: [],
    tennisSlotScreenPositions: [],
    leaderboard: [],
    leaderPlayerId: null,
    briefingGameId: initialGameId,
    briefingReadyMap: {},
    briefingReadyCount: 0,
    briefingTotalPlayers: 0,
    exitVotes: {},
    exitVoteCount: 0,
    exitVoteTotal: 0,
    postGameVotes: {},
    postGamePlayAgainCount: 0,
    postGameMainMenuCount: 0,
    postGameTotalPlayers: 0,
    postGameIsTie: false,
  };

  let hudDirty = true;
  let lastTurnBroadcastKey = '';
  let lastHubBroadcastKey = '';
  let lastTurnBuzzPlayerId = '';

  const showHubToast = (message: string) => {
    hudState.hubToast = message;
    if (hubToastTimer !== null) clearTimeout(hubToastTimer);
    hubToastTimer = window.setTimeout(() => {
      hubToastTimer = null;
      hudState.hubToast = null;
      hudDirty = true;
    }, 2400);
    hudDirty = true;
  };

  const buildRosterFromConnected = (players: PlayerSummary[]) =>
    players.length > 0
      ? players.map((p) => ({
          playerId: p.playerId,
          name: p.name,
          accountId: p.accountId ?? null,
          characterId: p.characterId,
          themeColor: p.themeColor,
        }))
      : [
          {
            playerId: 'p1',
            name: 'Player 1',
            accountId: null,
            characterId: 'pizza' as const,
            themeColor: 'sky' as const,
          },
        ];

  const syncPointersView = () => {
    const views: HubPointerView[] = [];
    for (const p of hudState.connectedPlayers) {
      if (!p.connected) continue;
      const ptr = pointerMap.get(p.playerId);
      if (!ptr) continue;
      views.push({
        playerId: p.playerId,
        slot: p.slot,
        name: p.name,
        characterId: p.characterId,
        themeColor: p.themeColor,
        x: ptr.displayX,
        y: ptr.displayY,
        tiltRad: ptr.displayTiltRad,
        visible: ptr.visible,
        hoveredGameId: ptr.hoveredGameId,
        hoveredTarget: ptr.hoveredTarget,
      });
    }
    hudState.hubPointers = views;
  };

  const ensureBowlingReady = async (
    players?: ReturnType<typeof buildRosterFromConnected>,
  ): Promise<void> => {
    if (bowlingReady) return;
    if (!bowlingInitPromise) {
      bowlingInitPromise = game
        .init({ players: players ?? [{ playerId: 'p1', name: 'Player 1' }] })
        .then(() => {
          bowlingReady = true;
          hudState.snapshot = game.getSnapshot();
          hudDirty = true;
        })
        .catch((err) => {
          bowlingInitPromise = null;
          console.error('[host] failed to initialize bowling physics:', err);
        });
    }
    await bowlingInitPromise;
  };

  const ensureGolfReady = async (
    players?: ReturnType<typeof buildRosterFromConnected>,
  ): Promise<void> => {
    if (golfReady) return;
    if (!golfInitPromise) {
      golfInitPromise = golfGame
        .init({ players: players ?? [{ playerId: 'p1', name: 'Player 1' }] })
        .then(() => {
          golfReady = true;
          hudState.golfSnapshot = golfGame.getSnapshot();
          hudDirty = true;
        })
        .catch((err) => {
          golfInitPromise = null;
          console.error('[host] failed to initialize golf physics:', err);
        });
    }
    await golfInitPromise;
  };

  const disposeActiveScene = () => {
    sceneLoadEpoch += 1;
    sceneLoadingId = null;
    sceneLoadingPromise = null;
    if (activeScene) {
      activeScene.dispose();
      activeScene = null;
    }
    activeSceneId = null;
    overlayHandElMap.clear();
    overlayHandSelector = '';
  };

  const ensureSceneLoaded = async (sport: MinigameId): Promise<void> => {
    if (activeSceneId === sport && activeScene) return;
    if (sceneLoadingId === sport && sceneLoadingPromise) {
      await sceneLoadingPromise;
      return;
    }
    disposeActiveScene();
    const myEpoch = sceneLoadEpoch;
    sceneLoadingId = sport;
    const p = createSportScene(sport, sharedRenderer, canvasRoot, charCache)
      .then((loaded) => {
        if (myEpoch !== sceneLoadEpoch) {
          loaded.dispose();
          return;
        }
        activeScene = loaded;
        activeSceneId = sport;
        sceneLoadingId = null;
        sceneLoadingPromise = null;
        loaded.setLeaderPlayerId(hudState.leaderPlayerId);
        if ('resize' in loaded && typeof loaded.resize === 'function') {
          const w = canvasRoot.clientWidth || window.innerWidth;
          const h = Math.max(1, canvasRoot.clientHeight || window.innerHeight);
          loaded.resize(w, h);
        }
        drs.resetWindow();
        hudDirty = true;
      })
      .catch((err) => {
        if (myEpoch === sceneLoadEpoch) {
          sceneLoadingId = null;
          sceneLoadingPromise = null;
        }
        console.error(`[host] failed to load scene "${sport}":`, err);
      });
    sceneLoadingPromise = p;
    await p;
  };

  const ensureSportReady = async (
    sport: MinigameId,
    roster?: ReturnType<typeof buildRosterFromConnected>,
  ): Promise<void> => {
    if (sport === 'bowling') {
      await Promise.all([ensureBowlingReady(roster), ensureSceneLoaded('bowling')]);
    } else if (sport === 'golf') {
      await Promise.all([ensureGolfReady(roster), ensureSceneLoaded('golf')]);
    } else {
      await ensureSceneLoaded(sport);
    }
  };

  const getActiveSceneAs = <K extends MinigameId>(sport: K): SportSceneMap[K] | null =>
    activeSceneId === sport && activeScene ? (activeScene as SportSceneMap[K]) : null;

  let lastRenderedHudSig = '';

  const syncLeaderboardAndHost = () => {
    hudState.partyHostId = resolvePartyHostId(hudState.connectedPlayers);
    const { leaderboard, leaderPlayerId } = computePartyLeaderboard(
      hudState.connectedPlayers,
      winStore,
    );
    hudState.leaderboard = leaderboard;
    hudState.leaderPlayerId = leaderPlayerId;
    activeScene?.setLeaderPlayerId(leaderPlayerId);
  };

  const recomputeVotesAndCountdown = () => {
    const onlineIds = hudState.connectedPlayers.filter((p) => p.connected).map((p) => p.playerId);
    const evalRes = evaluateHubVotes(onlineIds, hudState.hubVotes);
    hudState.hubVotedCount = evalRes.votedCount;
    hudState.hubTotalVoters = evalRes.totalPlayers;
    hudState.hubIsTie = evalRes.isTie;

    if (hudState.mode === 'hub' && evalRes.majorityGameId) {
      if (hudState.hubCountdownGameId !== evalRes.majorityGameId || hudState.hubCountdownSec === null) {
        hudState.hubCountdownGameId = evalRes.majorityGameId;
        hudState.hubCountdownSec = HUB_COUNTDOWN_SECONDS;
        lastCountdownCeil = HUB_COUNTDOWN_SECONDS;
        audio.playCountdownTick(HUB_COUNTDOWN_SECONDS);
      }
    } else {
      hudState.hubCountdownSec = null;
      hudState.hubCountdownGameId = null;
      lastCountdownCeil = null;
    }
    hudDirty = true;
  };

  const getPlayerTotalWins = (playerId: string): number => {
    const rec = winStore[playerId];
    if (!rec) return 0;
    return Object.values(rec).reduce<number>((sum, n) => sum + (n ?? 0), 0);
  };

  const recomputeBriefingAndExit = () => {
    const onlineIds = hudState.connectedPlayers.filter((p) => p.connected).map((p) => p.playerId);
    const readyEval = evaluateBriefingReady(onlineIds, hudState.briefingReadyMap);
    hudState.briefingReadyCount = readyEval.readyCount;
    hudState.briefingTotalPlayers = readyEval.totalPlayers;

    const exitEval = evaluateExitVotes(
      hudState.connectedPlayers,
      hudState.partyHostId,
      hudState.exitVotes,
    );
    hudState.exitVoteCount = exitEval.exitVoteCount;
    hudState.exitVoteTotal = exitEval.totalPlayers;
    return { readyEval, exitEval };
  };

  const recomputePostGameVotes = () => {
    const connectedIds = hudState.connectedPlayers
      .filter((p) => p.connected)
      .map((p) => p.playerId);
    const evalRes = evaluatePostGameVotes(connectedIds, hudState.postGameVotes);
    hudState.postGamePlayAgainCount = evalRes.playAgainCount;
    hudState.postGameMainMenuCount = evalRes.mainMenuCount;
    hudState.postGameTotalPlayers = evalRes.totalPlayers;
    hudState.postGameIsTie = evalRes.isTie;
    return evalRes;
  };

  const pushHubStateToPeer = (playerId: string) => {
    const ptr = pointerMap.get(playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'HUB_STATE',
      v: PROTOCOL_VERSION,
      mode: hudState.mode,
      activeGameId:
        hudState.mode === 'game' || hudState.mode === 'briefing'
          ? hudState.briefingGameId
          : null,
      isHost: playerId === hudState.partyHostId,
      page: hudState.hubPage,
      totalPages: hudState.hubTotalPages,
      hoveredGameId: ptr?.hoveredGameId ?? null,
      myVote: hudState.hubVotes[playerId] ?? null,
      votedCount: hudState.hubVotedCount,
      totalPlayers: hudState.hubTotalVoters,
      countdownSec: hudState.hubCountdownSec !== null ? Math.ceil(hudState.hubCountdownSec) : null,
      countdownGameId: hudState.hubCountdownGameId,
      leaderPlayerId: hudState.leaderPlayerId,
      myWins: getPlayerTotalWins(playerId),
      briefingReadyCount: hudState.briefingReadyCount,
      briefingTotalPlayers: hudState.briefingTotalPlayers,
      myBriefingReady: Boolean(hudState.briefingReadyMap[playerId]),
      exitVoteCount: hudState.exitVoteCount,
      exitVoteTotal: hudState.exitVoteTotal,
      myExitVote: Boolean(hudState.exitVotes[playerId]),
      postGamePlayAgainCount: hudState.postGamePlayAgainCount,
      postGameMainMenuCount: hudState.postGameMainMenuCount,
      postGameTotalPlayers: hudState.postGameTotalPlayers,
      myPostGameVote: hudState.postGameVotes[playerId] ?? null,
    });
  };

  const broadcastHubState = (force = false) => {
    const ceilSec = hudState.hubCountdownSec !== null ? Math.ceil(hudState.hubCountdownSec) : null;
    const voteSig = Object.entries(hudState.hubVotes)
      .sort()
      .map(([k, v]) => `${k}:${v}`)
      .join(',');
    const hoverSig = Array.from(pointerMap.entries())
      .sort()
      .map(([k, v]) => `${k}:${v.hoveredGameId ?? ''}`)
      .join(',');
    const readySig = Object.entries(hudState.briefingReadyMap)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .sort()
      .join(',');
    const exitSig = Object.entries(hudState.exitVotes)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .sort()
      .join(',');
    const postGameSig = Object.entries(hudState.postGameVotes)
      .sort()
      .map(([k, v]) => `${k}:${v}`)
      .join(',');
    const peerSig = hudState.connectedPlayers
      .map((p) => `${p.playerId}:${p.connected ? 1 : 0}`)
      .join(',');
    const key = `${hudState.mode}|${hudState.activeGameId}|${hudState.briefingGameId}|${hudState.partyHostId}|${hudState.hubPage}|${ceilSec}|${hudState.hubCountdownGameId}|${hudState.leaderPlayerId}|${voteSig}|${hoverSig}|${readySig}|${exitSig}|${postGameSig}|${peerSig}`;
    if (!force && key === lastHubBroadcastKey) return;
    lastHubBroadcastKey = key;

    for (const p of hudState.connectedPlayers) {
      if (!p.connected) continue;
      pushHubStateToPeer(p.playerId);
    }
  };

  const startActiveGame = (gameId: MinigameId = hudState.briefingGameId) => {
    const spec = getMinigameById(gameId);
    if (!spec.playable) {
      showHubToast(`${spec.emoji} ${spec.name} is coming soon!`);
      return;
    }
    audio.unlock();
    audio.playGameLaunch();
    hudState.hubCountdownSec = null;
    hudState.hubCountdownGameId = null;
    hudState.hubVotes = {};
    lastCountdownCeil = null;
    hudState.qrModalOpen = false;
    hudState.briefingGameId = gameId;
    hudState.activeGameId = gameId;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    hudState.postGameVotes = {};
    hudState.mode = 'game';
    matchWinAwarded = false;

    const roster = buildRosterFromConnected(hudState.connectedPlayers);
    if (gameId === 'darts') {
      dartsGame.reset({ players: roster });
      hudState.dartsSnapshot = dartsGame.getSnapshot();
    } else if (gameId === 'golf') {
      if (golfReady) {
        golfGame.reset({ players: roster });
        hudState.golfSnapshot = golfGame.getSnapshot();
      } else {
        void ensureGolfReady(roster).then(() => {
          if (hudState.activeGameId === 'golf') {
            golfGame.reset({ players: buildRosterFromConnected(hudState.connectedPlayers) });
            hudState.golfSnapshot = golfGame.getSnapshot();
            lastTurnBroadcastKey = '';
            broadcastActiveTurnState();
            hudDirty = true;
          }
        });
      }
    } else if (gameId === 'archery') {
      archeryGame.reset({ players: roster });
      hudState.archerySnapshot = archeryGame.getSnapshot();
    } else if (gameId === 'basketball') {
      basketballGame.reset({ players: roster });
      hudState.basketballSnapshot = basketballGame.getSnapshot();
    } else if (gameId === 'chambara') {
      chambaraGame.reset({ players: roster });
      hudState.chambaraSnapshot = chambaraGame.getSnapshot();
    } else if (gameId === 'baseball') {
      baseballGame.reset({ players: roster });
      hudState.baseballSnapshot = baseballGame.getSnapshot();
    } else if (gameId === 'curling') {
      curlingGame.reset({ players: roster });
      hudState.curlingSnapshot = curlingGame.getSnapshot();
    } else if (gameId === 'frisbee') {
      frisbeeGame.reset({ players: roster });
      hudState.frisbeeSnapshot = frisbeeGame.getSnapshot();
    } else if (gameId === 'boxing') {
      boxingGame.reset({ players: roster });
      hudState.boxingSnapshot = boxingGame.getSnapshot();
      audio.playBellDing();
    } else if (gameId === 'pingpong') {
      pingpongGame.reset({ players: roster });
      hudState.pingpongSnapshot = pingpongGame.getSnapshot();
    } else if (gameId === 'shuffleboard') {
      shuffleboardGame.reset({ players: roster });
      hudState.shuffleboardSnapshot = shuffleboardGame.getSnapshot();
    } else if (gameId === 'airhockey') {
      airhockeyGame.reset({ players: roster });
      hudState.airhockeySnapshot = airhockeyGame.getSnapshot();
    } else if (gameId === 'tennis') {
      tennisGame.reset({ players: roster.slice(0, 4) });
      hudState.tennisSnapshot = tennisGame.getSnapshot();
    } else if (gameId === 'clayshooting') {
      clayGame.reset({ players: roster });
      hudState.clayshootingSnapshot = clayGame.getSnapshot();
    } else if (gameId === 'cornhole') {
      cornholeGame.reset({ players: roster });
      hudState.cornholeSnapshot = cornholeGame.getSnapshot();
    } else if (gameId === 'dogfight') {
      dogfightGame.reset({ players: roster });
      hudState.dogfightSnapshot = dogfightGame.getSnapshot();
    } else if (gameId === 'chefflip') {
      chefflipGame.reset({ players: roster });
      hudState.chefflipSnapshot = chefflipGame.getSnapshot();
    } else if (gameId === 'rafting') {
      raftingGame.reset({ players: roster });
      hudState.raftingSnapshot = raftingGame.getSnapshot();
    } else if (gameId === 'sumo') {
      sumoGame.reset({ players: roster });
      hudState.sumoSnapshot = sumoGame.getSnapshot();
    } else if (gameId === 'jetski') {
      jetskiGame.reset({ players: roster });
      hudState.jetskiSnapshot = jetskiGame.getSnapshot();
    } else if (bowlingReady) {
      game.reset({ players: roster });
      hudState.snapshot = game.getSnapshot();
    } else {
      void ensureBowlingReady(roster).then(() => {
        if (hudState.activeGameId === 'bowling') {
          game.reset({ players: buildRosterFromConnected(hudState.connectedPlayers) });
          hudState.snapshot = game.getSnapshot();
          lastTurnBroadcastKey = '';
          broadcastActiveTurnState();
          hudDirty = true;
        }
      });
    }
    void ensureSportReady(gameId, roster);
    lastTurnBuzzPlayerId = '';
    lastTurnBroadcastKey = '';
    lastRenderedHudSig = '';
    drs.resetWindow();

    recomputeBriefingAndExit();
    recomputePostGameVotes();
    transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'connected' });
    broadcastHubState(true);
    broadcastActiveTurnState();
    hudDirty = true;
  };

  const launchGame = (gameId: MinigameId, skipBriefing = false) => {
    const spec = getMinigameById(gameId);
    if (!spec.playable) {
      showHubToast(`${spec.emoji} ${spec.name} is coming soon!`);
      return;
    }
    if (gameId === 'tennis' && hudState.connectedPlayers.filter((p) => p.connected).length > 4) {
      showHubToast('🎾 Tennis 2v2 supports up to 4 players max!');
      return;
    }
    if (skipBriefing) {
      startActiveGame(gameId);
      return;
    }
    audio.unlock();
    audio.playUiVote();
    hudState.hubCountdownSec = null;
    hudState.hubCountdownGameId = null;
    hudState.hubVotes = {};
    lastCountdownCeil = null;
    hudState.qrModalOpen = false;
    hudState.briefingGameId = gameId;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    hudState.postGameVotes = {};
    hudState.mode = 'briefing';
    lastRenderedHudSig = '';
    // Preload the sport's 3D scene (and Rapier3D for Bowling) while players read the briefing
    void ensureSportReady(gameId, buildRosterFromConnected(hudState.connectedPlayers));
    recomputeBriefingAndExit();
    recomputePostGameVotes();
    broadcastHubState(true);
    hudDirty = true;
  };

  const enterHub = () => {
    audio.unlock();
    audio.updateRollSound(0, false, false);
    audio.playUiVote();
    disposeActiveScene();
    hudState.mode = 'hub';
    hudState.qrModalOpen = false;
    hudState.hubVotes = {};
    hudState.hubCountdownSec = null;
    hudState.hubCountdownGameId = null;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    hudState.postGameVotes = {};
    lastCountdownCeil = null;
    lastRenderedHudSig = '';
    recomputePostGameVotes();
    invalidateHubHitRects();

    // Seed friendly staggered pointer positions for connected players
    hudState.connectedPlayers.forEach((p, idx) => {
      if (!pointerMap.has(p.playerId)) {
        const sx = clamp(0.35 + (idx % 2) * 0.25, 0.1, 0.9);
        const sy = clamp(0.38 + Math.floor(idx / 2) * 0.18, 0.15, 0.8);
        pointerMap.set(p.playerId, {
          x: sx,
          y: sy,
          tiltRad: 0,
          displayX: sx,
          displayY: sy,
          displayTiltRad: 0,
          visible: true,
          hoveredGameId: null,
          hoveredTarget: null,
        });
      }
    });

    syncLeaderboardAndHost();
    recomputeVotesAndCountdown();
    recomputeBriefingAndExit();
    syncPointersView();
    broadcastHubState(true);
    hudDirty = true;
  };

  const returnToHub = (toastMessage?: string) => {
    hudState.hubVotes = {};
    matchWinAwarded = false;
    enterHub();
    if (toastMessage) {
      showHubToast(toastMessage);
    }
  };

  const isActiveGameFinished = (): boolean => {
    switch (hudState.activeGameId) {
      case 'darts':
        return dartsGame.getSnapshot().phase === 'game_over';
      case 'golf':
        return golfReady && golfGame.getSnapshot().phase === 'game_over';
      case 'archery':
        return archeryGame.getSnapshot().phase === 'game_over';
      case 'basketball':
        return basketballGame.getSnapshot().phase === 'game_over';
      case 'chambara':
        return chambaraGame.getSnapshot().phase === 'game_over';
      case 'baseball':
        return baseballGame.getSnapshot().phase === 'game_over';
      case 'curling':
        return curlingGame.getSnapshot().phase === 'game_over';
      case 'frisbee':
        return frisbeeGame.getSnapshot().phase === 'game_over';
      case 'boxing':
        return boxingGame.getSnapshot().phase === 'game_over';
      case 'pingpong':
        return pingpongGame.getSnapshot().phase === 'game_over';
      case 'shuffleboard':
        return shuffleboardGame.getSnapshot().phase === 'game_over';
      case 'airhockey':
        return airhockeyGame.getSnapshot().phase === 'game_over';
      case 'tennis':
        return tennisGame.getSnapshot().phase === 'game_over';
      case 'clayshooting':
        return clayGame.getSnapshot().phase === 'game_over';
      case 'cornhole':
        return cornholeGame.getSnapshot().phase === 'game_over';
      case 'dogfight':
        return dogfightGame.getSnapshot().phase === 'game_over';
      case 'chefflip':
        return chefflipGame.getSnapshot().phase === 'game_over';
      case 'rafting':
        return raftingGame.getSnapshot().phase === 'game_over';
      case 'sumo':
        return sumoGame.getSnapshot().phase === 'game_over';
      case 'jetski':
        return jetskiGame.getSnapshot().phase === 'game_over';
      default:
        return bowlingReady && game.getSnapshot().phase === 'game_over';
    }
  };

  const abandonToHub = () => {
    const wasMidMatch = hudState.mode === 'game' && !isActiveGameFinished();
    returnToHub(wasMidMatch ? 'Returned to Main Menu — match not counted.' : undefined);
  };

  const castVote = (playerId: string, gameId: MinigameId) => {
    const spec = getMinigameById(gameId);
    if (!spec.playable) {
      showHubToast(`${spec.emoji} ${spec.name} is coming soon! Pick any playable sport to play now.`);
      transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
      return;
    }
    if (gameId === 'tennis' && hudState.connectedPlayers.filter((p) => p.connected).length > 4) {
      showHubToast('🎾 Tennis 2v2 supports up to 4 players max!');
      transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
      return;
    }
    audio.unlock();
    if (hudState.hubVotes[playerId] === gameId) {
      delete hudState.hubVotes[playerId];
      audio.playUiHover();
      transport.sendCtrlToPeer(playerId, {
        type: 'HAPTIC',
        v: PROTOCOL_VERSION,
        pattern: 'hold',
      });
    } else {
      hudState.hubVotes[playerId] = gameId;
      audio.playUiVote();
      transport.sendCtrlToPeer(playerId, {
        type: 'HAPTIC',
        v: PROTOCOL_VERSION,
        pattern: 'calibrated',
      });
    }
    recomputeVotesAndCountdown();
    broadcastHubState(true);
  };

  const isActiveController = (playerId: string): boolean => {
    if (hudState.activeGameId === 'darts') {
      return playerId === dartsGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'golf') {
      return golfReady && playerId === golfGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'archery') {
      return playerId === archeryGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'basketball') {
      return playerId === basketballGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'chambara') {
      const cs = chambaraGame.getSnapshot();
      return (
        cs.fighters.some((f) => f.playerId === playerId) ||
        (cs.fighters[0].playerId === 'p1' && cs.fighters[1].isAi)
      );
    }
    if (hudState.activeGameId === 'baseball') {
      return playerId === baseballGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'curling') {
      return playerId === curlingGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'frisbee') {
      return playerId === frisbeeGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'boxing') {
      const bx = boxingGame.getSnapshot();
      return (
        bx.boxers.some((b) => b.playerId === playerId) ||
        (bx.boxers[0].playerId === 'p1' && bx.boxers[1].isAi)
      );
    }
    if (hudState.activeGameId === 'pingpong') {
      const pp = pingpongGame.getSnapshot();
      return (
        pp.players.some((p) => p.playerId === playerId) ||
        (pp.players[0].playerId === 'p1' && pp.players[1].isAi)
      );
    }
    if (hudState.activeGameId === 'shuffleboard') {
      return playerId === shuffleboardGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'airhockey') {
      const ah = airhockeyGame.getSnapshot();
      return (
        ah.players.some((p) => p.playerId === playerId) ||
        (!ah.tournament && ah.players[0].playerId === 'p1' && ah.players[1].isAi)
      );
    }
    if (hudState.activeGameId === 'tennis') {
      const ts = tennisGame.getSnapshot();
      if (ts.phase === 'pick_slots') {
        return ts.humanEntrants.some((h) => h.playerId === playerId) || ts.humanEntrants[0]?.playerId === 'p1';
      }
      return (
        ts.slots.some((s) => !s.isAi && s.playerId === playerId) ||
        ts.humanEntrants.some((h) => h.playerId === playerId)
      );
    }
    if (hudState.activeGameId === 'clayshooting') {
      return playerId === clayGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'cornhole') {
      return playerId === cornholeGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'dogfight') {
      const df = dogfightGame.getSnapshot();
      return (
        df.fighters.some((f) => f.playerId === playerId) ||
        (!df.tournament && df.fighters[0].playerId === 'p1' && df.fighters[1].isAi)
      );
    }
    if (hudState.activeGameId === 'chefflip') {
      const cf = chefflipGame.getSnapshot();
      return cf.chefs.some((c) => !c.isAi && c.playerId === playerId);
    }
    if (hudState.activeGameId === 'rafting') {
      const rf = raftingGame.getSnapshot();
      return rf.boats.some((b) => !b.isAi && b.playerId === playerId);
    }
    if (hudState.activeGameId === 'sumo') {
      const sm = sumoGame.getSnapshot();
      return sm.fighters.some((f) => !f.isAi && f.playerId === playerId);
    }
    if (hudState.activeGameId === 'jetski') {
      const js = jetskiGame.getSnapshot();
      return js.riders.some((r) => !r.isAi && r.playerId === playerId);
    }
    return bowlingReady && playerId === game.getSnapshot().activePlayerId;
  };

  const sendHapticToActive = (pattern: 'pin_hit' | 'strike' | 'spare' | 'gutter') => {
    const activeId =
      hudState.activeGameId === 'darts'
        ? dartsGame.getSnapshot().activePlayerId
        : hudState.activeGameId === 'golf'
          ? golfReady
            ? golfGame.getSnapshot().activePlayerId
            : ''
          : hudState.activeGameId === 'archery'
            ? archeryGame.getSnapshot().activePlayerId
            : hudState.activeGameId === 'basketball'
              ? basketballGame.getSnapshot().activePlayerId
              : hudState.activeGameId === 'baseball'
                ? baseballGame.getSnapshot().activePlayerId
                : hudState.activeGameId === 'curling'
                  ? curlingGame.getSnapshot().activePlayerId
                  : hudState.activeGameId === 'frisbee'
                    ? frisbeeGame.getSnapshot().activePlayerId
                    : hudState.activeGameId === 'shuffleboard'
                      ? shuffleboardGame.getSnapshot().activePlayerId
                      : hudState.activeGameId === 'cornhole'
                        ? cornholeGame.getSnapshot().activePlayerId
                        : bowlingReady
                        ? game.getSnapshot().activePlayerId
                        : '';
    if (hudState.connectedPlayers.some((p) => p.playerId === activeId && p.connected)) {
      transport.sendCtrlToPeer(activeId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
    } else {
      transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
    }
  };

  const pushCornholeTurnStateToPeer = (playerId: string, chSnap: CornholeSnapshot) => {
    const active = chSnap.players[chSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = chSnap.players.find((p) => p.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'cornhole',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: chSnap.round,
      roll: active.bagsRemaining,
      canThrow: hudState.mode === 'game' && chSnap.phase === 'aiming' && isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : chSnap.phase === 'game_over'
            ? 'game_over'
            : chSnap.phase === 'flying'
              ? 'rolling'
              : 'aiming',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: chSnap.lastCallout ?? undefined,
    });
  };

  const pushDogfightTurnStateToPeer = (playerId: string, dfSnap: DogfightSnapshot) => {
    const me = dfSnap.fighters.find((f) => f.playerId === playerId) ?? dfSnap.fighters[0];
    const isBracket = dfSnap.phase === 'bracket_intro' || dfSnap.phase === 'bracket_between';
    const isFighter =
      dfSnap.fighters.some((f) => f.playerId === playerId) ||
      (!dfSnap.tournament && dfSnap.fighters[0].playerId === 'p1' && dfSnap.fighters[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'dogfight',
      activePlayerId: isFighter ? playerId : dfSnap.fighters[0].playerId,
      activePlayerName: isFighter
        ? me.name
        : `${dfSnap.fighters[0].name} vs ${dfSnap.fighters[1].name}`,
      frame: 1,
      roll: me.balloons,
      canThrow: hudState.mode === 'game' && dfSnap.phase === 'fighting' && isFighter,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : dfSnap.phase === 'game_over'
            ? 'game_over'
            : isBracket
              ? 'resetting'
              : 'aiming',
      totalScore: me.balloons,
      lastCallout: dfSnap.lastCallout ?? undefined,
    });
  };

  const pushChefFlipTurnStateToPeer = (playerId: string, cfSnap: ChefFlipSnapshot) => {
    const me = cfSnap.chefs.find((c) => !c.isAi && c.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'chefflip',
      activePlayerId: playerId,
      activePlayerName: me?.name ?? 'Chef',
      frame: me?.dishesServed ?? 0,
      roll: me?.combo ?? 0,
      canThrow: hudState.mode === 'game' && cfSnap.phase === 'playing' && Boolean(me),
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : cfSnap.phase === 'game_over'
            ? 'game_over'
            : 'aiming',
      totalScore: me?.score ?? 0,
      lastCallout: cfSnap.lastCallout ?? undefined,
    });
  };

  const pushRaftingTurnStateToPeer = (playerId: string, rfSnap: RaftingSnapshot) => {
    const me = rfSnap.boats.find((b) => !b.isAi && b.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'rafting',
      activePlayerId: playerId,
      activePlayerName: me?.name ?? 'Racer',
      frame: me?.rank ?? 1,
      roll: me?.gatesCleared ?? 0,
      canThrow: hudState.mode === 'game' && rfSnap.phase === 'racing' && Boolean(me) && !me!.finished,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : rfSnap.phase === 'game_over'
            ? 'game_over'
            : 'aiming',
      totalScore: Math.round(me?.z ?? 0),
      lastCallout: rfSnap.lastCallout ?? undefined,
    });
  };

  const pushSumoTurnStateToPeer = (playerId: string, smSnap: SumoSnapshot) => {
    const me = smSnap.fighters.find((f) => !f.isAi && f.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'sumo',
      activePlayerId: playerId,
      activePlayerName: me?.name ?? 'Sumo',
      frame: smSnap.round,
      roll: me?.roundWins ?? 0,
      canThrow: hudState.mode === 'game' && smSnap.phase === 'fighting' && Boolean(me?.alive),
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : smSnap.phase === 'game_over'
            ? 'game_over'
            : 'aiming',
      totalScore: me?.kos ?? 0,
      lastCallout: smSnap.lastCallout ?? undefined,
    });
  };

  const pushJetSkiTurnStateToPeer = (playerId: string, jsSnap: JetSkiSnapshot) => {
    const me = jsSnap.riders.find((r) => !r.isAi && r.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'jetski',
      activePlayerId: playerId,
      activePlayerName: me?.name ?? 'Rider',
      frame: me?.rank ?? 1,
      roll: Math.round(me?.boostGauge ?? 0),
      canThrow: hudState.mode === 'game' && jsSnap.phase === 'racing' && Boolean(me) && !me!.finished,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : jsSnap.phase === 'game_over'
            ? 'game_over'
            : 'aiming',
      totalScore: me?.score ?? 0,
      lastCallout: jsSnap.lastCallout ?? undefined,
    });
  };

  const pushClayShootingTurnStateToPeer = (playerId: string, csSnap: ClayShootingSnapshot) => {
    const active = csSnap.players[csSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = csSnap.players.find((p) => p.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'clayshooting',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: csSnap.round,
      roll: csSnap.shellsLeft,
      canThrow: hudState.mode === 'game' && csSnap.phase === 'flying' && isMyTurn && csSnap.shellsLeft > 0,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : csSnap.phase === 'game_over'
            ? 'game_over'
            : csSnap.phase === 'flying'
              ? 'aiming'
              : 'resetting',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: csSnap.lastCallout ?? undefined,
    });
  };

  const pushAirHockeyTurnStateToPeer = (playerId: string, ahSnap: AirHockeySnapshot) => {
    const me = ahSnap.players.find((p) => p.playerId === playerId) ?? ahSnap.players[0];
    const isBracket = ahSnap.phase === 'bracket_intro' || ahSnap.phase === 'bracket_between';
    const isPlayer =
      ahSnap.players.some((p) => p.playerId === playerId) ||
      (!ahSnap.tournament && ahSnap.players[0].playerId === 'p1' && ahSnap.players[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'airhockey',
      activePlayerId: isPlayer ? playerId : ahSnap.players[0].playerId,
      activePlayerName: isPlayer ? me.name : `${ahSnap.players[0].name} vs ${ahSnap.players[1].name}`,
      frame: ahSnap.players[0].score + ahSnap.players[1].score + 1,
      roll: me.score,
      canThrow: hudState.mode === 'game' && ahSnap.phase === 'playing' && isPlayer,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : ahSnap.phase === 'game_over'
            ? 'game_over'
            : ahSnap.phase === 'playing'
              ? 'aiming'
              : 'resetting',
      totalScore: me.score,
      lastCallout: isBracket ? 'TOURNAMENT BRACKET — WATCH TV!' : (ahSnap.lastCallout ?? undefined),
    });
  };

  const pushTennisTurnStateToPeer = (playerId: string, tSnap: TennisSnapshot) => {
    const isPicking = tSnap.phase === 'pick_slots';
    const mySlot = tSnap.slots.find((s) => !s.isAi && s.playerId === playerId);
    const myTeam: 0 | 1 = mySlot?.team ?? 0;
    const isHuman =
      tSnap.humanEntrants.some((h) => h.playerId === playerId) ||
      (tSnap.humanEntrants[0]?.playerId === 'p1' && tSnap.humanEntrants.length === 1);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'tennis',
      activePlayerId: isHuman ? playerId : (tSnap.humanEntrants[0]?.playerId ?? 'p1'),
      activePlayerName: mySlot?.name ?? (myTeam === 0 ? 'Team A' : 'Team B'),
      frame: tSnap.teamGames[0] + tSnap.teamGames[1] + 1,
      roll: tSnap.rallyCount,
      canThrow:
        hudState.mode === 'game' &&
        (isPicking || tSnap.phase === 'serve' || tSnap.phase === 'rally') &&
        isHuman,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : tSnap.phase === 'game_over'
            ? 'game_over'
            : isPicking
              ? 'picking'
              : tSnap.phase === 'serve' || tSnap.phase === 'rally'
                ? 'aiming'
                : 'resetting',
      totalScore: tSnap.teamGames[myTeam],
      lastCallout: tSnap.lastCallout ?? undefined,
    });
  };

  const pushShuffleboardTurnStateToPeer = (playerId: string, sSnap: ShuffleboardSnapshot) => {
    const active = sSnap.players[sSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = sSnap.players.find((pl) => pl.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'shuffleboard',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: sSnap.round,
      roll: active.pucksLeft,
      canThrow: hudState.mode === 'game' && sSnap.phase === 'aiming' && isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : sSnap.phase === 'game_over'
            ? 'game_over'
            : sSnap.phase === 'aiming'
              ? 'aiming'
              : sSnap.phase === 'sliding'
                ? 'rolling'
                : 'resetting',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: sSnap.lastCallout ?? undefined,
    });
  };

  const pushPingPongTurnStateToPeer = (playerId: string, ppSnap: PingPongSnapshot) => {
    const me = ppSnap.players.find((p) => p.playerId === playerId) ?? ppSnap.players[0];
    const isBracket = ppSnap.phase === 'bracket_intro' || ppSnap.phase === 'bracket_between';
    const isPlayer =
      ppSnap.players.some((p) => p.playerId === playerId) ||
      (!ppSnap.tournament && ppSnap.players[0].playerId === 'p1' && ppSnap.players[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'pingpong',
      activePlayerId: isPlayer ? playerId : ppSnap.players[0].playerId,
      activePlayerName: isPlayer ? me.name : `${ppSnap.players[0].name} vs ${ppSnap.players[1].name}`,
      frame: ppSnap.rallyCount,
      roll: ppSnap.players[0].score,
      canThrow:
        hudState.mode === 'game' &&
        (ppSnap.phase === 'serve' || ppSnap.phase === 'rally') &&
        isPlayer,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : ppSnap.phase === 'game_over'
            ? 'game_over'
            : ppSnap.phase === 'serve' || ppSnap.phase === 'rally'
              ? 'aiming'
              : 'resetting',
      totalScore: me.score,
      lastCallout: isBracket ? 'TOURNAMENT BRACKET — WATCH TV!' : (ppSnap.lastCallout ?? undefined),
    });
  };

  const pushBoxingTurnStateToPeer = (playerId: string, bxSnap: BoxingSnapshot) => {
    const me = bxSnap.boxers.find((b) => b.playerId === playerId) ?? bxSnap.boxers[0];
    const isBracket = bxSnap.phase === 'bracket_intro' || bxSnap.phase === 'bracket_between';
    const isBoxer =
      bxSnap.boxers.some((b) => b.playerId === playerId) ||
      (!bxSnap.tournament && bxSnap.boxers[0].playerId === 'p1' && bxSnap.boxers[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'boxing',
      activePlayerId: isBoxer ? playerId : bxSnap.boxers[0].playerId,
      activePlayerName: isBoxer ? me.name : `${bxSnap.boxers[0].name} vs ${bxSnap.boxers[1].name}`,
      frame: Math.ceil(bxSnap.timeLeft),
      roll: me.hp,
      canThrow: hudState.mode === 'game' && (bxSnap.phase === 'fighting' || bxSnap.phase === 'knockdown') && isBoxer,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : bxSnap.phase === 'game_over'
            ? 'game_over'
            : bxSnap.phase === 'fighting'
              ? 'aiming'
              : 'resetting',
      totalScore: me.hp,
      lastCallout: isBracket ? 'TOURNAMENT BRACKET — WATCH TV!' : (bxSnap.lastCallout ?? undefined),
    });
  };

  const pushFrisbeeTurnStateToPeer = (playerId: string, fSnap: FrisbeeSnapshot) => {
    const active = fSnap.players[fSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = fSnap.players.find((pl) => pl.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'frisbee',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: fSnap.holeIndex + 1,
      roll: 1,
      canThrow: hudState.mode === 'game' && fSnap.phase === 'aiming' && isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : fSnap.phase === 'game_over'
            ? 'game_over'
            : fSnap.phase === 'aiming'
              ? 'aiming'
              : fSnap.phase === 'gliding'
                ? 'rolling'
                : 'resetting',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: fSnap.lastCallout ?? undefined,
    });
  };

  const pushCurlingTurnStateToPeer = (playerId: string, curSnap: CurlingSnapshot) => {
    const active = curSnap.players[curSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = curSnap.players.find((pl) => pl.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'curling',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: curSnap.end,
      roll: active.stonesLeftInEnd,
      canThrow: hudState.mode === 'game' && (curSnap.phase === 'aiming' || curSnap.phase === 'sliding') && isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : curSnap.phase === 'game_over'
            ? 'game_over'
            : curSnap.phase === 'aiming'
              ? 'aiming'
              : curSnap.phase === 'sliding'
                ? 'rolling'
                : 'resetting',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: curSnap.lastCallout ?? undefined,
    });
  };

  const pushBaseballTurnStateToPeer = (playerId: string, bbSnap: BaseballSnapshot) => {
    const active = bbSnap.players[bbSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = bbSnap.players.find((pl) => pl.playerId === playerId);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'baseball',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: bbSnap.pitchIndex + 1,
      roll: bbSnap.isGoldenPitch ? 2 : 1,
      canThrow:
        hudState.mode === 'game' &&
        (bbSnap.phase === 'batter_ready' || bbSnap.phase === 'windup' || bbSnap.phase === 'pitching') &&
        isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : bbSnap.phase === 'game_over'
            ? 'game_over'
            : bbSnap.phase === 'batter_ready'
              ? 'picking'
              : bbSnap.phase === 'pitching' || bbSnap.phase === 'windup'
                ? 'aiming'
                : 'rolling',
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: bbSnap.lastCallout ?? undefined,
    });
  };

  const pushChambaraTurnStateToPeer = (playerId: string, cSnap: ChambaraSnapshot) => {
    const me = cSnap.fighters.find((f) => f.playerId === playerId) ?? cSnap.fighters[0];
    const isBracket = cSnap.phase === 'bracket_intro' || cSnap.phase === 'bracket_between';
    const isDuelist =
      cSnap.fighters.some((f) => f.playerId === playerId) ||
      (!cSnap.tournament && cSnap.fighters[0].playerId === 'p1' && cSnap.fighters[1].isAi);
    const mappedPhase =
      hudState.mode !== 'game'
        ? 'lobby'
        : cSnap.phase === 'game_over'
          ? 'game_over'
          : cSnap.phase === 'fighting'
            ? 'aiming'
            : 'resetting';
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'chambara',
      activePlayerId: isDuelist ? playerId : cSnap.fighters[0].playerId,
      activePlayerName: isDuelist ? me.name : `${cSnap.fighters[0].name} vs ${cSnap.fighters[1].name}`,
      frame: cSnap.round,
      roll: me.roundsWon,
      canThrow: hudState.mode === 'game' && cSnap.phase === 'fighting' && isDuelist,
      phase: mappedPhase,
      totalScore: me.roundsWon,
      lastCallout: isBracket ? 'TOURNAMENT BRACKET — WATCH TV!' : (cSnap.lastCallout ?? undefined),
    });
  };

  const pushBasketballTurnStateToPeer = (playerId: string, bSnap: BasketballSnapshot) => {
    const active = bSnap.players[bSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = bSnap.players.find((pl) => pl.playerId === playerId);
    const mappedPhase =
      hudState.mode !== 'game'
        ? 'lobby'
        : bSnap.phase === 'game_over'
          ? 'game_over'
          : bSnap.phase === 'pick_money_rack'
            ? 'picking'
            : bSnap.phase === 'ready' || bSnap.phase === 'grabbing' || bSnap.phase === 'holding'
              ? 'aiming'
              : bSnap.phase === 'flying'
                ? 'rolling'
                : 'resetting';
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'basketball',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: bSnap.spotIndex + 1,
      roll: bSnap.ballInRack,
      canThrow:
        hudState.mode === 'game' &&
        (bSnap.phase === 'pick_money_rack' ||
          bSnap.phase === 'ready' ||
          bSnap.phase === 'grabbing' ||
          bSnap.phase === 'holding') &&
        isMyTurn,
      phase: mappedPhase,
      totalScore: myScore?.totalScore ?? 0,
      lastCallout:
        bSnap.phase === 'result' && bSnap.lastOutcome?.made && bSnap.lastOutcome.pureSwish
          ? `SWISH! +${bSnap.lastOutcome.points}`
          : undefined,
      moneyRackIndex: bSnap.moneyRackIndex ?? undefined,
      isMoneyBall: bSnap.isMoneyBall,
    });
  };

  const pushArcheryTurnStateToPeer = (playerId: string, aSnap: ArcherySnapshot) => {
    const active = aSnap.players[aSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = aSnap.players.find((pl) => pl.playerId === playerId);
    const mappedPhase =
      hudState.mode !== 'game'
        ? 'lobby'
        : aSnap.phase === 'game_over'
          ? 'game_over'
          : aSnap.phase === 'aiming'
            ? 'aiming'
            : aSnap.phase === 'flying'
              ? 'rolling'
              : 'resetting';
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'archery',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: aSnap.round,
      roll: aSnap.arrowInTurn,
      canThrow: hudState.mode === 'game' && aSnap.phase === 'aiming' && isMyTurn,
      phase: mappedPhase,
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: aSnap.lastCallout ?? undefined,
    });
  };

  const pushGolfTurnStateToPeer = (playerId: string, gSnap: GolfSnapshot) => {
    const active = gSnap.players[gSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = gSnap.players.find((pl) => pl.playerId === playerId);
    const mappedPhase =
      hudState.mode !== 'game'
        ? 'lobby'
        : gSnap.phase === 'game_over'
          ? 'game_over'
          : gSnap.phase === 'aiming'
            ? 'aiming'
            : gSnap.phase === 'rolling'
              ? 'rolling'
              : 'resetting';
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'golf',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: gSnap.holeNumber,
      roll: active.currentHoleStrokes + 1,
      canThrow: hudState.mode === 'game' && gSnap.phase === 'aiming' && isMyTurn,
      phase: mappedPhase,
      totalScore: myScore?.totalStrokes ?? 0,
      lastCallout: gSnap.lastCallout ?? undefined,
    });
  };

  const pushDartsTurnStateToPeer = (playerId: string, dSnap: DartsSnapshot) => {
    const active = dSnap.players[dSnap.activePlayerIndex];
    if (!active) return;
    const isMyTurn = playerId === active.playerId;
    const myScore = dSnap.players.find((pl) => pl.playerId === playerId);
    const mappedPhase =
      hudState.mode !== 'game'
        ? 'lobby'
        : dSnap.phase === 'game_over'
          ? 'game_over'
          : dSnap.phase === 'aiming'
            ? 'aiming'
            : dSnap.phase === 'flying'
              ? 'rolling'
              : 'resetting';
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'darts',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: dSnap.round,
      roll: dSnap.dartInTurn,
      canThrow: hudState.mode === 'game' && dSnap.phase === 'aiming' && isMyTurn,
      phase: mappedPhase,
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: dSnap.lastCallout ?? undefined,
      round: dSnap.round,
      maxRounds: dSnap.maxRounds,
      dartInTurn: dSnap.dartInTurn,
      turnScore: active.currentTurnScore,
    });
  };

  const pushTurnStateToPeer = (playerId: string, snap: BowlingSnapshot) => {
    if (hudState.activeGameId === 'darts') {
      pushDartsTurnStateToPeer(playerId, dartsGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'golf') {
      if (golfReady) pushGolfTurnStateToPeer(playerId, golfGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'archery') {
      pushArcheryTurnStateToPeer(playerId, archeryGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'basketball') {
      pushBasketballTurnStateToPeer(playerId, basketballGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'chambara') {
      pushChambaraTurnStateToPeer(playerId, chambaraGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'baseball') {
      pushBaseballTurnStateToPeer(playerId, baseballGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'curling') {
      pushCurlingTurnStateToPeer(playerId, curlingGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'frisbee') {
      pushFrisbeeTurnStateToPeer(playerId, frisbeeGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'boxing') {
      pushBoxingTurnStateToPeer(playerId, boxingGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'pingpong') {
      pushPingPongTurnStateToPeer(playerId, pingpongGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'shuffleboard') {
      pushShuffleboardTurnStateToPeer(playerId, shuffleboardGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'airhockey') {
      pushAirHockeyTurnStateToPeer(playerId, airhockeyGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'tennis') {
      pushTennisTurnStateToPeer(playerId, tennisGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'clayshooting') {
      pushClayShootingTurnStateToPeer(playerId, clayGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'cornhole') {
      pushCornholeTurnStateToPeer(playerId, cornholeGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'dogfight') {
      pushDogfightTurnStateToPeer(playerId, dogfightGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'chefflip') {
      pushChefFlipTurnStateToPeer(playerId, chefflipGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'rafting') {
      pushRaftingTurnStateToPeer(playerId, raftingGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'sumo') {
      pushSumoTurnStateToPeer(playerId, sumoGame.getSnapshot());
      return;
    }
    if (hudState.activeGameId === 'jetski') {
      pushJetSkiTurnStateToPeer(playerId, jetskiGame.getSnapshot());
      return;
    }
    const active = snap.players[snap.activePlayerIndex];
    if (!active) return;
    const phase =
      hudState.mode !== 'game'
        ? 'lobby'
        : snap.phase === 'rolling'
          ? 'rolling'
          : snap.phase === 'resetting'
            ? 'resetting'
            : snap.phase === 'game_over'
              ? 'game_over'
              : 'aiming';
    const myScore = snap.players.find((pl) => pl.playerId === playerId);
    const isMyTurn = playerId === active.playerId;
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'bowling',
      activePlayerId: active.playerId,
      activePlayerName: active.name,
      frame: myScore?.currentFrame ?? active.currentFrame,
      roll: isMyTurn ? active.currentRollInFrame : (myScore?.currentRollInFrame ?? 1),
      canThrow: hudState.mode === 'game' && snap.phase === 'aiming' && isMyTurn,
      phase,
      totalScore: myScore?.totalScore ?? 0,
      lastCallout: snap.lastCallout ?? undefined,
    });
  };

  const broadcastActiveTurnState = () => {
    if (hudState.activeGameId === 'darts') {
      const ds = dartsGame.getSnapshot();
      const active = ds.players[ds.activePlayerIndex];
      if (!active) return;
      const key = `darts:${hudState.mode}:${ds.round}:${ds.dartInTurn}:${ds.phase}:${active.playerId}:${ds.lastCallout ?? ''}:${ds.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushDartsTurnStateToPeer(peer.playerId, ds);
      }
      return;
    }
    if (hudState.activeGameId === 'golf') {
      if (!golfReady) return;
      const gs = golfGame.getSnapshot();
      const active = gs.players[gs.activePlayerIndex];
      if (!active) return;
      const key = `golf:${hudState.mode}:${gs.holeNumber}:${active.currentHoleStrokes}:${gs.phase}:${active.playerId}:${gs.lastCallout ?? ''}:${gs.players.map((p) => p.totalStrokes).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushGolfTurnStateToPeer(peer.playerId, gs);
      }
      return;
    }
    if (hudState.activeGameId === 'archery') {
      const as = archeryGame.getSnapshot();
      const active = as.players[as.activePlayerIndex];
      if (!active) return;
      const key = `archery:${hudState.mode}:${as.round}:${as.arrowInTurn}:${as.phase}:${active.playerId}:${as.lastCallout ?? ''}:${as.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushArcheryTurnStateToPeer(peer.playerId, as);
      }
      return;
    }
    if (hudState.activeGameId === 'basketball') {
      const bs = basketballGame.getSnapshot();
      const active = bs.players[bs.activePlayerIndex];
      if (!active) return;
      const key = `basketball:${hudState.mode}:${bs.spotIndex}:${bs.ballInRack}:${bs.phase}:${active.playerId}:${bs.lastCallout ?? ''}:${bs.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushBasketballTurnStateToPeer(peer.playerId, bs);
      }
      return;
    }
    if (hudState.activeGameId === 'chambara') {
      const cs = chambaraGame.getSnapshot();
      const key = `chambara:${hudState.mode}:${cs.round}:${cs.phase}:${cs.fighters[0].roundsWon}-${cs.fighters[1].roundsWon}:${cs.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushChambaraTurnStateToPeer(peer.playerId, cs);
      }
      return;
    }
    if (hudState.activeGameId === 'baseball') {
      const bbs = baseballGame.getSnapshot();
      const active = bbs.players[bbs.activePlayerIndex];
      if (!active) return;
      const key = `baseball:${hudState.mode}:${bbs.pitchIndex}:${bbs.phase}:${active.playerId}:${bbs.lastCallout ?? ''}:${bbs.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushBaseballTurnStateToPeer(peer.playerId, bbs);
      }
      return;
    }
    if (hudState.activeGameId === 'curling') {
      const curs = curlingGame.getSnapshot();
      const active = curs.players[curs.activePlayerIndex];
      if (!active) return;
      const key = `curling:${hudState.mode}:${curs.end}:${curs.phase}:${active.playerId}:${active.stonesLeftInEnd}:${curs.lastCallout ?? ''}:${curs.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushCurlingTurnStateToPeer(peer.playerId, curs);
      }
      return;
    }
    if (hudState.activeGameId === 'frisbee') {
      const fs = frisbeeGame.getSnapshot();
      const active = fs.players[fs.activePlayerIndex];
      if (!active) return;
      const key = `frisbee:${hudState.mode}:${fs.holeIndex}:${fs.phase}:${active.playerId}:${fs.lastCallout ?? ''}:${fs.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushFrisbeeTurnStateToPeer(peer.playerId, fs);
      }
      return;
    }
    if (hudState.activeGameId === 'boxing') {
      const bx = boxingGame.getSnapshot();
      const key = `boxing:${hudState.mode}:${bx.phase}:${bx.boxers[0].playerId}-${bx.boxers[1].playerId}:${bx.boxers[0].hp}-${bx.boxers[1].hp}:${bx.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushBoxingTurnStateToPeer(peer.playerId, bx);
      }
      return;
    }
    if (hudState.activeGameId === 'pingpong') {
      const pp = pingpongGame.getSnapshot();
      const key = `pingpong:${hudState.mode}:${pp.phase}:${pp.players[0].playerId}-${pp.players[1].playerId}:${pp.players[0].score}-${pp.players[1].score}:${pp.rallyCount}:${pp.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushPingPongTurnStateToPeer(peer.playerId, pp);
      }
      return;
    }
    if (hudState.activeGameId === 'shuffleboard') {
      const ss = shuffleboardGame.getSnapshot();
      const active = ss.players[ss.activePlayerIndex];
      if (!active) return;
      const key = `shuffleboard:${hudState.mode}:${ss.round}:${ss.phase}:${active.playerId}:${active.pucksLeft}:${ss.lastCallout ?? ''}:${ss.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushShuffleboardTurnStateToPeer(peer.playerId, ss);
      }
      return;
    }
    if (hudState.activeGameId === 'airhockey') {
      const ah = airhockeyGame.getSnapshot();
      const key = `airhockey:${hudState.mode}:${ah.phase}:${ah.players[0].playerId}-${ah.players[1].playerId}:${ah.players[0].score}-${ah.players[1].score}:${ah.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushAirHockeyTurnStateToPeer(peer.playerId, ah);
      }
      return;
    }
    if (hudState.activeGameId === 'tennis') {
      const ts = tennisGame.getSnapshot();
      const picksKey = ts.pickAssignments.map((s) => s?.playerId ?? '_').join(',');
      const key = `tennis:${hudState.mode}:${ts.phase}:${picksKey}:${ts.teamGames.join('-')}:${ts.teamPointLabels.join('-')}:${ts.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushTennisTurnStateToPeer(peer.playerId, ts);
      }
      return;
    }
    if (hudState.activeGameId === 'clayshooting') {
      const cs = clayGame.getSnapshot();
      const key = `clay:${hudState.mode}:${cs.phase}:${cs.round}:${cs.pullInRound}:${cs.shellsLeft}:${cs.activePlayerId}:${cs.lastCallout ?? ''}:${cs.players.map((p) => p.totalScore).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushClayShootingTurnStateToPeer(peer.playerId, cs);
      }
      return;
    }
    if (hudState.activeGameId === 'cornhole') {
      const ch = cornholeGame.getSnapshot();
      const key = `cornhole:${hudState.mode}:${ch.phase}:${ch.round}:${ch.activePlayerId}:${ch.lastCallout ?? ''}:${ch.players.map((p) => `${p.totalScore}:${p.bagsRemaining}`).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushCornholeTurnStateToPeer(peer.playerId, ch);
      }
      return;
    }
    if (hudState.activeGameId === 'dogfight') {
      const df = dogfightGame.getSnapshot();
      const key = `dogfight:${hudState.mode}:${df.phase}:${df.fighters[0].playerId}:${df.fighters[1].playerId}:${df.fighters[0].balloons}:${df.fighters[1].balloons}:${df.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushDogfightTurnStateToPeer(peer.playerId, df);
      }
      return;
    }
    if (hudState.activeGameId === 'chefflip') {
      const cf = chefflipGame.getSnapshot();
      const key = `chefflip:${hudState.mode}:${cf.phase}:${cf.chefs.map((c) => `${c.score}:${c.combo}:${c.dishesServed}`).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushChefFlipTurnStateToPeer(peer.playerId, cf);
      }
      return;
    }
    if (hudState.activeGameId === 'rafting') {
      const rf = raftingGame.getSnapshot();
      const key = `rafting:${hudState.mode}:${rf.phase}:${rf.lastCallout ?? ''}:${rf.boats.map((b) => `${b.rank}:${b.gatesCleared}:${Math.floor(b.z / 10)}:${b.finished ? 1 : 0}`).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushRaftingTurnStateToPeer(peer.playerId, rf);
      }
      return;
    }
    if (hudState.activeGameId === 'sumo') {
      const sm = sumoGame.getSnapshot();
      const key = `sumo:${hudState.mode}:${sm.phase}:${sm.round}:${sm.lastCallout ?? ''}:${sm.fighters.map((f) => `${f.roundWins}:${f.kos}:${f.alive ? 1 : 0}`).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushSumoTurnStateToPeer(peer.playerId, sm);
      }
      return;
    }
    if (hudState.activeGameId === 'jetski') {
      const js = jetskiGame.getSnapshot();
      const key = `jetski:${hudState.mode}:${js.phase}:${js.lastCallout ?? ''}:${js.riders.map((r) => `${r.rank}:${r.gatesCleared}:${r.score}:${Math.floor(r.boostGauge / 20)}:${r.finished ? 1 : 0}`).join(',')}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushJetSkiTurnStateToPeer(peer.playerId, js);
      }
      return;
    }
    if (bowlingReady) {
      broadcastTurnState(game.getSnapshot());
    }
  };

  const awardCornholeWins = (ch: CornholeSnapshot) => {
    if (matchWinAwarded || !ch.winnerPlayerId) return;
    matchWinAwarded = true;
    if (hudState.connectedPlayers.some((p) => p.playerId === ch.winnerPlayerId)) {
      winStore[ch.winnerPlayerId] ??= {};
      winStore[ch.winnerPlayerId]!['cornhole'] = (winStore[ch.winnerPlayerId]!['cornhole'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardDogfightWins = (df: DogfightSnapshot) => {
    if (matchWinAwarded || !df.winnerPlayerId) return;
    matchWinAwarded = true;
    const isHuman =
      df.fighters.some((f) => f.playerId === df.winnerPlayerId && !f.isAi) ||
      hudState.connectedPlayers.some((p) => p.playerId === df.winnerPlayerId);
    if (isHuman && df.winnerPlayerId !== 'ai-pilot') {
      winStore[df.winnerPlayerId] ??= {};
      winStore[df.winnerPlayerId]!['dogfight'] = (winStore[df.winnerPlayerId]!['dogfight'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardChefFlipWins = (cf: ChefFlipSnapshot) => {
    if (matchWinAwarded || !cf.winnerPlayerId) return;
    matchWinAwarded = true;
    const winner = cf.chefs.find((c) => c.playerId === cf.winnerPlayerId);
    if (winner && !winner.isAi) {
      winStore[winner.playerId] ??= {};
      winStore[winner.playerId]!['chefflip'] = (winStore[winner.playerId]!['chefflip'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardSimultaneousWin = (
    sport: 'rafting' | 'sumo' | 'jetski',
    winnerPlayerId: string | null,
    isHumanWinner: boolean,
  ) => {
    if (matchWinAwarded || !winnerPlayerId) return;
    matchWinAwarded = true;
    if (isHumanWinner) {
      winStore[winnerPlayerId] ??= {};
      winStore[winnerPlayerId]![sport] = (winStore[winnerPlayerId]![sport] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardClayShootingWins = (cs: ClayShootingSnapshot) => {
    if (matchWinAwarded || cs.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...cs.players.map((p) => p.totalScore));
    if (maxScore > 0 || cs.players.length === 1) {
      for (const p of cs.players) {
        if (p.totalScore === maxScore) {
          winStore[p.playerId] ??= {};
          winStore[p.playerId]!['clayshooting'] = (winStore[p.playerId]!['clayshooting'] ?? 0) + 1;
        }
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardAirHockeyWins = (ah: AirHockeySnapshot) => {
    if (matchWinAwarded || !ah.winnerPlayerId) return;
    matchWinAwarded = true;
    const winner = ah.players.find((p) => p.playerId === ah.winnerPlayerId);
    if (winner && !winner.isAi) {
      winStore[winner.playerId] ??= {};
      winStore[winner.playerId]!['airhockey'] = (winStore[winner.playerId]!['airhockey'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardTennisWins = (ts: TennisSnapshot) => {
    if (matchWinAwarded || ts.winnerTeam === null) return;
    matchWinAwarded = true;
    for (const s of ts.slots) {
      if (s.team === ts.winnerTeam && !s.isAi) {
        winStore[s.playerId] ??= {};
        winStore[s.playerId]!['tennis'] = (winStore[s.playerId]!['tennis'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardShuffleboardWins = (ss: ShuffleboardSnapshot) => {
    if (matchWinAwarded || ss.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...ss.players.map((p) => p.totalScore));
    for (const p of ss.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['shuffleboard'] = (winStore[p.playerId]!['shuffleboard'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardPingPongWins = (pp: PingPongSnapshot) => {
    if (matchWinAwarded || !pp.winnerPlayerId) return;
    matchWinAwarded = true;
    const win = pp.players.find((p) => p.playerId === pp.winnerPlayerId);
    if (win && !win.isAi) {
      winStore[win.playerId] ??= {};
      winStore[win.playerId]!['pingpong'] = (winStore[win.playerId]!['pingpong'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardBoxingWins = (bx: BoxingSnapshot) => {
    if (matchWinAwarded || !bx.winnerPlayerId) return;
    matchWinAwarded = true;
    const win = bx.boxers.find((b) => b.playerId === bx.winnerPlayerId);
    if (win && !win.isAi) {
      winStore[win.playerId] ??= {};
      winStore[win.playerId]!['boxing'] = (winStore[win.playerId]!['boxing'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardFrisbeeWins = (fs: FrisbeeSnapshot) => {
    if (matchWinAwarded || fs.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...fs.players.map((p) => p.totalScore));
    for (const p of fs.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['frisbee'] = (winStore[p.playerId]!['frisbee'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardCurlingWins = (curs: CurlingSnapshot) => {
    if (matchWinAwarded || curs.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...curs.players.map((p) => p.totalScore));
    for (const p of curs.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['curling'] = (winStore[p.playerId]!['curling'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardBaseballWins = (bbs: BaseballSnapshot) => {
    if (matchWinAwarded || bbs.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...bbs.players.map((p) => p.totalScore));
    for (const p of bbs.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['baseball'] = (winStore[p.playerId]!['baseball'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardChambaraWins = (cs: ChambaraSnapshot) => {
    if (matchWinAwarded || !cs.winnerPlayerId) return;
    matchWinAwarded = true;
    const winner = cs.fighters.find((f) => f.playerId === cs.winnerPlayerId);
    if (winner && !winner.isAi) {
      winStore[winner.playerId] ??= {};
      winStore[winner.playerId]!['chambara'] = (winStore[winner.playerId]!['chambara'] ?? 0) + 1;
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardBasketballWins = (bs: BasketballSnapshot) => {
    if (matchWinAwarded || bs.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...bs.players.map((p) => p.totalScore));
    for (const p of bs.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['basketball'] = (winStore[p.playerId]!['basketball'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardArcheryWins = (as: ArcherySnapshot) => {
    if (matchWinAwarded || as.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...as.players.map((p) => p.totalScore));
    for (const p of as.players) {
      if (p.totalScore === maxScore) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['archery'] = (winStore[p.playerId]!['archery'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardGolfWins = (gs: GolfSnapshot) => {
    if (matchWinAwarded || gs.players.length === 0) return;
    matchWinAwarded = true;
    const minStrokes = Math.min(...gs.players.map((p) => p.totalStrokes));
    for (const p of gs.players) {
      if (p.totalStrokes === minStrokes) {
        winStore[p.playerId] ??= {};
        winStore[p.playerId]!['golf'] = (winStore[p.playerId]!['golf'] ?? 0) + 1;
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const awardDartsWins = (ds: DartsSnapshot) => {
    if (matchWinAwarded || ds.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...ds.players.map((p) => p.totalScore));
    if (maxScore > 0 || ds.players.length === 1) {
      for (const p of ds.players) {
        if (p.totalScore === maxScore) {
          winStore[p.playerId] ??= {};
          winStore[p.playerId]!['darts'] = (winStore[p.playerId]!['darts'] ?? 0) + 1;
        }
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const broadcastTurnState = (snap: BowlingSnapshot) => {
    const active = snap.players[snap.activePlayerIndex];
    if (!active) return;
    const scoreSig = snap.players
      .map((pl) => `${pl.playerId}:${pl.currentFrame}:${pl.currentRollInFrame}:${pl.totalScore}`)
      .join('|');
    const peerSig = hudState.connectedPlayers
      .map((p) => `${p.playerId}:${p.connected ? 1 : 0}:${p.transport}`)
      .join(',');
    const key = `${hudState.mode}:${active.playerId}:${active.currentRollInFrame}:${snap.phase}:${snap.lastCallout ?? ''}:${scoreSig}:${peerSig}`;
    if (key === lastTurnBroadcastKey) return;
    lastTurnBroadcastKey = key;

    for (const peer of hudState.connectedPlayers) {
      if (!peer.connected) continue;
      pushTurnStateToPeer(peer.playerId, snap);
    }

    if (
      hudState.mode === 'game' &&
      snap.players.length > 1 &&
      snap.phase === 'aiming' &&
      active.playerId !== lastTurnBuzzPlayerId
    ) {
      lastTurnBuzzPlayerId = active.playerId;
      if (hudState.connectedPlayers.some((p) => p.playerId === active.playerId && p.connected)) {
        transport.sendCtrlToPeer(active.playerId, {
          type: 'HAPTIC',
          v: PROTOCOL_VERSION,
          pattern: 'connected',
        });
      }
    }
  };

  const awardBowlingWins = (snap: BowlingSnapshot) => {
    if (matchWinAwarded || snap.players.length === 0) return;
    matchWinAwarded = true;
    const maxScore = Math.max(...snap.players.map((p) => p.totalScore));
    if (maxScore > 0 || snap.players.length === 1) {
      for (const p of snap.players) {
        if (p.totalScore === maxScore) {
          winStore[p.playerId] ??= {};
          winStore[p.playerId]!['bowling'] = (winStore[p.playerId]!['bowling'] ?? 0) + 1;
        }
      }
    }
    syncLeaderboardAndHost();
    broadcastHubState(true);
    hudDirty = true;
  };

  const flipHubPage = (delta: -1 | 1) => {
    const next = clamp(hudState.hubPage + delta, 0, TOTAL_HUB_PAGES - 1);
    if (next !== hudState.hubPage) {
      hudState.hubPage = next;
      invalidateHubHitRects();
      audio.unlock();
      audio.playUiHover();
      broadcastHubState(true);
      hudDirty = true;
    }
  };

  const transport = new HostTransport({
    onRoomCreated: (code) => {
      hudState.roomCode = code;
      hudState.controllerUrl = resolveControllerUrl(code, signalingUrl);
      hudDirty = true;
    },
    onPlayersChange: (players: PlayerSummary[]) => {
      hudState.connectedPlayers = players;
      // Seed pointer slots for newly joined players
      players.forEach((p, idx) => {
        if (!pointerMap.has(p.playerId)) {
          const sx = clamp(0.35 + (idx % 2) * 0.25, 0.1, 0.9);
          const sy = clamp(0.38 + Math.floor(idx / 2) * 0.18, 0.15, 0.8);
          pointerMap.set(p.playerId, {
            x: sx,
            y: sy,
            tiltRad: 0,
            displayX: sx,
            displayY: sy,
            displayTiltRad: 0,
            visible: true,
            hoveredGameId: null,
            hoveredTarget: null,
          });
        }
      });

      syncLeaderboardAndHost();
      syncPointersView();
      if (hudState.mode === 'hub') {
        recomputeVotesAndCountdown();
      }
      if (hudState.mode === 'briefing' || hudState.mode === 'game') {
        const { readyEval, exitEval } = recomputeBriefingAndExit();
        if (hudState.mode === 'briefing' && readyEval.allReady) {
          startActiveGame();
          return;
        }
        if (hudState.mode === 'game' && exitEval.shouldExit) {
          abandonToHub();
          return;
        }
      }

      if (hudState.mode === 'game' && hudState.activeGameId === 'darts') {
        if (dartsGame.getSnapshot().players.every((p) => p.rounds.length === 0) && dartsGame.getSnapshot().stuckDarts.length === 0) {
          dartsGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            dartsGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.dartsSnapshot = dartsGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'golf' && golfReady) {
        if (golfGame.getSnapshot().players.every((p) => p.totalStrokes === 0) && golfGame.getSnapshot().holeIndex === 0) {
          golfGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            golfGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.golfSnapshot = golfGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'archery') {
        if (archeryGame.getSnapshot().players.every((p) => p.rounds.length === 0) && archeryGame.getSnapshot().stuckArrows.length === 0) {
          archeryGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            archeryGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.archerySnapshot = archeryGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'basketball') {
        if (basketballGame.getSnapshot().players.every((p) => p.totalScore === 0) && basketballGame.getSnapshot().spotIndex === 0) {
          basketballGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            basketballGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.basketballSnapshot = basketballGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'chambara') {
        const cs = chambaraGame.getSnapshot();
        if (cs.round === 1 && cs.fighters[0].hitsLanded === 0 && cs.fighters[1].hitsLanded === 0) {
          chambaraGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            chambaraGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.chambaraSnapshot = chambaraGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'baseball') {
        if (baseballGame.getSnapshot().players.every((p) => p.totalScore === 0) && baseballGame.getSnapshot().pitchIndex === 0) {
          baseballGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            baseballGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.baseballSnapshot = baseballGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'curling') {
        if (curlingGame.getSnapshot().stones.length === 0 && curlingGame.getSnapshot().end === 1) {
          curlingGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            curlingGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.curlingSnapshot = curlingGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'frisbee') {
        if (frisbeeGame.getSnapshot().players.every((p) => p.totalScore === 0) && frisbeeGame.getSnapshot().holeIndex === 0) {
          frisbeeGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            frisbeeGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.frisbeeSnapshot = frisbeeGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'boxing') {
        const bx = boxingGame.getSnapshot();
        if (bx.boxers[0].punchesLanded === 0 && bx.boxers[1].punchesLanded === 0) {
          boxingGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            boxingGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.boxingSnapshot = boxingGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'pingpong') {
        const pp = pingpongGame.getSnapshot();
        if (pp.players[0].score === 0 && pp.players[1].score === 0 && pp.rallyCount === 0) {
          pingpongGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            pingpongGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.pingpongSnapshot = pingpongGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'shuffleboard') {
        if (shuffleboardGame.getSnapshot().pucks.length === 0 && shuffleboardGame.getSnapshot().round === 1) {
          shuffleboardGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            shuffleboardGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.shuffleboardSnapshot = shuffleboardGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'airhockey') {
        const ah = airhockeyGame.getSnapshot();
        if (ah.players[0].score === 0 && ah.players[1].score === 0 && !ah.tournament) {
          airhockeyGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            airhockeyGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.airhockeySnapshot = airhockeyGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'tennis') {
        const ts = tennisGame.getSnapshot();
        if (ts.phase === 'pick_slots' && ts.pickAssignments.every((s) => s === null)) {
          tennisGame.reset({ players: buildRosterFromConnected(players).slice(0, 4) });
        } else {
          for (const p of players) {
            tennisGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.tennisSnapshot = tennisGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'clayshooting') {
        const cs = clayGame.getSnapshot();
        if (cs.round === 1 && cs.players.every((pl) => pl.claysTotal === 0)) {
          clayGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            clayGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.clayshootingSnapshot = clayGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'cornhole') {
        const ch = cornholeGame.getSnapshot();
        if (ch.round === 1 && ch.bags.length === 0) {
          cornholeGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            cornholeGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.cornholeSnapshot = cornholeGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'dogfight') {
        const df = dogfightGame.getSnapshot();
        const humanCount = df.fighters.filter((f) => !f.isAi).length;
        const canReset =
          (df.phase === 'bracket_intro' && !df.tournament) ||
          (df.timeLeft >= 89 && df.fighters.every((f) => f.shotsHit === 0) && players.length !== humanCount);
        if (canReset) {
          dogfightGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            dogfightGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.dogfightSnapshot = dogfightGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'chefflip') {
        const cf = chefflipGame.getSnapshot();
        const humanCount = cf.chefs.filter((c) => !c.isAi).length;
        if (cf.timeLeft >= 59 && cf.chefs.every((c) => c.score === 0) && players.length !== humanCount) {
          chefflipGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            chefflipGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.chefflipSnapshot = chefflipGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'rafting') {
        const rf = raftingGame.getSnapshot();
        const humanBoats = rf.boats.filter((b) => !b.isAi);
        const hasPlaceholder = humanBoats.some((b) => b.playerId === 'p1') && players.length > 0;
        if (hasPlaceholder || (rf.elapsedSec < 1.5 && players.length !== humanBoats.length)) {
          raftingGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            raftingGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.raftingSnapshot = raftingGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'sumo') {
        const sm = sumoGame.getSnapshot();
        const humanFighters = sm.fighters.filter((f) => !f.isAi);
        const hasPlaceholder = humanFighters.some((f) => f.playerId === 'p1') && players.length > 0;
        if (hasPlaceholder || (sm.round === 1 && sm.roundTimeLeft > 40.5 && players.length !== humanFighters.length)) {
          sumoGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            sumoGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.sumoSnapshot = sumoGame.getSnapshot();
      }
      if (hudState.mode === 'game' && hudState.activeGameId === 'jetski') {
        const js = jetskiGame.getSnapshot();
        const humanRiders = js.riders.filter((r) => !r.isAi);
        const hasPlaceholder = humanRiders.some((r) => r.playerId === 'p1') && players.length > 0;
        if (hasPlaceholder || (js.elapsedSec < 1.5 && players.length !== humanRiders.length)) {
          jetskiGame.reset({ players: buildRosterFromConnected(players) });
        } else {
          for (const p of players) {
            jetskiGame.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
        }
        hudState.jetskiSnapshot = jetskiGame.getSnapshot();
      }
      if (bowlingReady) {
        if (game.getSnapshot().throwLog.length === 0) {
          game.reset({ players: buildRosterFromConnected(players) });
          hudState.snapshot = game.getSnapshot();
          lastTurnBuzzPlayerId = '';
        } else {
          for (const p of players) {
            game.updatePlayerMetadata(p.playerId, {
              name: p.name,
              characterId: p.characterId,
              themeColor: p.themeColor,
            });
          }
          hudState.snapshot = game.getSnapshot();
        }
      }
      hudDirty = true;
      lastTurnBroadcastKey = '';
      if (hudState.mode === 'game' && isActiveGameFinished()) {
        const pgEval = recomputePostGameVotes();
        if (pgEval.winner === 'play_again') {
          resetActiveGame();
          return;
        }
        if (pgEval.winner === 'main_menu') {
          enterHub();
          return;
        }
      } else {
        recomputePostGameVotes();
      }
      broadcastActiveTurnState();
      broadcastHubState(true);
    },
    onPeerReady: (playerId: string) => {
      pushHubStateToPeer(playerId);
      if (bowlingReady) {
        const snap = game.getSnapshot();
        hudState.snapshot = snap;
        pushTurnStateToPeer(playerId, snap);
      }
    },
    onPointerPose: (playerId, pose) => {
      // Allow any connected human (up to 4) to steer their gloved hand during Tennis 2v2 slot pick!
      if (
        hudState.mode === 'game' &&
        hudState.activeGameId === 'tennis' &&
        tennisGame.getSnapshot().phase === 'pick_slots'
      ) {
        const px = clamp(pose.x, 0.02, 0.98);
        const py = clamp(pose.y, 0.02, 0.98);
        const prevPtr = pointerMap.get(playerId);
        const prevHover = tennisGame.getSnapshot().hoveredSlots[playerId] ?? null;
        const ts = getActiveSceneAs('tennis');
        const slots = ts ? ts.getSlotScreenPositions() : hudState.tennisSlotScreenPositions;
        let bestIdx: number | null = null;
        let bestDist = 0.16;
        for (const s of slots) {
          const d = Math.hypot(s.x - px, s.y - py);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = s.index;
          }
        }
        const needsRender = !prevPtr || prevPtr.visible !== pose.visible || bestIdx !== prevHover;
        pointerMap.set(playerId, {
          x: px,
          y: py,
          tiltRad: pose.tiltRad,
          displayX: prevPtr ? prevPtr.displayX : px,
          displayY: prevPtr ? prevPtr.displayY : py,
          displayTiltRad: prevPtr ? prevPtr.displayTiltRad : pose.tiltRad,
          visible: pose.visible,
          hoveredGameId: null,
          hoveredTarget: null,
        });
        if (bestIdx !== prevHover) {
          tennisGame.applyInput({ type: 'HOVER_SLOT', playerId, slotIndex: bestIdx });
          if (bestIdx !== null) audio.playUiHover();
        }
        if (needsRender) {
          syncPointersView();
          hudDirty = true;
        }
        return;
      }

      // Allow active player to steer the gloved pointer hand during Basketball Money Rack pick!
      if (
        hudState.mode === 'game' &&
        hudState.activeGameId === 'basketball' &&
        basketballGame.getSnapshot().phase === 'pick_money_rack' &&
        isActiveController(playerId)
      ) {
        const px = clamp(pose.x, 0.02, 0.98);
        const py = clamp(pose.y, 0.02, 0.98);
        const prevPtr = pointerMap.get(playerId);
        const prevHover = basketballGame.getSnapshot().hoveredRackIndex;
        const bs = getActiveSceneAs('basketball');
        const racks = bs ? bs.getRackScreenPositions() : hudState.basketballRackScreenPositions;
        let bestIdx: number | null = null;
        let bestDist = 0.14;
        for (const r of racks) {
          const d = Math.hypot(r.x - px, r.y - py);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = r.index;
          }
        }
        const needsRender = !prevPtr || prevPtr.visible !== pose.visible || bestIdx !== prevHover;
        pointerMap.set(playerId, {
          x: px,
          y: py,
          tiltRad: pose.tiltRad,
          displayX: prevPtr ? prevPtr.displayX : px,
          displayY: prevPtr ? prevPtr.displayY : py,
          displayTiltRad: prevPtr ? prevPtr.displayTiltRad : pose.tiltRad,
          visible: pose.visible,
          hoveredGameId: null,
          hoveredTarget: null,
        });
        if (bestIdx !== prevHover) {
          basketballGame.applyInput({ type: 'HOVER_RACK', rackIndex: bestIdx });
          if (bestIdx !== null) audio.playUiHover();
        }
        if (needsRender) {
          syncPointersView();
          hudDirty = true;
        }
        return;
      }

      if (hudState.mode !== 'hub') return;
      const px = clamp(pose.x, 0.02, 0.98);
      const py = clamp(pose.y, 0.02, 0.98);
      const prev = pointerMap.get(playerId);
      const hit = hitTestHubPoint(px, py);
      const changedHover =
        prev?.hoveredGameId !== hit.hoveredGameId || prev?.hoveredTarget !== hit.hoveredTarget;
      const needsRender = !prev || prev.visible !== pose.visible || changedHover;
      pointerMap.set(playerId, {
        x: px,
        y: py,
        tiltRad: pose.tiltRad,
        displayX: prev ? prev.displayX : px,
        displayY: prev ? prev.displayY : py,
        displayTiltRad: prev ? prev.displayTiltRad : pose.tiltRad,
        visible: pose.visible,
        hoveredGameId: hit.hoveredGameId,
        hoveredTarget: hit.hoveredTarget,
      });
      if (needsRender) {
        syncPointersView();
        hudDirty = true;
      }

      if (changedHover) {
        if (hit.hoveredGameId || hit.hoveredTarget) audio.playUiHover();
        broadcastHubState();
      }
    },
    onImuPose: (playerId, pose) => {
      if (hudState.mode !== 'game' || !isActiveController(playerId)) return;
      if (hudState.activeGameId === 'darts') {
        dartsGame.applyInput({
          type: 'AIM_UPDATE',
          aimX: pose.aimYaw * 0.24,
          aimY: (pose.aimY ?? 0) * 0.24,
          powerPreview: pose.swingProgress,
          isHolding: pose.phase === 'backswing' || pose.phase === 'downswing',
        });
        return;
      }
      if (hudState.activeGameId === 'golf') {
        if (!golfReady) return;
        golfGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: golfGame.getBaseAimToCupRad() + pose.aimYaw,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'archery') {
        archeryGame.applyInput({
          type: 'AIM_UPDATE',
          aimX: pose.aimYaw * 0.72,
          aimY: (pose.aimY ?? 0) * 0.72,
          drawPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'basketball') {
        basketballGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'chambara') {
        chambaraGame.applyInput({
          type: 'SWORD_POSE',
          playerId,
          yawRad: pose.aimYaw,
          pitchRad: pose.pitch,
          rollRad: pose.roll,
        });
        return;
      }
      if (hudState.activeGameId === 'curling') {
        curlingGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          curlSpin: pose.spinHint,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'frisbee') {
        frisbeeGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          tiltRad: pose.roll,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'pingpong') {
        pingpongGame.applyInput({
          type: 'PADDLE_POSE',
          playerId,
          paddleX: pose.lateralOffset,
          paddleYaw: pose.aimYaw,
          paddlePitch: pose.pitch,
          paddleRoll: pose.roll,
          powerHeld: pose.swingProgress > 0.5,
          strokeSide: pose.spinHint < 0 ? 'backhand' : 'forehand',
        });
        return;
      }
      if (hudState.activeGameId === 'shuffleboard') {
        shuffleboardGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'airhockey') {
        airhockeyGame.applyInput({
          type: 'MALLET_POSE',
          playerId,
          normX: pose.lateralOffset,
          normY: pose.aimY ?? 0,
        });
        return;
      }
      if (hudState.activeGameId === 'tennis') {
        tennisGame.applyInput({
          type: 'PLAYER_MOVE',
          playerId,
          moveX: pose.lateralOffset,
        });
        return;
      }
      if (hudState.activeGameId === 'clayshooting') {
        clayGame.applyInput({
          type: 'AIM_UPDATE',
          aimX: pose.lateralOffset,
          aimY: pose.aimY ?? 0,
        });
        return;
      }
      if (hudState.activeGameId === 'cornhole') {
        cornholeGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          lateralOffset: pose.lateralOffset * 0.35,
          powerPreview: pose.swingProgress,
        });
        return;
      }
      if (hudState.activeGameId === 'dogfight') {
        dogfightGame.applyInput({
          type: 'FLIGHT_INPUT',
          playerId,
          roll: pose.lateralOffset,
          pitch: pose.aimY ?? 0,
        });
        return;
      }
      if (hudState.activeGameId === 'chefflip') {
        chefflipGame.applyInput({
          type: 'PAN_TILT',
          playerId,
          tiltX: pose.lateralOffset,
          tiltY: pose.aimY ?? 0,
        });
        return;
      }
      if (hudState.activeGameId === 'rafting') {
        raftingGame.applyInput({
          type: 'STEER',
          playerId,
          steer: pose.lateralOffset,
        });
        return;
      }
      if (hudState.activeGameId === 'sumo') {
        sumoGame.applyInput({
          type: 'MOVE',
          playerId,
          moveX: pose.lateralOffset,
          moveZ: pose.aimY ?? 0,
        });
        return;
      }
      if (hudState.activeGameId === 'jetski') {
        jetskiGame.applyInput({
          type: 'STEER',
          playerId,
          steer: pose.lateralOffset,
          throttle: pose.swingProgress > 0 ? pose.swingProgress : 0.9,
        });
        return;
      }
      if (!bowlingReady) return;
      game.applyInput({
        type: 'AIM_UPDATE',
        lateralOffsetM: pose.lateralOffset * 0.42,
        aimAngleRad: pose.aimYaw,
        spinRpm: 0,
        swingProgress: pose.swingProgress,
      });
    },
    onCtrlMessage: (playerId, msg) => {
      if (msg.type === 'CALIBRATED') {
        pushHubStateToPeer(playerId);
        if (bowlingReady) {
          pushTurnStateToPeer(playerId, game.getSnapshot());
        }
        hudDirty = true;
      } else if (msg.type === 'HUB_CLICK') {
        if (
          hudState.mode === 'game' &&
          hudState.activeGameId === 'tennis' &&
          tennisGame.getSnapshot().phase === 'pick_slots'
        ) {
          const ts = getActiveSceneAs('tennis');
          const slots = ts ? ts.getSlotScreenPositions() : hudState.tennisSlotScreenPositions;
          let bestIdx: 0 | 1 | 2 | 3 | null = null;
          let bestDist = 0.18;
          for (const s of slots) {
            const d = Math.hypot(s.x - msg.x, s.y - msg.y);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = s.index;
            }
          }
          const chosen = bestIdx ?? (tennisGame.getSnapshot().hoveredSlots[playerId] as 0 | 1 | 2 | 3 | null);
          if (chosen !== null) {
            audio.unlock();
            tennisGame.applyInput({ type: 'SELECT_SLOT', playerId, slotIndex: chosen });
            transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'calibrated' });
            hudDirty = true;
          }
          return;
        }
        if (
          hudState.mode === 'game' &&
          hudState.activeGameId === 'basketball' &&
          basketballGame.getSnapshot().phase === 'pick_money_rack' &&
          isActiveController(playerId)
        ) {
          const bs = getActiveSceneAs('basketball');
          const racks = bs ? bs.getRackScreenPositions() : hudState.basketballRackScreenPositions;
          let bestIdx: number | null = null;
          let bestDist = 0.16;
          for (const r of racks) {
            const d = Math.hypot(r.x - msg.x, r.y - msg.y);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = r.index;
            }
          }
          const chosen = bestIdx ?? basketballGame.getSnapshot().hoveredRackIndex;
          if (chosen !== null) {
            audio.unlock();
            basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: chosen });
            transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'calibrated' });
            hudDirty = true;
          }
          return;
        }
        if (hudState.mode !== 'hub') return;
        const hit = hitTestHubPoint(msg.x, msg.y);
        if (hit.hoveredTarget === 'prev-page') {
          flipHubPage(-1);
          transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        } else if (hit.hoveredTarget === 'next-page') {
          flipHubPage(1);
          transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        } else if (hit.hoveredGameId) {
          castVote(playerId, hit.hoveredGameId);
        }
      } else if (msg.type === 'HUB_VOTE') {
        if (hudState.mode !== 'hub') return;
        if (isValidMinigameId(msg.gameId)) {
          castVote(playerId, msg.gameId);
        }
      } else if (msg.type === 'HUB_HOST_START') {
        if (playerId !== hudState.partyHostId) return;
        const hovered = pointerMap.get(playerId)?.hoveredGameId;
        const voted = hudState.hubVotes[playerId];
        let target: MinigameId = 'bowling';
        if (msg.gameId && isValidMinigameId(msg.gameId) && getMinigameById(msg.gameId).playable) {
          target = msg.gameId;
        } else if (voted && getMinigameById(voted).playable) {
          target = voted;
        } else if (hovered && getMinigameById(hovered).playable) {
          target = hovered;
        }
        launchGame(target);
      } else if (msg.type === 'BRIEFING_READY') {
        if (hudState.mode !== 'briefing') return;
        hudState.briefingReadyMap[playerId] = Boolean(msg.ready);
        const { readyEval } = recomputeBriefingAndExit();
        transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'calibrated' });
        if (readyEval.allReady) {
          startActiveGame();
        } else {
          broadcastHubState(true);
          hudDirty = true;
        }
      } else if (msg.type === 'EXIT_VOTE') {
        if (hudState.mode !== 'game' && hudState.mode !== 'briefing') return;
        if (playerId === hudState.partyHostId && msg.vote) {
          abandonToHub();
          return;
        }
        hudState.exitVotes[playerId] = Boolean(msg.vote);
        const { exitEval } = recomputeBriefingAndExit();
        transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        if (exitEval.shouldExit) {
          abandonToHub();
        } else {
          broadcastHubState(true);
          hudDirty = true;
        }
      } else if (msg.type === 'POSTGAME_VOTE') {
        if (hudState.mode !== 'game' || !isActiveGameFinished()) return;
        hudState.postGameVotes[playerId] = msg.choice;
        transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        const pgEval = recomputePostGameVotes();
        if (pgEval.winner === 'play_again') {
          resetActiveGame();
        } else if (pgEval.winner === 'main_menu') {
          enterHub();
        } else {
          broadcastHubState(true);
          hudDirty = true;
        }
      } else if (msg.type === 'POSTGAME_HOST_OVERRIDE') {
        if (
          playerId !== hudState.partyHostId ||
          hudState.mode !== 'game' ||
          !isActiveGameFinished()
        ) {
          return;
        }
        transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'calibrated' });
        if (msg.choice === 'play_again') {
          resetActiveGame();
        } else {
          enterHub();
        }
      } else if (msg.type === 'DART_RELEASE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'darts' || !isActiveController(playerId)) return;
        audio.unlock();
        dartsGame.applyInput({ type: 'DART_RELEASE', release: msg.release });
        hudDirty = true;
      } else if (msg.type === 'GOLF_PUTT') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'golf' || !golfReady || !isActiveController(playerId)) return;
        audio.unlock();
        golfGame.applyInput({
          type: 'GOLF_PUTT',
          putt: {
            ...msg.putt,
            aimAngleRad: golfGame.getBaseAimToCupRad() + msg.putt.aimAngleRad,
          },
        });
        hudDirty = true;
      } else if (msg.type === 'ARCHERY_RELEASE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'archery' || !isActiveController(playerId)) return;
        audio.unlock();
        archeryGame.applyInput({ type: 'ARCHERY_RELEASE', release: msg.release });
        hudDirty = true;
      } else if (msg.type === 'BASKETBALL_SHOT') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'basketball' || !isActiveController(playerId)) return;
        audio.unlock();
        basketballGame.applyInput({ type: 'BASKETBALL_SHOT', shot: msg.shot });
        hudDirty = true;
      } else if (msg.type === 'BASKETBALL_SELECT_RACK') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'basketball' || !isActiveController(playerId)) return;
        audio.unlock();
        basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: msg.rackIndex });
        transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'calibrated' });
        hudDirty = true;
      } else if (msg.type === 'BASKETBALL_GRAB') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'basketball' || !isActiveController(playerId)) return;
        audio.unlock();
        basketballGame.applyInput({ type: msg.holding ? 'GRAB_BALL' : 'DROP_BALL' });
        if (msg.holding) {
          transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        }
        hudDirty = true;
      } else if (msg.type === 'CHAMBARA_ACTION') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'chambara' || !isActiveController(playerId)) return;
        audio.unlock();
        chambaraGame.applyInput({ type: 'CHAMBARA_ACTION', playerId, action: msg.action });
        hudDirty = true;
      } else if (msg.type === 'BASEBALL_SWING') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'baseball' || !isActiveController(playerId)) return;
        audio.unlock();
        baseballGame.applyInput({ type: 'BASEBALL_SWING', swing: msg.swing });
        hudDirty = true;
      } else if (msg.type === 'CURLING_THROW') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'curling' || !isActiveController(playerId)) return;
        audio.unlock();
        curlingGame.applyInput({ type: 'CURLING_THROW', throwPayload: msg.throwPayload });
        hudDirty = true;
      } else if (msg.type === 'CURLING_SWEEP') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'curling' || !isActiveController(playerId)) return;
        audio.unlock();
        curlingGame.applyInput({ type: 'CURLING_SWEEP', intensity: msg.intensity });
        hudDirty = true;
      } else if (msg.type === 'FRISBEE_THROW') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'frisbee' || !isActiveController(playerId)) return;
        audio.unlock();
        frisbeeGame.applyInput({ type: 'FRISBEE_THROW', throwPayload: msg.throwPayload });
        hudDirty = true;
      } else if (msg.type === 'BOXING_ACTION') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'boxing' || !isActiveController(playerId)) return;
        audio.unlock();
        boxingGame.applyInput({ type: 'BOXING_ACTION', playerId, action: msg.action });
        hudDirty = true;
      } else if (msg.type === 'PINGPONG_STROKE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'pingpong' || !isActiveController(playerId)) return;
        audio.unlock();
        pingpongGame.applyInput({ type: 'PINGPONG_STROKE', playerId, stroke: msg.stroke });
        hudDirty = true;
      } else if (msg.type === 'PINGPONG_HANDEDNESS') {
        if (!isActiveController(playerId) && hudState.activeGameId !== 'pingpong') return;
        pingpongGame.applyInput({ type: 'SET_HANDEDNESS', playerId, handedness: msg.handedness });
        hudDirty = true;
      } else if (msg.type === 'SHUFFLEBOARD_SLIDE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'shuffleboard' || !isActiveController(playerId)) return;
        audio.unlock();
        shuffleboardGame.applyInput({ type: 'SHUFFLEBOARD_SLIDE', slide: msg.slide });
        hudDirty = true;
      } else if (msg.type === 'TENNIS_SELECT_SLOT') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'tennis') return;
        audio.unlock();
        tennisGame.applyInput({ type: 'SELECT_SLOT', playerId, slotIndex: msg.slotIndex });
        hudDirty = true;
      } else if (msg.type === 'TENNIS_START_MATCH') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'tennis') return;
        if (playerId !== hudState.partyHostId && hudState.connectedPlayers.length > 1) return;
        audio.unlock();
        tennisGame.applyInput({ type: 'START_MATCH' });
        hudDirty = true;
      } else if (msg.type === 'TENNIS_SWING') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'tennis' || !isActiveController(playerId)) return;
        audio.unlock();
        tennisGame.applyInput({ type: 'TENNIS_SWING', playerId, swing: msg.swing });
        hudDirty = true;
      } else if (msg.type === 'CLAY_SHOT') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'clayshooting' || !isActiveController(playerId)) return;
        audio.unlock();
        clayGame.applyInput({ type: 'CLAY_SHOT', shot: msg.shot });
        hudDirty = true;
      } else if (msg.type === 'CORNHOLE_TOSS') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'cornhole' || !isActiveController(playerId)) return;
        audio.unlock();
        cornholeGame.applyInput({ type: 'CORNHOLE_TOSS', toss: msg.toss });
        hudDirty = true;
      } else if (msg.type === 'DOGFIGHT_FIRE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'dogfight' || !isActiveController(playerId)) return;
        audio.unlock();
        dogfightGame.applyInput({ type: 'SET_FIRE', playerId, firing: msg.firing });
        hudDirty = true;
      } else if (msg.type === 'CHEFFLIP_FLIP') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'chefflip' || !isActiveController(playerId)) return;
        audio.unlock();
        chefflipGame.applyInput({ type: 'PAN_FLIP', playerId, flip: msg.flip });
        hudDirty = true;
      } else if (msg.type === 'RAFTING_STROKE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'rafting' || !isActiveController(playerId)) return;
        audio.unlock();
        raftingGame.applyInput({ type: 'STROKE', playerId, stroke: msg.stroke });
        hudDirty = true;
      } else if (msg.type === 'SUMO_SHOVE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'sumo' || !isActiveController(playerId)) return;
        audio.unlock();
        sumoGame.applyInput({ type: 'SHOVE', playerId, shove: msg.shove });
        hudDirty = true;
      } else if (msg.type === 'JETSKI_ACTION') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'jetski' || !isActiveController(playerId)) return;
        audio.unlock();
        jetskiGame.applyInput({ type: 'ACTION', playerId, action: msg.action });
        hudDirty = true;
      } else if (msg.type === 'BOWL_RELEASE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'bowling' || !bowlingReady || !isActiveController(playerId)) return;
        audio.unlock();
        game.applyInput({ type: 'BOWL_RELEASE', release: msg.release });
        hudDirty = true;
      } else if (msg.type === 'UI_ACTION') {
        if (msg.action === 'OPEN_HUB') {
          if (playerId === hudState.partyHostId || hudState.connectedPlayers.length <= 1) {
            enterHub();
          }
        } else if (msg.action === 'START_FROM_BRIEFING') {
          if (hudState.mode === 'briefing' && playerId === hudState.partyHostId) {
            startActiveGame();
          }
        } else if (msg.action === 'RETURN_TO_HUB') {
          if (playerId === hudState.partyHostId || isActiveGameFinished()) {
            abandonToHub();
          }
        } else if (msg.action === 'HUB_PREV_PAGE') {
          flipHubPage(-1);
        } else if (msg.action === 'HUB_NEXT_PAGE') {
          flipHubPage(1);
        } else if (msg.action === 'NUDGE_LEFT' || msg.action === 'NUDGE_RIGHT') {
          if (hudState.mode !== 'game' || !bowlingReady || !isActiveController(playerId)) return;
          const snap = game.getSnapshot();
          if (typeof msg.value === 'number' && Number.isFinite(msg.value)) {
            game.applyInput({
              type: 'AIM_UPDATE',
              lateralOffsetM: msg.value,
              aimAngleRad: snap.aim.aimAngleRad,
              spinRpm: snap.aim.spinRpm,
              swingProgress: snap.aim.swingProgress,
            });
          } else {
            game.applyInput({
              type: 'NUDGE_LATERAL',
              deltaM: msg.action === 'NUDGE_LEFT' ? -0.07 : 0.07,
            });
          }
        } else if (msg.action === 'RECALIBRATE') {
          if (hudState.mode !== 'game' || !isActiveController(playerId)) return;
          if (hudState.activeGameId === 'darts') {
            dartsGame.applyInput({ type: 'AIM_UPDATE', aimX: 0, aimY: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'golf') {
            if (golfReady) {
              golfGame.applyInput({
                type: 'AIM_UPDATE',
                aimAngleRad: golfGame.getBaseAimToCupRad(),
                powerPreview: 0,
              });
            }
          } else if (hudState.activeGameId === 'archery') {
            archeryGame.applyInput({ type: 'AIM_UPDATE', aimX: 0, aimY: 0, drawPreview: 0 });
          } else if (hudState.activeGameId === 'basketball') {
            basketballGame.applyInput({ type: 'AIM_UPDATE', aimAngleRad: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'curling') {
            curlingGame.applyInput({ type: 'AIM_UPDATE', aimAngleRad: 0, curlSpin: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'frisbee') {
            frisbeeGame.applyInput({ type: 'AIM_UPDATE', aimAngleRad: 0, tiltRad: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'shuffleboard') {
            shuffleboardGame.applyInput({ type: 'AIM_UPDATE', aimAngleRad: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'chambara') {
            chambaraGame.applyInput({ type: 'SWORD_POSE', playerId, yawRad: 0, pitchRad: 0, rollRad: 0 });
          } else if (hudState.activeGameId === 'airhockey') {
            airhockeyGame.applyInput({ type: 'MALLET_POSE', playerId, normX: 0, normY: 0 });
          } else if (hudState.activeGameId === 'tennis') {
            tennisGame.applyInput({ type: 'PLAYER_MOVE', playerId, moveX: 0 });
          } else if (hudState.activeGameId === 'clayshooting') {
            clayGame.applyInput({ type: 'AIM_UPDATE', aimX: 0, aimY: 0 });
          } else if (hudState.activeGameId === 'cornhole') {
            cornholeGame.applyInput({ type: 'AIM_UPDATE', aimAngleRad: 0, lateralOffset: 0, powerPreview: 0 });
          } else if (hudState.activeGameId === 'dogfight') {
            dogfightGame.applyInput({ type: 'FLIGHT_INPUT', playerId, roll: 0, pitch: 0 });
          } else if (hudState.activeGameId === 'chefflip') {
            chefflipGame.applyInput({ type: 'PAN_TILT', playerId, tiltX: 0, tiltY: 0 });
          } else if (hudState.activeGameId === 'rafting') {
            raftingGame.applyInput({ type: 'STEER', playerId, steer: 0 });
          } else if (hudState.activeGameId === 'sumo') {
            sumoGame.applyInput({ type: 'MOVE', playerId, moveX: 0, moveZ: 0 });
          } else if (hudState.activeGameId === 'jetski') {
            jetskiGame.applyInput({ type: 'STEER', playerId, steer: 0, throttle: 0.9 });
          } else if (bowlingReady) {
            const snap = game.getSnapshot();
            game.applyInput({
              type: 'AIM_UPDATE',
              lateralOffsetM: snap.aim.lateralOffsetM,
              aimAngleRad: 0,
              spinRpm: 0,
              swingProgress: 0,
            });
          }
        } else if (msg.action === 'START_GAME') {
          if (hudState.mode === 'lobby') {
            enterHub();
          } else if (hudState.mode === 'hub' && playerId === hudState.partyHostId) {
            launchGame(hudState.activeGameId);
          } else if (hudState.mode === 'briefing' && playerId === hudState.partyHostId) {
            startActiveGame();
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'chambara') {
            const cPhase = chambaraGame.getSnapshot().phase;
            if (cPhase === 'bracket_intro' || cPhase === 'bracket_between') {
              chambaraGame.applyInput({ type: 'ADVANCE_BRACKET' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'pingpong') {
            const ppPhase = pingpongGame.getSnapshot().phase;
            if (ppPhase === 'bracket_intro' || ppPhase === 'bracket_between') {
              pingpongGame.applyInput({ type: 'ADVANCE_BRACKET' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'boxing') {
            const bxPhase = boxingGame.getSnapshot().phase;
            if (bxPhase === 'bracket_intro' || bxPhase === 'bracket_between') {
              boxingGame.applyInput({ type: 'ADVANCE_BRACKET' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'airhockey') {
            const ahPhase = airhockeyGame.getSnapshot().phase;
            if (ahPhase === 'bracket_intro' || ahPhase === 'bracket_between') {
              airhockeyGame.applyInput({ type: 'ADVANCE_BRACKET' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'dogfight') {
            const dfPhase = dogfightGame.getSnapshot().phase;
            if (dfPhase === 'bracket_intro' || dfPhase === 'bracket_between') {
              dogfightGame.applyInput({ type: 'ADVANCE_BRACKET' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'tennis') {
            if (tennisGame.getSnapshot().phase === 'pick_slots') {
              tennisGame.applyInput({ type: 'START_MATCH' });
              hudDirty = true;
            }
          } else if (hudState.mode === 'game' && hudState.activeGameId === 'baseball') {
            if (baseballGame.getSnapshot().phase === 'batter_ready' && isActiveController(playerId)) {
              audio.unlock();
              audio.playUiHover();
              baseballGame.applyInput({ type: 'BATTER_READY' });
              hudDirty = true;
            }
          }
        } else if (msg.action === 'TOGGLE_MUTE') {
          audio.unlock();
          hudState.muted = audio.toggleMute();
        } else if (msg.action === 'RESET_GAME') {
          const isOver = isActiveGameFinished();
          if (!isOver && !isActiveController(playerId)) return;
          resetActiveGame();
        }
        hudDirty = true;
      }
    },
    onStatusChange: (status) => {
      hudState.signalingStatus = status;
      hudDirty = true;
    },
  });

  const resetActiveGame = () => {
    audio.unlock();
    matchWinAwarded = false;
    hudState.exitVotes = {};
    hudState.postGameVotes = {};
    recomputeBriefingAndExit();
    recomputePostGameVotes();
    const roster = buildRosterFromConnected(hudState.connectedPlayers);
    if (hudState.activeGameId === 'darts') {
      dartsGame.reset({ players: roster });
      hudState.dartsSnapshot = dartsGame.getSnapshot();
    } else if (hudState.activeGameId === 'golf') {
      if (golfReady) {
        golfGame.reset({ players: roster });
        hudState.golfSnapshot = golfGame.getSnapshot();
      } else {
        void ensureGolfReady(roster).then(() => {
          if (hudState.activeGameId === 'golf') {
            golfGame.reset({ players: buildRosterFromConnected(hudState.connectedPlayers) });
            hudState.golfSnapshot = golfGame.getSnapshot();
            hudDirty = true;
          }
        });
      }
    } else if (hudState.activeGameId === 'archery') {
      archeryGame.reset({ players: roster });
      hudState.archerySnapshot = archeryGame.getSnapshot();
    } else if (hudState.activeGameId === 'basketball') {
      basketballGame.reset({ players: roster });
      hudState.basketballSnapshot = basketballGame.getSnapshot();
    } else if (hudState.activeGameId === 'chambara') {
      chambaraGame.reset({ players: roster });
      hudState.chambaraSnapshot = chambaraGame.getSnapshot();
    } else if (hudState.activeGameId === 'baseball') {
      baseballGame.reset({ players: roster });
      hudState.baseballSnapshot = baseballGame.getSnapshot();
    } else if (hudState.activeGameId === 'curling') {
      curlingGame.reset({ players: roster });
      hudState.curlingSnapshot = curlingGame.getSnapshot();
    } else if (hudState.activeGameId === 'frisbee') {
      frisbeeGame.reset({ players: roster });
      hudState.frisbeeSnapshot = frisbeeGame.getSnapshot();
    } else if (hudState.activeGameId === 'boxing') {
      boxingGame.reset({ players: roster });
      hudState.boxingSnapshot = boxingGame.getSnapshot();
      audio.playBellDing();
    } else if (hudState.activeGameId === 'pingpong') {
      pingpongGame.reset({ players: roster });
      hudState.pingpongSnapshot = pingpongGame.getSnapshot();
    } else if (hudState.activeGameId === 'shuffleboard') {
      shuffleboardGame.reset({ players: roster });
      hudState.shuffleboardSnapshot = shuffleboardGame.getSnapshot();
    } else if (hudState.activeGameId === 'airhockey') {
      airhockeyGame.reset({ players: roster });
      hudState.airhockeySnapshot = airhockeyGame.getSnapshot();
    } else if (hudState.activeGameId === 'tennis') {
      tennisGame.reset({ players: roster.slice(0, 4) });
      hudState.tennisSnapshot = tennisGame.getSnapshot();
    } else if (hudState.activeGameId === 'clayshooting') {
      clayGame.reset({ players: roster });
      hudState.clayshootingSnapshot = clayGame.getSnapshot();
    } else if (hudState.activeGameId === 'cornhole') {
      cornholeGame.reset({ players: roster });
      hudState.cornholeSnapshot = cornholeGame.getSnapshot();
    } else if (hudState.activeGameId === 'dogfight') {
      dogfightGame.reset({ players: roster });
      hudState.dogfightSnapshot = dogfightGame.getSnapshot();
    } else if (hudState.activeGameId === 'chefflip') {
      chefflipGame.reset({ players: roster });
      hudState.chefflipSnapshot = chefflipGame.getSnapshot();
    } else if (hudState.activeGameId === 'rafting') {
      raftingGame.reset({ players: roster });
      hudState.raftingSnapshot = raftingGame.getSnapshot();
    } else if (hudState.activeGameId === 'sumo') {
      sumoGame.reset({ players: roster });
      hudState.sumoSnapshot = sumoGame.getSnapshot();
    } else if (hudState.activeGameId === 'jetski') {
      jetskiGame.reset({ players: roster });
      hudState.jetskiSnapshot = jetskiGame.getSnapshot();
    } else if (bowlingReady) {
      game.applyInput({ type: 'RESET_GAME', players: roster });
      hudState.snapshot = game.getSnapshot();
    } else {
      void ensureBowlingReady(roster).then(() => {
        if (hudState.activeGameId === 'bowling') {
          game.applyInput({ type: 'RESET_GAME', players: buildRosterFromConnected(hudState.connectedPlayers) });
          hudState.snapshot = game.getSnapshot();
          hudDirty = true;
        }
      });
    }
    lastTurnBuzzPlayerId = '';
    lastTurnBroadcastKey = '';
    lastRenderedHudSig = '';
    broadcastHubState(true);
    broadcastActiveTurnState();
    hudDirty = true;
  };

  transport.connect(signalingUrl);

  const actions = {
    onEnterHub: () => enterHub(),
    onReturnToHub: () => abandonToHub(),
    onStartFromBriefing: () => startActiveGame(),
    onOpenQrModal: () => {
      hudState.qrModalOpen = true;
      hudDirty = true;
    },
    onCloseQrModal: () => {
      hudState.qrModalOpen = false;
      hudDirty = true;
    },
    onHubPrevPage: () => flipHubPage(-1),
    onHubNextPage: () => flipHubPage(1),
    onHubSelectChannel: (spec: MinigameSpec) => {
      if (!spec.playable) {
        showHubToast(`${spec.emoji} ${spec.name} is coming soon! Pick Bowling to play now.`);
        return;
      }
      if (hudState.connectedPlayers.length === 0) {
        launchGame(spec.id);
        return;
      }
      if (hudState.partyHostId) {
        castVote(hudState.partyHostId, spec.id);
      } else {
        launchGame(spec.id);
      }
    },
    onToggleMute: () => {
      audio.unlock();
      hudState.muted = audio.toggleMute();
      hudDirty = true;
    },
    onResetGame: () => resetActiveGame(),
    onStartNewMatch: () => launchGame('bowling'),
    onAdvanceChambaraBracket: () => {
      audio.unlock();
      chambaraGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    onAdvancePingPongBracket: () => {
      audio.unlock();
      pingpongGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    onAdvanceBoxingBracket: () => {
      audio.unlock();
      boxingGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    onSelectBasketballMoneyRack: (rackIndex: number) => {
      audio.unlock();
      basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex });
      hudDirty = true;
    },
    onAdvanceAirHockeyBracket: () => {
      audio.unlock();
      airhockeyGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    onAdvanceDogfightBracket: () => {
      audio.unlock();
      dogfightGame.applyInput({ type: 'ADVANCE_BRACKET' });
      lastTurnBroadcastKey = '';
      broadcastActiveTurnState();
      hudDirty = true;
    },
    onSelectTennisSlot: (slotIndex: 0 | 1 | 2 | 3) => {
      audio.unlock();
      const pid = hudState.partyHostId ?? hudState.connectedPlayers[0]?.playerId ?? 'p1';
      tennisGame.applyInput({ type: 'SELECT_SLOT', playerId: pid, slotIndex });
      hudDirty = true;
    },
    onStartTennisMatch: () => {
      audio.unlock();
      tennisGame.applyInput({ type: 'START_MATCH' });
      hudDirty = true;
    },
  };

  // Main 60fps Host loop
  let prevTime = performance.now();
  let hudRefreshAccum = 0;

  let lastDocTitle = '';
  const syncDocumentTitle = () => {
    const title =
      hudState.mode === 'lobby'
        ? 'AirSports — Party Lobby'
        : hudState.mode === 'hub'
          ? 'AirSports — Party Hub'
          : `AirSports — ${getMinigameById(hudState.mode === 'briefing' ? hudState.briefingGameId : hudState.activeGameId)?.name ?? 'Party'}`;
    if (title !== lastDocTitle) {
      lastDocTitle = title;
      document.title = title;
    }
  };

  const renderGameHudIfNeeded = (
    dt: number,
    telemetry: RenderTelemetry,
    liveSig: string,
    pickerHands?: { selector: string; datasetKey: string },
  ) => {
    lastTelemetry = telemetry;
    hudState.telemetry = telemetry;
    hudRefreshAccum += dt;
    if (
      hudDirty ||
      liveSig !== lastRenderedHudSig ||
      (hudState.showTelemetry && hudRefreshAccum >= 0.5)
    ) {
      hudRefreshAccum = 0;
      hudDirty = false;
      lastRenderedHudSig = liveSig;
      if (pickerHands) syncPointersView();
      syncDocumentTitle();
      render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      if (pickerHands) {
        refreshOverlayHandEls(pickerHands.selector, pickerHands.datasetKey);
        applyOverlayPointerTransforms(dt, true);
      }
    } else if (pickerHands) {
      if (overlayHandSelector !== pickerHands.selector) {
        refreshOverlayHandEls(pickerHands.selector, pickerHands.datasetKey);
      }
      applyOverlayPointerTransforms(dt, false);
    }
  };

  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;

    // 1. Party Hub 5-second auto-launch countdown
    if (hudState.mode === 'hub' && hudState.hubCountdownSec !== null && hudState.hubCountdownGameId) {
      hudState.hubCountdownSec -= dt;
      const nextCeil = Math.ceil(hudState.hubCountdownSec);
      if (hudState.hubCountdownSec <= 0) {
        launchGame(hudState.hubCountdownGameId);
      } else if (nextCeil !== lastCountdownCeil) {
        lastCountdownCeil = nextCeil;
        audio.playCountdownTick(nextCeil);
        broadcastHubState(true);
        hudDirty = true;
      }
    }

    // Fast path: pause 3D WebGL rendering behind opaque Lobby/Hub UI (0 draw calls & 0 loaded scenes!)
    if (hudState.mode === 'lobby' || hudState.mode === 'hub') {
      if (hudDirty) {
        hudDirty = false;
        if (hudState.mode === 'hub') {
          syncPointersView();
        }
        syncDocumentTitle();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
        if (hudState.mode === 'hub') {
          invalidateHubHitRects();
          let anyHoverChanged = false;
          for (const [, ptr] of pointerMap) {
            if (!ptr.visible) continue;
            const hit = hitTestHubPoint(ptr.x, ptr.y);
            if (ptr.hoveredGameId !== hit.hoveredGameId || ptr.hoveredTarget !== hit.hoveredTarget) {
              ptr.hoveredGameId = hit.hoveredGameId;
              ptr.hoveredTarget = hit.hoveredTarget;
              anyHoverChanged = true;
            }
          }
          if (anyHoverChanged) {
            syncPointersView();
            broadcastHubState();
          }
          refreshHubHandEls();
          applyHubPointerTransforms(dt, true);
        }
      } else if (hudState.mode === 'hub') {
        applyHubPointerTransforms(dt, false);
      }
      requestAnimationFrame(tick);
      return;
    }

    // 2. Ensure the active/briefing sport's 3D scene is lazy-loaded, then step & render it!
    const activeSceneSport =
      hudState.mode === 'briefing' ? hudState.briefingGameId : hudState.activeGameId;
    if (activeSceneId !== activeSceneSport || !activeScene) {
      if (sceneLoadingId !== activeSceneSport) {
        void ensureSportReady(activeSceneSport, buildRosterFromConnected(hudState.connectedPlayers));
      }
      if (hudDirty) {
        hudDirty = false;
        syncDocumentTitle();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    // Active 3D rendering: feed frame timing to Dynamic Resolution Scaling (DRS)
    drs.recordFrame(dt);

    if (activeSceneSport === 'darts' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const dartsScene = activeScene as SportSceneMap['darts'];
      if (hudState.mode === 'game') {
        dartsGame.step(dt);
      }
      const dSnap = dartsGame.getSnapshot();
      hudState.dartsSnapshot = dSnap;
      for (const ev of dartsGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'DART_THROWN') {
          audio.playDartThrow();
        } else if (ev.type === 'DART_HIT') {
          const isBull = ev.hit.ring === 'bullseye';
          const isOuterBull = ev.hit.ring === 'outer_bull';
          const isTriple = ev.hit.ring === 'triple';
          const isBig =
            isBull ||
            isOuterBull ||
            isTriple ||
            ev.callout === '180!' ||
            ev.callout === 'HIGH TON!';
          audio.playDartThud(isBull, isTriple);
          dartsScene.triggerHitReaction(isBig, ev.hit.ring === 'miss');
          if (isBull || isTriple) sendHapticToActive('strike');
          else if (ev.hit.ring === 'miss') sendHapticToActive('gutter');
          else sendHapticToActive('pin_hit');
        } else if (ev.type === 'TURN_COMPLETE') {
          if (ev.turnScore >= 80) {
            dartsScene.triggerHitReaction(true, false);
          } else if (ev.turnScore <= 15) {
            dartsScene.triggerHitReaction(false, true);
          }
        } else if (ev.type === 'GAME_OVER') {
          awardDartsWins(dSnap);
        }
      }
      dartsScene.update(dSnap, dt, hudState.mode === 'briefing');
      broadcastActiveTurnState();
      const liveSig = `darts|${hudState.mode}|${dSnap.phase}|${dSnap.round}|${dSnap.dartInTurn}|${dSnap.activePlayerIndex}|${dSnap.lastCallout ?? ''}|${dSnap.stuckDarts.length}|${dSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, dartsScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'golf' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      if (!golfReady) {
        void ensureGolfReady(buildRosterFromConnected(hudState.connectedPlayers));
        requestAnimationFrame(tick);
        return;
      }
      const golfScene = activeScene as SportSceneMap['golf'];
      if (hudState.mode === 'game') {
        golfGame.step(dt);
      }
      const gSnap = golfGame.getSnapshot();
      hudState.golfSnapshot = gSnap;
      for (const ev of golfGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BALL_PUTTED') {
          audio.playGolfPutt(ev.power);
        } else if (ev.type === 'RAIL_BOUNCE') {
          audio.playGolfBounce(ev.speed);
        } else if (ev.type === 'WATER_HAZARD') {
          audio.playWaterSplash();
          sendHapticToActive('gutter');
        } else if (ev.type === 'CUP_SUNK') {
          audio.playGolfCup();
          golfScene.triggerCupCelebration(gSnap.holeDef.cupPos.x, gSnap.holeDef.cupPos.z);
          sendHapticToActive('strike');
        } else if (ev.type === 'GAME_OVER') {
          awardGolfWins(gSnap);
        }
      }
      golfScene.update(gSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `golf|${hudState.mode}|${gSnap.phase}|${gSnap.holeNumber}|${gSnap.activePlayerIndex}|${Math.round(gSnap.powerPreview * 100)}|${gSnap.lastCallout ?? ''}|${gSnap.players.map((p) => `${p.totalStrokes}:${p.currentHoleStrokes}`).join(',')}`;
      renderGameHudIfNeeded(dt, golfScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'archery' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const archeryScene = activeScene as SportSceneMap['archery'];
      if (hudState.mode === 'game') {
        archeryGame.step(dt);
      }
      const aSnap = archeryGame.getSnapshot();
      hudState.archerySnapshot = aSnap;
      for (const ev of archeryGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'ARROW_LOOSED') {
          audio.playArrowLoose();
        } else if (ev.type === 'ARROW_HIT') {
          audio.playArrowThud(ev.hit.score);
          archeryScene.triggerHitReaction(ev.hit.score >= 9, -aSnap.distanceM, ev.hit.x, ev.hit.y);
          if (ev.hit.score === 10) sendHapticToActive('strike');
          else if (ev.hit.score === 0) sendHapticToActive('gutter');
          else sendHapticToActive('pin_hit');
        } else if (ev.type === 'GAME_OVER') {
          awardArcheryWins(aSnap);
        }
      }
      archeryScene.update(aSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `archery|${hudState.mode}|${aSnap.phase}|${aSnap.round}|${aSnap.arrowInTurn}|${aSnap.activePlayerIndex}|${Math.round(aSnap.drawPreview * 100)}|${aSnap.windX.toFixed(1)}:${aSnap.windY.toFixed(1)}:${aSnap.windLabel}|${aSnap.lastCallout ?? ''}|${aSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, archeryScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'basketball' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const basketballScene = activeScene as SportSceneMap['basketball'];
      if (hudState.mode === 'game') {
        basketballGame.step(dt);
      }
      const bSnap = basketballGame.getSnapshot();
      hudState.basketballSnapshot = bSnap;
      for (const ev of basketballGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BALL_SHOT') {
          audio.playBasketballShoot();
        } else if (ev.type === 'RIM_BOUNCE' || ev.type === 'BACKBOARD_HIT') {
          audio.playRimClank();
        } else if (ev.type === 'BASKET_SCORED') {
          const isMoney = ev.outcome.kind === 'money';
          audio.playSwish(isMoney);
          basketballScene.triggerSwishEffect(isMoney);
          sendHapticToActive('strike');
        } else if (ev.type === 'SHOT_MISSED') {
          sendHapticToActive('gutter');
        } else if (ev.type === 'GAME_OVER') {
          awardBasketballWins(bSnap);
        }
      }
      basketballScene.update(bSnap, dt);
      let rackPosSig = '';
      if (bSnap.phase === 'pick_money_rack') {
        const nextRacks = basketballScene.getRackScreenPositions();
        hudState.basketballRackScreenPositions = nextRacks;
        // Quantize to 0.5% so settled camera stops triggering Preact re-renders
        rackPosSig = nextRacks
          .map((r) => `${Math.round(r.x * 200)},${Math.round(r.y * 200)}`)
          .join(';');
      }
      broadcastActiveTurnState();
      const liveSig = `bb|${hudState.mode}|${bSnap.phase}|${bSnap.spotIndex}|${bSnap.ballInRack}|${bSnap.isMoneyBall ? 1 : 0}|${bSnap.hoveredRackIndex ?? ''}|${bSnap.moneyRackIndex}|${bSnap.activePlayerIndex}|${bSnap.lastOutcome?.kind ?? ''}|${rackPosSig}|${bSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(
        dt,
        basketballScene.getTelemetry(),
        liveSig,
        bSnap.phase === 'pick_money_rack'
          ? { selector: '[data-bb-hand]', datasetKey: 'bbHand' }
          : undefined,
      );
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'chambara' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const chambaraScene = activeScene as SportSceneMap['chambara'];
      if (hudState.mode === 'game') {
        chambaraGame.step(dt);
      }
      const cSnap = chambaraGame.getSnapshot();
      hudState.chambaraSnapshot = cSnap;
      for (const ev of chambaraGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'SLASH_WHOOSH') {
          audio.playSwordWhoosh();
        } else if (ev.type === 'CLEAN_HIT') {
          audio.playSwordHit(ev.isCounter);
          chambaraScene.triggerBurst(ev.x, 0.72, 'hit');
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.isCounter ? 'strike' : 'pin_hit' });
        } else if (ev.type === 'PARRY_CLASH') {
          audio.playSwordClash();
          chambaraScene.triggerBurst(ev.x, 0.78, 'parry');
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'spare' });
        } else if (ev.type === 'GUARD_CHIP') {
          audio.playSwordClash();
          chambaraScene.triggerBurst(ev.x, 0.72, 'parry');
        } else if (ev.type === 'RING_SHRINK') {
          audio.playRingShrink();
          chambaraScene.triggerBurst(0, -0.25, 'splash');
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
        } else if (ev.type === 'RING_OUT') {
          audio.playChambaraSplash();
          chambaraScene.triggerBurst(ev.x, -0.35, 'splash');
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'GAME_OVER') {
          awardChambaraWins(cSnap);
        }
      }
      chambaraScene.update(cSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `ch|${hudState.mode}|${cSnap.phase}|${Math.ceil(cSnap.roundTimeLeft)}|${Math.round(cSnap.currentRingRadius * 20)}|${cSnap.ringWarning ? 1 : 0}|${cSnap.tournament ? `${cSnap.tournament.currentMatchIndex}:${Math.ceil(cSnap.tournament.autoAdvanceSec ?? 0)}` : ''}|${cSnap.lastCallout ?? ''}|${cSnap.winnerPlayerId ?? ''}|${cSnap.fighters.map((f) => `${f.roundsWon}:${Math.round(f.x * 20)}:${f.stunTimer > 0 ? 1 : 0}`).join(',')}`;
      renderGameHudIfNeeded(dt, chambaraScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'baseball' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const baseballScene = activeScene as SportSceneMap['baseball'];
      if (hudState.mode === 'game') {
        baseballGame.step(dt);
      }
      const bbSnap = baseballGame.getSnapshot();
      hudState.baseballSnapshot = bbSnap;
      for (const ev of baseballGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PITCH_THROWN') {
          audio.playSwordWhoosh();
        } else if (ev.type === 'BAT_CONTACT') {
          const isHr = ev.outcome.kind === 'homerun';
          audio.playBatCrack(isHr);
          if (isHr) baseballScene.triggerHomeRunFireworks();
          sendHapticToActive(isHr ? 'strike' : 'pin_hit');
        } else if (ev.type === 'STRIKE_OUT') {
          audio.playGutter();
          sendHapticToActive('gutter');
        } else if (ev.type === 'GAME_OVER') {
          awardBaseballWins(bbSnap);
        }
      }
      baseballScene.update(bbSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `base|${hudState.mode}|${bbSnap.phase}|${bbSnap.pitchIndex}|${bbSnap.isGoldenPitch ? 1 : 0}|${bbSnap.activePlayerIndex}|${bbSnap.lastCallout ?? ''}|${bbSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, baseballScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'curling' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const curlingScene = activeScene as SportSceneMap['curling'];
      if (hudState.mode === 'game') {
        curlingGame.step(dt);
      }
      const curSnap = curlingGame.getSnapshot();
      hudState.curlingSnapshot = curSnap;
      for (const ev of curlingGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'STONE_RELEASED') {
          audio.playLaunch();
        } else if (ev.type === 'STONE_CLACK') {
          audio.playStoneClack(ev.impulse);
          sendHapticToActive('pin_hit');
        } else if (ev.type === 'SWEEP_BURST') {
          audio.playIceSweep();
          const st = curSnap.stones.find((s) => s.id === curSnap.activeStoneId);
          if (st) curlingScene.triggerIceSparkles(st.x, st.z);
        } else if (ev.type === 'END_SCORED') {
          audio.playSpare();
          curlingScene.triggerCheer();
          sendHapticToActive('strike');
        } else if (ev.type === 'GAME_OVER') {
          awardCurlingWins(curSnap);
        }
      }
      curlingScene.update(curSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `curl|${hudState.mode}|${curSnap.phase}|${curSnap.activePlayerIndex}|${Math.round(curSnap.powerPreview * 100)}|${Math.round(curSnap.sweepHeat * 100)}|${curSnap.lastCallout ?? ''}|${curSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, curlingScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'frisbee' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const frisbeeScene = activeScene as SportSceneMap['frisbee'];
      if (hudState.mode === 'game') {
        frisbeeGame.step(dt);
      }
      const fSnap = frisbeeGame.getSnapshot();
      hudState.frisbeeSnapshot = fSnap;
      for (const ev of frisbeeGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'DISC_THROWN') {
          audio.playSwordWhoosh();
        } else if (ev.type === 'DISC_LANDED') {
          if (ev.outcome.isSplash) {
            audio.playWaterSplash();
            sendHapticToActive('gutter');
          } else {
            audio.playSwish(ev.outcome.isBullseye);
            sendHapticToActive(ev.outcome.isBullseye ? 'strike' : 'spare');
          }
          frisbeeScene.triggerLandingEffect(ev.x, ev.z, !ev.outcome.isSplash);
        } else if (ev.type === 'GAME_OVER') {
          awardFrisbeeWins(fSnap);
        }
      }
      frisbeeScene.update(fSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `fris|${hudState.mode}|${fSnap.phase}|${fSnap.holeIndex}|${fSnap.activePlayerIndex}|${Math.round(fSnap.powerPreview * 100)}|${fSnap.lastCallout ?? ''}|${fSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, frisbeeScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'boxing' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const boxingScene = activeScene as SportSceneMap['boxing'];
      if (hudState.mode === 'game') {
        boxingGame.step(dt);
      }
      const bxSnap = boxingGame.getSnapshot();
      hudState.boxingSnapshot = bxSnap;
      for (const ev of boxingGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BEAT_TICK') {
          if (hudState.mode === 'game') audio.playBoxingBeat(ev.beatIndex, ev.rushActive);
        } else if (ev.type === 'RUSH_START') {
          audio.playBoxingRushStart();
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'WEAVE_DODGE') {
          audio.playBoxingSlip(ev.onBeat);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'hold' });
        } else if (ev.type === 'PUNCH_SWING') {
          audio.playSwordWhoosh();
        } else if (ev.type === 'PUNCH_HIT') {
          audio.playPunchImpact(!ev.blocked && (ev.isCounter || ev.guardBreak || ev.damage >= 16));
          if (!ev.blocked) boxingScene.triggerPunchSparks(ev.defenderIndex, ev.isCounter || ev.guardBreak || ev.damage >= 16);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.isCounter || ev.guardBreak ? 'strike' : 'pin_hit' });
        } else if (ev.type === 'KNOCKDOWN') {
          audio.playBellDing();
          boxingScene.triggerPunchSparks(ev.loserIndex, true);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'GAME_OVER') {
          audio.playBellDing();
          awardBoxingWins(bxSnap);
        }
      }
      boxingScene.update(bxSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `box|${hudState.mode}|${bxSnap.phase}|${Math.ceil(bxSnap.timeLeft)}|${bxSnap.beatIndex}|${bxSnap.rushActive ? 1 : 0}|${bxSnap.tournament ? `${bxSnap.tournament.currentMatchIndex}:${Math.ceil(bxSnap.tournament.autoAdvanceSec ?? 0)}` : ''}|${bxSnap.lastCallout ?? ''}|${bxSnap.winnerPlayerId ?? ''}|${bxSnap.boxers.map((b) => `${Math.round(b.hp)}:${Math.floor(b.groove / 5)}:${b.rushTimer > 0 ? 1 : 0}:${b.guarding ? 1 : 0}:${b.counterWindowTimer > 0 ? 1 : 0}:${b.kdRecoveryHits}`).join(',')}`;
      renderGameHudIfNeeded(dt, boxingScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'pingpong' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const pingpongScene = activeScene as SportSceneMap['pingpong'];
      if (hudState.mode === 'game') {
        pingpongGame.step(dt);
      }
      const ppSnap = pingpongGame.getSnapshot();
      hudState.pingpongSnapshot = ppSnap;
      for (const ev of pingpongGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PADDLE_HIT') {
          audio.playPingPongPop(false);
          transport.broadcastCtrl({
            type: 'HAPTIC',
            v: PROTOCOL_VERSION,
            pattern: ev.isSmash ? 'strike' : ev.shotKind === 'spin' ? 'spare' : 'pin_hit',
          });
        } else if (ev.type === 'TABLE_BOUNCE') {
          audio.playPingPongPop(true);
        } else if (ev.type === 'NET_HIT') {
          audio.playRimClank();
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
        } else if (ev.type === 'SWING_MISS') {
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
        } else if (ev.type === 'BALL_OUT') {
          audio.playRimClank();
        } else if (ev.type === 'POINT_AWARDED') {
          audio.playSpare();
          pingpongScene.triggerCheer();
        } else if (ev.type === 'GAME_OVER') {
          awardPingPongWins(ppSnap);
        }
      }
      pingpongScene.update(ppSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `pp|${hudState.mode}|${ppSnap.phase}|${ppSnap.tournament ? `${ppSnap.tournament.currentMatchIndex}:${Math.ceil(ppSnap.tournament.autoAdvanceSec ?? 0)}` : ''}|${ppSnap.lastCallout ?? ''}|${ppSnap.winnerPlayerId ?? ''}|${ppSnap.players.map((p) => p.score).join(',')}`;
      renderGameHudIfNeeded(dt, pingpongScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'shuffleboard' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const shuffleboardScene = activeScene as SportSceneMap['shuffleboard'];
      if (hudState.mode === 'game') {
        shuffleboardGame.step(dt);
      }
      const sSnap = shuffleboardGame.getSnapshot();
      hudState.shuffleboardSnapshot = sSnap;
      for (const ev of shuffleboardGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PUCK_SLID') {
          audio.playLaunch();
        } else if (ev.type === 'PUCK_CLACK') {
          audio.playStoneClack(ev.impulse);
          sendHapticToActive('pin_hit');
        } else if (ev.type === 'PUCK_GUTTER') {
          audio.playGutter();
        } else if (ev.type === 'ROUND_SCORED') {
          audio.playSpare();
          shuffleboardScene.triggerCheer();
        } else if (ev.type === 'GAME_OVER') {
          awardShuffleboardWins(sSnap);
        }
      }
      shuffleboardScene.update(sSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `shuf|${hudState.mode}|${sSnap.phase}|${sSnap.activePlayerIndex}|${Math.round(sSnap.powerPreview * 100)}|${sSnap.lastCallout ?? ''}|${sSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, shuffleboardScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'clayshooting' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const clayScene = activeScene as SportSceneMap['clayshooting'];
      if (hudState.mode === 'game') {
        clayGame.step(dt);
      }
      const csSnap = clayGame.getSnapshot();
      hudState.clayshootingSnapshot = csSnap;
      for (const ev of clayGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'TRAP_LAUNCH') {
          audio.playTrapLaunch();
        } else if (ev.type === 'SHOT_FIRED') {
          audio.playShotgunBlast();
          clayScene.triggerRecoil();
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.hitCount > 0 ? 'pin_hit' : 'release' });
        } else if (ev.type === 'CLAY_SHATTERED') {
          audio.playClayShatter(ev.isGold);
          clayScene.triggerShatter(ev.x, ev.y, ev.z, ev.isGold);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.isGold ? 'strike' : 'spare' });
        } else if (ev.type === 'GAME_OVER') {
          awardClayShootingWins(csSnap);
        }
      }
      clayScene.update(csSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `clay|${hudState.mode}|${csSnap.phase}|${csSnap.round}|${csSnap.pullInRound}|${csSnap.shellsLeft}|${csSnap.activePlayerIndex}|${csSnap.lastCallout ?? ''}|${csSnap.players.map((p) => p.totalScore).join(',')}`;
      renderGameHudIfNeeded(dt, clayScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'cornhole' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const cornholeScene = activeScene as SportSceneMap['cornhole'];
      if (hudState.mode === 'game') {
        cornholeGame.step(dt);
      }
      const chSnap = cornholeGame.getSnapshot();
      hudState.cornholeSnapshot = chSnap;
      for (const ev of cornholeGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BAG_BOARD_HIT') {
          audio.playBagThud();
        } else if (ev.type === 'BAG_HOLE_SINK') {
          audio.playCornholeSink();
          cornholeScene.triggerHoleBurst();
          sendHapticToActive('strike');
        } else if (ev.type === 'GAME_OVER') {
          awardCornholeWins(chSnap);
        }
      }
      cornholeScene.setLeaderPlayerId(hudState.leaderPlayerId);
      cornholeScene.update(chSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `cornhole|${hudState.mode}|${chSnap.phase}|${chSnap.round}|${chSnap.activePlayerIndex}|${chSnap.lastCallout ?? ''}|${chSnap.winnerPlayerId ?? ''}|${chSnap.players.map((p) => `${p.totalScore}:${p.bagsRemaining}`).join(',')}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(cornholeScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'dogfight' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const dogfightScene = activeScene as SportSceneMap['dogfight'];
      if (hudState.mode === 'game') {
        dogfightGame.step(dt);
      }
      const dfSnap = dogfightGame.getSnapshot();
      hudState.dogfightSnapshot = dfSnap;
      for (const ev of dogfightGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BULLET_FIRED') {
          audio.playPlaneLaser();
        } else if (ev.type === 'BALLOON_POP') {
          audio.playBalloonPop();
          dogfightScene.triggerBalloonPop(ev.x, ev.y, ev.z);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
        } else if (ev.type === 'GAME_OVER') {
          awardDogfightWins(dfSnap);
        }
      }
      dogfightScene.update(dfSnap, dt);
      broadcastActiveTurnState();
      const fSig = dfSnap.fighters
        .map(
          (f) =>
            `${f.balloons}:${f.shieldTimer > 0 ? 1 : 0}:${Math.round(f.heat * 20)}:${f.overheated ? 1 : 0}:${Math.round(f.reloadProgress * 20)}`,
        )
        .join('|');
      const liveSig = `dogfight|${hudState.mode}|${dfSnap.phase}|${Math.ceil(dfSnap.timeLeft)}|${fSig}|${dfSnap.lastCallout ?? ''}|${dfSnap.winnerPlayerId ?? ''}|${dfSnap.tournament ? dfSnap.tournament.currentMatchIndex : ''}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(dogfightScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'chefflip' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const chefflipScene = activeScene as SportSceneMap['chefflip'];
      if (hudState.mode === 'game') {
        chefflipGame.step(dt);
      }
      const cfSnap = chefflipGame.getSnapshot();
      hudState.chefflipSnapshot = cfSnap;
      for (const ev of chefflipGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'FOOD_FLIPPED') {
          audio.playPanFlip();
        } else if (ev.type === 'FOOD_CAUGHT') {
          audio.playPanCatch();
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
        } else if (ev.type === 'DISH_SERVED') {
          audio.playDishServed();
          chefflipScene.triggerSparkle(ev.playerIndex, cfSnap.chefs.length);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'GAME_OVER') {
          awardChefFlipWins(cfSnap);
        }
      }
      chefflipScene.setLeaderPlayerId(hudState.leaderPlayerId);
      chefflipScene.update(cfSnap, dt);
      broadcastActiveTurnState();
      const cSig = cfSnap.chefs
        .map(
          (c) =>
            `${c.score}:${c.combo}:${c.dishesServed}:${Math.round(c.tiltX * 10)}:${Math.round(c.tiltY * 10)}`,
        )
        .join('|');
      const liveSig = `chefflip|${hudState.mode}|${cfSnap.phase}|${Math.ceil(cfSnap.timeLeft)}|${cSig}|${cfSnap.lastCallout ?? ''}|${cfSnap.winnerPlayerId ?? ''}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(chefflipScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'rafting' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const raftingScene = activeScene as SportSceneMap['rafting'];
      if (hudState.mode === 'game') {
        raftingGame.step(dt);
      }
      const rfSnap = raftingGame.getSnapshot();
      hudState.raftingSnapshot = rfSnap;
      for (const ev of raftingGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PADDLE_STROKE') {
          if (!rfSnap.boats[ev.playerIndex]?.isAi) {
            audio.playPaddleSplash(ev.rhythmBonus);
          }
        } else if (ev.type === 'GATE_CLEARED' || ev.type === 'RAPID_BOOST') {
          audio.playWaterBoost();
          const b = rfSnap.boats[ev.playerIndex];
          if (b && !b.isAi) {
            transport.sendCtrlToPeer(b.playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'spare' });
          }
        } else if (ev.type === 'ROCK_HIT') {
          audio.playSumoBump(true);
          raftingScene.triggerSplash(ev.x, ev.z);
          const b = rfSnap.boats[ev.playerIndex];
          if (b && !b.isAi) {
            transport.sendCtrlToPeer(b.playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'fumble' });
          }
        } else if (ev.type === 'PLAYER_FINISHED' && ev.rank === 1) {
          audio.playGoalHorn();
        } else if (ev.type === 'GAME_OVER') {
          const w = rfSnap.boats.find((b) => b.playerId === rfSnap.winnerPlayerId);
          awardSimultaneousWin('rafting', rfSnap.winnerPlayerId, Boolean(w && !w.isAi));
        }
      }
      raftingScene.setLeaderPlayerId(hudState.leaderPlayerId);
      raftingScene.update(rfSnap, dt);
      broadcastActiveTurnState();
      const bSig = rfSnap.boats
        .map((b) => `${b.rank}:${Math.round(b.z)}:${Math.round(b.vz)}:${b.gatesCleared}:${b.boostTimer > 0 ? 1 : 0}`)
        .join('|');
      const liveSig = `rafting|${hudState.mode}|${rfSnap.phase}|${Math.floor(rfSnap.elapsedSec * 2)}|${bSig}|${rfSnap.lastCallout ?? ''}|${rfSnap.winnerPlayerId ?? ''}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(raftingScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'sumo' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const sumoScene = activeScene as SportSceneMap['sumo'];
      if (hudState.mode === 'game') {
        sumoGame.step(dt);
      }
      const smSnap = sumoGame.getSnapshot();
      hudState.sumoSnapshot = smSnap;
      for (const ev of sumoGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'SUMO_SHOVE') {
          audio.playSumoBump(false);
        } else if (ev.type === 'FIGHTER_BUMP') {
          audio.playSumoBump(ev.heavy);
          if (ev.heavy) sumoScene.triggerBurst(ev.x, ev.z, false);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
        } else if (ev.type === 'POWERUP_PICKUP') {
          audio.playWaterBoost();
          sumoScene.triggerBurst(ev.x, ev.z, false);
        } else if (ev.type === 'RING_OUT') {
          audio.playPaddleSplash(true);
          sumoScene.triggerBurst(ev.x, ev.z, true);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'ROUND_OVER') {
          audio.playBellDing();
        } else if (ev.type === 'GAME_OVER') {
          const w = smSnap.fighters.find((f) => f.playerId === smSnap.winnerPlayerId);
          awardSimultaneousWin('sumo', smSnap.winnerPlayerId, Boolean(w && !w.isAi));
        }
      }
      sumoScene.setLeaderPlayerId(hudState.leaderPlayerId);
      sumoScene.update(smSnap, dt);
      broadcastActiveTurnState();
      const fSig = smSnap.fighters
        .map((f) => `${f.roundWins}:${f.kos}:${f.alive ? 1 : 0}:${f.dashCooldown <= 0.05 ? 1 : 0}:${f.turboTimer > 0 ? 1 : 0}`)
        .join('|');
      const liveSig = `sumo|${hudState.mode}|${smSnap.phase}|${smSnap.round}|${Math.ceil(smSnap.roundTimeLeft)}|${smSnap.shrinking ? 1 : 0}|${fSig}|${smSnap.lastCallout ?? ''}|${smSnap.winnerPlayerId ?? ''}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(sumoScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'jetski' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const jetskiScene = activeScene as SportSceneMap['jetski'];
      if (hudState.mode === 'game') {
        jetskiGame.step(dt);
      }
      const jsSnap = jetskiGame.getSnapshot();
      hudState.jetskiSnapshot = jsSnap;
      for (const ev of jetskiGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'BUOY_GATE') {
          audio.playWaterBoost();
          const r = jsSnap.riders[ev.playerIndex];
          if (r && !r.isAi) {
            transport.sendCtrlToPeer(r.playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
          }
        } else if (ev.type === 'WAVE_JUMP') {
          audio.playWaveJump(ev.trick);
          jetskiScene.triggerSpray(ev.x, 0.5, ev.z);
        } else if (ev.type === 'WAVE_LAND_BOOST' || ev.type === 'TURBO_BOOST') {
          audio.playWaterBoost();
          const r = jsSnap.riders[ev.playerIndex];
          if (r) {
            jetskiScene.triggerSpray(r.x, r.y, r.z);
            if (!r.isAi) {
              transport.sendCtrlToPeer(r.playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
            }
          }
        } else if (ev.type === 'PLAYER_FINISHED' && ev.rank === 1) {
          audio.playGoalHorn();
        } else if (ev.type === 'GAME_OVER') {
          const w = jsSnap.riders.find((r) => r.playerId === jsSnap.winnerPlayerId);
          awardSimultaneousWin('jetski', jsSnap.winnerPlayerId, Boolean(w && !w.isAi));
        }
      }
      jetskiScene.setLeaderPlayerId(hudState.leaderPlayerId);
      jetskiScene.update(jsSnap, dt);
      broadcastActiveTurnState();
      const rSig = jsSnap.riders
        .map((r) => `${r.rank}:${Math.round(r.z)}:${Math.round(r.vz)}:${Math.round(r.boostGauge / 5)}:${r.gatesCleared}:${r.jumpsLanded}`)
        .join('|');
      const liveSig = `jetski|${hudState.mode}|${jsSnap.phase}|${Math.floor(jsSnap.elapsedSec * 2)}|${rSig}|${jsSnap.lastCallout ?? ''}|${jsSnap.winnerPlayerId ?? ''}`;
      renderGameHudIfNeeded(dt, getSceneTelemetry(jetskiScene), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'airhockey' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const airhockeyScene = activeScene as SportSceneMap['airhockey'];
      if (hudState.mode === 'game') {
        airhockeyGame.step(dt);
      }
      const ahSnap = airhockeyGame.getSnapshot();
      hudState.airhockeySnapshot = ahSnap;
      for (const ev of airhockeyGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'MALLET_HIT') {
          audio.playAirHockeyClack(ev.speed > 3.5);
          airhockeyScene.triggerSparks(ahSnap.puckPos.x, ahSnap.puckPos.z, 14);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
        } else if (ev.type === 'WALL_HIT') {
          audio.playAirHockeyClack(false);
          airhockeyScene.triggerSparks(ahSnap.puckPos.x, ahSnap.puckPos.z, 8);
        } else if (ev.type === 'GOAL_SCORED') {
          audio.playGoalHorn();
          airhockeyScene.triggerGoalCheer();
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'strike' });
        } else if (ev.type === 'GAME_OVER') {
          awardAirHockeyWins(ahSnap);
        }
      }
      airhockeyScene.update(ahSnap, dt);
      broadcastActiveTurnState();
      const liveSig = `ah|${hudState.mode}|${ahSnap.phase}|${ahSnap.tournament ? `${ahSnap.tournament.currentMatchIndex}:${Math.ceil(ahSnap.tournament.autoAdvanceSec ?? 0)}` : ''}|${ahSnap.lastCallout ?? ''}|${ahSnap.winnerPlayerId ?? ''}|${ahSnap.players.map((p) => p.score).join(',')}`;
      renderGameHudIfNeeded(dt, airhockeyScene.getTelemetry(), liveSig);
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'tennis' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      const tennisScene = activeScene as SportSceneMap['tennis'];
      if (hudState.mode === 'game') {
        tennisGame.step(dt);
      }
      const tSnap = tennisGame.getSnapshot();
      hudState.tennisSnapshot = tSnap;
      for (const ev of tennisGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'RACKET_HIT') {
          audio.playTennisHit(ev.shotType);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: 'pin_hit' });
        } else if (ev.type === 'COURT_BOUNCE') {
          tennisScene.triggerBounce(ev.x, ev.z);
        } else if (ev.type === 'NET_HIT') {
          audio.playRimClank();
        } else if (ev.type === 'POINT_SCORED') {
          audio.playSpare();
          tennisScene.triggerCheer();
        } else if (ev.type === 'GAME_WON') {
          audio.playStrike(1);
          tennisScene.triggerCheer();
        } else if (ev.type === 'GAME_OVER') {
          awardTennisWins(tSnap);
        }
      }
      tennisScene.update(tSnap, dt);
      let slotPosSig = '';
      if (tSnap.phase === 'pick_slots') {
        const nextSlots = tennisScene.getSlotScreenPositions();
        hudState.tennisSlotScreenPositions = nextSlots;
        slotPosSig = nextSlots
          .map((s) => `${Math.round(s.x * 200)},${Math.round(s.y * 200)}`)
          .join(';');
      }
      broadcastActiveTurnState();
      const liveSig = `ten|${hudState.mode}|${tSnap.phase}|${tSnap.teamGames.join(',')}|${tSnap.teamPointLabels.join(',')}|${tSnap.pickAssignments.join(',')}|${Object.entries(tSnap.hoveredSlots).map(([k, v]) => `${k}:${v}`).join(',')}|${slotPosSig}|${tSnap.lastCallout ?? ''}|${tSnap.winnerTeam ?? ''}`;
      renderGameHudIfNeeded(
        dt,
        tennisScene.getTelemetry(),
        liveSig,
        tSnap.phase === 'pick_slots'
          ? { selector: '[data-tennis-hand]', datasetKey: 'tennisHand' }
          : undefined,
      );
      requestAnimationFrame(tick);
      return;
    }

    if (!bowlingReady) {
      void ensureBowlingReady(buildRosterFromConnected(hudState.connectedPlayers));
      requestAnimationFrame(tick);
      return;
    }

    const bowlingScene = activeScene as SportSceneMap['bowling'];
    if (hudState.mode === 'game') {
      game.step(dt);
    }
    const snap = game.getSnapshot();
    hudState.snapshot = snap;

    if (hudState.mode === 'game' && snap.phase === 'game_over') {
      awardBowlingWins(snap);
    }

    // 4. Process gameplay events
    for (const ev of game.drainEvents()) {
      hudDirty = true;
      if (ev.type === 'BALL_LAUNCHED') {
        audio.playLaunch();
      } else if (ev.type === 'BALL_GUTTER') {
        audio.playGutter();
        sendHapticToActive('gutter');
      } else if (ev.type === 'PIN_IMPACT') {
        audio.playPinImpact(ev.impulse, ev.kind === 'ball_pin');
        if (ev.kind === 'ball_pin') {
          sendHapticToActive('pin_hit');
        }
      } else if (ev.type === 'PINSETTER_STAGE') {
        if (ev.stage === 'sweep_start') {
          audio.playPinsetterSweep();
        } else if (ev.stage === 'pins_set') {
          audio.playPinsetterSet();
        }
      } else if (ev.type === 'ROLL_SCORED') {
        bowlingScene.triggerRollReaction(ev.result);
        if (ev.result.isStrike) {
          const streak =
            ev.result.callout === 'TURKEY!' ? 3 : ev.result.callout === 'DOUBLE!' ? 2 : 1;
          audio.playStrike(streak);
          sendHapticToActive('strike');
        } else if (ev.result.isSplitSpare) {
          audio.playSplitSpare();
          sendHapticToActive('spare');
        } else if (ev.result.isSpare) {
          audio.playSpare();
          sendHapticToActive('spare');
        } else if (ev.result.isSplit) {
          audio.playSplit();
        }
      }
    }

    const onLane =
      hudState.mode === 'game' &&
      snap.phase === 'rolling' &&
      !snap.ball.inPit &&
      !snap.ball.inGutter;
    audio.updateRollSound(
      snap.ball.speed,
      onLane,
      hudState.mode === 'game' && snap.phase === 'rolling' && snap.ball.inGutter,
    );

    // 5. Render 3D scene
    bowlingScene.update(snap, dt);
    broadcastTurnState(snap);

    const liveSig = `bowl|${hudState.mode}|${snap.phase}|${snap.activePlayerIndex}|${Math.round(snap.aim.lateralOffsetM * 100)}|${Math.round(snap.aim.spinRpm)}|${Math.round(snap.aim.swingProgress * 100)}|${snap.lastCallout ?? ''}|${snap.players.map((p) => p.totalScore).join(',')}`;
    renderGameHudIfNeeded(dt, bowlingScene.getRenderTelemetry(), liveSig);

    requestAnimationFrame(tick);
  };

  // Expose debug hook for automated Playwright E2E verification
  // Keep global broadcast helper accessible for Bowling flow
  void broadcastTurnState;
  (window as unknown as Record<string, unknown>)['__AIRSPORTS_DEBUG__'] = {
    getMode: () => hudState.mode,
    enterHub: () => enterHub(),
    returnToHub: () => abandonToHub(),
    launchGame: (gameId: MinigameId = 'bowling', skipBriefing = true) =>
      launchGame(gameId, skipBriefing),
    startFromBriefing: () => startActiveGame(),
    getExitVoteState: () => ({
      exitVotes: { ...hudState.exitVotes },
      exitVoteCount: hudState.exitVoteCount,
      exitVoteTotal: hudState.exitVoteTotal,
    }),
    getHubState: () => ({
      mode: hudState.mode,
      page: hudState.hubPage,
      totalPages: hudState.hubTotalPages,
      votes: { ...hudState.hubVotes },
      votedCount: hudState.hubVotedCount,
      totalVoters: hudState.hubTotalVoters,
      isTie: hudState.hubIsTie,
      countdownSec: hudState.hubCountdownSec,
      countdownGameId: hudState.hubCountdownGameId,
      leaderPlayerId: hudState.leaderPlayerId,
      partyHostId: hudState.partyHostId,
      leaderboard: hudState.leaderboard,
      pointers: hudState.hubPointers,
    }),
    awardTestWin: (playerId: string, gameId: MinigameId = 'bowling') => {
      winStore[playerId] ??= {};
      winStore[playerId]![gameId] = (winStore[playerId]![gameId] ?? 0) + 1;
      syncLeaderboardAndHost();
      broadcastHubState(true);
      hudDirty = true;
    },
    getTelemetry: () => (activeScene ? getSceneTelemetry(activeScene) : lastTelemetry),
    getPerformanceProfile: () => ({
      isLowPowerTv,
      pixelRatio: drs.getCurrentPixelRatio(),
      activeSceneId,
      bowlingReady,
    }),
    getClayShootingSnapshot: () => clayGame.getSnapshot(),
    triggerClayShot: (shot?: Partial<ClayShotPayload>) => {
      clayGame.applyInput({
        type: 'CLAY_SHOT',
        shot: {
          aimX: shot?.aimX ?? clayGame.getSnapshot().aimX,
          aimY: shot?.aimY ?? clayGame.getSnapshot().aimY,
          source: shot?.source ?? 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getCornholeSnapshot: () => cornholeGame.getSnapshot(),
    triggerCornholeToss: (toss?: Partial<CornholeTossPayload>) => {
      const snap = cornholeGame.getSnapshot();
      cornholeGame.applyInput({
        type: 'CORNHOLE_TOSS',
        toss: {
          aimAngleRad: toss?.aimAngleRad ?? snap.aimAngleRad,
          power: toss?.power ?? 0.62,
          loft: toss?.loft ?? 0.62,
          lateralOffset: toss?.lateralOffset ?? snap.lateralOffset,
          source: toss?.source ?? 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getDogfightSnapshot: () => dogfightGame.getSnapshot(),
    setDogfightInput: (roll: number, pitch: number, firing: boolean, playerId?: string) => {
      const pid = playerId ?? dogfightGame.getSnapshot().fighters[0].playerId;
      dogfightGame.applyInput({ type: 'FLIGHT_INPUT', playerId: pid, roll, pitch, firing });
      hudDirty = true;
    },
    triggerDogfightHit: (targetIndex: 0 | 1 = 1) => {
      dogfightGame.applyInput({ type: 'DEBUG_HIT', targetIndex });
      hudDirty = true;
    },
    advanceDogfightBracket: () => {
      dogfightGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    getChefFlipSnapshot: () => chefflipGame.getSnapshot(),
    triggerChefFlip: (
      playerId?: string,
      flip?: Partial<ChefFlipActionPayload>,
      tiltX?: number,
      tiltY?: number,
    ) => {
      const pid = playerId ?? chefflipGame.getSnapshot().chefs[0]!.playerId;
      if (typeof tiltX === 'number' || typeof tiltY === 'number') {
        chefflipGame.applyInput({
          type: 'PAN_TILT',
          playerId: pid,
          tiltX: tiltX ?? 0,
          tiltY: tiltY ?? 0,
        });
      }
      chefflipGame.applyInput({
        type: 'PAN_FLIP',
        playerId: pid,
        flip: {
          power: flip?.power ?? 0.68,
          spinBoost: flip?.spinBoost ?? 1,
          source: flip?.source ?? 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getRaftingSnapshot: () => raftingGame.getSnapshot(),
    triggerRaftingStroke: (side: 'left' | 'right', playerId?: string, power = 0.9) => {
      const pid = playerId ?? raftingGame.getSnapshot().boats[0]!.playerId;
      raftingGame.applyInput({
        type: 'STROKE',
        playerId: pid,
        stroke: { side, power, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
    },
    getSumoSnapshot: () => sumoGame.getSnapshot(),
    triggerSumoShove: (dirX: number, dirZ: number, playerId?: string, power = 0.95) => {
      const pid = playerId ?? sumoGame.getSnapshot().fighters[0]!.playerId;
      sumoGame.applyInput({
        type: 'SHOVE',
        playerId: pid,
        shove: { dirX, dirZ, power, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
    },
    getJetSkiSnapshot: () => jetskiGame.getSnapshot(),
    triggerJetSkiAction: (kind: 'jump' | 'boost', playerId?: string, power = 0.95) => {
      const pid = playerId ?? jetskiGame.getSnapshot().riders[0]!.playerId;
      jetskiGame.applyInput({
        type: 'ACTION',
        playerId: pid,
        action: { kind, power, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
    },
    getAirHockeySnapshot: () => airhockeyGame.getSnapshot(),
    advanceAirHockeyBracket: () => {
      airhockeyGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    setAirHockeyMallet: (normX: number, normY: number, playerId?: string) => {
      const pid = playerId ?? airhockeyGame.getSnapshot().players[0].playerId;
      airhockeyGame.applyInput({ type: 'MALLET_POSE', playerId: pid, normX, normY });
      hudDirty = true;
    },
    getTennisSnapshot: () => tennisGame.getSnapshot(),
    selectTennisSlot: (slotIndex: 0 | 1 | 2 | 3, playerId?: string) => {
      const pid = playerId ?? tennisGame.getSnapshot().humanEntrants[0]?.playerId ?? 'p1';
      tennisGame.applyInput({ type: 'SELECT_SLOT', playerId: pid, slotIndex });
      hudDirty = true;
    },
    startTennisMatch: () => {
      tennisGame.applyInput({ type: 'START_MATCH' });
      hudDirty = true;
    },
    triggerTennisSwing: (swing?: Partial<TennisSwingPayload>, playerId?: string) => {
      const pid = playerId ?? tennisGame.getSnapshot().humanEntrants[0]?.playerId ?? 'p1';
      tennisGame.applyInput({
        type: 'TENNIS_SWING',
        playerId: pid,
        swing: {
          aimX: swing?.aimX ?? 0,
          power: swing?.power ?? 0.72,
          shotType: swing?.shotType ?? 'forehand',
          spin: swing?.spin ?? 0,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getShuffleboardSnapshot: () => shuffleboardGame.getSnapshot(),
    getPingPongSnapshot: () => pingpongGame.getSnapshot(),
    getBoxingSnapshot: () => boxingGame.getSnapshot(),
    getFrisbeeSnapshot: () => frisbeeGame.getSnapshot(),
    getCurlingSnapshot: () => curlingGame.getSnapshot(),
    getBaseballSnapshot: () => baseballGame.getSnapshot(),
    getChambaraSnapshot: () => chambaraGame.getSnapshot(),
    advanceChambaraBracket: () => {
      chambaraGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    advancePingPongBracket: () => {
      pingpongGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    advanceBoxingBracket: () => {
      boxingGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    triggerChambaraAction: (action?: Partial<ChambaraActionPayload>, playerId?: string) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'chambara';
      hudState.qrModalOpen = false;
      const cs = chambaraGame.getSnapshot();
      chambaraGame.applyInput({
        type: 'CHAMBARA_ACTION',
        playerId: playerId ?? cs.fighters[0].playerId,
        action: {
          kind: action?.kind ?? 'slash',
          slashDir: action?.slashDir ?? 'right',
          power: action?.power ?? 0.9,
          guardAngle: action?.guardAngle,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getBasketballSnapshot: () => basketballGame.getSnapshot(),
    selectBasketballMoneyRack: (rackIndex: number) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'basketball';
      hudState.qrModalOpen = false;
      basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex });
      hudDirty = true;
    },
    grabBasketball: () => {
      basketballGame.applyInput({ type: 'GRAB_BALL' });
      hudDirty = true;
    },
    triggerBasketballShot: (shot?: Partial<BasketballShotPayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'basketball';
      hudState.qrModalOpen = false;
      basketballGame.applyInput({
        type: 'BASKETBALL_SHOT',
        shot: {
          aimAngleRad: shot?.aimAngleRad ?? 0,
          power: shot?.power ?? 0.72,
          arc: shot?.arc ?? 0.7,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getArcherySnapshot: () => archeryGame.getSnapshot(),
    triggerArrowShot: (release?: Partial<ArcheryReleasePayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'archery';
      hudState.qrModalOpen = false;
      archeryGame.applyInput({
        type: 'ARCHERY_RELEASE',
        release: {
          aimX: release?.aimX ?? 0,
          aimY: release?.aimY ?? 0,
          drawPower: release?.drawPower ?? 0.85,
          stability: release?.stability ?? 1,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getDartsSnapshot: () => dartsGame.getSnapshot(),
    getGolfSnapshot: () => (golfReady ? golfGame.getSnapshot() : hudState.golfSnapshot),
    loadGolfHole: (holeIndex: number) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'golf';
      hudState.qrModalOpen = false;
      const run = () => {
        golfGame.loadHole(holeIndex);
        hudState.golfSnapshot = golfGame.getSnapshot();
        hudDirty = true;
      };
      if (golfReady) run();
      else void ensureSportReady('golf', buildRosterFromConnected(hudState.connectedPlayers)).then(run);
    },
    triggerGolfPutt: (putt?: Partial<GolfPuttPayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'golf';
      hudState.qrModalOpen = false;
      const run = () => {
        golfGame.applyInput({
          type: 'GOLF_PUTT',
          putt: {
            aimAngleRad: putt?.aimAngleRad ?? golfGame.getSnapshot().holeDef.defaultAimRad,
            power: putt?.power ?? 0.65,
            source: 'keyboard',
            clientTimestampMs: performance.now(),
          },
        });
        hudDirty = true;
      };
      if (golfReady) run();
      else void ensureSportReady('golf', buildRosterFromConnected(hudState.connectedPlayers)).then(run);
    },
    triggerDartThrow: (release?: Partial<DartReleasePayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'darts';
      hudState.qrModalOpen = false;
      dartsGame.applyInput({
        type: 'DART_RELEASE',
        release: {
          aimX: release?.aimX ?? 0,
          aimY: release?.aimY ?? 0,
          power: release?.power ?? 0.74,
          stability: release?.stability ?? 0.95,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
    },
    getDisplayedHeroCharacter: () =>
      (getActiveSceneAs('bowling') as BowlingScene | null)?.getDisplayedHeroCharacter() ?? 'pizza',
    getLoadedCharacterGlbs: () => charCache.getLoadedIds(),
    setShowcaseOverride: (
      opts: {
        characterId: CharacterId;
        themeColor?: 'sky' | 'coral' | 'emerald' | 'amber' | 'violet' | 'tangerine' | 'mint' | 'magenta';
        reaction: CharacterReaction;
        reactionTime?: number;
        faceCamera?: boolean;
        showCrown?: boolean;
      } | null,
    ) => {
      getActiveSceneAs('bowling')?.setShowcaseOverride(opts);
    },
    getRoomCode: () => hudState.roomCode,
    getControllerUrl: () => hudState.controllerUrl,
    getSnapshot: () => (bowlingReady ? game.getSnapshot() : hudState.snapshot),
    getConnectedPlayers: () => hudState.connectedPlayers,
    closeLobby: () => launchGame('bowling', true),
    triggerThrow: (release?: Partial<BowlReleasePayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'bowling';
      hudState.qrModalOpen = false;
      const fire = () => {
        game.applyInput({
          type: 'BOWL_RELEASE',
          release: {
            speedMps: release?.speedMps ?? 9.6,
            aimAngleRad: release?.aimAngleRad ?? 0.008,
            lateralOffsetM: release?.lateralOffsetM ?? 0.15,
            spinRpm: release?.spinRpm ?? -310,
            loft: release?.loft ?? 0,
            source: 'keyboard',
            clientTimestampMs: performance.now(),
          },
        });
        hudDirty = true;
      };
      if (bowlingReady) {
        fire();
      } else {
        void ensureSportReady('bowling', buildRosterFromConnected(hudState.connectedPlayers)).then(fire);
      }
    },
  };

  // In ?autostart=1 mode, eagerly load the requested sport so frame 1 is ready immediately.
  // In default Lobby mode, 0 sport scenes and 0 Rapier3D WASM are loaded until a game is chosen!
  if (initialMode === 'game') {
    await ensureSportReady(initialGameId);
  }

  syncDocumentTitle();
  render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('[host] bootstrap error:', err);
});
