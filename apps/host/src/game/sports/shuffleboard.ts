import { ShuffleboardSportModule } from '@airsports/game-core';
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

export const shuffleboard: SportAdapter<'shuffleboard'> = {
  createModule: () => new ShuffleboardSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(
      s,
      playerId,
      turnPhase(s.phase, { aiming: 'aiming', sliding: 'rolling' }),
      (active) => ({ frame: s.round, roll: active.pucksLeft }),
    ),
  turnKey: (s) => sig(turnSig(s), s.round, s.players[s.activePlayerIndex]?.pucksLeft),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: pose.aimYaw,
    powerPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimAngleRad: 0, powerPreview: 0 }),
  actions: {
    SHUFFLEBOARD_SLIDE: { toInput: (msg) => ({ type: 'SHUFFLEBOARD_SLIDE', slide: msg.slide }) },
  },

  isPristine: (s) => s.phase === 'aiming' && s.round === 1 && s.pucks.length === 0,
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'SHUFFLEBOARD_SLIDE',
    slide: { aimAngleRad: 0, power: 0.55, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'PUCK_SLID') {
      audio.playLaunch();
    } else if (ev.type === 'PUCK_CLACK') {
      audio.playStoneClack(ev.impulse);
      hapticActive('pin_hit');
    } else if (ev.type === 'PUCK_GUTTER') {
      audio.playGutter();
    } else if (ev.type === 'ROUND_SCORED') {
      audio.playSpare();
      scene.triggerCheer();
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), pct(s.powerPreview)),
};
