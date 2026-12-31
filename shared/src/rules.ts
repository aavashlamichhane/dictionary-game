import {
  HARD_START_TIER1_LETTERS,
  HARD_START_TIER2_LETTERS,
  RARE_LETTERS_HIGH,
  RARE_LETTERS_MID,
  RULES_VERSION,
  STARTING_LETTERS,
  TRAP_TIER1_LETTERS,
  TRAP_TIER2_LETTERS
} from './constants.js';
import type {
  BurnedVerbRecord,
  BurnedWordRecord,
  EndVoteMajority,
  ExportedGameData,
  GameSettings,
  LetterPerformanceStat,
  MatchLetterReport,
  MatchLogEvent,
  MatchLogTurnEvent,
  MatchTurningPoint,
  Player,
  RoomState,
  ScoreBreakdown,
  SpeedTier,
  Violation,
  WordEntry,
  WordFamilyRoot,
  WordFormKind,
  WordVerificationResult
} from './types.js';

export interface RuleRuntime {
  now?: () => number;
  random?: () => number;
}

/**
 * Deterministic mulberry32 PRNG for seeded replays and headless simulation.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMatchSeed(random: () => number = Math.random): number {
  return Math.floor(random() * 0xffffffff) >>> 0;
}

function getNow(runtime?: RuleRuntime): number {
  return runtime?.now ? runtime.now() : Date.now();
}

function getRandom(runtime?: RuleRuntime): number {
  return runtime?.random ? runtime.random() : Math.random();
}

export function getRandomStartingLetter(
  runtime?: RuleRuntime,
  excludeLetter?: string
): string {
  const excluded = excludeLetter?.trim().toLowerCase();
  const pool = excluded
    ? STARTING_LETTERS.filter((l) => l !== excluded)
    : STARTING_LETTERS;
  const index = Math.floor(getRandom(runtime) * pool.length);
  return pool[index] || STARTING_LETTERS[0];
}

export function getActivePlayers(room: RoomState): Player[] {
  return room.players.filter((p) => !p.isEliminated && p.isConnected);
}

export function getEligibleHumanVoters(room: RoomState): Player[] {
  return room.players.filter((p) => !p.isEliminated && p.isConnected && !p.isBot);
}

export function getConnectedHumanPlayers(room: RoomState): Player[] {
  return room.players.filter((p) => p.isConnected && !p.isBot);
}

export function getRemainingContenders(room: RoomState): Player[] {
  return room.players.filter((p) => !p.isEliminated);
}

export function getNextPlayerIndex(room: RoomState, fromIndex: number): number {
  const total = room.players.length;
  if (total === 0) return 0;

  let next = (fromIndex + 1) % total;
  let attempts = 0;
  while ((room.players[next].isEliminated || !room.players[next].isConnected) && attempts < total) {
    next = (next + 1) % total;
    attempts++;
  }
  return next;
}

export function makeFamilyKey(kind: WordFormKind | undefined, root: string): string {
  return `${kind || 'family'}:${root.trim().toLowerCase()}`;
}

export function applyImportedGameToRoom(
  room: RoomState,
  gameData: ExportedGameData,
  runtime?: RuleRuntime
): void {
  const importedBurnedWords: Record<string, BurnedWordRecord> = {};
  for (const [w, rec] of Object.entries(gameData.burnedWords || {})) {
    importedBurnedWords[w] = { ...rec, isImported: true };
  }

  const importedBurnedVerbs: Record<string, BurnedVerbRecord> = {};
  for (const [v, rec] of Object.entries(gameData.burnedVerbRoots || {})) {
    importedBurnedVerbs[v] = { ...rec, isImported: true };
  }

  const importedBurnedForms: Record<string, BurnedVerbRecord> = {};
  for (const [r, rec] of Object.entries(gameData.burnedFormRoots || {})) {
    importedBurnedForms[r] = { ...rec, isImported: true };
  }

  const importedFamilyKeys: Record<string, BurnedVerbRecord> = {};
  if (gameData.burnedFamilyKeys) {
    for (const [k, rec] of Object.entries(gameData.burnedFamilyKeys)) {
      importedFamilyKeys[k] = { ...rec, familyKey: k, isImported: true };
    }
  } else {
    // Backwards-compatible migration from legacy v1.0 exports
    for (const [v, rec] of Object.entries(importedBurnedVerbs)) {
      const k = makeFamilyKey('verb', v);
      importedFamilyKeys[k] = { ...rec, formKind: 'verb', familyKey: k, isImported: true };
    }
    for (const [r, rec] of Object.entries(importedBurnedForms)) {
      const k = makeFamilyKey(rec.formKind || 'family', r);
      if (!Object.hasOwn(importedFamilyKeys, k)) {
        importedFamilyKeys[k] = { ...rec, familyKey: k, isImported: true };
      }
    }
  }

  const importedChain: WordEntry[] = (gameData.chain || []).map((c) => ({
    ...c,
    isImported: true
  }));

  room.burnedWords = { ...importedBurnedWords, ...room.burnedWords };
  room.burnedVerbRoots = { ...importedBurnedVerbs, ...room.burnedVerbRoots };
  room.burnedFormRoots = { ...importedBurnedForms, ...(room.burnedFormRoots || {}) };
  room.burnedFamilyKeys = { ...importedFamilyKeys, ...(room.burnedFamilyKeys || {}) };
  room.chain = [...importedChain, ...room.chain];

  const lastWord =
    gameData.lastWord || (importedChain.length > 0 ? importedChain[importedChain.length - 1].word : undefined);
  const lastLetter =
    gameData.lastLetter || (lastWord ? lastWord.charAt(lastWord.length - 1).toLowerCase() : undefined);

  if (lastLetter) {
    room.currentLetter = lastLetter;
  }

  room.importedMatchInfo = {
    totalImportedWords: Object.keys(importedBurnedWords).length,
    lastWord,
    lastLetter,
    importedAt: gameData.exportedAt || getNow(runtime)
  };
}

export function clearImportedGameFromRoom(room: RoomState, runtime?: RuleRuntime): void {
  const cleanBurnedWords: Record<string, BurnedWordRecord> = {};
  for (const [w, rec] of Object.entries(room.burnedWords)) {
    if (!rec.isImported) cleanBurnedWords[w] = rec;
  }

  const cleanBurnedVerbs: Record<string, BurnedVerbRecord> = {};
  for (const [v, rec] of Object.entries(room.burnedVerbRoots)) {
    if (!rec.isImported) cleanBurnedVerbs[v] = rec;
  }

  const cleanBurnedForms: Record<string, BurnedVerbRecord> = {};
  for (const [r, rec] of Object.entries(room.burnedFormRoots || {})) {
    if (!rec.isImported) cleanBurnedForms[r] = rec;
  }

  const cleanFamilyKeys: Record<string, BurnedVerbRecord> = {};
  for (const [k, rec] of Object.entries(room.burnedFamilyKeys || {})) {
    if (!rec.isImported) cleanFamilyKeys[k] = rec;
  }

  room.burnedWords = cleanBurnedWords;
  room.burnedVerbRoots = cleanBurnedVerbs;
  room.burnedFormRoots = cleanBurnedForms;
  room.burnedFamilyKeys = cleanFamilyKeys;
  room.chain = room.chain.filter((c) => !c.isImported);
  room.importedMatchInfo = null;
  room.currentLetter = getRandomStartingLetter(runtime);
}

/**
 * Rebalanced diminishing base-length curve (v2.0.0):
 * 2 letters = 10, 3 = 15, 4..6 = +6 each (33 at 6), 7..9 = +4 each (45 at 9),
 * 10..14 = +2 each (55 max at 14). Keeps long words valuable without crushing Blitz pace.
 */
