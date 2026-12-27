export type GameMode = 'sudden_death' | 'strikes' | 'casual';

export type EndVoteMajority = 'simple' | 'super' | 'unanimous';

export type CardPattern = 'none' | 'stripes' | 'dots' | 'grid' | 'waves' | 'chevrons';

export type AvatarFrame = 'rounded' | 'circle' | 'hex' | 'ring' | 'stamp';

export type SpeedTier = 'blitz' | 'swift' | 'steady' | 'slow';

export interface ScoreBreakdown {
  total: number;
  baseLength: number;
  speedBonus: number;
  speedTier: SpeedTier;
  stallPenalty: number;
  hardStartBonus: number;
  rareLetterBonus: number;
  trapEndingBonus: number;
  streakBonus: number;
  streakCount: number;
}

export type WordFormKind = 'verb' | 'noun' | 'adjective' | 'family';

export interface WordFamilyRoot {
  root: string;
  kind: WordFormKind;
  forms: string[];
}

export interface WordVerificationResult {
  isValid: boolean;
  word: string;
  definition?: string;
  partOfSpeech?: string;
  isVerb: boolean;
  verbRoot?: string;
  allVerbForms: string[];
  familyRoot?: string;
  formKind?: WordFormKind;
  allFamilyForms: string[];
  roots?: WordFamilyRoot[];
}

export interface GameSettings {
  turnTimeLimit: number; // in seconds: 0 for unlimited, 10, 15, 20, 30, 45
  matchTimeLimit: number; // total match limit in seconds: 0 for unlimited, or 60..7200
  gameMode: GameMode;
  maxStrikes: number; // 1 to 10 (default 3)
  minWordLength: number; // 2 to 10 (default 3)
  endVoteMajority: EndVoteMajority; // 'simple' (>50%), 'super' (2/3), 'unanimous' (100%)
  hostCanForceEnd: boolean; // if true, host can end match immediately without vote
  allowPlayerEndVotes: boolean; // if true, non-host players can propose end-match votes
  playerEndVoteLimit: number; // 0 = 60s cooldown only, 1..5 = max proposals per player per match
}

export interface Player {
  id: string;
  name: string;
  avatar: string; // Emoji, 'icon:<id>', or 'monogram:<AB>'
  color: string; // Hex color
  title?: string;
  cardPattern?: CardPattern;
  avatarFrame?: AvatarFrame;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  strikes: number;
  isEliminated: boolean;
  score: number;
  wordsPlayedCount: number;
  streak: number;
  bestStreak: number;
  totalResponseMs: number;
  longestWord?: string;
  trapCount?: number;
}

export interface WordEntry {
  word: string;
  playerId: string;
  playerName: string;
  playerAvatar?: string;
  playerColor: string;
  turnNumber: number;
  timestamp: number;
  definition?: string;
  partOfSpeech?: string;
  verbRoot?: string;
  isVerb: boolean;
  familyRoot?: string;
  formKind?: WordFormKind;
  isImported?: boolean; // Word imported from a previous match
  pointsEarned?: number;
  scoreBreakdown?: ScoreBreakdown;
  responseTimeMs?: number;
}

export type ViolationType =
  | 'WRONG_START_LETTER'
  | 'DUPLICATE_WORD'
  | 'VERB_FORM_BURNED'
  | 'WORD_FORM_BURNED'
  | 'INVALID_DICTIONARY_WORD'
  | 'TIMEOUT'
  | 'TOO_SHORT';

export interface Violation {
  type: ViolationType;
  message: string;
  offendingWord?: string;
  playerId: string;
  playerName: string;
  turnNumber: number;
  timestamp: number;
  // If duplicate or burned form:
  originalTurn?: number;
  originalPlayerName?: string;
  originalWord?: string;
  verbRoot?: string;
  familyRoot?: string;
  formKind?: WordFormKind;
}

export type RoomStatus = 'lobby' | 'playing' | 'game_over';

export interface BurnedWordRecord {
  turn: number;
  playerId: string;
  playerName: string;
  word: string; // The actual word that was played
  isFormOfRoot?: string; // If burned via root word family
  formKind?: WordFormKind;
  isImported?: boolean; // Carried over from imported previous match
}

export interface BurnedVerbRecord {
  turn: number;
  playerId: string;
  playerName: string;
  originalWord: string;
  verbRoot: string;
  formKind?: WordFormKind;
  isImported?: boolean;
}

export interface ImportedMatchInfo {
  totalImportedWords: number;
  lastWord?: string;
  lastLetter?: string;
  importedAt: number;
}

export interface ExportedGameData {
  version: '1.0';
  exportedAt: number;
  roomCode?: string;
  gameMode?: GameMode;
  totalWords: number;
  lastWord?: string;
  lastLetter?: string;
  chain: WordEntry[];
  burnedWords: Record<string, BurnedWordRecord>;
  burnedVerbRoots: Record<string, BurnedVerbRecord>;
  burnedFormRoots?: Record<string, BurnedVerbRecord>;
}

