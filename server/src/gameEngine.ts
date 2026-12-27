import {
  RoomState,
  Player,
  WordEntry,
  Violation,
  GameSettings,
  ExportedGameData,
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
  applyMatchTimeExpiredToRoom,
  applyMatchEndedManuallyToRoom,
  triggerFinalRoundOnClockExpiry,
  markFinalRoundTurnCompleted,
  resetRoomForNewMatch
} from '@dict-game/shared';
import { verifyWord } from './dictionary.js';

export {
  getRandomStartingLetter,
  getActivePlayers,
  getNextPlayerIndex
};

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `WORD-${code}`;
}

export function applyImportedGame(room: RoomState, gameData: ExportedGameData): void {
  applyImportedGameToRoom(room, gameData);
}

export function clearImportedGame(room: RoomState): void {
  clearImportedGameFromRoom(room);
}

export function createInitialRoom(
  code: string,
  host: Player,
  settings: Partial<GameSettings> = {},
  importedGame?: ExportedGameData
): RoomState {
  return createInitialRoomState(code, host, settings, importedGame);
}

export interface WordValidationResult {
  accepted: boolean;
  wordEntry?: WordEntry;
  violation?: Violation;
  nextLetter?: string;
  isGameOver?: boolean;
}

export async function processWordSubmission(
  room: RoomState,
  player: Player,
  rawWord: string,
  responseTimeMs?: number
): Promise<WordValidationResult> {
  const turnIndex = room.currentTurnIndex;
  const word = rawWord.trim().toLowerCase();
  const capturedResponseMs =
    typeof responseTimeMs === 'number' && Number.isFinite(responseTimeMs)
      ? responseTimeMs
      : room.turnStartTime > 0
      ? Math.max(200, Date.now() - room.turnStartTime)
      : 4000;
  const turnNumber = ++room.turnCount;

  // 1-3. Length, starting letter, and already-burned exact word / pre-burned forms
  const prelimViolation = checkPrelimWordSubmission(room, player, word, turnNumber);
  if (prelimViolation) {
    return handleViolation(room, player, prelimViolation);
  }

  // 4. Verify in English dictionary & analyze morphological families
  const verified = await verifyWord(word, room.settings.minWordLength);
  if (
    room.turnCount !== turnNumber ||
    room.status !== 'playing' ||
    !player.isConnected ||
    room.currentTurnIndex !== turnIndex ||
    room.players[turnIndex]?.id !== player.id
  ) {
    return { accepted: false };
  }

  if (!verified.isValid) {
    return handleViolation(room, player, {
      type: 'INVALID_DICTIONARY_WORD',
      message: `'${word}' is not a valid English word in the dictionary!`,
      offendingWord: word,
      playerId: player.id,
      playerName: player.name,
      turnNumber: room.turnCount,
      timestamp: Date.now()
    });
  }

  // 5. Verb, noun singular/plural, and comparative/superlative root family checks
  const familyViolation = checkBurnedWordFamilies(room, player, verified, room.turnCount);
  if (familyViolation) {
    return handleViolation(room, player, familyViolation);
  }

  // 6. Accept word & burn all related word families
  const outcome = applyAcceptedWordToRoom(room, player, verified, room.turnCount, capturedResponseMs);
  return {
    accepted: true,
    wordEntry: outcome.wordEntry,
    nextLetter: outcome.nextLetter,
    isGameOver: outcome.isGameOver
  };
}

export function handleViolation(room: RoomState, player: Player, violation: Violation): WordValidationResult {
  return applyViolationToRoom(room, player, violation);
}

export function handleTimeout(room: RoomState): WordValidationResult {
  return applyTimeoutToRoom(room);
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

export function resetGame(room: RoomState): void {
  resetRoomForNewMatch(room);
}
