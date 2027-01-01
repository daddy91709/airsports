import { render } from 'preact';
import { HUB_COUNTDOWN_SECONDS } from '@airsports/game-core';
import {
  type CtrlMessage,
  type HapticPattern,
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  PROTOCOL_VERSION,
  clamp,
  getMinigameById,
  isValidMinigameId,
} from '@airsports/protocol';
import { AudioEngine } from './audio/AudioEngine.js';
import { PartyState } from './game/PartyState.js';
import { loadRecords, newRecord, saveRecords } from './game/records.js';
import {
  ACTION_OWNERS,
  createSportMatches,
  type MatchFx,
  maxPlayersOf,
  type RosterPlayer,
  type SportMatch,
} from './game/SportMatch.js';
import { PLACEHOLDER_PLAYER_ID } from './game/sports/shared.js';
import { HostTransport, type HostTransportCallbacks } from './network/HostTransport.js';
import { loadPartySession, savePartySession } from './network/partySession.js';
import { resolveControllerUrl, resolveSignalingUrl } from './network/partyUrls.js';
import { SportStage } from './scene/SportStage.js';
import { App } from './ui/App.js';
import type { HostHudActions, HostHudState } from './ui/hudState.js';
import { HUB_HAND_ATTR, PointerHands } from './ui/PointerHands.js';

/** Longest frame used by camera and animation smoothing, which must stay stable. */
const MAX_VISUAL_DT_SEC = 0.05;
/** Longest frame the game catches up with, e.g. after the tab was hidden. */
const MAX_FRAME_SEC = 0.25;
const MAX_FRAME_ERRORS = 60;
const TOTAL_HUB_PAGES = Math.max(1, Math.ceil(MINIGAME_CATALOG.length / HUB_CHANNELS_PER_PAGE));

type PointerPose = Parameters<NonNullable<HostTransportCallbacks['onPointerPose']>>[1];
type UiActionMessage = Extract<CtrlMessage, { type: 'UI_ACTION' }>;

const PLACEHOLDER: RosterPlayer = {
  playerId: PLACEHOLDER_PLAYER_ID,
  name: 'Player 1',
  accountId: null,
  characterId: 'pizza',
  themeColor: 'sky',
};

