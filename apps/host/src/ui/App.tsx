import type {
  AirHockeySnapshot,
  ArcherySnapshot,
  BaseballSnapshot,
  BasketballSnapshot,
  BowlingCallout,
  BowlingSnapshot,
  BoxingSnapshot,
  ChambaraSnapshot,
  ChefFlipSnapshot,
  ClayShootingSnapshot,
  CornholeSnapshot,
  CurlingSnapshot,
  DartsSnapshot,
  DogfightSnapshot,
  FrisbeeSnapshot,
  GolfSnapshot,
  JetSkiSnapshot,
  PingPongSnapshot,
  PlayerWinRecord,
  RaftingSnapshot,
  ShuffleboardSnapshot,
  SumoSnapshot,
  TennisSnapshot,
} from '@airsports/game-core';
import {
  type HostMode,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  type PostGameChoice,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcheryHud } from './ArcheryHud.js';
import { BaseballHud } from './BaseballHud.js';
import { ArcadeCallout, type CalloutTheme } from './ArcadeCallout.js';
import { BasketballHud, type BasketballRackScreenPos } from './BasketballHud.js';
import { BoxingHud } from './BoxingHud.js';
import { ChambaraHud } from './ChambaraHud.js';
import { CurlingHud } from './CurlingHud.js';
import { DartsHud } from './DartsHud.js';
import { FrisbeeHud } from './FrisbeeHud.js';
import { GameBriefing } from './GameBriefing.js';
import { GolfHud } from './GolfHud.js';
import { PingPongHud } from './PingPongHud.js';
import { ShuffleboardHud } from './ShuffleboardHud.js';
import { AirHockeyHud } from './AirHockeyHud.js';
import { ClayShootingHud } from './ClayShootingHud.js';
import { CornholeHud } from './CornholeHud.js';
import { DogfightHud } from './DogfightHud.js';
import { ChefFlipHud } from './ChefFlipHud.js';
import { RaftingHud } from './RaftingHud.js';
import { SumoHud } from './SumoHud.js';
import { JetSkiHud } from './JetSkiHud.js';
import { TennisHud, type TennisSlotScreenPos } from './TennisHud.js';
import { type HubPointerView, PartyHub } from './PartyHub.js';
import { PartyLobby } from './PartyLobby.js';

export interface HostHudState {
  mode: HostMode;
  activeGameId: MinigameId;
  snapshot: BowlingSnapshot | null;
  dartsSnapshot: DartsSnapshot | null;
  golfSnapshot: GolfSnapshot | null;
  archerySnapshot: ArcherySnapshot | null;
  basketballSnapshot: BasketballSnapshot | null;
  chambaraSnapshot: ChambaraSnapshot | null;
  baseballSnapshot: BaseballSnapshot | null;
  curlingSnapshot: CurlingSnapshot | null;
  frisbeeSnapshot: FrisbeeSnapshot | null;
  boxingSnapshot: BoxingSnapshot | null;
  pingpongSnapshot: PingPongSnapshot | null;
  shuffleboardSnapshot: ShuffleboardSnapshot | null;
  airhockeySnapshot: AirHockeySnapshot | null;
  tennisSnapshot: TennisSnapshot | null;
  clayshootingSnapshot: ClayShootingSnapshot | null;
  cornholeSnapshot: CornholeSnapshot | null;
  dogfightSnapshot: DogfightSnapshot | null;
  chefflipSnapshot: ChefFlipSnapshot | null;
  raftingSnapshot: RaftingSnapshot | null;
  sumoSnapshot: SumoSnapshot | null;
  jetskiSnapshot: JetSkiSnapshot | null;
  roomCode: string;
  controllerUrl: string;
  signalingStatus: 'connecting' | 'online' | 'offline';
  /** The party moved to another window of this browser. */
  replacedByOtherWindow: boolean;
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  qrModalOpen: boolean;
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  // Party Hub state
  hubPage: number;
  hubTotalPages: number;
  hubVotes: Record<string, MinigameId>;
  hubVotedCount: number;
  hubTotalVoters: number;
  hubIsTie: boolean;
  hubCountdownSec: number | null;
  hubCountdownGameId: MinigameId | null;
  hubToast: string | null;
  hubPointers: HubPointerView[];
  basketballRackScreenPositions: BasketballRackScreenPos[];
  tennisSlotScreenPositions: TennisSlotScreenPos[];
  leaderboard: PlayerWinRecord[];
  leaderPlayerId: string | null;
  // Pre-game briefing & vote-to-exit state
  briefingGameId: MinigameId;
  briefingReadyMap: Record<string, boolean>;
  briefingReadyCount: number;
  briefingTotalPlayers: number;
  exitVotes: Record<string, boolean>;
  exitVoteCount: number;
  exitVoteTotal: number;
  postGameVotes: Record<string, PostGameChoice>;
  postGamePlayAgainCount: number;
  postGameMainMenuCount: number;
  postGameTotalPlayers: number;
  postGameIsTie: boolean;
}

