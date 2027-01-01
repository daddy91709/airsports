import { type SportModule, isBracketPhase } from '@airsports/game-core';
import {
  type CtrlMessage,
  type HapticPattern,
  type ImuAimPoseMessage,
  type MinigameId,
  type PlayerSummary,
  PROTOCOL_VERSION,
} from '@airsports/protocol';
import type { AudioEngine } from '../audio/AudioEngine.js';
import type { AnySportScene, SportSceneMap } from '../scene/sceneRegistry.js';
import { AbsentTurnWatcher } from './AbsentTurnWatcher.js';
import { SPORTS } from './sports/index.js';
import { PLACEHOLDER_PLAYER_ID } from './sports/shared.js';
import type {
  ActionContext,
  PickerPosition,
  RecordEntry,
  SportAction,
  SportAdapter,
  SportEventMap,
  SportFx,
  SportInputMap,
  SportModuleMap,
  SportSnapshotMap,
  TurnStateMessage,
} from './sports/types.js';

/** Longest single step the sport modules accept. */
const MAX_STEP_SEC = 0.05;

export type RosterPlayer = Pick<PlayerSummary, 'playerId' | 'name'> &
  Partial<Pick<PlayerSummary, 'accountId' | 'characterId' | 'themeColor'>>;

interface ModuleHandle<K extends MinigameId>
  extends SportModule<
    { players: RosterPlayer[] },
    SportInputMap[K],
    SportSnapshotMap[K],
    SportEventMap[K]
  > {
  updatePlayerMetadata(
    playerId: string,
    meta: Pick<PlayerSummary, 'name' | 'characterId' | 'themeColor'>,
  ): void;
}

export type MatchFx = Pick<SportFx<MinigameId>, 'audio' | 'hapticActive' | 'hapticAll' | 'hapticTo'>;

export const maxPlayersOf = (sport: MinigameId): number =>
  SPORTS[sport].maxPlayers ?? Number.POSITIVE_INFINITY;

const connectedIn = (players: readonly PlayerSummary[]): PlayerSummary[] =>
  players.filter((p) => p.connected);

/**
 * One sport as the host sees it: its rules module driven through its adapter. Nothing in the
 * public surface depends on which sport it is.
 */
export class SportMatch<K extends MinigameId = MinigameId> {
  private readonly sport: SportAdapter<K>;
  public readonly module: SportModuleMap[K];
  private readonly rules: ModuleHandle<K>;
  private readonly absentTurns = new AbsentTurnWatcher();
  private init: Promise<void> | null = null;
  private ready = false;
  /** Player ids the running match was started with. */
  private rosterIds: string[] = [PLACEHOLDER_PLAYER_ID];

  constructor(public readonly id: K) {
    this.sport = SPORTS[id];
    this.module = this.sport.createModule();
    this.rules = this.module as unknown as ModuleHandle<K>;
  }

  // -------------------------------------------------------------- lifecycle

  /** False until Rapier is downloaded, for the sports that need it. */
  public get isReady(): boolean {
    return this.ready;
  }

  public get isPreparing(): boolean {
    return this.init !== null && !this.ready;
  }

  public get needsPhysics(): boolean {
    return this.sport.needsPhysics === true;
  }

  /** Safe to call repeatedly: a failed download is attempted again, a finished one is kept. */
  public prepare(players: RosterPlayer[]): Promise<void> {
    this.init ??= this.rules.init({ players }).then(
      () => {
        this.rosterIds = players.map((p) => p.playerId);
        this.ready = true;
      },
      (err: unknown) => {
        this.init = null;
        throw err;
      },
    );
    return this.init;
  }

  public reset(roster: readonly RosterPlayer[]): void {
    const players = roster.slice(0, maxPlayersOf(this.id));
    this.rosterIds = players.map((p) => p.playerId);
    this.absentTurns.reset();
    this.rules.reset({ players });
  }

  /**
   * A running match is rebuilt only when a connected player is missing from its roster and the
   * match has not really begun. Drops, reconnects, renames and transport changes never restart it.
   */
  public shouldRestartFor(players: readonly PlayerSummary[]): boolean {
    const connected = connectedIn(players).slice(0, maxPlayersOf(this.id));
    if (!connected.some((p) => !this.rosterIds.includes(p.playerId))) return false;
    if (this.sport.replacesPlaceholderAnytime && this.rosterIds.includes(PLACEHOLDER_PLAYER_ID)) {
      return true;
    }
    return this.sport.isPristine(this.getSnapshot());
  }

  public updateProfiles(players: readonly PlayerSummary[]): void {
    for (const { playerId, name, characterId, themeColor } of players) {
      this.rules.updatePlayerMetadata(playerId, { name, characterId, themeColor });
    }
  }

