import type { TennisSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { HubPointerView } from './PartyHub.js';

export interface TennisSlotScreenPos {
  index: 0 | 1 | 2 | 3;
  x: number;
  y: number;
}

interface TennisHudProps {
  snapshot: TennisSnapshot;
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  leaderPlayerId: string | null;
  pointers: HubPointerView[];
  slotScreenPositions: TennisSlotScreenPos[];
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  exitVoteCount: number;
  exitVoteTotal: number;
  onSelectSlot: (slotIndex: 0 | 1 | 2 | 3) => void;
  onStartMatch: () => void;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
}

export function TennisHud(props: TennisHudProps) {
  const {
    snapshot,
    leaderPlayerId,
    pointers,
    slotScreenPositions,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onSelectSlot,
    onStartMatch,
    onReturnToHub,
    onToggleMute,
    onResetGame,
  } = props;

  const isPicking = snapshot.phase === 'pick_slots';
  const [g0, g1] = snapshot.teamGames;
  const [pt0, pt1] = snapshot.teamPointLabels;
  const teamA = [snapshot.slots[0], snapshot.slots[1]];
  const teamB = [snapshot.slots[2], snapshot.slots[3]];
  const winners = snapshot.winnerTeam === 0 ? teamA : teamB;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-lime-300 font-mono text-[11px]">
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

        {/* Classic Doubles Tennis Scoreboard */}
        {!isPicking && (
          <div class="w-full max-w-2xl mx-auto bg-slate-950/84 backdrop-blur-md border border-lime-400/40 rounded-2xl px-4 py-2 shadow-2xl grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3">
            <div class="flex items-center gap-2 min-w-0">
              {teamA.map((p) => (
                <span key={p.playerId} class="text-xs font-black truncate" style={{ color: getThemeColorById(p.themeColor).hex }}>
                  {getCharacterById(p.characterId).emoji} {leaderPlayerId === p.playerId ? '👑' : ''}{p.name}
                </span>
              ))}
            </div>
            <div class="text-center">
              <div class="text-[9px] font-black uppercase text-lime-300">GAMES</div>
              <div class="text-xl font-black font-mono text-white leading-none">{g0} – {g1}</div>
            </div>
            <div class="w-px h-7 bg-white/15" />
            <div class="text-center">
              <div class="text-[9px] font-black uppercase text-amber-300">PTS</div>
              <div class="text-xl font-black font-mono text-amber-200 leading-none">{pt0} – {pt1}</div>
            </div>
            <div class="flex items-center justify-end gap-2 min-w-0">
              {teamB.map((p) => (
                <span key={p.playerId} class="text-xs font-black truncate" style={{ color: getThemeColorById(p.themeColor).hex }}>
                  {getCharacterById(p.characterId).emoji} {leaderPlayerId === p.playerId ? '👑' : ''}{p.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Top-Down 2v2 Team & Side Picker (4 Grey Boxes + Gloved Pointer Hands) */}
      {isPicking && (
        <>
          <div class="fixed top-3 left-1/2 -translate-x-1/2 z-30 px-5 py-1.5 rounded-full bg-slate-950/90 border-2 border-lime-300 text-white font-black text-sm shadow-2xl whitespace-nowrap">
            🎾 2v2 TENNIS — Point hand &amp; click a grey box to pick your team &amp; side!
          </div>

          <div class="fixed inset-0 pointer-events-none z-20">
            {slotScreenPositions.map((sp) => {
              const occ = snapshot.pickAssignments[sp.index];
              const isHovered = Object.values(snapshot.hoveredSlots).includes(sp.index);
              const teamLabel = sp.index < 2 ? 'TEAM A (NEAR)' : 'TEAM B (FAR)';
              const sideLabel = sp.index % 2 === 0 ? 'LEFT' : 'RIGHT';
              const oc = occ ? getCharacterById(occ.characterId) : null;
              const ot = occ ? getThemeColorById(occ.themeColor) : null;

              return (
                <button
                  key={sp.index}
                  data-tennis-slot={sp.index}
                  onClick={() => onSelectSlot(sp.index)}
                  class={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-40 h-24 rounded-2xl border-2 backdrop-blur-sm flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    occ
                      ? 'bg-slate-900/88 border-white shadow-2xl'
                      : isHovered
                        ? 'bg-slate-500/75 border-lime-300 scale-105 shadow-[0_0_26px_rgba(163,230,53,0.7)]'
                        : 'bg-slate-600/62 hover:bg-slate-500/75 border-slate-300/70'
                  }`}
                  style={{
                    left: `${sp.x * 100}%`,
                    top: `${sp.y * 100}%`,
                    borderColor: occ && ot ? ot.hex : undefined,
                  }}
                >
                  <div class="text-[10px] font-black tracking-widest uppercase text-slate-200/90">
                    {teamLabel} • {sideLabel}
                  </div>
                  {occ && oc ? (
                    <>
                      <div class="text-3xl leading-none">{oc.emoji}</div>
                      <div class="text-sm font-black text-white">{occ.name}</div>
                    </>
                  ) : (
                    <>
                      <div class="text-lg font-black text-slate-200">OPEN</div>
                      <div class="text-[10px] font-bold text-slate-300">AI Bot if empty</div>
                    </>
                  )}
                </button>
              );
            })}

            {/* Gloved pointer hands floating over the 4 grey boxes (matching PartyHub & Basketball) */}
            {pointers
              .filter((p) => p.visible)
              .map((ptr) => {
                const tc = getThemeColorById(ptr.themeColor);
                const ch = getCharacterById(ptr.characterId);
                const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
                const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
                const px = ptr.x * vw - 11.5;
                const py = ptr.y * vh - 5.6;
                return (
                  <div
                    key={ptr.playerId}
                    data-tennis-hand={ptr.playerId}
                    class="fixed left-0 top-0 pointer-events-none z-40 will-change-transform"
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
                          stroke={tc.hex}
                          stroke-width="4.5"
                          stroke-linejoin="round"
                        />
                        <path
                          d="M27 32v10M35 33v9M43 37v7"
                          stroke={tc.hex}
                          stroke-width="2.5"
                          stroke-linecap="round"
                          opacity="0.55"
                        />
                      </svg>
                      <div
                        class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-black flex items-center gap-0.5 shadow-md whitespace-nowrap border border-white"
                        style={{ backgroundColor: tc.hex }}
                      >
                        <span>P{ptr.slot}</span>
                        <span class="text-[11px] leading-none">{ch.emoji}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>

          <div class="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-auto">
            <button
              id="tennis-start-btn"
              onClick={onStartMatch}
              class="px-7 py-2.5 rounded-full bg-lime-400 hover:bg-lime-300 text-slate-950 font-black text-sm shadow-[0_10px_28px_rgba(0,0,0,0.45)] border-2 border-white cursor-pointer whitespace-nowrap"
            >
              Start 2v2 Match →
            </button>
          </div>
        </>
      )}

      {!isPicking && snapshot.lastCallout && !snapshot.isGameFinished && (
        <ArcadeCallout text={snapshot.lastCallout} theme="emerald" size="md" />
      )}

      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-lime-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-lime-300 uppercase">Doubles Champions</div>
          <div class="text-4xl mt-2 flex justify-center gap-3">
            {winners.map((w) => (
              <span key={w.playerId}>{getCharacterById(w.characterId).emoji}</span>
            ))}
          </div>
          <h2 class="text-3xl font-black text-white mt-1">
            🏆 TEAM {snapshot.winnerTeam === 0 ? 'A' : 'B'}!
          </h2>
          <p class="text-xs font-bold text-slate-300 mt-1">
            {winners.map((w) => w.name).join(' & ')} • Games {g0}–{g1}
          </p>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-lime-400 hover:bg-lime-300 text-slate-950 font-black text-sm cursor-pointer">
              Rematch
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </div>
        </div>
      )}

      <div />
    </div>
  );
}