export interface HostHudActions {
  onEnterHub: () => void;
  onReturnToHub: () => void;
  onStartFromBriefing: () => void;
  onOpenQrModal: () => void;
  onCloseQrModal: () => void;
  onHubPrevPage: () => void;
  onHubNextPage: () => void;
  onHubSelectChannel: (spec: MinigameSpec) => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onStartNewMatch: () => void;
  onAdvanceChambaraBracket?: () => void;
  onAdvancePingPongBracket?: () => void;
  onAdvanceBoxingBracket?: () => void;
  onAdvanceAirHockeyBracket?: () => void;
  onAdvanceDogfightBracket?: () => void;
  onSelectBasketballMoneyRack?: (rackIndex: number) => void;
  onSelectTennisSlot?: (slotIndex: 0 | 1 | 2 | 3) => void;
  onStartTennisMatch?: () => void;
}

function getCalloutStyle(callout: BowlingCallout): { theme: CalloutTheme; sub?: string } {
  switch (callout) {
    case 'TURKEY!':
      return { theme: 'gold', sub: '3 STRIKES IN A ROW!' };
    case 'DOUBLE!':
      return { theme: 'gold', sub: 'BACK-TO-BACK STRIKES!' };
    case 'SPLIT SPARE!':
      return { theme: 'emerald', sub: 'INCREDIBLE CONVERSION!' };
    case 'SPARE!':
      return { theme: 'sky' };
    case 'SPLIT!':
      return { theme: 'rose', sub: 'TOUGH LEAVE!' };
    case 'GUTTER':
      return { theme: 'slate' };
    default:
      return { theme: 'sunset' };
  }
}

export function App(props: { state: HostHudState; actions: HostHudActions }) {
  const { state, actions } = props;

  if (state.replacedByOtherWindow) {
    return (
      <div class="pointer-events-auto fixed inset-0 flex flex-col items-center justify-center gap-6 bg-slate-950 text-center text-white">
        <h1 class="text-5xl font-black">Party open in another window</h1>
        <p class="text-xl text-slate-300">Your room {state.roomCode} and the scores moved there.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          class="rounded-2xl bg-sky-500 px-8 py-4 text-xl font-black"
        >
          Play here instead
        </button>
      </div>
    );
  }

  if (state.mode === 'lobby') {
    return (
      <PartyLobby
        roomCode={state.roomCode}
        controllerUrl={state.controllerUrl}
        signalingStatus={state.signalingStatus}
        connectedPlayers={state.connectedPlayers}
        partyHostId={state.partyHostId}
        muted={state.muted}
        onEnterHub={actions.onEnterHub}
        onToggleMute={actions.onToggleMute}
      />
    );
  }

  if (state.mode === 'hub') {
    return (
      <>
        <PartyHub
          roomCode={state.roomCode}
          connectedPlayers={state.connectedPlayers}
          partyHostId={state.partyHostId}
          page={state.hubPage}
          totalPages={state.hubTotalPages}
          votes={state.hubVotes}
          votedCount={state.hubVotedCount}
          totalVoters={state.hubTotalVoters}
          isTie={state.hubIsTie}
          countdownSec={state.hubCountdownSec}
          countdownGameId={state.hubCountdownGameId}
          toast={state.hubToast}
          pointers={state.hubPointers}
          leaderboard={state.leaderboard}
          leaderPlayerId={state.leaderPlayerId}
          muted={state.muted}
          showTelemetry={state.showTelemetry}
          fps={state.telemetry.fps}
          onPrevPage={actions.onHubPrevPage}
          onNextPage={actions.onHubNextPage}
          onSelectChannel={actions.onHubSelectChannel}
          onOpenQrModal={actions.onOpenQrModal}
          onToggleMute={actions.onToggleMute}
        />
        {state.qrModalOpen && (
          <PartyLobby
            roomCode={state.roomCode}
            controllerUrl={state.controllerUrl}
            signalingStatus={state.signalingStatus}
            connectedPlayers={state.connectedPlayers}
            partyHostId={state.partyHostId}
            muted={state.muted}
            isModalOverlay
            onEnterHub={actions.onCloseQrModal}
            onCloseModal={actions.onCloseQrModal}
            onToggleMute={actions.onToggleMute}
          />
        )}
      </>
    );
  }

  if (state.mode === 'briefing') {
    return (
      <GameBriefing
        gameId={state.briefingGameId}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        partyHostId={state.partyHostId}
        readyMap={state.briefingReadyMap}
        readyCount={state.briefingReadyCount}
        totalPlayers={state.briefingTotalPlayers}
        muted={state.muted}
        onStartMatch={actions.onStartFromBriefing}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
      />
    );
  }

  return (
    <>
      {renderActiveGameHud(state, actions)}
      <PostGameVoteBanner state={state} />
    </>
  );
}

