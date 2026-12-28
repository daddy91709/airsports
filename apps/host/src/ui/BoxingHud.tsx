import type { BoxingSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';

interface BoxingHudProps {
  snapshot: BoxingSnapshot;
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
  onQuickPunch: () => void;
}

export function BoxingHud(props: BoxingHudProps) {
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
    onQuickPunch,
  } = props;

  const [b0, b1] = snapshot.boxers;
  const c0 = getCharacterById(b0.characterId);
  const c1 = getCharacterById(b1.characterId);
  const t0 = getThemeColorById(b0.themeColor);
  const t1 = getThemeColorById(b1.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const winner = snapshot.boxers.find((b) => b.playerId === snapshot.winnerPlayerId) ?? b0;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-red-500 to-rose-600 text-white font-black text-xs tracking-wider shadow-lg">
              🥊 BOXING
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-rose-400/40 text-rose-100 text-xs font-bold">
              2 KDs = TKO!
            </span>
            {roomCode && (
              <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-slate-200 text-xs font-bold">
                ROOM {roomCode} • {onlineCount} PHONE{onlineCount === 1 ? '' : 'S'}
              </span>
            )}
          </div>

          <div class="flex items-center gap-2 pointer-events-auto">
            {showTelemetry && (
              <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-rose-300 font-mono text-[11px]">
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

        {/* VS Health & Knockdown Bar */}
        <div class="w-full max-w-4xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/82 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-2.5 shadow-2xl">
          <div class="flex items-center gap-3">
            <span class="text-3xl leading-none">{c0.emoji}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between">
                <span class="text-sm font-black truncate" style={{ color: t0.hex }}>{leaderPlayerId === b0.playerId ? '👑 ' : ''}{b0.name}</span>
                <span class="text-[11px] font-black text-amber-300">HP {b0.hp}%</span>
              </div>
              <div class="h-3 rounded-full bg-slate-800 overflow-hidden mt-1">
                <div class="h-full transition-all duration-100" style={{ width: `${b0.hp}%`, backgroundColor: t0.hex }} />
              </div>
              <div class="text-[10px] font-black uppercase mt-0.5 text-slate-300">
                {b0.counterWindowTimer > 0 ? '⚡ COUNTER READY!' : b0.guarding ? '🛡️ GUARDING' : `KDs Taken: ${b0.knockdownsTaken}/2`}
              </div>
            </div>
          </div>

          <div class="px-3.5 py-1.5 rounded-xl bg-slate-900 border border-rose-400/40 text-center">
            <div class="text-[9px] font-black uppercase tracking-widest text-rose-300">BELL</div>
            <div class="text-2xl font-black font-mono text-white leading-none">{Math.ceil(snapshot.timeLeft)}</div>
          </div>

          <div class="flex items-center gap-3 flex-row-reverse text-right">
            <span class="text-3xl leading-none">{c1.emoji}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between flex-row-reverse">
                <span class="text-sm font-black truncate" style={{ color: t1.hex }}>
                  {leaderPlayerId === b1.playerId ? '👑 ' : ''}{b1.name} {b1.isAi ? '(AI)' : ''}
                </span>
                <span class="text-[11px] font-black text-amber-300">HP {b1.hp}%</span>
              </div>
              <div class="h-3 rounded-full bg-slate-800 overflow-hidden mt-1">
                <div class="h-full ml-auto transition-all duration-100" style={{ width: `${b1.hp}%`, backgroundColor: t1.hex }} />
              </div>
              <div class="text-[10px] font-black uppercase mt-0.5 text-slate-300">
                {b1.counterWindowTimer > 0 ? '⚡ COUNTER READY!' : b1.guarding ? '🛡️ GUARDING' : `KDs Taken: ${b1.knockdownsTaken}/2`}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Action Callout */}
      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/88 border-2 border-rose-400 shadow-2xl">
          <div class="text-2xl sm:text-3xl font-black bg-gradient-to-r from-yellow-200 via-rose-300 to-sky-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {/* Game Over Podium */}
      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">Neon Candy Heavyweight Champ</div>
          <div class="text-5xl mt-2">{getCharacterById(winner.characterId).emoji}</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {winner.name}</h2>
          <p class="text-xs font-bold text-slate-300 mt-1">
            Punches Landed: {b0.name} {b0.punchesLanded} – {b1.punchesLanded} {b1.name}
          </p>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white font-black text-sm cursor-pointer">
              Rematch
            </button>
            <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
              Main Menu
            </button>
          </div>
        </div>
      )}

      {/* Bottom Controls Strip */}
      <div class="flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <button onClick={onQuickPunch} class="px-4 py-1.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white font-black text-xs cursor-pointer">
            🥊 Uppercut (Space)
          </button>
          <span class="text-xs font-bold text-slate-300">
            A/D Jab/Hook • W/S Weave Dodge • Shift Guard
          </span>
        </div>
        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          Weave past punches to unlock ⚡ COUNTER SMASH!
        </span>
      </div>
    </div>
  );
}
