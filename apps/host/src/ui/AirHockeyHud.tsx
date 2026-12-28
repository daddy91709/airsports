import type { AirHockeySnapshot } from '@airsports/game-core';
import { getCharacterById, getThemeColorById, type PlayerSummary } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';

interface AirHockeyHudProps {
  snapshot: AirHockeySnapshot;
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

export function AirHockeyHud(props: AirHockeyHudProps) {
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

  const [p0, p1] = snapshot.players;
  const c0 = getCharacterById(p0.characterId);
  const c1 = getCharacterById(p1.characterId);
  const t0 = getThemeColorById(p0.themeColor);
  const t1 = getThemeColorById(p1.themeColor);
  const winner = snapshot.players.find((p) => p.playerId === snapshot.winnerPlayerId) ?? p0;
  const tState = snapshot.tournament;
  const isBracketOverlay =
    Boolean(tState) &&
    (snapshot.phase === 'bracket_intro' || snapshot.phase === 'bracket_between');

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/75 border border-slate-700 text-cyan-300 font-mono text-[11px]">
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

        {!isBracketOverlay && (
          <div class="w-full max-w-xl mx-auto flex items-center justify-between bg-slate-950/82 backdrop-blur-md border border-cyan-400/40 rounded-2xl px-5 py-2 shadow-2xl">
            <div class="flex items-center gap-2.5">
              <span class="text-2xl">{c0.emoji}</span>
              <span class="text-sm font-black" style={{ color: t0.hex }}>
                {leaderPlayerId === p0.playerId ? '👑 ' : ''}{p0.name}
              </span>
            </div>
            <div class="text-3xl font-black font-mono text-white tracking-widest">
              <span class="text-cyan-300">{p0.score}</span>
              <span class="text-slate-500 mx-2">–</span>
              <span class="text-pink-400">{p1.score}</span>
            </div>
            <div class="flex items-center gap-2.5">
              <span class="text-sm font-black" style={{ color: t1.hex }}>
                {leaderPlayerId === p1.playerId ? '👑 ' : ''}{p1.name} {p1.isAi ? '(AI)' : ''}
              </span>
              <span class="text-2xl">{c1.emoji}</span>
            </div>
          </div>
        )}
      </div>

      {tState && (isBracketOverlay || snapshot.isGameFinished) && (
        <TournamentBracketOverlay
          tournament={tState}
          phase={snapshot.phase}
          isGameFinished={snapshot.isGameFinished}
          subtitle="🏒 SINGLE-ELIMINATION BRACKET • FIRST TO 7"
          championLabel="Neon Air Hockey Champion"
          nextMatchLabel={`${p0.name} vs ${p1.name}`}
          accentButtonClass="bg-cyan-400 hover:bg-cyan-300 text-slate-950"
          leaderPlayerId={leaderPlayerId}
          onAdvanceBracket={onAdvanceBracket}
          onResetGame={onResetGame}
          onReturnToHub={onReturnToHub}
        />
      )}

      {!isBracketOverlay && snapshot.lastCallout && snapshot.lastCallout !== 'FACE OFF!' && !snapshot.isGameFinished && (
        <div class="mb-4">
          <ArcadeCallout text={snapshot.lastCallout} theme="sky" size="md" />
        </div>
      )}

      {!tState && snapshot.isGameFinished && (
        <div class="self-center pointer-events-auto bg-slate-950/92 backdrop-blur-lg border-2 border-cyan-300 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
          <div class="text-xs font-black tracking-[0.2em] text-cyan-300 uppercase">Neon Rink Champion</div>
          <div class="text-5xl mt-2">{getCharacterById(winner.characterId).emoji}</div>
          <h2 class="text-3xl font-black text-white mt-1">🏆 {winner.name}</h2>
          <p class="text-xs font-bold text-slate-300 mt-1">{p0.name} {p0.score} – {p1.score} {p1.name}</p>
          <div class="mt-5 flex gap-3 justify-center">
            <button onClick={onResetGame} class="px-5 py-2.5 rounded-full bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black text-sm cursor-pointer">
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
