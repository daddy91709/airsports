import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { HudControls, PlayerTag, WinnerOverlay } from './hudKit.js';

export function CornholeHud(props: SportHudProps<'cornhole'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex] ?? snapshot.players[0]!;
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="amber" />

        <div class="w-full max-w-2xl mx-auto flex items-center justify-between bg-slate-950/90 border border-amber-400/40 rounded-2xl px-4 py-2 shadow-2xl gap-3">
          <span class="text-xs font-black uppercase tracking-wider text-amber-300">
            RD {snapshot.round}/{snapshot.maxRounds}
          </span>
          <div class="flex items-center gap-2">
            {snapshot.players.map((p) => {
              const isTurn = p.playerId === active.playerId;
              return (
                <div
                  key={p.playerId}
                  class={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl border ${
                    isTurn ? 'bg-white/15 border-amber-300' : 'bg-slate-900/60 border-white/10 opacity-75'
                  }`}
                >
                  <PlayerTag player={p} leaderPlayerId={leaderPlayerId} />
                  <span class="text-sm font-black font-mono text-white">{p.totalScore}</span>
                </div>
              );
            })}
          </div>
          <div class="flex items-center gap-1" aria-label="Bags left">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                class={`inline-block w-3 h-3 rounded-sm border ${
                  idx < active.bagsRemaining
                    ? 'border-white'
                    : 'bg-slate-800 border-slate-600 opacity-35'
                }`}
                style={
                  idx < active.bagsRemaining
                    ? { backgroundColor: getThemeColorById(active.themeColor).hex }
                    : undefined
                }
              />
            ))}
          </div>
        </div>
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/3 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            subtitle={
              snapshot.lastCallout === 'TRIPLE CORNHOLE!'
                ? '+9 MEGA PUSH!'
                : snapshot.lastCallout === 'DOUBLE CORNHOLE!'
                  ? '+6 PUSH!'
                  : '+3 POINTS!'
            }
            theme="gold"
          />
        </div>
      )}

      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="amber"
          title="Cornhole Complete"
          winner={winner}
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts` }))}
        />
      )}
    </div>
  );
}
