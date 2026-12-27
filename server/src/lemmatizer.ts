import nlp from 'compromise';
import type { WordFamilyRoot, WordFormKind } from '@dict-game/shared';

// Common English irregular verbs and their forms mapped to their base root
// [base, past, participle, 3rd-person, gerund, ...extras]
const IRREGULAR_VERB_FAMILIES: string[][] = [
  ['be', 'was', 'were', 'been', 'being', 'am', 'is', 'are'],
  ['have', 'had', 'has', 'having'],
  ['do', 'did', 'done', 'does', 'doing'],
  ['take', 'took', 'taken', 'takes', 'taking'],
  ['go', 'went', 'gone', 'goes', 'going'],
  ['come', 'came', 'come', 'comes', 'coming'],
  ['see', 'saw', 'seen', 'sees', 'seeing'],
  ['run', 'ran', 'run', 'runs', 'running'],
  ['give', 'gave', 'given', 'gives', 'giving'],
  ['get', 'got', 'gotten', 'gets', 'getting'],
  ['make', 'made', 'made', 'makes', 'making'],
  ['know', 'knew', 'known', 'knows', 'knowing'],
  ['think', 'thought', 'thought', 'thinks', 'thinking'],
  ['say', 'said', 'said', 'says', 'saying'],
  ['tell', 'told', 'told', 'tells', 'telling'],
  ['find', 'found', 'found', 'finds', 'finding'],
  ['leave', 'left', 'left', 'leaves', 'leaving'],
  ['feel', 'felt', 'felt', 'feels', 'feeling'],
  ['bring', 'brought', 'brought', 'brings', 'bringing'],
  ['begin', 'began', 'begun', 'begins', 'beginning'],
  ['keep', 'kept', 'kept', 'keeps', 'keeping'],
  ['hold', 'held', 'held', 'holds', 'holding'],
  ['write', 'wrote', 'written', 'writes', 'writing'],
  ['stand', 'stood', 'stood', 'stands', 'standing'],
  ['hear', 'heard', 'heard', 'hears', 'hearing'],
  ['let', 'let', 'let', 'lets', 'letting'],
  ['mean', 'meant', 'meant', 'means', 'meaning'],
  ['set', 'set', 'set', 'sets', 'setting'],
  ['meet', 'met', 'met', 'meets', 'meeting'],
  ['pay', 'paid', 'paid', 'pays', 'paying'],
  ['sit', 'sat', 'sat', 'sits', 'sitting'],
  ['speak', 'spoke', 'spoken', 'speaks', 'speaking'],
  ['lie', 'lay', 'lain', 'lies', 'lying'],
  ['tie', 'tied', 'tied', 'ties', 'tying'],
  ['die', 'died', 'died', 'dies', 'dying'],
  ['lead', 'led', 'led', 'leads', 'leading'],
  ['read', 'read', 'read', 'reads', 'reading'],
  ['grow', 'grew', 'grown', 'grows', 'growing'],
  ['lose', 'lost', 'lost', 'loses', 'losing'],
  ['fall', 'fell', 'fallen', 'falls', 'falling'],
  ['send', 'sent', 'sent', 'sends', 'sending'],
  ['build', 'built', 'built', 'builds', 'building'],
  ['understand', 'understood', 'understood', 'understands', 'understanding'],
  ['undergo', 'underwent', 'undergone', 'undergoes', 'undergoing'],
  ['draw', 'drew', 'drawn', 'draws', 'drawing'],
  ['break', 'broke', 'broken', 'breaks', 'breaking'],
  ['spend', 'spent', 'spent', 'spends', 'spending'],
  ['cut', 'cut', 'cut', 'cuts', 'cutting'],
  ['rise', 'rose', 'risen', 'rises', 'rising'],
  ['arise', 'arose', 'arisen', 'arises', 'arising'],
  ['drive', 'drove', 'driven', 'drives', 'driving'],
  ['buy', 'bought', 'bought', 'buys', 'buying'],
  ['wear', 'wore', 'worn', 'wears', 'wearing'],
  ['choose', 'chose', 'chosen', 'chooses', 'choosing'],
  ['seek', 'sought', 'sought', 'seeks', 'seeking'],
  ['throw', 'threw', 'thrown', 'throws', 'throwing'],
  ['catch', 'caught', 'caught', 'catches', 'catching'],
  ['deal', 'dealt', 'dealt', 'deals', 'dealing'],
  ['win', 'won', 'won', 'wins', 'winning'],
  ['forget', 'forgot', 'forgotten', 'forgets', 'forgetting'],
  ['forgive', 'forgave', 'forgiven', 'forgives', 'forgiving'],
  ['forbid', 'forbade', 'forbidden', 'forbids', 'forbidding'],
  ['sell', 'sold', 'sold', 'sells', 'selling'],
  ['fight', 'fought', 'fought', 'fights', 'fighting'],
  ['bear', 'bore', 'borne', 'bears', 'bearing'],
  ['teach', 'taught', 'taught', 'teaches', 'teaching'],
  ['eat', 'ate', 'eaten', 'eats', 'eating'],
  ['sing', 'sang', 'sung', 'sings', 'singing'],
  ['swim', 'swam', 'swum', 'swims', 'swimming'],
  ['sleep', 'slept', 'slept', 'sleeps', 'sleeping'],
  ['fly', 'flew', 'flown', 'flies', 'flying'],
  ['ride', 'rode', 'ridden', 'rides', 'riding'],
  ['strike', 'struck', 'stricken', 'strikes', 'striking'],
  ['drink', 'drank', 'drunk', 'drinks', 'drinking'],
  ['hide', 'hid', 'hidden', 'hides', 'hiding'],
  ['shake', 'shook', 'shaken', 'shakes', 'shaking'],
  ['bite', 'bit', 'bitten', 'bites', 'biting'],
  ['blow', 'blew', 'blown', 'blows', 'blowing'],
  ['freeze', 'froze', 'frozen', 'freezes', 'freezing'],
  ['steal', 'stole', 'stolen', 'steals', 'stealing'],
  ['shine', 'shone', 'shone', 'shines', 'shining'],
  ['ring', 'rang', 'rung', 'rings', 'ringing'],
  ['wake', 'woke', 'woken', 'wakes', 'waking'],
  ['awake', 'awoke', 'awoken', 'awakes', 'awaking'],
  ['tear', 'tore', 'torn', 'tears', 'tearing'],
  ['swear', 'swore', 'sworn', 'swears', 'swearing'],
  ['shoot', 'shot', 'shot', 'shoots', 'shooting'],
  ['hang', 'hung', 'hung', 'hangs', 'hanging'],
  ['swing', 'swung', 'swung', 'swings', 'swinging'],
  ['dig', 'dug', 'dug', 'digs', 'digging'],
  ['spin', 'spun', 'spun', 'spins', 'spinning'],
  ['sink', 'sank', 'sunk', 'sinks', 'sinking'],
  ['spring', 'sprang', 'sprung', 'springs', 'springing'],
  ['shrink', 'shrank', 'shrunk', 'shrinks', 'shrinking'],
  ['stink', 'stank', 'stunk', 'stinks', 'stinking'],
  ['bleed', 'bled', 'bled', 'bleeds', 'bleeding'],
  ['feed', 'fed', 'fed', 'feeds', 'feeding'],
  ['sweep', 'swept', 'swept', 'sweeps', 'sweeping'],
  ['weep', 'wept', 'wept', 'weeps', 'weeping'],
  ['creep', 'crept', 'crept', 'creeps', 'creeping'],
  ['leap', 'leapt', 'leaped', 'leaps', 'leaping'],
  ['kneel', 'knelt', 'kneeled', 'kneels', 'kneeling'],
  ['bend', 'bent', 'bent', 'bends', 'bending'],
  ['lend', 'lent', 'lent', 'lends', 'lending'],
  ['bind', 'bound', 'bound', 'binds', 'binding'],
  ['wind', 'wound', 'wound', 'winds', 'winding'],
  ['grind', 'ground', 'ground', 'grinds', 'grinding'],
  ['stick', 'stuck', 'stuck', 'sticks', 'sticking'],
  ['sting', 'stung', 'stung', 'stings', 'stinging'],
  ['cling', 'clung', 'clung', 'clings', 'clinging'],
  ['fling', 'flung', 'flung', 'flings', 'flinging'],
  ['sling', 'slung', 'slung', 'slings', 'slinging'],
  ['wring', 'wrung', 'wrung', 'wrings', 'wringing'],
  ['split', 'split', 'split', 'splits', 'splitting'],
  ['spread', 'spread', 'spread', 'spreads', 'spreading'],
  ['burst', 'burst', 'burst', 'bursts', 'bursting'],
  ['hurt', 'hurt', 'hurt', 'hurts', 'hurting'],
  ['cost', 'cost', 'cost', 'costs', 'costing'],
  ['hit', 'hit', 'hit', 'hits', 'hitting'],
  ['fit', 'fit', 'fitted', 'fits', 'fitting'],
  ['shut', 'shut', 'shut', 'shuts', 'shutting'],
  ['put', 'put', 'put', 'puts', 'putting'],
  ['slit', 'slit', 'slit', 'slits', 'slitting'],
  ['spit', 'spat', 'spit', 'spits', 'spitting'],
  ['slide', 'slid', 'slid', 'slides', 'sliding'],
  ['stride', 'strode', 'stridden', 'strides', 'striding'],
  ['strive', 'strove', 'striven', 'strives', 'striving'],
  ['weave', 'wove', 'woven', 'weaves', 'weaving'],
  ['tread', 'trod', 'trodden', 'treads', 'treading'],
  ['beat', 'beat', 'beaten', 'beats', 'beating'],
  ['burn', 'burnt', 'burned', 'burns', 'burning'],
  ['dream', 'dreamt', 'dreamed', 'dreams', 'dreaming'],
  ['learn', 'learnt', 'learned', 'learns', 'learning'],
  ['smell', 'smelt', 'smelled', 'smells', 'smelling'],
  ['spell', 'spelt', 'spelled', 'spells', 'spelling'],
  ['spill', 'spilt', 'spilled', 'spills', 'spilling'],
  ['spoil', 'spoilt', 'spoiled', 'spoils', 'spoiling'],
  ['speed', 'sped', 'speeded', 'speeds', 'speeding'],
  ['withdraw', 'withdrew', 'withdrawn', 'withdraws', 'withdrawing'],
  ['withhold', 'withheld', 'withheld', 'withholds', 'withholding'],
  ['withstand', 'withstood', 'withstood', 'withstands', 'withstanding'],
  ['overcome', 'overcame', 'overcome', 'overcomes', 'overcoming'],
  ['broadcast', 'broadcast', 'broadcasted', 'broadcasts', 'broadcasting']
];

