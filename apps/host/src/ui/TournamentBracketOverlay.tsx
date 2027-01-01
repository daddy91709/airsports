import { type TournamentBracketMatch, type TournamentBracketSlot, type TournamentBracketState, isBracketPhase } from '@airsports/game-core';
import { getThemeColorById } from '@airsports/protocol';
import { type Accent, accentButton, LeaderCrown } from './hudKit.js';
import { FoodIcon, TrophyIcon } from './HubArtwork.js';
import type { HudProps } from './hudState.js';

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
        <div class="flex items-center justify-between px-3 py-1.5 border border-dashed border-paper/30 text-xs text-slate-400 italic">
          <span>{match.isBye ? 'BYE (Advances)' : 'TBD'}</span>
          <span>–</span>
        </div>
      );
    }
    const tc = getThemeColorById(slot.themeColor);
    return (
      <div
        class={`flex items-center justify-between px-3 py-1.5 rounded-sm border text-xs font-extrabold ${
          isWinner
            ? 'bg-emerald-500/20 border-emerald-400/70 text-white'
            : 'bg-slate-900/85 border-slate-700/80 text-slate-200'
        }`}
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <FoodIcon id={slot.characterId} className="w-5 h-5 shrink-0" />
          <span class="truncate" style={{ color: tc.hex }}>
            <LeaderCrown player={slot} leaderPlayerId={leaderPlayerId} />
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
      class={`p-3 border-2 ${
        isCurrent
          ? 'bg-black/50 border-mustard'
          : 'bg-black/30 border-paper/20'
      }`}
    >
      <div class="flex items-center justify-between mb-2">
        <span class="text-[10px] font-display uppercase tracking-widest text-amber-300">
          {match.label}
        </span>
        <span
          class={`text-[9px] font-display uppercase px-2 py-0.5 ${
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

/** Bracket shown before every match of a tournament and, with the champion, at its end. */
export function TournamentBracketOverlay(props: {
  hud: HudProps;
  snapshot: { tournament: TournamentBracketState | null; phase: string; isGameFinished: boolean };
  subtitle: string;
  championLabel: string;
  nextMatchLabel: string;
  accent?: Accent;
}) {
  const { hud, subtitle, championLabel, nextMatchLabel, accent = 'amber' } = props;
  const { tournament, phase, isGameFinished } = props.snapshot;
  if (!tournament || !(isBracketPhase(phase) || isGameFinished)) return null;
  const { leaderPlayerId } = hud;

  const championSlot = tournament.championId
    ? ([
        tournament.matches[2].p1,
        tournament.matches[2].p2,
        tournament.matches[0].p1,
        tournament.matches[0].p2,
      ].find((s) => s?.playerId === tournament.championId) ?? null)
    : null;

  return (
    <div class="board relative z-20 self-center my-auto pointer-events-auto w-full max-w-3xl border-amber-300/80 p-6">
      <div class="text-center mb-4">
        <div class="text-[11px] font-display tracking-[0.22em] text-amber-300 uppercase">
          {isGameFinished
            ? 'TOURNAMENT COMPLETE'
            : phase === 'bracket_intro'
              ? subtitle
              : 'UPDATED TOURNAMENT BRACKET'}
        </div>
        <h2 class="text-2xl sm:text-3xl font-display text-white mt-0.5">
          {isGameFinished && championSlot
            ? `${championSlot.name} is Champion!`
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

        <div class="w-8 h-32 border-y-2 border-r-2 border-mustard" />

        <div class="flex flex-col gap-3">
          <BracketMatchCard
            match={tournament.matches[2]}
            isCurrent={!isGameFinished && tournament.currentMatchIndex === 2}
            leaderPlayerId={leaderPlayerId}
          />
          {isGameFinished && championSlot && (
            <div class="p-3 bg-ketchup border-2 border-mustard text-center">
              <div class="text-[10px] font-display uppercase tracking-widest text-amber-200">
                {championLabel}
              </div>
              <div class="text-lg font-display text-white flex items-center justify-center gap-2">
                <TrophyIcon className="w-5 h-5" />
                <FoodIcon id={championSlot.characterId} className="w-6 h-6" />
                {championSlot.name}
              </div>
            </div>
          )}
        </div>
      </div>

      <div class="mt-5 flex items-center justify-center gap-3">
        {isGameFinished ? (
          <>
            <button onClick={hud.onResetGame} class={`btn px-5 py-2.5 text-sm ${accentButton(accent)}`}>
              New Tournament
            </button>
            <button onClick={hud.onReturnToHub} class="btn px-5 py-2.5 bg-white/90 hover:bg-white text-slate-900 text-sm">
              Main Menu
            </button>
          </>
        ) : (
          <>
            <span class="text-xs font-bold text-slate-300">
              Starting in {Math.max(1, Math.ceil(tournament.autoAdvanceSec))}s...
            </span>
            <button
              onClick={hud.onAdvanceBracket}
              class="btn px-5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm"
            >
              Start Match Now →
            </button>
          </>
        )}
      </div>
    </div>
  );
}
