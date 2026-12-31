import type { CharacterId, ThemeColorId } from '@airsports/protocol';

/** A player as the host passes it to a sport. */
export interface SportPlayerConfig {
  playerId: string;
  name: string;
  characterId?: CharacterId;
  themeColor?: ThemeColorId;
}

/** A player in a match, with its look always decided. */
export type SportPlayer = Required<SportPlayerConfig>;

export type SportPlayerMetadata = Partial<Omit<SportPlayer, 'playerId'>>;

const DEFAULT_CHARS: readonly CharacterId[] = ['pizza', 'burger', 'nigiri', 'gyoza'];
const DEFAULT_COLORS: readonly ThemeColorId[] = ['sky', 'coral', 'emerald', 'amber'];
const PLACEHOLDER: SportPlayerConfig = { playerId: 'p1', name: 'Player 1' };

/** Drops everything a sport adds to a player, such as score or position. */
export function toSportPlayer({ playerId, name, characterId, themeColor }: SportPlayer): SportPlayer {
  return { playerId, name, characterId, themeColor };
}

/** Players of a match: at least one, at most `max`, each with a character and a colour. */
export function buildRoster(
  players: readonly SportPlayerConfig[] | undefined,
  { max, chars = DEFAULT_CHARS }: { max?: number; chars?: readonly CharacterId[] } = {},
): SportPlayer[] {
  return (players?.length ? players : [PLACEHOLDER]).slice(0, max).map((p, i) => ({
    playerId: p.playerId,
    name: p.name,
    characterId: p.characterId ?? chars[i % chars.length]!,
    themeColor: p.themeColor ?? DEFAULT_COLORS[i % DEFAULT_COLORS.length]!,
  }));
}

/** Fills the free places up to `botNames.length + 1` players with bots that look like nobody else. */
export function buildRosterWithBots(
  players: readonly SportPlayerConfig[] | undefined,
  bots: { idPrefix: string; names: readonly string[]; chars: readonly CharacterId[] },
): Array<SportPlayer & { isAi: boolean }> {
  const max = bots.names.length + 1;
  const roster = buildRoster(players, { max, chars: bots.chars }).map((p) => ({ ...p, isAi: false }));
  for (let i = 0; roster.length < max; i++) {
    roster.push({
      playerId: `${bots.idPrefix}${i + 1}`,
      name: bots.names[i]!,
      characterId: bots.chars.find((c) => !roster.some((p) => p.characterId === c)) ?? bots.chars[0]!,
      themeColor: DEFAULT_COLORS.find((c) => !roster.some((p) => p.themeColor === c)) ?? DEFAULT_COLORS[0]!,
      isAi: true,
    });
  }
  return roster;
}

/** Applies a new name or look to every entry of that player. */
export function applyPlayerMetadata(
  entries: Iterable<SportPlayer | null>,
  playerId: string,
  meta: SportPlayerMetadata,
): void {
  for (const entry of entries) {
    if (entry?.playerId !== playerId) continue;
    if (meta.name) entry.name = meta.name;
    if (meta.characterId) entry.characterId = meta.characterId;
    if (meta.themeColor) entry.themeColor = meta.themeColor;
  }
}
