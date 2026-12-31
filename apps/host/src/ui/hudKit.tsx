import {
  type CharacterId,
  type ThemeColorId,
  getCharacterById,
  getThemeColorById,
} from '@airsports/protocol';
import type { ComponentChildren } from 'preact';
import { CrownIcon, FoodIcon } from './HubArtwork.js';
import { PartyLobby } from './PartyLobby.js';
import type { HudProps } from './hudState.js';

/** Full class names, because Tailwind only generates the ones it finds written in the source. */
const ACCENTS = {
  amber: {
    text: 'text-amber-300',
    border: 'border-amber-300',
    borderStrong: 'border-amber-400',
    borderSoft: 'border-amber-400/50',
    button: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    activeRow: 'bg-amber-500/20',
  },
  cyan: {
    text: 'text-cyan-300',
    border: 'border-cyan-300',
    borderStrong: 'border-cyan-400',
    borderSoft: 'border-cyan-400/50',
    button: 'bg-cyan-400 hover:bg-cyan-300 text-slate-950',
    activeRow: 'bg-cyan-500/20',
  },
  emerald: {
    text: 'text-emerald-300',
    border: 'border-emerald-300',
    borderStrong: 'border-emerald-400',
    borderSoft: 'border-emerald-400/50',
    button: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    activeRow: 'bg-emerald-500/20',
  },
  lime: {
    text: 'text-lime-300',
    border: 'border-lime-300',
    borderStrong: 'border-lime-400',
    borderSoft: 'border-lime-400/50',
    button: 'bg-lime-400 hover:bg-lime-300 text-slate-950',
    activeRow: 'bg-lime-500/20',
  },
  orange: {
    text: 'text-orange-300',
    border: 'border-orange-300',
    borderStrong: 'border-orange-400',
    borderSoft: 'border-orange-400/50',
    button: 'bg-orange-400 hover:bg-orange-300 text-slate-950',
    activeRow: 'bg-orange-500/20',
  },
  purple: {
    text: 'text-purple-300',
    border: 'border-purple-300',
    borderStrong: 'border-purple-400',
    borderSoft: 'border-purple-400/50',
    button: 'bg-purple-400 hover:bg-purple-300 text-slate-950',
    activeRow: 'bg-purple-500/20',
  },
  rose: {
    text: 'text-rose-300',
    border: 'border-rose-300',
    borderStrong: 'border-rose-400',
    borderSoft: 'border-rose-400/50',
    button: 'bg-rose-500 hover:bg-rose-400 text-white',
    activeRow: 'bg-rose-500/20',
  },
  sky: {
    text: 'text-sky-300',
    border: 'border-sky-300',
    borderStrong: 'border-sky-400',
    borderSoft: 'border-sky-400/50',
    button: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
    activeRow: 'bg-sky-500/20',
  },
  teal: {
    text: 'text-teal-300',
    border: 'border-teal-300',
    borderStrong: 'border-teal-400',
    borderSoft: 'border-teal-400/50',
    button: 'bg-teal-400 hover:bg-teal-300 text-slate-950',
    activeRow: 'bg-teal-500/20',
  },
} as const;

export type Accent = keyof typeof ACCENTS;

export const accentButton = (accent: Accent): string => ACCENTS[accent].button;

