import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { CourseProgress, HudControls, PlayerTag, WinnerOverlay, raceResult } from './hudKit.js';

export function RaftingHud(props: SportHudProps<'rafting'>) {
  const { snapshot, leaderPlayerId } = props;

  const sorted = [...snapshot.boats].sort((a, b) => a.rank - b.rank);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="teal" />

        {/* Compact River Progress Bar + Race Timer */}
        <CourseProgress
          accent="teal"
          elapsedSec={snapshot.elapsedSec}
          courseLengthM={snapshot.courseLengthM}
          racers={snapshot.boats}
        />
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.lastCallout.includes('ROCK') ? 'rose' : 'emerald'}
          />
        </div>
      )}

      {/* Bottom 4-Boat Race Strip */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
        {snapshot.boats.map((b) => {
          const t = getThemeColorById(b.themeColor);
          const pct = Math.min(100, Math.round((b.z / snapshot.courseLengthM) * 100));
          return (
            <div
              key={b.playerId}
              class="rounded-2xl bg-slate-950/90 border-2 px-3 py-1.5 flex items-center justify-between gap-2 shadow-xl"
              style={{ borderColor: t.hex }}
            >
              <div class="min-w-0">
                <div class="flex items-center gap-1">
                  <span class="text-xs font-black text-amber-300">#{b.rank}</span>
                  <PlayerTag player={b} leaderPlayerId={leaderPlayerId} />
                </div>
                <div class="text-[11px] font-bold text-slate-300">
                  {b.gatesCleared} gates • {b.boostTimer > 0 ? 'BOOST!' : `${pct}%`}
                </div>
              </div>
              <div class="text-right font-mono text-sm font-black text-white shrink-0">
                {Math.round(b.vz * 3.6)}<span class="text-[9px] text-slate-400">km/h</span>
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="teal"
          title="River Rafting Champion"
          winner={winner}
          ranking={sorted.map((p) => ({ player: p, score: raceResult(p), rank: p.rank }))}
        />
      )}
    </div>
  );
}
