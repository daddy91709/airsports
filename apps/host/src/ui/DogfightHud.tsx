import type { DogfightPlaneSnapshot, DogfightSnapshot } from '@airsports/game-core';
import { type PlayerSummary, getThemeColorById } from '@airsports/protocol';
import type { RenderTelemetry } from '../scene/BowlingScene.js';
import { ArcadeCallout } from './ArcadeCallout.js';
import { FoodIcon } from './HubArtwork.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';

interface DogfightHudProps {
  snapshot: DogfightSnapshot;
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

function ReticleRing({ plane }: { plane: DogfightPlaneSnapshot }) {
  const r = 24;
  const circ = 2 * Math.PI * r;
  const pct = plane.overheated ? plane.reloadProgress : plane.heat;
  const dashOffset = circ * (1 - pct);
  const strokeColor = plane.overheated ? '#fbbf24' : plane.heat > 0.7 ? '#f43f5e' : '#38bdf8';

  return (
    <div class="flex flex-col items-center">
      <svg viewBox="0 0 64 64" class="w-16 h-16">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="4" />
        {pct > 0.01 && (
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke={strokeColor}
            stroke-width="4.5"
            stroke-linecap="round"
            stroke-dasharray={circ}
            stroke-dashoffset={dashOffset}
            transform="rotate(-90 32 32)"
          />
        )}
        <line x1="22" y1="32" x2="28" y2="32" stroke="#ffffff" stroke-width="2" />
        <line x1="36" y1="32" x2="42" y2="32" stroke="#ffffff" stroke-width="2" />
        <line x1="32" y1="22" x2="32" y2="28" stroke="#ffffff" stroke-width="2" />
        <line x1="32" y1="36" x2="32" y2="42" stroke="#ffffff" stroke-width="2" />
        <circle cx="32" cy="32" r="2.2" fill={plane.shieldTimer > 0 ? '#7dd3fc' : '#ffffff'} />
      </svg>
      {plane.overheated && (
        <span class="text-[10px] font-black tracking-widest text-amber-300 -mt-1">RELOAD</span>
      )}
    </div>
  );
}

function BalloonPips({ count, shieldActive }: { count: number; shieldActive: boolean }) {
  const colors = ['#f43f5e', '#facc15', '#34d399'];
  return (
    <div class="flex items-center gap-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          class={`w-3.5 h-4 rounded-full border ${
            i < count
              ? shieldActive
                ? 'border-sky-300 ring-1 ring-sky-300'
                : 'border-white'
              : 'bg-slate-800 border-slate-600 opacity-30'
          }`}
          style={i < count ? { backgroundColor: colors[i] } : undefined}
        />
      ))}
    </div>
  );
}

export function DogfightHud(props: DogfightHudProps) {
  const {
    snapshot,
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

  const [f0, f1] = snapshot.fighters;
  const isSplit = !f1.isAi && snapshot.phase === 'fighting';
  const showBracket =
    snapshot.tournament !== null &&
    (snapshot.phase === 'bracket_intro' || snapshot.phase === 'bracket_between');
  const winner =
    snapshot.winnerPlayerId === f1.playerId ? f1 : f0;

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 z-10">
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-end gap-2 pointer-events-auto">
          {showTelemetry && (
            <span class="px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 text-sky-300 font-mono text-[11px]">
              {telemetry.fps} FPS | {telemetry.drawCalls} DC | {telemetry.triangles} TRIS
            </span>
          )}
          <button onClick={onReturnToHub} class="px-3 py-1 rounded-full bg-white/95 hover:bg-white text-slate-900 font-black text-xs shadow cursor-pointer">
            Menu{exitVoteCount > 0 ? ` (${exitVoteCount}/${exitVoteTotal})` : ''}
          </button>
          <button onClick={onToggleMute} class="px-3 py-1 rounded-full bg-slate-950/90 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            {muted ? 'Audio: OFF' : 'Audio: ON'}
          </button>
          <button onClick={onResetGame} class="px-3 py-1 rounded-full bg-slate-950/90 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer">
            Reset
          </button>
        </div>

        <div class="w-full max-w-2xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-slate-950/90 border border-sky-400/40 rounded-2xl px-4 py-2 shadow-2xl">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <FoodIcon id={f0.characterId} className="w-5 h-5 shrink-0" />
              <span class="text-xs font-black truncate" style={{ color: getThemeColorById(f0.themeColor).hex }}>
                {f0.name}
              </span>
            </div>
            <BalloonPips count={f0.balloons} shieldActive={f0.shieldTimer > 0} />
          </div>

          <div class="text-center px-3 py-0.5 rounded-xl bg-slate-900 border border-slate-700 font-mono text-lg font-black text-white">
            {Math.ceil(snapshot.timeLeft)}s
          </div>

          <div class="flex items-center justify-between gap-2">
            <BalloonPips count={f1.balloons} shieldActive={f1.shieldTimer > 0} />
            <div class="flex items-center gap-2 min-w-0">
              <span class="text-xs font-black truncate" style={{ color: getThemeColorById(f1.themeColor).hex }}>
                {f1.name}
              </span>
              <FoodIcon id={f1.characterId} className="w-5 h-5 shrink-0" />
            </div>
          </div>
        </div>
      </div>

      {/* Centered Reticle(s) with circular overheat/reload ring */}
      {snapshot.phase === 'fighting' &&
        (isSplit ? (
          <div class="fixed inset-0 flex pointer-events-none">
            <div class="w-1/2 h-full flex items-center justify-center border-r border-white/35">
              <ReticleRing plane={f0} />
            </div>
            <div class="w-1/2 h-full flex items-center justify-center">
              <ReticleRing plane={f1} />
            </div>
          </div>
        ) : (
          <div class="fixed inset-0 flex items-center justify-center pointer-events-none">
            <ReticleRing plane={f0} />
          </div>
        ))}

      {snapshot.lastCallout && snapshot.lastCallout !== 'RELOAD!' && snapshot.phase === 'fighting' && (
        <div class="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none z-20">
          <ArcadeCallout
            text={snapshot.lastCallout}
            theme={snapshot.lastCallout === 'SHIELD!' ? 'sky' : 'gold'}
          />
        </div>
      )}

      {showBracket && snapshot.tournament && (
        <TournamentBracketOverlay
          tournament={snapshot.tournament}
          phase={snapshot.phase}
          isGameFinished={snapshot.isGameFinished}
          subtitle="3-4P Single-Elimination Air Duel"
          championLabel="Sky Ace Champion!"
          nextMatchLabel="Next Dogfight!"
          leaderPlayerId={props.leaderPlayerId}
          onAdvanceBracket={() => onAdvanceBracket?.()}
          onResetGame={onResetGame}
          onReturnToHub={onReturnToHub}
        />
      )}

      {snapshot.isGameFinished && (
        <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
          <div class="bg-slate-950/95 border-2 border-sky-400 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl">
            <div class="text-xs font-black uppercase tracking-[0.2em] text-sky-300">Sky Dogfight Winner</div>
            <div class="mt-2 flex items-center justify-center gap-2">
              <FoodIcon id={winner.characterId} className="w-10 h-10" />
              <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
            </div>
            <div class="mt-5 flex gap-2 justify-center">
              <button onClick={onResetGame} class="px-5 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-sm cursor-pointer">
                Play Again
              </button>
              <button onClick={onReturnToHub} class="px-5 py-2.5 rounded-xl bg-white/95 hover:bg-white text-slate-900 font-black text-sm cursor-pointer">
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
