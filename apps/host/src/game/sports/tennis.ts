import { TennisSportModule } from '@airsports/game-core';
import { HOST_MOVE, PLACEHOLDER_PLAYER_ID, sig, turnPhase } from './shared.js';
import type { SportAdapter } from './types.js';

export const tennis: SportAdapter<'tennis'> = {
  createModule: () => new TennisSportModule(),
  maxPlayers: 4,

  isController: (s, playerId) =>
    s.humanEntrants.some((h) => h.playerId === playerId) ||
    s.slots.some((slot) => !slot.isAi && slot.playerId === playerId) ||
    (s.phase === 'pick_slots' && s.humanEntrants[0]?.playerId === PLACEHOLDER_PLAYER_ID),
  turnState: (s, playerId) => {
    const phase = turnPhase(s.phase, { pick_slots: 'picking', serve: 'aiming', rally: 'aiming' });
    const mySlot = s.slots.find((slot) => !slot.isAi && slot.playerId === playerId);
    const team = mySlot?.team ?? 0;
    const captain = s.humanEntrants[0]?.playerId ?? PLACEHOLDER_PLAYER_ID;
    const plays =
      s.humanEntrants.some((h) => h.playerId === playerId) ||
      (captain === PLACEHOLDER_PLAYER_ID && s.humanEntrants.length === 1);
    return {
      activePlayerId: plays ? playerId : captain,
      activePlayerName: mySlot?.name ?? (team === 0 ? 'Team A' : 'Team B'),
      frame: s.teamGames[0] + s.teamGames[1] + 1,
      roll: s.rallyCount,
      canThrow: plays && (phase === 'picking' || phase === 'aiming'),
      phase,
      totalScore: s.teamGames[team],
      lastCallout: s.lastCallout ?? undefined,
    };
  },
  turnKey: (s) =>
    sig(
      s.phase,
      s.lastCallout,
      s.pickAssignments.map((slot) => slot?.playerId),
      s.teamGames,
      s.teamPointLabels,
    ),

  pose: (pose, { playerId }) => ({ type: 'PLAYER_MOVE', playerId, moveX: pose.lateralOffset }),
  neutral: ({ playerId }) => ({ type: 'PLAYER_MOVE', playerId, moveX: 0 }),
  actions: {
    TENNIS_SELECT_SLOT: {
      from: 'anyone',
      toInput: (msg, { playerId }) => ({ type: 'SELECT_SLOT', playerId, slotIndex: msg.slotIndex }),
    },
    TENNIS_START_MATCH: { from: 'leader', toInput: () => ({ type: 'START_MATCH' }) },
    TENNIS_SWING: {
      toInput: (msg, { playerId }) => ({ type: 'TENNIS_SWING', playerId, swing: msg.swing }),
    },
  },
  start: {
    from: 'leader',
    toInput: (s) => (s.phase === 'pick_slots' ? { type: 'START_MATCH' } : null),
  },
  picker: {
    handAttr: 'tennis-hand',
    hoverRadius: 0.16,
    clickRadius: 0.18,
    everyone: true,
    isOpen: (s) => s.phase === 'pick_slots',
    positions: (scene) => scene.getSlotScreenPositions(),
    hovered: (s, playerId) => s.hoveredSlots[playerId] ?? null,
    hover: (playerId, slotIndex) => ({ type: 'HOVER_SLOT', playerId, slotIndex }),
    select: (playerId, slotIndex) => ({
      type: 'SELECT_SLOT',
      playerId,
      slotIndex: slotIndex as 0 | 1 | 2 | 3,
    }),
  },

  isPristine: (s) => s.phase === 'pick_slots' && s.pickAssignments.every((slot) => slot === null),
  awaitedPlayerId: (s) => {
    const server = s.slots[s.serverSlot];
    return s.phase === 'serve' && !server.isAi ? server.playerId : null;
  },
  autoPlay: (s) => ({
    type: 'TENNIS_SWING',
    playerId: s.slots[s.serverSlot].playerId,
    swing: { aimX: 0, power: 0.6, shotType: 'forehand', spin: 0, ...HOST_MOVE },
  }),

  onEvent: (ev, { audio, scene, hapticAll }) => {
    if (ev.type === 'RACKET_HIT') {
      audio.playTennisHit(ev.shotType);
      hapticAll('pin_hit');
    } else if (ev.type === 'COURT_BOUNCE') {
      scene.triggerBounce(ev.x, ev.z);
    } else if (ev.type === 'NET_HIT') {
      audio.playRimClank();
    } else if (ev.type === 'POINT_SCORED') {
      audio.playSpare();
      scene.triggerCheer();
    } else if (ev.type === 'GAME_WON') {
      audio.playStrike(1);
      scene.triggerCheer();
    }
  },
  winners: (s) => ({
    ids: s.slots.filter((slot) => slot.team === s.winnerTeam).map((slot) => slot.playerId),
    contenders: s.slots,
  }),
  record: {
    entries: (s) =>
      s.slots
        .filter((slot) => slot.team === s.winnerTeam)
        .map((slot) => ({ playerId: slot.playerId, value: s.longestRally })),
    format: (value) => `${value}-shot rally`,
  },
  hudKey: (s) =>
    sig(
      s.phase,
      s.lastCallout,
      s.winnerTeam,
      s.teamGames,
      s.teamPointLabels,
      s.pickAssignments.map((slot) => slot?.playerId),
      Object.entries(s.hoveredSlots).map(([id, slot]) => `${id}:${slot ?? ''}`),
    ),
};
