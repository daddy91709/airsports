import { BASKETBALL_SPOTS, type BasketballSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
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
  onQuickShoot: () => void;
}

export function BasketballHud(props: BasketballHudProps) {
  const {
    snapshot,
    roomCode,
    connectedPlayers,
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
    onQuickShoot,
  } = props;

  const active = snapshot.players[snapshot.activePlayerIndex];
  const activeChar = getCharacterById(active?.characterId);
  const activeColor = getThemeColorById(active?.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore || b.makes - a.makes);
  const isPicking = snapshot.phase === 'pick_money_rack';
  const activePointers = isPicking
    ? pointers.filter((p) => p.visible && p.playerId === snapshot.activePlayerId)
    : [];

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 font-black text-xs tracking-wider shadow-lg">
              🏀 BASKETBALL
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-orange-400/40 text-orange-100 text-xs font-bold">
              {isPicking ? 'Choose Money Rack' : `Spot ${snapshot.spotIndex + 1}/5 • ${snapshot.spotName}`}
            </span>
            {!isPicking && (
              <span
                class={`px-3 py-1 rounded-full border text-xs font-black ${
                  snapshot.isMoneyBall
                    ? 'bg-amber-400 text-slate-950 border-yellow-200 animate-pulse'
                    : 'bg-slate-950/75 text-slate-200 border-white/15'
                }`}
              >
                {snapshot.isMoneyBall ? '💰 MONEY BALL (+2)' : `Ball ${snapshot.ballInRack}/3`}
              </span>
            )}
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
              <div
                key={lbl}
                class={`text-center ${
                  idx === snapshot.moneyRackIndex
                    ? 'text-yellow-300'
                    : idx === snapshot.spotIndex && !isPicking
                      ? 'text-amber-300'
                      : ''
                }`}
              >
                {idx === snapshot.moneyRackIndex ? `💰${lbl}` : lbl}
              </div>
            ))}
            <div class="text-right text-amber-300">PTS</div>
          </div>
          {snapshot.players.map((p, idx) => {
            const pc = getCharacterById(p.characterId);
            const isAct = idx === snapshot.activePlayerIndex && !snapshot.isGameFinished;
            const isLeader = Boolean(leaderPlayerId && p.playerId === leaderPlayerId);
            return (
              <div
                key={p.playerId}
                class={`grid grid-cols-[1.4fr_repeat(5,1fr)_0.8fr] items-center px-3 py-1 text-xs font-extrabold ${
                  isAct ? 'bg-orange-500/20 text-white' : 'text-slate-200'
                }`}
              >
                <div class="flex items-center gap-1.5 truncate">
                  <span>{pc.emoji}</span>
                  <span class="truncate">{isLeader ? `👑 ${p.name}` : p.name}</span>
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
              return (
                <div
                  key={ptr.playerId}
                  data-bb-hand={ptr.playerId}
                  class="absolute will-change-transform"
                  style={{
                    left: `${ptr.x * 100}%`,
                    top: `${ptr.y * 100}%`,
                    transform: `translate(-24%, -10%) rotate(${ptr.tiltRad}rad)`,
                    transition: 'left 45ms linear, top 45ms linear, transform 60ms linear',
                  }}
                >
                  <div class="relative w-12 h-14 drop-shadow-[0_6px_12px_rgba(15,23,42,0.4)]">
                    <svg viewBox="0 0 64 76" class="w-full h-full">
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
        <div class="self-center mt-4 mb-auto pointer-events-none select-none animate-swish-callout flex flex-col items-center">
          <div class="flex items-baseline gap-2.5">
            <span
              class={`text-5xl sm:text-6xl font-black uppercase tracking-tight bg-clip-text text-transparent ${
                snapshot.lastOutcome.points === 2
                  ? 'bg-gradient-to-b from-white via-yellow-200 to-amber-400'
                  : 'bg-gradient-to-b from-white via-amber-100 to-orange-400'
              }`}
              style={{
                filter:
                  snapshot.lastOutcome.points === 2
                    ? 'drop-shadow(0 4px 0 rgba(120,53,15,0.92)) drop-shadow(0 0 26px rgba(250,204,21,0.75))'
                    : 'drop-shadow(0 4px 0 rgba(15,23,42,0.88)) drop-shadow(0 0 22px rgba(251,146,60,0.65))',
              }}
            >
              SWISH!
            </span>
            <span
              class={`text-2xl sm:text-3xl font-black ${
                snapshot.lastOutcome.points === 2 ? 'text-yellow-300' : 'text-amber-200'
              }`}
              style={{
                filter: 'drop-shadow(0 3px 0 rgba(15,23,42,0.88))',
              }}
            >
              +{snapshot.lastOutcome.points}
            </span>
          </div>
          <div
            class={`mt-1 h-[3px] w-36 rounded-full ${
              snapshot.lastOutcome.points === 2
                ? 'bg-gradient-to-r from-transparent via-yellow-300 to-transparent shadow-[0_0_14px_rgba(250,204,21,0.9)]'
                : 'bg-gradient-to-r from-transparent via-orange-300 to-transparent shadow-[0_0_12px_rgba(251,146,60,0.8)]'
            }`}
          />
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

      {/* Bottom Shooter Dock (no locked arc gauge!) */}
      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <span class="text-2xl">{activeChar.emoji}</span>
          <div>
            <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">
              {isPicking
                ? 'Select Money Rack'
                : snapshot.phase === 'grabbing' || snapshot.phase === 'holding'
                  ? 'Ball in Hands!'
                  : snapshot.isMoneyBall
                    ? 'Money Ball (+2)'
                    : `Ball ${snapshot.ballInRack}/3`}
            </div>
            <div class="text-sm font-black" style={{ color: activeColor.hex }}>
              {active?.name ?? 'Player'}
            </div>
          </div>
          {!isPicking && (
            <button onClick={onQuickShoot} class="px-3.5 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer">
              Shoot (Space)
            </button>
          )}
        </div>

        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          {isPicking
            ? 'Point hand & Click (or Keys 1–5) to place Golden Money Rack!'
            : 'Hold pad to grab ball • Swing upward & release! • F Stats'}
        </span>
      </div>
    </div>
  );
}
