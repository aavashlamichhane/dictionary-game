import type {
  GameSettings,
  ExportedGameData,
  CardPattern,
  AvatarFrame,
  MatchLogEvent
} from '@dict-game/shared';
import { CARD_PATTERNS, AVATAR_FRAMES, anonymizeGameOverReason } from '@dict-game/shared';
import { isKnownDictionaryWord } from './dictionary.js';

export function object(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
  return value as Record<string, any>;
}

export function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(label + ' is invalid');
  return value.trim();
}

export function settings(value: unknown): Partial<GameSettings> {
  const input = object(value ?? {});
  const result: Partial<GameSettings> = {};
  for (const [key, min, max] of [
    ['turnTimeLimit', 0, 300],
    ['matchTimeLimit', 0, 7200],
    ['maxStrikes', 1, 10],
    ['minWordLength', 2, 12],
    ['playerEndVoteLimit', 0, 5]
  ] as const) {
    if (input[key] !== undefined) {
      if (!Number.isInteger(input[key]) || input[key] < min || input[key] > max) throw new Error('Invalid ' + key);
      result[key] = input[key];
    }
  }
  if (input.gameMode !== undefined) {
    if (!['strikes', 'sudden_death', 'casual'].includes(input.gameMode)) throw new Error('Invalid game mode');
    result.gameMode = input.gameMode;
  }
  if (input.endVoteMajority !== undefined) {
    if (!['simple', 'super', 'unanimous'].includes(input.endVoteMajority)) {
      throw new Error('Invalid endVoteMajority');
    }
    result.endVoteMajority = input.endVoteMajority;
  }
  for (const boolKey of [
    'hostCanForceEnd',
    'allowPlayerEndVotes',
    'resetLetterAfterMissedLap',
    'collectTelemetry'
  ] as const) {
    if (input[boolKey] !== undefined) {
      if (typeof input[boolKey] !== 'boolean') throw new Error('Invalid ' + boolKey);
      result[boolKey] = input[boolKey];
    }
  }
  return result;
}

function optionalTitle(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error('Invalid title');
  const trimmed = value.trim();
  if (trimmed.length > 24) throw new Error('Title is too long');
  return trimmed;
}

function optionalPattern(value: unknown): CardPattern | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !(CARD_PATTERNS as readonly string[]).includes(value)) {
    throw new Error('Invalid card pattern');
  }
  return value as CardPattern;
}

function optionalFrame(value: unknown): AvatarFrame | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !(AVATAR_FRAMES as readonly string[]).includes(value)) {
    throw new Error('Invalid avatar frame');
  }
  return value as AvatarFrame;
}

export function profile(value: unknown) {
  const input = object(value);
  return {
    playerName: text(input.playerName, 'Player name', 40),
    avatar: input.avatar === undefined ? '🦊' : text(input.avatar, 'Avatar', 32),
    color: typeof input.color === 'string' && /^#[a-f0-9]{6}$/i.test(input.color) ? input.color : '#105666',
    title: optionalTitle(input.title),
    cardPattern: optionalPattern(input.cardPattern),
    avatarFrame: optionalFrame(input.avatarFrame),
    reconnectToken: typeof input.reconnectToken === 'string' && input.reconnectToken.length <= 128 ? input.reconnectToken : undefined
  };
}

export function partialProfile(value: unknown) {
  const input = object(value);
  const result: {
    playerName?: string;
    avatar?: string;
    color?: string;
    title?: string;
    cardPattern?: CardPattern;
    avatarFrame?: AvatarFrame;
  } = {};
  if (input.playerName !== undefined) result.playerName = text(input.playerName, 'Player name', 40);
  if (input.avatar !== undefined) result.avatar = text(input.avatar, 'Avatar', 32);
  if (input.color !== undefined) {
    if (typeof input.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(input.color)) {
      throw new Error('Invalid color');
    }
    result.color = input.color;
  }
  if (input.title !== undefined) result.title = optionalTitle(input.title) ?? '';
  if (input.cardPattern !== undefined) result.cardPattern = optionalPattern(input.cardPattern);
  if (input.avatarFrame !== undefined) result.avatarFrame = optionalFrame(input.avatarFrame);
  return result;
}

