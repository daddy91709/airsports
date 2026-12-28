import type { ClayShootingSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';

interface ClayShootingHudProps {
  snapshot: ClayShootingSnapshot;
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

export function ClayShootingHud(props: ClayShootingHudProps) {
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
            <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-orange-300 font-mono text-[11px]">
              {telemetry.fps} FPS | {telemetry.drawCalls} DC | {telemetry.triangles} TRIS
            </span>
          )}
          <button onClick={onReturnToHub} class="px-3 py-1 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-xs shadow cursor-pointer">
            Menu{exitVoteCount > 0 ? ` (${exitVoteCount}/${exitVoteTotal})` : ''}
          </button>
          <button onClick={onToggleMute} class="px-3 py-1 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
          <button onClick={onResetGame} class="px-3 py-1 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            Reset
          </button>
        </div>

        {/* Clean Top Scoreboard Bar */}
        <div class="w-full max-w-2xl mx-auto flex items-center justify-between bg-slate-950/78 backdrop-blur-md border border-orange-400/40 rounded-2xl px-4 py-2 shadow-2xl gap-3">
          <div class="flex items-center gap-2">
            <span class="text-xs font-black uppercase tracking-wider text-orange-300">
              RD {snapshot.round}/{snapshot.maxRounds}
            </span>
            <span class="text-xs font-bold text-slate-300">
              Pull {snapshot.pullInRound}/{snapshot.pullsInRound}
            </span>
          </div>
          <div class="flex items-center gap-2">
            {snapshot.players.map((p) => {
              const c = getCharacterById(p.characterId);
              const t = getThemeColorById(p.themeColor);
              const isTurn = p.playerId === active.playerId;
              return (
                <div
                  key={p.playerId}
                  class={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl border ${
                    isTurn ? 'bg-white/15 border-orange-300' : 'bg-slate-900/50 border-white/10 opacity-75'
                  }`}
                >
                  <span class="text-base">{c.emoji}</span>
                  <span class="text-xs font-black" style={{ color: t.hex }}>
                    {leaderPlayerId === p.playerId ? '👑 ' : ''}{p.name}
                  </span>
                  <span class="text-sm font-black font-mono text-white">{p.totalScore}</span>
                </div>
              );
            })}
          </div>
          <div class="flex items-center gap-1.5" aria-label="Shells remaining">
            {[0, 1].map((idx) => (
              <span
                key={idx}
                class={`inline-block w-3.5 h-5 rounded-sm border ${
                  idx < snapshot.shellsLeft
                    ? 'bg-red-500 border-amber-300 shadow-[0_0_8px_rgba(239,68,68,0.8)]'
                    : 'bg-slate-800 border-slate-600 opacity-35'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Stylish box-free Arcade Callout */}
      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="flex justify-center mb-10">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={
              snapshot.lastCallout.includes('GOLD') || snapshot.lastCallout === 'DOUBLE!'
                ? 'gold'
                : snapshot.lastCallout === 'DEAD!' || snapshot.lastCallout === 'ON FIRE!'
                  ? 'sunset'
                  : snapshot.lastCallout === 'MISS!' || snapshot.lastCallout === 'AWAY!'
                    ? 'slate'
                    : 'sky'
            }
          />
        </div>
      )}

      {/* Victory Podium */}
      {snapshot.isGameFinished && (
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm z-30 pointer-events-auto">
          <div class="bg-slate-900/95 border-2 border-orange-400 rounded-3xl px-8 py-6 text-center shadow-2xl max-w-md w-full mx-4">
            <div class="text-5xl mb-2">{getCharacterById(winner.characterId).emoji}</div>
            <div class="text-xs font-black uppercase tracking-[0.2em] text-orange-300">Clay Shooting Champion</div>
            <div class="text-3xl font-black text-white mt-1">{winner.name}</div>
            <div class="text-lg font-mono font-black text-amber-300 mt-1">
              {winner.totalScore} PTS • {winner.claysHit}/{winner.claysTotal} Hit
            </div>
            <div class="mt-4 flex flex-col gap-1.5">
              {sorted.map((p, idx) => (
                <div key={p.playerId} class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-800/80 text-xs font-bold">
                  <span class="text-slate-200">
                    #{idx + 1} {getCharacterById(p.characterId).emoji} {p.name}
                  </span>
                  <span class="font-mono text-orange-300">{p.totalScore} pts</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
