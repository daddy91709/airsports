import {
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  type MinigameId,
  type MinigameSpec,
  type PlayerSummary,
  getCharacterById,
  getMinigameById,
  getThemeColorById,
} from '@airsports/protocol';
import type { PlayerWinRecord } from '@airsports/game-core';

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
  muted: boolean;
  showTelemetry: boolean;
  fps: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onSelectChannel: (spec: MinigameSpec) => void;
  onOpenQrModal: () => void;
  onToggleMute: () => void;
}

function ChannelPreviewArt({ id }: { id: MinigameId }) {
  switch (id) {
    case 'bowling':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <defs>
            <linearGradient id="laneWood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#fef08a" />
              <stop offset="55%" stop-color="#f59e0b" />
              <stop offset="100%" stop-color="#b45309" />
            </linearGradient>
          </defs>
          <polygon points="88,18 152,18 228,120 12,120" fill="url(#laneWood)" />
          <line x1="120" y1="18" x2="120" y2="120" stroke="#fef3c7" stroke-width="2" stroke-dasharray="6 6" opacity="0.65" />
          {/* 10 tiny pins */}
          {[
            [120, 26], [112, 32], [128, 32], [104, 38], [120, 38], [136, 38],
          ].map(([cx, cy], i) => (
            <g key={i}>
              <rect x={cx! - 3} y={cy! - 10} width="6" height="14" rx="3" fill="#ffffff" />
              <rect x={cx! - 3} y={cy! - 5} width="6" height="2.2" fill="#ef4444" />
            </g>
          ))}
          {/* Animated bowling ball curving down lane */}
          <g class="animate-bounce">
            <circle cx="120" cy="86" r="18" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.5" />
            <circle cx="115" cy="79" r="2.2" fill="#0f172a" />
            <circle cx="122" cy="78" r="2.2" fill="#0f172a" />
            <circle cx="119" cy="84" r="2.4" fill="#0f172a" />
          </g>
        </svg>
      );
    case 'chambara':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <ellipse cx="120" cy="96" rx="74" ry="18" fill="#b45309" stroke="#dc2626" stroke-width="5" />
          <g class="animate-pulse">
            <line x1="78" y1="84" x2="154" y2="24" stroke="#38bdf8" stroke-width="9" stroke-linecap="round" />
            <line x1="162" y1="84" x2="86" y2="24" stroke="#fb7185" stroke-width="9" stroke-linecap="round" />
            <circle cx="120" cy="54" r="10" fill="#fef08a" />
          </g>
        </svg>
      );
    case 'darts':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <circle cx="120" cy="60" r="44" fill="#1e293b" stroke="#f8fafc" stroke-width="4" />
          <circle cx="120" cy="60" r="32" fill="#e11d48" />
          <circle cx="120" cy="60" r="21" fill="#f8fafc" />
          <circle cx="120" cy="60" r="11" fill="#16a34a" />
          <circle cx="120" cy="60" r="5" fill="#fbbf24" class="animate-pulse" />
          <line x1="176" y1="22" x2="124" y2="57" stroke="#f8fafc" stroke-width="4" stroke-linecap="round" />
          <polygon points="172,18 186,16 178,29" fill="#38bdf8" />
        </svg>
      );
    case 'pingpong':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <polygon points="48,36 192,36 222,102 18,102" fill="#0369a1" stroke="#f8fafc" stroke-width="3" />
          <line x1="120" y1="36" x2="120" y2="102" stroke="#ffffff" stroke-width="2.5" opacity="0.85" />
          <line x1="34" y1="68" x2="206" y2="68" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="4 2" />
          <circle cx="92" cy="48" r="7" fill="#fef08a" class="animate-bounce" />
          <ellipse cx="164" cy="76" rx="18" ry="14" transform="rotate(-22 164 76)" fill="#ef4444" stroke="#f8fafc" stroke-width="2" />
        </svg>
      );
    case 'tennis':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <polygon points="48,22 192,22 224,108 16,108" fill="#0284c7" stroke="#f8fafc" stroke-width="3" />
          <line x1="32" y1="65" x2="208" y2="65" stroke="#ffffff" stroke-width="4" />
          <line x1="120" y1="22" x2="120" y2="108" stroke="#bae6fd" stroke-width="2" />
          <circle cx="88" cy="46" r="8" fill="#a3e635" stroke="#ffffff" stroke-width="2" />
          <circle cx="152" cy="84" r="9" fill="#bef264" stroke="#ffffff" stroke-width="2" class="animate-bounce" />
        </svg>
      );
    case 'airhockey':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="44" y="16" width="152" height="88" rx="14" fill="#0c4a6e" stroke="#22d3ee" stroke-width="4" />
          <line x1="120" y1="16" x2="120" y2="104" stroke="#22d3ee" stroke-width="3" />
          <circle cx="120" cy="60" r="16" fill="none" stroke="#f472b6" stroke-width="3" />
          <circle cx="82" cy="60" r="11" fill="#38bdf8" stroke="#f8fafc" stroke-width="2.5" />
          <circle cx="158" cy="60" r="11" fill="#fb7185" stroke="#f8fafc" stroke-width="2.5" />
          <circle cx="120" cy="46" r="7" fill="#fde047" class="animate-ping" />
        </svg>
      );
    case 'clayshooting':
      return (
        <svg viewBox="0 0 240 120" class="w-full h-full">
          <rect x="0" y="0" width="240" height="82" fill="#38bdf8" />
          <rect x="0" y="82" width="240" height="38" fill="#4d7c0f" />
          <ellipse cx="90" cy="40" rx="22" ry="7" fill="#fb923c" stroke="#fef08a" stroke-width="2.5" class="animate-bounce" />
          <ellipse cx="164" cy="30" rx="18" ry="6" fill="#facc15" stroke="#ffffff" stroke-width="2" />
          <circle cx="120" cy="46" r="16" fill="none" stroke="#ffffff" stroke-width="2.5" />
          <line x1="100" y1="46" x2="140" y2="46" stroke="#ffffff" stroke-width="2" />
          <line x1="120" y1="26" x2="120" y2="66" stroke="#ffffff" stroke-width="2" />
          <circle cx="120" cy="46" r="3" fill="#f97316" />
        </svg>
      );
    default: {
      const spec = getMinigameById(id);
      return (
        <div class="w-full h-full flex items-center justify-center">
          <div class="text-6xl drop-shadow-[0_8px_16px_rgba(0,0,0,0.28)] select-none">
            {spec.emoji}
          </div>
        </div>
      );
    }
  }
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
    muted,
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
    <div class="fixed inset-0 flex flex-col justify-between bg-gradient-to-b from-[#e8f4fc] via-[#f1f5f9] to-[#dbeafe] text-slate-900 pointer-events-auto overflow-hidden select-none z-20">
      {/* Subtle horizontal sheen stripes */}
      <div
        class="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(255,255,255,0.55) 0px, rgba(255,255,255,0.55) 2px, transparent 2px, transparent 6px)',
        }}
      />

      {/* Top Bar */}
      <div class="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-3.5 pb-1.5">
        <div class="flex items-center gap-3">
          <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 text-white font-black tracking-wider text-sm shadow-sm">
            AIRSPORTS
          </span>
          <span class="text-xs font-black uppercase tracking-[0.16em] text-sky-700">
            Party Game Hub
          </span>
          {roomCode && (
            <button
              onClick={onOpenQrModal}
              class="px-3 py-1 rounded-full bg-white/85 hover:bg-white border border-sky-200 text-slate-700 text-xs font-extrabold tracking-widest shadow-sm cursor-pointer"
            >
              ROOM {roomCode} • {onlineCount}/{connectedPlayers.length}
            </button>
          )}
        </div>

        <div class="flex items-center gap-2">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-lg bg-white/80 border border-slate-200 text-slate-500 font-mono text-[11px] font-bold">
              {fps} FPS
            </span>
          )}
          <button
            onClick={onOpenQrModal}
            class="px-3.5 py-1.5 rounded-full bg-sky-500 hover:bg-sky-400 text-white font-extrabold text-xs shadow-sm cursor-pointer"
          >
            + Add Player (QR)
          </button>
          <button
            onClick={onToggleMute}
            class="px-3 py-1.5 rounded-full bg-white/85 hover:bg-white border border-slate-300 text-slate-700 font-bold text-xs shadow-sm cursor-pointer"
          >
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
        </div>
      </div>

      {/* Voting / Countdown Status Pill */}
      <div class="relative z-10 flex justify-center px-4 min-h-[44px] items-center">
        {countdownSec !== null && countdownGameId ? (
          <div class="px-6 py-1.5 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400 border-2 border-white shadow-[0_6px_28px_rgba(245,158,11,0.5)] text-slate-950 font-black text-base sm:text-lg tracking-wide flex items-center gap-2.5 animate-pulse">
            <span>
              Launching {getMinigameById(countdownGameId).name} in {Math.max(1, Math.ceil(countdownSec))}...
            </span>
          </div>
        ) : toast ? (
          <div class="px-5 py-1.5 rounded-full bg-slate-900/90 text-white font-extrabold text-xs sm:text-sm shadow-lg">
            {toast}
          </div>
        ) : isTie ? (
          <div class="px-5 py-1.5 rounded-full bg-rose-100 border-2 border-rose-300 text-rose-800 font-extrabold text-xs sm:text-sm shadow-sm">
            Tie vote! Switch votes or Party Host can override on phone
          </div>
        ) : (
          <div class="px-5 py-1.5 rounded-full bg-white/85 border border-sky-200 text-slate-700 font-extrabold text-xs sm:text-sm shadow-sm flex items-center gap-2">
            <span class="text-sky-600">👆 Point &amp; vote!</span>
            <span class="text-slate-400">•</span>
            <span>
              Votes: <strong class="text-slate-900">{votedCount}/{totalVoters}</strong>
            </span>
            <span class="text-slate-400">•</span>
            <span class="text-amber-700">👑 Host can launch anytime</span>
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
          class={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border-2 text-2xl font-black transition-all shrink-0 cursor-pointer ${
            page <= 0
              ? 'opacity-30 bg-white/50 border-slate-300 text-slate-400 cursor-not-allowed'
              : hoveredPrev
                ? 'scale-110 bg-sky-400 border-white text-white shadow-[0_0_24px_rgba(56,189,248,0.8)]'
                : 'bg-white/90 hover:bg-sky-50 border-sky-300 text-sky-600 shadow-lg'
          }`}
        >
          ◀
        </button>

        {/* 4x2 Game Channels Grid */}
        <div class="w-full max-w-5xl grid grid-cols-4 grid-rows-2 gap-3 sm:gap-4 h-full max-h-[390px]">
          {pageGames.map((spec) => {
            const hoverers = pointers.filter((p) => p.visible && p.hoveredGameId === spec.id);
            const voters = votesByGame.get(spec.id) ?? [];
            const isLaunching = countdownGameId === spec.id && countdownSec !== null;
            return (
              <button
                key={spec.id}
                data-hub-game={spec.id}
                onClick={() => onSelectChannel(spec)}
                class={`group relative rounded-[1.5rem] overflow-hidden border-[3px] flex flex-col justify-between text-left transition-all duration-150 cursor-pointer ${
                  isLaunching
                    ? 'scale-[1.04] border-amber-400 shadow-[0_0_32px_rgba(251,191,36,0.75)]'
                    : hoverers.length > 0
                      ? 'scale-[1.03] border-sky-400 shadow-[0_0_26px_rgba(56,189,248,0.6)]'
                      : spec.playable
                        ? 'border-white shadow-[0_8px_22px_rgba(14,116,144,0.2)] hover:scale-[1.02]'
                        : 'border-white/80 opacity-88 shadow-[0_6px_16px_rgba(15,23,42,0.12)] hover:opacity-100'
                }`}
                style={{
                  background: `linear-gradient(155deg, ${spec.bgFrom} 0%, ${spec.bgTo} 100%)`,
                }}
              >
                {/* Live Animated Preview Area */}
                <div class="relative flex-1 min-h-0 overflow-hidden">
                  <ChannelPreviewArt id={spec.id} />

                  {/* Playable / Coming Soon Badge */}
                  <span
                    class={`absolute top-2 left-2 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow-sm ${
                      spec.playable
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-900/65 text-slate-100 border border-white/25'
                    }`}
                  >
                    {spec.playable ? 'PLAY NOW' : 'SOON'}
                  </span>

                  {/* Voter Food Avatar Chips */}
                  {voters.length > 0 && (
                    <div class="absolute top-2 right-2 flex items-center -space-x-1.5">
                      {voters.map((v) => (
                        <span
                          key={v.playerId}
                          class="w-7 h-7 rounded-full flex items-center justify-center text-sm bg-white border-2 shadow-md"
                          style={{ borderColor: getThemeColorById(v.themeColor).hex }}
                          title={`${v.name} voted ${spec.name}`}
                        >
                          {getCharacterById(v.characterId).emoji}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Subtle glass highlight across top half */}
                  <div class="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                </div>

                {/* Channel Footer Plate */}
                <div class="bg-white/95 px-3 py-1.5 flex items-center justify-between border-t border-white">
                  <div class="min-w-0">
                    <div class="text-sm font-black text-slate-900 leading-tight truncate">
                      {spec.name}
                    </div>
                    <div class="text-[10px] font-bold text-slate-500 truncate">
                      {spec.tagline}
                    </div>
                  </div>
                  <span class="text-[9px] font-extrabold text-slate-400 shrink-0 ml-1">
                    {spec.playersLabel.replace(' Players', 'P')}
                  </span>
                </div>
              </button>
            );
          })}

          {/* Frosted Empty Static Channel Slots to fill out 4x2 grid */}
          {Array.from({ length: emptySlotCount }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              class="rounded-[1.5rem] border-2 border-slate-300/70 bg-gradient-to-br from-slate-200/80 to-slate-300/60 flex items-center justify-center shadow-inner"
            >
              <span class="text-xs font-black tracking-[0.2em] text-slate-400 uppercase">
                AirSports
              </span>
            </div>
          ))}
        </div>

        {/* Next Page Arrow */}
        <button
          data-hub-target="next-page"
          onClick={onNextPage}
          disabled={page >= totalPages - 1}
          aria-label="Next page"
          class={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border-2 text-2xl font-black transition-all shrink-0 cursor-pointer ${
            page >= totalPages - 1
              ? 'opacity-30 bg-white/50 border-slate-300 text-slate-400 cursor-not-allowed'
              : hoveredNext
                ? 'scale-110 bg-sky-400 border-white text-white shadow-[0_0_24px_rgba(56,189,248,0.8)]'
                : 'bg-white/90 hover:bg-sky-50 border-sky-300 text-sky-600 shadow-lg'
          }`}
        >
          ▶
        </button>
      </div>

      {/* Page Indicator Dots */}
      <div class="relative z-10 flex items-center justify-center gap-2 pb-1">
        {Array.from({ length: totalPages }).map((_, idx) => (
          <div
            key={`dot-${idx}-${page === idx ? 'on' : 'off'}`}
            class={`h-2 rounded-full ${
              idx === page ? 'w-7 bg-sky-500 shadow-sm' : 'w-2 bg-slate-300'
            }`}
          />
        ))}
        <span class="text-[11px] font-extrabold text-slate-500 ml-1">
          Page {page + 1} / {totalPages}
        </span>
      </div>

      {/* Bottom Curved Party Leaderboard Dock (Top 4 Players + Per-Minigame Wins + Crown) */}
      <div class="relative z-10 mx-auto w-full max-w-6xl px-4 pb-3">
        <div class="rounded-t-[2rem] rounded-b-2xl bg-white/92 backdrop-blur-xl border-2 border-white shadow-[0_-6px_30px_rgba(14,116,144,0.14)] px-4 sm:px-6 py-2.5">
          <div class="grid grid-cols-4 gap-2.5 sm:gap-3.5">
            {[0, 1, 2, 3].map((slotIdx) => {
              const rec = leaderboard[slotIdx];
              if (!rec) {
                return (
                  <div
                    key={`empty-seat-${slotIdx}`}
                    class="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-center gap-2 text-slate-400 text-xs font-bold min-h-[70px]"
                  >
                    <span>Seat {slotIdx + 1}</span>
                    <span class="text-[10px]">• Scan QR</span>
                  </div>
                );
              }
              const charSpec = getCharacterById(rec.characterId);
              const themeSpec = getThemeColorById(rec.themeColor);
              const isCrownLeader = rec.playerId === leaderPlayerId;
              const isHost = rec.playerId === partyHostId;
              const voteId = votes[rec.playerId];
              const voteSpec = voteId ? getMinigameById(voteId) : null;
              const gameWinEntries = Object.entries(rec.winsByGame) as Array<[MinigameId, number]>;

              return (
                <div
                  key={rec.playerId}
                  class={`relative rounded-2xl px-3 py-2 border-2 flex items-center gap-2.5 transition-all min-h-[70px] ${
                    isCrownLeader
                      ? 'bg-gradient-to-r from-amber-50 via-yellow-50 to-white border-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.35)]'
                      : 'bg-slate-50/90 border-slate-200'
                  }`}
                  style={{ borderLeftWidth: '5px', borderLeftColor: themeSpec.hex }}
                >
                  {/* Rank & Avatar + Golden Crown for #1 Leader */}
                  <div class="relative shrink-0">
                    {isCrownLeader && (
                      <span
                        class="absolute -top-3.5 left-1/2 -translate-x-1/2 text-lg leading-none drop-shadow animate-bounce"
                        title="Party Champion"
                      >
                        👑
                      </span>
                    )}
                    <div
                      class="w-11 h-11 rounded-full bg-white border-2 flex items-center justify-center text-2xl shadow-sm"
                      style={{ borderColor: themeSpec.hex }}
                    >
                      {charSpec.emoji}
                    </div>
                    <span class="absolute -bottom-1 -right-1 px-1 rounded-full bg-slate-900 text-white text-[9px] font-black">
                      #{slotIdx + 1}
                    </span>
                  </div>

                  {/* Player Info, Total Wins & Per-Minigame Win Breakdown */}
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1">
                      <span class="text-xs font-black text-slate-900 truncate">{rec.name}</span>
                      {isHost && (
                        <span class="px-1 py-0 rounded bg-amber-100 text-amber-700 text-[8px] font-black">
                          HOST
                        </span>
                      )}
                    </div>

                    <div class="flex items-center flex-wrap gap-1 mt-0.5">
                      <span class="px-1.5 py-0.5 rounded-full bg-amber-400/25 border border-amber-400/50 text-amber-900 text-[10px] font-black leading-none">
                        🏆 {rec.totalWins}
                      </span>
                      {gameWinEntries.map(([gid, count]) => (
                        <span
                          key={gid}
                          class="px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[10px] font-extrabold leading-none"
                          title={`${getMinigameById(gid).name}: ${count} win${count === 1 ? '' : 's'}`}
                        >
                          {getMinigameById(gid).emoji} {count}
                        </span>
                      ))}
                    </div>

                    <div class="text-[9px] font-bold text-slate-500 mt-0.5 truncate">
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
      <div class="pointer-events-none fixed inset-0 z-40 overflow-hidden">
        {pointers.map((ptr) => {
          if (!ptr.visible) return null;
          const themeSpec = getThemeColorById(ptr.themeColor);
          const charSpec = getCharacterById(ptr.characterId);
          return (
            <div
              key={ptr.playerId}
              data-hub-hand={ptr.playerId}
              class="absolute will-change-transform"
              style={{
                left: `${ptr.x * 100}%`,
                top: `${ptr.y * 100}%`,
                transform: `translate(-24%, -10%) rotate(${ptr.tiltRad}rad)`,
                transition: 'left 45ms linear, top 45ms linear, transform 60ms linear',
              }}
            >
              <div class="relative w-12 h-14 drop-shadow-[0_6px_12px_rgba(15,23,42,0.4)]">
                {/* Crisp white gloved pointing hand with player color outline */}
                <svg viewBox="0 0 64 76" class="w-full h-full">
                  <path
                    d="M20 34V11c0-4 3-7 7-7s7 3 7 7v17h4c3.5 0 6 2.5 6 6v2h3c3.5 0 6 2.5 6 6v3c3 0 5.5 2.5 5.5 5.5v10c0 9-7.5 16.5-16.5 16.5H28c-7 0-12.5-4.5-15.5-11L6.5 48c-1.8-3.8-.5-8.2 3-9.8 3.2-1.5 6.8-.4 8.7 2.5L20 43.5V34z"
                    fill="#ffffff"
                    stroke={themeSpec.hex}
                    stroke-width="4.5"
                    stroke-linejoin="round"
                  />
                  {/* Glove knuckle lines */}
                  <path
                    d="M27 32v10M35 33v9M43 37v7"
                    stroke={themeSpec.hex}
                    stroke-width="2.5"
                    stroke-linecap="round"
                    opacity="0.55"
                  />
                </svg>
                {/* Player Slot + Food Emoji Badge on Wrist */}
                <div
                  class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-black flex items-center gap-0.5 shadow-md whitespace-nowrap border border-white"
                  style={{ backgroundColor: themeSpec.hex }}
                >
                  <span>P{ptr.slot}</span>
                  <span class="text-[11px] leading-none">{charSpec.emoji}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
