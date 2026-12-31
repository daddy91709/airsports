import { describe, expect, it } from 'vitest';
import {
  HUB_CHANNELS_PER_PAGE,
  MINIGAME_CATALOG,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  SequenceGuard,
  generateRoomCode,
  getMinigameById,
  isControllerCtrlMessage,
  isCtrlMessage,
  isImuAimPoseMessage,
  isPointerPoseMessage,
  isValidMinigameId,
  isValidRoomCode,
  normalizeRoomCode,
} from './index.js';

describe('@airsports/protocol', () => {
  it('generates valid 4-char unambiguous room codes', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      expect(isValidRoomCode(code)).toBe(true);
      for (const ch of code) {
        expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(true);
      }
    }
    expect(isValidRoomCode('0O1I')).toBe(false);
    expect(isValidRoomCode('AB')).toBe(false);
    expect(normalizeRoomCode(' a-b 23 ')).toBe('AB23');
  });

  it('drops out-of-order and duplicate IMU sequence numbers', () => {
    const guard = new SequenceGuard();
    expect(guard.accept(1)).toBe(true);
    expect(guard.accept(2)).toBe(true);
    expect(guard.accept(2)).toBe(false); // duplicate
    expect(guard.accept(1)).toBe(false); // stale
    expect(guard.accept(5)).toBe(true); // gap is OK
    expect(guard.accept(4)).toBe(false); // out-of-order
    expect(guard.accept(-1)).toBe(false); // invalid
    expect(guard.getStats()).toEqual({ lastSeq: 5, accepted: 3, dropped: 4 });
  });

  it('validates IMU and control messages', () => {
    expect(
      isImuAimPoseMessage({
        type: 'IMU_AIM_POSE',
        v: PROTOCOL_VERSION,
        seq: 10,
        t: 1000,
        phase: 'aiming',
        lateralOffset: 0,
        aimYaw: 0.1,
        pitch: 0,
        roll: 0,
        swingProgress: 0,
        spinHint: 0,
      }),
    ).toBe(true);
    expect(isImuAimPoseMessage({ type: 'IMU_AIM_POSE', seq: 'bad' })).toBe(false);

    expect(
      isCtrlMessage({
        type: 'HAPTIC',
        v: PROTOCOL_VERSION,
        pattern: 'strike',
      }),
    ).toBe(true);
    expect(isCtrlMessage({ type: 'UNKNOWN' })).toBe(false);
    expect(
      isCtrlMessage({
        type: 'HUB_HOST_START',
        v: PROTOCOL_VERSION,
        gameId: 'bowling',
      }),
    ).toBe(true);
    expect(
      isPointerPoseMessage({
        type: 'POINTER_POSE',
        v: PROTOCOL_VERSION,
        seq: 1,
        t: 100,
        x: 0.45,
        y: 0.52,
        tiltRad: 0.1,
        visible: true,
      }),
    ).toBe(true);
    expect(isPointerPoseMessage({ type: 'POINTER_POSE', x: 'bad' })).toBe(false);
  });

  it('rejects incomplete or absurd messages from phones', () => {
    const dart = (release: unknown) => isControllerCtrlMessage({ type: 'DART_RELEASE', release });
    expect(dart({ aimX: 0, aimY: 0.1, power: 0.7, stability: 1 })).toBe(true);
    expect(dart(undefined)).toBe(false);
    expect(dart({ aimX: 0, aimY: 0.1, power: 0.7 })).toBe(false);
    // NaN becomes null in JSON
    expect(dart({ aimX: null, aimY: 0.1, power: 0.7, stability: 1 })).toBe(false);
    expect(dart({ aimX: 0, aimY: 0.1, power: 1e9, stability: 1 })).toBe(false);

    const boxing = (action: unknown) => isControllerCtrlMessage({ type: 'BOXING_ACTION', action });
    expect(boxing({ kind: 'uppercut' })).toBe(true);
    expect(boxing({ kind: 'uppercut', power: 'max' })).toBe(false);
    expect(boxing({ kind: 'kick', power: 1 })).toBe(false);

    expect(isControllerCtrlMessage({ type: 'TENNIS_SELECT_SLOT', slotIndex: 4 })).toBe(false);
    expect(isControllerCtrlMessage({ type: 'HAPTIC', pattern: 'strike' })).toBe(false);
    expect(isControllerCtrlMessage({ type: 'toString' })).toBe(false);
    expect(isControllerCtrlMessage(null)).toBe(false);
  });

  it('rejects poses with a missing or non-finite value', () => {
    const pose = { type: 'IMU_AIM_POSE', seq: 1, t: 1, lateralOffset: 0, aimYaw: 0, pitch: 0, roll: 0, swingProgress: 0, spinHint: 0 };
    expect(isImuAimPoseMessage(pose)).toBe(true);
    expect(isImuAimPoseMessage({ ...pose, lateralOffset: null })).toBe(false);
    expect(isImuAimPoseMessage({ ...pose, aimY: NaN })).toBe(false);
    expect(isPointerPoseMessage({ type: 'POINTER_POSE', seq: 1, x: 0, y: 0 })).toBe(false);
  });

  it('exposes multi-page minigame catalog with Bowling playable', () => {
    expect(MINIGAME_CATALOG.length).toBeGreaterThan(HUB_CHANNELS_PER_PAGE);
    expect(isValidMinigameId('bowling')).toBe(true);
    expect(isValidMinigameId('unknown_game')).toBe(false);
    expect(getMinigameById('bowling').playable).toBe(true);
    expect(getMinigameById('darts').playable).toBe(true);
    expect(getMinigameById('golf').playable).toBe(true);
    expect(getMinigameById('archery').playable).toBe(true);
    expect(getMinigameById('basketball').playable).toBe(true);
    expect(getMinigameById('chambara').playable).toBe(true);
    expect(getMinigameById('baseball').playable).toBe(true);
    expect(getMinigameById('curling').playable).toBe(true);
    expect(getMinigameById('frisbee').playable).toBe(true);
    expect(getMinigameById('boxing').playable).toBe(true);
    expect(getMinigameById('pingpong').playable).toBe(true);
    expect(getMinigameById('shuffleboard').playable).toBe(true);
    expect(getMinigameById('tennis').playable).toBe(true);
    expect(getMinigameById('airhockey').playable).toBe(true);
    expect(getMinigameById('clayshooting').playable).toBe(true);
  });
});
