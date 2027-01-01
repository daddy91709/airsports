import { BASKETBALL_SPOTS } from '@airsports/game-core';
import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';
import { PointerHandLayer } from './PointerHandLayer.js';
import type { SportHudProps } from './hudState.js';
import { ChampionCard, HudControls } from './hudKit.js';

export function BasketballHud(props: SportHudProps<'basketball'>) {
  const { snapshot, leaderPlayerId, pointers, pickerPositions, onPickOption } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const activeColor = getThemeColorById(active?.themeColor);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);
  const isPicking = snapshot.phase === 'pick_money_rack';
  const activePointers = pointers.filter((p) => p.playerId === snapshot.activePlayerId);

  // Overlapping vertical bar ordering: tallest rendered first (behind), shortest in front
  const maxPts = Math.max(18, ...snapshot.players.map((p) => p.totalScore));
  const barOrder = [...snapshot.players]
    .map((p, origIdx) => ({ p, origIdx, pct: Math.min(100, (p.totalScore / maxPts) * 100) }))
    .sort((a, b) => b.p.totalScore - a.p.totalScore || (a.origIdx === snapshot.activePlayerIndex ? 1 : -1));
  const tieBuckets = new Map<number, number>();

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <HudControls hud={props} accent="amber" />

      {/* Compact Overlapping Vertical Side Score Bar (hidden during overhead rack picker) */}
      {!isPicking && !snapshot.isGameFinished && (
        <div class="fixed left-4 top-1/2 -translate-y-1/2 flex flex-col items-center gap-2 pointer-events-none z-20">
          <div class="tag text-[10px] font-display uppercase tracking-widest text-amber-300 px-2 py-0.5">
            {maxPts} PTS
          </div>
          <div class="relative w-8 h-64 sm:h-72 bg-ink/90 border-2 border-paper/50">
            <div class="absolute inset-0 overflow-hidden">
              {barOrder.map(({ p, origIdx, pct }) => {
                const col = getThemeColorById(p.themeColor).hex;
                const isAct = origIdx === snapshot.activePlayerIndex;
                return (
                  <div
                    key={p.playerId}
                    class="absolute bottom-0 left-0 right-0 transition-all duration-300"
                    style={{
                      height: `${Math.max(4, pct)}%`,
                      backgroundColor: col,
                      opacity: isAct ? 1 : 0.88,
                      borderTop: '2px solid rgba(255,255,255,0.9)',
                    }}
                  />
                );
              })}
            </div>
            {/* Character avatar badges anchored at the tip of each player's fill */}
            {barOrder.map(({ p, origIdx, pct }) => {
              const col = getThemeColorById(p.themeColor).hex;
              const isAct = origIdx === snapshot.activePlayerIndex;
              const isLeader = Boolean(leaderPlayerId && p.playerId === leaderPlayerId);
              const bucket = Math.round(pct / 8);
              const tieIdx = tieBuckets.get(bucket) ?? 0;
              tieBuckets.set(bucket, tieIdx + 1);
              return (
                <div
                  key={`av-${p.playerId}`}
                  class="absolute flex items-center gap-1 transition-all duration-300"
                  style={{
                    bottom: `calc(${Math.max(4, pct)}% - 14px)`,
                    left: `${36 + tieIdx * 54}px`,
                  }}
                >
                  <div
                    class={`relative w-7 h-7 rounded-full bg-slate-950/95 border-2 flex items-center justify-center ${
                      isAct ? 'scale-110' : ''
                    }`}
                    style={{ borderColor: col }}
                  >
                    <FoodIcon id={p.characterId} className="w-5 h-5" />
                    {isLeader && (
                      <span class="absolute -top-2.5 left-1/2 -translate-x-1/2">
                        <CrownIcon className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                  <span
                    class="tag px-1.5 py-0.5 text-[10px] font-display text-white leading-none"
                    style={{ color: col }}
                  >
                    {p.totalScore}
                  </span>
                </div>
              );
            })}
          </div>
          <div class="tag text-[9px] font-display uppercase tracking-widest text-slate-300 px-2 py-0.5">
            0
          </div>
        </div>
      )}

      {/* Overhead Money Ball Rack Picker Banner + Floating Clickable Rack Pins + Gloved Pointer Hand */}
      {isPicking && (
        <>
          <div class="sticker self-center mt-2 mb-auto px-6 py-2 bg-mustard text-ink font-display text-base sm:text-lg">
            CHOOSE YOUR MONEY BALL RACK! • Point hand at a cart &amp; click!
          </div>

          <div class="fixed inset-0 pointer-events-none z-20">
            {pickerPositions.map((rp) => {
              const spot = BASKETBALL_SPOTS[rp.index];
              const hovered = snapshot.hoveredRackIndex === rp.index;
              return (
                <button
                  key={rp.index}
                  data-money-rack={rp.index}
                  onClick={() => onPickOption(rp.index)}
                  class={`btn pointer-events-auto absolute -translate-x-1/2 -translate-y-full px-3.5 py-1.5 text-xs whitespace-nowrap ${
                    hovered
                      ? 'scale-115 bg-mustard text-ink'
                      : 'bg-paper hover:bg-mustard text-ink'
                  }`}
                  style={{
                    left: `${Math.max(8, Math.min(92, rp.x * 100))}%`,
                    top: `${Math.max(24, Math.min(84, rp.y * 100 - 4))}%`,
                  }}
                >
                  #{rp.index + 1} {spot?.name ?? ''}
                </button>
              );
            })}
          </div>

          {/* Live Gloved Pointing Hand ("Manina") */}
          <PointerHandLayer pointers={activePointers} attr="bb-hand" />
        </>
      )}

      {/* Perfect Swish Floating Typography (no box, only on clean swish!) */}
      {snapshot.phase === 'result' && snapshot.lastOutcome?.made && snapshot.lastOutcome.pureSwish && (
        <ArcadeCallout
          text="SWISH!"
          accent={`+${snapshot.lastOutcome.points}`}
          theme={snapshot.lastOutcome.points === 2 ? 'gold' : 'sunset'}
          size="lg"
          className="self-center mt-4 mb-auto"
        />
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <ChampionCard
          hud={props}
          accent="amber"
          title="Sunset Rooftop Champion"
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts (${p.makes}/${p.attempts})` }))}
        />
      )}

      {/* Compact Bottom Shooter Dock */}
      <div class="flex items-end justify-between gap-3">
        <div class="board pointer-events-auto flex items-center gap-3 px-4 py-2.5">
          {active && <FoodIcon id={active.characterId} className="w-8 h-8 shrink-0" />}
          <div>
            <div class="text-[10px] font-display uppercase tracking-widest text-slate-400">
              {isPicking
                ? 'Select Money Rack'
                : snapshot.phase === 'grabbing' || snapshot.phase === 'holding'
                  ? `Rack ${snapshot.spotIndex + 1}/5 • Ball in Hands!`
                  : snapshot.isMoneyBall
                    ? `Rack ${snapshot.spotIndex + 1}/5 • Money Ball (+2)`
                    : `Rack ${snapshot.spotIndex + 1}/5 • Ball ${snapshot.ballInRack}/3`}
            </div>
            <div class="text-sm font-display" style={{ color: activeColor.hex }}>
              {active?.name ?? 'Player'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
