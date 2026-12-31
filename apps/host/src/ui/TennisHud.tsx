import { getCharacterById, getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout } from './ArcadeCallout.js';
import { PointerHandLayer } from './PointerHandLayer.js';
import type { SportHudProps } from './hudState.js';
import { DuelResult, HudControls } from './hudKit.js';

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
          <div class="w-full max-w-2xl mx-auto bg-slate-950/92 border border-lime-400/40 rounded-2xl px-4 py-2 shadow-2xl grid grid-cols-[1fr_auto_auto_auto_1fr] items-center gap-3">
            <div class="flex items-center gap-2 min-w-0">
              {teamA.map((p) => (
                <span key={p.playerId} class="text-xs font-black truncate" style={{ color: getThemeColorById(p.themeColor).hex }}>
                  {getCharacterById(p.characterId).emoji} {leaderPlayerId === p.playerId ? '👑' : ''}{p.name}
                </span>
              ))}
            </div>
            <div class="text-center">
              <div class="text-[9px] font-black uppercase text-lime-300">GAMES</div>
              <div class="text-xl font-black font-mono text-white leading-none">{g0} – {g1}</div>
            </div>
            <div class="w-px h-7 bg-white/15" />
            <div class="text-center">
              <div class="text-[9px] font-black uppercase text-amber-300">PTS</div>
              <div class="text-xl font-black font-mono text-amber-200 leading-none">{pt0} – {pt1}</div>
            </div>
            <div class="flex items-center justify-end gap-2 min-w-0">
              {teamB.map((p) => (
                <span key={p.playerId} class="text-xs font-black truncate" style={{ color: getThemeColorById(p.themeColor).hex }}>
                  {getCharacterById(p.characterId).emoji} {leaderPlayerId === p.playerId ? '👑' : ''}{p.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Top-Down 2v2 Team & Side Picker (4 Grey Boxes + Gloved Pointer Hands) */}
      {isPicking && (
        <>
          <div class="fixed top-3 left-1/2 -translate-x-1/2 z-30 px-5 py-1.5 rounded-full bg-slate-950/90 border-2 border-lime-300 text-white font-black text-sm shadow-2xl whitespace-nowrap">
            🎾 2v2 TENNIS — Point hand &amp; click a grey box to pick your team &amp; side!
          </div>

          <div class="fixed inset-0 pointer-events-none z-20">
            {pickerPositions.map((sp) => {
              const occ = snapshot.pickAssignments[sp.index];
              const isHovered = Object.values(snapshot.hoveredSlots).includes(sp.index);
              const teamLabel = sp.index < 2 ? 'TEAM A (NEAR)' : 'TEAM B (FAR)';
              const sideLabel = sp.index % 2 === 0 ? 'LEFT' : 'RIGHT';
              const oc = occ ? getCharacterById(occ.characterId) : null;
              const ot = occ ? getThemeColorById(occ.themeColor) : null;

              return (
                <button
                  key={sp.index}
                  data-tennis-slot={sp.index}
                  onClick={() => onPickOption(sp.index)}
                  class={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-40 h-24 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    occ
                      ? 'bg-slate-900/88 border-white shadow-2xl'
                      : isHovered
                        ? 'bg-slate-500/75 border-lime-300 scale-105 shadow-[0_0_26px_rgba(163,230,53,0.7)]'
                        : 'bg-slate-600/62 hover:bg-slate-500/75 border-slate-300/70'
                  }`}
                  style={{
                    left: `${sp.x * 100}%`,
                    top: `${sp.y * 100}%`,
                    borderColor: occ && ot ? ot.hex : undefined,
                  }}
                >
                  <div class="text-[10px] font-black tracking-widest uppercase text-slate-200/90">
                    {teamLabel} • {sideLabel}
                  </div>
                  {occ && oc ? (
                    <>
                      <div class="text-3xl leading-none">{oc.emoji}</div>
                      <div class="text-sm font-black text-white">{occ.name}</div>
                    </>
                  ) : (
                    <>
                      <div class="text-lg font-black text-slate-200">OPEN</div>
                      <div class="text-[10px] font-bold text-slate-300">AI Bot if empty</div>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <PointerHandLayer pointers={pointers} attr="tennis-hand" />

          <div class="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-auto">
            <button
              id="tennis-start-btn"
              onClick={onStartMatch}
              class="px-7 py-2.5 rounded-full bg-lime-400 hover:bg-lime-300 text-slate-950 font-black text-sm shadow-[0_10px_28px_rgba(0,0,0,0.45)] border-2 border-white cursor-pointer whitespace-nowrap"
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
