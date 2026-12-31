import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import {
  makeFamilyKey,
  type WordFamilyRoot,
  type WordFormKind,
  type WordVerificationResult
} from '@dict-game/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const LEXICON_FLAGS = {
  IN_BASE: 1 << 0,
  IN_WORDNET: 1 << 1,
  IN_MODERN: 1 << 2,
  CAP_ONLY: 1 << 3,
  HAS_DEF: 1 << 4,
  OFFENSIVE: 1 << 5,
  ABBREV_2: 1 << 6,
  BOT_SPEAKABLE: 1 << 7
} as const;

const KIND_BY_CODE: readonly WordFormKind[] = ['verb', 'noun', 'adjective'];
const POS_BY_CODE: readonly string[] = ['noun', 'verb', 'adjective', 'adverb'];

export interface FrozenLexiconStats {
  totalWords: number;
  totalFamilies: number;
  botSpeakableWords: number;
  wordsWithDefinitions: number;
  directDefinitions: number;
  capitalizedOnlyWords: number;
  offensiveFlaggedWords: number;
  removedPureRomanNumerals: number;
}

interface RawFrozenLexicon {
  schemaVersion: number;
  lexiconVersion: string;
  stats: FrozenLexiconStats;
  words: string[];
  flags: number[];
  tagsense: number[];
  topics: number[];
  wordFamilies: number[][];
  families: Array<[string, number, number[]]>;
  definitions: Record<string, [number, string]>;
}

interface LoadedLexicon {
  lexiconVersion: string;
  stats: FrozenLexiconStats;
  words: string[];
  wordToIndex: Map<string, number>;
  flags: Uint8Array;
  tagsense: Uint16Array;
  topics: Int8Array;
  wordFamilies: number[][];
  families: Array<[string, number, number[]]>;
  familyKeyById: string[];
  definitions: Map<number, { pos: string; gloss: string }>;
  startsByLetter: Map<string, Int32Array>;
  endsByLetter: Map<string, Int32Array>;
}

function resolveLexiconPath(): string {
  const candidates = [
    process.env.LEXICON_PATH,
    path.resolve(__dirname, '../data/lexicon.json.gz'),
    path.resolve(__dirname, '../../server/data/lexicon.json.gz')
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `Frozen lexicon artifact not found (checked: ${candidates.join(', ')}). Run "pnpm run build:lexicon" first.`
  );
}

function loadFrozenLexicon(): LoadedLexicon {
  const t0 = Date.now();
  const lexiconPath = resolveLexiconPath();
  const gzBuf = fs.readFileSync(lexiconPath);
  const raw: RawFrozenLexicon = JSON.parse(zlib.gunzipSync(gzBuf).toString('utf8'));

  const n = raw.words.length;
  const wordToIndex = new Map<string, number>();
  const startBuckets = new Map<string, number[]>();
  const endBuckets = new Map<string, number[]>();
  for (let c = 97; c <= 122; c++) {
    const ch = String.fromCharCode(c);
    startBuckets.set(ch, []);
    endBuckets.set(ch, []);
  }

  for (let i = 0; i < n; i++) {
    const w = raw.words[i];
    wordToIndex.set(w, i);
    startBuckets.get(w.charAt(0))?.push(i);
    endBuckets.get(w.charAt(w.length - 1))?.push(i);
  }

  const startsByLetter = new Map<string, Int32Array>();
  const endsByLetter = new Map<string, Int32Array>();
  for (const [ch, list] of startBuckets.entries()) {
    startsByLetter.set(ch, Int32Array.from(list));
  }
  for (const [ch, list] of endBuckets.entries()) {
    endsByLetter.set(ch, Int32Array.from(list));
  }

  const flags = Uint8Array.from(raw.flags);
  const tagsense = Uint16Array.from(raw.tagsense);
  const topics = Int8Array.from(raw.topics);

  const familyKeyById = raw.families.map(([root, kindCode]) =>
    makeFamilyKey(KIND_BY_CODE[kindCode] || 'family', root)
  );

  const definitions = new Map<number, { pos: string; gloss: string }>();
  for (const [idxStr, tuple] of Object.entries(raw.definitions)) {
    const idx = Number(idxStr);
    if (Number.isInteger(idx) && Array.isArray(tuple)) {
      definitions.set(idx, {
        pos: POS_BY_CODE[tuple[0]] || 'noun',
        gloss: tuple[1]
      });
    }
  }

  const elapsed = Date.now() - t0;
  console.log(
    `Loaded frozen lexicon ${raw.lexiconVersion} (${n.toLocaleString()} words, ${raw.families.length.toLocaleString()} families) in ${elapsed}ms.`
  );

  return {
    lexiconVersion: raw.lexiconVersion,
    stats: raw.stats,
    words: raw.words,
    wordToIndex,
    flags,
    tagsense,
    topics,
    wordFamilies: raw.wordFamilies,
    families: raw.families,
    familyKeyById,
    definitions,
    startsByLetter,
    endsByLetter
  };
}