const IRREGULAR_NOUN_FAMILIES: string[][] = [
  ['child', 'children'],
  ['man', 'men'],
  ['woman', 'women'],
  ['foot', 'feet'],
  ['tooth', 'teeth'],
  ['goose', 'geese'],
  ['mouse', 'mice'],
  ['louse', 'lice'],
  ['ox', 'oxen'],
  ['person', 'people', 'persons'],
  ['die', 'dice'],
  ['penny', 'pence', 'pennies'],
  ['leaf', 'leaves'],
  ['knife', 'knives'],
  ['life', 'lives'],
  ['wife', 'wives'],
  ['wolf', 'wolves'],
  ['calf', 'calves'],
  ['half', 'halves'],
  ['loaf', 'loaves'],
  ['self', 'selves'],
  ['shelf', 'shelves'],
  ['thief', 'thieves'],
  ['elf', 'elves'],
  ['sheaf', 'sheaves'],
  ['scarf', 'scarves', 'scarfs'],
  ['hoof', 'hooves', 'hoofs'],
  ['wharf', 'wharves', 'wharfs'],
  ['dwarf', 'dwarves', 'dwarfs'],
  ['cactus', 'cacti', 'cactuses'],
  ['octopus', 'octopuses', 'octopi'],
  ['fungus', 'fungi', 'funguses'],
  ['focus', 'foci', 'focuses'],
  ['nucleus', 'nuclei'],
  ['radius', 'radii', 'radiuses'],
  ['syllabus', 'syllabi', 'syllabuses'],
  ['stimulus', 'stimuli'],
  ['alumnus', 'alumni'],
  ['alumna', 'alumnae'],
  ['analysis', 'analyses'],
  ['basis', 'bases'],
  ['crisis', 'crises'],
  ['diagnosis', 'diagnoses'],
  ['hypothesis', 'hypotheses'],
  ['oasis', 'oases'],
  ['parenthesis', 'parentheses'],
  ['synopsis', 'synopses'],
  ['synthesis', 'syntheses'],
  ['thesis', 'theses'],
  ['axis', 'axes'],
  ['phenomenon', 'phenomena'],
  ['criterion', 'criteria'],
  ['bacterium', 'bacteria'],
  ['curriculum', 'curricula', 'curriculums'],
  ['datum', 'data'],
  ['medium', 'media', 'mediums'],
  ['memorandum', 'memoranda', 'memorandums'],
  ['stratum', 'strata'],
  ['appendix', 'appendices', 'appendixes'],
  ['index', 'indices', 'indexes'],
  ['matrix', 'matrices', 'matrixes'],
  ['vertex', 'vertices', 'vertexes'],
  ['vortex', 'vortices', 'vortexes'],
  ['formula', 'formulae', 'formulas'],
  ['antenna', 'antennae', 'antennas'],
  ['vertebra', 'vertebrae'],
  ['potato', 'potatoes'],
  ['tomato', 'tomatoes'],
  ['hero', 'heroes'],
  ['echo', 'echoes'],
  ['veto', 'vetoes'],
  ['cargo', 'cargoes', 'cargos'],
  ['torpedo', 'torpedoes'],
  ['mosquito', 'mosquitoes', 'mosquitos'],
  ['volcano', 'volcanoes', 'volcanos'],
  ['zero', 'zeroes', 'zeros'],
  ['buffalo', 'buffaloes', 'buffalos'],
  ['tornado', 'tornadoes', 'tornados'],
  ['quiz', 'quizzes'],
  ['fez', 'fezzes'],
  ['bus', 'buses', 'busses']
];

