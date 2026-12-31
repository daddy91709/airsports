import type { FrisbeePlayerSnapshot } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { ActivePlayerDock, ChampionCard, HudControls, ScoreTable } from './hudKit.js';

export function FrisbeeHud(props: SportHudProps<'frisbee'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.bullseyes - a.bullseyes);
  const windLabel =
    Math.abs(snapshot.hole.windX) < 0.1
      ? 'Calm Breeze'
      : `${snapshot.hole.windX > 0 ? '→' : '←'} ${Math.abs(snapshot.hole.windX * 4).toFixed(1)} kt`;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-amber-300/40 text-amber-200 text-xs font-bold">
              🌬️ {windLabel}
            </span>
          </div>

          <HudControls hud={props} accent="cyan" />
        </div>

        {/* 4-Hole Beach Scoreboard */}
        <ScoreTable<FrisbeePlayerSnapshot>
          players={snapshot.players}
          accent="cyan"
          className="max-w-2xl"
          grid="grid-cols-[1.4fr_repeat(4,1fr)_0.8fr]"
          playerLabel="THROWER"
          columns={['H1', 'H2', 'H3', 'H4'].map((label, i) => ({
            label,
            current: i === snapshot.holeIndex,
            value: (p) => p.holeScores[i],
          }))}
          activeIndex={snapshot.isGameFinished ? null : snapshot.activePlayerIndex}
          leaderPlayerId={leaderPlayerId}
        />
      </div>

      {/* Callout Toast */}
      {snapshot.lastCallout && snapshot.phase === 'result' && (
        <ArcadeCallout text={snapshot.lastCallout} theme="sky" size="md" />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="cyan"
          title="Beach Cove Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts` }))}
        />
      )}

      {/* Bottom Dock */}
      <ActivePlayerDock
        player={active}
        role="Disc Golfer"
        leaderPlayerId={leaderPlayerId}
        gauge={{ label: 'POWER', value: snapshot.powerPreview, gradient: 'from-cyan-400 via-teal-300 to-amber-400' }}
      />
    </div>
  );
}