  public onStart(audio: AudioEngine): void {
    this.sport.onMatchStart?.(audio);
  }

  // -------------------------------------------------------------- state

  public getSnapshot(): SportSnapshotMap[K] {
    return this.rules.getSnapshot();
  }

  private get phase(): string {
    return this.getSnapshot().phase;
  }

  public get isOver(): boolean {
    return this.ready && this.phase === 'game_over';
  }

  public get isBracketOnScreen(): boolean {
    return this.ready && isBracketPhase(this.phase);
  }

  public isController(playerId: string): boolean {
    return this.ready && this.sport.isController(this.getSnapshot(), playerId);
  }

  /** Id of the player whose turn it is, in sports played in turns. */
  public get activePlayerId(): string | null {
    const snap = this.getSnapshot();
    return 'activePlayerId' in snap ? (snap.activePlayerId as string) : null;
  }

  /** Player to notify that the turn has moved to them. */
  public get playerToBuzz(): string | null {
    if (!this.sport.buzzOnTurn || !this.ready || this.phase !== 'aiming') return null;
    return this.rosterIds.length > 1 ? this.activePlayerId : null;
  }

  /** Winning humans, or `null` when the match has no winner to credit. */
  public winners(): string[] | null {
    const { ids, contenders = [] } = this.sport.winners(this.getSnapshot());
    const winners = ids.filter((id) => id !== null);
    if (winners.length < ids.length) return null;
    return winners.filter((id) => !contenders.some((c) => c.playerId === id && c.isAi));
  }

  public recordEntries(): readonly RecordEntry[] {
    return this.sport.record.entries(this.getSnapshot());
  }

  public turnKey(): string {
    return `${this.id}|${this.sport.turnKey(this.getSnapshot())}`;
  }

  /** What `playerId` sees on the phone. Outside a match everyone gets the waiting screen. */
  public turnMessage(playerId: string, inGame: boolean): TurnStateMessage | null {
    const body = this.sport.turnState(this.getSnapshot(), playerId);
    if (!body) return null;
    return {
      type: 'TURN_STATE',
      v: PROTOCOL_VERSION,
      sportId: this.id,
      ...body,
      ...(inGame ? null : { phase: 'lobby', canThrow: false }),
    };
  }

  public hudKey(): string {
    return `${this.id}|${this.sport.hudKey(this.getSnapshot())}`;
  }

  // -------------------------------------------------------------- input

  private context(playerId: string): ActionContext<K> {
    return { playerId, module: this.module };
  }

  public applyInput(input: SportInputMap[K]): void {
    this.rules.applyInput(input);
  }

  private applyFromController(
    playerId: string,
    build: ((ctx: ActionContext<K>) => SportInputMap[K]) | undefined,
  ): void {
    if (build && this.isController(playerId)) this.applyInput(build(this.context(playerId)));
  }

  public applyPose(playerId: string, pose: ImuAimPoseMessage): void {
    const { pose: toInput } = this.sport;
    this.applyFromController(playerId, toInput && ((ctx) => toInput(pose, ctx)));
  }

  /** Same effect as a phone held still. */
  public recalibrate(playerId: string): void {
    this.applyFromController(playerId, this.sport.neutral);
  }

  public nudge(playerId: string, direction: -1 | 1, value: number | undefined): void {
    const { nudge } = this.sport;
    this.applyFromController(playerId, nudge && ((ctx) => nudge(direction, value, ctx)));
  }

  /** Handles a sport-specific message. Returns `null` when the sender may not do that now. */
  public applyAction(
    playerId: string,
    msg: CtrlMessage,
    { inGame, isLeader }: { inGame: boolean; isLeader: boolean },
  ): { haptic: HapticPattern | null } | null {
    const action = this.sport.actions[msg.type] as SportAction<K, CtrlMessage> | undefined;
    if (!action || !this.ready) return null;
    const allowed =
      action.from === 'anytime' ||
      (inGame &&
        (action.from === 'anyone' ||
          (action.from === 'leader' ? isLeader : this.isController(playerId))));
    if (!allowed) return null;
    this.applyInput(action.toInput(msg, this.context(playerId)));
    return { haptic: action.haptic?.(msg) ?? null };
  }

  /** The START button during a match. Returns whether it did anything. */
  public pressStart(playerId: string, isLeader: boolean, audio: AudioEngine): boolean {
    const { start } = this.sport;
    if (!this.ready || !start) return false;
    if (!(start.from === 'leader' ? isLeader : this.isController(playerId))) return false;
    const input = start.toInput(this.getSnapshot());
    if (!input) return false;
    if (start.sound) {
      audio.unlock();
      audio.playUiHover();
    }
    this.applyInput(input);
    return true;
  }