const IRREGULAR_ADJ_FAMILIES: string[][] = [
  ['good', 'better', 'best'],
  ['well', 'better', 'best'],
  ['bad', 'worse', 'worst'],
  ['far', 'farther', 'farthest', 'further', 'furthest'],
  ['little', 'less', 'least'],
  ['many', 'more', 'most'],
  ['much', 'more', 'most'],
  ['old', 'older', 'oldest', 'elder', 'eldest']
];

// Words ending in -s that are singular/uncountable and must NOT be stemmed by stripping trailing -s
const INVARIANT_S_WORDS = new Set([
  'news', 'lens', 'chaos', 'atlas', 'bonus', 'campus', 'circus', 'citrus', 'focus', 'fungus',
  'genus', 'lotus', 'status', 'virus', 'cactus', 'octopus', 'walrus', 'iris', 'ibis', 'tennis',
  'pelvis', 'marquis', 'chassis', 'debris', 'corps', 'series', 'species', 'crossroads',
  'headquarters', 'means', 'innings', 'billiards', 'darts', 'measles', 'rickets', 'physics',
  'economics', 'mathematics', 'linguistics', 'athletics', 'politics', 'ethics', 'acoustics',
  'aerobics', 'calisthenics', 'gymnastics', 'electronics', 'optics', 'statistics', 'genetics',
  'his', 'has', 'was', 'its', 'this', 'yes', 'gas', 'bus', 'thus', 'plus', 'less'
]);

