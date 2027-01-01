import { ArcherySportModule } from '@airsports/game-core';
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

export const archery: SportAdapter<'archery'> = {
  createModule: () => new ArcherySportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(s, playerId, turnPhase(s.phase, { aiming: 'aiming', flying: 'rolling' }), () => ({
      frame: s.round,
      roll: s.arrowInTurn,
    })),
  turnKey: (s) => sig(turnSig(s), s.round, s.arrowInTurn),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimX: pose.aimYaw * 0.72,
    aimY: (pose.aimY ?? 0) * 0.72,
    drawPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimX: 0, aimY: 0, drawPreview: 0 }),
  actions: {
    ARCHERY_RELEASE: { toInput: (msg) => ({ type: 'ARCHERY_RELEASE', release: msg.release }) },
  },

  isPristine: (s) =>
    s.phase === 'aiming' && s.stuckArrows.length === 0 && s.players.every((p) => p.rounds.length === 0),
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'ARCHERY_RELEASE',
    release: { aimX: 0.18, aimY: 0.18, drawPower: 0.85, stability: 0.6, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }, s) => {
    if (ev.type === 'ARROW_LOOSED') {
      audio.playArrowLoose();
    } else if (ev.type === 'ARROW_HIT') {
      const { score, x, y } = ev.hit;
      audio.playArrowThud(score);
      scene.triggerHitReaction(score >= 9, -s.distanceM, x, y);
      hapticActive(score === 10 ? 'strike' : score === 0 ? 'gutter' : 'pin_hit');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) =>
    sig(
      turnSig(s),
      s.round,
      s.arrowInTurn,
      pct(s.drawPreview),
      s.windX.toFixed(1),
      s.windY.toFixed(1),
      s.windLabel,
    ),
};