  public advanceBracket(): void {
    (this.rules as { applyInput(input: { type: 'ADVANCE_BRACKET' }): void }).applyInput({
      type: 'ADVANCE_BRACKET',
    });
  }

  // -------------------------------------------------------------- picking with the pointer hands

  /** `data-*` attribute of the hands to move while a choice is open. */
  public get pickerHandAttr(): string | null {
    const { picker } = this.sport;
    return picker && this.ready && picker.isOpen(this.getSnapshot()) ? picker.handAttr : null;
  }

  public canPick(playerId: string): boolean {
    if (this.pickerHandAttr === null) return false;
    return this.sport.picker!.everyone || this.isController(playerId);
  }

  public pickerPositions(scene: AnySportScene | null): readonly PickerPosition[] {
    return scene ? this.sport.picker!.positions(scene as SportSceneMap[K]) : [];
  }

  private nearestOption(
    scene: AnySportScene | null,
    x: number,
    y: number,
    radius: number,
  ): number | null {
    let nearest: number | null = null;
    let best = radius;
    for (const option of this.pickerPositions(scene)) {
      const d = Math.hypot(option.x - x, option.y - y);
      if (d < best) {
        best = d;
        nearest = option.index;
      }
    }
    return nearest;
  }

  /** Moves the hover. Returns the new option (`null` for none), or `undefined` when unchanged. */
  public hoverAt(
    playerId: string,
    scene: AnySportScene | null,
    x: number,
    y: number,
  ): number | null | undefined {
    const picker = this.sport.picker!;
    const index = this.nearestOption(scene, x, y, picker.hoverRadius);
    if (index === picker.hovered(this.getSnapshot(), playerId)) return undefined;
    this.applyInput(picker.hover(playerId, index));
    return index;
  }

  /** Picks the option under the hand, or the one already highlighted. */
  public pickAt(playerId: string, scene: AnySportScene | null, x: number, y: number): boolean {
    const picker = this.sport.picker!;
    const index =
      this.nearestOption(scene, x, y, picker.clickRadius) ??
      picker.hovered(this.getSnapshot(), playerId);
    if (index === null) return false;
    this.pick(playerId, index);
    return true;
  }

  public pick(playerId: string, index: number): void {
    const { picker } = this.sport;
    if (picker) this.applyInput(picker.select(playerId, index));
  }

  // -------------------------------------------------------------- frame

  /**
   * Keeps turn-based matches moving when the player whose turn it is has left. Returns whether
   * the host played for them.
   */
  public playAbsentTurn(dt: number, connectedIds: readonly string[]): boolean {
    const snap = this.getSnapshot();
    const awaited = this.sport.awaitedPlayerId?.(snap) ?? null;
    if (!this.absentTurns.update(dt, awaited, connectedIds)) return false;
    const input = this.sport.autoPlay?.(snap, this.module);
    if (input) this.applyInput(input);
    return input !== undefined;
  }

  /** Below 20 FPS several steps are taken instead of slowing the game down. */
  public step(elapsed: number): void {
    for (let left = elapsed; left > 1e-4; left -= MAX_STEP_SEC) {
      this.rules.step(Math.min(left, MAX_STEP_SEC));
    }
  }

  /** Plays pending events and draws the scene. Returns whether anything happened. */
  public present(scene: AnySportScene, dt: number, inGame: boolean, fx: MatchFx): boolean {
    const snap = this.getSnapshot();
    const view = scene as SportSceneMap[K] & {
      update(snap: SportSnapshotMap[K], dt: number, inBriefing: boolean): void;
    };
    const sportFx: SportFx<K> = { ...fx, scene: view, inGame };
    const events = this.rules.drainEvents();
    for (const ev of events) this.sport.onEvent(ev, sportFx, snap);
    this.sport.onFrame?.(snap, sportFx);
    view.update(snap, dt, !inGame);
    return events.length > 0;
  }
}

export type SportMatches = { readonly [K in MinigameId]: SportMatch<K> };

export function createSportMatches(): SportMatches {
  const ids = Object.keys(SPORTS) as MinigameId[];
  return Object.fromEntries(ids.map((id) => [id, new SportMatch(id)])) as unknown as SportMatches;
}

/** Sport that handles a given message type, e.g. `DART_RELEASE` → `darts`. */
export const ACTION_OWNERS: ReadonlyMap<CtrlMessage['type'], MinigameId> = new Map(
  (Object.keys(SPORTS) as MinigameId[]).flatMap((id) =>
    (Object.keys(SPORTS[id].actions) as CtrlMessage['type'][]).map((type) => [type, id] as const),
  ),
);
