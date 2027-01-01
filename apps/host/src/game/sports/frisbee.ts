import { FrisbeeSportModule } from '@airsports/game-core';
import {
  awaitedWhileAiming,
  HOST_MOVE,
  highScore,
  isActivePlayer,
  pct,
  sig,
  topScorers,
  turnBasedState,
  turnPhase,
  turnSig,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const frisbee: SportAdapter<'frisbee'> = {
  createModule: () => new FrisbeeSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(s, playerId, turnPhase(s.phase, { aiming: 'aiming', gliding: 'rolling' }), () => ({
      frame: s.holeIndex + 1,
      roll: 1,
    })),
  turnKey: (s) => sig(turnSig(s), s.holeIndex),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: pose.aimYaw,
    tiltRad: pose.roll,
    powerPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimAngleRad: 0, tiltRad: 0, powerPreview: 0 }),
  actions: {
    FRISBEE_THROW: {
      toInput: (msg) => ({ type: 'FRISBEE_THROW', throwPayload: msg.throwPayload }),
    },
  },

  isPristine: (s) =>
    s.phase === 'aiming' && s.players.every((p) => p.holeScores.every((score) => score === null)),
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'FRISBEE_THROW',
    throwPayload: { aimAngleRad: 0, power: 0.6, tiltRad: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'DISC_THROWN') {
      audio.playSwordWhoosh();
    } else if (ev.type === 'DISC_LANDED') {
      const { isSplash, isBullseye } = ev.outcome;
      if (isSplash) {
        audio.playWaterSplash();
        hapticActive('gutter');
      } else {
        audio.playSwish(isBullseye);
        hapticActive(isBullseye ? 'strike' : 'spare');
      }
      scene.triggerLandingEffect(ev.x, ev.z, !isSplash);
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), s.holeIndex, pct(s.powerPreview)),
};
