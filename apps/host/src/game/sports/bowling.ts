import { BowlingSportModule } from '@airsports/game-core';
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

export const bowling: SportAdapter<'bowling'> = {
  createModule: () => new BowlingSportModule(),
  needsPhysics: true,

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(
      s,
      playerId,
      turnPhase(s.phase, { aiming: 'aiming', rolling: 'rolling' }),
      (active, mine) => ({
        frame: mine?.currentFrame ?? active.currentFrame,
        roll: mine?.currentRollInFrame ?? 1,
      }),
    ),
  turnKey: (s) =>
    sig(turnSig(s), s.players.map((p) => `${p.currentFrame}:${p.currentRollInFrame}`)),
  buzzOnTurn: true,

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    lateralOffsetM: pose.lateralOffset * 0.42,
    aimAngleRad: pose.aimYaw,
    spinRpm: 0,
    swingProgress: pose.swingProgress,
  }),
  neutral: ({ module }) => ({
    type: 'AIM_UPDATE',
    lateralOffsetM: module.getSnapshot().aim.lateralOffsetM,
    aimAngleRad: 0,
    spinRpm: 0,
    swingProgress: 0,
  }),
  actions: {
    BOWL_RELEASE: { toInput: (msg) => ({ type: 'BOWL_RELEASE', release: msg.release }) },
  },
  nudge: (direction, value, { module }) => {
    if (value === undefined) return { type: 'NUDGE_LATERAL', deltaM: direction * 0.07 };
    const { aimAngleRad, spinRpm, swingProgress } = module.getSnapshot().aim;
    return { type: 'AIM_UPDATE', lateralOffsetM: value, aimAngleRad, spinRpm, swingProgress };
  },

  isPristine: (s) => s.phase === 'aiming' && s.throwLog.length === 0,
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'BOWL_RELEASE',
    release: { speedMps: 7.5, aimAngleRad: 0, lateralOffsetM: 0.1, spinRpm: 0, loft: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'BALL_LAUNCHED') {
      audio.playLaunch();
    } else if (ev.type === 'BALL_GUTTER') {
      audio.playGutter();
      hapticActive('gutter');
    } else if (ev.type === 'PIN_IMPACT') {
      const byBall = ev.kind === 'ball_pin';
      audio.playPinImpact(ev.impulse, byBall);
      if (byBall) hapticActive('pin_hit');
    } else if (ev.type === 'PINSETTER_STAGE') {
      if (ev.stage === 'sweep_start') audio.playPinsetterSweep();
      else if (ev.stage === 'pins_set') audio.playPinsetterSet();
    } else if (ev.type === 'ROLL_SCORED') {
      const { result } = ev;
      scene.triggerRollReaction(result);
      if (result.isStrike) {
        audio.playStrike(result.callout === 'TURKEY!' ? 3 : result.callout === 'DOUBLE!' ? 2 : 1);
        hapticActive('strike');
      } else if (result.isSplitSpare) {
        audio.playSplitSpare();
        hapticActive('spare');
      } else if (result.isSpare) {
        audio.playSpare();
        hapticActive('spare');
      } else if (result.isSplit) {
        audio.playSplit();
      }
    }
  },
  onFrame: (s, { audio, inGame }) => {
    const rolling = inGame && s.phase === 'rolling';
    audio.updateRollSound(
      s.ball.speed,
      rolling && !s.ball.inPit && !s.ball.inGutter,
      rolling && s.ball.inGutter,
    );
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) =>
    sig(turnSig(s), pct(s.aim.lateralOffsetM), Math.round(s.aim.spinRpm), pct(s.aim.swingProgress)),
};
