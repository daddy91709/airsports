import { isRecord, isValidRoomCode, type MinigameId } from '@airsports/protocol';
import type { HostRoomSession } from './HostTransport.js';

export type PartyWins = Record<string, Partial<Record<MinigameId, number>>>;

/** The party as this browser tab last knew it, so a page reload resumes it. */
export interface PartySession {
  room: HostRoomSession;
  wins: PartyWins;
  /** The players had already left the lobby. */
  started: boolean;
  /** A match was being played; matches are not restored. */
  inMatch: boolean;
}

const STORAGE_KEY = 'airsports_party_v1';
/** Browsers may restore a tab's storage long after the party is over. */
const MAX_AGE_MS = 10 * 60_000;

export function savePartySession(session: PartySession): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...session, savedAt: Date.now() }));
  } catch {
    // Storage disabled: a reload starts a new party
  }
}

export function loadPartySession(): PartySession | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(saved) || typeof saved['savedAt'] !== 'number') return null;
    if (Date.now() - saved['savedAt'] > MAX_AGE_MS) return null;
    const { room, wins } = saved;
    if (!isRecord(room) || !isRecord(wins)) return null;
    if (typeof room['roomCode'] !== 'string' || !isValidRoomCode(room['roomCode'])) return null;
    if (typeof room['resumeToken'] !== 'string' || !Array.isArray(room['seats'])) return null;
    return saved as unknown as PartySession;
  } catch {
    return null;
  }
}
