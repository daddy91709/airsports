import { CHAMBARA_CONSTANTS, ChambaraSportModule } from '@airsports/game-core';
import {
  bracketSig,
  DUEL_JOIN_WINDOW_SEC,
  duelSig,
  duelState,
  hasBracketProgress,
  isDuelist,
  matchWinner,
  sig,
  turnPhase,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const chambara: SportAdapter<'chambara'> = {
  createModule: () => new ChambaraSportModule(),

  isController: (s, playerId) => isDuelist(s, s.fighters, playerId),
  turnState: (s, playerId) =>
    duelState(s, s.fighters, playerId, turnPhase(s.phase, { fighting: 'aiming' }), (me) => ({
      frame: s.round,
      roll: me.roundsWon,
      totalScore: me.roundsWon,
      canThrow: s.phase === 'fighting',
    })),
  turnKey: (s) => sig(duelSig(s, s.fighters), s.round, s.fighters.map((f) => f.roundsWon)),

  pose: (pose, { playerId }) => ({
    type: 'SWORD_POSE',
    playerId,
    yawRad: pose.aimYaw,
    pitchRad: pose.pitch,
    rollRad: pose.roll,
  }),
  neutral: ({ playerId }) => ({ type: 'SWORD_POSE', playerId, yawRad: 0, pitchRad: 0, rollRad: 0 }),
  actions: {
    CHAMBARA_ACTION: {
      toInput: (msg, { playerId }) => ({ type: 'CHAMBARA_ACTION', playerId, action: msg.action }),
    },
  },

  isPristine: (s) =>
    !hasBracketProgress(s.tournament) &&
    s.round === 1 &&
    s.fighters.every((f) => f.hitsLanded === 0 && f.roundsWon === 0) &&
    (s.phase === 'bracket_intro' ||
      s.roundTimeLeft > CHAMBARA_CONSTANTS.ROUND_TIME_S - DUEL_JOIN_WINDOW_SEC),
  replacesPlaceholderAnytime: true,

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'SLASH_WHOOSH') {
      audio.playSwordWhoosh();
    } else if (ev.type === 'CLEAN_HIT') {
      audio.playSwordHit(ev.isCounter);
      scene.triggerBurst(ev.x, 0.72, 'hit');
      hapticAll(ev.isCounter ? 'strike' : 'pin_hit');
    } else if (ev.type === 'PARRY_CLASH') {
      audio.playSwordClash();
      scene.triggerBurst(ev.x, 0.78, 'parry');
      hapticAll('spare');
    } else if (ev.type === 'GUARD_CHIP') {
      audio.playSwordClash();
      scene.triggerBurst(ev.x, 0.72, 'parry');
    } else if (ev.type === 'RING_SHRINK') {
      audio.playRingShrink();
      scene.triggerBurst(0, -0.25, 'splash');
      hapticAll('fumble');
    } else if (ev.type === 'RING_OUT') {
      audio.playChambaraSplash();
      scene.triggerBurst(ev.x, -0.35, 'splash');
      hapticAll('strike');
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.fighters),
  record: {
    entries: (s) => s.fighters.map((f) => ({ playerId: f.playerId, value: f.hitsLanded })),
    format: (value) => `${value} hits`,
  },
  hudKey: (s) =>
    sig(
      duelSig(s, s.fighters),
      bracketSig(s.tournament),
      s.winnerPlayerId,
      Math.ceil(s.roundTimeLeft),
      Math.round(s.currentRingRadius * 20),
      s.ringWarning,
      s.fighters.map((f) => `${f.roundsWon}:${Math.round(f.x * 20)}:${f.stunTimer > 0}`),
    ),
};