// Words ending in -ing that are strictly nouns/prepositions/adjectives rather than gerunds of an unrelated stem
const NON_GERUND_ING_WORDS = new Set([
  'morning', 'evening', 'ceiling', 'nothing', 'anything', 'something', 'everything',
  'sibling', 'pudding', 'sterling', 'darling', 'duckling', 'gosling', 'sapling',
  'seedling', 'yearling', 'foundling', 'earthling', 'hireling', 'underling', 'weakling',
  'during', 'spring', 'string', 'shilling', 'herring', 'awning', 'lightning', 'meaning'
]);

// Words ending in -ed that are not past-tense verbs of a shorter stem
const NON_VERB_ED_WORDS = new Set([
  'wicked', 'naked', 'sacred', 'hundred', 'kindred', 'hatred', 'beloved', 'ragged', 'rugged',
  'jagged', 'dogged', 'crooked', 'learned', 'wretched', 'blessed', 'cursed'
]);

const IRREGULAR_VERB_MAP = new Map<string, { root: string; allForms: Set<string> }>();
for (const family of IRREGULAR_VERB_FAMILIES) {
  const root = family[0];
  const allForms = new Set<string>(family.map((f) => f.toLowerCase()));
  for (const form of allForms) {
    IRREGULAR_VERB_MAP.set(form, { root, allForms });
  }
}

const IRREGULAR_NOUN_MAP = new Map<string, Array<{ root: string; allForms: Set<string> }>>();
for (const family of IRREGULAR_NOUN_FAMILIES) {
  const root = family[0];
  const allForms = new Set<string>(family.map((f) => f.toLowerCase()));
  for (const form of allForms) {
    const existing = IRREGULAR_NOUN_MAP.get(form) || [];
    existing.push({ root, allForms });
    IRREGULAR_NOUN_MAP.set(form, existing);
  }
}

const IRREGULAR_ADJ_MAP = new Map<string, { root: string; allForms: Set<string> }>();
for (const family of IRREGULAR_ADJ_FAMILIES) {
  const root = family[0];
  const allForms = new Set<string>(family.map((f) => f.toLowerCase()));
  for (const form of allForms) {
    IRREGULAR_ADJ_MAP.set(form, { root, allForms });
  }
}

