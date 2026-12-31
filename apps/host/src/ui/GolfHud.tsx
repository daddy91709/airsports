import { GOLF_HOLES } from '@airsports/game-core';
import { getCharacterById, getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { FinalStandings, QrModal, ScorecardControls } from './hudKit.js';

function formatPar(rel: number): string {
  if (rel === 0) return 'E';
  return rel > 0 ? `+${rel}` : String(rel);
}

export function GolfHud(props: SportHudProps<'golf'>) {
  const { snapshot: snap, leaderPlayerId } = props;

  const active = snap.players[snap.activePlayerIndex];
  const ranked = [...snap.players].sort((a, b) => a.totalStrokes - b.totalStrokes);
  const isTie = ranked.length > 1 && ranked[0]!.totalStrokes === ranked[1]!.totalStrokes;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top 5-Hole Mini Golf Scorecard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-emerald-300/40 text-emerald-100 text-xs font-extrabold">
              HOLE {snap.holeNumber}/{snap.totalHoles} • PAR {snap.par}
            </span>
          </div>

          <ScorecardControls hud={props} />
        </div>

        {/* 5-Hole Compact Table */}
        <div class="bg-slate-950/90 border border-emerald-300/35 rounded-2xl overflow-hidden shadow-xl">
          <div class="grid grid-cols-8 text-center text-[10px] font-black text-emerald-200 bg-emerald-950/70 py-1 divide-x divide-slate-800">
            <div class="col-span-2">PLAYER</div>
            {GOLF_HOLES.map((h) => (
              <div key={h.number} class={h.number === snap.holeNumber ? 'text-amber-300' : ''}>
                H{h.number} <span class="opacity-65">P{h.par}</span>
              </div>
            ))}
            <div>TOT</div>
          </div>
          {snap.players.map((pl, idx) => {
            const c = getCharacterById(pl.characterId);
            const t = getThemeColorById(pl.themeColor);
            const isActive = !snap.isGameFinished && idx === snap.activePlayerIndex;
            return (
              <div
                key={pl.playerId}
                class="grid grid-cols-8 text-center items-center py-1 divide-x divide-slate-800 border-t border-slate-800 text-xs"
                style={isActive ? { backgroundColor: `${t.hex}22` } : undefined}
              >
                <div class="col-span-2 flex items-center gap-1.5 px-2.5 text-left font-black text-white">
                  {leaderPlayerId === pl.playerId && <span class="text-xs">👑</span>}
                  <span>{c.emoji}</span>
                  <span class="truncate">{pl.name}</span>
                </div>
                {pl.holeStrokes.map((st, hi) => (
                  <div
                    key={hi}
                    class={`font-extrabold ${
                      hi === snap.holeIndex ? 'text-amber-300' : 'text-slate-200'
                    }`}
                  >
                    {st !== null ? st : hi === snap.holeIndex && pl.currentHoleStrokes > 0 ? pl.currentHoleStrokes : '·'}
                  </div>
                ))}
                <div class="font-black text-amber-300">
                  {pl.totalStrokes}{' '}
                  <span class="text-[10px] text-emerald-300">({formatPar(pl.relativeToPar)})</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Callout Banner */}
      {snap.lastCallout && (
        <div class="flex items-start justify-center mb-auto mt-3">
          <ArcadeCallout text={snap.lastCallout} theme="emerald" size="lg" className="" />
        </div>
      )}

      {/* Bottom Controls */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {active && (
          <div class="bg-slate-950/92 border border-slate-700/70 rounded-2xl px-4 py-2.5 flex items-center gap-5">
            <div class="flex items-center gap-2 pr-3 border-r border-slate-800">
              <span class="text-2xl leading-none">{getCharacterById(active.characterId).emoji}</span>
              <div>
                <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Golfer • Stroke {active.currentHoleStrokes + 1}
                </div>
                <div class="text-xs font-black" style={{ color: getThemeColorById(active.themeColor).hex }}>
                  {active.name}
                </div>
              </div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Power</div>
              <div class="w-28 h-2.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                <div
                  class="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-all duration-75"
                  style={{ width: `${Math.round(snap.powerPreview * 100)}%` }}
                />
              </div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">To Cup</div>
              <div class="text-sm font-black text-emerald-300">{snap.distanceToCupM.toFixed(1)} m</div>
            </div>
          </div>
        )}
      </div>

      <QrModal hud={props} />

      {snap.phase === 'game_over' && (
        <FinalStandings
          hud={props}
          accent="emerald"
          title="Sunny Snack Island Complete"
          isTie={isTie}
          ranking={ranked.map((p) => ({ player: p, score: `${p.totalStrokes} (${formatPar(p.relativeToPar)})` }))}
        />
      )}
    </div>
  );
}
