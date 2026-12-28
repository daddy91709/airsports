import type {
  TournamentBracketMatch,
  TournamentBracketSlot,
  TournamentBracketState,
} from '@airsports/game-core';
import { getCharacterById, getThemeColorById } from '@airsports/protocol';

interface TournamentBracketOverlayProps {
  tournament: TournamentBracketState;
  phase: 'bracket_intro' | 'bracket_between' | 'game_over' | string;
  isGameFinished: boolean;
  subtitle: string;
  championLabel: string;
  nextMatchLabel: string;
  accentButtonClass?: string;
  leaderPlayerId: string | null;
  onAdvanceBracket?: () => void;
  onResetGame: () => void;
  onReturnToHub: () => void;
}

function BracketMatchCard({
  match,
  isCurrent,
  leaderPlayerId,
}: {
  match: TournamentBracketMatch;
  isCurrent: boolean;
  leaderPlayerId: string | null;
}) {
  const renderSlot = (
    slot: TournamentBracketSlot | null,
    score: number,
    isWinner: boolean,
  ) => {
    if (!slot) {
      return (
        <div class="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-900/60 border border-dashed border-slate-700 text-xs text-slate-400 italic">
          <span>TBD</span>
          <span>–</span>
        </div>
      );
    }
    const ch = getCharacterById(slot.characterId);
    const tc = getThemeColorById(slot.themeColor);
    return (
      <div
        class={`flex items-center justify-between px-3 py-1.5 rounded-lg border text-xs font-extrabold ${
          isWinner
            ? 'bg-emerald-500/20 border-emerald-400/70 text-white'
            : 'bg-slate-900/85 border-slate-700/80 text-slate-200'
        }`}
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <span>{ch.emoji}</span>
          <span class="truncate" style={{ color: tc.hex }}>
            {leaderPlayerId === slot.playerId ? '👑 ' : ''}
            {slot.name}
          </span>
        </div>
        <span class="font-mono text-sm ml-2 text-amber-300">
          {match.isBye ? 'BYE' : match.status === 'pending' ? '–' : score}
        </span>
      </div>
    );
  };

  return (
    <div
      class={`rounded-2xl p-3 backdrop-blur-md border transition-all ${
        isCurrent
          ? 'bg-slate-900/95 border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.35)] scale-[1.02]'
          : 'bg-slate-950/82 border-white/15'
      }`}
    >
      <div class="flex items-center justify-between mb-2">
        <span class="text-[10px] font-black uppercase tracking-widest text-amber-300">
          {match.label}
        </span>
        <span
          class={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
            match.status === 'done'
              ? 'bg-emerald-500/25 text-emerald-300'
              : isCurrent
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-800 text-slate-400'
          }`}
        >
          {match.status === 'done' ? 'Final' : isCurrent ? 'Up Next' : 'Waiting'}
        </span>
      </div>
      <div class="flex flex-col gap-1.5">
        {renderSlot(match.p1, match.p1Score, Boolean(match.winnerId && match.p1?.playerId === match.winnerId))}
        {renderSlot(match.p2, match.p2Score, Boolean(match.winnerId && match.p2?.playerId === match.winnerId))}
      </div>
    </div>
  );
}

export function TournamentBracketOverlay(props: TournamentBracketOverlayProps) {
  const {
    tournament,
    phase,
    isGameFinished,
    subtitle,
    championLabel,
    nextMatchLabel,
    accentButtonClass = 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    leaderPlayerId,
    onAdvanceBracket,
    onResetGame,
    onReturnToHub,
  } = props;

  const championSlot = tournament.championId
    ? ([
        tournament.matches[2].p1,
        tournament.matches[2].p2,
        tournament.matches[0].p1,
        tournament.matches[0].p2,
      ].find((s) => s?.playerId === tournament.championId) ?? null)
    : null;

  return (
    <div class="relative z-20 self-center my-auto pointer-events-auto w-full max-w-3xl bg-slate-950/90 backdrop-blur-lg border-2 border-amber-300/80 rounded-3xl p-6 shadow-2xl">
      <div class="text-center mb-4">
        <div class="text-[11px] font-black tracking-[0.22em] text-amber-300 uppercase">
          {isGameFinished
            ? '🏆 TOURNAMENT COMPLETE'
            : phase === 'bracket_intro'
              ? subtitle
              : 'UPDATED TOURNAMENT BRACKET'}
        </div>
        <h2 class="text-2xl sm:text-3xl font-black text-white mt-0.5">
          {isGameFinished && championSlot
            ? `${getCharacterById(championSlot.characterId).emoji} ${championSlot.name} is Champion!`
            : `Next: ${nextMatchLabel}`}
        </h2>
      </div>

      <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div class="flex flex-col gap-3">
          <BracketMatchCard
            match={tournament.matches[0]}
            isCurrent={!isGameFinished && tournament.currentMatchIndex === 0}
            leaderPlayerId={leaderPlayerId}
          />
          <BracketMatchCard
            match={tournament.matches[1]}
            isCurrent={!isGameFinished && tournament.currentMatchIndex === 1}
            leaderPlayerId={leaderPlayerId}
          />
        </div>

        <div class="w-8 h-32 border-y-2 border-r-2 border-amber-300/60 rounded-r-xl" />

        <div class="flex flex-col gap-3">
          <BracketMatchCard
            match={tournament.matches[2]}
            isCurrent={!isGameFinished && tournament.currentMatchIndex === 2}
            leaderPlayerId={leaderPlayerId}
          />
          {isGameFinished && championSlot && (
            <div class="rounded-2xl p-3 bg-gradient-to-r from-amber-500/25 via-yellow-400/20 to-amber-500/25 border border-amber-300 text-center">
              <div class="text-[10px] font-black uppercase tracking-widest text-amber-200">
                {championLabel}
              </div>
              <div class="text-lg font-black text-white">
                👑 {getCharacterById(championSlot.characterId).emoji} {championSlot.name}
              </div>
            </div>
          )}
        </div>
      </div>

      <div class="mt-5 flex items-center justify-center gap-3">
        {isGameFinished ? (
          <>
            <button onClick={onResetGame} class={`px-5 py-2.5 rounded-full font-black text-sm cursor-pointer ${accentButtonClass}`}>
              New Tournament
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </>
        ) : (
          <>
            <span class="text-xs font-bold text-slate-300">
              Starting in {Math.max(1, Math.ceil(tournament.autoAdvanceSec))}s...
            </span>
            {onAdvanceBracket && (
              <button
                onClick={onAdvanceBracket}
                class="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow cursor-pointer"
              >
                Start Match Now →
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
