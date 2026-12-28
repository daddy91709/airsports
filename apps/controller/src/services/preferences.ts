import {
  type CharacterId,
  type PingPongHandedness,
  type ThemeColorId,
  isValidCharacterId,
  isValidThemeColorId,
} from '@airsports/protocol';

export type InputMode = 'imu' | 'touch';

export interface UserPreferences {
  playerName: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
  inputMode: InputMode;
  handedness: PingPongHandedness;
}

export const USER_PREFS_STORAGE_KEY = 'airsports_user_prefs';

const LEGACY_KEYS = {
  playerName: 'airsports_player_name',
  characterId: 'airsports_character_id',
  themeColor: 'airsports_theme_color',
} as const;

export const DEFAULT_USER_PREFERENCES: Readonly<UserPreferences> = {
  playerName: '',
  characterId: 'pizza',
  themeColor: 'sky',
  inputMode: 'imu',
  handedness: 'right',
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Restricted/private mode
  }
  return null;
}

function isValidInputMode(value: unknown): value is InputMode {
  return value === 'imu' || value === 'touch';
}

function isValidHandedness(value: unknown): value is PingPongHandedness {
  return value === 'right' || value === 'left';
}

function sanitizeName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 16);
}

/**
 * Loads saved user preferences (`playerName`, `characterId`, `themeColor`, `inputMode`)
 * from `localStorage`. Automatically migrates legacy per-key entries if the structured
 * JSON key is not yet present.
 */
export function loadUserPreferences(storage: StorageLike | null = getDefaultStorage()): UserPreferences {
  const result: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
  if (!storage) return result;

  try {
    const raw = storage.getItem(USER_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      if (parsed && typeof parsed === 'object') {
        result.playerName = sanitizeName(parsed['playerName']);
        if (isValidCharacterId(parsed['characterId'])) {
          result.characterId = parsed['characterId'];
        }
        if (isValidThemeColorId(parsed['themeColor'])) {
          result.themeColor = parsed['themeColor'];
        }
        if (isValidInputMode(parsed['inputMode'])) {
          result.inputMode = parsed['inputMode'];
        }
        if (isValidHandedness(parsed['handedness'])) {
          result.handedness = parsed['handedness'];
        }
        return result;
      }
    }
  } catch {
    // Ignore malformed JSON and fall through to legacy migration
  }

  // Legacy key migration (preserves preferences from older builds)
  try {
    const legacyName = storage.getItem(LEGACY_KEYS.playerName);
    const legacyChar = storage.getItem(LEGACY_KEYS.characterId);
    const legacyColor = storage.getItem(LEGACY_KEYS.themeColor);
    if (legacyName !== null) {
      result.playerName = sanitizeName(legacyName);
    }
    if (isValidCharacterId(legacyChar)) {
      result.characterId = legacyChar;
    }
    if (isValidThemeColorId(legacyColor)) {
      result.themeColor = legacyColor;
    }
  } catch {
    // ignore storage errors
  }

  return result;
}

/**
 * Merges and persists partial user preferences into `airsports_user_prefs` in `localStorage`.
 */
export function saveUserPreferences(
  partial: Partial<UserPreferences>,
  storage: StorageLike | null = getDefaultStorage(),
): UserPreferences {
  const current = loadUserPreferences(storage);
  const next: UserPreferences = {
    playerName:
      partial.playerName !== undefined ? sanitizeName(partial.playerName) : current.playerName,
    characterId:
      partial.characterId !== undefined && isValidCharacterId(partial.characterId)
        ? partial.characterId
        : current.characterId,
    themeColor:
      partial.themeColor !== undefined && isValidThemeColorId(partial.themeColor)
        ? partial.themeColor
        : current.themeColor,
    inputMode:
      partial.inputMode !== undefined && isValidInputMode(partial.inputMode)
        ? partial.inputMode
        : current.inputMode,
    handedness:
      partial.handedness !== undefined && isValidHandedness(partial.handedness)
        ? partial.handedness
        : current.handedness,
  };

  if (storage) {
    try {
      storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota or restricted storage errors
    }
  }
  return next;
}