export function calculateBaseLengthScore(wordLength: number): number {
  const capped = Math.min(Math.max(wordLength, 0), 14);
  if (capped <= 3) return capped * 5;
  let score = 15;
  const tier2 = Math.min(capped, 6) - 3;
  score += tier2 * 6;
  if (capped > 6) {
    const tier3 = Math.min(capped, 9) - 6;
    score += tier3 * 4;
  }
  if (capped > 9) {
    const tier4 = capped - 9;
    score += tier4 * 2;
  }
  return score;
}

/**
 * Smooth, clock-accurate speed evaluation (v2.0.0):
 * - Unlimited timer (turnTimeLimit <= 0): rewards fast answers, NEVER applies a stall penalty.
 * - Timed turns: smooth interpolation across Blitz / Swift / Steady with zero flat-spot
 *   clamping on 30s/45s clocks; stalling past 80% of the clock incurs -25% excess length trim.
 */
export function getSpeedEvaluation(
  responseTimeMs: number,
  turnTimeLimit: number
): { tier: SpeedTier; speedBonus: number; stallFactor: number } {
  const elapsedSec = Math.max(0.2, Math.min(300, responseTimeMs / 1000));

  if (turnTimeLimit <= 0) {
    if (elapsedSec <= 3.0) {
      return { tier: 'blitz', speedBonus: 24, stallFactor: 0 };
    }
    if (elapsedSec <= 7.0) {
      const ratio = (7.0 - elapsedSec) / 4.0;
      return { tier: 'swift', speedBonus: Math.round(10 + ratio * 12), stallFactor: 0 };
    }
    if (elapsedSec <= 12.0) {
      const ratio = (12.0 - elapsedSec) / 5.0;
      return { tier: 'steady', speedBonus: Math.round(1 + ratio * 8), stallFactor: 0 };
    }
    return { tier: 'slow', speedBonus: 0, stallFactor: 0 };
  }

  const windowSec = turnTimeLimit;
  const blitzCutoff = Math.min(3.5, Math.max(2.0, windowSec * 0.22));
  const swiftCutoff = Math.min(windowSec * 0.55, blitzCutoff + Math.min(8.5, windowSec * 0.35));
  const steadyCutoff = windowSec * 0.8;

  if (elapsedSec <= blitzCutoff) {
    return { tier: 'blitz', speedBonus: 28, stallFactor: 0 };
  }
  if (elapsedSec <= swiftCutoff) {
    const span = Math.max(0.5, swiftCutoff - blitzCutoff);
    const ratio = Math.max(0, Math.min(1, (swiftCutoff - elapsedSec) / span));
    const bonus = Math.round(10 + ratio * 15); // 25 right after blitz -> 10 at swiftCutoff
    return { tier: 'swift', speedBonus: bonus, stallFactor: 0 };
  }
  if (elapsedSec <= steadyCutoff) {
    const span = Math.max(0.5, steadyCutoff - swiftCutoff);
    const ratio = Math.max(0, Math.min(1, (steadyCutoff - elapsedSec) / span));
    const bonus = Math.round(1 + ratio * 8); // 9 -> 1
    return { tier: 'steady', speedBonus: bonus, stallFactor: 0 };
  }
  return { tier: 'slow', speedBonus: 0, stallFactor: 0.25 };
}

export function getTrapEndingBonus(endingLetter: string): number {
  const end = endingLetter.trim().toLowerCase();
  if ((TRAP_TIER1_LETTERS as readonly string[]).includes(end)) return 12;
  if ((TRAP_TIER2_LETTERS as readonly string[]).includes(end)) return 6;
  return 0;
}

export function getHardStartBonus(startLetter: string): number {
  const start = startLetter.trim().toLowerCase();
  if ((HARD_START_TIER1_LETTERS as readonly string[]).includes(start)) return 15;
  if ((HARD_START_TIER2_LETTERS as readonly string[]).includes(start)) return 8;
  return 0;
}

