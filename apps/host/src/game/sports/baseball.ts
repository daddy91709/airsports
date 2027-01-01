import { BaseballSportModule } from '@airsports/game-core';
import { highScore, isActivePlayer, sig, topScorers, turnBasedState, turnPhase, turnSig } from './shared.js';
import type { SportAdapter } from './types.js';

export const baseball: SportAdapter<'baseball'> = {
  createModule: () => new BaseballSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) => {
    const phase = turnPhase(
      s.phase,
      { batter_ready: 'picking', windup: 'aiming', pitching: 'aiming' },
      'rolling',
    );
    return turnBasedState(s, playerId, phase, () => ({
      frame: s.pitchIndex + 1,
      roll: s.isGoldenPitch ? 2 : 1,
      canThrow: phase === 'picking' || phase === 'aiming',
    }));
  },
  turnKey: (s) => sig(turnSig(s), s.pitchIndex, s.isGoldenPitch),

  actions: {
    BASEBALL_SWING: { toInput: (msg) => ({ type: 'BASEBALL_SWING', swing: msg.swing }) },
  },
  start: {
    from: 'active',
    sound: true,
    toInput: (s) => (s.phase === 'batter_ready' ? { type: 'BATTER_READY' } : null),
  },

  isPristine: (s) =>
    s.phase === 'batter_ready' && s.players.every((p) => p.pitchPoints.every((pts) => pts === null)),
  awaitedPlayerId: (s) => (s.phase === 'batter_ready' ? s.activePlayerId : null),
  autoPlay: () => ({ type: 'BATTER_READY' }),

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'PITCH_THROWN') {
      audio.playSwordWhoosh();
    } else if (ev.type === 'BAT_CONTACT') {
      const isHomeRun = ev.outcome.kind === 'homerun';
      audio.playBatCrack(isHomeRun);
      if (isHomeRun) scene.triggerHomeRunFireworks();
      hapticActive(isHomeRun ? 'strike' : 'pin_hit');
    } else if (ev.type === 'STRIKE_OUT') {
      audio.playGutter();
      hapticActive('gutter');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), s.pitchIndex, s.isGoldenPitch),
};
