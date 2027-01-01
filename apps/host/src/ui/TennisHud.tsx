import { getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import { PointerHandLayer } from './PointerHandLayer.js';
import { FoodIcon } from './HubArtwork.js';
import type { SportHudProps } from './hudState.js';
import { DuelResult, HudControls, PlayerTag } from './hudKit.js';

export function TennisHud(props: SportHudProps<'tennis'>) {
  const { snapshot, leaderPlayerId, pointers, pickerPositions, onPickOption, onStartMatch } = props;

  const isPicking = snapshot.phase === 'pick_slots';
  const [g0, g1] = snapshot.teamGames;
  const [pt0, pt1] = snapshot.teamPointLabels;
  const teamA = [snapshot.slots[0], snapshot.slots[1]];
  const teamB = [snapshot.slots[2], snapshot.slots[3]];
  const winners = snapshot.winnerTeam === 0 ? teamA : teamB;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="lime" />

        {/* Classic Doubles Tennis Scoreboard */}
        {!isPicking && (
          <div class="board w-full max-w-2xl mx-auto border-lime-400/40 px-4 py-2 grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3">
            <div class="flex items-center gap-2 min-w-0">
              {teamA.map((p) => (
                <PlayerTag key={p.playerId} player={p} leaderPlayerId={leaderPlayerId} />
              ))}
            </div>
            <div class="text-center">
              <div class="text-[9px] font-display uppercase text-lime-300">GAMES</div>
              <div class="text-xl font-display text-white leading-none">{g0} – {g1}</div>
            </div>
            <div class="w-px h-7 bg-white/15" />
            <div class="text-center">
              <div class="text-[9px] font-display uppercase text-amber-300">PTS</div>
              <div class="text-xl font-display text-amber-200 leading-none">{pt0} – {pt1}</div>
            </div>
            <div class="flex items-center justify-end gap-2 min-w-0">
              {teamB.map((p) => (
                <PlayerTag key={p.playerId} player={p} leaderPlayerId={leaderPlayerId} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Top-Down 2v2 Team & Side Picker (4 boxes and gloved pointer hands) */}
      {isPicking && (
        <>
          <div class="fixed inset-0 pointer-events-none z-20">
            {pickerPositions.map((sp) => {
              const occ = snapshot.pickAssignments[sp.index];
              const isHovered = Object.values(snapshot.hoveredSlots).includes(sp.index);
              const teamLabel = sp.index < 2 ? 'TEAM A (NEAR)' : 'TEAM B (FAR)';
              const sideLabel = sp.index % 2 === 0 ? 'LEFT' : 'RIGHT';
              const ot = occ ? getThemeColorById(occ.themeColor) : null;

              return (
                <button
                  key={sp.index}
                  data-tennis-slot={sp.index}
                  onClick={() => onPickOption(sp.index)}
                  class={`btn pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-[12vw] max-w-44 h-[4.5rem] flex flex-col items-center justify-center gap-0.5 ${
                    occ
                      ? 'bg-ink text-paper'
                      : isHovered
                        ? 'scale-105 bg-mustard text-ink'
                        : 'bg-paper hover:bg-mustard text-ink'
                  }`}
                  style={{
                    left: `${sp.x * 100}%`,
                    top: `${sp.y * 100}%`,
                    borderColor: occ && ot ? ot.hex : undefined,
                  }}
                >
                  <div class="text-[10px] font-display uppercase">
                    {teamLabel} • {sideLabel}
                  </div>
                  {occ ? (
                    <>
                      <FoodIcon id={occ.characterId} className="w-7 h-7" />
                      <div class="text-sm">{occ.name}</div>
                    </>
                  ) : (
                    <>
                      <div class="text-lg leading-tight">OPEN</div>
                      <div class="text-[10px] font-sans">AI Bot if empty</div>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <PointerHandLayer pointers={pointers} attr="tennis-hand" />

          <div class="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-3">
            <div class="sticker px-5 py-1.5 bg-mustard text-ink font-display text-base whitespace-nowrap">
              Point hand &amp; click a box to pick your team &amp; side!
            </div>
            <button
              id="tennis-start-btn"
              onClick={onStartMatch}
              class="btn pointer-events-auto px-7 py-2.5 bg-lime-400 hover:bg-lime-300 text-slate-950 text-sm whitespace-nowrap"
            >
              Start 2v2 Match →
            </button>
          </div>
        </>
      )}

      {!isPicking && snapshot.lastCallout && !snapshot.isGameFinished && (
        <ArcadeCallout text={snapshot.lastCallout} theme="emerald" size="md" />
      )}

      {snapshot.isGameFinished && (
        <DuelResult
          hud={props}
          accent="lime"
          title="Doubles Champions"
          winners={winners}
          headline={`TEAM ${snapshot.winnerTeam === 0 ? 'A' : 'B'}!`}
          detail={`${winners.map((w) => w.name).join(' & ')} • Games ${g0}–${g1}`}
        />
      )}

      <div />
    </div>
  );
}