export function calculateWordScore(params: {
  word: string;
  startLetter: string;
  responseTimeMs: number;
  turnTimeLimit: number;
  nextStreak: number;
}): ScoreBreakdown {
  const cleanWord = params.word.trim().toLowerCase();
  const start = params.startLetter.trim().toLowerCase();
  const end = cleanWord.charAt(cleanWord.length - 1);

  const baseLength = calculateBaseLengthScore(cleanWord.length);
  const { tier: speedTier, speedBonus, stallFactor } = getSpeedEvaluation(
    params.responseTimeMs,
    params.turnTimeLimit
  );

  // Anti-stall fairness (timed turns only): stalling past 80% trims 25% of excess length points above 3 letters
  const stallPenalty = stallFactor > 0 ? -Math.round(Math.max(0, baseLength - 15) * stallFactor) : 0;

  const hardStartBonus = getHardStartBonus(start);

  // Reward rare letters inside the word (excluding index 0 so hard start isn't double-counted)
  let rawRare = 0;
  for (let i = 1; i < cleanWord.length; i++) {
    const ch = cleanWord.charAt(i);
    if ((RARE_LETTERS_HIGH as readonly string[]).includes(ch)) rawRare += 6;
    else if ((RARE_LETTERS_MID as readonly string[]).includes(ch)) rawRare += 3;
  }
  const rareLetterBonus = Math.min(15, rawRare);

  const trapEndingBonus = getTrapEndingBonus(end);

  const streakCount = Math.max(1, params.nextStreak);
  const streakBonus = streakCount >= 2 ? Math.min(25, (streakCount - 1) * 5) : 0;

  const total = Math.max(
    10,
    baseLength + speedBonus + stallPenalty + hardStartBonus + rareLetterBonus + trapEndingBonus + streakBonus
  );

  return {
    total,
    baseLength,
    speedBonus,
    speedTier,
    stallPenalty,
    hardStartBonus,
    rareLetterBonus,
    trapEndingBonus,
    streakBonus,
    streakCount
  };
}

export function rankPlayersForStandings(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    if (a.isEliminated !== b.isEliminated) return a.isEliminated ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.strikes !== b.strikes) return a.strikes - b.strikes;
    if ((b.bestStreak || 0) !== (a.bestStreak || 0)) return (b.bestStreak || 0) - (a.bestStreak || 0);
    if (b.wordsPlayedCount !== a.wordsPlayedCount) return b.wordsPlayedCount - a.wordsPlayedCount;
    const avgA = a.wordsPlayedCount > 0 ? (a.totalResponseMs || 0) / a.wordsPlayedCount : Infinity;
    const avgB = b.wordsPlayedCount > 0 ? (b.totalResponseMs || 0) / b.wordsPlayedCount : Infinity;
    return avgA - avgB;
  });
}

export function createInitialRoomState(
  code: string,
  host: Player,
  settings: Partial<GameSettings> = {},
  importedGame?: ExportedGameData,
  runtime?: RuleRuntime
): RoomState {
  const defaultSettings: GameSettings = {
    turnTimeLimit: 15,
    matchTimeLimit: 0,
    gameMode: 'strikes',
    maxStrikes: 3,
    minWordLength: 3,
    resetLetterAfterMissedLap: true,
    collectTelemetry: true,
    endVoteMajority: 'simple',
    hostCanForceEnd: false,
    allowPlayerEndVotes: true,
    playerEndVoteLimit: 1,
    ...settings
  };

  const room: RoomState = {
    code,
    status: 'lobby',
    settings: defaultSettings,
    hostId: host.id,
    players: [host],
    spectators: [],
    currentTurnIndex: 0,
    roundStartIndex: 0,
    currentLetter: getRandomStartingLetter(runtime),
    turnStartTime: 0,
    timeRemaining: defaultSettings.turnTimeLimit,
    matchStartTime: 0,
    matchTimeRemaining: defaultSettings.matchTimeLimit,
    isFinalRound: false,
    finalRoundRemainingIds: [],
    endMatchVote: null,
    endVoteUsageByPlayer: {},
    voteNotice: null,
    letterResetNotice: null,
    missedLapPlayerIds: [],
    typingPlayerId: null,
    chain: [],
    burnedWords: {},
    burnedVerbRoots: {},
    burnedFormRoots: {},
    burnedFamilyKeys: {},
    recentViolation: null,
    winner: null,
    gameOverReason: undefined,
    turnCount: 0,
    rulesVersion: RULES_VERSION,
    matchReport: null,
    importedMatchInfo: null
  };

  if (importedGame) {
    applyImportedGameToRoom(room, importedGame, runtime);
  }

  return room;
}

function buildBurnedFormViolation(
  word: string,
  root: string,
  kind: WordFormKind | undefined,
  orig: { turn: number; playerName: string; word?: string; originalWord?: string; isImported?: boolean },
  player: Player,
  turnNumber: number,
  runtime?: RuleRuntime
): Violation {
  const isVerb = !kind || kind === 'verb';
  const origWord = orig.originalWord || orig.word || root;
  const label =
    kind === 'noun'
      ? 'Word form'
      : kind === 'adjective'
      ? 'Word inflection'
      : kind === 'family'
      ? 'Word family'
      : 'Verb form';
  const familyDesc =
    kind === 'noun'
      ? `singular/plural form of '${root}'`
      : kind === 'adjective'
      ? `inflection of '${root}'`
      : kind === 'family'
      ? `form of '${root}'`
      : `inflection of root verb '${root}'`;

  return {
    type: isVerb ? 'VERB_FORM_BURNED' : 'WORD_FORM_BURNED',
    message: orig.isImported
      ? `${label} violation! '${word}' is a ${familyDesc}, which was already burned in the imported previous game!`
      : `${label} violation! '${word}' is a ${familyDesc}, which was already burned when ${orig.playerName} played '${origWord}' on Turn ${orig.turn}!`,
    offendingWord: word,
    playerId: player.id,
    playerName: player.name,
    turnNumber,
    timestamp: getNow(runtime),
    originalTurn: orig.turn,
    originalPlayerName: orig.playerName,
    originalWord: origWord,
    verbRoot: isVerb ? root : undefined,
    familyRoot: root,
    formKind: kind
  };
}

