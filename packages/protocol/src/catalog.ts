export type CharacterId =
  | 'pizza'
  | 'burger'
  | 'nigiri'
  | 'gyoza'
  | 'carrot'
  | 'hotdog'
  | 'broccoli'
  | 'onigiri'
  | 'fries'
  | 'soda'
  | 'bacon'
  | 'tomato'
  | 'toast'
  | 'strawberry';

export interface CharacterSpec {
  id: CharacterId;
  name: string;
  emoji: string;
}

export const CHARACTER_CATALOG: readonly CharacterSpec[] = [
  { id: 'pizza', name: 'Pizza', emoji: '🍕' },
  { id: 'burger', name: 'Burger', emoji: '🍔' },
  { id: 'nigiri', name: 'Nigiri', emoji: '🍣' },
  { id: 'gyoza', name: 'Gyoza', emoji: '🥟' },
  { id: 'carrot', name: 'Carrot', emoji: '🥕' },
  { id: 'hotdog', name: 'Hot Dog', emoji: '🌭' },
  { id: 'broccoli', name: 'Broccoli', emoji: '🥦' },
  { id: 'onigiri', name: 'Onigiri', emoji: '🍙' },
  { id: 'fries', name: 'Fries', emoji: '🍟' },
  { id: 'soda', name: 'Soda', emoji: '🥤' },
  { id: 'bacon', name: 'Bacon', emoji: '🥓' },
  { id: 'tomato', name: 'Tomato', emoji: '🍅' },
  { id: 'toast', name: 'Toast', emoji: '🥪' },
  { id: 'strawberry', name: 'Strawberry', emoji: '🍓' },
] as const;

export type ThemeColorId =
  | 'sky'
  | 'coral'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'tangerine'
  | 'mint'
  | 'magenta';

export interface ThemeColorSpec {
  id: ThemeColorId;
  name: string;
  hex: string;
  ballC0: string;
  ballC1: string;
  ballC2: string;
  swirl: string;
  accent: string;
}

export const THEME_COLOR_CATALOG: readonly ThemeColorSpec[] = [
  {
    id: 'sky',
    name: 'Sky',
    hex: '#38bdf8',
    ballC0: '#0284c7',
    ballC1: '#0369a1',
    ballC2: '#1d4ed8',
    swirl: 'rgba(125, 211, 252, 0.6)',
    accent: 'rgba(249, 115, 22, 0.8)',
  },
  {
    id: 'coral',
    name: 'Coral',
    hex: '#fb7185',
    ballC0: '#f43f5e',
    ballC1: '#e11d48',
    ballC2: '#be123c',
    swirl: 'rgba(253, 164, 175, 0.6)',
    accent: 'rgba(250, 204, 21, 0.85)',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    hex: '#34d399',
    ballC0: '#10b981',
    ballC1: '#059669',
    ballC2: '#047857',
    swirl: 'rgba(110, 231, 183, 0.6)',
    accent: 'rgba(56, 189, 248, 0.85)',
  },
  {
    id: 'amber',
    name: 'Amber',
    hex: '#fbbf24',
    ballC0: '#f59e0b',
    ballC1: '#d97706',
    ballC2: '#b45309',
    swirl: 'rgba(253, 230, 138, 0.6)',
    accent: 'rgba(56, 189, 248, 0.82)',
  },
  {
    id: 'violet',
    name: 'Violet',
    hex: '#a78bfa',
    ballC0: '#8b5cf6',
    ballC1: '#7c3aed',
    ballC2: '#5b21b6',
    swirl: 'rgba(221, 214, 254, 0.6)',
    accent: 'rgba(250, 204, 21, 0.82)',
  },
  {
    id: 'tangerine',
    name: 'Tangerine',
    hex: '#fb923c',
    ballC0: '#f97316',
    ballC1: '#ea580c',
    ballC2: '#c2410c',
    swirl: 'rgba(254, 215, 170, 0.6)',
    accent: 'rgba(254, 240, 138, 0.85)',
  },
  {
    id: 'mint',
    name: 'Mint',
    hex: '#2dd4bf',
    ballC0: '#14b8a6',
    ballC1: '#0d9488',
    ballC2: '#0f766e',
    swirl: 'rgba(153, 246, 228, 0.6)',
    accent: 'rgba(251, 113, 133, 0.82)',
  },
  {
    id: 'magenta',
    name: 'Magenta',
    hex: '#f472b6',
    ballC0: '#ec4899',
    ballC1: '#db2777',
    ballC2: '#be185d',
    swirl: 'rgba(251, 207, 232, 0.6)',
    accent: 'rgba(56, 189, 248, 0.82)',
  },
] as const;

