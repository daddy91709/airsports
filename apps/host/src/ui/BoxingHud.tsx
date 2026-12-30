import type { BoxingSnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';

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
  onAdvanceBracket?: () => void;
}

export function BoxingHud(props: BoxingHudProps) {
  const {
    snapshot,
    leaderPlayerId,
    muted,
    showTelemetry,
    telemetry,
    exitVoteCount,
    exitVoteTotal,
    onReturnToHub,
    onToggleMute,
    onResetGame,
    onAdvanceBracket,
  } = props;

  const [b0, b1] = snapshot.boxers;
  const c0 = getCharacterById(b0.characterId);
  const c1 = getCharacterById(b1.characterId);
  const t0 = getThemeColorById(b0.themeColor);
  const t1 = getThemeColorById(b1.themeColor);
  const winner = snapshot.boxers.find((b) => b.playerId === snapshot.winnerPlayerId) ?? b0;
  const tState = snapshot.tournament;
  const isBracketOverlay =
    Boolean(tState) &&
    (snapshot.phase === 'bracket_intro' || snapshot.phase === 'bracket_between');
  const isSplitScreen = !isBracketOverlay && !b0.isAi && !b1.isAi;
  const downedBoxer = snapshot.phase === 'knockdown' ? snapshot.boxers.find((b) => b.knockedDown) : null;
  const grooveBg = (groove: number, rush: boolean) =>
    rush
      ? 'linear-gradient(90deg, #facc15, #f97316)'
      : groove >= 60
        ? 'linear-gradient(90deg, #38bdf8, #a855f7)'
        : '#38bdf8';

  const statusText = (b: typeof b0) => {
    if (b.rushTimer > 0) return 'RUSH TIME!';
    if (b.counterWindowTimer > 0) return 'COUNTER!';
    if (b.guarding) return 'GUARD';
    if (b.lastTiming === 'perfect' && b.lastTimingTimer > 0) return `ON BEAT x${b.beatStreak}`;
    return `KD ${b.knockdownsTaken}/2`;
  };

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      {/* Subtle 2P Split-Screen divider */}
      {isSplitScreen && (
        <div class="fixed inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-white/35 pointer-events-none" />
      )}

      <div class="flex flex-col gap-2.5">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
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

        {/* Compact VS HP + Groove / RUSH Bar */}
        {!isBracketOverlay && (
          <div class="w-full max-w-4xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/92 border border-white/15 rounded-2xl px-4 py-2 shadow-2xl">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="text-2xl leading-none">{c0.emoji}</span>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-black truncate" style={{ color: t0.hex }}>
                    {leaderPlayerId === b0.playerId ? '👑 ' : ''}{b0.name}
                  </span>
                  <span class="text-[10px] font-black uppercase text-amber-300 shrink-0">{statusText(b0)}</span>
                </div>
                <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden mt-1">
                  <div class="h-full transition-all duration-100" style={{ width: `${b0.hp}%`, backgroundColor: t0.hex }} />
                </div>
                <div class="flex items-center gap-1.5 mt-1">
                  <span class="text-[9px] font-black uppercase tracking-wider text-sky-300 w-10 shrink-0">
                    {b0.rushTimer > 0 ? 'RUSH' : 'FLOW'}
                  </span>
                  <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      class="h-full transition-all duration-100"
                      style={{ width: `${Math.round(b0.groove)}%`, background: grooveBg(b0.groove, b0.rushTimer > 0) }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div class="px-3 py-1 rounded-xl bg-slate-900 border text-center" style={{ borderColor: snapshot.rushActive ? '#facc15' : 'rgba(244,63,94,0.45)' }}>
              <div class="flex items-center justify-center gap-1">
                <span
                  class="inline-block w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: snapshot.rushActive ? '#facc15' : '#38bdf8',
                    transform: snapshot.beatIndex % 2 === 0 ? 'scale(1.25)' : 'scale(0.8)',
                  }}
                />
                <span class="text-[9px] font-black uppercase tracking-widest text-rose-300">{snapshot.bpm} BPM</span>
              </div>
              <div class="text-xl font-black font-mono text-white leading-tight">{Math.ceil(snapshot.timeLeft)}</div>
            </div>

            <div class="flex items-center gap-2.5 flex-row-reverse text-right min-w-0">
              <span class="text-2xl leading-none">{c1.emoji}</span>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between flex-row-reverse gap-2">
                  <span class="text-sm font-black truncate" style={{ color: t1.hex }}>
                    {leaderPlayerId === b1.playerId ? '👑 ' : ''}{b1.name} {b1.isAi ? '(AI)' : ''}
                  </span>
                  <span class="text-[10px] font-black uppercase text-amber-300 shrink-0">{statusText(b1)}</span>
                </div>
                <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden mt-1">
                  <div class="h-full ml-auto transition-all duration-100" style={{ width: `${b1.hp}%`, backgroundColor: t1.hex }} />
                </div>
                <div class="flex items-center gap-1.5 flex-row-reverse mt-1">
                  <span class="text-[9px] font-black uppercase tracking-wider text-sky-300 w-10 shrink-0">
                    {b1.rushTimer > 0 ? 'RUSH' : 'FLOW'}
                  </span>
                  <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      class="h-full ml-auto transition-all duration-100"
                      style={{ width: `${Math.round(b1.groove)}%`, background: grooveBg(b1.groove, b1.rushTimer > 0) }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {tState && (isBracketOverlay || snapshot.isGameFinished) && (
        <TournamentBracketOverlay
          tournament={tState}
          phase={snapshot.phase}
          isGameFinished={snapshot.isGameFinished}
          subtitle="SINGLE-ELIMINATION BRACKET • 2-KD TKO"
          championLabel="Neon Candy Heavyweight Champ"
          nextMatchLabel={`${b0.name} vs ${b1.name}`}
          accentButtonClass="bg-rose-500 hover:bg-rose-400 text-white"
          leaderPlayerId={leaderPlayerId}
          onAdvanceBracket={onAdvanceBracket}
          onResetGame={onResetGame}
          onReturnToHub={onReturnToHub}
        />
      )}

      {/* Action / Knockdown Recovery Callout */}
      {!isBracketOverlay && !snapshot.isGameFinished && (
        downedBoxer && !downedBoxer.isAi ? (
          <ArcadeCallout text={`PUNCH ON THE BEAT! (${downedBoxer.kdRecoveryHits}/3)`} theme="gold" size="md" />
        ) : snapshot.lastCallout ? (
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.rushActive || snapshot.lastCallout.includes('RUSH') ? 'gold' : 'rose'}
            size="md"
          />
        ) : null
      )}

      {/* Game Over Podium */}
      {!tState && snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 border-2 border-amber-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">Neon Candy Heavyweight Champ</div>
          <div class="text-5xl mt-2">{getCharacterById(winner.characterId).emoji}</div>
          <h2 class="text-3xl font-black text-white mt-1">{winner.name}</h2>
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

      <div />
    </div>
  );
}
