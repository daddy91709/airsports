import { GolfSportModule } from '@airsports/game-core';
import {
  awaitedWhileAiming,
  HOST_MOVE,
  isActivePlayer,
  pct,
  sig,
  topScorerIds,
  turnBasedState,
  turnPhase,
  turnSig,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const golf: SportAdapter<'golf'> = {
  createModule: () => new GolfSportModule(),
  needsPhysics: true,

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(
      s,
      playerId,
      turnPhase(s.phase, { aiming: 'aiming', rolling: 'rolling' }),
      (active, mine) => ({
        frame: s.holeNumber,
        roll: active.currentHoleStrokes + 1,
        totalScore: mine?.totalStrokes ?? 0,
      }),
    ),
  turnKey: (s) =>
    sig(turnSig(s), s.holeNumber, s.players.map((p) => `${p.totalStrokes}:${p.currentHoleStrokes}`)),

  // Phones aim relative to the line from the ball to the cup.
  pose: (pose, { module }) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: module.getBaseAimToCupRad() + pose.aimYaw,
    powerPreview: pose.swingProgress,
  }),
  neutral: ({ module }) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: module.getBaseAimToCupRad(),
    powerPreview: 0,
  }),
  actions: {
    GOLF_PUTT: {
      toInput: ({ putt }, { module }) => ({
        type: 'GOLF_PUTT',
        putt: { ...putt, aimAngleRad: module.getBaseAimToCupRad() + putt.aimAngleRad },
      }),
    },
  },

  isPristine: (s) =>
    s.phase === 'aiming' &&
    s.holeIndex === 0 &&
    s.players.every((p) => p.totalStrokes === 0 && p.currentHoleStrokes === 0),
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: (_s, module) => ({
    type: 'GOLF_PUTT',
    putt: { aimAngleRad: module.getBaseAimToCupRad(), power: 0.55, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }, s) => {
    if (ev.type === 'BALL_PUTTED') {
      audio.playGolfPutt(ev.power);
    } else if (ev.type === 'RAIL_BOUNCE') {
      audio.playGolfBounce(ev.speed);
    } else if (ev.type === 'WATER_HAZARD') {
      audio.playWaterSplash();
      hapticActive('gutter');
    } else if (ev.type === 'CUP_SUNK') {
      audio.playGolfCup();
      scene.triggerCupCelebration(s.holeDef.cupPos.x, s.holeDef.cupPos.z);
      hapticActive('strike');
    }
  },
  // Fewest strokes wins.
  winners: (s) => ({
    ids: topScorerIds(
      s.players.map((p) => ({ playerId: p.playerId, totalScore: -p.totalStrokes })),
      true,
    ),
  }),
  record: {
    lowerIsBetter: true,
    // Against par, because every match has other holes.
    entries: (s) => s.players.map((p) => ({ playerId: p.playerId, value: p.relativeToPar })),
    format: (value) => (value === 0 ? 'Even par' : `${value > 0 ? '+' : ''}${value} par`),
  },
  hudKey: (s) =>
    sig(
      turnSig(s),
      s.holeNumber,
      pct(s.powerPreview),
      s.players.map((p) => `${p.totalStrokes}:${p.currentHoleStrokes}`),
    ),
};
