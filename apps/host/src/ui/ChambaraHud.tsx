import { CHAMBARA_CONSTANTS, type ChambaraSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';

interface ChambaraHudProps {
  snapshot: ChambaraSnapshot;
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
  onQuickSlash: () => void;
}

export function ChambaraHud(props: ChambaraHudProps) {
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
    onQuickSlash,
  } = props;

  const [f0, f1] = snapshot.fighters;
  const c0 = getCharacterById(f0.characterId);
  const c1 = getCharacterById(f1.characterId);
  const t0 = getThemeColorById(f0.themeColor);
  const t1 = getThemeColorById(f1.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const winner = snapshot.fighters.find((f) => f.playerId === snapshot.winnerPlayerId) ?? f0;

  const edgePct = (x: number, isLeft: boolean) => {
    const distToEdge = isLeft
      ? CHAMBARA_CONSTANTS.RING_RADIUS + x
      : CHAMBARA_CONSTANTS.RING_RADIUS - x;
    return Math.max(0, Math.min(100, Math.round((distToEdge / (CHAMBARA_CONSTANTS.RING_RADIUS * 1.4)) * 100)));
  };

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {/* Top Bar + Versus Duel Header */}
      <div class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-rose-600 to-orange-500 text-white font-black text-xs tracking-wider shadow-lg">
              ⚔️ CHAMBARA
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-rose-400/40 text-rose-100 text-xs font-bold">
              Round {snapshot.round} • Best of 3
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

        {/* VS Duel Bar */}
        <div class="w-full max-w-4xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/80 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-2.5 shadow-2xl">
          {/* Fighter 1 (Left) */}
          <div class="flex items-center gap-3">
            <span class="text-3xl leading-none">{c0.emoji}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-black truncate" style={{ color: t0.hex }}>
                  {leaderPlayerId === f0.playerId ? '👑 ' : ''}{f0.name}
                </span>
                <span class="flex gap-1">
                  {[0, 1].map((pip) => (
                    <span
                      key={pip}
                      class={`w-3.5 h-3.5 rounded-full border ${
                        f0.roundsWon > pip
                          ? 'bg-amber-400 border-yellow-200 shadow-[0_0_8px_#facc15]'
                          : 'bg-slate-800 border-slate-600'
                      }`}
                    />
                  ))}
                </span>
              </div>
              <div class="h-2 rounded-full bg-slate-800 overflow-hidden mt-1">
                <div
                  class="h-full transition-all duration-100"
                  style={{ width: `${edgePct(f0.x, true)}%`, backgroundColor: t0.hex }}
                />
              </div>
              <div class="text-[10px] font-black uppercase tracking-wider mt-0.5 text-slate-300">
                {f0.stunTimer > 0
                  ? '💫 STUNNED!'
                  : f0.guardAngle !== 'none'
                    ? `🛡️ ${f0.guardAngle.toUpperCase()} GUARD`
                    : `Footing • ${f0.hitsLanded} hits`}
              </div>
            </div>
          </div>

          {/* Center Round Clock */}
          <div class="px-3.5 py-1.5 rounded-xl bg-slate-900 border border-amber-400/40 text-center">
            <div class="text-[9px] font-black uppercase tracking-widest text-amber-300">TIME</div>
            <div class="text-2xl font-black font-mono text-white leading-none">
              {Math.ceil(snapshot.roundTimeLeft)}
            </div>
          </div>

          {/* Fighter 2 (Right / AI) */}
          <div class="flex items-center gap-3 flex-row-reverse text-right">
            <span class="text-3xl leading-none">{c1.emoji}</span>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2 flex-row-reverse">
                <span class="text-sm font-black truncate" style={{ color: t1.hex }}>
                  {leaderPlayerId === f1.playerId ? '👑 ' : ''}{f1.name} {f1.isAi ? '(AI)' : ''}
                </span>
                <span class="flex gap-1">
                  {[0, 1].map((pip) => (
                    <span
                      key={pip}
                      class={`w-3.5 h-3.5 rounded-full border ${
                        f1.roundsWon > pip
                          ? 'bg-amber-400 border-yellow-200 shadow-[0_0_8px_#facc15]'
                          : 'bg-slate-800 border-slate-600'
                      }`}
                    />
                  ))}
                </span>
              </div>
              <div class="h-2 rounded-full bg-slate-800 overflow-hidden mt-1">
                <div
                  class="h-full ml-auto transition-all duration-100"
                  style={{ width: `${edgePct(f1.x, false)}%`, backgroundColor: t1.hex }}
                />
              </div>
              <div class="text-[10px] font-black uppercase tracking-wider mt-0.5 text-slate-300">
                {f1.stunTimer > 0
                  ? '💫 STUNNED!'
                  : f1.guardAngle !== 'none'
                    ? `🛡️ ${f1.guardAngle.toUpperCase()} GUARD`
                    : `Footing • ${f1.hitsLanded} hits`}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Center Action Callout */}
      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/85 border-2 border-amber-300 shadow-[0_0_45px_rgba(244,63,94,0.45)]">
          <div class="text-2xl sm:text-3xl font-black tracking-wide bg-gradient-to-r from-yellow-200 via-rose-300 to-orange-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {/* Game Over Victory Podium */}
      {snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">
            Sunset Pagoda Swordmaster
          </div>
          <div class="text-5xl mt-2">{getCharacterById(winner.characterId).emoji}</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {winner.name}</h2>
          <p class="text-xs font-bold text-slate-300 mt-1">
            {f0.name} {f0.roundsWon} – {f1.roundsWon} {f1.name}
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
          <button onClick={onQuickSlash} class="px-4 py-1.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white font-black text-xs cursor-pointer">
            ⚔️ Slash (Space)
          </button>
          <span class="text-xs font-bold text-slate-300">
            Hold Shift = Guard • Parrying stuns the attacker!
          </span>
        </div>
        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          Keyboard: Space/A/D/W Slash • Shift Guard • F Stats
        </span>
      </div>
    </div>
  );
}
