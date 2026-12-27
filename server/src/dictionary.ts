import { createRequire } from 'module';
import wordnet from 'wordnet';
import type { WordVerificationResult } from '@dict-game/shared';
import { analyzeWordFamilies } from './lemmatizer.js';

const require = createRequire(import.meta.url);
const wordsArray: string[] = require('an-array-of-english-words');

// Curated modern English terms & common inflections missing from older Scrabble-based wordlists
const MODERN_ENGLISH_WORDS = [
  'selfie', 'selfies',
  'emoji', 'emojis',
  'wifi',
  'cryptocurrency', 'cryptocurrencies',
  'blockchain', 'blockchains',
  'hashtag', 'hashtags',
  'malware', 'ransomware', 'spyware',
  'deepfake', 'deepfakes',
  'chatbot', 'chatbots',
  'telehealth', 'telemedicine',
  'upcycle', 'upcycled', 'upcycles', 'upcycling',
  'crowdfund', 'crowdfunded', 'crowdfunds', 'crowdfunding',
  'staycation', 'staycations',
  'unfriend', 'unfriended', 'unfriends', 'unfriending',
  'photobomb', 'photobombed', 'photobombs', 'photobombing',
  'webinar', 'webinars',
  'vlog', 'vlogs', 'vlogged', 'vlogging', 'vlogger', 'vloggers',
  'esports',
  'cosplay', 'cosplayed', 'cosplays', 'cosplaying', 'cosplayer', 'cosplayers',
  'parkour',
  'speedrun', 'speedruns', 'speedrunning', 'speedrunner', 'speedrunners',
  'matcha', 'kombucha', 'sriracha', 'quinoa', 'tiramisu',
  'mindfulness',
  'cybersecurity',
  'biometrics',
  'neurodivergent', 'neurodiversity',
  'smartwatch', 'smartwatches',
  'earbud', 'earbuds',
  'livestream', 'livestreams', 'livestreamed', 'livestreaming',
  'microblog', 'microblogs', 'microblogging',
  'bingeable',
  'doomscroll', 'doomscrolling', 'doomscrolled',
  'geocache', 'geocaching',
  'locavore', 'locavores',
  'cryptography',
  'microservices',
  'metadata'
];

const wordSet = new Set<string>();
for (const w of wordsArray) {
  const clean = w.toLowerCase().trim();
  if (/^[a-z]+$/.test(clean)) {
    wordSet.add(clean);
  }
}
for (const w of MODERN_ENGLISH_WORDS) {
  wordSet.add(w.toLowerCase().trim());
}

let wordnetReady = false;
wordnet
  .init()
  .then(async () => {
    wordnetReady = true;
    try {
      const wnWords = await wordnet.list();
      let added = 0;
      for (const entry of wnWords) {
        const clean = entry.toLowerCase().trim();
        if (/^[a-z]{2,}$/.test(clean) && !wordSet.has(clean)) {
          wordSet.add(clean);
          added++;
        }
      }
      console.log(`✅ WordNet initialized successfully (${wordSet.size.toLocaleString()} total lexicon entries, +${added} from WordNet).`);
    } catch {
      console.log('✅ WordNet initialized successfully.');
    }
  })
  .catch((err: any) => {
    console.error('⚠️ WordNet init failed, running with wordlist fallback:', err);
  });

interface CachedWordNetEntry {
  definition?: string;
  partOfSpeech?: string;
  posSet: Set<string>;
}

const wordnetCache = new Map<string, CachedWordNetEntry>();

export function getDictionarySize(): number {
  return wordSet.size;
}

export function isWordNetReady(): boolean {
  return wordnetReady;
}

export function isKnownDictionaryWord(word: string): boolean {
  if (!word) return false;
  const clean = word.toLowerCase().trim();
  return /^[a-z]+$/.test(clean) && wordSet.has(clean);
}

export function isValidWord(word: string, minLength: number = 3): boolean {
  if (!word) return false;
  const clean = word.toLowerCase().trim();
  if (clean.length < minLength) return false;
  if (!/^[a-z]+$/.test(clean)) return false;
  return wordSet.has(clean);
}

async function lookupRawWordNet(word: string): Promise<CachedWordNetEntry> {
  const clean = word.toLowerCase().trim();
  if (wordnetCache.has(clean)) {
    return wordnetCache.get(clean)!;
  }

  if (!wordnetReady) {
    return { posSet: new Set() };
  }

  try {
    const results = await wordnet.lookup(clean);
    if (results && results.length > 0) {
      const posSet = new Set<string>();
      for (const r of results) {
        const t = r.meta?.synsetType;
        if (t) {
          posSet.add(t === 'adjective satellite' ? 'adjective' : t);
        }
      }
      const first = results[0];
      const entry: CachedWordNetEntry = {
        definition: first.glossary,
        partOfSpeech: first.meta?.synsetType === 'adjective satellite' ? 'adjective' : first.meta?.synsetType,
        posSet
      };
      wordnetCache.set(clean, entry);
      return entry;
    }
  } catch {
    // WordNet rejects with error when word isn't found
  }

  const empty: CachedWordNetEntry = { posSet: new Set() };
  wordnetCache.set(clean, empty);
  return empty;
}

export async function getWordNetPos(word: string): Promise<Set<string>> {
  const entry = await lookupRawWordNet(word);
  return entry.posSet;
}

export async function lookupDefinition(
  word: string,
  fallbackRoots: string[] = []
): Promise<{ definition?: string; partOfSpeech?: string }> {
  const direct = await lookupRawWordNet(word);
  if (direct.definition) {
    return { definition: direct.definition, partOfSpeech: direct.partOfSpeech };
  }

  for (const root of fallbackRoots) {
    if (!root || root === word) continue;
    const rootEntry = await lookupRawWordNet(root);
    if (rootEntry.definition) {
      return { definition: rootEntry.definition, partOfSpeech: rootEntry.partOfSpeech };
    }
  }

  return {};
}

export async function verifyWord(rawWord: string, minLength: number = 3): Promise<WordVerificationResult> {
  const word = rawWord.toLowerCase().trim();
  const valid = isValidWord(word, minLength);

  if (!valid) {
    return {
      isValid: false,
      word,
      isVerb: false,
      allVerbForms: [],
      allFamilyForms: []
    };
  }

  const familyInfo = await analyzeWordFamilies(word, {
    isKnownWord: isKnownDictionaryWord,
    getWordNetPos
  });

  const fallbackRoots = Array.from(
    new Set([
      ...(familyInfo.verbRoot ? [familyInfo.verbRoot] : []),
      ...familyInfo.roots.map((r) => r.root)
    ])
  );

  const defInfo = await lookupDefinition(word, fallbackRoots);

  return {
    isValid: true,
    word,
    definition: defInfo.definition,
    partOfSpeech:
      defInfo.partOfSpeech ||
      (familyInfo.isVerb ? 'verb' : familyInfo.formKind === 'noun' ? 'noun' : familyInfo.formKind),
    isVerb: familyInfo.isVerb,
    verbRoot: familyInfo.verbRoot,
    allVerbForms: familyInfo.allVerbForms,
    familyRoot: familyInfo.familyRoot,
    formKind: familyInfo.formKind,
    allFamilyForms: familyInfo.allFamilyForms,
    roots: familyInfo.roots
  };
}
