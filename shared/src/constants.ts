export const RULES_VERSION = '2.0.0';

export const MAX_PLAYERS = 16;

export const STARTING_LETTERS = [
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'k', 'l',
  'm', 'n', 'o', 'p', 'r', 's', 't', 'u', 'w'
] as const;

// Tier-1 trap endings (+12): rare endings that force hard starts
export const TRAP_TIER1_LETTERS = ['x', 'z', 'q', 'j'] as const;
// Tier-2 trap endings (+6): Y has an ~19:1 end/start bottleneck without over-rewarding common -y/-ly suffixes
export const TRAP_TIER2_LETTERS = ['y'] as const;
// Backwards-compatible alias for Tier-1 trap endings
export const TRICKY_BONUS_LETTERS = TRAP_TIER1_LETTERS;

// Tier-1 hard starts (+15): genuinely scarce starting pools (Y promoted alongside Q/X/Z/J)
export const HARD_START_TIER1_LETTERS = ['q', 'x', 'z', 'j', 'y'] as const;
// Tier-2 hard starts (+8)
export const HARD_START_TIER2_LETTERS = ['k', 'v', 'w'] as const;

export const RARE_LETTERS_HIGH = ['q', 'x', 'z', 'j'] as const;
export const RARE_LETTERS_MID = ['k', 'v', 'w', 'y'] as const;

export const MATCH_TIME_PRESETS_MINUTES = [0, 3, 5, 10, 15, 20] as const;

export const CURATED_COLORS = [
  '#105666', // Midnight Teal
  '#5D7A3A', // Moss Olive
  '#C66C5E', // Rosy Terracotta
  '#1B4D3E', // Deep Pine
  '#B86B52', // Burnt Sienna
  '#3B6E8C', // Steel Cerulean
  '#B68938', // Warm Ochre
  '#6D597A', // Antique Plum
  '#2E7D6B', // Jade Spruce
  '#9E4770', // Berry Rose
  '#4A5899', // Cobalt Ink
  '#8C5E3C', // Chestnut
  '#3D7A80', // Lagoon
  '#A65D57', // Rosewood
  '#5B7065', // Sage Slate
  '#7D4E57'  // Mulberry
] as const;

export const EMOJI_FAMILIES = [
  {
    id: 'wild',
    label: 'Wild',
    items: ['🦊', '🦉', '🦁', '🐺', '🐯', '🐼', '🐸', '🐙', '🦅', '🐉', '🦄', '🦚', '🦈', '🦋', '🐝', '🐢']
  },
  {
    id: 'games',
    label: 'Games',
    items: ['♟️', '🎲', '🎯', '🏆', '🃏', '🧩', '⚔️', '🛡️', '👑', '💎', '🔮', '🎭', '🎪', '🕹️', '🎳', '🪙']
  },
  {
    id: 'cosmic',
    label: 'Cosmic',
    items: ['🌙', '☀️', '⚡', '🔥', '❄️', '🌊', '🌪️', '🌋', '☄️', '🪐', '🌿', '🍀', '🌸', '🍄', '🌵', '🌈']
  },
  {
    id: 'craft',
    label: 'Craft',
    items: ['✒️', '📜', '📚', '🧭', '⏳', '🗝️', '🕯️', '🎩', '👓', '🧪', '🎨', '🎸', '🚀', '⚓', '🛸', '🤖']
  }
] as const;

export const EMOJI_AVATARS = EMOJI_FAMILIES.flatMap((f) => f.items);

export const ICON_FAMILIES = [
  {
    id: 'crests',
    label: 'Crests',
    items: [
      'icon:crown',
      'icon:shield',
      'icon:sword',
      'icon:flame',
      'icon:gem',
      'icon:sparkles',
      'icon:trophy',
      'icon:medal'
    ]
  },
  {
    id: 'nature',
    label: 'Nature',
    items: [
      'icon:moon',
      'icon:sun',
      'icon:zap',
      'icon:snowflake',
      'icon:droplet',
      'icon:wind',
      'icon:leaf',
      'icon:mountain'
    ]
  },
  {
    id: 'lexicon',
    label: 'Lexicon',
    items: [
      'icon:feather',
      'icon:book',
      'icon:scroll',
      'icon:compass',
      'icon:hourglass',
      'icon:key',
      'icon:lightbulb',
      'icon:wand'
    ]
  },
  {
    id: 'wild',
    label: 'Wild',
    items: [
      'icon:cat',
      'icon:bird',
      'icon:fish',
      'icon:bug',
      'icon:ghost',
      'icon:skull',
      'icon:rocket',
      'icon:anchor'
    ]
  }
] as const;

export const ICON_AVATARS = ICON_FAMILIES.flatMap((f) => f.items);

export const ALL_AVATARS = [...EMOJI_AVATARS, ...ICON_AVATARS] as const;

export const CARD_PATTERNS = [
  'none',
  'stripes',
  'dots',
  'grid',
  'waves',
  'chevrons'
] as const;

export const AVATAR_FRAMES = [
  'rounded',
  'circle',
  'hex',
  'ring',
  'stamp'
] as const;

export const PLAYER_TITLES = [
  'Wordsmith',
  'Speed Demon',
  'Verb Burner',
  'Trap Setter',
  'Lexicon Ace',
  'Chain Master',
  'Quiet Storm',
  'Night Owl',
  'Letter Thief',
  'Clutch Player'
] as const;

export const QUICK_REACTIONS = ['🔥', '👏', '😱', '💀', '⚡', '😂'] as const;

export const MAX_SPECTATORS = 24;
