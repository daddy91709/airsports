import type { JetSkiSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';

interface JetSkiHudProps {
  snapshot: JetSkiSnapshot;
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

export function JetSkiHud(props: JetSkiHudProps) {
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

  const sorted = [...snapshot.riders].sort((a, b) => a.rank - b.rank);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 text-sky-300 font-mono text-[11px]">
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

        {/* Bay Course Progress + Timer */}
        <div class="w-full max-w-2xl mx-auto bg-slate-950/90 border border-sky-400/50 rounded-2xl px-4 py-2 shadow-xl flex items-center gap-3">
          <span class="font-mono text-sm font-black text-sky-300 shrink-0">
            {snapshot.elapsedSec.toFixed(1)}s
          </span>
          <div class="relative flex-1 h-2.5 rounded-full bg-slate-800 overflow-visible">
            <div class="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-4 rounded bg-amber-300" />
            {snapshot.riders.map((r) => {
              const pct = Math.min(100, Math.max(0, (r.z / snapshot.courseLengthM) * 100));
              const col = getThemeColorById(r.themeColor).hex;
              return (
                <span
                  key={r.playerId}
                  class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow"
                  style={{ left: `${pct}%`, backgroundColor: col }}
                />
              );
            })}
          </div>
          <span class="text-[11px] font-black text-slate-200 shrink-0">
            {Math.round(Math.min(snapshot.courseLengthM, sorted[0]!.z))}/{snapshot.courseLengthM}m
          </span>
        </div>
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.lastCallout.includes('BOOST') || snapshot.lastCallout.includes('TURBO') ? 'gold' : 'sky'}
          />
        </div>
      )}

      {/* Bottom 4-Rider Telemetry Strip with Boost Bar */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
        {snapshot.riders.map((r) => {
          const t = getThemeColorById(r.themeColor);
          return (
            <div
              key={r.playerId}
              class="rounded-2xl bg-slate-950/90 border-2 px-3 py-1.5 flex flex-col gap-1 shadow-xl"
              style={{ borderColor: t.hex }}
            >
              <div class="flex items-center justify-between gap-1">
                <div class="flex items-center gap-1 min-w-0">
                  <span class="text-xs font-black text-amber-300">#{r.rank}</span>
                  <FoodIcon id={r.characterId} className="w-4 h-4 shrink-0" />
                  <span class="text-xs font-black truncate inline-flex items-center gap-0.5" style={{ color: t.hex }}>
                    {leaderPlayerId === r.playerId && <CrownIcon className="w-3 h-3" />}
                    {r.name}
                  </span>
                </div>
                <span class="font-mono text-xs font-black text-white shrink-0">
                  {Math.round(r.vz * 3.6)}<span class="text-[9px] text-slate-400">km/h</span>
                </span>
              </div>
              <div class="flex items-center gap-2">
                <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    class="h-full rounded-full"
                    style={{
                      width: `${Math.round(r.boostGauge)}%`,
                      backgroundColor: r.boostTimer > 0 ? '#facc15' : '#38bdf8',
                    }}
                  />
                </div>
                <span class="text-[10px] font-bold text-sky-200 shrink-0">
                  {r.gatesCleared}G • {r.jumpsLanded}J
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-sky-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-sky-300">Wave Runner Champion</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-4 space-y-1.5">
              {sorted.map((r) => (
                <div key={r.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white">
                  <span class="flex items-center gap-2">
                    <span class="text-sky-300">#{r.rank}</span>
                    <FoodIcon id={r.characterId} className="w-5 h-5" />
                    <span>{r.name}</span>
                  </span>
                  <span class="font-mono text-amber-300">
                    {r.finishTimeSec !== null ? `${r.finishTimeSec.toFixed(1)}s` : `${Math.round(r.z)}m`}
                  </span>
                </div>
              ))}
            </div>
            <div class="mt-5 flex gap-2 justify-center">
              <button onClick={onResetGame} class="px-5 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-sm cursor-pointer">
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
