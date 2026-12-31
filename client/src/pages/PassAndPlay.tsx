import React, { useState, useEffect, useRef } from 'react';
import {
  ALL_AVATARS,
  AVATAR_FRAMES,
  CARD_PATTERNS,
  CURATED_COLORS,
  MAX_PLAYERS,
  PLAYER_TITLES,
  RULES_VERSION,
  GameSettings,
  Player,
  RoomState,
  ExportedGameData,
  WordVerificationResult,
  CardPattern,
  AvatarFrame,
  MatchLogEvent,
  createInitialRoomState,
  createSeededRng,
  generateMatchSeed,
  checkPrelimWordSubmission,
  checkBurnedWordFamilies,
  applyAcceptedWordToRoom,
  applyViolationToRoom,
  applyTimeoutToRoom,
  applyPassTurnToRoom,
  triggerFinalRoundOnClockExpiry,
  applyMatchEndedManuallyToRoom,
  anonymizeGameOverReason,
  buildMatchLetterReport,
  rankPlayersForStandings
} from '@dict-game/shared';
import { Plus, Trash2, Play, Upload, AlertCircle, Users } from 'lucide-react';
import { GameBoard } from '../components/GameBoard.js';
import { GameOverModal } from '../components/GameOverModal.js';
import { Header } from '../components/Header.js';
import { PlayerAvatar } from '../components/PlayerAvatar.js';
import { PlayerCardEditor } from '../components/PlayerCardEditor.js';
import { MatchRulesForm } from '../components/MatchRulesForm.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { sounds } from '../utils/audio.js';
import { parseGameFile } from '../utils/gameStorage.js';

interface PassAndPlayProps {
  onBackToHome: () => void;
  onOpenRules: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: (event?: React.MouseEvent) => void;
}

interface LocalContenderDraft {
  name: string;
  avatar: string;
  color: string;
  title: string;
  cardPattern: CardPattern;
  avatarFrame: AvatarFrame;
}

function makeDefaultContender(idx: number): LocalContenderDraft {
  return {
    name: `Player ${idx + 1}`,
    avatar: ALL_AVATARS[idx % ALL_AVATARS.length],
    color: CURATED_COLORS[idx % CURATED_COLORS.length],
    title: PLAYER_TITLES[idx % PLAYER_TITLES.length],
    cardPattern: CARD_PATTERNS[(idx + 1) % CARD_PATTERNS.length],
    avatarFrame: AVATAR_FRAMES[idx % AVATAR_FRAMES.length]
  };
}

function makeLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const PassAndPlay: React.FC<PassAndPlayProps> = ({
  onBackToHome,
  onOpenRules,
  theme,
  onToggleTheme
}) => {
  const [inGame, setInGame] = useState(false);
  const [contenders, setContenders] = useState<LocalContenderDraft[]>([
    makeDefaultContender(0),
    makeDefaultContender(1)
  ]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [settings, setSettings] = useState<GameSettings>({
    turnTimeLimit: 15,
    matchTimeLimit: 0,
    gameMode: 'strikes',
    maxStrikes: 3,
    minWordLength: 3,
    resetLetterAfterMissedLap: true,
    collectTelemetry: true,
    endVoteMajority: 'simple',
    hostCanForceEnd: true,
    allowPlayerEndVotes: true,
    playerEndVoteLimit: 1
  });

  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [matchLogEvents, setMatchLogEvents] = useState<MatchLogEvent[]>([]);
  const [importedGame, setImportedGame] = useState<ExportedGameData | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'leave' | 'end_match' | null>(null);

  const submittingRef = useRef(false);
  const pausedByModalRef = useRef(false);
  const pausedAtRef = useRef<number | null>(null);
  const turnDeadlineRef = useRef<number | null>(null);
  const matchDeadlineRef = useRef<number | null>(null);
  const firstKeystrokeMsRef = useRef<number | null>(null);
  const rngRef = useRef<() => number>(Math.random);
  const matchEventsRef = useRef<MatchLogEvent[]>([]);
  const matchFinalizedRef = useRef(false);
  const lexiconVersionRef = useRef<string>('unknown');

  // Fetch lexicon version from /api/health once so Pass & Play logs match server version
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.lexiconVersion) lexiconVersionRef.current = data.lexiconVersion;
      })
      .catch(() => {
        // Ignore offline health probe errors
      });
  }, []);

  // Shift deadlines and turnStartTime cleanly when confirm dialog pauses/resumes Pass & Play
  useEffect(() => {
    const isNowPaused = confirmAction !== null;
    if (isNowPaused && !pausedByModalRef.current) {
      pausedByModalRef.current = true;
      pausedAtRef.current = Date.now();
    } else if (!isNowPaused && pausedByModalRef.current) {
      pausedByModalRef.current = false;
      const pausedAt = pausedAtRef.current;
      pausedAtRef.current = null;
      if (pausedAt !== null) {
        const pausedDuration = Math.max(0, Date.now() - pausedAt);
        if (turnDeadlineRef.current !== null) turnDeadlineRef.current += pausedDuration;
        if (matchDeadlineRef.current !== null) matchDeadlineRef.current += pausedDuration;
        setRoomState((prev) =>
          prev && prev.status === 'playing'
            ? { ...prev, turnStartTime: prev.turnStartTime + pausedDuration }
            : prev
        );
      }
    }
  }, [confirmAction]);

  const handleAddPlayer = () => {
    if (contenders.length < MAX_PLAYERS) {
      setContenders((prev) => [...prev, makeDefaultContender(prev.length)]);
    }
  };

  const handleRemovePlayer = (idx: number) => {
    if (contenders.length > 2) {
      setContenders((prev) => prev.filter((_, i) => i !== idx));
      if (editingIndex === idx) setEditingIndex(null);
    }
  };

  const updateContender = (idx: number, patch: Partial<LocalContenderDraft>) => {
    setContenders((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setImportError(null);

    try {
      const data = await parseGameFile(file);
      setImportedGame(data);
      sounds.playChime();
    } catch (err: any) {
      setImportError(err.message || 'Could not import match file');
      sounds.playError();
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  const clearImportedGame = () => {
    setImportedGame(null);
    setImportError(null);
  };

  const finalizeLocalMatch = (snapshot: RoomState) => {
    if (matchFinalizedRef.current || !snapshot.matchId) return;
    matchFinalizedRef.current = true;
    const ranked = rankPlayersForStandings(snapshot.players);
    const winnerIdx = snapshot.winner
      ? snapshot.players.findIndex((p) => p.id === snapshot.winner?.id)
      : -1;
    const acceptedCount = snapshot.chain.filter((e) => !e.isImported).length;

    matchEventsRef.current.push({
      type: 'match_end',
      matchId: snapshot.matchId,
      endedAt: Date.now(),
      reason: anonymizeGameOverReason(snapshot.gameOverReason),
      winnerSeatIndex: winnerIdx >= 0 ? winnerIdx : null,
      totalTurns: snapshot.turnCount,
      totalAcceptedWords: acceptedCount,
      standings: ranked.map((p) => ({
        seatIndex: snapshot.players.indexOf(p),
        isBot: Boolean(p.isBot),
        score: p.score,
        wordsPlayed: p.wordsPlayedCount,
        strikes: p.strikes,
        isEliminated: p.isEliminated,
        bestStreak: p.bestStreak || 0,
        avgResponseMs: p.wordsPlayedCount > 0 ? Math.round((p.totalResponseMs || 0) / p.wordsPlayedCount) : null
      }))
    });

    snapshot.matchReport = buildMatchLetterReport(snapshot.matchId, matchEventsRef.current);
    const finalEvents = [...matchEventsRef.current];
    setMatchLogEvents(finalEvents);

    if (snapshot.settings.collectTelemetry !== false) {
      fetch('/api/telemetry/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: finalEvents })
      }).catch(() => {
        // Ignore non-critical telemetry upload errors
      });
    }
  };

  const startMatch = () => {
    const now = Date.now();
    const matchId = makeLocalId();
    const matchSeed = generateMatchSeed();
    const rng = createSeededRng(matchSeed);
    rngRef.current = rng;
    matchFinalizedRef.current = false;
    firstKeystrokeMsRef.current = null;

    const players: Player[] = contenders.map((c, i) => ({
      id: `local-player-${i}`,
      name: c.name.trim() || `Player ${i + 1}`,
      avatar: c.avatar,
      color: c.color,
      title: c.title.trim() || undefined,
      cardPattern: c.cardPattern,
      avatarFrame: c.avatarFrame,
      isHost: i === 0,
      isBot: false,
      isReady: true,
      isConnected: true,
      strikes: 0,
      isEliminated: false,
      score: 0,
      wordsPlayedCount: 0,
      streak: 0,
      bestStreak: 0,
      totalResponseMs: 0
    }));

    const state = createInitialRoomState(
      'LOCAL-MATCH',
      players[0],
      settings,
      importedGame || undefined,
      { now: () => now, random: rng }
    );

    state.players = players;
    state.status = 'playing';
    state.turnStartTime = now;
    state.timeRemaining = settings.turnTimeLimit;
    state.matchStartTime = now;
    state.matchTimeRemaining = settings.matchTimeLimit;
    state.matchId = matchId;
    state.matchSeed = matchSeed;
    state.rulesVersion = RULES_VERSION;
    state.lexiconVersion = lexiconVersionRef.current;

    turnDeadlineRef.current = settings.turnTimeLimit > 0 ? now + settings.turnTimeLimit * 1000 : null;
    matchDeadlineRef.current = settings.matchTimeLimit > 0 ? now + settings.matchTimeLimit * 1000 : null;

    matchEventsRef.current = [
      {
        type: 'match_start',
        schemaVersion: '1.0',
        matchId,
        startedAt: now,
        mode: 'pass_and_play',
        lexiconVersion: lexiconVersionRef.current,
        rulesVersion: RULES_VERSION,
        seed: matchSeed,
        settings: { ...settings },
        playerCount: players.length,
        seats: players.map((p, idx) => ({ seatIndex: idx, isBot: Boolean(p.isBot) })),
        importedWordCount: state.importedMatchInfo?.totalImportedWords ?? 0,
        initialLetter: state.currentLetter
      }
    ];
    setMatchLogEvents([]);
    setRoomState(state);
    setInGame(true);
    sounds.playChime();
  };

  // Accurate deadline-based 200ms timer (restarted on every turn, paused cleanly on confirm modals)
  const hasAnyTimer =
    Boolean(roomState) &&
    ((roomState?.settings.turnTimeLimit ?? 0) > 0 || (roomState?.settings.matchTimeLimit ?? 0) > 0);

  useEffect(() => {
    if (!inGame || !roomState || roomState.status !== 'playing' || !hasAnyTimer) {
      return;
    }

    const timer = setInterval(() => {
      if (pausedByModalRef.current || submittingRef.current) return;
      const now = Date.now();

      setRoomState((prev) => {
        if (!prev || prev.status !== 'playing') return prev;

        const matchLimited = prev.settings.matchTimeLimit > 0;
        const turnLimited = prev.settings.turnTimeLimit > 0;

        let nextMatchTime = prev.matchTimeRemaining;
        let matchExpired = false;
        if (matchLimited && !prev.isFinalRound && matchDeadlineRef.current !== null) {
          nextMatchTime = Math.max(0, Math.ceil((matchDeadlineRef.current - now) / 1000));
          matchExpired = now >= matchDeadlineRef.current;
        }

        let nextTurnTime = prev.timeRemaining;
        let turnExpired = false;
        if (turnLimited && turnDeadlineRef.current !== null) {
          nextTurnTime = Math.max(0, Math.ceil((turnDeadlineRef.current - now) / 1000));
          turnExpired = now >= turnDeadlineRef.current;
        }

        const secondChanged =
          nextTurnTime !== prev.timeRemaining || nextMatchTime !== prev.matchTimeRemaining;

        if (secondChanged) {
          const turnUrgent = turnLimited && nextTurnTime > 0 && nextTurnTime <= 3;
          const matchUrgent = matchLimited && !prev.isFinalRound && nextMatchTime > 0 && nextMatchTime <= 5;
          if (turnUrgent || matchUrgent) {
            sounds.playTick(true);
          } else if (turnLimited && nextTurnTime > 0 && nextTurnTime <= 5) {
            sounds.playTick(false);
          }
        }

        if (matchLimited && !prev.isFinalRound && matchExpired) {
          matchDeadlineRef.current = null;
          const cloned = structuredClone(prev);
          cloned.matchTimeRemaining = 0;
          cloned.timeRemaining = nextTurnTime;
          const finalCheck = triggerFinalRoundOnClockExpiry(cloned);
          if (finalCheck.isGameOver) {
            finalizeLocalMatch(cloned);
            sounds.playVictory();
            return cloned;
          }
          if (turnLimited && turnExpired) {
            sounds.playError();
            const outcome = recordAndApplyLocalTimeout(cloned, now);
            if ('isGameOver' in outcome && outcome.isGameOver) {
              finalizeLocalMatch(cloned);
              sounds.playVictory();
            } else {
              resetLocalTurnDeadline(cloned, now);
            }
          }
          return cloned;
        }

        if (turnLimited && turnExpired) {
          sounds.playError();
          const cloned = structuredClone(prev);
          cloned.matchTimeRemaining = nextMatchTime;
          const outcome = recordAndApplyLocalTimeout(cloned, now);
          if ('isGameOver' in outcome && outcome.isGameOver) {
            finalizeLocalMatch(cloned);
            sounds.playVictory();
          } else {
            resetLocalTurnDeadline(cloned, now);
          }
          return cloned;
        }

        if (!secondChanged) return prev;
        return {
          ...prev,
          timeRemaining: nextTurnTime,
          matchTimeRemaining: nextMatchTime
        };
      });
    }, 200);

    return () => clearInterval(timer);
  }, [inGame, roomState?.status, hasAnyTimer]);

  const resetLocalTurnDeadline = (state: RoomState, now: number) => {
    state.turnStartTime = now;
    state.timeRemaining = state.settings.turnTimeLimit;
    firstKeystrokeMsRef.current = null;
    turnDeadlineRef.current =
      state.settings.turnTimeLimit > 0 ? now + state.settings.turnTimeLimit * 1000 : null;
  };

  const recordAndApplyLocalTimeout = (snapshot: RoomState, now: number) => {
    const activePlayer = snapshot.players[snapshot.currentTurnIndex];
    const seatIndex = snapshot.currentTurnIndex;
    const requiredLetter = snapshot.currentLetter.toLowerCase();
    const scoreBefore = activePlayer?.score ?? 0;
    const leaderScore = snapshot.players.reduce((m, p) => Math.max(m, p.score), 0);
    const streakBefore = activePlayer?.streak ?? 0;
    const strikesBefore = activePlayer?.strikes ?? 0;
    const isFinalRound = snapshot.isFinalRound;
    const burnedWordsBefore = Object.keys(snapshot.burnedWords).length;
    const burnedFamiliesBefore = Object.keys(snapshot.burnedFamilyKeys || {}).length;
    const ttkMs = firstKeystrokeMsRef.current;

    const outcome = applyTimeoutToRoom(snapshot, { now: () => now, random: rngRef.current });

    if (snapshot.matchId && 'violation' in outcome && outcome.violation) {
      matchEventsRef.current.push({
        type: 'turn',
        matchId: snapshot.matchId,
        turnNumber: outcome.violation.turnNumber,
        timestamp: now,
        seatIndex,
        isBot: Boolean(activePlayer?.isBot),
        requiredLetter,
        outcome: 'timeout',
        elapsedMs: snapshot.settings.turnTimeLimit * 1000,
        timeToFirstKeystrokeMs: ttkMs,
        typingDurationMs: null,
        scoreBefore,
        scoreGapToLeader: scoreBefore - leaderScore,
        streakBefore,
        strikesBefore,
        isFinalRound,
        burnedWordsBefore,
        burnedFamiliesBefore,
        violationType: 'TIMEOUT',
        submittedDictionaryWord: null,
        originalTurn: null,
        forgettingLagTurns: null
      });
      if (outcome.letterReset) {
        matchEventsRef.current.push({
          type: 'letter_reset',
          matchId: snapshot.matchId,
          turnNumber: outcome.violation.turnNumber,
          timestamp: now,
          fromLetter: outcome.letterReset.fromLetter,
          toLetter: outcome.letterReset.toLetter,
          missedCount: outcome.letterReset.missedCount
        });
      }
    }

    return outcome;
  };

  const handleTypingStart = () => {
    if (!roomState || roomState.status !== 'playing') return;
    if (firstKeystrokeMsRef.current !== null) return;
    firstKeystrokeMsRef.current =
      roomState.turnStartTime > 0 ? Math.max(0, Date.now() - roomState.turnStartTime) : 0;
  };

  const handlePassTurn = () => {
    if (!roomState || roomState.status !== 'playing' || roomState.settings.turnTimeLimit > 0) return;
    const now = Date.now();
    const snapshot = structuredClone(roomState);
    const curr = snapshot.players[snapshot.currentTurnIndex];
    const seatIndex = snapshot.currentTurnIndex;
    const requiredLetter = snapshot.currentLetter.toLowerCase();
    const scoreBefore = curr.score;
    const leaderScore = snapshot.players.reduce((m, p) => Math.max(m, p.score), 0);
    const burnedWordsBefore = Object.keys(snapshot.burnedWords).length;
    const burnedFamiliesBefore = Object.keys(snapshot.burnedFamilyKeys || {}).length;
    const elapsedMs = snapshot.turnStartTime > 0 ? Math.max(200, now - snapshot.turnStartTime) : 0;
    const ttkMs = firstKeystrokeMsRef.current;

    sounds.playError();
    const outcome = applyPassTurnToRoom(snapshot, curr, { now: () => now, random: rngRef.current });

    if (snapshot.matchId) {
      matchEventsRef.current.push({
        type: 'turn',
        matchId: snapshot.matchId,
        turnNumber: outcome.violation.turnNumber,
        timestamp: now,
        seatIndex,
        isBot: Boolean(curr.isBot),
        requiredLetter,
        outcome: 'pass',
        elapsedMs,
        timeToFirstKeystrokeMs: ttkMs,
        typingDurationMs: null,
        scoreBefore,
        scoreGapToLeader: scoreBefore - leaderScore,
        streakBefore: 0,
        strikesBefore: Math.max(0, curr.strikes - (snapshot.settings.gameMode === 'strikes' ? 1 : 0)),
        isFinalRound: snapshot.isFinalRound,
        burnedWordsBefore,
        burnedFamiliesBefore,
        violationType: 'PASSED_TURN',
        submittedDictionaryWord: null,
        originalTurn: null,
        forgettingLagTurns: null
      });
      if (outcome.letterReset) {
        matchEventsRef.current.push({
          type: 'letter_reset',
          matchId: snapshot.matchId,
          turnNumber: outcome.violation.turnNumber,
          timestamp: now,
          fromLetter: outcome.letterReset.fromLetter,
          toLetter: outcome.letterReset.toLetter,
          missedCount: outcome.letterReset.missedCount
        });
      }
    }

    if (outcome.isGameOver) {
      finalizeLocalMatch(snapshot);
      sounds.playVictory();
    } else {
      resetLocalTurnDeadline(snapshot, now);
    }
    setRoomState(snapshot);
  };

  const handleSubmitWord = async (rawWord: string) => {
    if (!roomState || roomState.status !== 'playing' || submittingRef.current) return;
    submittingRef.current = true;
    const now = Date.now();
    const responseTimeMs =
      roomState.turnStartTime > 0 ? Math.max(200, now - roomState.turnStartTime) : 4000;
    const ttkMs = firstKeystrokeMsRef.current;

    try {
      const word = rawWord.trim().toLowerCase();
      const snapshot = structuredClone(roomState);
      const curr = snapshot.players[snapshot.currentTurnIndex];
      const seatIndex = snapshot.currentTurnIndex;
      const requiredLetter = snapshot.currentLetter.toLowerCase();
      const scoreBefore = curr.score;
      const leaderScore = snapshot.players.reduce((m, p) => Math.max(m, p.score), 0);
      const streakBefore = curr.streak;
      const strikesBefore = curr.strikes;
      const isFinalRound = snapshot.isFinalRound;
      const burnedWordsBefore = Object.keys(snapshot.burnedWords).length;
      const burnedFamiliesBefore = Object.keys(snapshot.burnedFamilyKeys || {}).length;
      const turnNumber = ++snapshot.turnCount;

      const recordViolation = (
        violation: NonNullable<ReturnType<typeof checkPrelimWordSubmission>>,
        isDictWord: boolean,
        letterReset?: { fromLetter: string; toLetter: string; missedCount: number }
      ) => {
        if (!snapshot.matchId) return;
        const origTurn = typeof violation.originalTurn === 'number' ? violation.originalTurn : null;
        matchEventsRef.current.push({
          type: 'turn',
          matchId: snapshot.matchId,
          turnNumber: violation.turnNumber,
          timestamp: now,
          seatIndex,
          isBot: Boolean(curr.isBot),
          requiredLetter,
          outcome: 'violation',
          elapsedMs: responseTimeMs,
          timeToFirstKeystrokeMs: ttkMs,
          typingDurationMs: ttkMs !== null ? Math.max(0, responseTimeMs - ttkMs) : null,
          scoreBefore,
          scoreGapToLeader: scoreBefore - leaderScore,
          streakBefore,
          strikesBefore,
          isFinalRound,
          burnedWordsBefore,
          burnedFamiliesBefore,
          violationType: violation.type,
          submittedDictionaryWord: isDictWord ? word : null,
          originalTurn: origTurn,
          forgettingLagTurns: origTurn !== null ? Math.max(0, violation.turnNumber - origTurn) : null
        });
        if (letterReset) {
          matchEventsRef.current.push({
            type: 'letter_reset',
            matchId: snapshot.matchId,
            turnNumber: violation.turnNumber,
            timestamp: now,
            fromLetter: letterReset.fromLetter,
            toLetter: letterReset.toLetter,
            missedCount: letterReset.missedCount
          });
        }
      };

      const prelim = checkPrelimWordSubmission(snapshot, curr, word, turnNumber, {
        now: () => now,
        random: rngRef.current
      });
      if (prelim) {
        sounds.playError();
        const isDictWord =
          prelim.type === 'DUPLICATE_WORD' ||
          prelim.type === 'VERB_FORM_BURNED' ||
          prelim.type === 'WORD_FORM_BURNED';
        const outcome = applyViolationToRoom(snapshot, curr, prelim, {
          now: () => now,
          random: rngRef.current
        });
        recordViolation(prelim, isDictWord, outcome.letterReset);
        if (outcome.isGameOver) {
          finalizeLocalMatch(snapshot);
          sounds.playVictory();
        } else {
          resetLocalTurnDeadline(snapshot, now);
        }
        setRoomState(snapshot);
        return;
      }

      const res = await fetch(
        `/api/word/${encodeURIComponent(word)}?minLength=${encodeURIComponent(snapshot.settings.minWordLength)}`
      );
      if (!res.ok) {
        sounds.playError();
        return;
      }
      const data: WordVerificationResult = await res.json();
      if (data.lexiconVersion) {
        snapshot.lexiconVersion = data.lexiconVersion;
        lexiconVersionRef.current = data.lexiconVersion;
      }

      if (!data.isValid) {
        sounds.playError();
        const violation = {
          type: 'INVALID_DICTIONARY_WORD' as const,
          message: `'${word}' is not a valid English dictionary word.`,
          offendingWord: word,
          playerId: curr.id,
          playerName: curr.name,
          turnNumber,
          timestamp: now
        };
        const outcome = applyViolationToRoom(snapshot, curr, violation, {
          now: () => now,
          random: rngRef.current
        });
        recordViolation(violation, false, outcome.letterReset);
        if (outcome.isGameOver) {
          finalizeLocalMatch(snapshot);
          sounds.playVictory();
        } else {
          resetLocalTurnDeadline(snapshot, now);
        }
        setRoomState(snapshot);
        return;
      }

      const familyViolation = checkBurnedWordFamilies(snapshot, curr, data, turnNumber, {
        now: () => now,
        random: rngRef.current
      });
      if (familyViolation) {
        sounds.playError();
        const outcome = applyViolationToRoom(snapshot, curr, familyViolation, {
          now: () => now,
          random: rngRef.current
        });
        recordViolation(familyViolation, true, outcome.letterReset);
        if (outcome.isGameOver) {
          finalizeLocalMatch(snapshot);
          sounds.playVictory();
        } else {
          resetLocalTurnDeadline(snapshot, now);
        }
        setRoomState(snapshot);
        return;
      }

      const outcome = applyAcceptedWordToRoom(
        snapshot,
        curr,
        data,
        turnNumber,
        responseTimeMs,
        { now: () => now, random: rngRef.current },
        ttkMs ?? undefined
      );

      if (snapshot.matchId) {
        matchEventsRef.current.push({
          type: 'turn',
          matchId: snapshot.matchId,
          turnNumber: outcome.wordEntry.turnNumber,
          timestamp: now,
          seatIndex,
          isBot: Boolean(curr.isBot),
          requiredLetter,
          outcome: 'accepted',
          elapsedMs: outcome.wordEntry.responseTimeMs ?? responseTimeMs,
          timeToFirstKeystrokeMs: ttkMs,
          typingDurationMs:
            ttkMs !== null ? Math.max(0, (outcome.wordEntry.responseTimeMs ?? responseTimeMs) - ttkMs) : null,
          scoreBefore,
          scoreGapToLeader: scoreBefore - leaderScore,
          streakBefore,
          strikesBefore,
          isFinalRound,
          burnedWordsBefore,
          burnedFamiliesBefore,
          word: outcome.wordEntry.word,
          wordLength: outcome.wordEntry.word.length,
          endingLetter: outcome.wordEntry.word.charAt(outcome.wordEntry.word.length - 1),
          pointsEarned: outcome.wordEntry.pointsEarned,
          scoreBreakdown: outcome.wordEntry.scoreBreakdown,
          familyIds: data.familyIds,
          isVerb: outcome.wordEntry.isVerb,
          tagsenseCount: data.tagsenseCount,
          wordnetTopic: data.wordnetTopic
        });
      }

      if (outcome.isGameOver) {
        finalizeLocalMatch(snapshot);
        sounds.playVictory();
      } else {
        resetLocalTurnDeadline(snapshot, Date.now());
        sounds.playSuccess(outcome.wordEntry.scoreBreakdown?.streakCount || 1);
      }

      setRoomState((prev) => {
        if (!prev || prev.status !== 'playing') return prev;
        if (!snapshot.isFinalRound && snapshot.status === 'playing') {
          snapshot.matchTimeRemaining = prev.matchTimeRemaining;
        }
        return snapshot;
      });
    } catch {
      sounds.playError();
    } finally {
      submittingRef.current = false;
    }
  };

  const handleEndMatchNow = () => {
    setRoomState((prev) => {
      if (!prev || prev.status !== 'playing') return prev;
      const cloned = structuredClone(prev);
      applyMatchEndedManuallyToRoom(cloned);
      finalizeLocalMatch(cloned);
      return cloned;
    });
    sounds.playVictory();
  };

  const handleLeaveRequest = () => {
    if (inGame && roomState?.status === 'playing') {
      setConfirmAction('leave');
    } else {
      onBackToHome();
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col text-ink">
      <Header
        title="Pass & Play"
        onLeave={handleLeaveRequest}
        onOpenRules={onOpenRules}
        theme={theme}
        onToggleTheme={onToggleTheme}
        compactMobile={inGame}
      />

      <main
        className={`flex-1 max-w-6xl w-full mx-auto flex flex-col ${
          inGame
            ? 'px-2.5 sm:px-6 lg:px-8 py-2 sm:py-6'
            : 'px-4 sm:px-6 lg:px-8 py-5 sm:py-6'
        }`}
      >
        {!inGame ? (
          <div className="w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(340px,1fr)] gap-6 items-start animate-fade-in">
            {/* Left: Players Roster & Optional Saved Match */}
            <div className="space-y-5">
              <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-teal-text" />
                    <h2 className="ts-title text-lg text-ink">
                      Players ({contenders.length}/{MAX_PLAYERS})
                    </h2>
                  </div>
                  <span className="text-xs text-ink-muted">Click any token to customize</span>
                </div>

                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {contenders.map((c, idx) => (
                    <div key={idx} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingIndex(editingIndex === idx ? null : idx)}
                          aria-label={`Customize card for player ${idx + 1}`}
                          title="Customize player card"
                          className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
                        >
                          <PlayerAvatar
                            avatar={c.avatar}
                            name={c.name}
                            color={c.color}
                            frame={c.avatarFrame}
                            size="sm"
                          />
                        </button>

                        <input
                          type="text"
                          value={c.name}
                          onChange={(e) => updateContender(idx, { name: e.target.value })}
                          placeholder={`Player ${idx + 1}`}
                          maxLength={18}
                          aria-label={`Player ${idx + 1} name`}
                          className="flex-1 bg-board border border-line rounded-xl px-3.5 py-2 text-sm font-semibold text-ink focus:outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
                        />

                        {contenders.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePlayer(idx)}
                            aria-label={`Remove player ${idx + 1}`}
                            title="Remove player"
                            className="p-2 text-ink-muted hover:text-vermilion-dark hover:bg-vermilion-tint rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {editingIndex === idx && (
                        <div className="p-3.5 rounded-xl bg-board border border-line animate-fade-in">
                          <PlayerCardEditor
                            profile={c}
                            onChange={(patch) => updateContender(idx, patch)}
                            showNameInput={false}
                            compact
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {contenders.length < MAX_PLAYERS && (
                  <button
                    type="button"
                    onClick={handleAddPlayer}
                    className="w-full py-2.5 px-3 border border-dashed border-line hover:border-teal bg-board hover:bg-tray rounded-xl text-sm font-medium text-ink transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4 text-teal-text" />
                    <span>Add player ({contenders.length}/{MAX_PLAYERS})</span>
                  </button>
                )}
              </section>

              {importedGame ? (
                <div className="bg-vermilion-tint/60 border border-vermilion/35 rounded-2xl p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-sm font-semibold text-vermilion-dark">Resuming saved match</span>
                      <span className="text-xs font-mono text-vermilion-dark bg-surface/80 px-2 py-0.5 rounded tabular-nums">
                        {Object.keys(importedGame.burnedWords || {}).length} burned words
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted">
                      Past words and word families stay locked.
                      {importedGame.lastWord && (
                        <>
                          {' '}Starts with letter <strong className="text-ink">{importedGame.lastLetter?.toUpperCase() || ''}</strong>.
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearImportedGame}
                    className="text-xs font-medium text-vermilion-dark px-2.5 py-1.5 rounded-lg bg-surface border border-vermilion/30 hover:bg-tray shrink-0"
                  >
                    Clear
                  </button>
                </div>
              ) : (
                <div className="glass-card border-dashed rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium text-ink block">Continue a previous match?</span>
                    <span className="text-xs text-ink-muted">Import a .json export to keep past words burned.</span>
                  </div>
                  <label className="cursor-pointer h-9 px-3.5 bg-board hover:bg-tray text-sm font-medium text-ink border border-line rounded-lg inline-flex items-center gap-1.5 shrink-0">
                    <Upload className="w-3.5 h-3.5 text-teal-text" />
                    <span>{isImporting ? 'Importing...' : 'Import .json'}</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleFileImport}
                      disabled={isImporting}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {importError && (
                <div className="p-3 bg-vermilion-tint border border-vermilion/40 rounded-xl text-vermilion-dark text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}
            </div>

            {/* Right: Match Rules & Start */}
            <aside className="glass-panel rounded-2xl p-5 sm:p-6 space-y-6">
              <div className="pb-3 border-b border-line">
                <h2 className="text-base font-semibold text-ink">Match rules</h2>
              </div>

              <MatchRulesForm
                settings={settings}
                editable={true}
                onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
              />

              <div className="pt-2 border-t border-line">
                <button type="button" onClick={startMatch} className="ts-button w-full py-3 text-base">
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start Pass &amp; Play</span>
                </button>
              </div>
            </aside>
          </div>
        ) : (
          roomState && (
            <>
              <GameBoard
                roomState={roomState}
                currentPlayer={roomState.players[roomState.currentTurnIndex]}
                onSubmitWord={handleSubmitWord}
                onTypingStart={handleTypingStart}
                onPassTurn={handlePassTurn}
                canEndMatch={true}
                isPaused={confirmAction !== null}
                onRequestEndMatch={() => setConfirmAction('end_match')}
                isPassAndPlay
              />

              {roomState.status === 'game_over' && (
                <GameOverModal
                  roomState={roomState}
                  localLogEvents={matchLogEvents}
                  isHost={true}
                  onRestart={startMatch}
                  onLeave={onBackToHome}
                />
              )}
            </>
          )
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmAction === 'leave'}
        title="Leave Pass & Play match?"
        description="Your current word chain and scores will be discarded if you leave now. Are you sure?"
        confirmLabel="Yes, leave match"
        cancelLabel="Keep playing"
        onConfirm={() => {
          setConfirmAction(null);
          onBackToHome();
        }}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        isOpen={confirmAction === 'end_match'}
        title="End match now?"
        description="This finishes the game immediately and shows final standings, awards, and the option to export the match. Are you sure?"
        confirmLabel="Yes, end match"
        cancelLabel="Keep playing"
        onConfirm={() => {
          setConfirmAction(null);
          handleEndMatchNow();
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
