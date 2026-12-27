import type { GameSettings, ExportedGameData, CardPattern, AvatarFrame } from '@dict-game/shared';
import { CARD_PATTERNS, AVATAR_FRAMES } from '@dict-game/shared';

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
  if (input.hostCanForceEnd !== undefined) {
    if (typeof input.hostCanForceEnd !== 'boolean') throw new Error('Invalid hostCanForceEnd');
    result.hostCanForceEnd = input.hostCanForceEnd;
  }
  if (input.allowPlayerEndVotes !== undefined) {
    if (typeof input.allowPlayerEndVotes !== 'boolean') throw new Error('Invalid allowPlayerEndVotes');
    result.allowPlayerEndVotes = input.allowPlayerEndVotes;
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

  for (const name of ['burnedWords', 'burnedVerbRoots', 'burnedFormRoots'] as const) {
    if (name === 'burnedFormRoots' && data[name] === undefined) continue;
    const entries = Object.entries(object(data[name]));
    if (entries.length > 20000) throw new Error('Match file is too large');
    for (const [key, val] of entries) {
      if (!/^[a-z]{1,80}$/.test(key)) throw new Error('Invalid match word');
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