export function checkPrelimWordSubmission(
  room: RoomState,
  player: Player,
  rawWord: string,
  turnNumber: number,
  runtime?: RuleRuntime
): Violation | null {
  const word = rawWord.trim().toLowerCase();
  const now = getNow(runtime);

  if (word.length < room.settings.minWordLength) {
    return {
      type: 'TOO_SHORT',
      message: `Word '${word}' is too short! Minimum length is ${room.settings.minWordLength} letters.`,
      offendingWord: word,
      playerId: player.id,
      playerName: player.name,
      turnNumber,
      timestamp: now
    };
  }

  const expectedLetter = room.currentLetter.toLowerCase();
  if (word.charAt(0) !== expectedLetter) {
    return {
      type: 'WRONG_START_LETTER',
      message: `Word '${word}' starts with '${word.charAt(0).toUpperCase()}', but must start with '${expectedLetter.toUpperCase()}'!`,
      offendingWord: word,
      playerId: player.id,
      playerName: player.name,
      turnNumber,
      timestamp: now
    };
  }

  if (Object.hasOwn(room.burnedWords, word)) {
    const orig = room.burnedWords[word];
    if (orig.isFormOfRoot) {
      return buildBurnedFormViolation(word, orig.isFormOfRoot, orig.formKind, orig, player, turnNumber, runtime);
    }

    return {
      type: 'DUPLICATE_WORD',
      message: orig.isImported
        ? `Duplicate word! '${word}' was already used in the imported previous game!`
        : `Word '${word}' was already used by ${orig.playerName} on Turn ${orig.turn}!`,
      offendingWord: word,
      playerId: player.id,
      playerName: player.name,
      turnNumber,
      timestamp: now,
      originalTurn: orig.turn,
      originalPlayerName: orig.playerName,
      originalWord: orig.word
    };
  }

  return null;
}

export function collectVerificationRoots(verified: WordVerificationResult): WordFamilyRoot[] {
  if (verified.roots && verified.roots.length > 0) {
    return verified.roots;
  }

  const roots: WordFamilyRoot[] = [];
  if (verified.isVerb && verified.verbRoot) {
    roots.push({
      root: verified.verbRoot.toLowerCase(),
      kind: 'verb',
      forms: verified.allVerbForms.map((f) => f.toLowerCase()),
      key: makeFamilyKey('verb', verified.verbRoot)
    });
  }
  if (verified.familyRoot && verified.allFamilyForms?.length) {
    const rootLower = verified.familyRoot.toLowerCase();
    const kind = verified.formKind || 'family';
    if (!roots.some((r) => r.root === rootLower && r.kind === kind)) {
      roots.push({
        root: rootLower,
        kind,
        forms: verified.allFamilyForms.map((f) => f.toLowerCase()),
        key: makeFamilyKey(kind, rootLower)
      });
    }
  }
  return roots;
}

/**
 * Exact (lemma, POS) word-family check.
 * Checks ONLY the candidate word's own (kind, root) family keys against burnedFamilyKeys
 * (plus legacy burnedVerbRoots for verbs) — NEVER bridges across unrelated homographs.
 */
export function checkBurnedWordFamilies(
  room: RoomState,
  player: Player,
  verified: WordVerificationResult,
  turnNumber: number,
  runtime?: RuleRuntime
): Violation | null {
  const word = verified.word.toLowerCase();
  const roots = collectVerificationRoots(verified);
  const burnedFamilyKeys = room.burnedFamilyKeys || {};

  for (const family of roots) {
    const root = family.root.toLowerCase();
    const key = family.key || makeFamilyKey(family.kind, root);

    if (Object.hasOwn(burnedFamilyKeys, key)) {
      const orig = burnedFamilyKeys[key];
      return buildBurnedFormViolation(word, root, orig.formKind || family.kind, orig, player, turnNumber, runtime);
    }

    if (family.kind === 'verb' && Object.hasOwn(room.burnedVerbRoots, root)) {
      const origVerb = room.burnedVerbRoots[root];
      return buildBurnedFormViolation(word, root, 'verb', origVerb, player, turnNumber, runtime);
    }
  }

  return null;
}

export interface AppliedWordOutcome {
  wordEntry: WordEntry;
  nextLetter: string;
  isGameOver?: boolean;
}

export function getRequiredEndMatchVotes(
  eligibleCount: number,
  majority: EndVoteMajority = 'simple'
): number {
  if (eligibleCount <= 1) return 1;
  if (eligibleCount === 2) return 2;
  if (majority === 'unanimous') return eligibleCount;
  if (majority === 'super') {
    return Math.max(Math.floor(eligibleCount / 2) + 1, Math.ceil((eligibleCount * 2) / 3));
  }
  return Math.floor(eligibleCount / 2) + 1;
}

