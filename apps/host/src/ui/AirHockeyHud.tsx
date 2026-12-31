import { isBracketPhase } from '@airsports/game-core';
import { ArcadeCallout } from './ArcadeCallout.js';
import { TournamentBracketOverlay } from './TournamentBracketOverlay.js';
import type { SportHudProps } from './hudState.js';
import { DuelResult, HudControls } from './hudKit.js';

export function AirHockeyHud(props: SportHudProps<'airhockey'>) {
  const { snapshot } = props;

  const [p0, p1] = snapshot.players;
  const winner = snapshot.players.find((p) => p.playerId === snapshot.winnerPlayerId) ?? p0;
  const isBracketOverlay = isBracketPhase(snapshot.phase);

  return (
    <div class="fixed inset-0 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 z-10">
      <div class="flex flex-col gap-2">
        <HudControls hud={props} accent="cyan" />
      </div>

      <TournamentBracketOverlay
        hud={props}
        snapshot={snapshot}
        subtitle="🏒 SINGLE-ELIMINATION BRACKET • FIRST TO 7"
        championLabel="Neon Air Hockey Champion"
        nextMatchLabel={`${p0.name} vs ${p1.name}`}
        accent="cyan"
      />

      {!isBracketOverlay && snapshot.lastCallout && snapshot.lastCallout !== 'FACE OFF!' && !snapshot.isGameFinished && (
        <div class="mb-4">
          <ArcadeCallout text={snapshot.lastCallout} theme="sky" size="md" />
        </div>
      )}

      {!snapshot.tournament && snapshot.isGameFinished && (
        <DuelResult
          hud={props}
          accent="cyan"
          title="Neon Rink Champion"
          winners={[winner]}
          detail={`${p0.name} ${p0.score} – ${p1.score} ${p1.name}`}
        />
      )}

      <div />
    </div>
  );
}
