import { getCharacterById, getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { HudControls, WinnerOverlay } from './hudKit.js';

export function ClayShootingHud(props: SportHudProps<'clayshooting'>) {
  const { snapshot, leaderPlayerId } = props;

  const active = snapshot.players[snapshot.activePlayerIndex] ?? snapshot.players[0]!;
  const sorted = [...snapshot.players].sort((a, b) => b.totalScore - a.totalScore);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="orange" />

        {/* Clean Top Scoreboard Bar */}
        <div class="w-full max-w-2xl mx-auto flex items-center justify-between bg-slate-950/90 border border-orange-400/40 rounded-2xl px-4 py-2 shadow-2xl gap-3">
          <div class="flex items-center gap-2">
            <span class="text-xs font-black uppercase tracking-wider text-orange-300">
              RD {snapshot.round}/{snapshot.maxRounds}
            </span>
            <span class="text-xs font-bold text-slate-300">
              Pull {snapshot.pullInRound}/{snapshot.pullsInRound}
            </span>
          </div>
          <div class="flex items-center gap-2">
            {snapshot.players.map((p) => {
              const c = getCharacterById(p.characterId);
              const t = getThemeColorById(p.themeColor);
              const isTurn = p.playerId === active.playerId;
              return (
                <div
                  key={p.playerId}
                  class={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl border ${
                    isTurn ? 'bg-white/15 border-orange-300' : 'bg-slate-900/50 border-white/10 opacity-75'
                  }`}
                >
                  <span class="text-base">{c.emoji}</span>
                  <span class="text-xs font-black" style={{ color: t.hex }}>
                    {leaderPlayerId === p.playerId ? '👑 ' : ''}{p.name}
                  </span>
                  <span class="text-sm font-black font-mono text-white">{p.totalScore}</span>
                </div>
              );
            })}
          </div>
          <div class="flex items-center gap-1.5" aria-label="Shells remaining">
            {[0, 1].map((idx) => (
              <span
                key={idx}
                class={`inline-block w-3.5 h-5 rounded-sm border ${
                  idx < snapshot.shellsLeft
                    ? 'bg-red-500 border-amber-300 shadow-[0_0_8px_rgba(239,68,68,0.8)]'
                    : 'bg-slate-800 border-slate-600 opacity-35'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Stylish box-free Arcade Callout */}
      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="flex justify-center mb-10">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={
              snapshot.lastCallout.includes('GOLD') || snapshot.lastCallout === 'DOUBLE!'
                ? 'gold'
                : snapshot.lastCallout === 'DEAD!' || snapshot.lastCallout === 'ON FIRE!'
                  ? 'sunset'
                  : snapshot.lastCallout === 'MISS!' || snapshot.lastCallout === 'AWAY!'
                    ? 'slate'
                    : 'sky'
            }
          />
        </div>
      )}

      {/* Victory Podium */}
      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="orange"
          title="Clay Shooting Champion"
          winner={winner}
          detail={`${winner.totalScore} PTS • ${winner.claysHit}/${winner.claysTotal} Hit`}
          ranking={sorted.map((p) => ({ player: p, score: `${p.totalScore} pts` }))}
        />
      )}
    </div>
  );
}