export function triggerFinalRoundOnClockExpiry(room: RoomState): {
  startedFinalRound: boolean;
  isGameOver: boolean;
  winner?: Player | null;
  reason?: string;
} {
  room.matchTimeRemaining = 0;

  if (room.isFinalRound) {
    return { startedFinalRound: false, isGameOver: false };
  }

  const total = room.players.length;
  if (total === 0) {
    const ended = applyMatchTimeExpiredToRoom(room);
    return { startedFinalRound: false, isGameOver: true, winner: ended.winner, reason: ended.reason };
  }

  const startIdx = ((room.roundStartIndex ?? 0) % total + total) % total;
  const order: number[] = [];
  for (let offset = 0; offset < total; offset++) {
    order.push((startIdx + offset) % total);
  }

  const currentPos = order.indexOf(room.currentTurnIndex);
  const sliceStart = currentPos >= 0 ? currentPos : 0;

  const remainingIds = order
    .slice(sliceStart)
    .map((idx) => room.players[idx])
    .filter((p) => p && !p.isEliminated && p.isConnected)
    .map((p) => p.id);

  if (remainingIds.length === 0) {
    const ended = applyMatchTimeExpiredToRoom(room);
    return { startedFinalRound: false, isGameOver: true, winner: ended.winner, reason: ended.reason };
  }

  room.isFinalRound = true;
  room.finalRoundRemainingIds = remainingIds;
  return { startedFinalRound: true, isGameOver: false };
}

export function markFinalRoundTurnCompleted(room: RoomState, playerId: string): boolean {
  if (!room.isFinalRound) return false;
  room.finalRoundRemainingIds = (room.finalRoundRemainingIds || []).filter((id) => id !== playerId);
  if (room.finalRoundRemainingIds.length === 0) {
    applyMatchTimeExpiredToRoom(room, true);
    return true;
  }
  return false;
}

export function applyAcceptedWordToRoom(
  room: RoomState,
  player: Player,
  verified: WordVerificationResult,
  turnNumber: number,
  responseTimeMs?: number,
  runtime?: RuleRuntime,
  timeToFirstKeystrokeMs?: number
): AppliedWordOutcome {
  const now = getNow(runtime);
  const word = verified.word.toLowerCase().trim();
  const startLetter = room.currentLetter.toLowerCase();
  const endingLetter = word.charAt(word.length - 1).toLowerCase();
  const roots = collectVerificationRoots(verified);
  const primaryNonVerb = roots.find((r) => r.kind !== 'verb');

  const computedResponseMs =
    typeof responseTimeMs === 'number' && Number.isFinite(responseTimeMs)
      ? Math.max(200, Math.round(responseTimeMs))
      : room.turnStartTime > 0
      ? Math.max(200, now - room.turnStartTime)
      : 4000;

  const nextStreak = (player.streak || 0) + 1;
  const scoreBreakdown = calculateWordScore({
    word,
    startLetter,
    responseTimeMs: computedResponseMs,
    turnTimeLimit: room.settings.turnTimeLimit,
    nextStreak
  });

  const wordEntry: WordEntry = {
    word,
    playerId: player.id,
    playerName: player.name,
    playerAvatar: player.avatar,
    playerColor: player.color,
    turnNumber,
    timestamp: now,
    definition: verified.definition,
    partOfSpeech: verified.partOfSpeech,
    verbRoot: verified.verbRoot,
    isVerb: verified.isVerb,
    familyRoot: verified.familyRoot || primaryNonVerb?.root,
    formKind: verified.formKind || primaryNonVerb?.kind || (verified.isVerb ? 'verb' : undefined),
    pointsEarned: scoreBreakdown.total,
    scoreBreakdown,
    responseTimeMs: computedResponseMs,
    timeToFirstKeystrokeMs:
      typeof timeToFirstKeystrokeMs === 'number' && Number.isFinite(timeToFirstKeystrokeMs)
        ? Math.max(0, Math.round(timeToFirstKeystrokeMs))
        : undefined
  };

  room.chain.push(wordEntry);

  room.burnedWords[word] = {
    turn: turnNumber,
    playerId: player.id,
    playerName: player.name,
    word
  };

  if (!room.burnedFormRoots) room.burnedFormRoots = {};
  if (!room.burnedFamilyKeys) room.burnedFamilyKeys = {};

  for (const family of roots) {
    const root = family.root.toLowerCase();
    const key = family.key || makeFamilyKey(family.kind, root);

    if (!Object.hasOwn(room.burnedFamilyKeys, key)) {
      room.burnedFamilyKeys[key] = {
        turn: turnNumber,
        playerId: player.id,
        playerName: player.name,
        originalWord: word,
        verbRoot: root,
        formKind: family.kind,
        familyKey: key
      };
    }

    if (family.kind === 'verb' && !Object.hasOwn(room.burnedVerbRoots, root)) {
      room.burnedVerbRoots[root] = {
        turn: turnNumber,
        playerId: player.id,
        playerName: player.name,
        originalWord: word,
        verbRoot: root,
        formKind: 'verb',
        familyKey: key
      };
    }

    if (!Object.hasOwn(room.burnedFormRoots, root)) {
      room.burnedFormRoots[root] = {
        turn: turnNumber,
        playerId: player.id,
        playerName: player.name,
        originalWord: word,
        verbRoot: root,
        formKind: family.kind,
        familyKey: key
      };
    }

    for (const f of family.forms) {
      const cleanForm = f.toLowerCase().trim();
      if (cleanForm && !Object.hasOwn(room.burnedWords, cleanForm)) {
        room.burnedWords[cleanForm] = {
          turn: turnNumber,
          playerId: player.id,
          playerName: player.name,
          word,
          isFormOfRoot: root,
          formKind: family.kind,
          familyKey: key
        };
      }
    }
  }

  player.score += scoreBreakdown.total;
  player.wordsPlayedCount++;
  player.streak = nextStreak;
  player.bestStreak = Math.max(player.bestStreak || 0, nextStreak);
  player.totalResponseMs = (player.totalResponseMs || 0) + computedResponseMs;
  if (!player.longestWord || word.length > player.longestWord.length) {
    player.longestWord = word;
  }
  if (scoreBreakdown.trapEndingBonus > 0) {
    player.trapCount = (player.trapCount || 0) + 1;
  }

  room.recentViolation = null;
  room.missedLapPlayerIds = [];
  room.letterResetNotice = null;
  room.typingPlayerId = null;
  room.currentLetter = endingLetter;

  if (markFinalRoundTurnCompleted(room, player.id)) {
    return {
      wordEntry,
      nextLetter: endingLetter,
      isGameOver: true
    };
  }

  room.currentTurnIndex = getNextPlayerIndex(room, room.currentTurnIndex);
  room.turnStartTime = now;
  room.timeRemaining = room.settings.turnTimeLimit;

  return {
    wordEntry,
    nextLetter: endingLetter
  };
}

