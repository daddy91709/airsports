import {
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  getMinigameById,
  getThemeColorById,
} from '@airsports/protocol';
import type { PlayerWinRecord } from '@airsports/game-core';
import {
  ChannelPreviewArt,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrownIcon,
  FoodIcon,
  Logo,
  PointerIcon,
  SportMiniIcon,
  TrophyIcon,
} from './HubArtwork.js';
import type { AudioLevel } from '../audio/AudioEngine.js';
import { type SportRecords, formatRecord } from '../game/records.js';
import { AudioButton } from './AudioButton.js';
import { PointerHandLayer } from './PointerHandLayer.js';
import { HUB_HAND_ATTR } from './PointerHands.js';
import type { HubPointerView } from './hudState.js';

export interface PartyHubProps {
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  page: number;
  totalPages: number;
  votes: Readonly<Record<string, MinigameId>>;
  votedCount: number;
  totalVoters: number;
  isTie: boolean;
  countdownSec: number | null;
  countdownGameId: MinigameId | null;
  toast: string | null;
  pointers: readonly HubPointerView[];
  leaderboard: readonly PlayerWinRecord[];
  leaderPlayerId: string | null;
  records: SportRecords;
  audioLevel: AudioLevel;
  showTelemetry: boolean;
  fps: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onSelectChannel: (spec: MinigameSpec) => void;
  onOpenQrModal: () => void;
  onToggleMute: () => void;
}

