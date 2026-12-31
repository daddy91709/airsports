import { AirHockeySportModule } from '@airsports/game-core';
import {
  bracketSig,
  duelSig,
  duelState,
  hasBracketProgress,
  isDuelist,
  matchWinner,
  sig,
  turnPhase,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const airhockey: SportAdapter<'airhockey'> = {
  createModule: () => new AirHockeySportModule(),

  isController: (s, playerId) => isDuelist(s, s.players, playerId),
  turnState: (s, playerId) =>
    duelState(s, s.players, playerId, turnPhase(s.phase, { playing: 'aiming' }), (me) => ({
      frame: s.players[0].score + s.players[1].score + 1,
      roll: me.score,
      totalScore: me.score,
      canThrow: s.phase === 'playing',
    })),
  turnKey: (s) => sig(duelSig(s, s.players), s.players.map((p) => p.score)),

  pose: (pose, { playerId }) => ({
    type: 'MALLET_POSE',
    playerId,
    normX: pose.lateralOffset,
    normY: pose.aimY ?? 0,
  }),
  neutral: ({ playerId }) => ({ type: 'MALLET_POSE', playerId, normX: 0, normY: 0 }),
  actions: {},

  isPristine: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'bracket_intro' || s.tournament === null) &&
    s.players.every((p) => p.score === 0),
  replacesPlaceholderAnytime: true,

  onEvent: (ev, { audio, scene, hapticAll }, s) => {
    if (ev.type === 'MALLET_HIT') {
      audio.playAirHockeyClack(ev.speed > 3.5);
      scene.triggerSparks(s.puckPos.x, s.puckPos.z, 14);
      hapticAll('pin_hit');
    } else if (ev.type === 'WALL_HIT') {
      audio.playAirHockeyClack(false);
      scene.triggerSparks(s.puckPos.x, s.puckPos.z, 8);
    } else if (ev.type === 'GOAL_SCORED') {
      audio.playGoalHorn();
      scene.triggerGoalCheer();
      hapticAll('strike');
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.players),
  hudKey: (s) =>
    sig(
      duelSig(s, s.players),
      bracketSig(s.tournament),
      s.winnerPlayerId,
      s.players.map((p) => p.score),
    ),
};
