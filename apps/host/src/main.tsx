import './index.css';
import { render } from 'preact';
import * as THREE from 'three';
import {
  ArcherySportModule,
  BaseballSportModule,
  BasketballSportModule,
  BowlingSportModule,
  BoxingSportModule,
  ChambaraSportModule,
  CurlingSportModule,
  DartsSportModule,
  FrisbeeSportModule,
  GolfSportModule,
  PingPongSportModule,
  ShuffleboardSportModule,
  HUB_COUNTDOWN_SECONDS,
  computePartyLeaderboard,
  evaluateBriefingReady,
  evaluateExitVotes,
  evaluateHubVotes,
  resolvePartyHostId,
  type ArcherySnapshot,
  type BaseballSnapshot,
  type BasketballSnapshot,
  type BowlingSnapshot,
  type BoxingSnapshot,
  type ChambaraSnapshot,
  type CurlingSnapshot,
  type DartsSnapshot,
  type FrisbeeSnapshot,
  type GolfSnapshot,
  type PingPongSnapshot,
  type ShuffleboardSnapshot,
} from '@airsports/game-core';
import {
  DEFAULT_PORTS,
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  PROTOCOL_VERSION,
  type ArcheryReleasePayload,
  type BaseballSwingPayload,
  type BasketballShotPayload,
  type BowlReleasePayload,
  type BoxingActionPayload,
  type ChambaraActionPayload,
  type CurlingThrowPayload,
  type DartReleasePayload,
  type FrisbeeThrowPayload,
  type GolfPuttPayload,
  type PingPongStrokePayload,
  type ShuffleboardSlidePayload,
  type HostMode,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  clamp,
  getMinigameById,
  isValidMinigameId,
} from '@airsports/protocol';
import { AudioEngine } from './audio/AudioEngine.js';
import { HostTransport } from './network/HostTransport.js';
import { ArcheryScene } from './scene/ArcheryScene.js';
import { BaseballScene } from './scene/BaseballScene.js';
import { BasketballScene } from './scene/BasketballScene.js';
import { BowlingScene } from './scene/BowlingScene.js';
import { BoxingScene } from './scene/BoxingScene.js';
import { ChambaraScene } from './scene/ChambaraScene.js';
import { CurlingScene } from './scene/CurlingScene.js';
import { CharacterAssetCache } from './scene/characterAssets.js';
import type { CharacterReaction } from './scene/characters.js';
import { DartsScene } from './scene/DartsScene.js';
import { FrisbeeScene } from './scene/FrisbeeScene.js';
import { GolfScene } from './scene/GolfScene.js';
import { PingPongScene } from './scene/PingPongScene.js';
import { ShuffleboardScene } from './scene/ShuffleboardScene.js';
import { App, type HostHudState } from './ui/App.js';
import type { HubPointerView } from './ui/PartyHub.js';

function resolveSignalingUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('sig');
  if (explicit) return explicit;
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
  const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
  const host = window.location.hostname || 'localhost';
  const base = explicitOrigin || `${proto}//${host}:${DEFAULT_PORTS.controller}`;
  if (params.get('sig') || !import.meta.env.DEV) {
    return `${base}/?room=${encodeURIComponent(roomCode)}&sig=${encodeURIComponent(signalingUrl)}`;
  }
  return `${base}/?room=${encodeURIComponent(roomCode)}`;
}

const TOTAL_HUB_PAGES = Math.max(1, Math.ceil(MINIGAME_CATALOG.length / HUB_CHANNELS_PER_PAGE));

interface HitResult {
  hoveredGameId: MinigameId | null;
  hoveredTarget: string | null;
}

