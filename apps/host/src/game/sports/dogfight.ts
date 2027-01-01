import { DogfightSportModule } from '@airsports/game-core';
import {
  bracketSig,
  duelSig,
  duelState,
  formatSeconds,
  hasBracketProgress,
  isDuelist,
  matchWinner,
  sig,
  turnPhase,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const dogfight: SportAdapter<'dogfight'> = {
  createModule: () => new DogfightSportModule(),

  isController: (s, playerId) => isDuelist(s, s.fighters, playerId),
  turnState: (s, playerId) =>
    duelState(
      s,
      s.fighters,
      playerId,
      turnPhase(s.phase, { bracket_intro: 'resetting', bracket_between: 'resetting' }, 'aiming'),
      (me) => ({
        frame: 1,
        roll: me.balloons,
        totalScore: me.balloons,
        canThrow: s.phase === 'fighting',
      }),
    ),
  turnKey: (s) => sig(duelSig(s, s.fighters), s.fighters.map((f) => f.balloons)),

  pose: (pose, { playerId }) => ({
    type: 'FLIGHT_INPUT',
    playerId,
    roll: pose.lateralOffset,
    pitch: pose.aimY ?? 0,
  }),
  neutral: ({ playerId }) => ({ type: 'FLIGHT_INPUT', playerId, roll: 0, pitch: 0 }),
  actions: {
    DOGFIGHT_FIRE: {
      toInput: (msg, { playerId }) => ({ type: 'SET_FIRE', playerId, firing: msg.firing }),
    },
  },

  isPristine: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'bracket_intro' || (s.timeLeft >= 89 && s.fighters.every((f) => f.shotsHit === 0))),
  replacesPlaceholderAnytime: true,

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'BULLET_FIRED') {
      audio.playPlaneLaser();
    } else if (ev.type === 'BALLOON_POP') {
      audio.playBalloonPop();
      scene.triggerBalloonPop(ev.x, ev.y, ev.z);
      hapticAll('pin_hit');
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.fighters),
  record: {
    lowerIsBetter: true,
    entries: (s) => [{ playerId: s.winnerPlayerId, value: s.elapsedSec }],
    format: formatSeconds,
  },
  hudKey: (s) =>
    sig(
      duelSig(s, s.fighters),
      bracketSig(s.tournament),
      s.winnerPlayerId,
      Math.ceil(s.timeLeft),
      s.fighters.map((f) =>
        [
          f.balloons,
          f.shieldTimer > 0,
          Math.round(f.heat * 20),
          f.overheated,
          Math.round(f.reloadProgress * 20),
        ].join(':'),
      ),
    ),
};