function initialHudState(gameId: MinigameId, controllerUrl: string): HostHudState {
  return {
    mode: 'lobby',
    activeGameId: gameId,
    snapshots: {},
    roomCode: '',
    controllerUrl,
    signalingStatus: 'connecting',
    replacedByOtherWindow: false,
    connectedPlayers: [],
    partyHostId: null,
    qrModalOpen: false,
    audioLevel: 'all',
    showTelemetry: false,
    telemetry: { drawCalls: 0, triangles: 0, fps: 60, cameraMode: 'aiming' },
    records: {},
    recordBroken: false,
    leaderboard: [],
    leaderPlayerId: null,
    pointers: [],
    pickerPositions: [],
    hubPage: 0,
    hubTotalPages: TOTAL_HUB_PAGES,
    hubVotes: {},
    hubVotedCount: 0,
    hubTotalVoters: 0,
    hubIsTie: false,
    hubCountdownSec: null,
    hubCountdownGameId: null,
    hubToast: null,
    briefingGameId: gameId,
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
}

/**
 * The TV host: which screen is on, who may do what, and the frame loop. Anything specific to one
 * sport belongs in its adapter (`game/sports/`), not here.
 */
export class HostApp {
  public readonly hud: HostHudState;
  public readonly party: PartyState;
  public readonly stage: SportStage;
  public readonly matches = createSportMatches();
  private readonly audio = new AudioEngine();
  private readonly pointers = new PointerHands();
  private readonly transport: HostTransport;
  private readonly signalingUrl = resolveSignalingUrl();
  private readonly savedParty = loadPartySession();

  private winsAwarded = false;
  private ownsParty = true;
  private hudDirty = true;
  private hudKey = '';
  private hudAgeSec = 0;
  private turnKey = '';
  private hubKey = '';
  private buzzedPlayerId: string | null = null;
  private toastTimer: number | undefined;

  private prevTime = 0;
  private frameErrors = 0;
  private lastFrameErrorLogMs = -Infinity;

  constructor(
    canvasRoot: HTMLElement,
    private readonly hudRoot: HTMLElement,
    initialGameId: MinigameId,
  ) {
    this.hud = {
      ...initialHudState(initialGameId, resolveControllerUrl('', this.signalingUrl)),
      audioLevel: this.audio.audioLevel,
      records: loadRecords(),
    };
    this.party = new PartyState(this.hud, this.savedParty?.wins ?? {}, (id) =>
      this.pointers.hoveredGame(id),
    );
    this.stage = new SportStage(canvasRoot, (scene) => {
      scene.setLeaderPlayerId(this.hud.leaderPlayerId);
      this.hudDirty = true;
    });
    this.transport = new HostTransport({
      onRoomCreated: (code) => {
        this.hud.roomCode = code;
        this.hud.controllerUrl = resolveControllerUrl(code, this.signalingUrl);
        this.hudDirty = true;
      },
      onPlayersChange: (players) => this.onPlayersChange(players),
      onPeerReady: (playerId) => this.syncPhone(playerId),
      onPointerPose: (playerId, pose) => this.onPointerPose(playerId, pose),
      onImuPose: (playerId, pose) => {
        if (this.hud.mode === 'game') this.match.applyPose(playerId, pose);
      },
      onCtrlMessage: (playerId, msg) => this.onCtrlMessage(playerId, msg),
      onStatusChange: (status) => {
        this.hud.signalingStatus = status;
        this.hudDirty = true;
      },
      onReplaced: () => {
        this.ownsParty = false;
        if (this.hud.mode !== 'lobby') this.enterHub();
        this.hud.replacedByOtherWindow = true;
        this.hudDirty = true;
      },
    });
  }

  /** @param autostart skips the lobby and opens the initial sport at once */
  public async start(autostart: boolean): Promise<void> {
    if (autostart) this.hud.mode = 'game';
    for (const match of Object.values(this.matches) as SportMatch[]) {
      if (!match.needsPhysics) await this.prepareMatch(match);
    }
    this.restoreParty(autostart);
    this.transport.connect(this.signalingUrl);
    this.persistParty();
    this.watchAudioGate();
    // Nothing is downloaded for the lobby; an autostarted sport is ready on the first frame
    if (autostart) await this.loadSport(this.hud.activeGameId);
    this.renderHud();
    this.prevTime = performance.now();
    requestAnimationFrame(this.tick);
  }

  /** The sport being played, or last played while in the hub. */
  private get match(): SportMatch {
    return this.matches[this.hud.activeGameId] as SportMatch;
  }

  // -------------------------------------------------------------- party persistence

  private restoreParty(autostart: boolean): void {
    const saved = this.savedParty;
    if (!saved) return;
    this.transport.restoreSession(saved.room);
    if (!saved.started || autostart) return;
    this.enterHub();
    if (saved.inMatch) this.showToast('Match interrupted: pick a game to play again');
  }

  private saveParty(): void {
    const room = this.transport.getSession();
    // A window that lost the party must not overwrite it with stale data
    if (!room || !this.ownsParty) return;
    savePartySession({
      room,
      wins: this.party.wins,
      started: this.hud.mode !== 'lobby',
      inMatch: this.hud.mode === 'game' && !this.match.isOver,
    });
  }

  private persistParty(): void {
    // `pagehide` covers reloads; the interval covers a browser that crashes or is killed
    window.setInterval(() => this.saveParty(), 15_000);
    window.addEventListener('pagehide', () => {
      this.saveParty();
      this.ownsParty = false;
      // Closing the links here lets phones notice at once instead of waiting for a timeout
      this.transport.dispose();
    });
    window.addEventListener('pageshow', (ev) => {
      if (ev.persisted) window.location.reload();
    });
  }

  /** Browsers stay silent until the first interaction with the page. */
  private watchAudioGate(): void {
    for (const event of ['pointerdown', 'keydown']) {
      window.addEventListener(event, () => this.audio.unlock(), { once: true });
    }
    document.addEventListener('visibilitychange', () => this.audio.setPaused(document.hidden));
  }

  // -------------------------------------------------------------- matches

  /** Only phones that are online right now enter a match. */
  private get roster(): RosterPlayer[] {
    const { online } = this.party;
    if (online.length === 0) return [PLACEHOLDER];
    return online.map(({ playerId, name, accountId, characterId, themeColor }) => ({
      playerId,
      name,
      accountId: accountId ?? null,
      characterId,
      themeColor,
    }));
  }

  private async prepareMatch(match: SportMatch): Promise<void> {
    if (match.isReady) return;
    try {
      await match.prepare(this.roster);
    } catch (err) {
      this.stage.noteFailure();
      console.error(`[host] failed to initialize ${match.id}:`, err);
      return;
    }
    this.syncSnapshot(match);
  }

  private async loadSport(sport: MinigameId): Promise<void> {
    await Promise.all([
      this.prepareMatch(this.matches[sport] as SportMatch),
      this.stage.load(sport),
    ]);
  }

  /** Retries a failed scene/physics download with backoff, then gives up and goes back to the Hub. */
  private loadSportWithBackoff(sport: MinigameId): void {
    if (this.stage.hasGivenUp) {
      this.enterHub();
      this.showToast(
        `${getMinigameById(sport).name} could not be loaded. Check the network and try again.`,
      );
    } else if (this.stage.mayRetryNow) {
      void this.loadSport(sport);
    }
  }

  private syncSnapshot(match: SportMatch): void {
    Object.assign(this.hud.snapshots, { [match.id]: match.getSnapshot() });
    this.hudDirty = true;
  }

  /** (Re)starts the active sport with everyone who is connected now. */
  private async resetMatch(): Promise<void> {
    const { match } = this;
    this.buzzedPlayerId = null;
    this.turnKey = '';
    if (!match.isReady) {
      await this.prepareMatch(match);
      if (!match.isReady || this.hud.mode !== 'game' || this.match !== match) return;
    }
    match.reset(this.roster);
    this.syncSnapshot(match);
    this.broadcastTurnState();
  }

  private beginMatch(): void {
    this.winsAwarded = false;
    this.hud.recordBroken = false;
    this.hudKey = '';
    this.party.clearMatchVotes();
    void this.resetMatch();
    this.match.onStart(this.audio);
    this.audio.playSportSoundtrack(this.match.id);
    this.broadcastHubState(true);
    this.hudDirty = true;
  }

  private resetActiveGame(): void {
    this.audio.unlock();
    this.beginMatch();
  }

  public startActiveGame(gameId: MinigameId = this.hud.briefingGameId): void {
    this.audio.unlock();
    this.audio.playGameLaunch();
    this.party.clearHubVotes();
    this.hud.qrModalOpen = false;
    this.hud.briefingGameId = gameId;
    this.hud.activeGameId = gameId;
    this.hud.mode = 'game';
    this.beginMatch();
    void this.loadSport(gameId);
    this.stage.resetFrameStats();
    this.hapticAll('connected');
  }

  private awardWins(): void {
    const { match } = this;
    if (this.winsAwarded || !match.isOver) return;
    this.winsAwarded = true;
    this.audio.playVictory();
    const winners = match.winners();
    if (winners) this.creditWins(match.id, winners);
    this.keepRecord(match);
  }

  private keepRecord(match: SportMatch): void {
    const { id } = match;
    const { records } = this.hud;
    const record = newRecord(id, match.recordEntries(), this.party.online, records[id]);
    if (!record) return;
    this.hud.records = { ...records, [id]: record };
    this.hud.recordBroken = true;
    saveRecords(this.hud.records);
    this.hudDirty = true;
  }

  public creditWins(sport: MinigameId, playerIds: readonly string[]): void {
    this.party.creditWins(sport, playerIds);
    this.showLeaderOnStage();
    this.broadcastHubState(true);
    this.hudDirty = true;
  }

  private showLeaderOnStage(): void {
    this.stage.activeScene?.setLeaderPlayerId(this.hud.leaderPlayerId);
  }

  // -------------------------------------------------------------- screens

  private showToast(message: string): void {
    this.hud.hubToast = message;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.hud.hubToast = null;
      this.hudDirty = true;
    }, 2400);
    this.hudDirty = true;
  }

  /** Explains on the TV why a sport cannot be played now. Returns whether it cannot. */
  private refuseSport({ id, emoji, name, playable }: MinigameSpec): boolean {
    if (!playable) {
      this.showToast(`${emoji} ${name} is coming soon! Pick any playable sport to play now.`);
      return true;
    }
    if (this.party.online.length > maxPlayersOf(id)) {
      this.showToast(`${emoji} ${name} supports up to ${maxPlayersOf(id)} players!`);
      return true;
    }
    return false;
  }

  public launchGame(gameId: MinigameId, skipBriefing = false): void {
    if (this.refuseSport(getMinigameById(gameId))) return;
    if (skipBriefing) {
      this.startActiveGame(gameId);
      return;
    }
    this.audio.unlock();
    this.audio.playUiVote();
    this.audio.playSoundtrack('hub');
    this.audio.prepareSportSoundtrack(gameId);
    this.hud.qrModalOpen = false;
    this.hud.briefingGameId = gameId;
    this.hud.mode = 'briefing';
    this.hudKey = '';
    this.party.clearHubVotes();
    this.party.clearMatchVotes();
    // Preload the 3D scene (and Rapier, if needed) while players read the briefing
    this.stage.resetFailures();
    void this.loadSport(gameId);
    this.publishVotes();
  }

  public enterHub(): void {
    this.audio.unlock();
    this.audio.updateRollSound(0, false, false);
    this.audio.playUiVote();
    this.audio.playSoundtrack('hub');
    this.stage.clear();
    this.stage.resetFailures();
    this.pointers.detach();
    this.pointers.invalidateLayout();
    this.pointers.syncPlayers(this.hud.connectedPlayers);
    this.hud.mode = 'hub';
    this.hud.qrModalOpen = false;
    this.winsAwarded = false;
    this.hudKey = '';
    this.party.refreshLeaderboard();
    this.party.clearHubVotes();
    this.party.clearMatchVotes();
    this.countHubVotes();
    this.syncPointerViews();
    this.publishVotes();
  }

  public abandonToHub(): void {
    const wasMidMatch = this.hud.mode === 'game' && !this.match.isOver;
    this.enterHub();
    if (wasMidMatch) this.showToast('Returned to Main Menu — match not counted.');
  }

  private flipHubPage(delta: -1 | 1): void {
    const next = clamp(this.hud.hubPage + delta, 0, TOTAL_HUB_PAGES - 1);
    if (next === this.hud.hubPage) return;
    this.hud.hubPage = next;
    this.pointers.invalidateLayout();
    this.audio.unlock();
    this.audio.playUiHover();
    this.publishVotes();
  }

  private countHubVotes(): void {
    if (this.party.countHubVotes()) this.audio.playCountdownTick(HUB_COUNTDOWN_SECONDS);
    this.hudDirty = true;
  }

  private castVote(playerId: string, gameId: MinigameId): void {
    if (this.refuseSport(getMinigameById(gameId))) {
      this.haptic(playerId, 'fumble');
      return;
    }
    const { hubVotes } = this.hud;
    this.audio.unlock();
    if (hubVotes[playerId] === gameId) {
      delete hubVotes[playerId];
      this.audio.playUiHover();
      this.haptic(playerId, 'hold');
    } else {
      hubVotes[playerId] = gameId;
      this.audio.playUiVote();
      this.haptic(playerId, 'calibrated');
    }
    this.countHubVotes();
    this.broadcastHubState(true);
  }

  /** Applies the outcome of the post-game vote. Returns whether it was decided. */
  private settlePostGameVote(): boolean {
    const { winner } = this.party.countPostGameVotes();
    if (!winner || !this.match.isOver) return false;
    this.applyPostGameChoice(winner);
    return true;
  }

  private applyPostGameChoice(choice: 'play_again' | 'main_menu'): void {
    if (choice === 'play_again') this.resetActiveGame();
    else this.enterHub();
  }

  private onPlayersChange(players: PlayerSummary[]): void {
    const { hud, party } = this;
    party.setPlayers(players);
    this.showLeaderOnStage();
    this.pointers.syncPlayers(players);
    this.syncPointerViews();
    this.hudDirty = true;
    this.turnKey = '';

    if (hud.mode === 'hub') this.countHubVotes();
    const { allReady } = party.countBriefingReady();
    const { shouldExit } = party.countExitVotes();
    if (hud.mode === 'briefing' && allReady) {
      this.startActiveGame();
      return;
    }
    if (hud.mode === 'game') {
      if (shouldExit) {
        this.abandonToHub();
        return;
      }
      this.syncMatchRoster(players);
      if (this.settlePostGameVote()) return;
    } else {
      party.countPostGameVotes();
    }
    this.broadcastTurnState();
    this.broadcastHubState(true);
  }

  /** Applies a roster change to the running match without disturbing a match in progress. */
  private syncMatchRoster(players: PlayerSummary[]): void {
    const { match } = this;
    if (!match.isReady) return;
    if (match.shouldRestartFor(players)) {
      void this.resetMatch();
      return;
    }
    match.updateProfiles(players);
    this.syncSnapshot(match);
  }

  // -------------------------------------------------------------- to the phones

  private haptic(playerId: string, pattern: HapticPattern): void {
    this.transport.sendCtrlToPeer(playerId, { type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
  }

  private hapticAll(pattern: HapticPattern): void {
    this.transport.broadcastCtrl({ type: 'HAPTIC', v: PROTOCOL_VERSION, pattern });
  }

  private readonly fx: MatchFx = {
    audio: this.audio,
    hapticActive: (pattern) => {
      const active = this.match.activePlayerId;
      if (this.party.isOnline(active)) this.haptic(active, pattern);
      else this.hapticAll(pattern);
    },
    hapticAll: (pattern) => this.hapticAll(pattern),
    hapticTo: (playerId, pattern) => this.haptic(playerId, pattern),
  };

  private broadcastHubState(force = false): void {
    const key = this.party.hubKey();
    if (!force && key === this.hubKey) return;
    this.hubKey = key;
    for (const id of this.party.onlineIds) {
      this.transport.sendCtrlToPeer(id, this.party.hubMessage(id));
    }
  }

  private publishVotes(): void {
    this.broadcastHubState(true);
    this.hudDirty = true;
  }

  private broadcastTurnState(): void {
    const { match } = this;
    if (!match.isReady) return;
    const inGame = this.hud.mode === 'game';
    const peers = this.hud.connectedPlayers.map((p) => `${p.playerId}:${p.connected}:${p.transport}`);
    const key = `${inGame}|${match.turnKey()}|${peers.join()}`;
    if (key === this.turnKey) return;
    this.turnKey = key;
    for (const id of this.party.onlineIds) {
      const msg = match.turnMessage(id, inGame);
      if (msg) this.transport.sendCtrlToPeer(id, msg);
    }
    const next = inGame ? match.playerToBuzz : null;
    if (next !== null && next !== this.buzzedPlayerId) {
      this.buzzedPlayerId = next;
      if (this.party.isOnline(next)) this.haptic(next, 'connected');
    }
  }

  /** Sends everything to a phone that has just (re)connected. */
  private syncPhone(playerId: string): void {
    this.transport.sendCtrlToPeer(playerId, this.party.hubMessage(playerId));
    this.turnKey = '';
    this.broadcastTurnState();
  }

  // -------------------------------------------------------------- from the phones

  private syncPointerViews(): void {
    this.hud.pointers = this.pointers.views(this.hud.connectedPlayers);
  }

  private onPointerPose(playerId: string, pose: PointerPose): void {
    const at = { ...pose, x: clamp(pose.x, 0.02, 0.98), y: clamp(pose.y, 0.02, 0.98) };
    if (this.hud.mode === 'game' && this.match.canPick(playerId)) {
      const { visibilityChanged } = this.pointers.move(playerId, at);
      const hovered = this.match.hoverAt(playerId, this.stage.activeScene, at.x, at.y);
      if (typeof hovered === 'number') this.audio.playUiHover();
      if (visibilityChanged || hovered !== undefined) this.hudDirty = true;
      return;
    }
    if (this.hud.mode !== 'hub') return;
    const target = this.pointers.hitTest(at.x, at.y);
    const { visibilityChanged, targetChanged } = this.pointers.move(playerId, at, target);
    if (visibilityChanged || targetChanged) {
      this.syncPointerViews();
      this.hudDirty = true;
    }
    if (targetChanged) {
      if (target.hoveredGameId || target.hoveredTarget) this.audio.playUiHover();
      this.broadcastHubState();
    }
  }

  private onCtrlMessage(playerId: string, msg: CtrlMessage): void {
    const { hud, party } = this;
    const isPostGame = hud.mode === 'game' && this.match.isOver;
    switch (msg.type) {
      case 'CALIBRATED':
        this.syncPhone(playerId);
        this.hudDirty = true;
        break;
      case 'HUB_CLICK':
        this.onPointerClick(playerId, msg.x, msg.y);
        break;
      case 'HUB_VOTE':
        if (hud.mode === 'hub' && isValidMinigameId(msg.gameId)) this.castVote(playerId, msg.gameId);
        break;
      case 'HUB_HOST_START':
        if (party.isHost(playerId)) this.launchGame(this.hostChoice(playerId, msg.gameId));
        break;
      case 'BRIEFING_READY':
        if (hud.mode !== 'briefing') break;
        hud.briefingReadyMap[playerId] = msg.ready;
        this.haptic(playerId, 'calibrated');
        if (party.countBriefingReady().allReady) this.startActiveGame();
        else this.publishVotes();
        break;
      case 'EXIT_VOTE':
        this.onExitVote(playerId, msg.vote);
        break;
      case 'POSTGAME_VOTE':
        if (!isPostGame) break;
        hud.postGameVotes[playerId] = msg.choice;
        this.haptic(playerId, 'hold');
        if (!this.settlePostGameVote()) this.publishVotes();
        break;
      case 'POSTGAME_HOST_OVERRIDE':
        if (!isPostGame || !party.isHost(playerId)) break;
        this.haptic(playerId, 'calibrated');
        this.applyPostGameChoice(msg.choice);
        break;
      case 'UI_ACTION':
        this.onUiAction(playerId, msg);
        this.hudDirty = true;
        break;
      default:
        this.onSportAction(playerId, msg);
    }
  }

  private onSportAction(playerId: string, msg: CtrlMessage): void {
    const sport = ACTION_OWNERS.get(msg.type);
    if (!sport) return;
    const inGame = this.hud.mode === 'game' && this.hud.activeGameId === sport;
    const isLeader = this.party.canLead(playerId);
    const result = this.matches[sport].applyAction(playerId, msg, { inGame, isLeader });
    if (!result) return;
    if (inGame) this.audio.unlock();
    if (result.haptic) this.haptic(playerId, result.haptic);
    this.hudDirty = true;
  }

  private onPointerClick(playerId: string, x: number, y: number): void {
    if (this.hud.mode === 'game' && this.match.canPick(playerId)) {
      if (!this.match.pickAt(playerId, this.stage.activeScene, x, y)) return;
      this.audio.unlock();
      this.haptic(playerId, 'calibrated');
      this.hudDirty = true;
      return;
    }
    if (this.hud.mode !== 'hub') return;
    const { hoveredGameId, hoveredTarget } = this.pointers.hitTest(x, y);
    if (hoveredTarget === 'prev-page' || hoveredTarget === 'next-page') {
      this.flipHubPage(hoveredTarget === 'prev-page' ? -1 : 1);
      this.haptic(playerId, 'hold');
    } else if (hoveredGameId) {
      this.castVote(playerId, hoveredGameId);
    }
  }

  /** Sport the party host means: the one asked for, else the one voted, else the one pointed at. */
  private hostChoice(playerId: string, asked: string | null | undefined): MinigameId {
    const candidates = [asked, this.hud.hubVotes[playerId], this.pointers.hoveredGame(playerId)];
    for (const id of candidates) {
      if (id && isValidMinigameId(id) && getMinigameById(id).playable) return id;
    }
    return 'bowling';
  }

  private onExitVote(playerId: string, vote: boolean): void {
    const { hud, party } = this;
    if (hud.mode !== 'game' && hud.mode !== 'briefing') return;
    if (party.isHost(playerId) && vote) {
      this.abandonToHub();
      return;
    }
    hud.exitVotes[playerId] = vote;
    this.haptic(playerId, 'hold');
    if (party.countExitVotes().shouldExit) this.abandonToHub();
    else this.publishVotes();
  }

  private onUiAction(playerId: string, { action, value }: UiActionMessage): void {
    const { hud, party, match } = this;
    const inGame = hud.mode === 'game';
    switch (action) {
      case 'OPEN_HUB':
        if (party.canLead(playerId)) this.enterHub();
        break;
      case 'START_FROM_BRIEFING':
        if (hud.mode === 'briefing' && party.isHost(playerId)) this.startActiveGame();
        break;
      case 'RETURN_TO_HUB':
        if (party.isHost(playerId) || match.isOver) this.abandonToHub();
        break;
      case 'HUB_PREV_PAGE':
        this.flipHubPage(-1);
        break;
      case 'HUB_NEXT_PAGE':
        this.flipHubPage(1);
        break;
      case 'NUDGE_LEFT':
      case 'NUDGE_RIGHT':
        if (inGame) {
          const position = Number.isFinite(value) ? value : undefined;
          match.nudge(playerId, action === 'NUDGE_LEFT' ? -1 : 1, position);
        }
        break;
      case 'RECALIBRATE':
        if (inGame) match.recalibrate(playerId);
        break;
      case 'START_GAME':
        this.onStartButton(playerId);
        break;
      case 'TOGGLE_MUTE':
        this.toggleMute();
        break;
      case 'RESET_GAME':
        if (inGame && (match.isOver || match.isController(playerId))) this.resetActiveGame();
        break;
    }
  }

  private onStartButton(playerId: string): void {
    const { hud, party, match } = this;
    const isHost = party.isHost(playerId);
    if (hud.mode === 'lobby') {
      this.enterHub();
    } else if (hud.mode === 'hub') {
      if (isHost) this.launchGame(hud.activeGameId);
    } else if (hud.mode === 'briefing') {
      if (isHost) this.startActiveGame();
    } else if (match.isBracketOnScreen) {
      if (party.canLead(playerId)) match.advanceBracket();
    } else {
      match.pressStart(playerId, party.canLead(playerId), this.audio);
    }
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.hud.audioLevel = this.audio.cycleLevel();
    this.hudDirty = true;
  }

  // -------------------------------------------------------------- mouse and touch on the TV

  private onMouse(act: () => void): () => void {
    return () => {
      this.audio.unlock();
      act();
      this.hudDirty = true;
    };
  }

  private get mousePlayerId(): string {
    const { partyHostId, connectedPlayers } = this.hud;
    return partyHostId ?? connectedPlayers[0]?.playerId ?? PLACEHOLDER_PLAYER_ID;
  }

  private readonly actions: HostHudActions = {
    onEnterHub: () => this.enterHub(),
    onReturnToHub: () => this.abandonToHub(),
    onStartFromBriefing: () => this.startActiveGame(),
    onOpenQrModal: this.onMouse(() => {
      this.hud.qrModalOpen = true;
    }),
    onCloseQrModal: this.onMouse(() => {
      this.hud.qrModalOpen = false;
    }),
    onHubPrevPage: () => this.flipHubPage(-1),
    onHubNextPage: () => this.flipHubPage(1),
    onHubSelectChannel: (spec) => {
      if (this.hud.partyHostId) this.castVote(this.hud.partyHostId, spec.id);
      else this.launchGame(spec.id);
    },
    onToggleMute: () => this.toggleMute(),
    onResetGame: () => this.resetActiveGame(),
    onAdvanceBracket: this.onMouse(() => this.match.advanceBracket()),
    onPickOption: (index) => {
      this.audio.unlock();
      this.match.pick(this.mousePlayerId, index);
      this.hudDirty = true;
    },
    onStartMatch: this.onMouse(() => {
      this.match.pressStart(this.mousePlayerId, true, this.audio);
    }),
  };

  // -------------------------------------------------------------- frame loop

  private renderHud(): void {
    this.hudDirty = false;
    const { mode, briefingGameId, activeGameId } = this.hud;
    const screen = {
      lobby: 'Party Lobby',
      hub: 'Party Hub',
      briefing: getMinigameById(briefingGameId).name,
      game: getMinigameById(activeGameId).name,
    }[mode];
    const title = `AirSports — ${screen}`;
    if (document.title !== title) document.title = title;
    render(<App state={{ ...this.hud }} actions={this.actions} />, this.hudRoot);
  }

  private runHubCountdown(elapsed: number): void {
    const { hud } = this;
    if (hud.hubCountdownSec === null || !hud.hubCountdownGameId) return;
    const shown = Math.ceil(hud.hubCountdownSec);
    hud.hubCountdownSec -= elapsed;
    if (hud.hubCountdownSec <= 0) {
      const gameId = hud.hubCountdownGameId;
      // Cleared first: a refused launch must not be retried on every frame
      this.party.clearHubVotes();
      this.countHubVotes();
      this.launchGame(gameId);
      return;
    }
    const left = Math.ceil(hud.hubCountdownSec);
    if (left === shown) return;
    this.audio.playCountdownTick(left);
    this.publishVotes();
  }

  private renderHub(dt: number): void {
    if (!this.hudDirty) {
      this.pointers.animate(HUB_HAND_ATTR, dt);
      return;
    }
    this.syncPointerViews();
    this.renderHud();
    this.pointers.invalidateLayout();
    if (this.pointers.refreshTargets()) {
      this.syncPointerViews();
      this.broadcastHubState();
    }
    this.pointers.attach(HUB_HAND_ATTR, dt);
  }

  /** Preact runs only when something visible in the HUD changed. */
  private renderGameHud(match: SportMatch, dt: number): void {
    const { hud, stage, pointers } = this;
    const scene = stage.activeScene!;
    hud.telemetry = scene.getTelemetry();
    const handAttr = match.pickerHandAttr;
    hud.pickerPositions = handAttr === null ? [] : match.pickerPositions(scene);
    const options = hud.pickerPositions.map((p) => `${Math.round(p.x * 200)},${Math.round(p.y * 200)}`);
    const key = `${hud.mode}|${match.hudKey()}|${options.join(';')}`;
    this.hudAgeSec += dt;
    const isStale = hud.showTelemetry && this.hudAgeSec >= 0.5;
    if (!this.hudDirty && !isStale && key === this.hudKey) {
      if (handAttr !== null) pointers.animate(handAttr, dt);
      return;
    }
    this.hudAgeSec = 0;
    this.hudKey = key;
    if (handAttr !== null) this.syncPointerViews();
    this.renderHud();
    if (handAttr !== null) pointers.attach(handAttr, dt);
  }

  private runSport(sport: MinigameId, inGame: boolean, dt: number, elapsed: number): void {
    const { hud, stage } = this;
    const match = this.matches[sport] as SportMatch;
    const scene = stage.sceneOf(sport);
    if (!scene || !match.isReady) {
      if (!stage.isLoading(sport) && !match.isPreparing) this.loadSportWithBackoff(sport);
      if (this.hudDirty) this.renderHud();
      return;
    }
    stage.recordFrame(elapsed);
    if (inGame) {
      if (match.playAbsentTurn(elapsed, this.party.onlineIds)) this.hudDirty = true;
      match.step(elapsed);
    }
    Object.assign(hud.snapshots, { [sport]: match.getSnapshot() });
    if (match.present(scene, dt, inGame, this.fx)) this.hudDirty = true;
    if (inGame) this.awardWins();
    this.broadcastTurnState();
    this.renderGameHud(match, dt);
  }

  /**
   * @param dt frame time for visuals, clamped so camera and animation smoothing stay stable
   * @param elapsed real frame time for game logic and timers
   */
  private runFrame(dt: number, elapsed: number): void {
    const { hud } = this;
    if (hud.mode === 'hub') this.runHubCountdown(elapsed);
    // Nothing 3D is loaded or drawn behind the opaque lobby and hub
    switch (hud.mode) {
      case 'lobby':
        if (this.hudDirty) this.renderHud();
        break;
      case 'hub':
        this.renderHub(dt);
        break;
      case 'briefing':
        this.runSport(hud.briefingGameId, false, dt, elapsed);
        break;
      case 'game':
        this.runSport(hud.activeGameId, true, dt, elapsed);
        break;
    }
  }

  /** An exception must not stop the loop: skip the frame, and leave the sport if it keeps failing. */
  private readonly tick = (now: number): void => {
    requestAnimationFrame(this.tick);
    const elapsed = clamp((now - this.prevTime) / 1000, 0.001, MAX_FRAME_SEC);
    this.prevTime = now;
    try {
      this.runFrame(Math.min(MAX_VISUAL_DT_SEC, elapsed), elapsed);
      this.frameErrors = 0;
    } catch (err) {
      this.frameErrors += 1;
      this.hudDirty = true;
      if (now - this.lastFrameErrorLogMs > 5000) {
        this.lastFrameErrorLogMs = now;
        console.error('[host] frame failed:', err);
      }
      const inSport = this.hud.mode === 'game' || this.hud.mode === 'briefing';
      if (this.frameErrors >= MAX_FRAME_ERRORS && inSport) {
        this.frameErrors = 0;
        this.enterHub();
        this.showToast('Something went wrong in this game. Pick another one or try again.');
      }
    }
  };
}
