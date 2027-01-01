import { isBracketPhase } from '@airsports/game-core';
import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';
import { FoodIcon } from './HubArtwork.js';
import type { SportHudProps } from './hudState.js';
import { DuelResult, HudControls, LeaderCrown } from './hudKit.js';

export function PingPongHud(props: SportHudProps<'pingpong'>) {
  const { snapshot, leaderPlayerId } = props;

  const [p0, p1] = snapshot.players;
  const t0 = getThemeColorById(p0.themeColor);
  const t1 = getThemeColorById(p1.themeColor);
  const winner = snapshot.players.find((p) => p.playerId === snapshot.winnerPlayerId) ?? p0;
  const isBracketOverlay = isBracketPhase(snapshot.phase);
  const isSplitScreen = !isBracketOverlay && !p0.isAi && !p1.isAi;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {isSplitScreen && (
        <div class="fixed inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-white/35 pointer-events-none" />
      )}
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="amber" />

        {/* Arcade Match Scoreboard (hidden behind full bracket screen) */}
        {!isBracketOverlay && (
          <div class="board w-full max-w-xl mx-auto flex items-center justify-between border-amber-400/35 px-5 py-2">
            <div class="flex items-center gap-2.5">
              <FoodIcon id={p0.characterId} className="w-7 h-7 shrink-0" />
              <span class="text-sm font-display" style={{ color: t0.hex }}><LeaderCrown player={p0} leaderPlayerId={leaderPlayerId} />{p0.name}</span>
            </div>
            <div class="text-3xl font-display text-white tracking-widest">
              <span class="text-amber-300">{p0.score}</span>
              <span class="text-slate-500 mx-2">–</span>
              <span class="text-sky-300">{p1.score}</span>
            </div>
            <div class="flex items-center gap-2.5">
              <span class="text-sm font-display" style={{ color: t1.hex }}>
                <LeaderCrown player={p1} leaderPlayerId={leaderPlayerId} />{p1.name} {p1.isAi ? '(AI)' : ''}
              </span>
              <FoodIcon id={p1.characterId} className="w-7 h-7 shrink-0" />
            </div>
          </div>
        )}
      </div>

      <TournamentBracketOverlay
        hud={props}
        snapshot={snapshot}
        subtitle="SINGLE-ELIMINATION BRACKET • FIRST TO 11"
        championLabel="Table Tennis Champion"
        nextMatchLabel={`${p0.name} vs ${p1.name}`}
      />

      {!isBracketOverlay && snapshot.lastCallout && !snapshot.isGameFinished && (
        <ArcadeCallout text={snapshot.lastCallout} theme="gold" size="md" />
      )}

      {!snapshot.tournament && snapshot.isGameFinished && (
        <DuelResult
          hud={props}
          accent="amber"
          title="Table Tennis Champion"
          winners={[winner]}
          detail={`${p0.name} ${p0.score} – ${p1.score} ${p1.name}`}
        />
      )}

      <div />
    </div>
  );
}
