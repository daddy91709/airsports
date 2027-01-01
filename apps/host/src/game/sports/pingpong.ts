import { PingPongSportModule } from '@airsports/game-core';
import {
  bracketSig,
  duelSig,
  duelState,
  hasBracketProgress,
  HOST_MOVE,
  isDuelist,
  matchWinner,
  sig,
  turnPhase,
} from './shared.js';
import type { SportAdapter } from './types.js';

export const pingpong: SportAdapter<'pingpong'> = {
  createModule: () => new PingPongSportModule(),

  isController: (s, playerId) => isDuelist(s, s.players, playerId),
  turnState: (s, playerId) =>
    duelState(
      s,
      s.players,
      playerId,
      turnPhase(s.phase, { serve: 'aiming', rally: 'aiming' }),
      (me) => ({
        frame: s.rallyCount,
        roll: s.players[0].score,
        totalScore: me.score,
        canThrow: s.phase === 'serve' || s.phase === 'rally',
      }),
    ),
  turnKey: (s) => sig(duelSig(s, s.players), s.rallyCount, s.players.map((p) => p.score)),

  pose: (pose, { playerId }) => ({
    type: 'PADDLE_POSE',
    playerId,
    paddleX: pose.lateralOffset,
    paddleYaw: pose.aimYaw,
    paddlePitch: pose.pitch,
    paddleRoll: pose.roll,
    powerHeld: pose.swingProgress > 0.5,
    strokeSide: pose.spinHint < 0 ? 'backhand' : 'forehand',
  }),
  actions: {
    PINGPONG_STROKE: {
      toInput: (msg, { playerId }) => ({ type: 'PINGPONG_STROKE', playerId, stroke: msg.stroke }),
    },
    PINGPONG_HANDEDNESS: {
      from: 'anytime',
      toInput: (msg, { playerId }) => ({
        type: 'SET_HANDEDNESS',
        playerId,
        handedness: msg.handedness,
      }),
    },
  },

  isPristine: (s) =>
    !hasBracketProgress(s.tournament) &&
    (s.phase === 'serve' || s.phase === 'bracket_intro') &&
    s.rallyCount === 0 &&
    s.players.every((p) => p.score === 0),
  awaitedPlayerId: (s) => {
    const server = s.players[s.serverIndex];
    return s.phase === 'serve' && !server.isAi ? server.playerId : null;
  },
  autoPlay: (s) => ({
    type: 'PINGPONG_STROKE',
    playerId: s.players[s.serverIndex].playerId,
    stroke: { aimX: 0, power: 0.55, spin: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'PADDLE_HIT') {
      audio.playPingPongPop(false);
      hapticAll(ev.isSmash ? 'strike' : ev.shotKind === 'spin' ? 'spare' : 'pin_hit');
    } else if (ev.type === 'TABLE_BOUNCE') {
      audio.playPingPongPop(true);
    } else if (ev.type === 'NET_HIT') {
      audio.playRimClank();
      hapticAll('fumble');
    } else if (ev.type === 'SWING_MISS') {
      hapticAll('fumble');
    } else if (ev.type === 'BALL_OUT') {
      audio.playRimClank();
    } else if (ev.type === 'POINT_AWARDED') {
      audio.playSpare();
      scene.triggerCheer();
    }
  },
  winners: (s) => matchWinner(s.winnerPlayerId, s.players),
  record: {
    entries: (s) => [{ playerId: s.winnerPlayerId, value: s.longestRally }],
    format: (value) => `${value}-shot rally`,
  },
  hudKey: (s) =>
    sig(
      duelSig(s, s.players),
      bracketSig(s.tournament),
      s.winnerPlayerId,
      s.players.map((p) => p.score),
    ),
};
