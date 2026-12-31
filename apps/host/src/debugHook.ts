import type { CharacterId, MinigameId } from '@airsports/protocol';
import type { HostApp } from './HostApp.js';
import type { SportMatch } from './game/SportMatch.js';
import type { BowlingScene } from './scene/BowlingScene.js';

/** Hook for the Playwright E2E tests, which run on the production build with `?debug=1`. */
export function createDebugHook(app: HostApp) {
  const { hud, stage, matches } = app;
  return {
    getMode: () => hud.mode,
    enterHub: () => app.enterHub(),
    returnToHub: () => app.abandonToHub(),
    launchGame: (gameId: MinigameId = 'bowling', skipBriefing = true) =>
      app.launchGame(gameId, skipBriefing),
    startFromBriefing: () => app.startActiveGame(),
    awardTestWin: (playerId: string, gameId: MinigameId = 'bowling') =>
      app.creditWins(gameId, [playerId]),

    getRoomCode: () => hud.roomCode,
    getControllerUrl: () => hud.controllerUrl,
    getConnectedPlayers: () => hud.connectedPlayers,
    getHubState: () => ({
      mode: hud.mode,
      page: hud.hubPage,
      totalPages: hud.hubTotalPages,
      votes: { ...hud.hubVotes },
      votedCount: hud.hubVotedCount,
      totalVoters: hud.hubTotalVoters,
      isTie: hud.hubIsTie,
      countdownSec: hud.hubCountdownSec,
      countdownGameId: hud.hubCountdownGameId,
      leaderPlayerId: hud.leaderPlayerId,
      partyHostId: hud.partyHostId,
      leaderboard: hud.leaderboard,
      pointers: hud.pointers,
    }),

    /** `null` until the physics of the sport is loaded. */
    getSnapshot: (sport: MinigameId = 'bowling') =>
      matches[sport].isReady ? matches[sport].getSnapshot() : null,
    /** Plays any input of the sport's rules module, bypassing phones and permissions. */
    applyInput: (sport: MinigameId, input: Parameters<SportMatch['applyInput']>[0]) =>
      (matches[sport] as SportMatch).applyInput(input),
    loadGolfHole: (holeIndex: number) => matches.golf.module.loadHole(holeIndex),

    getTelemetry: () => stage.activeScene?.getTelemetry() ?? hud.telemetry,
    getLoadedCharacterGlbs: () => stage.charCache.getLoadedIds(),
    getDisplayedHeroCharacter: (): CharacterId =>
      stage.sceneOf('bowling')?.getDisplayedHeroCharacter() ?? 'pizza',
    setShowcaseOverride: (opts: Parameters<BowlingScene['setShowcaseOverride']>[0]) =>
      stage.sceneOf('bowling')?.setShowcaseOverride(opts),
  };
}
