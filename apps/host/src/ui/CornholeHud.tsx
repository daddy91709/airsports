import type { CornholeSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';

interface CornholeHudProps {
  snapshot: CornholeSnapshot;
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

export function CornholeHud(props: CornholeHudProps) {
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

  const active = snapshot.players[snapshot.activePlayerIndex] ?? snapshot.players[0]!;
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore);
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

        <div class="w-full max-w-2xl mx-auto flex items-center justify-between bg-slate-950/90 border border-amber-400/40 rounded-2xl px-4 py-2 shadow-2xl gap-3">
          <span class="text-xs font-black uppercase tracking-wider text-amber-300">
            RD {snapshot.round}/{snapshot.maxRounds}
          </span>
          <div class="flex items-center gap-2">
            {snapshot.players.map((p) => {
              const t = getThemeColorById(p.themeColor);
              const isTurn = p.playerId === active.playerId;
              return (
                <div
                  key={p.playerId}
                  class={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl border ${
                    isTurn ? 'bg-white/15 border-amber-300' : 'bg-slate-900/60 border-white/10 opacity-75'
                  }`}
                >
                  <FoodIcon id={p.characterId} className="w-4 h-4" />
                  <span class="text-xs font-black inline-flex items-center gap-0.5" style={{ color: t.hex }}>
                    {leaderPlayerId === p.playerId && <CrownIcon className="w-3 h-3" />}
                    {p.name}
                  </span>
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
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-amber-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-amber-300">Cornhole Complete</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-4 space-y-1.5">
              {sorted.map((p, i) => (
                <div key={p.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white">
                  <span class="flex items-center gap-2">
                    <span class="text-amber-300">#{i + 1}</span>
                    <FoodIcon id={p.characterId} className="w-5 h-5" />
                    <span>{p.name}</span>
                  </span>
                  <span class="font-mono text-amber-300">{p.totalScore} pts</span>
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