export function importedGame(value: unknown): ExportedGameData {
  const data = object(value);
  if (data.version !== '1.0' || !Array.isArray(data.chain) || data.chain.length > 5000) {
    throw new Error('Invalid match file');
  }

  for (const name of ['burnedWords', 'burnedVerbRoots', 'burnedFormRoots', 'burnedFamilyKeys'] as const) {
    if ((name === 'burnedFormRoots' || name === 'burnedFamilyKeys') && data[name] === undefined) continue;
    const entries = Object.entries(object(data[name]));
    if (entries.length > 20000) throw new Error('Match file is too large');
    for (const [key, val] of entries) {
      const keyPattern = name === 'burnedFamilyKeys' ? /^[a-z]+:[a-z]{1,80}$/ : /^[a-z]{1,80}$/;
      if (!keyPattern.test(key)) throw new Error('Invalid match word');
      const record = object(val);
      text(record.playerName, 'Player name', 100);
      text(record.playerId, 'Player ID', 100);
      if (!Number.isInteger(record.turn) || record.turn < 0) throw new Error('Invalid turn');
      text(name === 'burnedWords' ? record.word : record.originalWord, 'Word', 80);
      if (name !== 'burnedWords') text(record.verbRoot, 'Root word', 80);
      if (record.isFormOfRoot !== undefined) text(record.isFormOfRoot, 'Root word', 80);
      if (record.formKind !== undefined && !['verb', 'noun', 'adjective', 'family'].includes(record.formKind)) {
        throw new Error('Invalid formKind');
      }
    }
  }

  for (const val of data.chain) {
    const entry = object(val);
    if (!/^[a-z]{1,80}$/.test(text(entry.word, 'Word', 80))) throw new Error('Invalid word');
    for (const field of ['playerId', 'playerName', 'playerColor']) text(entry[field], field, 100);
    if (!Number.isInteger(entry.turnNumber) || !Number.isFinite(entry.timestamp) || typeof entry.isVerb !== 'boolean') {
      throw new Error('Invalid chain entry');
    }
    for (const field of ['definition', 'partOfSpeech', 'verbRoot', 'playerAvatar', 'familyRoot', 'formKind']) {
      if (entry[field] !== undefined && typeof entry[field] !== 'string') throw new Error('Invalid chain field');
    }
  }

  if (data.lastLetter !== undefined && (typeof data.lastLetter !== 'string' || !/^[a-z]$/.test(data.lastLetter))) {
    throw new Error('Invalid starting letter');
  }
  if (data.lastWord !== undefined) text(data.lastWord, 'Last word', 80);
  if (!Number.isFinite(data.exportedAt)) throw new Error('Invalid export timestamp');
  return data as unknown as ExportedGameData;
}

/**
 * Validates and sanitizes an anonymized Pass & Play MatchLogEvent[] payload before persisting to SQLite.
 * Ensures no arbitrary non-dictionary text or PII can enter the telemetry store.
 */
