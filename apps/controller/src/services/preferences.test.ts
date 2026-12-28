import { describe, expect, it } from 'vitest';
import {
  DEFAULT_USER_PREFERENCES,
  USER_PREFS_STORAGE_KEY,
  loadUserPreferences,
  saveUserPreferences,
  type StorageLike,
} from './preferences.js';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k]! : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('controller user preferences persistence', () => {
  it('returns defaults when storage is empty or unavailable', () => {
    expect(loadUserPreferences(null)).toEqual(DEFAULT_USER_PREFERENCES);
    expect(loadUserPreferences(createMemoryStorage())).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it('saves partial updates cleanly under airsports_user_prefs without losing other fields', () => {
    const store = createMemoryStorage();
    saveUserPreferences({ playerName: '  Davide  ' }, store);
    saveUserPreferences({ characterId: 'gyoza', themeColor: 'emerald' }, store);
    saveUserPreferences({ inputMode: 'touch', handedness: 'left' }, store);

    expect(loadUserPreferences(store)).toEqual({
      playerName: 'Davide',
      characterId: 'gyoza',
      themeColor: 'emerald',
      inputMode: 'touch',
      handedness: 'left',
    });
    expect(store.data[USER_PREFS_STORAGE_KEY]).toBeTruthy();
  });

  it('migrates legacy individual preference keys cleanly', () => {
    const store = createMemoryStorage({
      airsports_player_name: 'Sofia',
      airsports_character_id: 'nigiri',
      airsports_theme_color: 'violet',
    });
    expect(loadUserPreferences(store)).toEqual({
      playerName: 'Sofia',
      characterId: 'nigiri',
      themeColor: 'violet',
      inputMode: 'imu',
      handedness: 'right',
    });
  });

  it('ignores malformed JSON and invalid enum values gracefully', () => {
    const corrupt = createMemoryStorage({
      [USER_PREFS_STORAGE_KEY]: '{not valid json',
    });
    expect(loadUserPreferences(corrupt)).toEqual(DEFAULT_USER_PREFERENCES);

    const badValues = createMemoryStorage({
      [USER_PREFS_STORAGE_KEY]: JSON.stringify({
        playerName: 'A'.repeat(40),
        characterId: 'unicorn',
        themeColor: 'invisible',
        inputMode: 'telepathy',
        handedness: 'ambidextrous',
      }),
    });
    expect(loadUserPreferences(badValues)).toEqual({
      playerName: 'A'.repeat(16),
      characterId: 'pizza',
      themeColor: 'sky',
      inputMode: 'imu',
      handedness: 'right',
    });
  });
});
