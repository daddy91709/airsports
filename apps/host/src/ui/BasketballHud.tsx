import type { BasketballSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';

interface BasketballHudProps {
  snapshot: BasketballSnapshot;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  shotPower: number;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onQuickShoot: () => void;
}

export function BasketballHud(props: BasketballHudProps) {
  const {
    snapshot,
    roomCode,
    connectedPlayers,
    muted,
    showTelemetry,
    telemetry,
    shotPower,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onToggleMute,
    onResetGame,
    onQuickShoot,
  } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const activeChar = getCharacterById(active?.characterId);
  const activeColor = getThemeColorById(active?.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const pct = Math.round(Math.max(shotPower, snapshot.powerPreview) * 100);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-black text-xs tracking-wider shadow-lg">
              🏀 BASKETBALL
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-orange-400/40 text-orange-100 text-xs font-bold">
              Spot {snapshot.spotIndex + 1}/5 • {snapshot.spotName}
            </span>
            <span
              class={`px-3 py-1 rounded-full border text-xs font-black ${
                snapshot.isMoneyBall
                  ? 'bg-amber-400 text-slate-950 border-yellow-200 animate-pulse'
                  : 'bg-slate-950/75 text-slate-200 border-white/15'
              }`}
            >
              {snapshot.isMoneyBall ? '💰 MONEY BALL (+2)' : `Ball ${snapshot.ballInRack}/3`}
            </span>
            {roomCode && (
              <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-slate-200 text-xs font-bold">
                ROOM {roomCode} • {onlineCount}/{Math.max(1, snapshot.players.length)}
              </span>
            )}
          </div>

          <div class="flex items-center gap-2 pointer-events-auto">
            {showTelemetry && (
              <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-amber-300 font-mono text-[11px]">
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
        </div>

        {/* 5-Rack Shootout Scoreboard */}
        <div class="bg-slate-950/78 backdrop-blur-md border border-orange-400/25 rounded-2xl overflow-hidden shadow-xl">
          <div class="grid grid-cols-[1.4fr_repeat(5,1fr)_0.8fr] text-[11px] font-black text-slate-300 bg-slate-900/80 px-3 py-1 border-b border-white/10">
            <div>SHOOTER</div>
            {['LC', 'LW', 'KEY', 'RW', 'RC'].map((lbl, idx) => (
              <div key={lbl} class={`text-center ${idx === snapshot.spotIndex ? 'text-amber-300' : ''}`}>
                {lbl}
              </div>
            ))}
            <div class="text-right text-amber-300">PTS</div>
          </div>
          {snapshot.players.map((p, idx) => {
            const pc = getCharacterById(p.characterId);
            const isAct = idx === snapshot.activePlayerIndex && !snapshot.isGameFinished;
            return (
              <div
                key={p.playerId}
                class={`grid grid-cols-[1.4fr_repeat(5,1fr)_0.8fr] items-center px-3 py-1 text-xs font-extrabold ${
                  isAct ? 'bg-orange-500/20 text-white' : 'text-slate-200'
                }`}
              >
                <div class="flex items-center gap-1.5 truncate">
                  <span>{pc.emoji}</span>
                  <span class="truncate">{p.name}</span>
                </div>
                {p.rackScores.map((s, ri) => (
                  <div key={ri} class="text-center font-mono text-[11px]">
                    {s === null ? '·' : s}
                  </div>
                ))}
                <div class="text-right font-mono font-black text-amber-300">{p.totalScore}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Callout Toast */}
      {snapshot.lastCallout && snapshot.phase === 'result' && (
        <div class="self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/88 border-2 border-amber-300 shadow-[0_0_45px_rgba(251,146,60,0.5)] animate-bounce">
          <div class="text-2xl sm:text-3xl font-black tracking-wide bg-gradient-to-r from-yellow-200 via-orange-300 to-rose-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">Sunset Rooftop Champion</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {sorted[0]?.name}</h2>
          <div class="mt-4 flex flex-col gap-2">
            {sorted.map((p, i) => (
              <div key={p.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-white/10 text-white font-bold text-sm">
                <span>#{i + 1} {getCharacterById(p.characterId).emoji} {p.name}</span>
                <span class="font-mono text-amber-300">{p.totalScore} pts ({p.makes}/{p.attempts})</span>
              </div>
            ))}
          </div>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm cursor-pointer">
              Play Again
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </div>
        </div>
      )}

      {/* Bottom Shooter Dock */}
      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <span class="text-2xl">{activeChar.emoji}</span>
          <div>
            <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {snapshot.isMoneyBall ? 'Money Ball (+2)' : `Ball ${snapshot.ballInRack}/3`}
            </div>
            <div class="text-sm font-black" style={{ color: activeColor.hex }}>
              {active?.name ?? 'Player'}
            </div>
          </div>
          <div class="w-28">
            <div class="text-[10px] font-black text-slate-400 mb-0.5">ARC {pct}%</div>
            <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                class="h-full bg-gradient-to-r from-orange-400 via-yellow-300 to-emerald-400 transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <button onClick={onQuickShoot} class="px-3.5 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer">
            Shoot (Space)
          </button>
        </div>

        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          Controls: A/D Aim • Hold SPACE Shoot • F Stats
        </span>
      </div>
    </div>
  );
}
