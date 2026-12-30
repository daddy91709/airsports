import type { ChefFlipSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';

interface ChefFlipHudProps {
  snapshot: ChefFlipSnapshot;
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

export function ChefFlipHud(props: ChefFlipHudProps) {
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

  const sorted = [...snapshot.chefs].sort((a, b) => b.score - a.score);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 text-amber-300 font-mono text-[11px]">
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
                  <FoodIcon id={c.characterId} className="w-4 h-4 shrink-0" />
                  <span class="text-xs font-black truncate inline-flex items-center gap-0.5" style={{ color: t.hex }}>
                    {leaderPlayerId === c.playerId && <CrownIcon className="w-3 h-3" />}
                    {c.name}
                  </span>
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
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-amber-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-amber-300">Kitchen Champion</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-4 space-y-1.5">
              {sorted.map((c, i) => (
                <div key={c.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white">
                  <span class="flex items-center gap-2">
                    <span class="text-amber-300">#{i + 1}</span>
                    <FoodIcon id={c.characterId} className="w-5 h-5" />
                    <span>{c.name}</span>
                  </span>
                  <span class="font-mono text-amber-300">{c.score} pts</span>
                </div>
              ))}
            </div>
            <div class="mt-5 flex gap-2 justify-center">
              <button onClick={onResetGame} class="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm cursor-pointer">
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