const lexicon = loadFrozenLexicon();

export function getLexiconVersion(): string {
  return lexicon.lexiconVersion;
}

export function getLexiconStats(): FrozenLexiconStats {
  return lexicon.stats;
}

export function getDictionarySize(): number {
  return lexicon.words.length;
}

export function isWordNetReady(): boolean {
  return true;
}

export function isKnownDictionaryWord(word: string): boolean {
  if (!word) return false;
  const clean = word.toLowerCase().trim();
  return /^[a-z]+$/.test(clean) && lexicon.wordToIndex.has(clean);
}

export function isValidWord(word: string, minLength: number = 3): boolean {
  if (!word) return false;
  const clean = word.toLowerCase().trim();
  if (clean.length < minLength) return false;
  if (!/^[a-z]+$/.test(clean)) return false;
  return lexicon.wordToIndex.has(clean);
}

function lookupDefinitionForIndex(wordIdx: number): { definition?: string; partOfSpeech?: string } {
  const direct = lexicon.definitions.get(wordIdx);
  if (direct) {
    return { definition: direct.gloss, partOfSpeech: direct.pos };
  }
  const fIds = lexicon.wordFamilies[wordIdx];
  for (let i = 0; i < fIds.length; i++) {
    const rootWord = lexicon.families[fIds[i]][0];
    const rootIdx = lexicon.wordToIndex.get(rootWord);
    if (rootIdx !== undefined) {
      const rootDef = lexicon.definitions.get(rootIdx);
      if (rootDef) {
        return { definition: rootDef.gloss, partOfSpeech: rootDef.pos };
      }
    }
  }
  return {};
}

export function verifyWordSync(rawWord: string, minLength: number = 3): WordVerificationResult {
  const word = rawWord.toLowerCase().trim();
  if (!word || word.length < minLength || !/^[a-z]+$/.test(word)) {
    return {
      isValid: false,
      word,
      isVerb: false,
      allVerbForms: [],
      allFamilyForms: [],
      lexiconVersion: lexicon.lexiconVersion
    };
  }

  const wordIdx = lexicon.wordToIndex.get(word);
  if (wordIdx === undefined) {
    return {
      isValid: false,
      word,
      isVerb: false,
      allVerbForms: [],
      allFamilyForms: [],
      lexiconVersion: lexicon.lexiconVersion
    };
  }

  const familyIds = lexicon.wordFamilies[wordIdx];
  const roots: WordFamilyRoot[] = [];
  const verbFormsSet = new Set<string>();
  const allFamilyFormsSet = new Set<string>([word]);
  let isVerb = false;
  let verbRoot: string | undefined;

  for (let i = 0; i < familyIds.length; i++) {
    const fId = familyIds[i];
    const [root, kindCode, formIndices] = lexicon.families[fId];
    const kind = KIND_BY_CODE[kindCode] || 'family';
    const forms = formIndices.map((idx) => lexicon.words[idx]);
    roots.push({
      root,
      kind,
      forms,
      familyId: fId,
      key: lexicon.familyKeyById[fId]
    });

    for (const f of forms) allFamilyFormsSet.add(f);
    if (kind === 'verb') {
      isVerb = true;
      if (!verbRoot) verbRoot = root;
      for (const f of forms) verbFormsSet.add(f);
    }
  }

  const defInfo = lookupDefinitionForIndex(wordIdx);
  const primaryRoot = roots[0];
  const wordFlags = lexicon.flags[wordIdx];
  const topicRaw = lexicon.topics[wordIdx];

  return {
    isValid: true,
    word,
    definition: defInfo.definition,
    partOfSpeech:
      defInfo.partOfSpeech ||
      (isVerb ? 'verb' : primaryRoot?.kind === 'noun' ? 'noun' : primaryRoot?.kind),
    isVerb,
    verbRoot,
    allVerbForms: isVerb ? Array.from(verbFormsSet) : [word],
    familyRoot: primaryRoot?.root,
    formKind: primaryRoot?.kind,
    allFamilyForms: Array.from(allFamilyFormsSet),
    roots,
    familyIds: familyIds.slice(),
    tagsenseCount: lexicon.tagsense[wordIdx],
    wordnetTopic: topicRaw >= 0 ? topicRaw : undefined,
    botSpeakable: Boolean(wordFlags & LEXICON_FLAGS.BOT_SPEAKABLE),
    lexiconVersion: lexicon.lexiconVersion
  };
}