export interface AppliedViolationOutcome {
  accepted: false;
  violation: Violation;
  nextLetter?: string;
  letterReset?: { fromLetter: string; toLetter: string; missedCount: number };
  isGameOver?: boolean;
}

export function applyViolationToRoom(
  room: RoomState,
  player: Player,
  violation: Violation,
  runtime?: RuleRuntime
): AppliedViolationOutcome {
  const now = getNow(runtime);
  room.recentViolation = violation;
  room.typingPlayerId = null;
  room.letterResetNotice = null;
  player.streak = 0;

  if (room.settings.gameMode === 'sudden_death') {
    player.isEliminated = true;
  } else if (room.settings.gameMode === 'strikes') {
    player.strikes++;
    if (player.strikes >= room.settings.maxStrikes) {
      player.isEliminated = true;
    }
  } else {
    player.score = Math.max(0, player.score - 10);
  }

  const remaining = getRemainingContenders(room);
  if (remaining.length <= 1 && room.players.length > 1) {
    room.status = 'game_over';
    room.winner = remaining[0] || null;
    room.gameOverReason = room.winner
      ? `${room.winner.name} is the last player standing.`
      : 'All players were eliminated.';
    return {
      accepted: false,
      violation,
      isGameOver: true
    };
  }

  if (markFinalRoundTurnCompleted(room, player.id)) {
    return {
      accepted: false,
      violation,
      isGameOver: true
    };
  }

  // Full-lap missed letter reset: if every remaining active player missed the current letter
  // consecutively, draw a fresh starting letter so one stuck letter cannot repeatedly wipe the table.
  let letterReset: { fromLetter: string; toLetter: string; missedCount: number } | undefined;
  if (room.settings.resetLetterAfterMissedLap !== false) {
    const missed = new Set(room.missedLapPlayerIds || []);
    missed.add(player.id);
    const active = getActivePlayers(room);
    const allActiveMissed = active.length > 0 && active.every((p) => missed.has(p.id));
    if (allActiveMissed) {
      const fromLetter = room.currentLetter.toLowerCase();
      const toLetter = getRandomStartingLetter(runtime, fromLetter);
      room.currentLetter = toLetter;
      room.missedLapPlayerIds = [];
      room.letterResetNotice = `Everyone missed ${fromLetter.toUpperCase()} — fresh letter drawn: ${toLetter.toUpperCase()}`;
      letterReset = { fromLetter, toLetter, missedCount: missed.size };
    } else {
      room.missedLapPlayerIds = Array.from(missed);
    }
  }

  room.currentTurnIndex = getNextPlayerIndex(room, room.currentTurnIndex);
  room.turnStartTime = now;
  room.timeRemaining = room.settings.turnTimeLimit;

  return {
    accepted: false,
    violation,
    nextLetter: room.currentLetter,
    letterReset
  };
}

export function applyMatchTimeExpiredToRoom(
  room: RoomState,
  completedFinalRound = false
): {
  isGameOver: true;
  winner: Player | null;
  reason: string;
} {
  room.matchTimeRemaining = 0;
  room.isFinalRound = false;
  room.finalRoundRemainingIds = [];
  room.endMatchVote = null;
  room.typingPlayerId = null;
  room.status = 'game_over';
  const ranked = rankPlayersForStandings(room.players);
  const top = ranked[0] || null;
  room.winner = top;
  const prefix = completedFinalRound ? 'Final round complete!' : "Time's up!";
  const reason = top
    ? `${prefix} ${top.name} wins on points (${top.score} pts).`
    : `${prefix} Match ended.`;
  room.gameOverReason = reason;
  return {
    isGameOver: true,
    winner: top,
    reason
  };
}

export function applyMatchEndedManuallyToRoom(room: RoomState, endedByName?: string): {
  isGameOver: true;
  winner: Player | null;
  reason: string;
} {
  room.isFinalRound = false;
  room.finalRoundRemainingIds = [];
  room.endMatchVote = null;
  room.typingPlayerId = null;
  room.status = 'game_over';
  const ranked = rankPlayersForStandings(room.players);
  const top = ranked[0] || null;
  room.winner = top;
  const prefix = endedByName ? `Match ended by ${endedByName}` : 'Match ended by agreement';
  const reason = top
    ? `${prefix} — ${top.name} wins on points (${top.score} pts).`
    : `${prefix}.`;
  room.gameOverReason = reason;
  return {
    isGameOver: true,
    winner: top,
    reason
  };
}

export function applyTimeoutToRoom(
  room: RoomState,
  runtime?: RuleRuntime
): AppliedViolationOutcome | { accepted: false } {
  const currentPlayer = room.players[room.currentTurnIndex];
  if (!currentPlayer) {
    return { accepted: false };
  }

  room.turnCount++;
  const violation: Violation = {
    type: 'TIMEOUT',
    message: `Time's up! ${currentPlayer.name} ran out of time!`,
    playerId: currentPlayer.id,
    playerName: currentPlayer.name,
    turnNumber: room.turnCount,
    timestamp: getNow(runtime)
  };

  return applyViolationToRoom(room, currentPlayer, violation, runtime);
}

/**
 * Explicit pass/forfeit turn for untimed games so Casual + Unlimited can never deadlock.
 */