export interface WordLookupOracle {
  isKnownWord: (word: string) => boolean;
  getWordNetPos?: (word: string) => Promise<Set<string>>;
}

export interface VerbAnalysis {
  isVerb: boolean;
  verbRoot?: string;
  allForms: string[];
}

export interface WordFamilyAnalysis {
  isVerb: boolean;
  verbRoot?: string;
  allVerbForms: string[];
  familyRoot?: string;
  formKind?: WordFormKind;
  allFamilyForms: string[];
  roots: WordFamilyRoot[];
}

function isVowel(ch: string): boolean {
  return ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u';
}

function endsWithDoubleConsonant(stem: string): boolean {
  if (stem.length < 2) return false;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  return last === prev && !isVowel(last);
}

function endsWithCVC(stem: string): boolean {
  if (stem.length < 3) return false;
  const c2 = stem[stem.length - 1];
  const v = stem[stem.length - 2];
  const c1 = stem[stem.length - 3];
  return !isVowel(c1) && isVowel(v) && !isVowel(c2) && !['w', 'x', 'y'].includes(c2);
}

function generateRegularVerbForms(root: string, isKnownWord: (w: string) => boolean): string[] {
  const forms = new Set<string>([root]);
  const candidates: string[] = [];

  // 3rd person singular / present
  if (/(s|x|z|ch|sh|o)$/.test(root)) {
    candidates.push(root + 'es');
  } else if (root.endsWith('y') && root.length > 2 && !isVowel(root[root.length - 2])) {
    candidates.push(root.slice(0, -1) + 'ies');
  } else {
    candidates.push(root + 's');
  }

  // Past / participle
  if (root.endsWith('e')) {
    candidates.push(root + 'd');
  } else if (root.endsWith('y') && root.length > 2 && !isVowel(root[root.length - 2])) {
    candidates.push(root.slice(0, -1) + 'ied');
  } else if (root.endsWith('c')) {
    candidates.push(root + 'ked');
  } else {
    candidates.push(root + 'ed');
    if (endsWithCVC(root)) {
      candidates.push(root + root[root.length - 1] + 'ed');
    }
  }

  // Gerund / present participle
  if (root.endsWith('ie')) {
    candidates.push(root.slice(0, -2) + 'ying');
  } else if (root.endsWith('e') && !root.endsWith('ee') && !root.endsWith('ye') && !root.endsWith('oe')) {
    candidates.push(root.slice(0, -1) + 'ing');
  } else if (root.endsWith('c')) {
    candidates.push(root + 'king');
  } else {
    candidates.push(root + 'ing');
    if (endsWithCVC(root)) {
      candidates.push(root + root[root.length - 1] + 'ing');
    }
  }

  for (const c of candidates) {
    if (isKnownWord(c)) {
      forms.add(c);
    }
  }

  return Array.from(forms);
}

function generateRegularPluralCandidates(singular: string): string[] {
  const candidates: string[] = [];
  if (/(s|ss|x|z|ch|sh)$/.test(singular)) {
    candidates.push(singular + 'es');
    if (singular.endsWith('z') || singular.endsWith('s')) {
      candidates.push(singular + singular[singular.length - 1] + 'es');
    }
  } else if (singular.endsWith('y') && singular.length > 2 && !isVowel(singular[singular.length - 2])) {
    candidates.push(singular.slice(0, -1) + 'ies');
  } else if (singular.endsWith('fe')) {
    candidates.push(singular.slice(0, -2) + 'ves');
  } else if (singular.endsWith('f') && !singular.endsWith('ff')) {
    candidates.push(singular.slice(0, -1) + 'ves');
  } else if (singular.endsWith('o')) {
    candidates.push(singular + 'es', singular + 's');
  } else if (singular.endsWith('man') && singular.length > 3) {
    candidates.push(singular.slice(0, -3) + 'men');
  }
  candidates.push(singular + 's');
  return candidates;
}

