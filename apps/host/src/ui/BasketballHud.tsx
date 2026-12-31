import { BASKETBALL_SPOTS, type BasketballSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { CrownIcon, FoodIcon } from './HubArtwork.js';
import type { HubPointerView } from './PartyHub.js';

export interface BasketballRackScreenPos {
  index: number;
  x: number;
  y: number;
}

interface BasketballHudProps {
  snapshot: BasketballSnapshot;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  leaderPlayerId: string | null;
  pointers: HubPointerView[];
  rackScreenPositions: BasketballRackScreenPos[];
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  exitVoteCount: number;
  exitVoteTotal: number;
  onSelectMoneyRack: (rackIndex: number) => void;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
}

export function BasketballHud(props: BasketballHudProps) {
  const {
    snapshot,
    leaderPlayerId,
    pointers,
    rackScreenPositions,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onSelectMoneyRack,
    onReturnToHub,
    onToggleMute,
    onResetGame,
  } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const activeChar = getCharacterById(active?.characterId);
  const activeColor = getThemeColorById(active?.themeColor);
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);
  const isPicking = snapshot.phase === 'pick_money_rack';
  const activePointers = isPicking
    ? pointers.filter((p) => p.visible && p.playerId === snapshot.activePlayerId)
    : [];

  // Overlapping vertical bar ordering: tallest rendered first (behind), shortest in front
  const maxPts = Math.max(18, ...snapshot.players.map((p) => p.totalScore));
  const barOrder = [...snapshot.players]
    .map((p, origIdx) => ({ p, origIdx, pct: Math.min(100, (p.totalScore / maxPts) * 100) }))
    .sort((a, b) => b.p.totalScore - a.p.totalScore || (a.origIdx === snapshot.activePlayerIndex ? 1 : -1));
  const tieBuckets = new Map<number, number>();

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex items-center justify-end gap-2 pointer-events-auto">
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

      {/* Compact Overlapping Vertical Side Score Bar (hidden during overhead rack picker) */}
      {!isPicking && !snapshot.isGameFinished && (
        <div class="fixed left-4 top-1/2 -translate-y-1/2 flex flex-col items-center gap-2 pointer-events-none z-20">
          <div class="text-[10px] font-black uppercase tracking-widest text-amber-300 bg-slate-950/90 border border-amber-400/40 px-2 py-0.5 rounded-full">
            {maxPts} PTS
          </div>
          <div class="relative w-8 h-64 sm:h-72 rounded-full bg-slate-950/90 border-2 border-white/25 overflow-visible shadow-2xl">
            <div class="absolute inset-0 rounded-full overflow-hidden">
              {barOrder.map(({ p, origIdx, pct }) => {
                const col = getThemeColorById(p.themeColor).hex;
                const isAct = origIdx === snapshot.activePlayerIndex;
                return (
                  <div
                    key={p.playerId}
                    class="absolute bottom-0 left-0 right-0 rounded-b-full transition-all duration-300"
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
                    class={`relative w-7 h-7 rounded-full bg-slate-950/95 border-2 flex items-center justify-center shadow-lg ${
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
                    class="px-1.5 py-0.5 rounded-full bg-slate-950/90 border border-white/15 font-mono text-[10px] font-black text-white leading-none"
                    style={{ color: col }}
                  >
                    {p.totalScore}
                  </span>
                </div>
              );
            })}
          </div>
          <div class="text-[9px] font-black uppercase tracking-widest text-slate-300 bg-slate-950/85 px-2 py-0.5 rounded-full">
            0
          </div>
        </div>
      )}

      {/* Overhead Money Ball Rack Picker Banner + Floating Clickable Rack Pins + Gloved Pointer Hand */}
      {isPicking && (
        <>
          <div class="self-center mt-2 mb-auto px-6 py-2 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400 border-2 border-white shadow-[0_6px_28px_rgba(245,158,11,0.55)] text-slate-950 font-black text-base sm:text-lg tracking-wide">
            💰 CHOOSE YOUR MONEY BALL RACK! • Point hand at a cart &amp; click!
          </div>

          <div class="fixed inset-0 pointer-events-none z-20">
            {rackScreenPositions.map((rp) => {
              const spot = BASKETBALL_SPOTS[rp.index];
              const hovered = snapshot.hoveredRackIndex === rp.index;
              return (
                <button
                  key={rp.index}
                  data-money-rack={rp.index}
                  onClick={() => onSelectMoneyRack(rp.index)}
                  class={`pointer-events-auto absolute -translate-x-1/2 -translate-y-full px-3.5 py-1.5 rounded-full border-2 font-black text-xs whitespace-nowrap shadow-xl transition-transform cursor-pointer ${
                    hovered
                      ? 'scale-115 bg-yellow-300 border-white text-slate-950 shadow-[0_0_26px_rgba(253,224,71,0.9)]'
                      : 'bg-slate-950/88 hover:bg-amber-400 hover:text-slate-950 border-amber-300/80 text-amber-200'
                  }`}
                  style={{
                    left: `${Math.max(8, Math.min(92, rp.x * 100))}%`,
                    top: `${Math.max(24, Math.min(84, rp.y * 100 - 4))}%`,
                  }}
                >
                  💰 #{rp.index + 1} {spot?.name ?? ''}
                </button>
              );
            })}
          </div>

          {/* Live Gloved Pointing Hand ("Manina") */}
          <div class="pointer-events-none fixed inset-0 z-40 overflow-hidden">
            {activePointers.map((ptr) => {
              const themeSpec = getThemeColorById(ptr.themeColor);
              const charSpec = getCharacterById(ptr.characterId);
              const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
              const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
              const px = ptr.x * vw - 11.5;
              const py = ptr.y * vh - 5.6;
              return (
                <div
                  key={ptr.playerId}
                  data-bb-hand={ptr.playerId}
                  class="absolute left-0 top-0 will-change-transform"
                  style={{
                    transform: `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) rotate(${ptr.tiltRad.toFixed(3)}rad)`,
                  }}
                >
                  <div class="relative w-12 h-14">
                    <svg viewBox="0 0 64 76" class="w-full h-full">
                      <path
                        d="M20 34V11c0-4 3-7 7-7s7 3 7 7v17h4c3.5 0 6 2.5 6 6v2h3c3.5 0 6 2.5 6 6v3c3 0 5.5 2.5 5.5 5.5v10c0 9-7.5 16.5-16.5 16.5H28c-7 0-12.5-4.5-15.5-11L6.5 48c-1.8-3.8-.5-8.2 3-9.8 3.2-1.5 6.8-.4 8.7 2.5L20 43.5V34z"
                        transform="translate(1.5 3)"
                        fill="rgba(15,23,42,0.22)"
                      />
                      <path
                        d="M20 34V11c0-4 3-7 7-7s7 3 7 7v17h4c3.5 0 6 2.5 6 6v2h3c3.5 0 6 2.5 6 6v3c3 0 5.5 2.5 5.5 5.5v10c0 9-7.5 16.5-16.5 16.5H28c-7 0-12.5-4.5-15.5-11L6.5 48c-1.8-3.8-.5-8.2 3-9.8 3.2-1.5 6.8-.4 8.7 2.5L20 43.5V34z"
                        fill="#ffffff"
                        stroke={themeSpec.hex}
                        stroke-width="4.5"
                        stroke-linejoin="round"
                      />
                      <path
                        d="M27 32v10M35 33v9M43 37v7"
                        stroke={themeSpec.hex}
                        stroke-width="2.5"
                        stroke-linecap="round"
                        opacity="0.55"
                      />
                    </svg>
                    <div
                      class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-black flex items-center gap-0.5 shadow-md whitespace-nowrap border border-white"
                      style={{ backgroundColor: themeSpec.hex }}
                    >
                      <span>P{ptr.slot}</span>
                      <span class="text-[11px] leading-none">{charSpec.emoji}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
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
        <div class="self-center pointer-events-auto bg-slate-950/92 border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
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

      {/* Compact Bottom Shooter Dock */}
      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/92 border border-white/15">
          <span class="text-2xl">{activeChar.emoji}</span>
          <div>
            <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {isPicking
                ? 'Select Money Rack'
                : snapshot.phase === 'grabbing' || snapshot.phase === 'holding'
                  ? `Rack ${snapshot.spotIndex + 1}/5 • Ball in Hands!`
                  : snapshot.isMoneyBall
                    ? `Rack ${snapshot.spotIndex + 1}/5 • Money Ball (+2)`
                    : `Rack ${snapshot.spotIndex + 1}/5 • Ball ${snapshot.ballInRack}/3`}
            </div>
            <div class="text-sm font-black" style={{ color: activeColor.hex }}>
              {active?.name ?? 'Player'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
