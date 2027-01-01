import { CornholeSportModule } from '@airsports/game-core';
import {
  awaitedWhileAiming,
  HOST_MOVE,
  highScore,
  isActivePlayer,
  sig,
  topScorers,
  turnBasedState,
  turnPhase,
  turnSig,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const cornhole: SportAdapter<'cornhole'> = {
  createModule: () => new CornholeSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(s, playerId, turnPhase(s.phase, { flying: 'rolling' }, 'aiming'), (active) => ({
      frame: s.round,
      roll: active.bagsRemaining,
    })),
  turnKey: (s) => sig(turnSig(s), s.round, s.players.map((p) => p.bagsRemaining)),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: pose.aimYaw,
    lateralOffset: pose.lateralOffset * 0.35,
    powerPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimAngleRad: 0, lateralOffset: 0, powerPreview: 0 }),
  actions: {
    CORNHOLE_TOSS: { toInput: (msg) => ({ type: 'CORNHOLE_TOSS', toss: msg.toss }) },
  },

  isPristine: (s) => s.phase === 'aiming' && s.round === 1 && s.bags.length === 0,
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'CORNHOLE_TOSS',
    toss: { aimAngleRad: 0, power: 0.55, loft: 0.6, lateralOffset: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'BAG_BOARD_HIT') {
      audio.playBagThud();
    } else if (ev.type === 'BAG_HOLE_SINK') {
      audio.playCornholeSink();
      scene.triggerHoleBurst();
      hapticActive('strike');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) =>
    sig(turnSig(s), s.round, s.winnerPlayerId, s.players.map((p) => p.bagsRemaining)),
};