function isCurrentGameFinished(state: HostHudState): boolean {
  switch (state.activeGameId) {
    case 'darts':
      return Boolean(state.dartsSnapshot?.isGameFinished);
    case 'golf':
      return Boolean(state.golfSnapshot?.isGameFinished);
    case 'archery':
      return Boolean(state.archerySnapshot?.isGameFinished);
    case 'basketball':
      return Boolean(state.basketballSnapshot?.isGameFinished);
    case 'chambara':
      return Boolean(state.chambaraSnapshot?.isGameFinished);
    case 'baseball':
      return Boolean(state.baseballSnapshot?.isGameFinished);
    case 'curling':
      return Boolean(state.curlingSnapshot?.isGameFinished);
    case 'frisbee':
      return Boolean(state.frisbeeSnapshot?.isGameFinished);
    case 'boxing':
      return Boolean(state.boxingSnapshot?.isGameFinished);
    case 'pingpong':
      return Boolean(state.pingpongSnapshot?.isGameFinished);
    case 'shuffleboard':
      return Boolean(state.shuffleboardSnapshot?.isGameFinished);
    case 'airhockey':
      return Boolean(state.airhockeySnapshot?.isGameFinished);
    case 'tennis':
      return Boolean(state.tennisSnapshot?.isGameFinished);
    case 'clayshooting':
      return Boolean(state.clayshootingSnapshot?.isGameFinished);
    case 'cornhole':
      return Boolean(state.cornholeSnapshot?.isGameFinished);
    case 'dogfight':
      return Boolean(state.dogfightSnapshot?.isGameFinished);
    case 'chefflip':
      return Boolean(state.chefflipSnapshot?.isGameFinished);
    case 'rafting':
      return Boolean(state.raftingSnapshot?.isGameFinished);
    case 'sumo':
      return Boolean(state.sumoSnapshot?.isGameFinished);
    case 'jetski':
      return Boolean(state.jetskiSnapshot?.isGameFinished);
    default:
      return Boolean(state.snapshot?.isGameFinished);
  }
}

function PostGameVoteBanner({ state }: { state: HostHudState }) {
  const total = state.postGameTotalPlayers;
  const playAgain = state.postGamePlayAgainCount;
  const mainMenu = state.postGameMainMenuCount;
  const voted = playAgain + mainMenu;
  if (state.mode !== 'game' || !isCurrentGameFinished(state)) return null;
  if (voted === 0 && total <= 1) return null;

  return (
    <div class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex items-center gap-3 px-4 py-2 rounded-full bg-slate-950/90 border border-amber-300/60 shadow-2xl text-xs font-black tracking-wide">
      <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200">
        🔄 Play Again: {playAgain}
      </span>
      <span class="px-2.5 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/60 text-sky-200">
        🏠 Main Menu: {mainMenu}
      </span>
      <span class="text-slate-300">
        {voted}/{total} voted
      </span>
      <span class={state.postGameIsTie ? 'text-amber-300 animate-pulse' : 'text-amber-200/80'}>
        {state.postGameIsTie ? '⚖️ Tie — Host decides!' : '👑 Host can override'}
      </span>
    </div>
  );
}

