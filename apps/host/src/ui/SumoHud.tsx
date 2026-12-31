import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { HudControls, PlayerTag, WinnerOverlay } from './hudKit.js';

export function SumoHud(props: SportHudProps<'sumo'>) {
  const { snapshot, leaderPlayerId } = props;

  const sorted = [...snapshot.fighters].sort((a, b) =>
    b.roundWins !== a.roundWins ? b.roundWins - a.roundWins : b.kos - a.kos,
  );
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="orange" />

        <div class="flex justify-center">
          <div class="px-5 py-1.5 rounded-full bg-slate-950/90 border-2 border-orange-400 flex items-center gap-3 shadow-xl">
            <span class="text-xs font-black uppercase tracking-widest text-orange-300">
              Round {snapshot.round}/{snapshot.maxRounds}
            </span>
            <span class="font-mono text-xl font-black text-white">
              {Math.ceil(snapshot.roundTimeLeft)}s
            </span>
            {snapshot.shrinking && (
              <span class="px-2 py-0.5 rounded-full bg-rose-500/30 border border-rose-400 text-[10px] font-black text-rose-200">
                SHRINKING!
              </span>
            )}
          </div>
        </div>
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.lastCallout.includes('RING OUT') ? 'rose' : 'gold'}
          />
        </div>
      )}

      {/* Bottom 4-Fighter Sumo Strip */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
        {snapshot.fighters.map((f) => {
          const t = getThemeColorById(f.themeColor);
          const ready = f.dashCooldown <= 0.05;
          return (
            <div
              key={f.playerId}
              class={`rounded-2xl bg-slate-950/90 border-2 px-3 py-1.5 flex items-center justify-between gap-2 shadow-xl ${
                !f.alive ? 'opacity-45' : ''
              }`}
              style={{ borderColor: f.turboTimer > 0 ? '#facc15' : t.hex }}
            >
              <div class="min-w-0">
                <div class="flex items-center gap-1">
                  <PlayerTag player={f} leaderPlayerId={leaderPlayerId} />
                </div>
                <div class="text-[11px] font-bold text-slate-300">
                  {f.alive ? (f.turboTimer > 0 ? 'GOLDEN!' : ready ? 'SHOVE READY' : 'RECOVERING') : 'RING OUT'} • {f.kos} KO
                </div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                {[0, 1].map((pip) => (
                  <span
                    key={pip}
                    class={`w-3 h-3 rounded-full border ${
                      pip < f.roundWins
                        ? 'bg-amber-400 border-white'
                        : 'bg-slate-800 border-slate-600'
                    }`}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="orange"
          title="Yokozuna Grand Champion"
          winner={winner}
          ranking={sorted.map((p) => ({ player: p, score: `${p.roundWins}W • ${p.kos} KO` }))}
        />
      )}
    </div>
  );
}
