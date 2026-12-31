import type { RaftingSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';

interface RaftingHudProps {
  snapshot: RaftingSnapshot;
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

export function RaftingHud(props: RaftingHudProps) {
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

  const sorted = [...snapshot.boats].sort((a, b) => a.rank - b.rank);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 text-teal-300 font-mono text-[11px]">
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

        {/* Compact River Progress Bar + Race Timer */}
        <div class="w-full max-w-2xl mx-auto bg-slate-950/90 border border-teal-400/50 rounded-2xl px-4 py-2 shadow-xl flex items-center gap-3">
          <span class="font-mono text-sm font-black text-teal-300 shrink-0">
            {snapshot.elapsedSec.toFixed(1)}s
          </span>
          <div class="relative flex-1 h-2.5 rounded-full bg-slate-800 overflow-visible">
            <div class="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-4 rounded bg-amber-300" />
            {snapshot.boats.map((b) => {
              const pct = Math.min(100, Math.max(0, (b.z / snapshot.courseLengthM) * 100));
              const col = getThemeColorById(b.themeColor).hex;
              return (
                <span
                  key={b.playerId}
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
            theme={snapshot.lastCallout.includes('ROCK') ? 'rose' : 'emerald'}
          />
        </div>
      )}

      {/* Bottom 4-Boat Race Strip */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
        {snapshot.boats.map((b) => {
          const t = getThemeColorById(b.themeColor);
          const pct = Math.min(100, Math.round((b.z / snapshot.courseLengthM) * 100));
          return (
            <div
              key={b.playerId}
              class="rounded-2xl bg-slate-950/90 border-2 px-3 py-1.5 flex items-center justify-between gap-2 shadow-xl"
              style={{ borderColor: t.hex }}
            >
              <div class="min-w-0">
                <div class="flex items-center gap-1">
                  <span class="text-xs font-black text-amber-300">#{b.rank}</span>
                  <FoodIcon id={b.characterId} className="w-4 h-4 shrink-0" />
                  <span class="text-xs font-black truncate inline-flex items-center gap-0.5" style={{ color: t.hex }}>
                    {leaderPlayerId === b.playerId && <CrownIcon className="w-3 h-3" />}
                    {b.name}
                  </span>
                </div>
                <div class="text-[11px] font-bold text-slate-300">
                  {b.gatesCleared} gates • {b.boostTimer > 0 ? 'BOOST!' : `${pct}%`}
                </div>
              </div>
              <div class="text-right font-mono text-sm font-black text-white shrink-0">
                {Math.round(b.vz * 3.6)}<span class="text-[9px] text-slate-400">km/h</span>
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-teal-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-teal-300">River Rafting Champion</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-4 space-y-1.5">
              {sorted.map((b) => (
                <div key={b.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white">
                  <span class="flex items-center gap-2">
                    <span class="text-teal-300">#{b.rank}</span>
                    <FoodIcon id={b.characterId} className="w-5 h-5" />
                    <span>{b.name}</span>
                  </span>
                  <span class="font-mono text-amber-300">
                    {b.finishTimeSec !== null ? `${b.finishTimeSec.toFixed(1)}s` : `${Math.round(b.z)}m`}
                  </span>
                </div>
              ))}
            </div>
            <div class="mt-5 flex gap-2 justify-center">
              <button onClick={onResetGame} class="px-5 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-black text-sm cursor-pointer">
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
