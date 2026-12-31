import type { ArcheryPlayerSnapshot } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { ActivePlayerDock, ChampionCard, HudControls, ScoreTable } from './hudKit.js';

export function ArcheryHud(props: SportHudProps<'archery'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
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

          <HudControls hud={props} accent="emerald" />
        </div>

        {/* Compact Scoreboard */}
        <ScoreTable<ArcheryPlayerSnapshot>
          players={snapshot.players}
          accent="emerald"
          grid="grid-cols-[1.4fr_repeat(4,1fr)_0.9fr]"
          playerLabel="ARCHER"
          columns={[1, 2, 3, 4].map((round) => ({
            label: `R${round}`,
            current: round === snapshot.round,
            value: (p) => p.rounds[round - 1]?.reduce((sum, arrow) => sum + arrow.score, 0),
          }))}
          totalLabel="TOT"
          total={(p) => (p.xCount > 0 ? `${p.totalScore} (${p.xCount}X)` : p.totalScore)}
          activeIndex={snapshot.isGameFinished ? null : snapshot.activePlayerIndex}
          leaderPlayerId={leaderPlayerId}
        />
      </div>

      {/* Callout Toast (positioned clear of the center bullseye) */}
      {snapshot.lastCallout && (snapshot.phase === 'impact' || snapshot.phase === 'turn_pause') && (
        <ArcadeCallout text={snapshot.lastCallout} theme="gold" size="md" />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="amber"
          buttonAccent="emerald"
          title="Royal Orchard Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts (${p.xCount}X)` }))}
        />
      )}

      {/* Bottom Archer Dock */}
      <ActivePlayerDock
        player={active}
        role={`Arrow ${snapshot.arrowInTurn}/3`}
        leaderPlayerId={leaderPlayerId}
        gauge={{ label: 'DRAW', value: snapshot.drawPreview, gradient: 'from-emerald-400 via-amber-300 to-rose-400' }}
      />
    </div>
  );
}
