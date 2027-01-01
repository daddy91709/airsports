import { DartsSportModule } from '@airsports/game-core';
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

export const darts: SportAdapter<'darts'> = {
  createModule: () => new DartsSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(
      s,
      playerId,
      turnPhase(s.phase, { aiming: 'aiming', flying: 'rolling' }),
      (active) => ({
        frame: s.round,
        roll: s.dartInTurn,
        round: s.round,
        maxRounds: s.maxRounds,
        dartInTurn: s.dartInTurn,
        turnScore: active.currentTurnScore,
      }),
    ),
  turnKey: (s) => sig(turnSig(s), s.round, s.dartInTurn),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimX: pose.aimYaw * 0.24,
    aimY: (pose.aimY ?? 0) * 0.24,
    powerPreview: pose.swingProgress,
    isHolding: pose.phase === 'backswing' || pose.phase === 'downswing',
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimX: 0, aimY: 0, powerPreview: 0 }),
  actions: {
    DART_RELEASE: { toInput: (msg) => ({ type: 'DART_RELEASE', release: msg.release }) },
  },

  isPristine: (s) =>
    s.phase === 'aiming' && s.stuckDarts.length === 0 && s.players.every((p) => p.rounds.length === 0),
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'DART_RELEASE',
    release: { aimX: 0.05, aimY: 0.06, power: 0.72, stability: 0.6, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'DART_THROWN') {
      audio.playDartThrow();
    } else if (ev.type === 'DART_HIT') {
      const { ring } = ev.hit;
      const isBull = ring === 'bullseye';
      const isTriple = ring === 'triple';
      const isBig =
        isBull ||
        isTriple ||
        ring === 'outer_bull' ||
        ev.callout === '180!' ||
        ev.callout === 'HIGH TON!';
      audio.playDartThud(isBull, isTriple);
      scene.triggerHitReaction(isBig, ring === 'miss');
      hapticActive(isBull || isTriple ? 'strike' : ring === 'miss' ? 'gutter' : 'pin_hit');
    } else if (ev.type === 'TURN_COMPLETE') {
      if (ev.turnScore >= 80) scene.triggerHitReaction(true, false);
      else if (ev.turnScore <= 15) scene.triggerHitReaction(false, true);
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), s.round, s.dartInTurn, s.stuckDarts.length),
};
