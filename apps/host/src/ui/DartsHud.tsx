import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import { FoodIcon } from './HubArtwork.js';
import type { SportHudProps } from './hudState.js';
import { FinalStandings, LeaderCrown, QrModal, ScorecardControls } from './hudKit.js';

export function DartsHud(props: SportHudProps<'darts'>) {
  const { snapshot: snap, leaderPlayerId } = props;

  const active = snap.players[snap.activePlayerIndex];
  const ranked = [...snap.players].sort((a, b) => b.totalScore - a.totalScore);
  const isTie = ranked.length > 1 && ranked[0]!.totalScore === ranked[1]!.totalScore;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top Darts Pub Scoreboard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <ScorecardControls hud={props} />

        {/* Compact Pub Chalkboard Score Strip (1..4 players) */}
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {snap.players.map((pl, idx) => {
            const t = getThemeColorById(pl.themeColor);
            const isActive = !snap.isGameFinished && idx === snap.activePlayerIndex;
            return (
              <div
                key={pl.playerId}
                class={`board px-3 py-2 flex items-center justify-between transition-all ${
                  isActive ? 'scale-[1.02] shadow-lg' : 'border-slate-700/70 opacity-90'
                }`}
                style={{
                  borderColor: isActive ? t.hex : undefined,
                  borderLeftWidth: '5px',
                  borderLeftColor: t.hex,
                }}
              >
                <div class="flex items-center gap-2 min-w-0">
                  <FoodIcon id={pl.characterId} className="w-6 h-6 shrink-0" />
                  <div class="min-w-0">
                    <div class="flex items-center gap-1">
                      <span class="text-xs font-display text-white truncate">
                        <LeaderCrown player={pl} leaderPlayerId={leaderPlayerId} />
                        {pl.name}
                      </span>
                    </div>
                    <div class="text-[10px] font-bold text-slate-400">
                      {isActive ? `Dart ${snap.dartInTurn}/3 • +${pl.currentTurnScore}` : `Rounds: ${pl.rounds.length}/${snap.maxRounds}`}
                    </div>
                  </div>
                </div>
                <div class="text-2xl font-display text-amber-300 pl-2">{pl.totalScore}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Center Callout Banner */}
      {snap.lastCallout && (
        <div class="flex items-start justify-center mb-auto mt-3">
          <ArcadeCallout
            text={snap.lastCallout}
            subtitle={snap.lastHit ? `${snap.lastHit.label} • +${snap.lastHit.score}` : undefined}
            theme="gold"
            size="lg"
            className=""
          />
        </div>
      )}

      {/* Bottom Aim / Throw Controls */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {active && (
          <div class="board px-4 py-2.5 flex items-center gap-4">
            <div class="flex items-center gap-2 pr-3 border-r border-slate-800">
              <FoodIcon id={active.characterId} className="w-7 h-7 shrink-0" />
              <div>
                <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Thrower • Dart {snap.dartInTurn}/3
                </div>
                <div
                  class="text-xs font-display"
                  style={{ color: getThemeColorById(active.themeColor).hex }}
                >
                  {active.name}
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              {[0, 1, 2].map((di) => {
                const thrown = di < snap.stuckDarts.length;
                return (
                  <span
                    key={di}
                    class={`px-2 py-1 rounded-sm text-xs font-display ${
                      thrown
                        ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                        : 'bg-slate-800 border border-slate-700 text-slate-400'
                    }`}
                  >
                    {thrown ? snap.stuckDarts[di]?.hit.label : '–'}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <QrModal hud={props} />

      {snap.phase === 'game_over' && (
        <FinalStandings
          hud={props}
          accent="amber"
          title="Darts Complete"
          isTie={isTie}
          ranking={ranked.map((p) => ({ player: p, score: String(p.totalScore) }))}
        />
      )}
    </div>
  );
}
