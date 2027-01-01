import {
  type CharacterId,
  isRecord,
  type MinigameId,
  type PlayerSummary,
  type ThemeColorId,
} from '@airsports/protocol';
import { SPORTS } from './sports/index.js';
import type { RecordEntry } from './sports/types.js';

/** Best result ever reached on this TV in one sport. */
export interface SportRecord {
  value: number;
  /** Everyone who shares it, e.g. a tennis pair. */
  holder: string;
  characterId: CharacterId;
  themeColor: ThemeColorId;
}

export type SportRecords = Partial<Record<MinigameId, SportRecord>>;

const STORAGE_KEY = 'airsports_records_v1';

const isSportRecord = (value: unknown): value is SportRecord =>
  isRecord(value) &&
  typeof value['value'] === 'number' &&
  Number.isFinite(value['value']) &&
  typeof value['holder'] === 'string';

export function loadRecords(): SportRecords {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter(([sport, record]) => sport in SPORTS && isSportRecord(record)),
    );
  } catch {
    return {};
  }
}

export function saveRecords(records: SportRecords): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage disabled: records last until the page is closed
  }
}

/**
 * The record after a match, or `null` when nobody beat `current`. Only `players` can hold it, which
 * leaves out bots and phones that dropped, since the host plays their turns.
 */
export function newRecord(
  sport: MinigameId,
  entries: readonly RecordEntry[],
  players: readonly PlayerSummary[],
  current: SportRecord | undefined,
): SportRecord | null {
  const { lowerIsBetter = false } = SPORTS[sport].record;
  const beats = (a: number, b: number): boolean => (lowerIsBetter ? a < b : a > b);

  let best: number | null = current?.value ?? null;
  let holders: PlayerSummary[] = [];
  for (const { playerId, value } of entries) {
    const player = players.find((p) => p.playerId === playerId);
    if (!player || value === null || (!lowerIsBetter && value <= 0)) continue;
    if (best === null || beats(value, best)) {
      best = value;
      holders = [player];
    } else if (value === best && holders.length > 0) {
      holders.push(player);
    }
  }
  const [first] = holders;
  if (!first || best === null) return null;
  return {
    value: best,
    holder: holders.map((p) => p.name).join(' & '),
    characterId: first.characterId,
    themeColor: first.themeColor,
  };
}

export const formatRecord = (sport: MinigameId, { value }: SportRecord): string =>
  SPORTS[sport].record.format(value);