export function applyPassTurnToRoom(
  room: RoomState,
  player: Player,
  runtime?: RuleRuntime
): AppliedViolationOutcome {
  room.turnCount++;
  const violation: Violation = {
    type: 'PASSED_TURN',
    message: `${player.name} passed on letter '${room.currentLetter.toUpperCase()}'.`,
    playerId: player.id,
    playerName: player.name,
    turnNumber: room.turnCount,
    timestamp: getNow(runtime)
  };

  return applyViolationToRoom(room, player, violation, runtime);
}

export function resetRoomForNewMatch(room: RoomState, runtime?: RuleRuntime): void {
  const now = getNow(runtime);
  room.status = 'playing';

  if (room.importedMatchInfo) {
    const importedBurnedWords: Record<string, BurnedWordRecord> = {};
    for (const [w, rec] of Object.entries(room.burnedWords)) {
      if (rec.isImported) importedBurnedWords[w] = rec;
    }
    const importedBurnedVerbs: Record<string, BurnedVerbRecord> = {};
    for (const [v, rec] of Object.entries(room.burnedVerbRoots)) {
      if (rec.isImported) importedBurnedVerbs[v] = rec;
    }
    const importedBurnedForms: Record<string, BurnedVerbRecord> = {};
    for (const [r, rec] of Object.entries(room.burnedFormRoots || {})) {
      if (rec.isImported) importedBurnedForms[r] = rec;
    }
    const importedFamilyKeys: Record<string, BurnedVerbRecord> = {};
    for (const [k, rec] of Object.entries(room.burnedFamilyKeys || {})) {
      if (rec.isImported) importedFamilyKeys[k] = rec;
    }
    room.burnedWords = importedBurnedWords;
    room.burnedVerbRoots = importedBurnedVerbs;
    room.burnedFormRoots = importedBurnedForms;
    room.burnedFamilyKeys = importedFamilyKeys;
    room.chain = room.chain.filter((c) => c.isImported);
    room.currentLetter = room.importedMatchInfo.lastLetter || getRandomStartingLetter(runtime);
  } else {
    room.chain = [];
    room.burnedWords = {};
    room.burnedVerbRoots = {};
    room.burnedFormRoots = {};
    room.burnedFamilyKeys = {};
    room.currentLetter = getRandomStartingLetter(runtime);
  }

  room.recentViolation = null;
  room.winner = null;
  room.gameOverReason = undefined;
  room.turnCount = 0;
  room.turnStartTime = now;
  room.timeRemaining = room.settings.turnTimeLimit;
  room.matchStartTime = now;
  room.matchTimeRemaining = room.settings.matchTimeLimit;
  room.isFinalRound = false;
  room.finalRoundRemainingIds = [];
  room.endMatchVote = null;
  room.endVoteUsageByPlayer = {};
  room.voteNotice = null;
  room.letterResetNotice = null;
  room.missedLapPlayerIds = [];
  room.typingPlayerId = null;
  room.matchReport = null;
  room.rulesVersion = RULES_VERSION;

  for (const p of room.players) {
    p.strikes = 0;
    p.isEliminated = !p.isConnected;
    p.score = 0;
    p.wordsPlayedCount = 0;
    p.streak = 0;
    p.bestStreak = 0;
    p.totalResponseMs = 0;
    p.longestWord = undefined;
    p.trapCount = 0;
  }

  const openingIndex = Math.max(0, room.players.findIndex((p) => p.isConnected));
  room.currentTurnIndex = openingIndex;
  room.roundStartIndex = openingIndex;
}

/**
 * Computes the Post-Match Letter Report from an ordered match event log.
 * Works identically in Online matches, Pass & Play, and offline scripts.
 */