function hitTestHubPoint(xNorm: number, yNorm: number): HitResult {
  const px = clamp(xNorm, 0, 1) * window.innerWidth;
  const py = clamp(yNorm, 0, 1) * window.innerHeight;

  const targetEls = document.querySelectorAll<HTMLElement>('[data-hub-target]');
  for (const el of targetEls) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom) {
      return { hoveredGameId: null, hoveredTarget: el.dataset['hubTarget'] ?? null };
    }
  }

  const gameEls = document.querySelectorAll<HTMLElement>('[data-hub-game]');
  for (const el of gameEls) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom) {
      const id = el.dataset['hubGame'];
      if (isValidMinigameId(id)) {
        return { hoveredGameId: id, hoveredTarget: null };
      }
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
  await game.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await dartsGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await golfGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await archeryGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await basketballGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await chambaraGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await baseballGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await curlingGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await frisbeeGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await boxingGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await pingpongGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });
  await shuffleboardGame.init({ players: [{ playerId: 'p1', name: 'Player 1' }] });

  // Single shared WebGLRenderer & CharacterAssetCache across ALL sports (zero context leaks!)
  const sharedRenderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  sharedRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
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

  const scene = new BowlingScene(canvasRoot, sharedRenderer, charCache);
  const dartsScene = new DartsScene(sharedRenderer, canvasRoot, charCache);
  const golfScene = new GolfScene(sharedRenderer, canvasRoot, charCache);
  const archeryScene = new ArcheryScene(sharedRenderer, canvasRoot, charCache);
  const basketballScene = new BasketballScene(sharedRenderer, canvasRoot, charCache);
  const chambaraScene = new ChambaraScene(sharedRenderer, canvasRoot, charCache);
  const baseballScene = new BaseballScene(sharedRenderer, canvasRoot, charCache);
  const curlingScene = new CurlingScene(sharedRenderer, canvasRoot, charCache);
  const frisbeeScene = new FrisbeeScene(sharedRenderer, canvasRoot, charCache);
  const boxingScene = new BoxingScene(sharedRenderer, canvasRoot, charCache);
  const pingpongScene = new PingPongScene(sharedRenderer, canvasRoot, charCache);
  const shuffleboardScene = new ShuffleboardScene(sharedRenderer, canvasRoot, charCache);

  window.addEventListener('resize', () => {
    const w = canvasRoot.clientWidth || window.innerWidth;
    const h = Math.max(1, canvasRoot.clientHeight || window.innerHeight);
    sharedRenderer.setSize(w, h);
    dartsScene.resize(w, h);
    golfScene.resize(w, h);
    archeryScene.resize(w, h);
    basketballScene.resize(w, h);
    chambaraScene.resize(w, h);
    baseballScene.resize(w, h);
    curlingScene.resize(w, h);
    frisbeeScene.resize(w, h);
    boxingScene.resize(w, h);
    pingpongScene.resize(w, h);
    shuffleboardScene.resize(w, h);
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
                          : 'bowling';
  const initialMode: HostMode = params.get('autostart') === '1' ? 'game' : 'lobby';

  // Persistent per-session party win store (keyed by playerId)
  const winStore: Record<string, Partial<Record<MinigameId, number>>> = {};
  let matchWinAwarded = false;

  // Live pointer state per player
  const pointerMap = new Map<
    string,
    { x: number; y: number; tiltRad: number; visible: boolean; hoveredGameId: MinigameId | null; hoveredTarget: string | null }
  >();

  let hubToastTimer: number | null = null;
  let lastCountdownCeil: number | null = null;

  const hudState: HostHudState = {
    mode: initialMode,
    activeGameId: initialGameId,
    snapshot: game.getSnapshot(),
    dartsSnapshot: dartsGame.getSnapshot(),
    golfSnapshot: golfGame.getSnapshot(),
    archerySnapshot: archeryGame.getSnapshot(),
    basketballSnapshot: basketballGame.getSnapshot(),
    chambaraSnapshot: chambaraGame.getSnapshot(),
    baseballSnapshot: baseballGame.getSnapshot(),
    curlingSnapshot: curlingGame.getSnapshot(),
    frisbeeSnapshot: frisbeeGame.getSnapshot(),
    boxingSnapshot: boxingGame.getSnapshot(),
    pingpongSnapshot: pingpongGame.getSnapshot(),
    shuffleboardSnapshot: shuffleboardGame.getSnapshot(),
    roomCode: '',
    controllerUrl: resolveControllerUrl('', signalingUrl),
    signalingStatus: 'connecting',
    connectedPlayers: [],
    partyHostId: null,
    qrModalOpen: false,
    muted: false,
    showTelemetry: true,
    telemetry: scene.getRenderTelemetry(),
    keyboardPower: 0,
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
    leaderboard: [],
    leaderPlayerId: null,
    briefingGameId: initialGameId,
    briefingReadyMap: {},
    briefingReadyCount: 0,
    briefingTotalPlayers: 0,
    exitVotes: {},
    exitVoteCount: 0,
    exitVoteTotal: 0,
  };

  let hudDirty = true;
  let spaceCharging = false;
  let spaceChargeStart = 0;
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
        x: ptr.x,
        y: ptr.y,
        tiltRad: ptr.tiltRad,
        visible: ptr.visible,
        hoveredGameId: ptr.hoveredGameId,
        hoveredTarget: ptr.hoveredTarget,
      });
    }
    hudState.hubPointers = views;
  };

  const syncLeaderboardAndHost = () => {
    hudState.partyHostId = resolvePartyHostId(hudState.connectedPlayers);
    const { leaderboard, leaderPlayerId } = computePartyLeaderboard(
      hudState.connectedPlayers,
      winStore,
    );
    hudState.leaderboard = leaderboard;
    hudState.leaderPlayerId = leaderPlayerId;
    scene.setLeaderPlayerId(leaderPlayerId);
    dartsScene.setLeaderPlayerId(leaderPlayerId);
    golfScene.setLeaderPlayerId(leaderPlayerId);
    archeryScene.setLeaderPlayerId(leaderPlayerId);
    basketballScene.setLeaderPlayerId(leaderPlayerId);
    chambaraScene.setLeaderPlayerId(leaderPlayerId);
    baseballScene.setLeaderPlayerId(leaderPlayerId);
    curlingScene.setLeaderPlayerId(leaderPlayerId);
    frisbeeScene.setLeaderPlayerId(leaderPlayerId);
    boxingScene.setLeaderPlayerId(leaderPlayerId);
    pingpongScene.setLeaderPlayerId(leaderPlayerId);
    shuffleboardScene.setLeaderPlayerId(leaderPlayerId);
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
    const peerSig = hudState.connectedPlayers
      .map((p) => `${p.playerId}:${p.connected ? 1 : 0}`)
      .join(',');
    const key = `${hudState.mode}|${hudState.activeGameId}|${hudState.briefingGameId}|${hudState.partyHostId}|${hudState.hubPage}|${ceilSec}|${hudState.hubCountdownGameId}|${hudState.leaderPlayerId}|${voteSig}|${hoverSig}|${readySig}|${exitSig}|${peerSig}`;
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
    lastCountdownCeil = null;
    hudState.qrModalOpen = false;
    hudState.briefingGameId = gameId;
    hudState.activeGameId = gameId;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    hudState.mode = 'game';
    matchWinAwarded = false;

    const roster = buildRosterFromConnected(hudState.connectedPlayers);
    if (gameId === 'darts') {
      dartsGame.reset({ players: roster });
      hudState.dartsSnapshot = dartsGame.getSnapshot();
    } else if (gameId === 'golf') {
      golfGame.reset({ players: roster });
      hudState.golfSnapshot = golfGame.getSnapshot();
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
    } else {
      game.reset({ players: roster });
      hudState.snapshot = game.getSnapshot();
    }
    lastTurnBuzzPlayerId = '';
    lastTurnBroadcastKey = '';

    recomputeBriefingAndExit();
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
    if (skipBriefing) {
      startActiveGame(gameId);
      return;
    }
    audio.unlock();
    audio.playUiVote();
    hudState.hubCountdownSec = null;
    hudState.hubCountdownGameId = null;
    lastCountdownCeil = null;
    hudState.qrModalOpen = false;
    hudState.briefingGameId = gameId;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    hudState.mode = 'briefing';
    recomputeBriefingAndExit();
    broadcastHubState(true);
    hudDirty = true;
  };

  const enterHub = () => {
    audio.unlock();
    audio.playUiVote();
    hudState.mode = 'hub';
    hudState.qrModalOpen = false;
    hudState.hubCountdownSec = null;
    hudState.hubCountdownGameId = null;
    hudState.briefingReadyMap = {};
    hudState.exitVotes = {};
    lastCountdownCeil = null;

    // Seed friendly staggered pointer positions for connected players
    hudState.connectedPlayers.forEach((p, idx) => {
      if (!pointerMap.has(p.playerId)) {
        pointerMap.set(p.playerId, {
          x: clamp(0.35 + (idx % 2) * 0.25, 0.1, 0.9),
          y: clamp(0.38 + Math.floor(idx / 2) * 0.18, 0.15, 0.8),
          tiltRad: 0,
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
        return golfGame.getSnapshot().phase === 'game_over';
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
      default:
        return game.getSnapshot().phase === 'game_over';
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
    hudState.hubVotes[playerId] = gameId;
    audio.unlock();
    audio.playUiVote();
    transport.sendCtrlToPeer(playerId, {
      type: 'HAPTIC',
      v: PROTOCOL_VERSION,
      pattern: 'calibrated',
    });
    recomputeVotesAndCountdown();
    broadcastHubState(true);
  };

  const isActiveController = (playerId: string): boolean => {
    if (hudState.activeGameId === 'darts') {
      return playerId === dartsGame.getSnapshot().activePlayerId;
    }
    if (hudState.activeGameId === 'golf') {
      return playerId === golfGame.getSnapshot().activePlayerId;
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
    return playerId === game.getSnapshot().activePlayerId;
  };

  const sendHapticToActive = (pattern: 'pin_hit' | 'strike' | 'spare' | 'gutter') => {
    const activeId =
      hudState.activeGameId === 'darts'
        ? dartsGame.getSnapshot().activePlayerId
        : hudState.activeGameId === 'golf'
          ? golfGame.getSnapshot().activePlayerId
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
                      : game.getSnapshot().activePlayerId;
    if (hudState.connectedPlayers.some((p) => p.playerId === activeId && p.connected)) {
      transport.sendCtrlToPeer(activeId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
    } else {
      transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
    }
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
    const isPlayer =
      ppSnap.players.some((p) => p.playerId === playerId) ||
      (ppSnap.players[0].playerId === 'p1' && ppSnap.players[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'pingpong',
      activePlayerId: isPlayer ? playerId : ppSnap.players[0].playerId,
      activePlayerName: me.name,
      frame: ppSnap.rallyCount,
      roll: ppSnap.players[0].score,
      canThrow: hudState.mode === 'game' && (ppSnap.phase === 'serve' || ppSnap.phase === 'rally') && isPlayer,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : ppSnap.phase === 'game_over'
            ? 'game_over'
            : ppSnap.phase === 'serve' || ppSnap.phase === 'rally'
              ? 'aiming'
              : 'resetting',
      totalScore: me.score,
      lastCallout: ppSnap.lastCallout ?? undefined,
    });
  };

  const pushBoxingTurnStateToPeer = (playerId: string, bxSnap: BoxingSnapshot) => {
    const me = bxSnap.boxers.find((b) => b.playerId === playerId) ?? bxSnap.boxers[0];
    const isBoxer =
      bxSnap.boxers.some((b) => b.playerId === playerId) ||
      (bxSnap.boxers[0].playerId === 'p1' && bxSnap.boxers[1].isAi);
    transport.sendCtrlToPeer(playerId, {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: 'boxing',
      activePlayerId: isBoxer ? playerId : bxSnap.boxers[0].playerId,
      activePlayerName: me.name,
      frame: Math.ceil(bxSnap.timeLeft),
      roll: me.hp,
      canThrow: hudState.mode === 'game' && bxSnap.phase === 'fighting' && isBoxer,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : bxSnap.phase === 'game_over'
            ? 'game_over'
            : bxSnap.phase === 'fighting'
              ? 'aiming'
              : 'resetting',
      totalScore: me.hp,
      lastCallout: bxSnap.lastCallout ?? undefined,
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
      canThrow: hudState.mode === 'game' && (bbSnap.phase === 'windup' || bbSnap.phase === 'pitching') && isMyTurn,
      phase:
        hudState.mode !== 'game'
          ? 'lobby'
          : bbSnap.phase === 'game_over'
            ? 'game_over'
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
      pushGolfTurnStateToPeer(playerId, golfGame.getSnapshot());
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
      const key = `boxing:${hudState.mode}:${bx.phase}:${bx.boxers[0].hp}-${bx.boxers[1].hp}:${bx.lastCallout ?? ''}`;
      if (key === lastTurnBroadcastKey) return;
      lastTurnBroadcastKey = key;
      for (const peer of hudState.connectedPlayers) {
        if (peer.connected) pushBoxingTurnStateToPeer(peer.playerId, bx);
      }
      return;
    }
    if (hudState.activeGameId === 'pingpong') {
      const pp = pingpongGame.getSnapshot();
      const key = `pingpong:${hudState.mode}:${pp.phase}:${pp.players[0].score}-${pp.players[1].score}:${pp.rallyCount}:${pp.lastCallout ?? ''}`;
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
    broadcastTurnState(game.getSnapshot());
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
          pointerMap.set(p.playerId, {
            x: clamp(0.35 + (idx % 2) * 0.25, 0.1, 0.9),
            y: clamp(0.38 + Math.floor(idx / 2) * 0.18, 0.15, 0.8),
            tiltRad: 0,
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
      if (hudState.mode === 'game' && hudState.activeGameId === 'golf') {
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
      hudDirty = true;
      lastTurnBroadcastKey = '';
      broadcastActiveTurnState();
      broadcastHubState(true);
    },
    onPeerReady: (playerId: string) => {
      const snap = game.getSnapshot();
      hudState.snapshot = snap;
      pushHubStateToPeer(playerId);
      pushTurnStateToPeer(playerId, snap);
    },
    onPointerPose: (playerId, pose) => {
      // Allow active player to steer the gloved pointer hand during Basketball Money Rack pick!
      if (
        hudState.mode === 'game' &&
        hudState.activeGameId === 'basketball' &&
        basketballGame.getSnapshot().phase === 'pick_money_rack' &&
        isActiveController(playerId)
      ) {
        const px = clamp(pose.x, 0.02, 0.98);
        const py = clamp(pose.y, 0.02, 0.98);
        const prev = basketballGame.getSnapshot().hoveredRackIndex;
        const racks = basketballScene.getRackScreenPositions();
        let bestIdx: number | null = null;
        let bestDist = 0.14;
        for (const r of racks) {
          const d = Math.hypot(r.x - px, r.y - py);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = r.index;
          }
        }
        pointerMap.set(playerId, {
          x: px,
          y: py,
          tiltRad: pose.tiltRad,
          visible: pose.visible,
          hoveredGameId: null,
          hoveredTarget: null,
        });
        syncPointersView();
        basketballGame.applyInput({ type: 'HOVER_RACK', rackIndex: bestIdx });
        if (bestIdx !== null && bestIdx !== prev) audio.playUiHover();
        hudDirty = true;
        return;
      }

      if (hudState.mode !== 'hub') return;
      const prev = pointerMap.get(playerId);
      const hit = hitTestHubPoint(pose.x, pose.y);
      const changedHover =
        prev?.hoveredGameId !== hit.hoveredGameId || prev?.hoveredTarget !== hit.hoveredTarget;
      pointerMap.set(playerId, {
        x: clamp(pose.x, 0.02, 0.98),
        y: clamp(pose.y, 0.02, 0.98),
        tiltRad: pose.tiltRad,
        visible: pose.visible,
        hoveredGameId: hit.hoveredGameId,
        hoveredTarget: hit.hoveredTarget,
      });
      syncPointersView();
      hudDirty = true;

      if (changedHover && (hit.hoveredGameId || hit.hoveredTarget)) {
        audio.playUiHover();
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
        });
        return;
      }
      if (hudState.activeGameId === 'golf') {
        golfGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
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
      if (hudState.activeGameId === 'shuffleboard') {
        shuffleboardGame.applyInput({
          type: 'AIM_UPDATE',
          aimAngleRad: pose.aimYaw,
          powerPreview: pose.swingProgress,
        });
        return;
      }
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
        pushTurnStateToPeer(playerId, game.getSnapshot());
        hudDirty = true;
      } else if (msg.type === 'HUB_CLICK') {
        if (
          hudState.mode === 'game' &&
          hudState.activeGameId === 'basketball' &&
          basketballGame.getSnapshot().phase === 'pick_money_rack' &&
          isActiveController(playerId)
        ) {
          const racks = basketballScene.getRackScreenPositions();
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
        } else if (hovered && getMinigameById(hovered).playable) {
          target = hovered;
        } else if (voted && getMinigameById(voted).playable) {
          target = voted;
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
      } else if (msg.type === 'DART_RELEASE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'darts' || !isActiveController(playerId)) return;
        audio.unlock();
        dartsGame.applyInput({ type: 'DART_RELEASE', release: msg.release });
        hudDirty = true;
      } else if (msg.type === 'GOLF_PUTT') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'golf' || !isActiveController(playerId)) return;
        audio.unlock();
        golfGame.applyInput({ type: 'GOLF_PUTT', putt: msg.putt });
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
      } else if (msg.type === 'SHUFFLEBOARD_SLIDE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'shuffleboard' || !isActiveController(playerId)) return;
        audio.unlock();
        shuffleboardGame.applyInput({ type: 'SHUFFLEBOARD_SLIDE', slide: msg.slide });
        hudDirty = true;
      } else if (msg.type === 'BOWL_RELEASE') {
        if (hudState.mode !== 'game' || hudState.activeGameId !== 'bowling' || !isActiveController(playerId)) return;
        audio.unlock();
        game.applyInput({ type: 'BOWL_RELEASE', release: msg.release });
        hudDirty = true;
      } else if (msg.type === 'UI_ACTION') {
        const snap = game.getSnapshot();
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
          if (hudState.mode !== 'game' || !isActiveController(playerId)) return;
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
            golfGame.applyInput({
              type: 'AIM_UPDATE',
              aimAngleRad: golfGame.getSnapshot().holeDef.defaultAimRad,
              powerPreview: 0,
            });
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
          } else {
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
          }
        } else if (msg.action === 'TOGGLE_MUTE') {
          audio.unlock();
          hudState.muted = audio.toggleMute();
        } else if (msg.action === 'RESET_GAME') {
          const isOver = isActiveGameFinished();
          if (!isOver && !isActiveController(playerId)) return;
          audio.unlock();
          matchWinAwarded = false;
          const roster = buildRosterFromConnected(hudState.connectedPlayers);
          if (hudState.activeGameId === 'darts') {
            dartsGame.reset({ players: roster });
            hudState.dartsSnapshot = dartsGame.getSnapshot();
          } else if (hudState.activeGameId === 'golf') {
            golfGame.reset({ players: roster });
            hudState.golfSnapshot = golfGame.getSnapshot();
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
          } else {
            game.applyInput({ type: 'RESET_GAME', players: roster });
          }
          lastTurnBuzzPlayerId = '';
          lastTurnBroadcastKey = '';
        }
        hudDirty = true;
      }
    },
    onStatusChange: (status) => {
      hudState.signalingStatus = status;
      hudDirty = true;
    },
  });

  transport.connect(signalingUrl);

  const performKeyboardThrow = (powerNorm: number) => {
    audio.unlock();
    if (hudState.mode !== 'game') return;
    if (hudState.activeGameId === 'darts') {
      const ds = dartsGame.getSnapshot();
      if (ds.phase !== 'aiming') return;
      const release: DartReleasePayload = {
        aimX: ds.aimX,
        aimY: ds.aimY,
        power: 0.74,
        stability: 0.95,
        source: 'keyboard',
        clientTimestampMs: performance.now(),
      };
      dartsGame.applyInput({ type: 'DART_RELEASE', release });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'golf') {
      const gs = golfGame.getSnapshot();
      if (gs.phase !== 'aiming') return;
      const putt: GolfPuttPayload = {
        aimAngleRad: gs.aimAngleRad,
        power: clamp(powerNorm, 0.25, 1),
        source: 'keyboard',
        clientTimestampMs: performance.now(),
      };
      golfGame.applyInput({ type: 'GOLF_PUTT', putt });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'archery') {
      const as = archeryGame.getSnapshot();
      if (as.phase !== 'aiming') return;
      const release: ArcheryReleasePayload = {
        aimX: as.aimX,
        aimY: as.aimY,
        drawPower: clamp(powerNorm, 0.55, 1),
        stability: 1,
        source: 'keyboard',
        clientTimestampMs: performance.now(),
      };
      archeryGame.applyInput({ type: 'ARCHERY_RELEASE', release });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'basketball') {
      const bs = basketballGame.getSnapshot();
      if (bs.phase === 'pick_money_rack') {
        basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: bs.hoveredRackIndex ?? 4 });
        hudDirty = true;
        return;
      }
      if (bs.phase !== 'ready' && bs.phase !== 'grabbing' && bs.phase !== 'holding') return;
      const shot: BasketballShotPayload = {
        aimAngleRad: bs.aimAngleRad,
        power: clamp(powerNorm, 0.45, 0.98),
        arc: 0.7,
        source: 'keyboard',
        clientTimestampMs: performance.now(),
      };
      basketballGame.applyInput({ type: 'BASKETBALL_SHOT', shot });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'chambara') {
      const cs = chambaraGame.getSnapshot();
      if (cs.phase === 'bracket_intro' || cs.phase === 'bracket_between') {
        chambaraGame.applyInput({ type: 'ADVANCE_BRACKET' });
        hudDirty = true;
        return;
      }
      if (cs.phase !== 'fighting') return;
      chambaraGame.applyInput({
        type: 'CHAMBARA_ACTION',
        playerId: cs.fighters[0].playerId,
        action: {
          kind: 'slash',
          slashDir: 'down',
          power: clamp(powerNorm, 0.65, 1.0),
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'baseball') {
      baseballGame.applyInput({
        type: 'BASEBALL_SWING',
        swing: { power: 0.92, elevation: 0.2, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'curling') {
      const curs = curlingGame.getSnapshot();
      if (curs.phase === 'sliding') {
        curlingGame.applyInput({ type: 'CURLING_SWEEP', intensity: 0.95 });
        hudDirty = true;
        return;
      }
      if (curs.phase !== 'aiming') return;
      curlingGame.applyInput({
        type: 'CURLING_THROW',
        throwPayload: {
          aimAngleRad: curs.aimAngleRad,
          power: clamp(powerNorm, 0.3, 1),
          curlSpin: curs.curlSpin,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'frisbee') {
      const fs = frisbeeGame.getSnapshot();
      if (fs.phase !== 'aiming') return;
      frisbeeGame.applyInput({
        type: 'FRISBEE_THROW',
        throwPayload: {
          aimAngleRad: fs.aimAngleRad,
          power: clamp(powerNorm, 0.35, 1),
          tiltRad: fs.tiltRad,
          source: 'keyboard',
          clientTimestampMs: performance.now(),
        },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'boxing') {
      const bx = boxingGame.getSnapshot();
      if (bx.phase !== 'fighting') return;
      boxingGame.applyInput({
        type: 'BOXING_ACTION',
        playerId: bx.boxers[0].playerId,
        action: { kind: 'uppercut', power: 0.92, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'pingpong') {
      const pp = pingpongGame.getSnapshot();
      pingpongGame.applyInput({
        type: 'PINGPONG_STROKE',
        playerId: pp.players[0].playerId,
        stroke: { aimX: 0.2, power: 0.85, spin: 0.25, source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
      return;
    }
    if (hudState.activeGameId === 'shuffleboard') {
      const ss = shuffleboardGame.getSnapshot();
      if (ss.phase !== 'aiming') return;
      shuffleboardGame.applyInput({
        type: 'SHUFFLEBOARD_SLIDE',
        slide: { aimAngleRad: ss.aimAngleRad, power: clamp(powerNorm, 0.3, 1), source: 'keyboard', clientTimestampMs: performance.now() },
      });
      hudDirty = true;
      return;
    }
    const snap = game.getSnapshot();
    if (snap.phase !== 'aiming') return;
    const speedMps = clamp(4.6 + powerNorm * 6.2, 4.6, 10.8);
    const release: BowlReleasePayload = {
      speedMps,
      aimAngleRad: snap.aim.aimAngleRad,
      lateralOffsetM: snap.aim.lateralOffsetM,
      spinRpm: snap.aim.spinRpm,
      loft: 0,
      source: 'keyboard',
      clientTimestampMs: performance.now(),
    };
    game.applyInput({ type: 'BOWL_RELEASE', release });
    hudDirty = true;
  };

  const actions = {
    onEnterHub: () => enterHub(),
    onReturnToHub: () => abandonToHub(),
    onStartFromBriefing: () => startActiveGame(),
    onQuickSoloBowling: () => launchGame('bowling'),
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
    onToggleTelemetry: () => {
      hudState.showTelemetry = !hudState.showTelemetry;
      hudDirty = true;
    },
    onResetGame: () => {
      audio.unlock();
      matchWinAwarded = false;
      const roster = buildRosterFromConnected(hudState.connectedPlayers);
      if (hudState.activeGameId === 'darts') {
        dartsGame.reset({ players: roster });
        hudState.dartsSnapshot = dartsGame.getSnapshot();
      } else if (hudState.activeGameId === 'golf') {
        golfGame.reset({ players: roster });
        hudState.golfSnapshot = golfGame.getSnapshot();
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
      } else {
        game.applyInput({ type: 'RESET_GAME', players: roster });
      }
      lastTurnBuzzPlayerId = '';
      lastTurnBroadcastKey = '';
      hudDirty = true;
    },
    onStartNewMatch: () => launchGame('bowling'),
    onQuickThrow: () => performKeyboardThrow(0.78),
    onAdvanceChambaraBracket: () => {
      audio.unlock();
      chambaraGame.applyInput({ type: 'ADVANCE_BRACKET' });
      hudDirty = true;
    },
    onSelectBasketballMoneyRack: (rackIndex: number) => {
      audio.unlock();
      basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex });
      hudDirty = true;
    },
  };

  // Keyboard debug controls (Bowling only)
  const keysDown = new Set<string>();
  window.addEventListener('keydown', (ev) => {
    audio.unlock();
    const code = ev.code;
    keysDown.add(code);

    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'chambara') {
      const cs = chambaraGame.getSnapshot();
      const pid = cs.fighters[0].playerId;
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        chambaraGame.applyInput({
          type: 'CHAMBARA_ACTION',
          playerId: pid,
          action: { kind: 'guard', guardAngle: code === 'ShiftLeft' ? 'horizontal' : 'vertical', source: 'keyboard', clientTimestampMs: performance.now() },
        });
      } else if (!ev.repeat && (code === 'KeyA' || code === 'KeyD' || code === 'KeyW')) {
        chambaraGame.applyInput({
          type: 'CHAMBARA_ACTION',
          playerId: pid,
          action: {
            kind: 'slash',
            slashDir: code === 'KeyA' ? 'left' : code === 'KeyD' ? 'right' : 'thrust',
            power: 0.85,
            source: 'keyboard',
            clientTimestampMs: performance.now(),
          },
        });
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'boxing') {
      const bx = boxingGame.getSnapshot();
      const pid = bx.boxers[0].playerId;
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        boxingGame.applyInput({ type: 'BOXING_ACTION', playerId: pid, action: { kind: 'guard', guardActive: true, source: 'keyboard', clientTimestampMs: performance.now() } });
      } else if (!ev.repeat && (code === 'KeyA' || code === 'KeyD' || code === 'KeyW' || code === 'KeyS')) {
        boxingGame.applyInput({
          type: 'BOXING_ACTION',
          playerId: pid,
          action: {
            kind: code === 'KeyA' ? 'jab_left' : code === 'KeyD' ? 'hook_right' : code === 'KeyW' ? 'dodge_left' : 'dodge_right',
            power: 0.88,
            source: 'keyboard',
            clientTimestampMs: performance.now(),
          },
        });
      }
    }

    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'pingpong') {
      if (!ev.repeat && (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyD' || code === 'ArrowRight')) {
        const pp = pingpongGame.getSnapshot();
        const aimX = code === 'KeyA' || code === 'ArrowLeft' ? -0.65 : 0.65;
        pingpongGame.applyInput({
          type: 'PINGPONG_STROKE',
          playerId: pp.players[0].playerId,
          stroke: { aimX, power: 0.86, spin: aimX * 0.45, source: 'keyboard', clientTimestampMs: performance.now() },
        });
        hudDirty = true;
      }
    }

    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'basketball') {
      const bs = basketballGame.getSnapshot();
      if (!ev.repeat && bs.phase === 'pick_money_rack' && code.startsWith('Digit')) {
        const num = Number(code.slice(5));
        if (num >= 1 && num <= 5) {
          basketballGame.applyInput({ type: 'SELECT_MONEY_RACK', rackIndex: num - 1 });
          hudDirty = true;
          return;
        }
      }
      if (!ev.repeat && code === 'Space' && bs.phase === 'ready') {
        basketballGame.applyInput({ type: 'GRAB_BALL' });
        hudDirty = true;
      }
    }

    if (code === 'Space' && !spaceCharging && hudState.mode === 'game' && !hudState.qrModalOpen) {
      ev.preventDefault();
      spaceCharging = true;
      spaceChargeStart = performance.now();
    } else if (code === 'KeyR' && hudState.mode === 'game') {
      actions.onResetGame();
    } else if (code === 'KeyM') {
      actions.onToggleMute();
    } else if (code === 'KeyF') {
      actions.onToggleTelemetry();
    } else if (code === 'Escape' && hudState.qrModalOpen) {
      actions.onCloseQrModal();
    }
  });

  window.addEventListener('keyup', (ev) => {
    keysDown.delete(ev.code);
    if (
      hudState.mode === 'game' &&
      hudState.activeGameId === 'chambara' &&
      (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight')
    ) {
      const cs = chambaraGame.getSnapshot();
      chambaraGame.applyInput({
        type: 'CHAMBARA_ACTION',
        playerId: cs.fighters[0].playerId,
        action: { kind: 'guard', guardAngle: 'none', source: 'keyboard', clientTimestampMs: performance.now() },
      });
    }
    if (
      hudState.mode === 'game' &&
      hudState.activeGameId === 'boxing' &&
      (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight')
    ) {
      const bx = boxingGame.getSnapshot();
      boxingGame.applyInput({
        type: 'BOXING_ACTION',
        playerId: bx.boxers[0].playerId,
        action: { kind: 'guard', guardActive: false, source: 'keyboard', clientTimestampMs: performance.now() },
      });
    }
    if (ev.code === 'Space' && spaceCharging) {
      ev.preventDefault();
      spaceCharging = false;
      const pwr = hudState.keyboardPower || 0.72;
      hudState.keyboardPower = 0;
      performKeyboardThrow(pwr);
      hudDirty = true;
    }
  });

  // Mouse debug controls on the 3D Bowling canvas
  let mouseDragging = false;
  let mouseStartX = 0;
  let mouseStartY = 0;
  let mouseStartT = 0;

  canvasRoot.addEventListener('pointerdown', (ev) => {
    if (hudState.mode !== 'game' || hudState.activeGameId !== 'bowling' || hudState.qrModalOpen || ev.button !== 0) return;
    audio.unlock();
    const snap = game.getSnapshot();
    if (snap.phase !== 'aiming') return;
    mouseDragging = true;
    mouseStartX = ev.clientX;
    mouseStartY = ev.clientY;
    mouseStartT = performance.now();
  });

  window.addEventListener('pointermove', (ev) => {
    if (!mouseDragging || hudState.mode !== 'game' || hudState.activeGameId !== 'bowling' || hudState.qrModalOpen) return;
    const snap = game.getSnapshot();
    if (snap.phase !== 'aiming') return;
    const dx = ev.clientX - mouseStartX;
    const dy = mouseStartY - ev.clientY;
    const power = clamp(dy / 240, 0, 1);
    hudState.keyboardPower = power;
    game.applyInput({
      type: 'AIM_UPDATE',
      lateralOffsetM: snap.aim.lateralOffsetM,
      aimAngleRad: clamp((dx / 380) * 0.24, -0.24, 0.24),
      spinRpm: snap.aim.spinRpm,
      swingProgress: power,
    });
    hudDirty = true;
  });

  window.addEventListener('pointerup', (ev) => {
    if (!mouseDragging) return;
    mouseDragging = false;
    const dy = mouseStartY - ev.clientY;
    const elapsedSec = Math.max(0.1, (performance.now() - mouseStartT) / 1000);
    hudState.keyboardPower = 0;
    if (hudState.mode === 'game' && hudState.activeGameId === 'bowling' && !hudState.qrModalOpen && dy > 45) {
      const power = clamp(dy / Math.max(220, elapsedSec * 600), 0.2, 1);
      performKeyboardThrow(power);
    }
    hudDirty = true;
  });

  canvasRoot.addEventListener(
    'wheel',
    (ev) => {
      if (hudState.mode !== 'game' || hudState.activeGameId !== 'bowling' || hudState.qrModalOpen) return;
      const snap = game.getSnapshot();
      if (snap.phase !== 'aiming') return;
      ev.preventDefault();
      game.applyInput({
        type: 'AIM_UPDATE',
        lateralOffsetM: snap.aim.lateralOffsetM,
        aimAngleRad: snap.aim.aimAngleRad,
        spinRpm: snap.aim.spinRpm - Math.sign(ev.deltaY) * 35,
        swingProgress: snap.aim.swingProgress,
      });
      hudDirty = true;
    },
    { passive: false },
  );

  // Main 60fps Host loop
  let prevTime = performance.now();
  let hudRefreshAccum = 0;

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

    // 2. Continuous keyboard aim adjustments
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'darts') {
      const ds = dartsGame.getSnapshot();
      if (ds.phase === 'aiming') {
        let dx = 0;
        let dy = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) dx -= 0.35 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) dx += 0.35 * dt;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) dy += 0.35 * dt;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) dy -= 0.35 * dt;
        if (dx !== 0 || dy !== 0) {
          dartsGame.applyInput({ type: 'AIM_UPDATE', aimX: ds.aimX + dx, aimY: ds.aimY + dy });
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'golf') {
      const gs = golfGame.getSnapshot();
      if (gs.phase === 'aiming') {
        let da = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) da += 1.05 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) da -= 1.05 * dt;
        if (da !== 0) {
          golfGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: gs.aimAngleRad + da,
            powerPreview: hudState.keyboardPower,
          });
        }
        if (spaceCharging) {
          const elapsed = (now - spaceChargeStart) / 1000;
          const wave = 1 - Math.abs(((elapsed * 1.1) % 2) - 1);
          hudState.keyboardPower = clamp(0.18 + wave * 0.82, 0.18, 1);
          golfGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: gs.aimAngleRad + da,
            powerPreview: hudState.keyboardPower,
          });
          hudDirty = true;
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'archery') {
      const as = archeryGame.getSnapshot();
      if (as.phase === 'aiming') {
        let dx = 0;
        let dy = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) dx -= 0.72 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) dx += 0.72 * dt;
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) dy += 0.72 * dt;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) dy -= 0.72 * dt;
        if (dx !== 0 || dy !== 0 || spaceCharging) {
          if (spaceCharging) {
            hudState.keyboardPower = clamp((now - spaceChargeStart) / 950, 0.15, 1);
          }
          archeryGame.applyInput({
            type: 'AIM_UPDATE',
            aimX: as.aimX + dx,
            aimY: as.aimY + dy,
            drawPreview: hudState.keyboardPower,
          });
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'basketball') {
      const bs = basketballGame.getSnapshot();
      if (bs.phase === 'ready' || bs.phase === 'grabbing' || bs.phase === 'holding') {
        let da = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) da += 0.6 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) da -= 0.6 * dt;
        if (da !== 0 || spaceCharging) {
          if (spaceCharging) {
            const elapsed = (now - spaceChargeStart) / 1000;
            const wave = 1 - Math.abs(((elapsed * 1.1) % 2) - 1);
            hudState.keyboardPower = clamp(0.35 + wave * 0.6, 0.35, 0.95);
          }
          basketballGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: bs.aimAngleRad + da,
            powerPreview: hudState.keyboardPower,
          });
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'curling') {
      const curs = curlingGame.getSnapshot();
      if (curs.phase === 'aiming') {
        let da = 0;
        let dc = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) da -= 0.45 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) da += 0.45 * dt;
        if (keysDown.has('KeyZ')) dc -= 1.2 * dt;
        if (keysDown.has('KeyC')) dc += 1.2 * dt;
        if (da !== 0 || dc !== 0 || spaceCharging) {
          if (spaceCharging) {
            const elapsed = (now - spaceChargeStart) / 1000;
            const wave = 1 - Math.abs(((elapsed * 1.0) % 2) - 1);
            hudState.keyboardPower = clamp(0.3 + wave * 0.7, 0.3, 1);
          }
          curlingGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: curs.aimAngleRad + da,
            curlSpin: curs.curlSpin + dc,
            powerPreview: hudState.keyboardPower,
          });
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'frisbee') {
      const fs = frisbeeGame.getSnapshot();
      if (fs.phase === 'aiming') {
        let da = 0;
        let dtilt = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) da -= 0.7 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) da += 0.7 * dt;
        if (keysDown.has('KeyZ')) dtilt -= 0.8 * dt;
        if (keysDown.has('KeyC')) dtilt += 0.8 * dt;
        if (da !== 0 || dtilt !== 0 || spaceCharging) {
          if (spaceCharging) {
            const elapsed = (now - spaceChargeStart) / 1000;
            const wave = 1 - Math.abs(((elapsed * 1.1) % 2) - 1);
            hudState.keyboardPower = clamp(0.35 + wave * 0.65, 0.35, 1);
          }
          frisbeeGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: fs.aimAngleRad + da,
            tiltRad: fs.tiltRad + dtilt,
            powerPreview: hudState.keyboardPower,
          });
        }
      }
    }
    if (hudState.mode === 'game' && !hudState.qrModalOpen && hudState.activeGameId === 'shuffleboard') {
      const ss = shuffleboardGame.getSnapshot();
      if (ss.phase === 'aiming') {
        let da = 0;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) da -= 0.45 * dt;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) da += 0.45 * dt;
        if (da !== 0 || spaceCharging) {
          if (spaceCharging) {
            const elapsed = (now - spaceChargeStart) / 1000;
            const wave = 1 - Math.abs(((elapsed * 1.05) % 2) - 1);
            hudState.keyboardPower = clamp(0.3 + wave * 0.7, 0.3, 1);
          }
          shuffleboardGame.applyInput({
            type: 'AIM_UPDATE',
            aimAngleRad: ss.aimAngleRad + da,
            powerPreview: hudState.keyboardPower,
          });
          hudDirty = true;
        }
      }
    }
    const currentSnap = game.getSnapshot();
    if (
      hudState.mode === 'game' &&
      hudState.activeGameId === 'bowling' &&
      !hudState.qrModalOpen &&
      currentSnap.phase === 'aiming'
    ) {
      let latDelta = 0;
      let aimDelta = 0;
      let spinDelta = 0;
      if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) latDelta -= 0.45 * dt;
      if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) latDelta += 0.45 * dt;
      if (keysDown.has('KeyQ')) aimDelta -= 0.35 * dt;
      if (keysDown.has('KeyE')) aimDelta += 0.35 * dt;
      if (keysDown.has('KeyZ')) spinDelta -= 320 * dt;
      if (keysDown.has('KeyC')) spinDelta += 320 * dt;

      if (latDelta !== 0 || aimDelta !== 0 || spinDelta !== 0) {
        game.applyInput({
          type: 'AIM_UPDATE',
          lateralOffsetM: currentSnap.aim.lateralOffsetM + latDelta,
          aimAngleRad: currentSnap.aim.aimAngleRad + aimDelta,
          spinRpm: currentSnap.aim.spinRpm + spinDelta,
          swingProgress: hudState.keyboardPower,
        });
        hudDirty = true;
      }

      if (spaceCharging) {
        const elapsed = (now - spaceChargeStart) / 1000;
        const wave = 1 - Math.abs(((elapsed * 1.15) % 2) - 1);
        hudState.keyboardPower = clamp(0.15 + wave * 0.85, 0.15, 1);
        game.applyInput({
          type: 'AIM_UPDATE',
          lateralOffsetM: currentSnap.aim.lateralOffsetM,
          aimAngleRad: currentSnap.aim.aimAngleRad,
          spinRpm: currentSnap.aim.spinRpm,
          swingProgress: hudState.keyboardPower,
        });
        hudDirty = true;
      }
    }

    // 3. Step authoritative physics & game rules (render the active/briefing sport's 3D scene!)
    const activeSceneSport =
      hudState.mode === 'briefing' ? hudState.briefingGameId : hudState.activeGameId;
    if (activeSceneSport === 'darts' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
          const isTriple = ev.hit.ring === 'triple';
          audio.playDartThud(isBull, isTriple);
          dartsScene.triggerHitReaction(isBull || isTriple || ev.callout === '180!', ev.hit.ring === 'miss');
          if (isBull || isTriple) sendHapticToActive('strike');
          else if (ev.hit.ring === 'miss') sendHapticToActive('gutter');
          else sendHapticToActive('pin_hit');
        } else if (ev.type === 'GAME_OVER') {
          awardDartsWins(dSnap);
        }
      }
      dartsScene.update(dSnap, dt);
      broadcastActiveTurnState();
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = dartsScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'golf' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = golfScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'archery' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = archeryScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'basketball' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      if (bSnap.phase === 'pick_money_rack') {
        hudState.basketballRackScreenPositions = basketballScene.getRackScreenPositions();
      }
      broadcastActiveTurnState();
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= (bSnap.phase === 'pick_money_rack' ? 0.08 : 0.25)) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = basketballScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'chambara' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = chambaraScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'baseball' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = baseballScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'curling' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = curlingScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'frisbee' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = frisbeeScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'boxing' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      if (hudState.mode === 'game') {
        boxingGame.step(dt);
      }
      const bxSnap = boxingGame.getSnapshot();
      hudState.boxingSnapshot = bxSnap;
      for (const ev of boxingGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PUNCH_SWING') {
          audio.playSwordWhoosh();
        } else if (ev.type === 'PUNCH_HIT') {
          audio.playPunchImpact(!ev.blocked && (ev.isCounter || ev.damage >= 16));
          if (!ev.blocked) boxingScene.triggerPunchSparks(ev.defenderIndex, ev.isCounter || ev.damage >= 16);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.isCounter ? 'strike' : 'pin_hit' });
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = boxingScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'pingpong' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
      if (hudState.mode === 'game') {
        pingpongGame.step(dt);
      }
      const ppSnap = pingpongGame.getSnapshot();
      hudState.pingpongSnapshot = ppSnap;
      for (const ev of pingpongGame.drainEvents()) {
        hudDirty = true;
        if (ev.type === 'PADDLE_HIT') {
          audio.playPingPongPop(false);
          transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern: ev.isSmash ? 'strike' : 'pin_hit' });
        } else if (ev.type === 'TABLE_BOUNCE') {
          audio.playPingPongPop(true);
        } else if (ev.type === 'POINT_AWARDED') {
          audio.playSpare();
          pingpongScene.triggerCheer();
        } else if (ev.type === 'GAME_OVER') {
          awardPingPongWins(ppSnap);
        }
      }
      pingpongScene.update(ppSnap, dt);
      broadcastActiveTurnState();
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = pingpongScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

    if (activeSceneSport === 'shuffleboard' && (hudState.mode === 'game' || hudState.mode === 'briefing')) {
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
      hudRefreshAccum += dt;
      if (hudDirty || hudRefreshAccum >= 0.25) {
        hudRefreshAccum = 0;
        hudDirty = false;
        hudState.telemetry = shuffleboardScene.getTelemetry();
        render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
      }
      requestAnimationFrame(tick);
      return;
    }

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
        scene.triggerRollReaction(ev.result);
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
    scene.update(snap, dt);
    broadcastTurnState(snap);

    hudRefreshAccum += dt;
    if (hudDirty || hudRefreshAccum >= 0.25) {
      hudRefreshAccum = 0;
      hudDirty = false;
      hudState.telemetry = scene.getRenderTelemetry();
      render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
    }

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
    getTelemetry: () =>
      hudState.activeGameId === 'darts'
        ? dartsScene.getTelemetry()
        : hudState.activeGameId === 'golf'
          ? golfScene.getTelemetry()
          : hudState.activeGameId === 'archery'
            ? archeryScene.getTelemetry()
            : hudState.activeGameId === 'basketball'
              ? basketballScene.getTelemetry()
              : hudState.activeGameId === 'chambara'
                ? chambaraScene.getTelemetry()
                : hudState.activeGameId === 'baseball'
                  ? baseballScene.getTelemetry()
                  : hudState.activeGameId === 'curling'
                    ? curlingScene.getTelemetry()
                    : hudState.activeGameId === 'frisbee'
                      ? frisbeeScene.getTelemetry()
                      : hudState.activeGameId === 'boxing'
                        ? boxingScene.getTelemetry()
                        : hudState.activeGameId === 'pingpong'
                          ? pingpongScene.getTelemetry()
                          : hudState.activeGameId === 'shuffleboard'
                            ? shuffleboardScene.getTelemetry()
                            : scene.getRenderTelemetry(),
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
    getGolfSnapshot: () => golfGame.getSnapshot(),
    loadGolfHole: (holeIndex: number) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'golf';
      hudState.qrModalOpen = false;
      golfGame.loadHole(holeIndex);
      hudState.golfSnapshot = golfGame.getSnapshot();
      hudDirty = true;
    },
    triggerGolfPutt: (putt?: Partial<GolfPuttPayload>) => {
      hudState.mode = 'game';
      hudState.activeGameId = 'golf';
      hudState.qrModalOpen = false;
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
    getDisplayedHeroCharacter: () => scene.getDisplayedHeroCharacter(),
    getLoadedCharacterGlbs: () => scene.getLoadedCharacterGlbs(),
    setShowcaseOverride: (
      opts: {
        characterId: 'pizza' | 'burger' | 'nigiri' | 'gyoza' | 'carrot' | 'hotdog' | 'broccoli' | 'onigiri';
        themeColor?: 'sky' | 'coral' | 'emerald' | 'amber' | 'violet' | 'tangerine' | 'mint' | 'magenta';
        reaction: CharacterReaction;
        reactionTime?: number;
        faceCamera?: boolean;
        showCrown?: boolean;
      } | null,
    ) => {
      scene.setShowcaseOverride(opts);
    },
    getRoomCode: () => hudState.roomCode,
    getControllerUrl: () => hudState.controllerUrl,
    getSnapshot: () => game.getSnapshot(),
    getConnectedPlayers: () => hudState.connectedPlayers,
    closeLobby: () => launchGame('bowling', true),
    triggerThrow: (release?: Partial<BowlReleasePayload>) => {
      hudState.mode = 'game';
      hudState.qrModalOpen = false;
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
    },
  };

  render(<App state={{ ...hudState }} actions={actions} />, hudRoot);
  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('[host] bootstrap error:', err);
});