function renderActiveGameHud(state: HostHudState, actions: HostHudActions) {
  if (state.activeGameId === 'cornhole' && state.cornholeSnapshot) {
    return (
      <CornholeHud
        snapshot={state.cornholeSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'dogfight' && state.dogfightSnapshot) {
    return (
      <DogfightHud
        snapshot={state.dogfightSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
        onAdvanceBracket={actions.onAdvanceDogfightBracket}
      />
    );
  }
  if (state.activeGameId === 'chefflip' && state.chefflipSnapshot) {
    return (
      <ChefFlipHud
        snapshot={state.chefflipSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'rafting' && state.raftingSnapshot) {
    return (
      <RaftingHud
        snapshot={state.raftingSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'sumo' && state.sumoSnapshot) {
    return (
      <SumoHud
        snapshot={state.sumoSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'jetski' && state.jetskiSnapshot) {
    return (
      <JetSkiHud
        snapshot={state.jetskiSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'clayshooting' && state.clayshootingSnapshot) {
    return (
      <ClayShootingHud
        snapshot={state.clayshootingSnapshot}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }
  if (state.activeGameId === 'airhockey' && state.airhockeySnapshot) {
    return (
      <AirHockeyHud
        snapshot={state.airhockeySnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
        onAdvanceBracket={actions.onAdvanceAirHockeyBracket}
      />
    );
  }

  if (state.activeGameId === 'tennis' && state.tennisSnapshot) {
    return (
      <TennisHud
        snapshot={state.tennisSnapshot}
        connectedPlayers={state.connectedPlayers}
        partyHostId={state.partyHostId}
        leaderPlayerId={state.leaderPlayerId}
        pointers={state.hubPointers}
        slotScreenPositions={state.tennisSlotScreenPositions}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onSelectSlot={(idx) => actions.onSelectTennisSlot?.(idx)}
        onStartMatch={() => actions.onStartTennisMatch?.()}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'shuffleboard' && state.shuffleboardSnapshot) {
    return (
      <ShuffleboardHud
        snapshot={state.shuffleboardSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'pingpong' && state.pingpongSnapshot) {
    return (
      <PingPongHud
        snapshot={state.pingpongSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
        onAdvanceBracket={actions.onAdvancePingPongBracket}
      />
    );
  }

  if (state.activeGameId === 'boxing' && state.boxingSnapshot) {
    return (
      <BoxingHud
        snapshot={state.boxingSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
        onAdvanceBracket={actions.onAdvanceBoxingBracket}
      />
    );
  }

  if (state.activeGameId === 'frisbee' && state.frisbeeSnapshot) {
    return (
      <FrisbeeHud
        snapshot={state.frisbeeSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'curling' && state.curlingSnapshot) {
    return (
      <CurlingHud
        snapshot={state.curlingSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'baseball' && state.baseballSnapshot) {
    return (
      <BaseballHud
        snapshot={state.baseballSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'chambara' && state.chambaraSnapshot) {
    return (
      <ChambaraHud
        snapshot={state.chambaraSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
        onAdvanceBracket={actions.onAdvanceChambaraBracket}
      />
    );
  }

  if (state.activeGameId === 'basketball' && state.basketballSnapshot) {
    return (
      <BasketballHud
        snapshot={state.basketballSnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        leaderPlayerId={state.leaderPlayerId}
        pointers={state.hubPointers}
        rackScreenPositions={state.basketballRackScreenPositions}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onSelectMoneyRack={(idx) => actions.onSelectBasketballMoneyRack?.(idx)}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'archery' && state.archerySnapshot) {
    return (
      <ArcheryHud
        snapshot={state.archerySnapshot}
        roomCode={state.roomCode}
        connectedPlayers={state.connectedPlayers}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'golf' && state.golfSnapshot) {
    return (
      <GolfHud
        snapshot={state.golfSnapshot}
        roomCode={state.roomCode}
        controllerUrl={state.controllerUrl}
        signalingStatus={state.signalingStatus}
        connectedPlayers={state.connectedPlayers}
        partyHostId={state.partyHostId}
        leaderPlayerId={state.leaderPlayerId}
        qrModalOpen={state.qrModalOpen}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVotes={state.exitVotes}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onOpenQrModal={actions.onOpenQrModal}
        onCloseQrModal={actions.onCloseQrModal}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  if (state.activeGameId === 'darts' && state.dartsSnapshot) {
    return (
      <DartsHud
        snapshot={state.dartsSnapshot}
        roomCode={state.roomCode}
        controllerUrl={state.controllerUrl}
        signalingStatus={state.signalingStatus}
        connectedPlayers={state.connectedPlayers}
        partyHostId={state.partyHostId}
        leaderPlayerId={state.leaderPlayerId}
        qrModalOpen={state.qrModalOpen}
        muted={state.muted}
        showTelemetry={state.showTelemetry}
        telemetry={state.telemetry}
        exitVotes={state.exitVotes}
        exitVoteCount={state.exitVoteCount}
        exitVoteTotal={state.exitVoteTotal}
        onReturnToHub={actions.onReturnToHub}
        onOpenQrModal={actions.onOpenQrModal}
        onCloseQrModal={actions.onCloseQrModal}
        onToggleMute={actions.onToggleMute}
        onResetGame={actions.onResetGame}
      />
    );
  }

  const snap = state.snapshot;
  const activePlayer = snap ? snap.players[snap.activePlayerIndex] : null;
  const isMultiplayer = Boolean(snap && snap.players.length > 1);
  const onlineCount = state.connectedPlayers.filter((p) => p.connected).length;
  const peerById = new Map(state.connectedPlayers.map((p) => [p.playerId, p]));

  const rankedPlayers = snap
    ? [...snap.players]
        .map((p, origIdx) => ({ player: p, origIdx }))
        .sort((a, b) => b.player.totalScore - a.player.totalScore)
    : [];
  const isTie =
    rankedPlayers.length > 1 &&
    rankedPlayers[0]!.player.totalScore === rankedPlayers[1]!.player.totalScore;

  const calloutStyle = snap?.lastCallout ? getCalloutStyle(snap.lastCallout) : null;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top TV Scoreboard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <div class="flex items-center justify-end gap-3">
          <div class="flex items-center gap-2">
            {state.exitVoteCount > 0 && (
              <div
                data-exit-vote-banner="true"
                class="px-3 py-1 rounded-full bg-rose-500/90 border border-rose-300 text-white font-black text-xs shadow-lg flex items-center gap-1.5 animate-pulse"
              >
                <span>🚪 Exit Vote: {state.exitVoteCount}/{state.exitVoteTotal}</span>
                <span>
                  {state.connectedPlayers
                    .filter((p) => p.connected && state.exitVotes[p.playerId])
                    .map((p) => getCharacterById(p.characterId).emoji)
                    .join('')}
                </span>
              </div>
            )}
            {state.showTelemetry && (
              <div class="px-3 py-1 rounded-lg bg-slate-950/85 border border-emerald-500/40 text-emerald-300 font-mono text-xs">
                {state.telemetry.fps} FPS | {state.telemetry.drawCalls} DC |{' '}
                {state.telemetry.triangles} TRIS
              </div>
            )}
            <button
              onClick={actions.onReturnToHub}
              class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-white text-slate-900 font-extrabold text-xs cursor-pointer shadow-sm"
            >
              Menu
            </button>
            <button
              onClick={actions.onOpenQrModal}
              class="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer"
            >
              + Add Player (QR)
            </button>
            <button
              onClick={actions.onToggleMute}
              class="px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              {state.muted ? 'Audio: OFF' : 'Audio: ON'}
            </button>
            <button
              onClick={actions.onResetGame}
              class="px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        {/* 10-Frame Classic Bowling Scoreboard (1..4 Players) */}
        {snap && snap.players.length > 0 && (
          <div class="bg-slate-950/92 border border-slate-700/70 rounded-2xl overflow-hidden shadow-2xl divide-y divide-slate-800">
            {snap.players.map((pl, pIdx) => {
              const charSpec = getCharacterById(pl.characterId);
              const themeSpec = getThemeColorById(pl.themeColor);
              const peer = peerById.get(pl.playerId);
              const isDisconnected = Boolean(peer && !peer.connected);
              const isActiveRow = !snap.isGameFinished && pIdx === snap.activePlayerIndex;
              const isCrownLeader = state.leaderPlayerId === pl.playerId;
              const compact = isMultiplayer;
              return (
                <div
                  key={pl.playerId}
                  class="grid grid-cols-12 text-center divide-x divide-slate-800"
                  style={
                    isActiveRow ? { backgroundColor: `${themeSpec.hex}18` } : undefined
                  }
                >
                  <div
                    class={`col-span-1 flex flex-col justify-center px-1.5 ${
                      compact ? 'py-1' : 'py-2'
                    } bg-slate-900/90 border-l-4`}
                    style={{ borderLeftColor: themeSpec.hex }}
                  >
                    <div class="flex items-center justify-center gap-1">
                      {isCrownLeader && (
                        <span class="text-xs leading-none" title="Party Champion">
                          👑
                        </span>
                      )}
                      <span class={compact ? 'text-sm leading-none' : 'text-base leading-none'}>
                        {charSpec.emoji}
                      </span>
                      <span
                        class="text-[10px] uppercase tracking-wider font-extrabold"
                        style={{ color: themeSpec.hex }}
                      >
                        P{pIdx + 1}
                      </span>
                    </div>
                    <div
                      class={`${compact ? 'text-[11px]' : 'text-xs'} font-black text-white truncate`}
                    >
                      {pl.name}
                    </div>
                    {isDisconnected ? (
                      <div class="text-[8px] font-extrabold uppercase tracking-wider text-amber-400 animate-pulse leading-none mt-0.5">
                        RECONNECTING
                      </div>
                    ) : (
                      isActiveRow &&
                      isMultiplayer && (
                        <div class="text-[8px] font-extrabold uppercase tracking-wider text-amber-300 leading-none mt-0.5">
                          UP NOW
                        </div>
                      )
                    )}
                  </div>

                  {pl.frames.map((frame) => {
                    const isCurrent =
                      isActiveRow && !pl.isFinished && frame.frameNumber === pl.currentFrame;
                    return (
                      <div
                        key={frame.frameNumber}
                        class={`flex flex-col justify-between ${isCurrent ? 'bg-white/10' : ''}`}
                        style={
                          isCurrent
                            ? { boxShadow: `inset 0 0 0 1px ${themeSpec.hex}88` }
                            : undefined
                        }
                      >
                        <div class="text-[9px] font-bold text-slate-400 bg-slate-900/70 py-0.5">
                          {frame.frameNumber}
                        </div>
                        <div
                          class={`flex justify-end gap-0.5 px-1 ${
                            compact ? 'pt-0.5 text-[11px] min-h-[16px]' : 'pt-1 text-xs min-h-[20px]'
                          } font-extrabold`}
                        >
                          {frame.symbols.map((sym, idx) => {
                            const isSplitMark = frame.splitRollIndices
                              ? frame.splitRollIndices.includes(idx)
                              : Boolean(frame.isSplit && idx === 0);
                            return (
                              <span
                                key={idx}
                                class={`px-0.5 rounded ${
                                  sym === 'X'
                                    ? 'bg-amber-400/20 text-amber-300'
                                    : sym === '/'
                                      ? 'bg-sky-400/20 text-sky-300'
                                      : isSplitMark
                                        ? 'rounded-full ring-1 ring-rose-400 text-rose-300 px-1'
                                        : 'text-slate-200'
                                }`}
                              >
                                {sym}
                              </span>
                            );
                          })}
                        </div>
                        <div
                          class={`${
                            compact ? 'text-sm pb-0.5 min-h-[20px]' : 'text-base pb-1 min-h-[24px]'
                          } font-black text-white`}
                        >
                          {frame.cumulativeScore !== null ? frame.cumulativeScore : ''}
                        </div>
                      </div>
                    );
                  })}

                  <div class="col-span-1 flex flex-col justify-center bg-gradient-to-b from-slate-800/70 to-slate-900/95 px-2">
                    <div class="text-[9px] uppercase tracking-wider text-sky-300 font-bold">
                      Total
                    </div>
                    <div class={`${compact ? 'text-lg' : 'text-2xl'} font-black text-amber-300`}>
                      {pl.totalScore}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upper-middle Callout Banner */}
      {snap?.lastCallout && calloutStyle && (
        <div class="flex items-start justify-center mb-auto mt-3">
          <ArcadeCallout
            text={snap.lastCallout}
            subtitle={calloutStyle.sub}
            theme={calloutStyle.theme}
            size="lg"
            className=""
          />
        </div>
      )}

      {/* Bottom Aim / Power / Keyboard Debug Bar */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {snap && activePlayer && (
          <div class="bg-slate-950/92 border border-slate-700/70 rounded-2xl px-4 py-3 flex items-center gap-5">
            <div class="flex items-center gap-2 pr-2 border-r border-slate-800">
              <span class="text-2xl leading-none">
                {getCharacterById(activePlayer.characterId).emoji}
              </span>
              <div>
                <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Bowler
                </div>
                <div
                  class="text-xs font-black flex items-center gap-1"
                  style={{ color: getThemeColorById(activePlayer.themeColor).hex }}
                >
                  {state.leaderPlayerId === activePlayer.playerId && <span>👑</span>}
                  <span>{activePlayer.name}</span>
                </div>
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Power</div>
              <div class="w-28 h-2.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                <div
                  class="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-orange-500 transition-all duration-75"
                  style={{
                    width: `${Math.round(snap.aim.swingProgress * 100)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                Position
              </div>
              <div class="text-sm font-black text-slate-100">
                {snap.aim.lateralOffsetM >= 0 ? '+' : ''}
                {Math.round(snap.aim.lateralOffsetM * 100)} cm
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Hook</div>
              <div class="text-sm font-black text-orange-300">
                {Math.round(snap.aim.spinRpm)} RPM
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Player QR Modal while inside a match */}
      {state.qrModalOpen && (
        <PartyLobby
          roomCode={state.roomCode}
          controllerUrl={state.controllerUrl}
          signalingStatus={state.signalingStatus}
          connectedPlayers={state.connectedPlayers}
          partyHostId={state.partyHostId}
          muted={state.muted}
          isModalOverlay
          onEnterHub={actions.onCloseQrModal}
          onCloseModal={actions.onCloseQrModal}
          onToggleMute={actions.onToggleMute}
        />
      )}

      {/* Game Over / Winner Podium Modal */}
      {snap?.phase === 'game_over' && activePlayer && (
        <div class="fixed inset-0 bg-slate-950/86 flex items-center justify-center p-4 pointer-events-auto z-30">
          <div class="w-full max-w-md bg-slate-900 border border-amber-400/50 rounded-3xl p-8 text-center shadow-2xl">
            <div class="text-xs font-extrabold uppercase tracking-widest text-amber-400">
              Match Complete
            </div>
            {isMultiplayer ? (
              <>
                <div class="text-5xl mt-3">
                  {isTie ? '🏆' : getCharacterById(rankedPlayers[0]!.player.characterId).emoji}
                </div>
                <h2 class="text-3xl font-black text-white mt-2">
                  {isTie ? 'TIE GAME!' : `🏆 ${rankedPlayers[0]!.player.name} WINS!`}
                </h2>
                <div class="flex flex-col gap-2 my-5 text-left">
                  {rankedPlayers.map(({ player }, rank) => {
                    const charSpec = getCharacterById(player.characterId);
                    const themeSpec = getThemeColorById(player.themeColor);
                    return (
                      <div
                        key={player.playerId}
                        class={`flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-950/80 border border-l-4 ${
                          rank === 0 ? 'border-amber-400/60' : 'border-slate-800'
                        }`}
                        style={{ borderLeftColor: themeSpec.hex }}
                      >
                        <span class="flex items-center gap-2.5 font-black text-white">
                          <span class="text-slate-400 font-mono text-sm">#{rank + 1}</span>
                          <span class="text-xl leading-none">{charSpec.emoji}</span>
                          <span>{player.name}</span>
                        </span>
                        <span class="text-xl font-black text-amber-300">{player.totalScore}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div class="text-5xl mt-3">
                  {getCharacterById(activePlayer.characterId).emoji}
                </div>
                <h2 class="text-4xl font-black text-white mt-2">Final Score</h2>
                <div class="text-7xl font-black text-amber-300 my-4">{activePlayer.totalScore}</div>
              </>
            )}
            <div class="flex flex-col gap-2">
              <button
                onClick={actions.onResetGame}
                class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-base cursor-pointer"
              >
                Play Again
              </button>
              <button
                onClick={actions.onReturnToHub}
                class="w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-extrabold text-sm cursor-pointer"
              >
                Back to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