export type VoteChoice = 'yes' | 'no';

export interface EndMatchVote {
  proposedById: string;
  proposedByName: string;
  eligiblePlayerIds: string[];
  requiredVotes: number;
  votes: Record<string, VoteChoice>;
  startedAt: number;
  timeRemaining: number; // seconds remaining to vote
}

export interface Spectator {
  id: string;
  name: string;
  avatar: string;
  color: string;
  title?: string;
  cardPattern?: CardPattern;
  avatarFrame?: AvatarFrame;
  joinedAt: number;
}

export interface GameReaction {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  isSpectator?: boolean;
  timestamp: number;
}

export interface RoomState {
  code: string;
  status: RoomStatus;
  settings: GameSettings;
  hostId: string;
  players: Player[];
  spectators: Spectator[];
  currentTurnIndex: number;
  roundStartIndex: number;
  currentLetter: string;
  turnStartTime: number;
  timeRemaining: number;
  matchStartTime: number;
  matchTimeRemaining: number;
  isFinalRound: boolean;
  finalRoundRemainingIds: string[];
  endMatchVote: EndMatchVote | null;
  endVoteUsageByPlayer: Record<string, number>;
  voteNotice?: string | null;
  chain: WordEntry[];
  burnedWords: Record<string, BurnedWordRecord>;
  burnedVerbRoots: Record<string, BurnedVerbRecord>;
  burnedFormRoots?: Record<string, BurnedVerbRecord>;
  recentViolation: Violation | null;
  winner: Player | null;
  gameOverReason?: string;
  turnCount: number;
  importedMatchInfo?: ImportedMatchInfo | null;
}

export interface CreateRoomPayload {
  playerName: string;
  avatar: string;
  color: string;
  title?: string;
  cardPattern?: CardPattern;
  avatarFrame?: AvatarFrame;
  settings?: Partial<GameSettings>;
  importedGame?: ExportedGameData;
}

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
  avatar: string;
  color: string;
  title?: string;
  cardPattern?: CardPattern;
  avatarFrame?: AvatarFrame;
  asSpectator?: boolean;
  reconnectToken?: string;
}

export interface RejoinRoomPayload {
  roomCode: string;
  playerName: string;
  reconnectToken: string;
}

export interface SubmitWordPayload {
  word: string;
}

// Socket events contract
export interface ServerToClientEvents {
  'room:joined': (data: {
    player: Player | null;
    spectator?: Spectator;
    isSpectator?: boolean;
    roomState: RoomState;
    reconnectToken?: string;
  }) => void;
  'room:updated': (roomState: RoomState) => void;
  'room:error': (data: { message: string }) => void;
  'room:kicked': (data: { reason: string }) => void;
  'game:word_accepted': (data: { wordEntry: WordEntry; nextLetter: string; nextPlayer: Player }) => void;
  'game:violation': (violation: Violation) => void;
  'game:reaction': (reaction: GameReaction) => void;
  'game:over': (data: { winner: Player | null; reason: string; roomState: RoomState }) => void;
  'game:tick': (data: {
    timeRemaining: number;
    matchTimeRemaining: number;
    voteTimeRemaining?: number;
  }) => void;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: CreateRoomPayload,
    callback: (response: { success: boolean; roomCode?: string; reconnectToken?: string; error?: string }) => void
  ) => void;
  'room:join': (
    payload: JoinRoomPayload,
    callback: (response: { success: boolean; isSpectator?: boolean; reconnectToken?: string; error?: string }) => void
  ) => void;
  'room:rejoin': (
    payload: RejoinRoomPayload,
    callback: (response: { success: boolean; reconnectToken?: string; error?: string }) => void
  ) => void;
  'room:leave': () => void;
  'room:update_settings': (settings: Partial<GameSettings>) => void;
  'room:update_profile': (profile: {
    avatar?: string;
    color?: string;
    playerName?: string;
    title?: string;
    cardPattern?: CardPattern;
    avatarFrame?: AvatarFrame;
  }) => void;
  'room:toggle_ready': () => void;
  'room:start_game': () => void;
  'room:kick_player': (payload: { targetPlayerId: string }) => void;
  'room:transfer_host': (payload: { targetPlayerId: string }) => void;
  'room:join_as_player': () => void;
  'room:become_spectator': () => void;
  'room:import_game': (payload: { gameData: ExportedGameData }, callback: (response: { success: boolean; error?: string }) => void) => void;
  'room:clear_imported_game': () => void;
  'game:submit_word': (payload: SubmitWordPayload) => void;
  'game:react': (payload: { emoji: string }) => void;
  'game:end_match': () => void;
  'game:vote_end_match': (payload: { vote: VoteChoice }) => void;
  'game:restart': () => void;
}
