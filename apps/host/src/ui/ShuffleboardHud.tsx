import type { ShufflePlayerSnapshot } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { ActivePlayerDock, ChampionCard, HudControls, ScoreTable } from './hudKit.js';

export function ShuffleboardHud(props: SportHudProps<'shuffleboard'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="purple" />

        {/* Cruise Deck Scoreboard */}
        <ScoreTable<ShufflePlayerSnapshot>
          players={snapshot.players}
          accent="purple"
          className="max-w-xl"
          grid="grid-cols-[1.5fr_0.8fr_0.8fr_0.8fr]"
          playerLabel="PLAYER"
          columns={['RD 1', 'RD 2'].map((label, i) => ({ label, value: (p) => p.roundScores[i] }))}
          activeIndex={snapshot.isGameFinished ? null : snapshot.activePlayerIndex}
          leaderPlayerId={leaderPlayerId}
        />
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <ArcadeCallout text={snapshot.lastCallout} theme="violet" size="md" />
      )}

      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="purple"
          title="Lido Deck Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts` }))}
        />
      )}

      <ActivePlayerDock
        player={active}
        role="Slider"
        leaderPlayerId={leaderPlayerId}
        gauge={{ label: 'POWER', value: snapshot.powerPreview, gradient: 'from-sky-400 via-purple-400 to-amber-400' }}
      />
    </div>
  );
}