export const DEFAULT_SLOT_THEME_COLORS: readonly ThemeColorId[] = [
  'sky',
  'coral',
  'emerald',
  'amber',
] as const;

const VALID_THEME_IDS: readonly string[] = [
  'sky', 'coral', 'emerald', 'amber', 'violet', 'tangerine', 'mint', 'magenta',
];

export function isValidCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && CHARACTER_CATALOG.some((c) => c.id === value);
}

export function isValidThemeColorId(value: unknown): value is ThemeColorId {
  return typeof value === 'string' && VALID_THEME_IDS.includes(value);
}

export function getCharacterById(id: string | undefined | null): CharacterSpec {
  return CHARACTER_CATALOG.find((c) => c.id === id) ?? CHARACTER_CATALOG[0]!;
}

export function getThemeColorById(id: string | undefined | null): ThemeColorSpec {
  return THEME_COLOR_CATALOG.find((c) => c.id === id) ?? THEME_COLOR_CATALOG[0]!;
}

export type MinigameId =
  | 'bowling'
  | 'chambara'
  | 'darts'
  | 'pingpong'
  | 'tennis'
  | 'airhockey'
  | 'clayshooting'
  | 'archery'
  | 'golf'
  | 'boxing'
  | 'frisbee'
  | 'baseball'
  | 'basketball'
  | 'curling'
  | 'shuffleboard'
  | 'cornhole'
  | 'dogfight'
  | 'chefflip'
  | 'rafting'
  | 'sumo'
  | 'jetski';

export interface MinigameSpec {
  id: MinigameId;
  name: string;
  emoji: string;
  playable: boolean;
  tagline: string;
  accentHex: string;
  bgFrom: string;
  bgTo: string;
  playersLabel: string;
}

export const HUB_CHANNELS_PER_PAGE = 8;

