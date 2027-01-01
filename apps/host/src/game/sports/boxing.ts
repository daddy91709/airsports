import { BOXING_CONSTANTS, BoxingSportModule } from '@airsports/game-core';
import {
  bracketSig,
  DUEL_JOIN_WINDOW_SEC,
  duelSig,
  duelState,
  formatSeconds,
  hasBracketProgress,
  isDuelist,
  matchWinner,
  sig,
  turnPhase,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const boxing: SportAdapter<'boxing'> = {
  createModule: () => new BoxingSportModule(),

  isController: (s, playerId) => isDuelist(s, s.boxers, playerId),
  turnState: (s, playerId) =>
    duelState(s, s.boxers, playerId, turnPhase(s.phase, { fighting: 'aiming' }), (me) => ({
      frame: Math.ceil(s.timeLeft),
      roll: me.hp,
      totalScore: me.hp,
      // A downed boxer punches to get back up.
      canThrow: s.phase === 'fighting' || s.phase === 'knockdown',
    })),
  turnKey: (s) => sig(duelSig(s, s.boxers), s.boxers.map((b) => b.hp)),

  actions: {
    BOXING_ACTION: {
      toInput: (msg, { playerId }) => ({ type: 'BOXING_ACTION', playerId, action: msg.action }),
    },
  },

  isPristine: (s) =>
    !hasBracketProgress(s.tournament) &&
    s.boxers.every((b) => b.punchesLanded === 0) &&
    (s.phase === 'bracket_intro' ||
      s.timeLeft > BOXING_CONSTANTS.MATCH_TIME_S - DUEL_JOIN_WINDOW_SEC),
  replacesPlaceholderAnytime: true,

  onMatchStart: (audio) => audio.playBellDing(),
  onEvent: (ev, { audio, scene, inGame, hapticAll }) => {
    if (ev.type === 'BEAT_TICK') {
      if (inGame) audio.playBoxingBeat(ev.beatIndex, ev.rushActive);
    } else if (ev.type === 'RUSH_START') {
      audio.playBoxingRushStart();
      hapticAll('strike');
    } else if (ev.type === 'WEAVE_DODGE') {
      audio.playBoxingSlip(ev.onBeat);
      hapticAll('hold');
    } else if (ev.type === 'PUNCH_SWING') {
      audio.playSwordWhoosh();
    } else if (ev.type === 'PUNCH_HIT') {
      const special = ev.isCounter || ev.guardBreak;
      const heavy = special || ev.damage >= 16;
      audio.playPunchImpact(!ev.blocked && heavy);
      if (!ev.blocked) scene.triggerPunchSparks(ev.defenderIndex, heavy);
      hapticAll(special ? 'strike' : 'pin_hit');
    } else if (ev.type === 'KNOCKDOWN') {
      audio.playBellDing();
      scene.triggerPunchSparks(ev.loserIndex, true);
      hapticAll('strike');
    } else if (ev.type === 'GAME_OVER') {
      audio.playBellDing();
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.boxers),
  record: {
    lowerIsBetter: true,
    entries: (s) => [
      { playerId: s.winnerPlayerId, value: BOXING_CONSTANTS.MATCH_TIME_S - s.timeLeft },
    ],
    format: formatSeconds,
  },
  hudKey: (s) =>
    sig(
      duelSig(s, s.boxers),
      bracketSig(s.tournament),
      s.winnerPlayerId,
      Math.ceil(s.timeLeft),
      s.beatIndex,
      s.rushActive,
      s.boxers.map((b) =>
        [
          Math.round(b.hp),
          Math.floor(b.groove / 5),
          b.rushTimer > 0,
          b.guarding,
          b.counterWindowTimer > 0,
          b.kdRecoveryHits,
        ].join(':'),
      ),
    ),
};
