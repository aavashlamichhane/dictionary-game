import {
  RoomState,
  Player,
  WordEntry,
  Violation,
  GameSettings,
  ExportedGameData,
  WordVerificationResult,
  RuleRuntime,
  getRandomStartingLetter,
  getActivePlayers,
  getNextPlayerIndex,
  applyImportedGameToRoom,
  clearImportedGameFromRoom,
  createInitialRoomState,
  checkPrelimWordSubmission,
  checkBurnedWordFamilies,
  applyAcceptedWordToRoom,
  applyViolationToRoom,
  applyTimeoutToRoom,
  applyPassTurnToRoom,
  applyMatchTimeExpiredToRoom,
  applyMatchEndedManuallyToRoom,
  triggerFinalRoundOnClockExpiry,
  markFinalRoundTurnCompleted,
  resetRoomForNewMatch
} from '@dict-game/shared';
import { getLexiconVersion, verifyWordSync } from './dictionary.js';

export {
  getRandomStartingLetter,
  getActivePlayers,
  getNextPlayerIndex
};

export function generateRoomCode(random: () => number = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(random() * chars.length));
  }
  return `WORD-${code}`;
}

export function applyImportedGame(
  room: RoomState,
  gameData: ExportedGameData,
  runtime?: RuleRuntime
): void {
  applyImportedGameToRoom(room, gameData, runtime);
}

export function clearImportedGame(room: RoomState, runtime?: RuleRuntime): void {
  clearImportedGameFromRoom(room, runtime);
}

export function createInitialRoom(
  code: string,
  host: Player,
  settings: Partial<GameSettings> = {},
  importedGame?: ExportedGameData,
  runtime?: RuleRuntime
): RoomState {
  const room = createInitialRoomState(code, host, settings, importedGame, runtime);
  room.lexiconVersion = getLexiconVersion();
  return room;
}

export interface WordValidationResult {
  accepted: boolean;
  wordEntry?: WordEntry;
  violation?: Violation;
  verified?: WordVerificationResult;
  nextLetter?: string;
  letterReset?: { fromLetter: string; toLetter: string; missedCount: number };
  isGameOver?: boolean;
}

/**
 * Synchronous, zero-race word submission using the frozen lexicon artifact.
 */
export function processWordSubmissionSync(
  room: RoomState,
  player: Player,
  rawWord: string,
  responseTimeMs?: number,
  runtime?: RuleRuntime,
  timeToFirstKeystrokeMs?: number
): WordValidationResult {
  const now = runtime?.now ? runtime.now() : Date.now();
  const word = rawWord.trim().toLowerCase();
  const capturedResponseMs =
    typeof responseTimeMs === 'number' && Number.isFinite(responseTimeMs)
      ? responseTimeMs
      : room.turnStartTime > 0
      ? Math.max(200, now - room.turnStartTime)
      : 4000;
  const turnNumber = ++room.turnCount;

  // 1-3. Length, starting letter, and already-burned exact word / burned form check
  const prelimViolation = checkPrelimWordSubmission(room, player, word, turnNumber, runtime);
  if (prelimViolation) {
    return handleViolation(room, player, prelimViolation, runtime);
  }

  // 4. Synchronous lookup in frozen English lexicon with precomputed (lemma, POS) families
  const verified = verifyWordSync(word, room.settings.minWordLength);
  if (!verified.isValid) {
    return handleViolation(
      room,
      player,
      {
        type: 'INVALID_DICTIONARY_WORD',
        message: `'${word}' is not a valid English word in the dictionary!`,
        offendingWord: word,
        playerId: player.id,
        playerName: player.name,
        turnNumber: room.turnCount,
        timestamp: now
      },
      runtime
    );
  }

  // 5. Exact (lemma, POS) root family burn checks
  const familyViolation = checkBurnedWordFamilies(room, player, verified, room.turnCount, runtime);
  if (familyViolation) {
    return handleViolation(room, player, familyViolation, runtime);
  }

  // 6. Accept word & burn all related (lemma, POS) families
  const outcome = applyAcceptedWordToRoom(
    room,
    player,
    verified,
    room.turnCount,
    capturedResponseMs,
    runtime,
    timeToFirstKeystrokeMs
  );
  return {
    accepted: true,
    wordEntry: outcome.wordEntry,
    verified,
    nextLetter: outcome.nextLetter,
    isGameOver: outcome.isGameOver
  };
}

/**
 * Async-compatible wrapper around synchronous word submission.
 */
export async function processWordSubmission(
  room: RoomState,
  player: Player,
  rawWord: string,
  responseTimeMs?: number,
  runtime?: RuleRuntime,
  timeToFirstKeystrokeMs?: number
): Promise<WordValidationResult> {
  return processWordSubmissionSync(room, player, rawWord, responseTimeMs, runtime, timeToFirstKeystrokeMs);
}

export function handleViolation(
  room: RoomState,
  player: Player,
  violation: Violation,
  runtime?: RuleRuntime
): WordValidationResult {
  return applyViolationToRoom(room, player, violation, runtime);
}

export function handleTimeout(room: RoomState, runtime?: RuleRuntime): WordValidationResult {
  return applyTimeoutToRoom(room, runtime);
}

export function handlePassTurn(
  room: RoomState,
  player: Player,
  runtime?: RuleRuntime
): WordValidationResult {
  return applyPassTurnToRoom(room, player, runtime);
}

export function handleMatchTimeExpired(room: RoomState) {
  return applyMatchTimeExpiredToRoom(room);
}

export function handleMatchClockReachedZero(room: RoomState) {
  return triggerFinalRoundOnClockExpiry(room);
}

export function handleFinalRoundPlayerRemoved(room: RoomState, playerId: string) {
  return markFinalRoundTurnCompleted(room, playerId);
}

export function handleMatchEndedManually(room: RoomState, endedByName?: string) {
  return applyMatchEndedManuallyToRoom(room, endedByName);
}

export function resetGame(room: RoomState, runtime?: RuleRuntime): void {
  resetRoomForNewMatch(room, runtime);
  room.lexiconVersion = getLexiconVersion();
}
