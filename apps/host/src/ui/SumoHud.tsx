import type { SumoSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';

interface SumoHudProps {
  snapshot: SumoSnapshot;
  connectedPlayers: PlayerSummary[];
  leaderPlayerId: string | null;
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
}

export function SumoHud(props: SumoHudProps) {
  const {
    snapshot,
    leaderPlayerId,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onToggleMute,
    onResetGame,
  } = props;

  const sorted = [...snapshot.fighters].sort((a, b) =>
    b.roundWins !== a.roundWins ? b.roundWins - a.roundWins : b.kos - a.kos,
  );
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 text-orange-300 font-mono text-[11px]">
              {telemetry.fps} FPS | {telemetry.drawCalls} DC | {telemetry.triangles} TRIS
            </span>
          )}
          <button onClick={onReturnToHub} class="px-3 py-1 rounded-full bg-white/95 hover:bg-white text-slate-900 font-black text-xs shadow cursor-pointer">
            Menu{exitVoteCount > 0 ? ` (${exitVoteCount}/${exitVoteTotal})` : ''}
          </button>
          <button onClick={onToggleMute} class="px-3 py-1 rounded-full bg-slate-950/90 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
          <button onClick={onResetGame} class="px-3 py-1 rounded-full bg-slate-950/90 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            Reset
          </button>
        </div>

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
                  <FoodIcon id={f.characterId} className="w-4 h-4 shrink-0" />
                  <span class="text-xs font-black truncate inline-flex items-center gap-0.5" style={{ color: t.hex }}>
                    {leaderPlayerId === f.playerId && <CrownIcon className="w-3 h-3" />}
                    {f.name}
                  </span>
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
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-orange-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-orange-300">Yokozuna Grand Champion</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-4 space-y-1.5">
              {sorted.map((f, i) => (
                <div key={f.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white">
                  <span class="flex items-center gap-2">
                    <span class="text-orange-300">#{i + 1}</span>
                    <FoodIcon id={f.characterId} className="w-5 h-5" />
                    <span>{f.name}</span>
                  </span>
                  <span class="font-mono text-amber-300">
                    {f.roundWins}W • {f.kos} KO
                  </span>
                </div>
              ))}
            </div>
            <div class="mt-5 flex gap-2 justify-center">
              <button onClick={onResetGame} class="px-5 py-2.5 rounded-xl bg-orange-400 hover:bg-orange-300 text-slate-950 font-black text-sm cursor-pointer">
                Play Again
              </button>
              <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-xl bg-white/95 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
