import {
  HARD_START_TIER1_LETTERS,
  HARD_START_TIER2_LETTERS,
  RARE_LETTERS_HIGH,
  RARE_LETTERS_MID,
  STARTING_LETTERS,
  TRICKY_BONUS_LETTERS
} from './constants.js';
import type {
  BurnedVerbRecord,
  BurnedWordRecord,
  EndVoteMajority,
  ExportedGameData,
  GameSettings,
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

export function getRandomStartingLetter(): string {
  const index = Math.floor(Math.random() * STARTING_LETTERS.length);
  return STARTING_LETTERS[index];
}

export function getActivePlayers(room: RoomState): Player[] {
  return room.players.filter((p) => !p.isEliminated && p.isConnected);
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

export function applyImportedGameToRoom(room: RoomState, gameData: ExportedGameData): void {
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

  const importedChain: WordEntry[] = (gameData.chain || []).map((c) => ({
    ...c,
    isImported: true
  }));

  room.burnedWords = { ...importedBurnedWords, ...room.burnedWords };
  room.burnedVerbRoots = { ...importedBurnedVerbs, ...room.burnedVerbRoots };
  room.burnedFormRoots = { ...importedBurnedForms, ...(room.burnedFormRoots || {}) };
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
    importedAt: gameData.exportedAt || Date.now()
  };
}

export function clearImportedGameFromRoom(room: RoomState): void {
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

  room.burnedWords = cleanBurnedWords;
  room.burnedVerbRoots = cleanBurnedVerbs;
  room.burnedFormRoots = cleanBurnedForms;
  room.chain = room.chain.filter((c) => !c.isImported);
  room.importedMatchInfo = null;
  room.currentLetter = getRandomStartingLetter();
}

export function calculateBaseLengthScore(wordLength: number): number {
  const capped = Math.min(Math.max(wordLength, 0), 14);
  if (capped <= 3) return capped * 5;
  let score = 15;
  const tier2 = Math.min(capped, 6) - 3;
  score += tier2 * 7;
  if (capped > 6) {
    const tier3 = Math.min(capped, 9) - 6;
    score += tier3 * 5;
  }
  if (capped > 9) {
    const tier4 = capped - 9;
    score += tier4 * 3;
  }
  return score;
}

export function getSpeedEvaluation(
  responseTimeMs: number,
  turnTimeLimit: number
): { tier: SpeedTier; speedBonus: number; stallFactor: number } {
  const elapsedSec = Math.max(0.2, Math.min(300, responseTimeMs / 1000));
  const windowSec = turnTimeLimit > 0 ? turnTimeLimit : 15;
  const paceRatio = Math.max(0, Math.min(1, 1 - elapsedSec / windowSec));
  const blitzCutoff = Math.min(3.5, Math.max(2, windowSec * 0.25));

  if (elapsedSec <= blitzCutoff) {
    return { tier: 'blitz', speedBonus: 24, stallFactor: 0 };
  }
  if (paceRatio >= 0.45) {
    const bonus = Math.min(22, Math.max(10, Math.round(10 + ((paceRatio - 0.45) / 0.35) * 12)));
    return { tier: 'swift', speedBonus: bonus, stallFactor: 0 };
  }
  if (paceRatio >= 0.2) {
    const bonus = Math.min(9, Math.max(2, Math.round(((paceRatio - 0.2) / 0.25) * 9)));
    return { tier: 'steady', speedBonus: bonus, stallFactor: 0 };
  }
  return { tier: 'slow', speedBonus: 0, stallFactor: 0.25 };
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

  // Anti-stall fairness: stalling past 80% of the clock trims 25% of excess length points above 3 letters
  const stallPenalty = stallFactor > 0 ? -Math.round(Math.max(0, baseLength - 15) * stallFactor) : 0;

  let hardStartBonus = 0;
  if ((HARD_START_TIER1_LETTERS as readonly string[]).includes(start)) {
    hardStartBonus = 15;
  } else if ((HARD_START_TIER2_LETTERS as readonly string[]).includes(start)) {
    hardStartBonus = 8;
  }

  // Reward rare letters inside the word (excluding index 0 so hard start isn't double-counted)
  let rawRare = 0;
  for (let i = 1; i < cleanWord.length; i++) {
    const ch = cleanWord.charAt(i);
    if ((RARE_LETTERS_HIGH as readonly string[]).includes(ch)) rawRare += 6;
    else if ((RARE_LETTERS_MID as readonly string[]).includes(ch)) rawRare += 3;
  }
  const rareLetterBonus = Math.min(15, rawRare);

  const trapEndingBonus = (TRICKY_BONUS_LETTERS as readonly string[]).includes(end) ? 12 : 0;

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
  importedGame?: ExportedGameData
): RoomState {
  const defaultSettings: GameSettings = {
    turnTimeLimit: 15,
    matchTimeLimit: 0,
    gameMode: 'strikes',
    maxStrikes: 3,
    minWordLength: 3,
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
    currentLetter: getRandomStartingLetter(),
    turnStartTime: 0,
    timeRemaining: defaultSettings.turnTimeLimit,
    matchStartTime: 0,
    matchTimeRemaining: defaultSettings.matchTimeLimit,
    isFinalRound: false,
    finalRoundRemainingIds: [],
    endMatchVote: null,
    endVoteUsageByPlayer: {},
    voteNotice: null,
    chain: [],
    burnedWords: {},
    burnedVerbRoots: {},
    burnedFormRoots: {},
    recentViolation: null,
    winner: null,
    gameOverReason: undefined,
    turnCount: 0,
    importedMatchInfo: null
  };

  if (importedGame) {
    applyImportedGameToRoom(room, importedGame);
  }

  return room;
}

function buildBurnedFormViolation(
  word: string,
  root: string,
  kind: WordFormKind | undefined,
  orig: { turn: number; playerName: string; word?: string; originalWord?: string; isImported?: boolean },
  player: Player,
  turnNumber: number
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
    timestamp: Date.now(),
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
  turnNumber: number
): Violation | null {
  const word = rawWord.trim().toLowerCase();

  if (word.length < room.settings.minWordLength) {
    return {
      type: 'TOO_SHORT',
      message: `Word '${word}' is too short! Minimum length is ${room.settings.minWordLength} letters.`,
      offendingWord: word,
      playerId: player.id,
      playerName: player.name,
      turnNumber,
      timestamp: Date.now()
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
      timestamp: Date.now()
    };
  }

  if (Object.hasOwn(room.burnedWords, word)) {
    const orig = room.burnedWords[word];
    if (orig.isFormOfRoot) {
      return buildBurnedFormViolation(word, orig.isFormOfRoot, orig.formKind, orig, player, turnNumber);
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
      timestamp: Date.now(),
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
      forms: verified.allVerbForms.map((f) => f.toLowerCase())
    });
  }
  if (verified.familyRoot && verified.allFamilyForms?.length) {
    const rootLower = verified.familyRoot.toLowerCase();
    if (!roots.some((r) => r.root === rootLower && r.kind === (verified.formKind || 'family'))) {
      roots.push({
        root: rootLower,
        kind: verified.formKind || 'family',
        forms: verified.allFamilyForms.map((f) => f.toLowerCase())
      });
    }
  }
  return roots;
}