function getCandidateVerbBasesFromInflected(word: string): string[] {
  const candidates: string[] = [];
  if (word.endsWith('ed') && word.length > 3 && !NON_VERB_ED_WORDS.has(word)) {
    const stem = word.slice(0, -2);
    if (word.endsWith('ied') && word.length > 4) {
      candidates.push(word.slice(0, -3) + 'y');
    }
    if (word.endsWith('cked') && word.length > 5) {
      candidates.push(word.slice(0, -3)); // panicked -> panic
    }
    if (endsWithDoubleConsonant(stem) && stem.length >= 3) {
      candidates.push(stem.slice(0, -1)); // stopped -> stop
    }
    candidates.push(word.slice(0, -1)); // baked -> bake
    candidates.push(stem); // walked -> walk
  }

  if (word.endsWith('ing') && word.length > 4 && !NON_GERUND_ING_WORDS.has(word)) {
    const stem = word.slice(0, -3);
    if (word.endsWith('ying') && word.length > 4) {
      candidates.push(word.slice(0, -4) + 'ie'); // dying -> die
    }
    if (word.endsWith('cking') && word.length > 6) {
      candidates.push(word.slice(0, -4)); // panicking -> panic
    }
    if (endsWithDoubleConsonant(stem) && stem.length >= 3) {
      candidates.push(stem.slice(0, -1)); // stopping -> stop
    }
    candidates.push(stem + 'e'); // baking -> bake
    candidates.push(stem); // walking -> walk
  }

  if (word.endsWith('ies') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y');
  } else if (word.endsWith('es') && word.length > 3) {
    candidates.push(word.slice(0, -2));
    candidates.push(word.slice(0, -1));
  } else if (word.endsWith('s') && word.length > 3 && !INVARIANT_S_WORDS.has(word) && !word.endsWith('ss')) {
    candidates.push(word.slice(0, -1));
  }

  return Array.from(new Set(candidates));
}

function getCandidateNounSingulars(word: string): string[] {
  if (INVARIANT_S_WORDS.has(word)) return [];
  const candidates: string[] = [];

  if (word.endsWith('men') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'man');
  }
  if (word.endsWith('ies') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y');
  }
  if (word.endsWith('ves') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'f', word.slice(0, -3) + 'fe');
  }
  if (word.endsWith('es') && word.length > 3) {
    const withoutEs = word.slice(0, -2);
    if (/(s|x|z|ch|sh|o)$/.test(withoutEs)) {
      candidates.push(withoutEs);
    }
    if (word.endsWith('zzes') || word.endsWith('sses')) {
      candidates.push(word.slice(0, -3));
    }
  }
  if (word.endsWith('s') && word.length > 3 && !word.endsWith('ss')) {
    candidates.push(word.slice(0, -1));
  }

  return Array.from(new Set(candidates));
}

function getCandidateAdjBases(word: string): string[] {
  const candidates: string[] = [];
  if (word.endsWith('ier') && word.length > 4) {
    candidates.push(word.slice(0, -3) + 'y');
  } else if (word.endsWith('iest') && word.length > 5) {
    candidates.push(word.slice(0, -4) + 'y');
  }

  if (word.endsWith('er') && word.length > 3) {
    const stem = word.slice(0, -2);
    if (endsWithDoubleConsonant(stem) && stem.length >= 3) {
      candidates.push(stem.slice(0, -1)); // bigger -> big
    }
    candidates.push(word.slice(0, -1)); // nicer -> nice
    candidates.push(stem); // faster -> fast
  } else if (word.endsWith('est') && word.length > 4) {
    const stem = word.slice(0, -3);
    if (endsWithDoubleConsonant(stem) && stem.length >= 3) {
      candidates.push(stem.slice(0, -1)); // biggest -> big
    }
    candidates.push(word.slice(0, -2)); // nicest -> nice
    candidates.push(stem); // fastest -> fast
  }

  return Array.from(new Set(candidates));
}

function generateRegularAdjForms(base: string, isKnownWord: (w: string) => boolean): string[] {
  const forms = new Set<string>([base]);
  const candidates: string[] = [];

  if (base.endsWith('e')) {
    candidates.push(base + 'r', base + 'st');
  } else if (base.endsWith('y') && base.length > 2 && !isVowel(base[base.length - 2])) {
    candidates.push(base.slice(0, -1) + 'ier', base.slice(0, -1) + 'iest');
  } else {
    candidates.push(base + 'er', base + 'est');
    if (endsWithCVC(base)) {
      const doubled = base + base[base.length - 1];
      candidates.push(doubled + 'er', doubled + 'est');
    }
  }

  for (const c of candidates) {
    if (isKnownWord(c)) {
      const cDoc = nlp(c);
      if (cDoc.has('#Comparative') || cDoc.has('#Superlative')) {
        forms.add(c);
      }
    }
  }

  return Array.from(forms);
}

const defaultOracle: WordLookupOracle = {
  isKnownWord: () => true
};

