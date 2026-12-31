import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { HudControls, PlayerTag, WinnerOverlay } from './hudKit.js';

export function ChefFlipHud(props: SportHudProps<'chefflip'>) {
  const { snapshot, leaderPlayerId } = props;

  const sorted = [...snapshot.chefs].sort((a, b) => b.score - a.score);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="amber" />

        <div class="flex justify-center">
          <div class="px-6 py-1.5 rounded-full bg-slate-950/90 border-2 border-amber-400 font-mono text-2xl font-black text-white shadow-xl">
            {Math.ceil(snapshot.timeLeft)}s
          </div>
        </div>
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout text={snapshot.lastCallout} theme="gold" />
        </div>
      )}

      {/* Bottom chef station strip with compact pan-level bubble */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {snapshot.chefs.map((c) => {
          const t = getThemeColorById(c.themeColor);
          const tiltOk = Math.hypot(c.tiltX, c.tiltY) <= 0.52;
          return (
            <div
              key={c.playerId}
              class="rounded-2xl bg-slate-950/90 border-2 px-3 py-2 flex items-center justify-between gap-2 shadow-xl"
              style={{ borderColor: t.hex }}
            >
              <div class="min-w-0">
                <div class="flex items-center gap-1">
                  <PlayerTag player={c} leaderPlayerId={leaderPlayerId} />
                </div>
                <div class="text-lg font-black font-mono text-white leading-tight">{c.score}</div>
                <div class="text-[10px] font-bold text-amber-300">
                  x{c.combo} • {c.dishesServed} dishes
                </div>
              </div>
              {/* Compact pan-level bubble */}
              <div
                class={`relative w-8 h-8 rounded-full border-2 shrink-0 ${
                  tiltOk ? 'border-emerald-400 bg-emerald-950/60' : 'border-rose-400 bg-rose-950/60'
                }`}
              >
                <span
                  class={`absolute w-2.5 h-2.5 rounded-full ${tiltOk ? 'bg-emerald-300' : 'bg-rose-400'}`}
                  style={{
                    left: `${50 + c.tiltX * 30}%`,
                    top: `${50 + c.tiltY * 30}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="amber"
          title="Kitchen Champion"
          winner={winner}
          ranking={sorted.map((p) => ({ player: p, score: `${p.score} pts` }))}
        />
      )}
    </div>
  );
}