export const MINIGAME_CATALOG: readonly MinigameSpec[] = [
  {
    id: 'bowling',
    name: 'Bowling',
    emoji: '🎳',
    playable: true,
    tagline: 'Spin, curve & strike!',
    accentHex: '#38bdf8',
    bgFrom: '#0ea5e9',
    bgTo: '#1d4ed8',
    playersLabel: '1–4 Players',
  },
  {
    id: 'chambara',
    name: 'Chambara',
    emoji: '⚔️',
    playable: true,
    tagline: 'Slash, parry & ring-out!',
    accentHex: '#f43f5e',
    bgFrom: '#e11d48',
    bgTo: '#7f1d1d',
    playersLabel: '1–4 Players',
  },
  {
    id: 'darts',
    name: 'Darts',
    emoji: '🎯',
    playable: true,
    tagline: 'Precision wrist flicks',
    accentHex: '#fb7185',
    bgFrom: '#e11d48',
    bgTo: '#881337',
    playersLabel: '1–4 Players',
  },
  {
    id: 'pingpong',
    name: 'Ping Pong',
    emoji: '🏓',
    playable: true,
    tagline: 'Fast spin rallies',
    accentHex: '#fbbf24',
    bgFrom: '#f59e0b',
    bgTo: '#b45309',
    playersLabel: '1–4 Players',
  },
  {
    id: 'tennis',
    name: 'Tennis',
    emoji: '🎾',
    playable: true,
    tagline: '2v2 Doubles smash & volley!',
    accentHex: '#a3e635',
    bgFrom: '#65a30d',
    bgTo: '#166534',
    playersLabel: '1–4 Players (2v2)',
  },
  {
    id: 'airhockey',
    name: 'Air Hockey',
    emoji: '🏒',
    playable: true,
    tagline: 'Neon top-down puck duel',
    accentHex: '#22d3ee',
    bgFrom: '#0891b2',
    bgTo: '#1e1b4b',
    playersLabel: '1–4 Players',
  },
  {
    id: 'clayshooting',
    name: 'Clay Shooting',
    emoji: '🎯',
    playable: true,
    tagline: 'Track & shatter flying clays!',
    accentHex: '#f97316',
    bgFrom: '#ea580c',
    bgTo: '#7c2d12',
    playersLabel: '1–4 Players',
  },
  {
    id: 'archery',
    name: 'Archery',
    emoji: '🏹',
    playable: true,
    tagline: 'Draw, steady, bullseye',
    accentHex: '#34d399',
    bgFrom: '#10b981',
    bgTo: '#0f766e',
    playersLabel: '1–4 Players',
  },
  {
    id: 'golf',
    name: 'Mini-Golf',
    emoji: '⛳',
    playable: true,
    tagline: 'Sunny island putting',
    accentHex: '#4ade80',
    bgFrom: '#22c55e',
    bgTo: '#047857',
    playersLabel: '1–4 Players',
  },
  {
    id: 'boxing',
    name: 'Boxing',
    emoji: '🥊',
    playable: true,
    tagline: 'Rhythm jabs & hooks',
    accentHex: '#f87171',
    bgFrom: '#ef4444',
    bgTo: '#7f1d1d',
    playersLabel: '1–4 Players',
  },
  {
    id: 'frisbee',
    name: 'Frisbee',
    emoji: '🥏',
    playable: true,
    tagline: 'Beachside disc glide',
    accentHex: '#22d3ee',
    bgFrom: '#06b6d4',
    bgTo: '#0369a1',
    playersLabel: '1–4 Players',
  },
  {
    id: 'baseball',
    name: 'Baseball',
    emoji: '⚾',
    playable: true,
    tagline: 'Home run derby',
    accentHex: '#fb923c',
    bgFrom: '#f97316',
    bgTo: '#9a3412',
    playersLabel: '1–4 Players',
  },
  {
    id: 'basketball',
    name: 'Basketball',
    emoji: '🏀',
    playable: true,
    tagline: '3-point arc shootout',
    accentHex: '#f59e0b',
    bgFrom: '#ea580c',
    bgTo: '#7c2d12',
    playersLabel: '1–4 Players',
  },
  {
    id: 'curling',
    name: 'Curling',
    emoji: '🥌',
    playable: true,
    tagline: 'Slide & sweep the ice',
    accentHex: '#7dd3fc',
    bgFrom: '#0284c7',
    bgTo: '#1e3a8a',
    playersLabel: '1–4 Players',
  },
  {
    id: 'shuffleboard',
    name: 'Shuffleboard',
    emoji: '🪙',
    playable: true,
    tagline: 'Glide to the 10-zone',
    accentHex: '#c084fc',
    bgFrom: '#9333ea',
    bgTo: '#4c1d95',
    playersLabel: '1–4 Players',
  },
  {
    id: 'cornhole',
    name: 'Cornhole',
    emoji: '🫘',
    playable: true,
    tagline: 'Arc & sink the beanbag!',
    accentHex: '#fbbf24',
    bgFrom: '#d97706',
    bgTo: '#14532d',
    playersLabel: '1–4 Players',
  },
  {
    id: 'dogfight',
    name: 'Sky Dogfight',
    emoji: '✈️',
    playable: true,
    tagline: 'Pop rival tail balloons!',
    accentHex: '#38bdf8',
    bgFrom: '#0284c7',
    bgTo: '#1e3a8a',
    playersLabel: '1–4 Players',
  },
  {
    id: 'chefflip',
    name: 'Chef Flip',
    emoji: '🍳',
    playable: true,
    tagline: 'Flip, catch & serve fast!',
    accentHex: '#fb7185',
    bgFrom: '#f97316',
    bgTo: '#be123c',
    playersLabel: '1–4 Players',
  },
  {
    id: 'rafting',
    name: 'River Rafting',
    emoji: '🛶',
    playable: true,
    tagline: 'Paddle rapids & dodge rocks!',
    accentHex: '#2dd4bf',
    bgFrom: '#0d9488',
    bgTo: '#115e59',
    playersLabel: '1–4 Players',
  },
  {
    id: 'sumo',
    name: 'Bumper Sumo',
    emoji: '🤼',
    playable: true,
    tagline: 'Tilt, shove & ring-out rivals!',
    accentHex: '#fb923c',
    bgFrom: '#ea580c',
    bgTo: '#7c2d12',
    playersLabel: '1–4 Players',
  },
  {
    id: 'jetski',
    name: 'Jet Ski',
    emoji: '🚤',
    playable: true,
    tagline: 'Carve buoys & jump crests!',
    accentHex: '#38bdf8',
    bgFrom: '#0284c7',
    bgTo: '#0369a1',
    playersLabel: '1–4 Players',
  },
] as const;

export function isValidMinigameId(value: unknown): value is MinigameId {
  return typeof value === 'string' && MINIGAME_CATALOG.some((g) => g.id === value);
}

export function getMinigameById(id: string | undefined | null): MinigameSpec {
  return MINIGAME_CATALOG.find((g) => g.id === id) ?? MINIGAME_CATALOG[0]!;
}
