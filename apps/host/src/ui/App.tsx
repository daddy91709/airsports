import type { MinigameId } from '@airsports/protocol';
import type { ComponentType } from 'preact';
import { AirHockeyHud } from './AirHockeyHud.js';
import { ArcheryHud } from './ArcheryHud.js';
import { BaseballHud } from './BaseballHud.js';
import { BasketballHud } from './BasketballHud.js';
import { BowlingHud } from './BowlingHud.js';
import { BoxingHud } from './BoxingHud.js';
import { ChambaraHud } from './ChambaraHud.js';
import { ChefFlipHud } from './ChefFlipHud.js';
import { ClayShootingHud } from './ClayShootingHud.js';
import { CornholeHud } from './CornholeHud.js';
import { CurlingHud } from './CurlingHud.js';
import { DartsHud } from './DartsHud.js';
import { DogfightHud } from './DogfightHud.js';
import { FrisbeeHud } from './FrisbeeHud.js';
import { GolfHud } from './GolfHud.js';
import { JetSkiHud } from './JetSkiHud.js';
import { PingPongHud } from './PingPongHud.js';
import { RaftingHud } from './RaftingHud.js';
import { ShuffleboardHud } from './ShuffleboardHud.js';
import { SumoHud } from './SumoHud.js';
import { TennisHud } from './TennisHud.js';
import { GameBriefing } from './GameBriefing.js';
import { PartyHub } from './PartyHub.js';
import { PartyLobby } from './PartyLobby.js';
import { HudControls, QrModal } from './hudKit.js';
import type { HostHudActions, HostHudState, SportHudProps } from './hudState.js';

const SPORT_HUDS: { [K in MinigameId]: ComponentType<SportHudProps<K>> } = {
  bowling: BowlingHud,
  airhockey: AirHockeyHud,
  archery: ArcheryHud,
  baseball: BaseballHud,
  basketball: BasketballHud,
  boxing: BoxingHud,
  chambara: ChambaraHud,
  chefflip: ChefFlipHud,
  clayshooting: ClayShootingHud,
  cornhole: CornholeHud,
  curling: CurlingHud,
  darts: DartsHud,
  dogfight: DogfightHud,
  frisbee: FrisbeeHud,
  golf: GolfHud,
  jetski: JetSkiHud,
  pingpong: PingPongHud,
  rafting: RaftingHud,
  shuffleboard: ShuffleboardHud,
  sumo: SumoHud,
  tennis: TennisHud,
};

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
          pointers={state.pointers}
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
        <QrModal hud={{ ...state, ...actions }} />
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
      <SportHud state={state} actions={actions} />
      <PostGameVoteBanner state={state} />
    </>
  );
}

/** HUD of the sport being played; only the menu while its physics are still downloading. */
function SportHud<K extends MinigameId>(props: { state: HostHudState; actions: HostHudActions }) {
  const { snapshots, ...state } = props.state;
  const sport = state.activeGameId as K;
  const hud = { ...state, ...props.actions };
  const snapshot = snapshots[sport] as SportHudProps<K>['snapshot'] | undefined;
  if (!snapshot) {
    return (
      <div class="p-4 sm:p-6">
        <HudControls hud={hud} />
      </div>
    );
  }
  const Hud = SPORT_HUDS[sport] as ComponentType<SportHudProps<K>>;
  return <Hud {...hud} snapshot={snapshot} />;
}

function PostGameVoteBanner({ state }: { state: HostHudState }) {
  const total = state.postGameTotalPlayers;
  const playAgain = state.postGamePlayAgainCount;
  const mainMenu = state.postGameMainMenuCount;
  const voted = playAgain + mainMenu;
  if (state.mode !== 'game' || !state.snapshots[state.activeGameId]?.isGameFinished) return null;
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
