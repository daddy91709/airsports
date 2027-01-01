import { ChefFlipSportModule } from '@airsports/game-core';
import { freeForAllState, isHumanEntrant, matchWinner, sig } from './shared.js';
import type { SportAdapter } from './types.js';

export const chefflip: SportAdapter<'chefflip'> = {
  createModule: () => new ChefFlipSportModule(),

  isController: (s, playerId) => isHumanEntrant(s.chefs, playerId),
  turnState: (s, playerId) =>
    freeForAllState(s, s.chefs, playerId, (me) => ({
      activePlayerName: me?.name ?? 'Chef',
      frame: me?.dishesServed ?? 0,
      roll: me?.combo ?? 0,
      totalScore: me?.score ?? 0,
      canThrow: s.phase === 'playing' && me !== undefined,
    })),
  turnKey: (s) =>
    sig(s.phase, s.lastCallout, s.chefs.map((c) => `${c.score}:${c.combo}:${c.dishesServed}`)),

  pose: (pose, { playerId }) => ({
    type: 'PAN_TILT',
    playerId,
    tiltX: pose.lateralOffset,
    tiltY: pose.aimY ?? 0,
  }),
  neutral: ({ playerId }) => ({ type: 'PAN_TILT', playerId, tiltX: 0, tiltY: 0 }),
  actions: {
    CHEFFLIP_FLIP: {
      toInput: (msg, { playerId }) => ({ type: 'PAN_FLIP', playerId, flip: msg.flip }),
    },
  },

  isPristine: (s) => s.timeLeft >= 59 && s.chefs.every((c) => c.score === 0),
  replacesPlaceholderAnytime: true,

  onEvent: (ev, { audio, scene, hapticAll }, s) => {
    if (ev.type === 'FOOD_FLIPPED') {
      audio.playPanFlip();
    } else if (ev.type === 'FOOD_CAUGHT') {
      audio.playPanCatch();
      hapticAll('pin_hit');
    } else if (ev.type === 'DISH_SERVED') {
      audio.playDishServed();
      scene.triggerSparkle(ev.playerIndex, s.chefs.length);
      hapticAll('strike');
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.chefs),
  record: {
    entries: (s) => s.chefs.map((c) => ({ playerId: c.playerId, value: c.score })),
    format: (value) => `${value} pts`,
  },
  hudKey: (s) =>
    sig(
      s.phase,
      Math.ceil(s.timeLeft),
      s.lastCallout,
      s.winnerPlayerId,
      s.chefs.map((c) =>
        [c.score, c.combo, c.dishesServed, Math.round(c.tiltX * 10), Math.round(c.tiltY * 10)].join(':'),
      ),
    ),
};
