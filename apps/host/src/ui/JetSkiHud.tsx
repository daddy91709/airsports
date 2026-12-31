import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import type { SportHudProps } from './hudState.js';
import { CourseProgress, HudControls, PlayerTag, WinnerOverlay, raceResult } from './hudKit.js';

export function JetSkiHud(props: SportHudProps<'jetski'>) {
  const { snapshot, leaderPlayerId } = props;

  const sorted = [...snapshot.riders].sort((a, b) => a.rank - b.rank);
  const winner = sorted[0]!;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="sky" />

        {/* Bay Course Progress + Timer */}
        <CourseProgress
          accent="sky"
          elapsedSec={snapshot.elapsedSec}
          courseLengthM={snapshot.courseLengthM}
          racers={snapshot.riders}
        />
      </div>

      {snapshot.lastCallout && !snapshot.isGameFinished && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.lastCallout.includes('BOOST') || snapshot.lastCallout.includes('TURBO') ? 'gold' : 'sky'}
          />
        </div>
      )}

      {/* Bottom 4-Rider Telemetry Strip with Boost Bar */}
      <div class="w-full max-w-4xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
        {snapshot.riders.map((r) => {
          const t = getThemeColorById(r.themeColor);
          return (
            <div
              key={r.playerId}
              class="rounded-2xl bg-slate-950/90 border-2 px-3 py-1.5 flex flex-col gap-1 shadow-xl"
              style={{ borderColor: t.hex }}
            >
              <div class="flex items-center justify-between gap-1">
                <div class="flex items-center gap-1 min-w-0">
                  <span class="text-xs font-black text-amber-300">#{r.rank}</span>
                  <PlayerTag player={r} leaderPlayerId={leaderPlayerId} />
                </div>
                <span class="font-mono text-xs font-black text-white shrink-0">
                  {Math.round(r.vz * 3.6)}<span class="text-[9px] text-slate-400">km/h</span>
                </span>
              </div>
              <div class="flex items-center gap-2">
                <div class="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    class="h-full rounded-full"
                    style={{
                      width: `${Math.round(r.boostGauge)}%`,
                      backgroundColor: r.boostTimer > 0 ? '#facc15' : '#38bdf8',
                    }}
                  />
                </div>
                <span class="text-[10px] font-bold text-sky-200 shrink-0">
                  {r.gatesCleared}G • {r.jumpsLanded}J
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.isGameFinished && (
        <WinnerOverlay
          hud={props}
          accent="sky"
          title="Wave Runner Champion"
          winner={winner}
          ranking={sorted.map((p) => ({ player: p, score: raceResult(p), rank: p.rank }))}
        />
      )}
    </div>
  );
}