export function telemetryEventsPayload(value: unknown): MatchLogEvent[] {
  const input = object(value);
  if (!Array.isArray(input.events) || input.events.length < 2 || input.events.length > 2000) {
    throw new Error('Invalid telemetry events array');
  }

  const sanitized: MatchLogEvent[] = [];
  let matchId: string | null = null;

  for (const raw of input.events) {
    const ev = object(raw);
    const type = ev.type;
    if (type === 'match_start') {
      matchId = text(ev.matchId, 'matchId', 64);
      const validSettings = settings(ev.settings);
      sanitized.push({
        type: 'match_start',
        schemaVersion: '1.0',
        matchId,
        startedAt: Number.isFinite(ev.startedAt) ? Math.round(ev.startedAt) : Date.now(),
        mode: ev.mode === 'pass_and_play' ? 'pass_and_play' : 'online',
        lexiconVersion: text(ev.lexiconVersion, 'lexiconVersion', 40),
        rulesVersion: text(ev.rulesVersion, 'rulesVersion', 20),
        seed: Number.isInteger(ev.seed) ? ev.seed >>> 0 : 0,
        settings: {
          turnTimeLimit: validSettings.turnTimeLimit ?? 15,
          matchTimeLimit: validSettings.matchTimeLimit ?? 0,
          gameMode: validSettings.gameMode ?? 'strikes',
          maxStrikes: validSettings.maxStrikes ?? 3,
          minWordLength: validSettings.minWordLength ?? 3,
          resetLetterAfterMissedLap: validSettings.resetLetterAfterMissedLap ?? true,
          collectTelemetry: true,
          endVoteMajority: validSettings.endVoteMajority ?? 'simple',
          hostCanForceEnd: validSettings.hostCanForceEnd ?? false,
          allowPlayerEndVotes: validSettings.allowPlayerEndVotes ?? true,
          playerEndVoteLimit: validSettings.playerEndVoteLimit ?? 1
        },
        playerCount: Number.isInteger(ev.playerCount) && ev.playerCount >= 1 && ev.playerCount <= 16 ? ev.playerCount : 2,
        seats: Array.isArray(ev.seats)
          ? ev.seats.slice(0, 16).map((s: any, idx: number) => ({
              seatIndex: Number.isInteger(s?.seatIndex) ? s.seatIndex : idx,
              isBot: Boolean(s?.isBot)
            }))
          : [],
        importedWordCount: Number.isInteger(ev.importedWordCount) && ev.importedWordCount >= 0 ? ev.importedWordCount : 0,
        initialLetter: /^[a-z]$/i.test(String(ev.initialLetter || '')) ? String(ev.initialLetter).toLowerCase() : 'a'
      });
    } else if (type === 'turn') {
      if (!matchId) throw new Error('match_start must precede turn events');
      const outcome = ev.outcome;
      if (!['accepted', 'violation', 'timeout', 'pass'].includes(outcome)) throw new Error('Invalid turn outcome');
      const requiredLetter = String(ev.requiredLetter || '').toLowerCase();
      if (!/^[a-z]$/.test(requiredLetter)) throw new Error('Invalid requiredLetter');

      const word =
        outcome === 'accepted' && typeof ev.word === 'string' && isKnownDictionaryWord(ev.word)
          ? ev.word.toLowerCase().trim()
          : undefined;
      const submittedDictionaryWord =
        outcome === 'violation' &&
        typeof ev.submittedDictionaryWord === 'string' &&
        isKnownDictionaryWord(ev.submittedDictionaryWord)
          ? ev.submittedDictionaryWord.toLowerCase().trim()
          : null;

      sanitized.push({
        type: 'turn',
        matchId,
        turnNumber: Number.isInteger(ev.turnNumber) ? ev.turnNumber : 0,
        timestamp: Number.isFinite(ev.timestamp) ? Math.round(ev.timestamp) : Date.now(),
        seatIndex: Number.isInteger(ev.seatIndex) ? ev.seatIndex : 0,
        isBot: Boolean(ev.isBot),
        requiredLetter,
        outcome,
        elapsedMs: Number.isFinite(ev.elapsedMs) ? Math.max(0, Math.round(ev.elapsedMs)) : 0,
        timeToFirstKeystrokeMs:
          typeof ev.timeToFirstKeystrokeMs === 'number' && Number.isFinite(ev.timeToFirstKeystrokeMs)
            ? Math.max(0, Math.round(ev.timeToFirstKeystrokeMs))
            : null,
        typingDurationMs:
          typeof ev.typingDurationMs === 'number' && Number.isFinite(ev.typingDurationMs)
            ? Math.max(0, Math.round(ev.typingDurationMs))
            : null,
        scoreBefore: Number.isFinite(ev.scoreBefore) ? Math.round(ev.scoreBefore) : 0,
        scoreGapToLeader: Number.isFinite(ev.scoreGapToLeader) ? Math.round(ev.scoreGapToLeader) : 0,
        streakBefore: Number.isInteger(ev.streakBefore) ? ev.streakBefore : 0,
        strikesBefore: Number.isInteger(ev.strikesBefore) ? ev.strikesBefore : 0,
        isFinalRound: Boolean(ev.isFinalRound),
        burnedWordsBefore: Number.isInteger(ev.burnedWordsBefore) ? ev.burnedWordsBefore : 0,
        burnedFamiliesBefore: Number.isInteger(ev.burnedFamiliesBefore) ? ev.burnedFamiliesBefore : 0,
        remainingLegalStarts:
          Number.isInteger(ev.remainingLegalStarts) ? ev.remainingLegalStarts : undefined,
        remainingSpeakableStarts:
          Number.isInteger(ev.remainingSpeakableStarts) ? ev.remainingSpeakableStarts : undefined,
        word,
        wordLength: word ? word.length : undefined,
        endingLetter: word ? word.charAt(word.length - 1) : undefined,
        pointsEarned: Number.isFinite(ev.pointsEarned) ? Math.round(ev.pointsEarned) : undefined,
        scoreBreakdown: ev.scoreBreakdown && typeof ev.scoreBreakdown === 'object' ? ev.scoreBreakdown : undefined,
        familyIds: Array.isArray(ev.familyIds) ? ev.familyIds.filter((n: any) => Number.isInteger(n)).slice(0, 16) : undefined,
        isVerb: typeof ev.isVerb === 'boolean' ? ev.isVerb : undefined,
        tagsenseCount: Number.isInteger(ev.tagsenseCount) ? ev.tagsenseCount : undefined,
        wordnetTopic: Number.isInteger(ev.wordnetTopic) ? ev.wordnetTopic : undefined,
        violationType: typeof ev.violationType === 'string' ? (ev.violationType as any) : undefined,
        submittedDictionaryWord,
        originalTurn: Number.isInteger(ev.originalTurn) ? ev.originalTurn : null,
        forgettingLagTurns: Number.isInteger(ev.forgettingLagTurns) ? ev.forgettingLagTurns : null
      });
    } else if (type === 'letter_reset') {
      if (!matchId) throw new Error('match_start must precede letter_reset');
      const fromLetter = String(ev.fromLetter || '').toLowerCase();
      const toLetter = String(ev.toLetter || '').toLowerCase();
      if (!/^[a-z]$/.test(fromLetter) || !/^[a-z]$/.test(toLetter)) throw new Error('Invalid letter_reset');
      sanitized.push({
        type: 'letter_reset',
        matchId,
        turnNumber: Number.isInteger(ev.turnNumber) ? ev.turnNumber : 0,
        timestamp: Number.isFinite(ev.timestamp) ? Math.round(ev.timestamp) : Date.now(),
        fromLetter,
        toLetter,
        missedCount: Number.isInteger(ev.missedCount) ? ev.missedCount : 0
      });
    } else if (type === 'match_end') {
      if (!matchId) throw new Error('match_start must precede match_end');
      const allowedReasons = new Set([
        'last_player_standing',
        'final_round_complete',
        'match_time_expired',
        'ended_manually',
        'ended_by_vote',
        'all_others_left',
        'match_ended'
      ]);
      const safeReason =
        typeof ev.reason === 'string' && allowedReasons.has(ev.reason)
          ? ev.reason
          : anonymizeGameOverReason(typeof ev.reason === 'string' ? ev.reason : undefined);
      sanitized.push({
        type: 'match_end',
        matchId,
        endedAt: Number.isFinite(ev.endedAt) ? Math.round(ev.endedAt) : Date.now(),
        reason: safeReason,
        winnerSeatIndex: Number.isInteger(ev.winnerSeatIndex) ? ev.winnerSeatIndex : null,
        totalTurns: Number.isInteger(ev.totalTurns) ? ev.totalTurns : 0,
        totalAcceptedWords: Number.isInteger(ev.totalAcceptedWords) ? ev.totalAcceptedWords : 0,
        standings: Array.isArray(ev.standings)
          ? ev.standings.slice(0, 16).map((s: any, idx: number) => ({
              seatIndex: Number.isInteger(s?.seatIndex) ? s.seatIndex : idx,
              isBot: Boolean(s?.isBot),
              score: Number.isFinite(s?.score) ? Math.round(s.score) : 0,
              wordsPlayed: Number.isInteger(s?.wordsPlayed) ? s.wordsPlayed : 0,
              strikes: Number.isInteger(s?.strikes) ? s.strikes : 0,
              isEliminated: Boolean(s?.isEliminated),
              bestStreak: Number.isInteger(s?.bestStreak) ? s.bestStreak : 0,
              avgResponseMs: Number.isFinite(s?.avgResponseMs) ? Math.round(s.avgResponseMs) : null
            }))
          : []
      });
    }
  }

  if (!matchId) throw new Error('Missing match_start event');
  return sanitized;
}
