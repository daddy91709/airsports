import type {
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
} from '@airsports/game-core';
import type {
  CtrlMessage,
  HapticPattern,
  ImuAimPoseMessage,
  MinigameId,
} from '@airsports/protocol';
import type { AudioEngine } from '../../audio/AudioEngine.js';
import type { SportSceneMap } from '../../scene/sceneRegistry.js';

export interface SportModuleMap {
  bowling: BowlingSportModule;
  darts: DartsSportModule;
  golf: GolfSportModule;
  archery: ArcherySportModule;
  basketball: BasketballSportModule;
  chambara: ChambaraSportModule;
  baseball: BaseballSportModule;
  curling: CurlingSportModule;
  frisbee: FrisbeeSportModule;
  boxing: BoxingSportModule;
  pingpong: PingPongSportModule;
  shuffleboard: ShuffleboardSportModule;
  airhockey: AirHockeySportModule;
  tennis: TennisSportModule;
  clayshooting: ClayShootingSportModule;
  cornhole: CornholeSportModule;
  dogfight: DogfightSportModule;
  chefflip: ChefFlipSportModule;
  rafting: RaftingSportModule;
  sumo: SumoSportModule;
  jetski: JetSkiSportModule;
}

export type SportSnapshotMap = {
  [K in MinigameId]: ReturnType<SportModuleMap[K]['getSnapshot']>;
};
export type SportInputMap = {
  [K in MinigameId]: Parameters<SportModuleMap[K]['applyInput']>[0];
};
export type SportEventMap = {
  [K in MinigameId]: ReturnType<SportModuleMap[K]['drainEvents']>[number];
};

export type TurnStateMessage = Extract<CtrlMessage, { type: 'TURN_STATE' }>;
/** What a sport reports to one phone; the runtime adds the envelope and the lobby state. */
export type TurnStateBody = Omit<TurnStateMessage, 'type' | 'v' | 'sportId'>;

/** Side effects available while a sport reacts to its events. */
export interface SportFx<K extends MinigameId> {
  audio: AudioEngine;
  scene: SportSceneMap[K];
  /** False while the sport idles behind the briefing. */
  inGame: boolean;
  /** Buzzes the player whose turn it is, or everyone when that phone is away. */
  hapticActive(pattern: HapticPattern): void;
  hapticAll(pattern: HapticPattern): void;
  hapticTo(playerId: string, pattern: HapticPattern): void;
}

export interface ActionContext<K extends MinigameId> {
  playerId: string;
  module: SportModuleMap[K];
}

export interface SportAction<K extends MinigameId, M extends CtrlMessage> {
  /**
   * Who may send it: the active player during a match (default), anyone during a match, the party
   * leader during a match, or anyone at any time.
   */
  from?: 'anyone' | 'leader' | 'anytime';
  toInput(msg: M, ctx: ActionContext<K>): SportInputMap[K];
  haptic?(msg: M): HapticPattern | null;
}

export type SportActions<K extends MinigameId> = {
  [T in CtrlMessage['type']]?: SportAction<K, Extract<CtrlMessage, { type: T }>>;
};

export interface PickerPosition {
  index: number;
  x: number;
  y: number;
}

/** A choice made on the TV with the gloved pointer hands (money rack, tennis slot). */
export interface SportPicker<K extends MinigameId> {
  /** `data-*` attribute of the hand elements in the HUD, e.g. `bb-hand`. */
  handAttr: string;
  hoverRadius: number;
  clickRadius: number;
  isOpen(snap: SportSnapshotMap[K]): boolean;
  /** When true every player can point, otherwise only the active one. */
  everyone: boolean;
  positions(scene: SportSceneMap[K]): readonly PickerPosition[];
  hovered(snap: SportSnapshotMap[K], playerId: string): number | null;
  hover(playerId: string, index: number | null): SportInputMap[K];
  select(playerId: string, index: number): SportInputMap[K];
}

/** What a player achieved in a match; `null` when it does not count. */
export interface RecordEntry {
  playerId: string | null;
  value: number | null;
}

/** The feat this TV keeps the all-time best of. */
export interface SportRecordRule<K extends MinigameId> {
  lowerIsBetter?: boolean;
  entries(snap: SportSnapshotMap[K]): readonly RecordEntry[];
  format(value: number): string;
}

/** Everything the host has to know about one sport. The rest of the host is sport-agnostic. */
export interface SportAdapter<K extends MinigameId> {
  createModule(): SportModuleMap[K];
  /** Rapier is downloaded on demand, so the module is not usable until `init` resolves. */
  needsPhysics?: boolean;
  /** Seats available, when fewer than a full party. */
  maxPlayers?: number;

  isController(snap: SportSnapshotMap[K], playerId: string): boolean;
  turnState(snap: SportSnapshotMap[K], playerId: string): TurnStateBody | null;
  /** Changes whenever the phones need a new `turnState`. */
  turnKey(snap: SportSnapshotMap[K]): string;
  /** Tells the next player that it is their turn. */
  buzzOnTurn?: boolean;

  pose?(pose: ImuAimPoseMessage, ctx: ActionContext<K>): SportInputMap[K];
  /** Input equivalent to a phone held still, sent on "recalibrate". */
  neutral?(ctx: ActionContext<K>): SportInputMap[K];
  actions: SportActions<K>;
  /** What the START button does during a match, when it does anything. */
  start?: {
    from: 'active' | 'leader';
    sound?: boolean;
    toInput(snap: SportSnapshotMap[K]): SportInputMap[K] | null;
  };
  /** NUDGE_LEFT / NUDGE_RIGHT: absolute position when the phone sends one, else one step. */
  nudge?(direction: -1 | 1, value: number | undefined, ctx: ActionContext<K>): SportInputMap[K];
  picker?: SportPicker<K>;

  /** True while nothing worth keeping has happened, so a late joiner may still restart the match. */
  isPristine(snap: SportSnapshotMap[K]): boolean;
  /** The sport runs on its own clock: the empty-room placeholder is swapped out at any time. */
  replacesPlaceholderAnytime?: boolean;
  /** Id of the human the match is blocked on. Omitted when it always advances on its own. */
  awaitedPlayerId?(snap: SportSnapshotMap[K]): string | null;
  /** A plain, valid move that unblocks the match on behalf of an absent player. */
  autoPlay?(snap: SportSnapshotMap[K], module: SportModuleMap[K]): SportInputMap[K];

  onMatchStart?(audio: AudioEngine): void;
  onEvent(ev: SportEventMap[K], fx: SportFx<K>, snap: SportSnapshotMap[K]): void;
  onFrame?(snap: SportSnapshotMap[K], fx: SportFx<K>): void;
  /** Ids credited with the win. AI ids are filtered out against `contenders`; `null` means nobody. */
  winners(snap: SportSnapshotMap[K]): {
    ids: readonly (string | null)[];
    contenders?: readonly { playerId: string; isAi?: boolean }[];
  };
  record: SportRecordRule<K>;
  /** Changes whenever a value visible in the HUD changes. */
  hudKey(snap: SportSnapshotMap[K]): string;
}