export function PartyHub(props: PartyHubProps) {
  const {
    roomCode,
    connectedPlayers,
    partyHostId,
    page,
    totalPages,
    votes,
    votedCount,
    totalVoters,
    isTie,
    countdownSec,
    countdownGameId,
    toast,
    pointers,
    leaderboard,
    leaderPlayerId,
    records,
    audioLevel,
    showTelemetry,
    fps,
    onPrevPage,
    onNextPage,
    onSelectChannel,
    onOpenQrModal,
    onToggleMute,
  } = props;

  const startIdx = page * HUB_CHANNELS_PER_PAGE;
  const pageGames = MINIGAME_CATALOG.slice(startIdx, startIdx + HUB_CHANNELS_PER_PAGE);
  const emptySlotCount = Math.max(0, HUB_CHANNELS_PER_PAGE - pageGames.length);

  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const hoveredPrev = pointers.some((p) => p.visible && p.hoveredTarget === 'prev-page');
  const hoveredNext = pointers.some((p) => p.visible && p.hoveredTarget === 'next-page');

  const votesByGame = new Map<MinigameId, PlayerSummary[]>();
  for (const p of connectedPlayers) {
    if (!p.connected) continue;
    const v = votes[p.playerId];
    if (!v) continue;
    const arr = votesByGame.get(v) ?? [];
    arr.push(p);
    votesByGame.set(v, arr);
  }

  return (
    <div class="fixed inset-0 flex flex-col justify-between tablecloth text-ink pointer-events-auto overflow-hidden select-none z-20">
      {/* Top Bar */}
      <div class="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-3.5 pb-1.5">
        <div class="flex items-center gap-3">
          <Logo />
          {roomCode && (
            <button
              onClick={onOpenQrModal}
              class="btn px-3 py-1 bg-paper text-sm tracking-wide"
            >
              ROOM {roomCode} • {onlineCount}/{connectedPlayers.length}
            </button>
          )}
        </div>

        <div class="flex items-center gap-2">
          {showTelemetry && (
            <span class="px-2.5 py-1 bg-paper font-mono text-[11px] font-bold">
              {fps} FPS
            </span>
          )}
          <button
            onClick={onOpenQrModal}
            class="btn px-3.5 py-1.5 bg-basil text-white text-xs"
          >
            + Add Player (QR)
          </button>
          <AudioButton level={audioLevel} onClick={onToggleMute} class="btn px-3 py-1.5 bg-paper text-xs" />
        </div>
      </div>

      {/* Voting / Countdown Status Pill */}
      <div class="relative z-10 flex justify-center px-4 min-h-[44px] items-center">
        {countdownSec !== null && countdownGameId ? (
          <div class="sticker px-6 py-1.5 bg-mustard font-display text-xl">
            <span>
              Launching {getMinigameById(countdownGameId).name} in {Math.max(1, Math.ceil(countdownSec))}...
            </span>
          </div>
        ) : toast ? (
          <div class="sticker px-5 py-1.5 bg-ink text-paper font-display text-sm">
            {toast}
          </div>
        ) : isTie ? (
          <div class="sticker px-5 py-1.5 bg-ketchup text-white font-display text-sm">
            Tie vote! Switch votes or Party Host can override on phone
          </div>
        ) : (
          <div class="px-5 py-1.5 bg-ink text-paper font-display text-sm sm:text-base flex items-center gap-2.5">
            <span class="inline-flex items-center gap-1">
              <PointerIcon className="w-3.5 h-3.5" />
              Point &amp; vote!
            </span>
            <span class="text-paper/40">•</span>
            <span>
              Votes: <strong class="font-normal text-mustard">{votedCount}/{totalVoters}</strong>
            </span>
            <span class="text-paper/40">•</span>
            <span class="text-mustard inline-flex items-center gap-1">
              <CrownIcon className="w-3.5 h-3.5" />
              Host can launch anytime
            </span>
          </div>
        )}
      </div>

      {/* Main Game Channel Grid with Left/Right Page Arrows */}
      <div class="relative z-10 flex-1 min-h-0 flex items-center justify-center gap-3 sm:gap-5 px-3 sm:px-6 py-1">
        {/* Previous Page Arrow */}
        <button
          data-hub-target="prev-page"
          onClick={onPrevPage}
          disabled={page <= 0}
          aria-label="Previous page"
          class={`btn w-12 h-14 sm:w-14 sm:h-16 flex items-center justify-center shrink-0 ${
            page <= 0 ? 'opacity-30' : hoveredPrev ? 'scale-110 bg-mustard' : 'bg-paper'
          }`}
        >
          <ChevronLeftIcon className="w-6 h-6" />
        </button>

        {/* 4x2 Game Channels Grid */}
        <div class="w-full max-w-5xl grid grid-cols-4 grid-rows-2 gap-3 sm:gap-4 h-full max-h-[390px]">
          {pageGames.map((spec) => {
            const hoverers = pointers.filter((p) => p.visible && p.hoveredGameId === spec.id);
            const voters = votesByGame.get(spec.id) ?? [];
            const record = records[spec.id];
            const isLaunching = countdownGameId === spec.id && countdownSec !== null;
            return (
              <button
                key={spec.id}
                data-hub-game={spec.id}
                onClick={() => onSelectChannel(spec)}
                class={`relative overflow-hidden rounded-[4px_12px_6px_10px] border-[3px] border-ink flex flex-col justify-between text-left transition-transform duration-150 cursor-pointer ${
                  isLaunching
                    ? 'scale-[1.05] -rotate-1 shadow-[0_0_0_5px_var(--color-mustard)]'
                    : hoverers.length > 0
                      ? 'scale-[1.04] -rotate-1 shadow-[0_0_0_5px_var(--color-ketchup)]'
                      : 'shadow-[5px_6px_0_var(--color-ink)]'
                }`}
                style={{
                  background: `linear-gradient(155deg, ${spec.bgFrom} 0%, ${spec.bgTo} 100%)`,
                }}
              >
                {/* Live Animated Preview Area */}
                <div class="relative flex-1 min-h-0 overflow-hidden">
                  <ChannelPreviewArt id={spec.id} />
                  {!spec.playable && (
                    <span class="absolute top-2 left-2 px-2 py-0.5 bg-ink text-paper text-[10px] font-display">SOON</span>
                  )}

                  {/* Voter Food Avatar Chips */}
                  {voters.length > 0 && (
                    <div class="absolute top-2 right-2 flex items-center -space-x-1.5">
                      {voters.map((v) => (
                          <span
                            key={v.playerId}
                            class="w-7 h-7 rounded-full flex items-center justify-center bg-white border-2"
                            style={{ borderColor: getThemeColorById(v.themeColor).hex }}
                            title={`${v.name} voted ${spec.name}`}
                          >
                            <FoodIcon id={v.characterId} className="w-4 h-4" />
                          </span>
                      ))}
                    </div>
                  )}                </div>

                {/* Channel Footer Plate */}
                <div class="w-full bg-paper px-3 py-1.5 border-t-[3px] border-ink">
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="text-lg font-display leading-tight truncate">{spec.name}</span>
                    <span class="text-xs font-display text-ink/50 shrink-0">
                      {spec.playersLabel.replace(' Players', 'P')}
                    </span>
                  </div>
                  <div class="flex items-center gap-1 text-[11px] font-bold leading-tight">
                    {record ? (
                      <>
                        <TrophyIcon className="w-3.5 h-3.5 shrink-0" />
                        <span class="truncate text-ketchup">
                          {formatRecord(spec.id, record)} • {record.holder}
                        </span>
                      </>
                    ) : (
                      <span class="truncate text-ink/60">{spec.tagline}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}

          {/* Empty places of the last page */}
          {Array.from({ length: emptySlotCount }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              class="rounded-[4px_12px_6px_10px] border-[3px] border-dashed border-ink/25"
            />
          ))}
        </div>

        {/* Next Page Arrow */}
        <button
          data-hub-target="next-page"
          onClick={onNextPage}
          disabled={page >= totalPages - 1}
          aria-label="Next page"
          class={`btn w-12 h-14 sm:w-14 sm:h-16 flex items-center justify-center shrink-0 ${
            page >= totalPages - 1 ? 'opacity-30' : hoveredNext ? 'scale-110 bg-mustard' : 'bg-paper'
          }`}
        >
          <ChevronRightIcon className="w-6 h-6" />
        </button>
      </div>

      {/* Page Indicator Dots */}
      <div class="relative z-10 flex items-center justify-center gap-2 pb-1">
        {Array.from({ length: totalPages }).map((_, idx) => (
          <div
            key={`dot-${idx}-${page === idx ? 'on' : 'off'}`}
            class={`h-2.5 border-2 border-ink ${
              idx === page ? 'w-8 bg-ketchup' : 'w-2.5 bg-paper'
            }`}
          />
        ))}
        <span class="px-2 bg-paper text-xs font-display ml-1">
          Page {page + 1} / {totalPages}
        </span>
      </div>

      {/* Party Leaderboard Dock (Top 4 Players + Per-Minigame Wins + Crown) */}
      <div class="relative z-10 mx-auto w-full max-w-6xl px-4 pb-3">
        <div>
          <div class="grid grid-cols-4 gap-2.5 sm:gap-3.5">
            {[0, 1, 2, 3].map((slotIdx) => {
              const rec = leaderboard[slotIdx];
              if (!rec) {
                return (
                  <div
                    key={`empty-seat-${slotIdx}`}
                    class="border-2 border-dashed border-ink/35 px-3 py-2 flex items-center justify-center gap-2 text-ink/60 text-sm font-display min-h-[78px]"
                  >
                    <span>Seat {slotIdx + 1}</span>
                    <span class="text-[10px]">• Scan QR</span>
                  </div>
                );
              }
              const themeSpec = getThemeColorById(rec.themeColor);
              const isCrownLeader = rec.playerId === leaderPlayerId;
              const isHost = rec.playerId === partyHostId;
              const voteId = votes[rec.playerId];
              const voteSpec = voteId ? getMinigameById(voteId) : null;
              const gameWinEntries = Object.entries(rec.winsByGame) as Array<[MinigameId, number]>;

              return (
                <div
                  key={rec.playerId}
                  class="relative bg-paper border-t-[6px] shadow-[4px_5px_0_var(--color-ink)] px-3 py-2 flex items-center gap-2.5 min-h-[78px]"
                  style={{ borderTopColor: themeSpec.hex }}
                >
                  {/* Rank & Avatar + Golden Crown for #1 Leader */}
                  <div class="relative shrink-0">
                    {isCrownLeader && (
                      <span
                        class="absolute -top-3.5 left-1/2 -translate-x-1/2 leading-none"
                        title="Party Champion"
                      >
                        <CrownIcon className="w-5 h-5" />
                      </span>
                    )}
                    <div
                      class="w-11 h-11 flex items-center justify-center"
                    >
                      <FoodIcon id={rec.characterId} className="w-10 h-10" />
                    </div>
                    <span class="absolute -bottom-1 -right-1 px-1 bg-ink text-paper text-[10px] font-display">
                      #{slotIdx + 1}
                    </span>
                  </div>

                  {/* Player Info, Total Wins & Per-Minigame Win Breakdown */}
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1">
                      <span class="text-base leading-tight font-display truncate">{rec.name}</span>
                      {isHost && (
                        <span class="px-1 bg-mustard text-[9px] font-display">
                          HOST
                        </span>
                      )}
                    </div>

                    <div class="flex items-center flex-wrap gap-1 mt-0.5">
                      <span class="px-1.5 py-0.5 bg-mustard text-xs font-display leading-none inline-flex items-center gap-0.5">
                        <TrophyIcon className="w-3 h-3" />
                        <span>{rec.totalWins}</span>
                      </span>
                      {gameWinEntries.map(([gid, count]) => (
                        <span
                          key={gid}
                          class="px-1 py-0.5 bg-white text-xs font-display leading-none inline-flex items-center gap-0.5"
                          title={`${getMinigameById(gid).name}: ${count} win${count === 1 ? '' : 's'}`}
                        >
                          <SportMiniIcon id={gid} className="w-3 h-3" />
                          <span>{count}</span>
                        </span>
                      ))}
                    </div>

                    <div class="text-[11px] font-bold text-ink/60 mt-0.5 truncate">
                      {!rec.connected
                        ? 'Reconnecting...'
                        : voteSpec
                          ? `Voted: ${voteSpec.name}`
                          : 'Point & vote...'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Gloved Pointer Hands ("Manine") Overlay */}
      <PointerHandLayer pointers={pointers} attr={HUB_HAND_ATTR} />
    </div>
  );
}
