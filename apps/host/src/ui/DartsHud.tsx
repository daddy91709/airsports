import type { DartsSnapshot } from '@airsports/game-core';
import {
  type PlayerSummary,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { PartyLobby } from './PartyLobby.js';

export interface DartsHudProps {
  snapshot: DartsSnapshot;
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
  exitVotes: Readonly<Record<string, boolean>>;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onOpenQrModal: () => void;
  onCloseQrModal: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onQuickThrow: () => void;
}

export function DartsHud(props: DartsHudProps) {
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
    exitVotes,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onOpenQrModal,
    onCloseQrModal,
    onToggleMute,
    onResetGame,
    onQuickThrow,
  } = props;

  const active = snap.players[snap.activePlayerIndex];
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const ranked = [...snap.players].sort((a, b) => b.totalScore - a.totalScore);
  const isTie = ranked.length > 1 && ranked[0]!.totalScore === ranked[1]!.totalScore;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top Darts Pub Scoreboard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span class="px-3 py-1 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 font-black tracking-wider text-sm">
              🎯 AIRSPORTS DARTS
            </span>
            <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-amber-400/30 text-amber-100 text-xs font-extrabold">
              ROUND {snap.round}/{snap.maxRounds}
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

        {/* Compact Pub Chalkboard Score Strip (1..4 players) */}
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {snap.players.map((pl, idx) => {
            const c = getCharacterById(pl.characterId);
            const t = getThemeColorById(pl.themeColor);
            const isActive = !snap.isGameFinished && idx === snap.activePlayerIndex;
            const isCrown = leaderPlayerId === pl.playerId;
            return (
              <div
                key={pl.playerId}
                class={`rounded-2xl bg-slate-950/85 backdrop-blur-md border-2 px-3 py-2 flex items-center justify-between transition-all ${
                  isActive ? 'scale-[1.02] shadow-lg' : 'border-slate-700/70 opacity-90'
                }`}
                style={{
                  borderColor: isActive ? t.hex : undefined,
                  borderLeftWidth: '5px',
                  borderLeftColor: t.hex,
                }}
              >
                <div class="flex items-center gap-2 min-w-0">
                  <span class="text-xl leading-none">{c.emoji}</span>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1">
                      {isCrown && <span class="text-xs">👑</span>}
                      <span class="text-xs font-black text-white truncate">{pl.name}</span>
                    </div>
                    <div class="text-[10px] font-bold text-slate-400">
                      {isActive ? `Dart ${snap.dartInTurn}/3 • +${pl.currentTurnScore}` : `Rounds: ${pl.rounds.length}/${snap.maxRounds}`}
                    </div>
                  </div>
                </div>
                <div class="text-2xl font-black text-amber-300 pl-2">{pl.totalScore}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Center Callout Banner */}
      {snap.lastCallout && (
        <div class="flex items-start justify-center mb-auto mt-3">
          <div class="animate-callout px-8 py-2 rounded-2xl bg-slate-950/88 border-2 border-amber-400 shadow-[0_0_50px_rgba(251,191,36,0.5)] text-center">
            <div class="text-4xl sm:text-5xl font-black tracking-wider bg-gradient-to-r from-yellow-200 via-amber-300 to-rose-400 bg-clip-text text-transparent">
              {snap.lastCallout}
            </div>
            {snap.lastHit && (
              <div class="text-xs font-extrabold tracking-[0.2em] text-slate-200 mt-0.5">
                {snap.lastHit.label} • +{snap.lastHit.score}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Aim / Throw Controls */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {active && (
          <div class="bg-slate-950/85 backdrop-blur-md border border-slate-700/70 rounded-2xl px-4 py-2.5 flex items-center gap-4">
            <div class="flex items-center gap-2 pr-3 border-r border-slate-800">
              <span class="text-2xl leading-none">{getCharacterById(active.characterId).emoji}</span>
              <div>
                <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Thrower • Dart {snap.dartInTurn}/3
                </div>
                <div
                  class="text-xs font-black"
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
                    class={`px-2 py-1 rounded-lg text-xs font-black ${
                      thrown
                        ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                        : 'bg-slate-800 border border-slate-700 text-slate-400'
                    }`}
                  >
                    {thrown ? snap.stuckDarts[di]?.hit.label : `🎯`}
                  </span>
                );
              })}
            </div>
            <button
              onClick={onQuickThrow}
              disabled={snap.phase !== 'aiming'}
              class="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 disabled:opacity-40 text-slate-950 font-black text-xs cursor-pointer"
            >
              Throw (Space)
            </button>
          </div>
        )}

        <div class="bg-slate-950/75 border border-slate-800 rounded-xl px-3 py-2 text-[11px] text-slate-300 font-medium">
          <span class="text-amber-300 font-bold">Controls:</span> WASD / Arrows Aim • Space Throw • F Stats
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
          <div class="w-full max-w-md bg-slate-900 border border-amber-400/50 rounded-3xl p-8 text-center shadow-2xl">
            <div class="text-xs font-extrabold uppercase tracking-widest text-amber-400">
              Darts Complete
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
                  <span class="text-xl font-black text-amber-300">{pl.totalScore}</span>
                </div>
              ))}
            </div>
            <div class="flex flex-col gap-2">
              <button
                onClick={onResetGame}
                class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-base cursor-pointer"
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
