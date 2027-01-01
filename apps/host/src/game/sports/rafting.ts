import { RaftingSportModule } from '@airsports/game-core';
import {
  formatSeconds,
  freeForAllState,
  hapticToHuman,
  isHumanEntrant,
  matchWinner,
  raceTime,
  sig,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const rafting: SportAdapter<'rafting'> = {
  createModule: () => new RaftingSportModule(),

  isController: (s, playerId) => isHumanEntrant(s.boats, playerId),
  turnState: (s, playerId) =>
    freeForAllState(s, s.boats, playerId, (me) => ({
      activePlayerName: me?.name ?? 'Racer',
      frame: me?.rank ?? 1,
      roll: me?.gatesCleared ?? 0,
      totalScore: Math.round(me?.z ?? 0),
      canThrow: s.phase === 'racing' && me !== undefined && !me.finished,
    })),
  turnKey: (s) =>
    sig(
      s.phase,
      s.lastCallout,
      s.boats.map((b) => `${b.rank}:${b.gatesCleared}:${Math.floor(b.z / 10)}:${b.finished}`),
    ),

  pose: (pose, { playerId }) => ({ type: 'STEER', playerId, steer: pose.lateralOffset }),
  neutral: ({ playerId }) => ({ type: 'STEER', playerId, steer: 0 }),
  actions: {
    RAFTING_STROKE: {
      toInput: (msg, { playerId }) => ({ type: 'STROKE', playerId, stroke: msg.stroke }),
    },
  },

  isPristine: (s) => s.elapsedSec < 1.5,
  replacesPlaceholderAnytime: true,

  onEvent: (ev, fx, s) => {
    const { audio, scene } = fx;
    if (ev.type === 'PADDLE_STROKE') {
      if (!s.boats[ev.playerIndex]?.isAi) audio.playPaddleSplash(ev.rhythmBonus);
    } else if (ev.type === 'GATE_CLEARED' || ev.type === 'RAPID_BOOST') {
      audio.playWaterBoost();
      hapticToHuman(fx, s.boats[ev.playerIndex], 'spare');
    } else if (ev.type === 'ROCK_HIT') {
      audio.playSumoBump(true);
      scene.triggerSplash(ev.x, ev.z);
      hapticToHuman(fx, s.boats[ev.playerIndex], 'fumble');
    } else if (ev.type === 'PLAYER_FINISHED' && ev.rank === 1) {
      audio.playGoalHorn();
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.boats),
  record: { lowerIsBetter: true, entries: (s) => raceTime(s.boats), format: formatSeconds },
  hudKey: (s) =>
    sig(
      s.phase,
      Math.floor(s.elapsedSec * 2),
      s.lastCallout,
      s.winnerPlayerId,
      s.boats.map((b) =>
        [b.rank, Math.round(b.z), Math.round(b.vz), b.gatesCleared, b.boostTimer > 0].join(':'),
      ),
    ),
};
