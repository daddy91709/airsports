import type { ArcherySnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';

interface ArcheryHudProps {
  snapshot: ArcherySnapshot;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
}

export function ArcheryHud(props: ArcheryHudProps) {
  const {
    snapshot,
    roomCode,
    connectedPlayers,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onToggleMute,
    onResetGame,
  } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const activeChar = getCharacterById(active?.characterId);
  const activeColor = getThemeColorById(active?.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const pctDraw = Math.round(snapshot.drawPreview * 100);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.xCount - a.xCount);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {/* Top Strip */}
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            {(() => {
              const spd = snapshot.windSpeed ?? Math.hypot(snapshot.windX, snapshot.windY ?? 0);
              const wy = snapshot.windY ?? 0;
              const angleDeg = spd < 0.2 ? 0 : (Math.atan2(-wy, snapshot.windX) * 180) / Math.PI;
              const calm = spd < 0.35;
              return (
                <div
                  class={`flex items-center gap-2 pl-2 pr-3 py-1 rounded-full border text-xs font-black tracking-wide ${
                    calm
                      ? 'bg-slate-950/88 border-slate-500/40 text-slate-200'
                      : 'bg-amber-950/90 border-amber-400/70 text-amber-200'
                  }`}
                >
                  <svg viewBox="0 0 32 32" class="w-7 h-7 shrink-0">
                    <circle cx="16" cy="16" r="14" fill="rgba(15,23,42,0.85)" stroke={calm ? '#64748b' : '#facc15'} stroke-width="2" />
                    <line x1="16" y1="3" x2="16" y2="6" stroke="#94a3b8" stroke-width="1.4" />
                    <line x1="16" y1="26" x2="16" y2="29" stroke="#94a3b8" stroke-width="1.4" />
                    <line x1="3" y1="16" x2="6" y2="16" stroke="#94a3b8" stroke-width="1.4" />
                    <line x1="26" y1="16" x2="29" y2="16" stroke="#94a3b8" stroke-width="1.4" />
                    {calm ? (
                      <circle cx="16" cy="16" r="3.5" fill="#94a3b8" />
                    ) : (
                      <g transform={`translate(16,16) rotate(${angleDeg})`}>
                        <line x1="-8" y1="0" x2="5" y2="0" stroke="#fde047" stroke-width="2.8" stroke-linecap="round" />
                        <polygon points="10,0 2,-5 3.5,0 2,5" fill="#facc15" />
                      </g>
                    )}
                  </svg>
                  <div class="leading-tight">
                    <div class="text-[11px] font-black font-mono text-white">{spd.toFixed(1)} m/s</div>
                    <div class="text-[9px] font-black uppercase tracking-wider opacity-90">{snapshot.windLabel.replace(/\s*[→↗↑↖←↙↓↘]/g, '')}</div>
                  </div>
                </div>
              );
            })()}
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
        <div class="bg-slate-950/90 border border-emerald-400/25 rounded-2xl overflow-hidden shadow-xl">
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
        <ArcadeCallout text={snapshot.lastCallout} theme="gold" size="md" />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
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
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/92 border border-white/15">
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
        </div>
      </div>
    </div>
  );
}