export function analyzeVerb(rawWord: string, isKnownWord: (w: string) => boolean = () => true): VerbAnalysis {
  const word = rawWord.trim().toLowerCase();

  if (IRREGULAR_VERB_MAP.has(word)) {
    const entry = IRREGULAR_VERB_MAP.get(word)!;
    return {
      isVerb: true,
      verbRoot: entry.root,
      allForms: Array.from(entry.allForms)
    };
  }

  const doc = nlp(word);
  const isTaggedVerb = doc.has('#Verb');
  const infinitive = doc.verbs().toInfinitive().text().trim().toLowerCase();

  if (isTaggedVerb && infinitive) {
    if (IRREGULAR_VERB_MAP.has(infinitive)) {
      const entry = IRREGULAR_VERB_MAP.get(infinitive)!;
      return {
        isVerb: true,
        verbRoot: entry.root,
        allForms: Array.from(entry.allForms)
      };
    }

    const conjugated = doc.verbs().conjugate()[0] as Record<string, string> | undefined;
    const forms = new Set<string>([infinitive, word]);
    if (conjugated) {
      for (const key of ['Infinitive', 'PastTense', 'PresentTense', 'Gerund', 'Participle']) {
        const val = conjugated[key]?.toLowerCase().trim();
        if (val && /^[a-z]+$/.test(val) && isKnownWord(val)) {
          forms.add(val);
        }
      }
    }
    for (const f of generateRegularVerbForms(infinitive, isKnownWord)) {
      forms.add(f);
    }

    return {
      isVerb: true,
      verbRoot: infinitive,
      allForms: Array.from(forms)
    };
  }

  for (const cand of getCandidateVerbBasesFromInflected(word)) {
    if (!isKnownWord(cand)) continue;
    if (IRREGULAR_VERB_MAP.has(cand)) {
      const entry = IRREGULAR_VERB_MAP.get(cand)!;
      const forms = new Set<string>(entry.allForms);
      forms.add(word);
      return { isVerb: true, verbRoot: entry.root, allForms: Array.from(forms) };
    }
    if (nlp(cand).has('#Verb')) {
      const forms = new Set<string>(generateRegularVerbForms(cand, isKnownWord));
      forms.add(word);
      return { isVerb: true, verbRoot: cand, allForms: Array.from(forms) };
    }
  }

  return {
    isVerb: false,
    allForms: [word]
  };
}

