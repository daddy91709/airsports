import {
  computePartyLeaderboard,
  evaluateBriefingReady,
  evaluateExitVotes,
  evaluateHubVotes,
  evaluatePostGameVotes,
  HUB_COUNTDOWN_SECONDS,
  resolvePartyHostId,
} from '@airsports/game-core';
import {
  type CtrlMessage,
  type MinigameId,
  type PlayerSummary,
  PROTOCOL_VERSION,
} from '@airsports/protocol';
import type { PartyWins } from '../network/partySession.js';
import type { HostHudState } from '../ui/hudState.js';

type HubStateMessage = Extract<CtrlMessage, { type: 'HUB_STATE' }>;

const voteSig = (votes: Readonly<Record<string, string | boolean>>): string =>
  Object.entries(votes)
    .filter(([, vote]) => vote !== false)
    .map((entry) => entry.join(':'))
    .sort()
    .join(',');

const ceilOrNull = (sec: number | null): number | null => (sec === null ? null : Math.ceil(sec));

/** Players, votes and wins of the party, kept in the HUD state they are displayed from. */
export class PartyState {
  constructor(
    private readonly hud: HostHudState,
    public readonly wins: PartyWins,
    private readonly hoveredGame: (playerId: string) => MinigameId | null,
  ) {}

  public get online(): PlayerSummary[] {
    return this.hud.connectedPlayers.filter((p) => p.connected);
  }

  public get onlineIds(): string[] {
    return this.online.map((p) => p.playerId);
  }

  public isOnline(playerId: string | null): playerId is string {
    return this.online.some((p) => p.playerId === playerId);
  }

  public isHost(playerId: string): boolean {
    return playerId === this.hud.partyHostId;
  }

  /** The party host, or whoever is there when the party is a single phone. */
  public canLead(playerId: string): boolean {
    return this.isHost(playerId) || this.hud.connectedPlayers.length <= 1;
  }

  public setPlayers(players: PlayerSummary[]): void {
    this.hud.connectedPlayers = players;
    // A player leaves the list only when the seat was given away, and ids are never reused
    for (const id of Object.keys(this.wins)) {
      if (!players.some((p) => p.playerId === id)) delete this.wins[id];
    }
    this.refreshLeaderboard();
  }

  // -------------------------------------------------------------- wins

  public creditWins(sport: MinigameId, playerIds: readonly string[]): void {
    for (const id of playerIds) {
      const wins = (this.wins[id] ??= {});
      wins[sport] = (wins[sport] ?? 0) + 1;
    }
    this.refreshLeaderboard();
  }

  public refreshLeaderboard(): void {
    const { hud } = this;
    hud.partyHostId = resolvePartyHostId(hud.connectedPlayers);
    const { leaderboard, leaderPlayerId } = computePartyLeaderboard(hud.connectedPlayers, this.wins);
    hud.leaderboard = leaderboard;
    hud.leaderPlayerId = leaderPlayerId;
  }

  // -------------------------------------------------------------- votes

  public clearHubVotes(): void {
    this.hud.hubVotes = {};
    this.stopCountdown();
  }

  /** Votes about one match never survive a change of screen. */
  public clearMatchVotes(): void {
    this.hud.briefingReadyMap = {};
    this.hud.exitVotes = {};
    this.hud.postGameVotes = {};
    this.countBriefingReady();
    this.countExitVotes();
    this.countPostGameVotes();
  }

  private stopCountdown(): void {
    this.hud.hubCountdownSec = null;
    this.hud.hubCountdownGameId = null;
  }

  /** Returns true when the votes have just started the launch countdown. */
  public countHubVotes(): boolean {
    const { hud } = this;
    const result = evaluateHubVotes(this.onlineIds, hud.hubVotes);
    hud.hubVotedCount = result.votedCount;
    hud.hubTotalVoters = result.totalPlayers;
    hud.hubIsTie = result.isTie;
    if (hud.mode !== 'hub' || !result.majorityGameId) {
      this.stopCountdown();
      return false;
    }
    if (hud.hubCountdownGameId === result.majorityGameId && hud.hubCountdownSec !== null) {
      return false;
    }
    hud.hubCountdownGameId = result.majorityGameId;
    hud.hubCountdownSec = HUB_COUNTDOWN_SECONDS;
    return true;
  }

