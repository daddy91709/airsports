import type { PingPongSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';

interface PingPongHudProps {
  snapshot: PingPongSnapshot;
  roomCode: string;
  connectedPlayers: PlayerSummary[];
  leaderPlayerId: string | null;
  muted: boolean;
  showTelemetry: boolean;
  telemetry: RenderTelemetry;
  exitVoteCount: number;
  exitVoteTotal: number;
  onReturnToHub: () => void;
  onToggleMute: () => void;
  onResetGame: () => void;
  onQuickStroke: () => void;
}

export function PingPongHud(props: PingPongHudProps) {
  const {
    snapshot,
    roomCode,
    connectedPlayers,
    leaderPlayerId,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onToggleMute,
    onResetGame,
    onQuickStroke,
  } = props;

  const [p0, p1] = snapshot.players;
  const c0 = getCharacterById(p0.characterId);
  const c1 = getCharacterById(p1.characterId);
  const t0 = getThemeColorById(p0.themeColor);
  const t1 = getThemeColorById(p1.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const winner = snapshot.players.find((p) => p.playerId === snapshot.winnerPlayerId) ?? p0;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-xs tracking-wider shadow-lg">
              🏓 PING PONG
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-amber-400/40 text-amber-100 text-xs font-bold">
              First to 7 • Rally: {snapshot.rallyCount}
            </span>
            {roomCode && (
              <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-slate-200 text-xs font-bold">
                ROOM {roomCode} • {onlineCount} PHONE{onlineCount === 1 ? '' : 'S'}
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

        {/* Arcade Match Scoreboard */}
        <div class="w-full max-w-xl mx-auto flex items-center justify-between bg-slate-950/82 backdrop-blur-md border border-amber-400/35 rounded-2xl px-5 py-2 shadow-2xl">
          <div class="flex items-center gap-2.5">
            <span class="text-2xl">{c0.emoji}</span>
            <span class="text-sm font-black" style={{ color: t0.hex }}>{leaderPlayerId === p0.playerId ? '👑 ' : ''}{p0.name}</span>
          </div>
          <div class="text-3xl font-black font-mono text-white tracking-widest">
            <span class="text-amber-300">{p0.score}</span>
            <span class="text-slate-500 mx-2">–</span>
            <span class="text-sky-300">{p1.score}</span>
          </div>
          <div class="flex items-center gap-2.5">
            <span class="text-sm font-black" style={{ color: t1.hex }}>
              {leaderPlayerId === p1.playerId ? '👑 ' : ''}{p1.name} {p1.isAi ? '(AI)' : ''}
            </span>
            <span class="text-2xl">{c1.emoji}</span>
          </div>
        </div>
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/85 border-2 border-amber-300 shadow-2xl">
          <div class="text-2xl font-black bg-gradient-to-r from-amber-200 via-yellow-300 to-sky-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">Table Tennis Champion</div>
          <div class="text-5xl mt-2">{getCharacterById(winner.characterId).emoji}</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {winner.name}</h2>
          <p class="text-xs font-bold text-slate-300 mt-1">{p0.name} {p0.score} – {p1.score} {p1.name}</p>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm cursor-pointer">
              Rematch
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </div>
        </div>
      )}

      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <button onClick={onQuickStroke} class="px-4 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer">
            🏓 Swing (Space)
          </button>
          <span class="text-xs font-bold text-slate-300">
            Swing when the GREEN halo lights up on the ball!
          </span>
        </div>
        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          Keyboard: Space / A / D Swing • F Stats
        </span>
      </div>
    </div>
  );
}
