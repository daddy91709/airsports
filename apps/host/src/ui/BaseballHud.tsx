import type { BaseballPlayerSnapshot } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { ActivePlayerDock, ChampionCard, HudControls, ScoreTable } from './hudKit.js';

export function BaseballHud(props: SportHudProps<'baseball'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.longestM - a.longestM);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            {snapshot.isGoldenPitch ? (
              <span class="sticker px-3 py-1 text-xs font-display bg-mustard text-ink">
                GOLDEN PITCH (2x)
              </span>
            ) : snapshot.phase === 'pitching' ? (
              <span
                class={`tag px-3 py-1 text-xs font-display ${
                  snapshot.pitchKind === 'turbo_heater'
                    ? 'text-rose-300'
                    : 'text-sky-200'
                }`}
              >
                {snapshot.pitchLabel}
              </span>
            ) : null}
          </div>

          <HudControls hud={props} accent="amber" />
        </div>

        {/* 5-Pitch Derby Scoreboard */}
        <ScoreTable<BaseballPlayerSnapshot>
          players={snapshot.players}
          accent="orange"
          grid="grid-cols-[1.4fr_repeat(5,1fr)_0.7fr_0.8fr]"
          playerLabel="BATTER"
          columns={[
            ...['P1', 'P2', 'P3', 'P4', 'P5 x2'].map((label, i) => ({
              label,
              current: i === snapshot.pitchIndex,
              value: (p: BaseballPlayerSnapshot) => p.pitchPoints[i],
            })),
            { label: 'HR', value: (p) => p.homeRuns },
          ]}
          activeIndex={snapshot.isGameFinished ? null : snapshot.activePlayerIndex}
          leaderPlayerId={leaderPlayerId}
        />
      </div>

      {/* Batter Step-Up Ready Prompt */}
      {snapshot.phase === 'batter_ready' && (
        <ArcadeCallout
          text={`${(active?.name ?? 'BATTER').toUpperCase()} UP TO BAT!`}
          subtitle="Tap your phone when ready!"
          theme="sunset"
          size="md"
        />
      )}

      {/* Callout Toast */}
      {snapshot.lastCallout && (snapshot.phase === 'ball_flight' || snapshot.phase === 'result') && (
        <ArcadeCallout text={snapshot.lastCallout} theme="sunset" size="md" />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="amber"
          title="Home Run Derby Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts (${p.homeRuns} HR • ${p.longestM}m)` }))}
        />
      )}

      {/* Bottom Batter Dock */}
      <ActivePlayerDock
        player={active}
        role="Up to Bat"
        leaderPlayerId={leaderPlayerId}
      />
    </div>
  );
}
