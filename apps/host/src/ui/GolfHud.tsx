import { GOLF_HOLES, type GolfSnapshot } from '@airsports/game-core';
import {
  type PlayerSummary,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { PartyLobby } from './PartyLobby.js';

export interface GolfHudProps {
  snapshot: GolfSnapshot;
  roomCode: string;
  controllerUrl: string;
  signalingStatus: 'connecting' | 'online' | 'offline';
  connectedPlayers: PlayerSummary[];
  partyHostId: string | null;
  leaderPlayerId: string | null;
  qrModalOpen: boolean;
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  keyboardPower: number;
  exitVotes: Readonly<Record<string, boolean>>;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onOpenQrModal: () => void;
  onCloseQrModal: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onQuickPutt: () => void;
}

function formatPar(rel: number): string {
  if (rel === 0) return 'E';
  return rel > 0 ? `+${rel}` : String(rel);
}

export function GolfHud(props: GolfHudProps) {
  const {
    snapshot: snap,
    roomCode,
    controllerUrl,
    signalingStatus,
    connectedPlayers,
    partyHostId,
    leaderPlayerId,
    qrModalOpen,
    muted,
    showTelemetry,
    telemetry,
    keyboardPower,
    exitVotes,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onOpenQrModal,
    onCloseQrModal,
    onToggleMute,
    onResetGame,
    onQuickPutt,
  } = props;

  const active = snap.players[snap.activePlayerIndex];
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const ranked = [...snap.players].sort((a, b) => a.totalStrokes - b.totalStrokes);
  const isTie = ranked.length > 1 && ranked[0]!.totalStrokes === ranked[1]!.totalStrokes;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top 5-Hole Mini Golf Scorecard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span class="px-3 py-1 rounded-full bg-emerald-500/85 border border-emerald-200 text-slate-950 font-black tracking-wider text-sm shadow">
              ⛳ MINI GOLF
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-emerald-300/40 text-emerald-100 text-xs font-extrabold">
              HOLE {snap.holeNumber}/{snap.totalHoles} • {snap.holeName} • PAR {snap.par}
            </span>
            {roomCode && (
              <button
                onClick={onOpenQrModal}
                class="px-3 py-1 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-600/60 text-slate-200 text-xs font-bold tracking-widest cursor-pointer"
              >
                ROOM {roomCode} • {onlineCount}/{connectedPlayers.length}
              </button>
            )}
          </div>

          <div class="flex items-center gap-2">
            {exitVoteCount > 0 && (
              <div
                data-exit-vote-banner="true"
                class="px-3 py-1 rounded-full bg-rose-500/90 border border-rose-300 text-white font-black text-xs shadow-lg flex items-center gap-1.5 animate-pulse"
              >
                <span>🚪 Exit Vote: {exitVoteCount}/{exitVoteTotal}</span>
                <span>
                  {connectedPlayers
                    .filter((p) => p.connected && exitVotes[p.playerId])
                    .map((p) => getCharacterById(p.characterId).emoji)
                    .join('')}
                </span>
              </div>
            )}
            {showTelemetry && (
              <div class="px-3 py-1 rounded-lg bg-slate-950/85 border border-emerald-500/40 text-emerald-300 font-mono text-xs">
                {telemetry.fps} FPS | {telemetry.drawCalls} DC | {telemetry.triangles} TRIS
              </div>
            )}
            <button
              onClick={onReturnToHub}
              class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-white text-slate-900 font-extrabold text-xs cursor-pointer"
            >
              Menu
            </button>
            <button
              onClick={onToggleMute}
              class="px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              {muted ? 'Audio: OFF' : 'Audio: ON'}
            </button>
            <button
              onClick={onResetGame}
              class="px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        {/* 5-Hole Compact Table */}
        <div class="bg-slate-950/80 backdrop-blur-md border border-emerald-300/35 rounded-2xl overflow-hidden shadow-xl">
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
          <div class="animate-callout px-8 py-2 rounded-2xl bg-slate-950/88 border-2 border-emerald-400 shadow-[0_0_50px_rgba(52,211,153,0.5)] text-center">
            <div class="text-4xl sm:text-5xl font-black tracking-wider bg-gradient-to-r from-emerald-200 via-yellow-200 to-sky-300 bg-clip-text text-transparent">
              {snap.lastCallout}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {active && (
          <div class="bg-slate-950/82 backdrop-blur-md border border-slate-700/70 rounded-2xl px-4 py-2.5 flex items-center gap-5">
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
                  style={{ width: `${Math.round(Math.max(keyboardPower, snap.powerPreview) * 100)}%` }}
                />
              </div>
            </div>
            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">To Cup</div>
              <div class="text-sm font-black text-emerald-300">{snap.distanceToCupM.toFixed(1)} m</div>
            </div>
            <button
              onClick={onQuickPutt}
              disabled={snap.phase !== 'aiming'}
              class="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 disabled:opacity-40 text-slate-950 font-black text-xs cursor-pointer"
            >
              Putt (Space)
            </button>
          </div>
        )}

        <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-3 py-2 text-[11px] text-slate-300 font-medium">
          <span class="text-emerald-300 font-bold">Controls:</span> A/D Aim • Hold SPACE Putt • F Stats
        </div>
      </div>

      {qrModalOpen && (
        <PartyLobby
          roomCode={roomCode}
          controllerUrl={controllerUrl}
          signalingStatus={signalingStatus}
          connectedPlayers={connectedPlayers}
          partyHostId={partyHostId}
          muted={muted}
          isModalOverlay
          onEnterHub={onCloseQrModal}
          onCloseModal={onCloseQrModal}
          onToggleMute={onToggleMute}
        />
      )}

      {snap.phase === 'game_over' && (
        <div class="fixed inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto z-30">
          <div class="w-full max-w-md bg-slate-900 border border-emerald-400/50 rounded-3xl p-8 text-center shadow-2xl">
            <div class="text-xs font-extrabold uppercase tracking-widest text-emerald-400">
              Sunny Snack Island Complete
            </div>
            <div class="text-5xl mt-3">
              {isTie ? '🏆' : getCharacterById(ranked[0]!.characterId).emoji}
            </div>
            <h2 class="text-3xl font-black text-white mt-2">
              {isTie ? 'TIE GAME!' : `🏆 ${ranked[0]!.name} WINS!`}
            </h2>
            <div class="flex flex-col gap-2 my-5 text-left">
              {ranked.map((pl, rank) => (
                <div
                  key={pl.playerId}
                  class="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700 border-l-4"
                  style={{ borderLeftColor: getThemeColorById(pl.themeColor).hex }}
                >
                  <span class="flex items-center gap-2 font-black text-white">
                    <span class="text-slate-400 font-mono text-sm">#{rank + 1}</span>
                    <span>{getCharacterById(pl.characterId).emoji}</span>
                    <span>{pl.name}</span>
                  </span>
                  <span class="text-xl font-black text-emerald-300">
                    {pl.totalStrokes} ({formatPar(pl.relativeToPar)})
                  </span>
                </div>
              ))}
            </div>
            <div class="flex flex-col gap-2">
              <button
                onClick={onResetGame}
                class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 font-black text-base cursor-pointer"
              >
                Play Again
              </button>
              <button
                onClick={onReturnToHub}
                class="w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-extrabold text-sm cursor-pointer"
              >
                Back to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
