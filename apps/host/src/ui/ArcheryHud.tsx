import type { ArcherySnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';

interface ArcheryHudProps {
  snapshot: ArcherySnapshot;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  drawPower: number;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onQuickShoot: () => void;
}

export function ArcheryHud(props: ArcheryHudProps) {
  const {
    snapshot,
    roomCode,
    connectedPlayers,
    muted,
    showTelemetry,
    telemetry,
    drawPower,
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
  const pctDraw = Math.round(Math.max(drawPower, snapshot.drawPreview) * 100);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.xCount - a.xCount);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {/* Top Strip */}
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-black text-xs tracking-wider shadow-lg">
              🏹 ARCHERY
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-emerald-400/35 text-emerald-100 text-xs font-bold">
              R{snapshot.round}/{snapshot.maxRounds} • {snapshot.distanceM}m
            </span>
            <span
              class={`px-3 py-1 rounded-full border text-xs font-black tracking-wide ${
                Math.abs(snapshot.windX) < 0.2
                  ? 'bg-slate-950/75 border-slate-500/40 text-slate-200'
                  : 'bg-amber-950/85 border-amber-400/60 text-amber-200'
              }`}
            >
              💨 {Math.abs(snapshot.windX).toFixed(1)} m/s {snapshot.windLabel}
            </span>
            {roomCode && (
              <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-slate-200 text-xs font-bold">
                ROOM {roomCode} • {onlineCount}/{Math.max(1, snapshot.players.length)}
              </span>
            )}
          </div>

          <div class="flex items-center gap-2 pointer-events-auto">
            {showTelemetry && (
              <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-emerald-300 font-mono text-[11px]">
                {telemetry.fps} FPS | {telemetry.drawCalls} DC | {telemetry.triangles} TRIS
              </span>
            )}
            <button
              onClick={onReturnToHub}
              class="px-3 py-1 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-xs shadow cursor-pointer"
            >
              Menu{exitVoteCount > 0 ? ` (${exitVoteCount}/${exitVoteTotal})` : ''}
            </button>
            <button
              onClick={onToggleMute}
              class="px-3 py-1 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer"
            >
              {muted ? 'Audio: OFF' : 'Audio: ON'}
            </button>
            <button
              onClick={onResetGame}
              class="px-3 py-1 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Compact Scoreboard */}
        <div class="bg-slate-950/78 backdrop-blur-md border border-emerald-400/25 rounded-2xl overflow-hidden shadow-xl">
          <div class="grid grid-cols-[1.4fr_repeat(4,1fr)_0.9fr] text-[11px] font-black text-slate-300 bg-slate-900/80 px-3 py-1 border-b border-white/10">
            <div>ARCHER</div>
            {[1, 2, 3, 4].map((r) => (
              <div key={r} class={`text-center ${r === snapshot.round ? 'text-amber-300' : ''}`}>
                R{r}
              </div>
            ))}
            <div class="text-right text-emerald-300">TOT</div>
          </div>
          {snapshot.players.map((p, idx) => {
            const pc = getCharacterById(p.characterId);
            const isAct = idx === snapshot.activePlayerIndex && !snapshot.isGameFinished;
            return (
              <div
                key={p.playerId}
                class={`grid grid-cols-[1.4fr_repeat(4,1fr)_0.9fr] items-center px-3 py-1 text-xs font-extrabold ${
                  isAct ? 'bg-emerald-500/20 text-white' : 'text-slate-200'
                }`}
              >
                <div class="flex items-center gap-1.5 truncate">
                  <span>{pc.emoji}</span>
                  <span class="truncate">{p.name}</span>
                </div>
                {[0, 1, 2, 3].map((ri) => {
                  const arr = p.rounds[ri];
                  const sum = arr ? arr.reduce((s, a) => s + a.score, 0) : null;
                  return (
                    <div key={ri} class="text-center font-mono text-[11px]">
                      {sum === null ? '·' : `${sum}`}
                    </div>
                  );
                })}
                <div class="text-right font-mono font-black text-emerald-300">
                  {p.totalScore} {p.xCount > 0 ? <span class="text-amber-300">({p.xCount}X)</span> : ''}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Callout Toast (positioned clear of the center bullseye) */}
      {snapshot.lastCallout && (snapshot.phase === 'impact' || snapshot.phase === 'turn_pause') && (
        <div class="self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/88 border-2 border-amber-300 shadow-[0_0_45px_rgba(250,204,21,0.45)] animate-bounce">
          <div class="text-2xl sm:text-3xl font-black tracking-wide bg-gradient-to-r from-amber-200 via-yellow-300 to-emerald-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">Royal Orchard Champion</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {sorted[0]?.name}</h2>
          <div class="mt-4 flex flex-col gap-2">
            {sorted.map((p, i) => (
              <div key={p.playerId} class="flex items-center justify-between px-4 py-2 rounded-xl bg-white/10 text-white font-bold text-sm">
                <span>#{i + 1} {getCharacterById(p.characterId).emoji} {p.name}</span>
                <span class="font-mono text-amber-300">{p.totalScore} pts ({p.xCount}X)</span>
              </div>
            ))}
          </div>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm cursor-pointer">
              Play Again
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </div>
        </div>
      )}

      {/* Bottom Archer Dock */}
      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <span class="text-2xl">{activeChar.emoji}</span>
          <div>
            <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Arrow {snapshot.arrowInTurn}/3
            </div>
            <div class="text-sm font-black" style={{ color: activeColor.hex }}>
              {active?.name ?? 'Player'}
            </div>
          </div>
          <div class="w-28">
            <div class="text-[10px] font-black text-slate-400 mb-0.5">DRAW {pctDraw}%</div>
            <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                class="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-400 transition-all"
                style={{ width: `${pctDraw}%` }}
              />
            </div>
          </div>
          <button
            onClick={onQuickShoot}
            class="px-3.5 py-1.5 rounded-full bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-xs cursor-pointer"
          >
            Shoot (Space)
          </button>
        </div>

        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          Controls: WASD Aim • Hold SPACE Draw &amp; Release • F Stats
        </span>
      </div>
    </div>
  );
}