export function buildMatchLetterReport(
  matchId: string,
  events: MatchLogEvent[]
): MatchLetterReport {
  const byLetter = new Map<
    string,
    {
      turnsFaced: number;
      acceptedCount: number;
      missCount: number;
      timeoutCount: number;
      rtSum: number;
      rtCount: number;
      ttkSum: number;
      ttkCount: number;
      lastRemainingLegal?: number;
      lastRemainingSpeakable?: number;
    }
  >();

  let totalTurns = 0;
  let acceptedTurns = 0;
  let missTurns = 0;
  let timeoutTurns = 0;
  let letterResets = 0;
  let totalRt = 0;
  let rtCount = 0;
  let totalTtk = 0;
  let ttkCount = 0;
  let totalTyping = 0;
  let typingCount = 0;

  const turningPoints: MatchTurningPoint[] = [];
  let topPlay: MatchLogTurnEvent | null = null;

  for (const ev of events) {
    if (ev.type === 'letter_reset') {
      letterResets++;
      turningPoints.push({
        turnNumber: ev.turnNumber,
        kind: 'letter_reset',
        label: `Letter reset (${ev.fromLetter.toUpperCase()} → ${ev.toLetter.toUpperCase()})`,
        detail: `All ${ev.missedCount} active players missed ${ev.fromLetter.toUpperCase()}`
      });
      continue;
    }

    if (ev.type !== 'turn') continue;
    totalTurns++;

    const ch = ev.requiredLetter.toLowerCase();
    let rec = byLetter.get(ch);
    if (!rec) {
      rec = {
        turnsFaced: 0,
        acceptedCount: 0,
        missCount: 0,
        timeoutCount: 0,
        rtSum: 0,
        rtCount: 0,
        ttkSum: 0,
        ttkCount: 0
      };
      byLetter.set(ch, rec);
    }

    rec.turnsFaced++;
    if (typeof ev.remainingLegalStarts === 'number') rec.lastRemainingLegal = ev.remainingLegalStarts;
    if (typeof ev.remainingSpeakableStarts === 'number') {
      rec.lastRemainingSpeakable = ev.remainingSpeakableStarts;
    }

    if (ev.outcome === 'accepted') {
      acceptedTurns++;
      rec.acceptedCount++;
      rec.rtSum += ev.elapsedMs;
      rec.rtCount++;
      totalRt += ev.elapsedMs;
      rtCount++;

      if (typeof ev.timeToFirstKeystrokeMs === 'number') {
        rec.ttkSum += ev.timeToFirstKeystrokeMs;
        rec.ttkCount++;
        totalTtk += ev.timeToFirstKeystrokeMs;
        ttkCount++;
      }
      if (typeof ev.typingDurationMs === 'number') {
        totalTyping += ev.typingDurationMs;
        typingCount++;
      }

      if (!topPlay || (ev.pointsEarned || 0) > (topPlay.pointsEarned || 0)) {
        topPlay = ev;
      }

      if ((ev.scoreBreakdown?.hardStartBonus || 0) >= 15 && ev.word) {
        turningPoints.push({
          turnNumber: ev.turnNumber,
          kind: 'rescue',
          label: `Hard-start rescue on ${ch.toUpperCase()}`,
          detail: `'${ev.word}' (+${ev.pointsEarned} pts in ${(ev.elapsedMs / 1000).toFixed(1)}s)`
        });
      } else if ((ev.scoreBreakdown?.trapEndingBonus || 0) >= 12 && ev.word) {
        turningPoints.push({
          turnNumber: ev.turnNumber,
          kind: 'trap',
          label: `Trap set (${ev.endingLetter?.toUpperCase()})`,
          detail: `'${ev.word}' (+${ev.scoreBreakdown?.trapEndingBonus} trap)`
        });
      }
    } else {
      missTurns++;
      rec.missCount++;
      if (ev.outcome === 'timeout') {
        timeoutTurns++;
        rec.timeoutCount++;
        turningPoints.push({
          turnNumber: ev.turnNumber,
          kind: 'timeout',
          label: `Timeout on ${ch.toUpperCase()}`,
          detail: `Turn #${ev.turnNumber} ran out of time`
        });
      } else if (
        (ev.violationType === 'VERB_FORM_BURNED' ||
          ev.violationType === 'WORD_FORM_BURNED' ||
          ev.violationType === 'DUPLICATE_WORD') &&
        ev.submittedDictionaryWord
      ) {
        const lagText =
          typeof ev.forgettingLagTurns === 'number'
            ? ` (${ev.forgettingLagTurns} turns after T${ev.originalTurn})`
            : '';
        turningPoints.push({
          turnNumber: ev.turnNumber,
          kind: 'burned_slip',
          label: `Burned-family slip on ${ch.toUpperCase()}`,
          detail: `'${ev.submittedDictionaryWord}' already locked${lagText}`
        });
      }
    }
  }

  if (topPlay && topPlay.word) {
    turningPoints.unshift({
      turnNumber: topPlay.turnNumber,
      kind: 'top_play',
      label: `Top play (+${topPlay.pointsEarned} pts)`,
      detail: `'${topPlay.word}' on ${topPlay.requiredLetter.toUpperCase()} in ${(topPlay.elapsedMs / 1000).toFixed(1)}s`
    });
  }

  const allStats: LetterPerformanceStat[] = Array.from(byLetter.entries()).map(([letter, r]) => ({
    letter,
    turnsFaced: r.turnsFaced,
    acceptedCount: r.acceptedCount,
    missCount: r.missCount,
    timeoutCount: r.timeoutCount,
    avgResponseMs: r.rtCount > 0 ? Math.round(r.rtSum / r.rtCount) : null,
    avgTtkMs: r.ttkCount > 0 ? Math.round(r.ttkSum / r.ttkCount) : null,
    remainingLegalStarts: r.lastRemainingLegal,
    remainingSpeakableStarts: r.lastRemainingSpeakable
  }));

  const hardestLetters = [...allStats]
    .sort((a, b) => {
      if (b.missCount !== a.missCount) return b.missCount - a.missCount;
      const missRateA = a.turnsFaced > 0 ? a.missCount / a.turnsFaced : 0;
      const missRateB = b.turnsFaced > 0 ? b.missCount / b.turnsFaced : 0;
      if (missRateB !== missRateA) return missRateB - missRateA;
      return (b.avgResponseMs || 0) - (a.avgResponseMs || 0);
    })
    .slice(0, 6);

  const mostVisitedLetters = [...allStats]
    .sort((a, b) => b.turnsFaced - a.turnsFaced || (b.avgResponseMs || 0) - (a.avgResponseMs || 0))
    .slice(0, 6);

  return {
    matchId,
    totalTurns,
    acceptedTurns,
    missTurns,
    timeoutTurns,
    letterResets,
    avgResponseMs: rtCount > 0 ? Math.round(totalRt / rtCount) : null,
    avgTtkMs: ttkCount > 0 ? Math.round(totalTtk / ttkCount) : null,
    avgTypingMs: typingCount > 0 ? Math.round(totalTyping / typingCount) : null,
    hardestLetters,
    mostVisitedLetters,
    turningPoints: turningPoints.slice(0, 8)
  };
}

export type AnonymizedEndReason =
  | 'last_player_standing'
  | 'final_round_complete'
  | 'match_time_expired'
  | 'ended_manually'
  | 'ended_by_vote'
  | 'all_others_left'
  | 'match_ended';

export function anonymizeGameOverReason(reason?: string): AnonymizedEndReason {
  const text = (reason || '').toLowerCase();
  if (text.includes('last player standing') || text.includes('all players were eliminated')) {
    return 'last_player_standing';
  }
  if (text.includes('final round complete')) return 'final_round_complete';
  if (text.includes("time's up")) return 'match_time_expired';
  if (text.includes('by agreement')) return 'ended_by_vote';
  if (text.includes('ended by')) return 'ended_manually';
  if (text.includes('left or were eliminated')) return 'all_others_left';
  return 'match_ended';
}

export function serializeMatchLogToJsonl(events: MatchLogEvent[]): string {
  return events.map((ev) => JSON.stringify(ev)).join('\n') + (events.length > 0 ? '\n' : '');
}
