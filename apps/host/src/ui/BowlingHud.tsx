import type { BowlingCallout } from '@airsports/game-core';
import { getCharacterById, getThemeColorById } from '@airsports/protocol';
import { ArcadeCallout, type CalloutTheme } from './ArcadeCallout.js';
import { FinalStandings, QrModal, ScorecardControls } from './hudKit.js';
import type { SportHudProps } from './hudState.js';

function getCalloutStyle(callout: BowlingCallout): { theme: CalloutTheme; sub?: string } {
  switch (callout) {
    case 'TURKEY!':
      return { theme: 'gold', sub: '3 STRIKES IN A ROW!' };
    case 'DOUBLE!':
      return { theme: 'gold', sub: 'BACK-TO-BACK STRIKES!' };
    case 'SPLIT SPARE!':
      return { theme: 'emerald', sub: 'INCREDIBLE CONVERSION!' };
    case 'SPARE!':
      return { theme: 'sky' };
    case 'SPLIT!':
      return { theme: 'rose', sub: 'TOUGH LEAVE!' };
    case 'GUTTER':
      return { theme: 'slate' };
    default:
      return { theme: 'sunset' };
  }
}

export function BowlingHud(props: SportHudProps<'bowling'>) {
  const { snapshot: snap, connectedPlayers, leaderPlayerId } = props;
  const activePlayer = snap.players[snap.activePlayerIndex];
  const isMultiplayer = snap.players.length > 1;
  const peerById = new Map(connectedPlayers.map((p) => [p.playerId, p]));
  const ranked = [...snap.players].sort((a, b) => b.totalScore - a.totalScore);
  const isTie = ranked.length > 1 && ranked[0]!.totalScore === ranked[1]!.totalScore;
  const calloutStyle = snap.lastCallout ? getCalloutStyle(snap.lastCallout) : null;

  return (
    <div class="w-full h-full flex flex-col justify-between p-4 sm:p-6 pointer-events-none">
      {/* Top TV Scoreboard */}
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 pointer-events-auto">
        <ScorecardControls hud={props} addPlayer />

        {/* 10-Frame Classic Bowling Scoreboard (1..4 Players) */}
        {snap.players.length > 0 && (
          <div class="bg-slate-950/92 border border-slate-700/70 rounded-2xl overflow-hidden shadow-2xl divide-y divide-slate-800">
            {snap.players.map((pl, pIdx) => {
              const charSpec = getCharacterById(pl.characterId);
              const themeSpec = getThemeColorById(pl.themeColor);
              const peer = peerById.get(pl.playerId);
              const isDisconnected = Boolean(peer && !peer.connected);
              const isActiveRow = !snap.isGameFinished && pIdx === snap.activePlayerIndex;
              const isCrownLeader = leaderPlayerId === pl.playerId;
              const compact = isMultiplayer;
              return (
                <div
                  key={pl.playerId}
                  class="grid grid-cols-12 text-center divide-x divide-slate-800"
                  style={
                    isActiveRow ? { backgroundColor: `${themeSpec.hex}18` } : undefined
                  }
                >
                  <div
                    class={`col-span-1 flex flex-col justify-center px-1.5 ${
                      compact ? 'py-1' : 'py-2'
                    } bg-slate-900/90 border-l-4`}
                    style={{ borderLeftColor: themeSpec.hex }}
                  >
                    <div class="flex items-center justify-center gap-1">
                      {isCrownLeader && (
                        <span class="text-xs leading-none" title="Party Champion">
                          👑
                        </span>
                      )}
                      <span class={compact ? 'text-sm leading-none' : 'text-base leading-none'}>
                        {charSpec.emoji}
                      </span>
                      <span
                        class="text-[10px] uppercase tracking-wider font-extrabold"
                        style={{ color: themeSpec.hex }}
                      >
                        P{pIdx + 1}
                      </span>
                    </div>
                    <div
                      class={`${compact ? 'text-[11px]' : 'text-xs'} font-black text-white truncate`}
                    >
                      {pl.name}
                    </div>
                    {isDisconnected ? (
                      <div class="text-[8px] font-extrabold uppercase tracking-wider text-amber-400 animate-pulse leading-none mt-0.5">
                        RECONNECTING
                      </div>
                    ) : (
                      isActiveRow &&
                      isMultiplayer && (
                        <div class="text-[8px] font-extrabold uppercase tracking-wider text-amber-300 leading-none mt-0.5">
                          UP NOW
                        </div>
                      )
                    )}
                  </div>

                  {pl.frames.map((frame) => {
                    const isCurrent =
                      isActiveRow && !pl.isFinished && frame.frameNumber === pl.currentFrame;
                    return (
                      <div
                        key={frame.frameNumber}
                        class={`flex flex-col justify-between ${isCurrent ? 'bg-white/10' : ''}`}
                        style={
                          isCurrent
                            ? { boxShadow: `inset 0 0 0 1px ${themeSpec.hex}88` }
                            : undefined
                        }
                      >
                        <div class="text-[9px] font-bold text-slate-400 bg-slate-900/70 py-0.5">
                          {frame.frameNumber}
                        </div>
                        <div
                          class={`flex justify-end gap-0.5 px-1 ${
                            compact ? 'pt-0.5 text-[11px] min-h-[16px]' : 'pt-1 text-xs min-h-[20px]'
                          } font-extrabold`}
                        >
                          {frame.symbols.map((sym, idx) => {
                            const isSplitMark = frame.splitRollIndices
                              ? frame.splitRollIndices.includes(idx)
                              : Boolean(frame.isSplit && idx === 0);
                            return (
                              <span
                                key={idx}
                                class={`px-0.5 rounded ${
                                  sym === 'X'
                                    ? 'bg-amber-400/20 text-amber-300'
                                    : sym === '/'
                                      ? 'bg-sky-400/20 text-sky-300'
                                      : isSplitMark
                                        ? 'rounded-full ring-1 ring-rose-400 text-rose-300 px-1'
                                        : 'text-slate-200'
                                }`}
                              >
                                {sym}
                              </span>
                            );
                          })}
                        </div>
                        <div
                          class={`${
                            compact ? 'text-sm pb-0.5 min-h-[20px]' : 'text-base pb-1 min-h-[24px]'
                          } font-black text-white`}
                        >
                          {frame.cumulativeScore !== null ? frame.cumulativeScore : ''}
                        </div>
                      </div>
                    );
                  })}

                  <div class="col-span-1 flex flex-col justify-center bg-gradient-to-b from-slate-800/70 to-slate-900/95 px-2">
                    <div class="text-[9px] uppercase tracking-wider text-sky-300 font-bold">
                      Total
                    </div>
                    <div class={`${compact ? 'text-lg' : 'text-2xl'} font-black text-amber-300`}>
                      {pl.totalScore}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upper-middle Callout Banner */}
      {snap.lastCallout && calloutStyle && (
        <div class="flex items-start justify-center mb-auto mt-3">
          <ArcadeCallout
            text={snap.lastCallout}
            subtitle={calloutStyle.sub}
            theme={calloutStyle.theme}
            size="lg"
            className=""
          />
        </div>
      )}

      {/* Bottom Aim / Power / Keyboard Debug Bar */}
      <div class="w-full max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
        {activePlayer && (
          <div class="bg-slate-950/92 border border-slate-700/70 rounded-2xl px-4 py-3 flex items-center gap-5">
            <div class="flex items-center gap-2 pr-2 border-r border-slate-800">
              <span class="text-2xl leading-none">
                {getCharacterById(activePlayer.characterId).emoji}
              </span>
              <div>
                <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Bowler
                </div>
                <div
                  class="text-xs font-black flex items-center gap-1"
                  style={{ color: getThemeColorById(activePlayer.themeColor).hex }}
                >
                  {leaderPlayerId === activePlayer.playerId && <span>👑</span>}
                  <span>{activePlayer.name}</span>
                </div>
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Power</div>
              <div class="w-28 h-2.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                <div
                  class="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-orange-500 transition-all duration-75"
                  style={{
                    width: `${Math.round(snap.aim.swingProgress * 100)}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                Position
              </div>
              <div class="text-sm font-black text-slate-100">
                {snap.aim.lateralOffsetM >= 0 ? '+' : ''}
                {Math.round(snap.aim.lateralOffsetM * 100)} cm
              </div>
            </div>

            <div>
              <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Hook</div>
              <div class="text-sm font-black text-orange-300">
                {Math.round(snap.aim.spinRpm)} RPM
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Player QR Modal while inside a match */}
      <QrModal hud={props} />

      {/* Game Over / Winner Podium Modal */}
      {snap.phase === 'game_over' && (
        <FinalStandings
          hud={props}
          accent="amber"
          title="Match Complete"
          isTie={isTie}
          ranking={ranked.map((p) => ({ player: p, score: String(p.totalScore) }))}
        />
      )}
    </div>
  );
}
