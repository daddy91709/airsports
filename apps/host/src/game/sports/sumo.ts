import { SumoSportModule } from '@airsports/game-core';
import { freeForAllState, isHumanEntrant, matchWinner, sig } from './shared.js';
import type { SportAdapter } from './types.js';

export const sumo: SportAdapter<'sumo'> = {
  createModule: () => new SumoSportModule(),

  isController: (s, playerId) => isHumanEntrant(s.fighters, playerId),
  turnState: (s, playerId) =>
    freeForAllState(s, s.fighters, playerId, (me) => ({
      activePlayerName: me?.name ?? 'Sumo',
      frame: s.round,
      roll: me?.roundWins ?? 0,
      totalScore: me?.kos ?? 0,
      canThrow: s.phase === 'fighting' && me?.alive === true,
    })),
  turnKey: (s) =>
    sig(
      s.phase,
      s.round,
      s.lastCallout,
      s.fighters.map((f) => `${f.roundWins}:${f.kos}:${f.alive}`),
    ),

  pose: (pose, { playerId }) => ({
    type: 'MOVE',
    playerId,
    moveX: pose.lateralOffset,
    moveZ: pose.aimY ?? 0,
  }),
  neutral: ({ playerId }) => ({ type: 'MOVE', playerId, moveX: 0, moveZ: 0 }),
  actions: {
    SUMO_SHOVE: {
      toInput: (msg, { playerId }) => ({ type: 'SHOVE', playerId, shove: msg.shove }),
    },
  },

  isPristine: (s) => s.round === 1 && s.roundTimeLeft > 40.5,
  replacesPlaceholderAnytime: true,

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'SUMO_SHOVE') {
      audio.playSumoBump(false);
    } else if (ev.type === 'FIGHTER_BUMP') {
      audio.playSumoBump(ev.heavy);
      if (ev.heavy) scene.triggerBurst(ev.x, ev.z, false);
      hapticAll('pin_hit');
    } else if (ev.type === 'POWERUP_PICKUP') {
      audio.playWaterBoost();
      scene.triggerBurst(ev.x, ev.z, false);
    } else if (ev.type === 'RING_OUT') {
      audio.playPaddleSplash(true);
      scene.triggerBurst(ev.x, ev.z, true);
      hapticAll('strike');
    } else if (ev.type === 'ROUND_OVER') {
      audio.playBellDing();
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.fighters),
  record: {
    entries: (s) => s.fighters.map((f) => ({ playerId: f.playerId, value: f.kos })),
    format: (value) => `${value} KO`,
  },
  hudKey: (s) =>
    sig(
      s.phase,
      s.round,
      Math.ceil(s.roundTimeLeft),
      s.shrinking,
      s.lastCallout,
      s.winnerPlayerId,
      s.fighters.map((f) =>
        [f.roundWins, f.kos, f.alive, f.dashCooldown <= 0.05, f.turboTimer > 0].join(':'),
      ),
    ),
};
