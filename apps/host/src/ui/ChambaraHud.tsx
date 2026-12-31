import { isBracketPhase } from '@airsports/game-core';
import { getCharacterById, getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { DuelResult, HudControls } from './hudKit.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';

export function ChambaraHud(props: SportHudProps<'chambara'>) {
  const { snapshot, leaderPlayerId } = props;

  const [f0, f1] = snapshot.fighters;
  const c0 = getCharacterById(f0.characterId);
  const c1 = getCharacterById(f1.characterId);
  const t0 = getThemeColorById(f0.themeColor);
  const t1 = getThemeColorById(f1.themeColor);
  const winner = snapshot.fighters.find((f) => f.playerId === snapshot.winnerPlayerId) ?? f0;

  const isBracketOverlay = isBracketPhase(snapshot.phase);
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
            {snapshot.ringWarning && (
              <span class="px-3 py-1 rounded-full bg-red-600/90 border border-yellow-200 text-white text-xs font-black animate-pulse">
                ⚠️ RING SHRINKING!
              </span>
            )}
          </div>

          <HudControls hud={props} accent="amber" />
        </div>

        {/* VS Duel Bar (hidden behind full bracket screen) */}
        {!isBracketOverlay && (
          <div class="w-full max-w-4xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/90 border border-white/15 rounded-2xl px-4 py-2 shadow-2xl">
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
      <TournamentBracketOverlay
        hud={props}
        snapshot={snapshot}
        subtitle="⚔️ SINGLE-ELIMINATION BRACKET • BEST OF 3"
        championLabel="Sunset Pagoda Champion"
        nextMatchLabel={`${f0.name} vs ${f1.name}`}
        accent="rose"
      />

      {/* Center Action Callout (non-bracket play) */}
      {!isBracketOverlay && snapshot.lastCallout && !snapshot.isGameFinished && (
        <ArcadeCallout
          text={snapshot.lastCallout}
          theme={
            /WIN|PARRY|RING OUT/i.test(snapshot.lastCallout) ? 'gold' : 'rose'
          }
          size="md"
          className="relative z-10 self-center mt-3 mb-auto"
        />
      )}

      {/* Standard 1P/2P Victory Podium (no tournament) */}
      {!snapshot.tournament && snapshot.isGameFinished && (
        <DuelResult
          hud={props}
          accent="amber"
          buttonAccent="rose"
          title="Sunset Pagoda Swordmaster"
          winners={[winner]}
          detail={`${f0.name} ${f0.roundsWon} – ${f1.roundsWon} ${f1.name}`}
        />
      )}

      <div />
    </div>
  );
}
