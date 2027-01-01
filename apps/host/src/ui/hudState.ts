import type { PlayerWinRecord } from '@airsports/game-core';
import type {
  HostMode,
  MinigameId,
  MinigameSpec,
  PlayerSummary,
  PostGameChoice,
} from '@airsports/protocol';
import type { AudioLevel } from '../audio/AudioEngine.js';
import type { SportRecords } from '../game/records.js';
import type { PickerPosition, SportSnapshotMap } from '../game/sports/types.js';
import type { RenderTelemetry } from '../scene/sceneKit.js';

/** A gloved hand as the UI draws it. */
export interface HubPointerView {
  playerId: string;
  slot: number;
  name: string;
  characterId: PlayerSummary['characterId'];
  themeColor: PlayerSummary['themeColor'];
  x: number;
  y: number;
  tiltRad: number;
  visible: boolean;
  hoveredGameId: MinigameId | null;
  hoveredTarget: string | null;
}

/** Everything the TV UI shows. Mutated by the host, passed to Preact as a shallow copy. */
export interface HostHudState {
  mode: HostMode;
  activeGameId: MinigameId;
  /** Latest snapshot of each sport that can run; physics sports appear once Rapier is loaded. */
  snapshots: Partial<SportSnapshotMap>;
  roomCode: string;
  controllerUrl: string;
  signalingStatus: 'connecting' | 'online' | 'offline';
  /** The party moved to another window of this browser. */
  replacedByOtherWindow: boolean;
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  qrModalOpen: boolean;
  audioLevel: AudioLevel;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  /** Best results ever reached on this TV. */
  records: SportRecords;
  /** The match that has just finished set a new record. */
  recordBroken: boolean;
  leaderboard: PlayerWinRecord[];
  leaderPlayerId: string | null;
  pointers: HubPointerView[];
  /** Screen positions of the options while a sport asks players to pick one. */
  pickerPositions: readonly PickerPosition[];

  // Party Hub
  hubPage: number;
  hubTotalPages: number;
  hubVotes: Record<string, MinigameId>;
  hubVotedCount: number;
  hubTotalVoters: number;
  hubIsTie: boolean;
  hubCountdownSec: number | null;
  hubCountdownGameId: MinigameId | null;
  hubToast: string | null;

  // Pre-game briefing and votes about the match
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
  onAdvanceBracket: () => void;
  /** Mouse alternative to the pointer hands: picks for the party host. */
  onPickOption: (index: number) => void;
  /** Mouse alternative to the START button of the party host. */
  onStartMatch: () => void;
}

/** State and actions available to every screen of the match. */
export type HudProps = Omit<HostHudState, 'snapshots'> & HostHudActions;

/** What every sport HUD receives. Each one reads only what it needs. */
export type SportHudProps<K extends MinigameId> = HudProps & { snapshot: SportSnapshotMap[K] };
