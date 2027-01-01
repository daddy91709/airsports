import { BasketballSportModule } from '@airsports/game-core';
import {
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

export const basketball: SportAdapter<'basketball'> = {
  createModule: () => new BasketballSportModule(),

  isController: isActivePlayer,
  turnState: (s, playerId) => {
    const phase = turnPhase(s.phase, {
      pick_money_rack: 'picking',
      ready: 'aiming',
      grabbing: 'aiming',
      holding: 'aiming',
      flying: 'rolling',
    });
    const shot = s.phase === 'result' ? s.lastOutcome : null;
    return turnBasedState(s, playerId, phase, () => ({
      frame: s.spotIndex + 1,
      roll: s.ballInRack,
      canThrow: phase === 'picking' || phase === 'aiming',
      lastCallout: shot?.made && shot.pureSwish ? `SWISH! +${shot.points}` : undefined,
      moneyRackIndex: s.moneyRackIndex ?? undefined,
      isMoneyBall: s.isMoneyBall,
    }));
  },
  turnKey: (s) => sig(turnSig(s), s.spotIndex, s.ballInRack),

  pose: (pose) => ({
    type: 'AIM_UPDATE',
    aimAngleRad: pose.aimYaw,
    powerPreview: pose.swingProgress,
  }),
  neutral: () => ({ type: 'AIM_UPDATE', aimAngleRad: 0, powerPreview: 0 }),
  actions: {
    BASKETBALL_SHOT: { toInput: (msg) => ({ type: 'BASKETBALL_SHOT', shot: msg.shot }) },
    BASKETBALL_SELECT_RACK: {
      toInput: (msg) => ({ type: 'SELECT_MONEY_RACK', rackIndex: msg.rackIndex }),
      haptic: () => 'calibrated',
    },
    BASKETBALL_GRAB: {
      toInput: (msg) => ({ type: msg.holding ? 'GRAB_BALL' : 'DROP_BALL' }),
      haptic: (msg) => (msg.holding ? 'hold' : null),
    },
  },
  picker: {
    handAttr: 'bb-hand',
    hoverRadius: 0.14,
    clickRadius: 0.16,
    everyone: false,
    isOpen: (s) => s.phase === 'pick_money_rack',
    positions: (scene) => scene.getRackScreenPositions(),
    hovered: (s) => s.hoveredRackIndex,
    hover: (_playerId, rackIndex) => ({ type: 'HOVER_RACK', rackIndex }),
    select: (_playerId, rackIndex) => ({ type: 'SELECT_MONEY_RACK', rackIndex }),
  },

  isPristine: (s) =>
    s.spotIndex === 0 &&
    s.phase !== 'flying' &&
    s.phase !== 'game_over' &&
    s.players.every((p) => p.attempts === 0),
  awaitedPlayerId: (s) =>
    s.phase === 'flying' || s.phase === 'result' || s.phase === 'game_over' ? null : s.activePlayerId,
  autoPlay: (s) =>
    s.phase === 'pick_money_rack'
      ? { type: 'SELECT_MONEY_RACK', rackIndex: 2 }
      : { type: 'BASKETBALL_SHOT', shot: { aimAngleRad: 0, power: 0.66, arc: 0.7, ...HOST_MOVE } },

  onEvent: (ev, { audio, scene, hapticActive }) => {
    if (ev.type === 'BALL_SHOT') {
      audio.playBasketballShoot();
    } else if (ev.type === 'RIM_BOUNCE' || ev.type === 'BACKBOARD_HIT') {
      audio.playRimClank();
    } else if (ev.type === 'BASKET_SCORED') {
      const isMoney = ev.outcome.kind === 'money';
      audio.playSwish(isMoney);
      scene.triggerSwishEffect(isMoney);
      hapticActive('strike');
    } else if (ev.type === 'SHOT_MISSED') {
      hapticActive('gutter');
    }
  },
  winners: topScorers,
  record: highScore,
  hudKey: (s) =>
    sig(
      turnSig(s),
      s.spotIndex,
      s.ballInRack,
      s.isMoneyBall,
      s.hoveredRackIndex,
      s.moneyRackIndex,
      s.lastOutcome?.kind,
    ),
};