export async function analyzeWordFamilies(
  rawWord: string,
  oracle: WordLookupOracle = defaultOracle
): Promise<WordFamilyAnalysis> {
  const word = rawWord.trim().toLowerCase();
  const roots: WordFamilyRoot[] = [];
  const seenRootKey = new Set<string>();

  const addFamily = (root: string, kind: WordFormKind, forms: Iterable<string>) => {
    const cleanRoot = root.trim().toLowerCase();
    if (!cleanRoot) return;
    const key = `${kind}:${cleanRoot}`;
    const validForms = Array.from(
      new Set(
        Array.from(forms)
          .map((f) => f.trim().toLowerCase())
          .filter((f) => /^[a-z]+$/.test(f) && (f === word || oracle.isKnownWord(f)))
      )
    );
    if (!validForms.includes(cleanRoot) && oracle.isKnownWord(cleanRoot)) {
      validForms.unshift(cleanRoot);
    }
    if (validForms.length === 0) return;

    if (seenRootKey.has(key)) {
      const existing = roots.find((r) => r.kind === kind && r.root === cleanRoot)!;
      existing.forms = Array.from(new Set([...existing.forms, ...validForms]));
      return;
    }

    seenRootKey.add(key);
    roots.push({ root: cleanRoot, kind, forms: validForms });
  };

  const wordPos = oracle.getWordNetPos ? await oracle.getWordNetPos(word) : new Set<string>();

  // 1. Verb family detection (irregular + compromise + WordNet-verified regular suffix stripping)
  let verbInfo = analyzeVerb(word, oracle.isKnownWord);
  if (!verbInfo.isVerb) {
    for (const cand of getCandidateVerbBasesFromInflected(word)) {
      if (!oracle.isKnownWord(cand)) continue;
      const candPos = oracle.getWordNetPos ? await oracle.getWordNetPos(cand) : new Set<string>();
      if (candPos.has('verb')) {
        const forms = generateRegularVerbForms(cand, oracle.isKnownWord);
        if (!forms.includes(word)) forms.push(word);
        verbInfo = { isVerb: true, verbRoot: cand, allForms: forms };
        break;
      }
    }
  } else if (wordPos.has('verb') && verbInfo.verbRoot === word) {
    const generated = generateRegularVerbForms(word, oracle.isKnownWord);
    verbInfo.allForms = Array.from(new Set([...verbInfo.allForms, ...generated]));
  }

  if (verbInfo.isVerb && verbInfo.verbRoot) {
    addFamily(verbInfo.verbRoot, 'verb', verbInfo.allForms);
  }

  // 2. Noun singular/plural family detection
  const irregularNounEntries = IRREGULAR_NOUN_MAP.get(word);
  if (irregularNounEntries) {
    for (const entry of irregularNounEntries) {
      addFamily(entry.root, 'noun', entry.allForms);
    }
  }

  const doc = nlp(word);
  const isNlpNoun = doc.has('#Noun');
  const isNlpPlural = doc.has('#Plural');
  const isUncountable = doc.has('#Uncountable');

  // 2a. Check if `word` is a plural of a singular noun
  if (!INVARIANT_S_WORDS.has(word) && !isUncountable) {
    const pluralCandidates = new Set<string>(getCandidateNounSingulars(word));
    if (isNlpPlural) {
      const nlpSing = doc.nouns().toSingular().text().trim().toLowerCase();
      if (nlpSing && nlpSing !== word && /^[a-z]+$/.test(nlpSing)) {
        pluralCandidates.add(nlpSing);
      }
    }

    for (const cand of pluralCandidates) {
      if (cand === word || cand.length < 2 || !oracle.isKnownWord(cand)) continue;
      const candPos = oracle.getWordNetPos ? await oracle.getWordNetPos(cand) : new Set<string>();
      const candDoc = nlp(cand);
      const candIsNounOrVerb =
        candPos.has('noun') || candPos.has('verb') || candDoc.has('#Noun') || candDoc.has('#Verb');
      // Avoid stripping -s from words whose candidate root isn't a real noun/verb (e.g. lens -> len)
      if (!candIsNounOrVerb) continue;
      // If the candidate is strictly adjective/adverb in WordNet (e.g., new -> news), skip
      if (candPos.size > 0 && !candPos.has('noun') && !candPos.has('verb')) continue;

      const forms = new Set<string>([cand, word]);
      for (const p of generateRegularPluralCandidates(cand)) {
        if (oracle.isKnownWord(p)) forms.add(p);
      }
      addFamily(cand, 'noun', forms);
    }
  }

  // 2b. Check if `word` is a singular noun that has valid plural forms
  if (!isNlpPlural && (wordPos.has('noun') || isNlpNoun)) {
    const forms = new Set<string>([word]);
    for (const p of generateRegularPluralCandidates(word)) {
      if (oracle.isKnownWord(p)) forms.add(p);
    }
    if (isNlpNoun) {
      const nlpPlur = doc.nouns().toPlural().text().trim().toLowerCase();
      if (nlpPlur && /^[a-z]+$/.test(nlpPlur) && oracle.isKnownWord(nlpPlur)) {
        forms.add(nlpPlur);
      }
    }
    if (forms.size > 1) {
      addFamily(word, 'noun', forms);
    }
  }

  // 3. Adjective / Adverb comparative & superlative family detection
  if (IRREGULAR_ADJ_MAP.has(word)) {
    const entry = IRREGULAR_ADJ_MAP.get(word)!;
    addFamily(entry.root, 'adjective', entry.allForms);
  }

  const isComparativeOrSuperlative = doc.has('#Comparative') || doc.has('#Superlative');
  if (isComparativeOrSuperlative) {
    for (const cand of getCandidateAdjBases(word)) {
      if (!oracle.isKnownWord(cand)) continue;
      const candPos = oracle.getWordNetPos ? await oracle.getWordNetPos(cand) : new Set<string>();
      const candDoc = nlp(cand);
      if (candPos.has('adjective') || candPos.has('adverb') || candDoc.has('#Adjective')) {
        const forms = new Set<string>([cand, word, ...generateRegularAdjForms(cand, oracle.isKnownWord)]);
        addFamily(cand, 'adjective', forms);
        break;
      }
    }
  } else if (wordPos.has('adjective') || doc.has('#Adjective')) {
    const forms = generateRegularAdjForms(word, oracle.isKnownWord);
    if (forms.length > 1) {
      addFamily(word, 'adjective', forms);
    }
  }

  const allFamilyForms = Array.from(
    new Set([word, ...roots.flatMap((r) => r.forms)])
  );
  const primaryNonVerb = roots.find((r) => r.kind !== 'verb');
  const primaryRoot = roots[0];

  return {
    isVerb: verbInfo.isVerb,
    verbRoot: verbInfo.verbRoot,
    allVerbForms: verbInfo.allForms,
    familyRoot: primaryRoot?.root || primaryNonVerb?.root,
    formKind: primaryRoot?.kind,
    allFamilyForms,
    roots
  };
}
