import { CurlingSportModule } from '@airsports/game-core';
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

export const curling: SportAdapter<'curling'> = {
  createModule: () => new CurlingSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(
      s,
      playerId,
      turnPhase(s.phase, { aiming: 'aiming', sliding: 'rolling' }),
      (active) => ({
        frame: s.end,
        roll: active.stonesLeftInEnd,
        // The thrower keeps sweeping while the stone slides.
        canThrow: s.phase === 'aiming' || s.phase === 'sliding',
      }),
    ),
  turnKey: (s) => sig(turnSig(s), s.end, s.players[s.activePlayerIndex]?.stonesLeftInEnd),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: pose.aimYaw,
    curlSpin: pose.spinHint,
    powerPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimAngleRad: 0, curlSpin: 0, powerPreview: 0 }),
  actions: {
    CURLING_THROW: {
      toInput: (msg) => ({ type: 'CURLING_THROW', throwPayload: msg.throwPayload }),
    },
    CURLING_SWEEP: { toInput: (msg) => ({ type: 'CURLING_SWEEP', intensity: msg.intensity }) },
  },

  isPristine: (s) => s.phase === 'aiming' && s.end === 1 && s.stones.length === 0,
  awaitedPlayerId: awaitedWhileAiming,
  autoPlay: () => ({
    type: 'CURLING_THROW',
    throwPayload: { aimAngleRad: 0, power: 0.6, curlSpin: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticActive }, s) => {
    if (ev.type === 'STONE_RELEASED') {
      audio.playLaunch();
    } else if (ev.type === 'STONE_CLACK') {
      audio.playStoneClack(ev.impulse);
      hapticActive('pin_hit');
    } else if (ev.type === 'SWEEP_BURST') {
      audio.playIceSweep();
      const stone = s.stones.find((st) => st.id === s.activeStoneId);
      if (stone) scene.triggerIceSparkles(stone.x, stone.z);
    } else if (ev.type === 'END_SCORED') {
      audio.playSpare();
      scene.triggerCheer();
      hapticActive('strike');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), pct(s.powerPreview), pct(s.sweepHeat)),
};