  public countBriefingReady(): { allReady: boolean } {
    const result = evaluateBriefingReady(this.onlineIds, this.hud.briefingReadyMap);
    this.hud.briefingReadyCount = result.readyCount;
    this.hud.briefingTotalPlayers = result.totalPlayers;
    return result;
  }

  public countExitVotes(): { shouldExit: boolean } {
    const { connectedPlayers, partyHostId, exitVotes } = this.hud;
    const result = evaluateExitVotes(connectedPlayers, partyHostId, exitVotes);
    this.hud.exitVoteCount = result.exitVoteCount;
    this.hud.exitVoteTotal = result.totalPlayers;
    return result;
  }

  public countPostGameVotes(): ReturnType<typeof evaluatePostGameVotes> {
    const result = evaluatePostGameVotes(this.onlineIds, this.hud.postGameVotes);
    this.hud.postGamePlayAgainCount = result.playAgainCount;
    this.hud.postGameMainMenuCount = result.mainMenuCount;
    this.hud.postGameTotalPlayers = result.totalPlayers;
    this.hud.postGameIsTie = result.isTie;
    return result;
  }

  // -------------------------------------------------------------- phones

  /** What one phone shows outside its sport controls. */
  public hubMessage(playerId: string): HubStateMessage {
    const { hud } = this;
    const hasGame = hud.mode === 'game' || hud.mode === 'briefing';
    const wins = Object.values(this.wins[playerId] ?? {});
    return {
      type: 'HUB_STATE',
      v: PROTOCOL_VERSION,
      mode: hud.mode,
      activeGameId: hasGame ? hud.briefingGameId : null,
      isHost: this.isHost(playerId),
      page: hud.hubPage,
      totalPages: hud.hubTotalPages,
      hoveredGameId: this.hoveredGame(playerId),
      myVote: hud.hubVotes[playerId] ?? null,
      votedCount: hud.hubVotedCount,
      totalPlayers: hud.hubTotalVoters,
      countdownSec: ceilOrNull(hud.hubCountdownSec),
      countdownGameId: hud.hubCountdownGameId,
      leaderPlayerId: hud.leaderPlayerId,
      myWins: wins.reduce<number>((sum, n) => sum + (n ?? 0), 0),
      briefingReadyCount: hud.briefingReadyCount,
      briefingTotalPlayers: hud.briefingTotalPlayers,
      myBriefingReady: Boolean(hud.briefingReadyMap[playerId]),
      exitVoteCount: hud.exitVoteCount,
      exitVoteTotal: hud.exitVoteTotal,
      myExitVote: Boolean(hud.exitVotes[playerId]),
      postGamePlayAgainCount: hud.postGamePlayAgainCount,
      postGameMainMenuCount: hud.postGameMainMenuCount,
      postGameTotalPlayers: hud.postGameTotalPlayers,
      myPostGameVote: hud.postGameVotes[playerId] ?? null,
    };
  }

  /** Changes whenever some phone needs a new `hubMessage`. */
  public hubKey(): string {
    const { hud } = this;
    return [
      hud.mode,
      hud.activeGameId,
      hud.briefingGameId,
      hud.partyHostId,
      hud.hubPage,
      ceilOrNull(hud.hubCountdownSec),
      hud.hubCountdownGameId,
      hud.leaderPlayerId,
      voteSig(hud.hubVotes),
      voteSig(hud.briefingReadyMap),
      voteSig(hud.exitVotes),
      voteSig(hud.postGameVotes),
      ...hud.connectedPlayers.map(
        (p) => `${p.playerId}:${p.connected}:${this.hoveredGame(p.playerId)}`,
      ),
    ].join('|');
  }
}
