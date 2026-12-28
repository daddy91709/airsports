import type { ChambaraBracketMatch, ChambaraSnapshot } from '@airsports/game-core';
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
  onAdvanceBracket?: () => void;
}

function BracketMatchCard(props: {
  match: ChambaraBracketMatch;
  isCurrent: boolean;
  leaderPlayerId: string | null;
}) {
  const { match, isCurrent, leaderPlayerId } = props;
  const row = (
    slot: ChambaraBracketMatch['p1'],
    score: number,
    isWinner: boolean,
    fallback: string,
  ) => {
    const ch = slot ? getCharacterById(slot.characterId) : null;
    const tc = slot ? getThemeColorById(slot.themeColor) : null;
    return (
      <div
        class={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border ${
          isWinner
            ? 'bg-amber-400/20 border-amber-300/70 text-white'
            : 'bg-slate-900/75 border-white/10 text-slate-200'
        }`}
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-lg leading-none">{ch ? ch.emoji : '❔'}</span>
          <span
            class="text-xs font-black truncate"
            style={tc ? { color: tc.hex } : undefined}
          >
            {slot && leaderPlayerId === slot.playerId ? '👑 ' : ''}
            {slot ? slot.name : fallback}
          </span>
        </div>
        <span class="font-mono text-xs font-black text-amber-300">
          {match.isBye && !slot ? 'BYE' : match.status === 'done' ? score : ''}
        </span>
      </div>
    );
  };

  return (
    <div
      class={`rounded-2xl p-3 bg-slate-950/90 border-2 shadow-xl transition-all ${
        isCurrent
          ? 'border-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.45)] scale-[1.03]'
          : match.status === 'done'
            ? 'border-emerald-400/50'
            : 'border-white/15'
      }`}
    >
      <div class="flex items-center justify-between mb-2">
        <span class="text-[10px] font-black uppercase tracking-widest text-amber-300">
          {match.label}
        </span>
        <span
          class={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
            isCurrent
              ? 'bg-amber-400 text-slate-950'
              : match.status === 'done'
                ? 'bg-emerald-500/25 text-emerald-300'
                : 'bg-slate-800 text-slate-400'
          }`}
        >
          {match.isBye ? 'BYE' : isCurrent ? 'UP NEXT' : match.status === 'done' ? 'FINAL' : 'BO3'}
        </span>
      </div>
      <div class="flex flex-col gap-1.5">
        {row(match.p1, match.p1Score, Boolean(match.p1 && match.winnerId === match.p1.playerId), 'TBD')}
        {row(
          match.p2,
          match.p2Score,
          Boolean(match.p2 && match.winnerId === match.p2.playerId),
          match.isBye ? 'BYE (Advances)' : 'TBD',
        )}
      </div>
    </div>
  );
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
    onAdvanceBracket,
  } = props;

  const [f0, f1] = snapshot.fighters;
  const c0 = getCharacterById(f0.characterId);
  const c1 = getCharacterById(f1.characterId);
  const t0 = getThemeColorById(f0.themeColor);
  const t1 = getThemeColorById(f1.themeColor);
  const onlineCount = connectedPlayers.filter((p) => p.connected).length;
  const winner = snapshot.fighters.find((f) => f.playerId === snapshot.winnerPlayerId) ?? f0;

  const isBracketOverlay =
    Boolean(snapshot.tournament) &&
    (snapshot.phase === 'bracket_intro' || snapshot.phase === 'bracket_between');
  const isSplitScreen =
    !isBracketOverlay &&
    !(Boolean(snapshot.tournament) && snapshot.isGameFinished) &&
    !f0.isAi &&
    !f1.isAi;
  const activeR = Math.max(0.5, snapshot.currentRingRadius);

  const edgePct = (x: number, isLeft: boolean) => {
    const distToEdge = isLeft ? activeR + x : activeR - x;
    return Math.max(0, Math.min(100, Math.round((distToEdge / (activeR * 1.4)) * 100)));
  };

  const tState = snapshot.tournament;
  const championSlot =
    tState?.championId
      ? tState.matches[2].p1?.playerId === tState.championId
        ? tState.matches[2].p1
        : tState.matches[2].p2
      : null;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {/* Split-Screen crisp center divider for local 2P duel! */}
      {isSplitScreen && (
        <div class="fixed top-0 bottom-0 left-1/2 -translate-x-1/2 w-1 bg-gradient-to-b from-amber-300 via-rose-500 to-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.75)] z-0" />
      )}

      {/* Top Bar + Versus Duel Header */}
      <div class="relative z-10 flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-2 pointer-events-auto">
            <span class="px-3.5 py-1 rounded-full bg-gradient-to-r from-rose-600 to-orange-500 text-white font-black text-xs tracking-wider shadow-lg">
              ⚔️ CHAMBARA
            </span>
            <span class="px-3 py-1 rounded-full bg-slate-950/75 border border-rose-400/40 text-rose-100 text-xs font-bold">
              {tState ? `${tState.matches[tState.currentMatchIndex]?.label ?? 'Match'} • ` : ''}
              Round {snapshot.round} • Best of 3
            </span>
            <span
              class={`px-3 py-1 rounded-full border text-xs font-black ${
                snapshot.ringWarning
                  ? 'bg-red-600/90 border-yellow-200 text-white animate-pulse'
                  : 'bg-slate-950/75 border-amber-400/40 text-amber-200'
              }`}
            >
              {snapshot.ringWarning
                ? '⚠️ RING SHRINKING!'
                : `⭕ Ring ${snapshot.currentRingRadius.toFixed(1)}m`}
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

        {/* VS Duel Bar (hidden behind full bracket screen) */}
        {!isBracketOverlay && (
          <div class="w-full max-w-4xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/80 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-2 shadow-2xl">
            {/* Fighter 1 (Left) */}
            <div class="flex items-center gap-3">
              <span class="text-3xl leading-none">{c0.emoji}</span>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-black truncate" style={{ color: t0.hex }}>
                    {leaderPlayerId === f0.playerId ? '👑 ' : ''}{f0.name}
                    {isSplitScreen ? ' • P1' : ''}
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
                    ? `💫 OFF BALANCE! ${f0.stunTimer.toFixed(1)}s`
                    : f0.guardAngle !== 'none'
                      ? `🛡️ ${f0.guardAngle.replace('_', ' ').toUpperCase()} GUARD`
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
                    {leaderPlayerId === f1.playerId ? '👑 ' : ''}{f1.name} {f1.isAi ? '(AI)' : isSplitScreen ? '• P2' : ''}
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
                    ? `💫 OFF BALANCE! ${f1.stunTimer.toFixed(1)}s`
                    : f1.guardAngle !== 'none'
                      ? `🛡️ ${f1.guardAngle.replace('_', ' ').toUpperCase()} GUARD`
                      : `Footing • ${f1.hitsLanded} hits`}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tournament Single-Elimination Bracket Screen (Before & After Every Match + Final!) */}
      {tState && (isBracketOverlay || snapshot.isGameFinished) && (
        <div class="relative z-20 self-center my-auto pointer-events-auto w-full max-w-3xl bg-slate-950/90 backdrop-blur-lg border-2 border-amber-300/80 rounded-3xl p-6 shadow-2xl">
          <div class="text-center mb-4">
            <div class="text-[11px] font-black tracking-[0.22em] text-amber-300 uppercase">
              {snapshot.isGameFinished
                ? '🏆 TOURNAMENT COMPLETE'
                : snapshot.phase === 'bracket_intro'
                  ? '⚔️ SINGLE-ELIMINATION BRACKET • BEST OF 3'
                  : '⚔️ UPDATED TOURNAMENT BRACKET'}
            </div>
            <h2 class="text-2xl sm:text-3xl font-black text-white mt-0.5">
              {snapshot.isGameFinished && championSlot
                ? `${getCharacterById(championSlot.characterId).emoji} ${championSlot.name} is Champion!`
                : `Next: ${f0.name} vs ${f1.name}`}
            </h2>
          </div>

          <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div class="flex flex-col gap-3">
              <BracketMatchCard
                match={tState.matches[0]}
                isCurrent={!snapshot.isGameFinished && tState.currentMatchIndex === 0}
                leaderPlayerId={leaderPlayerId}
              />
              <BracketMatchCard
                match={tState.matches[1]}
                isCurrent={!snapshot.isGameFinished && tState.currentMatchIndex === 1}
                leaderPlayerId={leaderPlayerId}
              />
            </div>

            {/* Connecting bracket lines */}
            <div class="w-8 h-32 border-y-2 border-r-2 border-amber-300/60 rounded-r-xl" />

            <div class="flex flex-col gap-3">
              <BracketMatchCard
                match={tState.matches[2]}
                isCurrent={!snapshot.isGameFinished && tState.currentMatchIndex === 2}
                leaderPlayerId={leaderPlayerId}
              />
              {snapshot.isGameFinished && championSlot && (
                <div class="rounded-2xl p-3 bg-gradient-to-r from-amber-500/25 via-yellow-400/20 to-amber-500/25 border border-amber-300 text-center">
                  <div class="text-[10px] font-black uppercase tracking-widest text-amber-200">
                    Sunset Pagoda Champion
                  </div>
                  <div class="text-lg font-black text-white">
                    👑 {getCharacterById(championSlot.characterId).emoji} {championSlot.name}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div class="mt-5 flex items-center justify-center gap-3">
            {snapshot.isGameFinished ? (
              <>
                <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white font-black text-sm cursor-pointer">
                  New Tournament
                </button>
                <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
                  Main Menu
                </button>
              </>
            ) : (
              <>
                <span class="text-xs font-bold text-slate-300">
                  Starting in {Math.max(1, Math.ceil(tState.autoAdvanceSec))}s...
                </span>
                {onAdvanceBracket && (
                  <button
                    onClick={onAdvanceBracket}
                    class="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow cursor-pointer"
                  >
                    Start Match Now →
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Center Action Callout (non-bracket play) */}
      {!isBracketOverlay && snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="relative z-10 self-center mt-2 mb-auto px-6 py-2 rounded-3xl bg-slate-950/85 border-2 border-amber-300 shadow-[0_0_45px_rgba(244,63,94,0.45)]">
          <div class="text-2xl sm:text-3xl font-black tracking-wide bg-gradient-to-r from-yellow-200 via-rose-300 to-orange-300 bg-clip-text text-transparent">
            {snapshot.lastCallout}
          </div>
        </div>
      )}

      {/* Standard 1P/2P Victory Podium (no tournament) */}
      {!tState && snapshot.isGameFinished && (
        <div class="relative z-20 self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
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
      <div class="relative z-10 flex items-end justify-between gap-3">
        <div class="pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15">
          <button onClick={onQuickSlash} class="px-4 py-1.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white font-black text-xs cursor-pointer">
            ⚔️ Slash (Space)
          </button>
          <span class="text-xs font-bold text-slate-300">
            Point tip to aim sword • Hold Guard to parry (1s stagger!) • Rings shrink!
          </span>
        </div>
        <span class="px-3 py-1 rounded-full bg-slate-950/70 text-[11px] font-bold text-slate-300 border border-white/10">
          {isSplitScreen ? '2P Split-Screen • ' : ''}Keyboard: Space/A/D/W Slash • Shift Guard • F Stats
        </span>
      </div>
    </div>
  );
}
