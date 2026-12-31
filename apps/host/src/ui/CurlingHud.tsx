import type { CurlingPlayerSnapshot } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { ActivePlayerDock, ChampionCard, HudControls, ScoreTable } from './hudKit.js';

export function CurlingHud(props: SportHudProps<'curling'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const sweepPct = Math.round(snapshot.sweepHeat * 100);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="sky" />

        {/* Alpine Rink Scoreboard */}
        <ScoreTable<CurlingPlayerSnapshot>
          players={snapshot.players}
          accent="sky"
          className="max-w-xl"
          grid="grid-cols-[1.5fr_0.8fr_0.8fr_0.8fr]"
          playerLabel="CURLER"
          columns={['END 1', 'END 2'].map((label, i) => ({ label, value: (p) => p.endScores[i] }))}
          activeIndex={snapshot.isGameFinished ? null : snapshot.activePlayerIndex}
          leaderPlayerId={leaderPlayerId}
        />
      </div>

      {/* Live Sweeping Heat Banner / Callout */}
      {snapshot.phase === 'sliding' && (
        <ArcadeCallout
          text="SWEEP!"
          subtitle={sweepPct > 15 ? `ICE MELTING (${sweepPct}%)!` : 'SHAKE PHONE!'}
          theme="sky"
          size="md"
        />
      )}
      {snapshot.lastCallout && snapshot.phase === 'end_summary' && (
        <ArcadeCallout text={snapshot.lastCallout} theme="sky" size="md" />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="sky"
          title="Alpine Ice Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts` }))}
        />
      )}

      {/* Bottom Curler Dock */}
      <ActivePlayerDock
        player={active}
        role="Curler"
        leaderPlayerId={leaderPlayerId}
        gauge={{
          label: snapshot.phase === 'sliding' ? 'SWEEP' : 'WEIGHT',
          value: snapshot.phase === 'sliding' ? snapshot.sweepHeat : snapshot.powerPreview,
          gradient: 'from-sky-400 via-cyan-300 to-amber-400',
        }}
      />
    </div>
  );
}