export function checkBurnedWordFamilies(
  room: RoomState,
  player: Player,
  verified: WordVerificationResult,
  turnNumber: number
): Violation | null {
  const word = verified.word.toLowerCase();
  const roots = collectVerificationRoots(verified);

  for (const family of roots) {
    const root = family.root.toLowerCase();

    if (family.kind === 'verb' && Object.hasOwn(room.burnedVerbRoots, root)) {
      const origVerb = room.burnedVerbRoots[root];
      return buildBurnedFormViolation(word, root, 'verb', origVerb, player, turnNumber);
    }

    if (room.burnedFormRoots && Object.hasOwn(room.burnedFormRoots, root)) {
      const origForm = room.burnedFormRoots[root];
      return buildBurnedFormViolation(word, root, origForm.formKind || family.kind, origForm, player, turnNumber);
    }

    for (const form of family.forms) {
      if (Object.hasOwn(room.burnedWords, form)) {
        const orig = room.burnedWords[form];
        return buildBurnedFormViolation(word, root, orig.formKind || family.kind, orig, player, turnNumber);
      }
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
  // 'simple': strict majority (>50%)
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

  // Everyone from the current player through the end of the current round gets their turn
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
  responseTimeMs?: number
): AppliedWordOutcome {
  const word = verified.word.toLowerCase().trim();
  const startLetter = room.currentLetter.toLowerCase();
  const endingLetter = word.charAt(word.length - 1).toLowerCase();
  const roots = collectVerificationRoots(verified);
  const primaryNonVerb = roots.find((r) => r.kind !== 'verb');

  const computedResponseMs =
    typeof responseTimeMs === 'number' && Number.isFinite(responseTimeMs)
      ? Math.max(200, Math.round(responseTimeMs))
      : room.turnStartTime > 0
      ? Math.max(200, Date.now() - room.turnStartTime)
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
    timestamp: Date.now(),
    definition: verified.definition,
    partOfSpeech: verified.partOfSpeech,
    verbRoot: verified.verbRoot,
    isVerb: verified.isVerb,
    familyRoot: verified.familyRoot || primaryNonVerb?.root,
    formKind: verified.formKind || primaryNonVerb?.kind || (verified.isVerb ? 'verb' : undefined),
    pointsEarned: scoreBreakdown.total,
    scoreBreakdown,
    responseTimeMs: computedResponseMs
  };

  room.chain.push(wordEntry);

  room.burnedWords[word] = {
    turn: turnNumber,
    playerId: player.id,
    playerName: player.name,
    word
  };

  if (!room.burnedFormRoots) {
    room.burnedFormRoots = {};
  }

  for (const family of roots) {
    const root = family.root.toLowerCase();
    if (family.kind === 'verb') {
      room.burnedVerbRoots[root] = {
        turn: turnNumber,
        playerId: player.id,
        playerName: player.name,
        originalWord: word,
        verbRoot: root,
        formKind: 'verb'
      };
    }

    if (!Object.hasOwn(room.burnedFormRoots, root)) {
      room.burnedFormRoots[root] = {
        turn: turnNumber,
        playerId: player.id,
        playerName: player.name,
        originalWord: word,
        verbRoot: root,
        formKind: family.kind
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
          formKind: family.kind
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
  room.currentLetter = endingLetter;

  if (markFinalRoundTurnCompleted(room, player.id)) {
    return {
      wordEntry,
      nextLetter: endingLetter,
      isGameOver: true
    };
  }

  room.currentTurnIndex = getNextPlayerIndex(room, room.currentTurnIndex);
  room.turnStartTime = Date.now();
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
  isGameOver?: boolean;
}

export function applyViolationToRoom(
  room: RoomState,
  player: Player,
  violation: Violation
): AppliedViolationOutcome {
  room.recentViolation = violation;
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

  room.currentTurnIndex = getNextPlayerIndex(room, room.currentTurnIndex);
  room.turnStartTime = Date.now();
  room.timeRemaining = room.settings.turnTimeLimit;

  return {
    accepted: false,
    violation,
    nextLetter: room.currentLetter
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

export function applyTimeoutToRoom(room: RoomState): AppliedViolationOutcome | { accepted: false } {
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
    timestamp: Date.now()
  };

  return applyViolationToRoom(room, currentPlayer, violation);
}

export function resetRoomForNewMatch(room: RoomState): void {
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
    room.burnedWords = importedBurnedWords;
    room.burnedVerbRoots = importedBurnedVerbs;
    room.burnedFormRoots = importedBurnedForms;
    room.chain = room.chain.filter((c) => c.isImported);
    room.currentLetter = room.importedMatchInfo.lastLetter || getRandomStartingLetter();
  } else {
    room.chain = [];
    room.burnedWords = {};
    room.burnedVerbRoots = {};
    room.burnedFormRoots = {};
    room.currentLetter = getRandomStartingLetter();
  }

  room.recentViolation = null;
  room.winner = null;
  room.gameOverReason = undefined;
  room.turnCount = 0;
  const now = Date.now();
  room.turnStartTime = now;
  room.timeRemaining = room.settings.turnTimeLimit;
  room.matchStartTime = now;
  room.matchTimeRemaining = room.settings.matchTimeLimit;
  room.isFinalRound = false;
  room.finalRoundRemainingIds = [];
  room.endMatchVote = null;
  room.endVoteUsageByPlayer = {};
  room.voteNotice = null;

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
