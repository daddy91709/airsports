export const PROTOCOL_VERSION = 1 as const;

export const DEFAULT_PORTS = {
  host: 5173,
  controller: 5174,
  signaling: 8787,
} as const;

export const ROOM_CODE_LENGTH = 4;
/** Unambiguous uppercase alphanumeric set (excludes I, O, 0, 1). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const WEBRTC_FALLBACK_TIMEOUT_MS = 2500;
export const MAX_PLAYERS_PER_ROOM = 4;

/** Sent to a socket whose room or seat was taken over by a newer one of the same owner. Do not reconnect. */
export const WS_CLOSE_REPLACED = 4001;

export const DATA_CHANNELS = {
  imu: 'imu',
  ctrl: 'ctrl',
} as const;

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx] ?? 'A';
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (let i = 0; i < code.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(code[i] ?? '')) return false;
  }
  return true;
}
