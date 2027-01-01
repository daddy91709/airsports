import { ClayShootingSportModule } from '@airsports/game-core';
import { highScore, isActivePlayer, sig, topScorers, turnBasedState, turnPhase, turnSig } from './shared.js';
import type { SportAdapter } from './types.js';

export const clayshooting: SportAdapter<'clayshooting'> = {
  createModule: () => new ClayShootingSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) =>
    turnBasedState(s, playerId, turnPhase(s.phase, { flying: 'aiming' }), () => ({
      frame: s.round,
      roll: s.shellsLeft,
      canThrow: s.phase === 'flying' && s.shellsLeft > 0,
    })),
  turnKey: (s) => sig(turnSig(s), s.round, s.pullInRound, s.shellsLeft),

  pose: (pose) => ({ type: 'AIM_UPDATE', aimX: pose.lateralOffset, aimY: pose.aimY ?? 0 }),
  neutral: () => ({ type: 'AIM_UPDATE', aimX: 0, aimY: 0 }),
  actions: {
    CLAY_SHOT: { toInput: (msg) => ({ type: 'CLAY_SHOT', shot: msg.shot }) },
  },

  isPristine: (s) => s.round === 1 && s.players.every((p) => p.claysTotal === 0),

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'TRAP_LAUNCH') {
      audio.playTrapLaunch();
    } else if (ev.type === 'SHOT_FIRED') {
      audio.playShotgunBlast();
      scene.triggerRecoil();
      hapticAll(ev.hitCount > 0 ? 'pin_hit' : 'release');
    } else if (ev.type === 'CLAY_SHATTERED') {
      audio.playClayShatter(ev.isGold);
      scene.triggerShatter(ev.x, ev.y, ev.z, ev.isGold);
      hapticAll(ev.isGold ? 'strike' : 'spare');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) => sig(turnSig(s), s.round, s.pullInRound, s.shellsLeft),
};