export interface HudPlayer {
  playerId: string;
  name: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

const themeHex = (player: Pick<HudPlayer, 'themeColor'>): string =>
  getThemeColorById(player.themeColor).hex;

const emojiOf = (player: Pick<HudPlayer, 'characterId'>): string =>
  getCharacterById(player.characterId).emoji;

// ---------------------------------------------------------------- top bars

function telemetryText({ telemetry }: HudProps): string {
  return `${telemetry.fps} FPS | ${telemetry.drawCalls} DC | ${telemetry.triangles} TRIS`;
}

/** Menu, audio and reset pills shown in the top right corner by most sports. */
export function HudControls({ hud, accent = 'sky' }: { hud: HudProps; accent?: Accent }) {
  const secondary =
    'px-3 py-1 rounded-full bg-slate-950/90 hover:bg-slate-900 border border-slate-600 text-slate-100 font-bold text-xs cursor-pointer';
  return (
    <div class="ml-auto flex items-center justify-end gap-2 pointer-events-auto">
      {hud.showTelemetry && (
        <span
          class={`px-2.5 py-1 rounded-full bg-slate-950/90 border border-slate-700 font-mono text-[11px] ${ACCENTS[accent].text}`}
        >
          {telemetryText(hud)}
        </span>
      )}
      <button
        onClick={hud.onReturnToHub}
        class="px-3 py-1 rounded-full bg-white/95 hover:bg-white text-slate-900 font-black text-xs shadow cursor-pointer"
      >
        Menu{hud.exitVoteCount > 0 ? ` (${hud.exitVoteCount}/${hud.exitVoteTotal})` : ''}
      </button>
      <button onClick={hud.onToggleMute} class={secondary}>
        {hud.muted ? 'Audio: OFF' : 'Audio: ON'}
      </button>
      <button onClick={hud.onResetGame} class={secondary}>
        Reset
      </button>
    </div>
  );
}

/** Rectangular variant of `HudControls`, which also shows who is voting to leave. */
export function ScorecardControls({ hud, addPlayer = false }: { hud: HudProps; addPlayer?: boolean }) {
  const secondary =
    'px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer';
  return (
    <div class="ml-auto flex items-center gap-2">
      {hud.exitVoteCount > 0 && (
        <div
          data-exit-vote-banner="true"
          class="px-3 py-1 rounded-full bg-rose-500/90 border border-rose-300 text-white font-black text-xs shadow-lg flex items-center gap-1.5 animate-pulse"
        >
          <span>
            🚪 Exit Vote: {hud.exitVoteCount}/{hud.exitVoteTotal}
          </span>
          <span>
            {hud.connectedPlayers
              .filter((p) => p.connected && hud.exitVotes[p.playerId])
              .map(emojiOf)
              .join('')}
          </span>
        </div>
      )}
      {hud.showTelemetry && (
        <div class="px-3 py-1 rounded-lg bg-slate-950/85 border border-emerald-500/40 text-emerald-300 font-mono text-xs">
          {telemetryText(hud)}
        </div>
      )}
      <button
        onClick={hud.onReturnToHub}
        class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-white text-slate-900 font-extrabold text-xs cursor-pointer"
      >
        Menu
      </button>
      {addPlayer && (
        <button
          onClick={hud.onOpenQrModal}
          class="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer"
        >
          + Add Player (QR)
        </button>
      )}
      <button onClick={hud.onToggleMute} class={secondary}>
        {hud.muted ? 'Audio: OFF' : 'Audio: ON'}
      </button>
      <button onClick={hud.onResetGame} class={secondary}>
        Reset
      </button>
    </div>
  );
}

/** Join instructions shown over the Hub or a match. */
export function QrModal({ hud }: { hud: HudProps }) {
  if (!hud.qrModalOpen) return null;
  return (
    <PartyLobby
      roomCode={hud.roomCode}
      controllerUrl={hud.controllerUrl}
      signalingStatus={hud.signalingStatus}
      connectedPlayers={hud.connectedPlayers}
      partyHostId={hud.partyHostId}
      muted={hud.muted}
      isModalOverlay
      onEnterHub={hud.onCloseQrModal}
      onCloseModal={hud.onCloseQrModal}
      onToggleMute={hud.onToggleMute}
    />
  );
}

// ---------------------------------------------------------------- players and scores

/** Food icon and name in the player's colour, with the crown of the party leader. */
export function PlayerTag({ player, leaderPlayerId }: { player: HudPlayer; leaderPlayerId: string | null }) {
  return (
    <>
      <FoodIcon id={player.characterId} className="w-4 h-4 shrink-0" />
      <span
        class="text-xs font-black truncate inline-flex items-center gap-0.5"
        style={{ color: themeHex(player) }}
      >
        {leaderPlayerId === player.playerId && <CrownIcon className="w-3 h-3" />}
        {player.name}
      </span>
    </>
  );
}

interface ScoreColumn<P> {
  label: string;
  value: (player: P) => ComponentChildren;
  /** Highlights the column being played. */
  current?: boolean;
}

/** One row per player, one column per end, round, hole or pitch, and the total. */
export function ScoreTable<P extends HudPlayer & { totalScore: number }>(props: {
  accent: Accent;
  /** Tailwind `grid-cols-[…]` class: name, one entry per column, total. */
  grid: string;
  className?: string;
  playerLabel: string;
  columns: ScoreColumn<P>[];
  total?: (player: P) => ComponentChildren;
  totalLabel?: string;
  players: readonly P[];
  /** `null` when nobody is playing any more. */
  activeIndex: number | null;
  leaderPlayerId: string | null;
}) {
  const { accent, grid, columns, total = (p: P) => p.totalScore } = props;
  return (
    <div
      class={`bg-slate-950/90 border rounded-2xl overflow-hidden shadow-xl ${ACCENTS[accent].borderSoft} ${props.className ?? ''}`}
    >
      <div
        class={`grid ${grid} text-[11px] font-black text-slate-300 bg-slate-900/80 px-3 py-1 border-b border-white/10`}
      >
        <div>{props.playerLabel}</div>
        {columns.map((c) => (
          <div key={c.label} class={`text-center ${c.current ? 'text-amber-300' : ''}`}>
            {c.label}
          </div>
        ))}
        <div class="text-right text-amber-300">{props.totalLabel ?? 'PTS'}</div>
      </div>
      {props.players.map((p, idx) => (
        <div
          key={p.playerId}
          class={`grid ${grid} items-center px-3 py-1 text-xs font-extrabold ${
            idx === props.activeIndex ? `${ACCENTS[accent].activeRow} text-white` : 'text-slate-200'
          }`}
        >
          <div class="flex items-center gap-1.5 truncate">
            {props.leaderPlayerId === p.playerId && <span title="Party Champion">👑</span>}
            <span>{emojiOf(p)}</span>
            <span class="truncate">{p.name}</span>
          </div>
          {columns.map((c) => (
            <div key={c.label} class="text-center font-mono text-[11px]">
              {c.value(p) ?? '·'}
            </div>
          ))}
          <div class="text-right font-mono font-black text-amber-300">{total(p)}</div>
        </div>
      ))}
    </div>
  );
}

/** Bottom left card of the player whose turn it is, with an optional power bar. */
export function ActivePlayerDock(props: {
  player: HudPlayer | undefined;
  role: string;
  leaderPlayerId: string | null;
  /** `gradient` holds Tailwind `from-… via-… to-…` classes. */
  gauge?: { label: string; value: number; gradient: string };
}) {
  const { player, gauge } = props;
  if (!player) return null;
  const pct = gauge ? Math.round(gauge.value * 100) : 0;
  return (
    <div class="flex items-end justify-between gap-3">
      <div class="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-slate-950/92 border border-white/15">
        <span class="text-2xl">{emojiOf(player)}</span>
        <div>
          <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">{props.role}</div>
          <div class="text-sm font-black" style={{ color: themeHex(player) }}>
            {props.leaderPlayerId === player.playerId ? '👑 ' : ''}
            {player.name}
          </div>
        </div>
        {gauge && (
          <div class="w-28">
            <div class="text-[10px] font-black text-slate-400 mb-0.5">
              {gauge.label} {pct}%
            </div>
            <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                class={`h-full bg-gradient-to-r transition-all ${gauge.gradient}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Race timer and position of every racer along the course. */
export function CourseProgress(props: {
  accent: Accent;
  elapsedSec: number;
  courseLengthM: number;
  racers: readonly (HudPlayer & { z: number })[];
}) {
  const { accent, courseLengthM, racers } = props;
  const leadM = Math.max(...racers.map((r) => r.z));
  return (
    <div
      class={`w-full max-w-2xl mx-auto bg-slate-950/90 border rounded-2xl px-4 py-2 shadow-xl flex items-center gap-3 ${ACCENTS[accent].borderSoft}`}
    >
      <span class={`font-mono text-sm font-black shrink-0 ${ACCENTS[accent].text}`}>
        {props.elapsedSec.toFixed(1)}s
      </span>
      <div class="relative flex-1 h-2.5 rounded-full bg-slate-800 overflow-visible">
        <div class="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-4 rounded bg-amber-300" />
        {racers.map((r) => (
          <span
            key={r.playerId}
            class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow"
            style={{
              left: `${Math.min(100, Math.max(0, (r.z / courseLengthM) * 100))}%`,
              backgroundColor: themeHex(r),
            }}
          />
        ))}
      </div>
      <span class="text-[11px] font-black text-slate-200 shrink-0">
        {Math.round(Math.min(courseLengthM, leadM))}/{courseLengthM}m
      </span>
    </div>
  );
}

/** Time of a racer who finished, or how far the others got. */
export const raceResult = (racer: { finishTimeSec: number | null; z: number }): string =>
  racer.finishTimeSec !== null ? `${racer.finishTimeSec.toFixed(1)}s` : `${Math.round(racer.z)}m`;

// ---------------------------------------------------------------- end of the match

interface ResultRow {
  player: HudPlayer;
  score: string;
  rank?: number;
}

/** Card without a backdrop, so the celebration behind it stays visible. */
function ResultCard(props: {
  hud: HudProps;
  accent: Accent;
  buttonAccent?: Accent;
  title: string;
  replayLabel: string;
  children: ComponentChildren;
}) {
  const { hud, accent, buttonAccent = accent } = props;
  return (
    <div
      class={`relative z-20 self-center pointer-events-auto bg-slate-950/92 border-2 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl ${ACCENTS[accent].border}`}
    >
      <div class={`text-xs font-black tracking-[0.2em] uppercase ${ACCENTS[accent].text}`}>{props.title}</div>
      {props.children}
      <div class="mt-5 flex gap-3 justify-center">
        <button
          onClick={hud.onResetGame}
          class={`px-5 py-2.5 rounded-full font-black text-sm cursor-pointer ${ACCENTS[buttonAccent].button}`}
        >
          {props.replayLabel}
        </button>
        <button
          onClick={hud.onReturnToHub}
          class="px-5 py-2.5 rounded-full bg-white/90 hover:bg-white text-slate-900 font-black text-sm cursor-pointer"
        >
          Main Menu
        </button>
      </div>
    </div>
  );
}

/** Champion and ranking of a sport played in turns. `ranking` is sorted, best first. */
export function ChampionCard(props: {
  hud: HudProps;
  accent: Accent;
  buttonAccent?: Accent;
  title: string;
  ranking: ResultRow[];
}) {
  return (
    <ResultCard {...props} replayLabel="Play Again">
      <h2 class="text-3xl font-black text-white mt-1">🏆 {props.ranking[0]?.player.name}</h2>
      <div class="mt-4 flex flex-col gap-2">
        {props.ranking.map(({ player, score }, i) => (
          <div
            key={player.playerId}
            class="flex items-center justify-between px-4 py-2 rounded-xl bg-white/10 text-white font-bold text-sm"
          >
            <span>
              #{i + 1} {emojiOf(player)} {player.name}
            </span>
            <span class="font-mono text-amber-300">{score}</span>
          </div>
        ))}
      </div>
    </ResultCard>
  );
}

/** Winner of a head-to-head match. */
export function DuelResult(props: {
  hud: HudProps;
  accent: Accent;
  buttonAccent?: Accent;
  title: string;
  /** The winning player, or every member of the winning team. */
  winners: HudPlayer[];
  headline?: string;
  detail: string;
}) {
  const { winners } = props;
  return (
    <ResultCard {...props} replayLabel="Rematch">
      <div class="text-5xl mt-2 flex justify-center gap-3">
        {winners.map((w) => (
          <span key={w.playerId}>{emojiOf(w)}</span>
        ))}
      </div>
      <h2 class="text-3xl font-black text-white mt-1">🏆 {props.headline ?? winners[0]!.name}</h2>
      <p class="text-xs font-bold text-slate-300 mt-1">{props.detail}</p>
    </ResultCard>
  );
}

/** Full-screen winner announcement of the free-for-all sports. */
export function WinnerOverlay(props: {
  hud: HudProps;
  accent: Accent;
  title: string;
  winner: HudPlayer;
  detail?: string;
  ranking?: ResultRow[];
}) {
  const { hud, winner, ranking = [] } = props;
  const accent = ACCENTS[props.accent];
  return (
    <div class="fixed inset-0 flex items-center justify-center bg-slate-950/78 z-30 pointer-events-auto">
      <div
        class={`bg-slate-950/95 border-2 rounded-3xl p-6 w-full max-w-md text-center shadow-2xl ${accent.borderStrong}`}
      >
        <div class={`text-xs font-black uppercase tracking-[0.2em] ${accent.text}`}>{props.title}</div>
        <div class="mt-2 flex items-center justify-center gap-2">
          <FoodIcon id={winner.characterId} className="w-10 h-10" />
          <div class="text-3xl font-black text-white">{winner.name} Wins!</div>
        </div>
        {props.detail && (
          <div class="text-lg font-mono font-black text-amber-300 mt-1">{props.detail}</div>
        )}
        {ranking.length > 0 && (
          <div class="mt-4 space-y-1.5">
            {ranking.map(({ player, score, rank }, i) => (
              <div
                key={player.playerId}
                class="flex items-center justify-between px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-bold text-white"
              >
                <span class="flex items-center gap-2">
                  <span class={accent.text}>#{rank ?? i + 1}</span>
                  <FoodIcon id={player.characterId} className="w-5 h-5" />
                  <span>{player.name}</span>
                </span>
                <span class="font-mono text-amber-300">{score}</span>
              </div>
            ))}
          </div>
        )}
        <div class="mt-5 flex gap-2 justify-center">
          <button
            onClick={hud.onResetGame}
            class={`px-5 py-2.5 rounded-xl font-black text-sm cursor-pointer ${accent.button}`}
          >
            Play Again
          </button>
          <button
            onClick={hud.onReturnToHub}
            class="px-5 py-2.5 rounded-xl bg-white/95 hover:bg-white text-slate-900 font-black text-sm cursor-pointer"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}

const FINAL_GRADIENTS = {
  amber: 'from-amber-400 to-orange-500',
  emerald: 'from-emerald-400 to-cyan-400',
} as const;

/** Final standings of the scorecard sports, where a tie is possible. Sorted, best first. */
export function FinalStandings(props: {
  hud: HudProps;
  accent: keyof typeof FINAL_GRADIENTS;
  title: string;
  ranking: ResultRow[];
  isTie: boolean;
}) {
  const { hud, ranking, isTie } = props;
  const accent = ACCENTS[props.accent];
  const [best] = ranking;
  if (!best) return null;
  return (
    <div class="fixed inset-0 bg-slate-950/86 flex items-center justify-center p-4 pointer-events-auto z-30">
      <div
        class={`w-full max-w-md bg-slate-900 border rounded-3xl p-8 text-center shadow-2xl ${accent.borderSoft}`}
      >
        <div class={`text-xs font-extrabold uppercase tracking-widest ${accent.text}`}>{props.title}</div>
        <div class="text-5xl mt-3">{isTie ? '🏆' : emojiOf(best.player)}</div>
        {ranking.length > 1 ? (
          <>
            <h2 class="text-3xl font-black text-white mt-2">
              {isTie ? 'TIE GAME!' : `🏆 ${best.player.name} WINS!`}
            </h2>
            <div class="flex flex-col gap-2 my-5 text-left">
              {ranking.map(({ player, score }, rank) => (
                <div
                  key={player.playerId}
                  class="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700 border-l-4"
                  style={{ borderLeftColor: themeHex(player) }}
                >
                  <span class="flex items-center gap-2.5 font-black text-white">
                    <span class="text-slate-400 font-mono text-sm">#{rank + 1}</span>
                    <span class="text-xl leading-none">{emojiOf(player)}</span>
                    <span>{player.name}</span>
                  </span>
                  <span class={`text-xl font-black ${accent.text}`}>{score}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 class="text-4xl font-black text-white mt-2">Final Score</h2>
            <div class={`text-7xl font-black my-4 ${accent.text}`}>{best.score}</div>
          </>
        )}
        <div class="flex flex-col gap-2">
          <button
            onClick={hud.onResetGame}
            class={`w-full py-3.5 rounded-2xl bg-gradient-to-r text-slate-950 font-black text-base cursor-pointer ${FINAL_GRADIENTS[props.accent]}`}
          >
            Play Again
          </button>
          <button
            onClick={hud.onReturnToHub}
            class="w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-extrabold text-sm cursor-pointer"
          >
            Back to Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
