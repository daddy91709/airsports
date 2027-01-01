import { JetSkiSportModule } from '@airsports/game-core';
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

/** Throttle while the phone is not asking for a specific one. */
const CRUISE_THROTTLE = 0.9;

export const jetski: SportAdapter<'jetski'> = {
  createModule: () => new JetSkiSportModule(),

  isController: (s, playerId) => isHumanEntrant(s.riders, playerId),
  turnState: (s, playerId) =>
    freeForAllState(s, s.riders, playerId, (me) => ({
      activePlayerName: me?.name ?? 'Rider',
      frame: me?.rank ?? 1,
      roll: Math.round(me?.boostGauge ?? 0),
      totalScore: me?.score ?? 0,
      canThrow: s.phase === 'racing' && me !== undefined && !me.finished,
    })),
  turnKey: (s) =>
    sig(
      s.phase,
      s.lastCallout,
      s.riders.map((r) =>
        [r.rank, r.gatesCleared, r.score, Math.floor(r.boostGauge / 20), r.finished].join(':'),
      ),
    ),

  pose: (pose, { playerId }) => ({
    type: 'STEER',
    playerId,
    steer: pose.lateralOffset,
    throttle: pose.swingProgress > 0 ? pose.swingProgress : CRUISE_THROTTLE,
  }),
  neutral: ({ playerId }) => ({ type: 'STEER', playerId, steer: 0, throttle: CRUISE_THROTTLE }),
  actions: {
    JETSKI_ACTION: {
      toInput: (msg, { playerId }) => ({ type: 'ACTION', playerId, action: msg.action }),
    },
  },

  isPristine: (s) => s.elapsedSec < 1.5,
  replacesPlaceholderAnytime: true,

  onEvent: (ev, fx, s) => {
    const { audio, scene } = fx;
    if (ev.type === 'BUOY_GATE') {
      audio.playWaterBoost();
      hapticToHuman(fx, s.riders[ev.playerIndex], 'pin_hit');
    } else if (ev.type === 'WAVE_JUMP') {
      audio.playWaveJump(ev.trick);
      scene.triggerSpray(ev.x, 0.5, ev.z);
    } else if (ev.type === 'WAVE_LAND_BOOST' || ev.type === 'TURBO_BOOST') {
      audio.playWaterBoost();
      const rider = s.riders[ev.playerIndex];
      if (rider) scene.triggerSpray(rider.x, rider.y, rider.z);
      hapticToHuman(fx, rider, 'strike');
    } else if (ev.type === 'PLAYER_FINISHED' && ev.rank === 1) {
      audio.playGoalHorn();
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.riders),
  record: { lowerIsBetter: true, entries: (s) => raceTime(s.riders), format: formatSeconds },
  hudKey: (s) =>
    sig(
      s.phase,
      Math.floor(s.elapsedSec * 2),
      s.lastCallout,
      s.winnerPlayerId,
      s.riders.map((r) =>
        [
          r.rank,
          Math.round(r.z),
          Math.round(r.vz),
          Math.round(r.boostGauge / 5),
          r.gatesCleared,
          r.jumpsLanded,
        ].join(':'),
      ),
    ),
};