export async function verifyWord(rawWord: string, minLength: number = 3): Promise<WordVerificationResult> {
  return verifyWordSync(rawWord, minLength);
}

/**
 * Counts remaining unburned starting words (both legal and bot-speakable) for a letter,
 * respecting exact (lemma, POS) burned family keys. Fast synchronous scan over one bucket.
 */
export function countRemainingStarts(
  letter: string,
  minLength: number,
  burnedWords: Record<string, unknown>,
  burnedFamilyKeys?: Record<string, unknown>
): { legal: number; speakable: number } {
  const ch = letter.trim().toLowerCase();
  const bucket = lexicon.startsByLetter.get(ch);
  if (!bucket) return { legal: 0, speakable: 0 };

  let legal = 0;
  let speakable = 0;

  for (let i = 0; i < bucket.length; i++) {
    const idx = bucket[i];
    const w = lexicon.words[idx];
    if (w.length < minLength) continue;
    if (Object.hasOwn(burnedWords, w)) continue;

    if (burnedFamilyKeys) {
      const fIds = lexicon.wordFamilies[idx];
      let blocked = false;
      for (let j = 0; j < fIds.length; j++) {
        if (Object.hasOwn(burnedFamilyKeys, lexicon.familyKeyById[fIds[j]])) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
    }

    legal++;
    if (lexicon.flags[idx] & LEXICON_FLAGS.BOT_SPEAKABLE) {
      speakable++;
    }
  }

  return { legal, speakable };
}

export function getWordsStartingWith(letter: string, minLength: number = 3): number[] {
  const bucket = lexicon.startsByLetter.get(letter.toLowerCase());
  if (!bucket) return [];
  const res: number[] = [];
  for (let i = 0; i < bucket.length; i++) {
    const idx = bucket[i];
    if (lexicon.words[idx].length >= minLength) res.push(idx);
  }
  return res;
}

export function getWordByIndex(idx: number): string | undefined {
  return lexicon.words[idx];
}

export function getWordFamilyIdsByIndex(idx: number): number[] {
  return lexicon.wordFamilies[idx] || [];
}

export function getWordFlagsByIndex(idx: number): number {
  return lexicon.flags[idx] || 0;
}

export function getLetterSupplySummary(minLength: number = 3): Array<{
  letter: string;
  legalStarts: number;
  legalEnds: number;
  speakableStarts: number;
  speakableEnds: number;
  coreStarts: number;
  distinctStartFamilies: number;
}> {
  const rows = [];
  for (let c = 97; c <= 122; c++) {
    const ch = String.fromCharCode(c);
    const starts = lexicon.startsByLetter.get(ch) || new Int32Array(0);
    const ends = lexicon.endsByLetter.get(ch) || new Int32Array(0);

    let legalStarts = 0;
    let speakableStarts = 0;
    let coreStarts = 0;
    const famSet = new Set<number>();
    let singletonStarts = 0;

    for (let i = 0; i < starts.length; i++) {
      const idx = starts[i];
      if (lexicon.words[idx].length < minLength) continue;
      legalStarts++;
      if (lexicon.flags[idx] & LEXICON_FLAGS.BOT_SPEAKABLE) speakableStarts++;
      if (lexicon.tagsense[idx] > 0) coreStarts++;
      const fIds = lexicon.wordFamilies[idx];
      if (fIds.length === 0) singletonStarts++;
      else {
        for (let j = 0; j < fIds.length; j++) famSet.add(fIds[j]);
      }
    }

    let legalEnds = 0;
    let speakableEnds = 0;
    for (let i = 0; i < ends.length; i++) {
      const idx = ends[i];
      if (lexicon.words[idx].length < minLength) continue;
      legalEnds++;
      if (lexicon.flags[idx] & LEXICON_FLAGS.BOT_SPEAKABLE) speakableEnds++;
    }

    rows.push({
      letter: ch,
      legalStarts,
      legalEnds,
      speakableStarts,
      speakableEnds,
      coreStarts,
      distinctStartFamilies: famSet.size + singletonStarts
    });
  }
  return rows;
}
