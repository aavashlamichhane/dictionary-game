import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  RoomState,
  Player,
  GameReaction,
  QUICK_REACTIONS,
  getNextPlayerIndex,
  calculateWordScore,
  getSpeedEvaluation,
  getHardStartBonus,
  getTrapEndingBonus,
  rankPlayersForStandings
} from '@dict-game/shared';
import {
  Send,
  Clock,
  Timer,
  Skull,
  AlertCircle,
  CheckCircle2,
  WifiOff,
  Flame,
  Zap,
  ArrowRight,
  ArrowUp,
  Lock,
  Flag,
  Eye,
  Crown,
  UserX,
  RefreshCw,
  SkipForward
} from 'lucide-react';
import { ViolationBanner } from './ViolationBanner.js';
import { WordChain } from './WordChain.js';
import { PlayerAvatar, getCardPatternStyle, hexToRgba } from './PlayerAvatar.js';
import { SlidingTabs } from './SlidingTabs.js';
import { EmojiGraphic } from './EmojiGraphic.js';
import { sounds } from '../utils/audio.js';

/**
 * Isolated turn clock + live pace meter leaf component.
 * Uses pure GPU-composited CSS scaleX animation for the progress bar and a
 * local 500ms pace-tier check so the rest of GameBoard (and WordChain) NEVER
 * re-renders while scrolling or waiting.
 */
const TurnPaceStrip: React.FC<{
  turnKey: string;
  turnTimeLimit: number;
  turnRemaining: number;
  isPlaying: boolean;
  isPaused: boolean;
}> = React.memo(({ turnKey, turnTimeLimit, turnRemaining, isPlaying, isPaused }) => {
  const accumulatedMsRef = useRef<number>(0);
  const lastTickRef = useRef<number>(Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    accumulatedMsRef.current = 0;
    lastTickRef.current = Date.now();
    setElapsedSec(0);
  }, [turnKey]);

  useEffect(() => {
    if (!isPlaying || isPaused) return;
    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      accumulatedMsRef.current += now - lastTickRef.current;
      lastTickRef.current = now;
      setElapsedSec(accumulatedMsRef.current / 1000);
    }, 500);
    return () => clearInterval(id);
  }, [isPlaying, isPaused, turnKey]);

  const liveSpeed = getSpeedEvaluation(elapsedSec * 1000, turnTimeLimit);
  const isTurnUrgent = turnTimeLimit > 0 && turnRemaining <= 5;
  const isTurnCritical = turnTimeLimit > 0 && turnRemaining <= 3;

  const paceLabel = isPaused
    ? 'Paused'
    : liveSpeed.tier === 'blitz'
    ? `Blitz +${liveSpeed.speedBonus}`
    : liveSpeed.tier === 'swift'
    ? `Swift +${liveSpeed.speedBonus}`
    : liveSpeed.tier === 'steady'
    ? `Steady +${liveSpeed.speedBonus}`
    : turnTimeLimit > 0
    ? 'Slow (-25% length)'
    : 'Relaxed (no clock)';

  const paceStyle = isPaused
    ? 'bg-ochre-tint text-ochre-dark border-ochre/40'
    : liveSpeed.tier === 'blitz'
    ? 'bg-felt-tint text-felt-dark border-felt/35'
    : liveSpeed.tier === 'swift'
    ? 'bg-teal-tint text-teal-text border-teal/30'
    : liveSpeed.tier === 'steady'
    ? 'bg-ochre-tint text-ochre-dark border-ochre/30'
    : turnTimeLimit > 0
    ? 'bg-vermilion-tint text-vermilion-dark border-vermilion/35'
    : 'bg-surface text-ink-muted border-line';

  return (
    <div className="space-y-1 sm:space-y-2 bg-board border border-line rounded-xl px-2.5 py-1.5 sm:p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0">
          <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-felt shrink-0" />
          <span className="hidden sm:inline text-ink-muted">Pace bonus:</span>
          <span className={`text-[11px] sm:text-xs font-semibold px-2 py-0.5 rounded-md border tabular-nums truncate ${paceStyle}`}>
            {paceLabel}
          </span>
        </div>

        {turnTimeLimit > 0 ? (
          <span
            className={`inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums shrink-0 ${
              isPaused
                ? 'text-ochre-dark'
                : isTurnCritical
                ? 'text-vermilion-dark animate-pulse'
                : isTurnUrgent
                ? 'text-vermilion-dark'
                : 'text-ink'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{turnRemaining}s</span>
          </span>
        ) : (
          <span className="text-xs text-ink-muted tabular-nums shrink-0">
            {Math.floor(elapsedSec)}s
          </span>
        )}
      </div>

      {turnTimeLimit > 0 && (
        <div className="w-full h-1.5 sm:h-2 bg-tray rounded-full overflow-hidden">
          <div
            key={`bar-${turnKey}-${turnTimeLimit}`}
            className={`h-full w-full rounded-full transition-colors duration-300 ${
              isPlaying ? 'animate-turn-drain' : ''
            } ${
              isPaused
                ? 'bg-ochre'
                : isTurnCritical
                ? 'bg-vermilion'
                : isTurnUrgent
                ? 'bg-ochre'
                : 'bg-felt'
            }`}
            style={
              isPlaying
                ? {
                    animationDuration: `${turnTimeLimit}s`,
                    animationPlayState: isPaused ? 'paused' : 'running'
                  }
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
});

const AnimatedScore: React.FC<{ value: number; className?: string }> = ({ value, className }) => {
  const [displayed, setDisplayed] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === value) return;
    prevRef.current = value;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setDisplayed(value);
      return;
    }

    const duration = 420;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(startVal + (value - startVal) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={className}>{displayed}</span>;
};

interface GameBoardProps {
  roomState: RoomState;
  currentPlayer: Player | null;
  isSpectator?: boolean;
  onSubmitWord: (word: string) => void;
  onTypingStart?: () => void;
  onPassTurn?: () => void;
  onRequestEndMatch?: () => void;
  canEndMatch?: boolean;
  endMatchDisabledLabel?: string;
  reactions?: GameReaction[];
  onSendReaction?: (emoji: string) => void;
  onRequestKick?: (targetId: string, targetName: string) => void;
  onRequestTransferHost?: (targetId: string, targetName: string) => void;
  isPaused?: boolean;
  isPassAndPlay?: boolean;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const GameBoard: React.FC<GameBoardProps> = ({
  roomState,
  currentPlayer,
  isSpectator = false,
  onSubmitWord,
  onTypingStart,
  onPassTurn,
  onRequestEndMatch,
  canEndMatch = false,
  endMatchDisabledLabel,
  reactions = [],
  onSendReaction,
  onRequestKick,
  onRequestTransferHost,
  isPaused = false,
  isPassAndPlay = false
}) => {
  const [wordInput, setWordInput] = useState('');
  const [rosterView, setRosterView] = useState<'order' | 'rank'>('order');
  const [mobilePanel, setMobilePanel] = useState<'chain' | 'players'>('chain');
  const [reactCooling, setReactCooling] = useState(false);
  const [dismissedViolationTs, setDismissedViolationTs] = useState<number | null>(null);
  const [isComposerOffscreen, setIsComposerOffscreen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const boardTopRef = useRef<HTMLElement>(null);
  const composerAnchorRef = useRef<HTMLDivElement>(null);
  const prevTurnKeyRef = useRef<string>('');
  const localTurnStartRef = useRef<number>(Date.now());
  const typedThisTurnRef = useRef<boolean>(false);

  const isBoardPaused = isPaused || Boolean(roomState.endMatchVote);
  const isHost = Boolean(currentPlayer?.isHost);
  const activePlayer = roomState.players[roomState.currentTurnIndex];
  const isMyTurn = !isSpectator && (isPassAndPlay || activePlayer?.id === currentPlayer?.id);
  const currentLetter = roomState.currentLetter.toUpperCase();
  const currentLetterLower = roomState.currentLetter.toLowerCase();
  const minLen = roomState.settings.minWordLength || 3;

  const nextPlayerIdx = getNextPlayerIndex(roomState, roomState.currentTurnIndex);
  const nextPlayer =
    nextPlayerIdx !== roomState.currentTurnIndex ? roomState.players[nextPlayerIdx] : undefined;
  const isUpNext = !isSpectator && !isPassAndPlay && !isMyTurn && nextPlayer?.id === currentPlayer?.id;

  const handleQuickReact = (emoji: string) => {
    if (!onSendReaction || reactCooling) return;
    onSendReaction(emoji);
    setReactCooling(true);
    setTimeout(() => setReactCooling(false), 1500);
  };

  const turnKey = `${roomState.turnCount}-${roomState.currentTurnIndex}-${activePlayer?.id || ''}`;

  // Reset local turn stopwatch & typing-start marker whenever the turn advances
  useEffect(() => {
    localTurnStartRef.current = Date.now();
    typedThisTurnRef.current = false;
  }, [turnKey]);

  // Observe whether the active play composer has scrolled out of view (drives mobile floating HUD)
  useEffect(() => {
    const target = composerAnchorRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsComposerOffscreen(!entry.isIntersecting && entry.boundingClientRect.bottom < 80);
      },
      { threshold: 0 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const scrollToBoardAndFocus = (shouldFocus = true) => {
    if (boardTopRef.current) {
      boardTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (shouldFocus && isMyTurn && !isBoardPaused) {
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 180);
    }
  };

  // Auto-focus and play turn-start sound when it becomes your turn
  useEffect(() => {
    if (isMyTurn && roomState.status === 'playing' && prevTurnKeyRef.current !== turnKey) {
      prevTurnKeyRef.current = turnKey;
      if (!isPassAndPlay) {
        sounds.playTurnStart();
        // If user was scrolled down browsing history on mobile when their turn began, bring board back
        if (window.innerWidth < 1024 && window.scrollY > 80) {
          boardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [isMyTurn, isPassAndPlay, roomState.status, turnKey]);

  // Keep mobile keyboard framing clean when user taps the word input while scrolled slightly
  const handleInputFocus = () => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    if (window.scrollY > 40) {
      boardTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Update browser tab title on your turn
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isPassAndPlay && roomState.status === 'playing' && isMyTurn) {
      document.title = `Your turn (${currentLetter}) — WordChain`;
    } else {
      document.title = 'WordChain — Multiplayer Word Game';
    }
    return () => {
      document.title = 'WordChain — Multiplayer Word Game';
    };
  }, [isMyTurn, isPassAndPlay, roomState.status, currentLetter]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = wordInput.trim().toLowerCase();
    if (!clean || !isMyTurn || roomState.status !== 'playing' || isBoardPaused) return;

    onSubmitWord(clean);
    setWordInput('');
    if (isPassAndPlay) {
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  // Live estimated score preview (recomputes only when typing or on 1s clock ticks)
  const cleanDraft = wordInput.trim().toLowerCase();
  const draftStartsRight = cleanDraft.length > 0 && cleanDraft.charAt(0) === currentLetterLower;
  const draftEndingLetter = cleanDraft.length >= minLen ? cleanDraft.charAt(cleanDraft.length - 1) : '';
  const draftTrapBonus = draftEndingLetter !== '' ? getTrapEndingBonus(draftEndingLetter) : 0;
  const draftIsTrapEnd = draftTrapBonus > 0;

  const liveEstimate = useMemo(() => {
    if (!isMyTurn || !draftStartsRight || cleanDraft.length < minLen || !activePlayer) return null;
    const approxElapsed = Math.max(200, Date.now() - localTurnStartRef.current);
    return calculateWordScore({
      word: cleanDraft,
      startLetter: currentLetterLower,
      responseTimeMs: approxElapsed,
      turnTimeLimit: roomState.settings.turnTimeLimit,
      nextStreak: (activePlayer.streak || 0) + 1
    });
  }, [
    isMyTurn,
    draftStartsRight,
    cleanDraft,
    minLen,
    activePlayer,
    currentLetterLower,
    roomState.timeRemaining,
    roomState.settings.turnTimeLimit
  ]);

  const hardStartBonus = getHardStartBonus(currentLetterLower);
  const isOpponentTyping =
    !isMyTurn && !isPassAndPlay && Boolean(activePlayer && roomState.typingPlayerId === activePlayer.id);

  const maxTurnTime = roomState.settings.turnTimeLimit;
  const turnRemaining = roomState.timeRemaining;
  const isTurnUrgent = maxTurnTime > 0 && turnRemaining <= 5;
  const isTurnCritical = maxTurnTime > 0 && turnRemaining <= 3;

  const hasMatchTimer = roomState.settings.matchTimeLimit > 0;
  const matchRemaining = roomState.matchTimeRemaining;
  const isFinalRound = Boolean(roomState.isFinalRound);
  const finalRoundTurnsLeft = roomState.finalRoundRemainingIds?.length || 0;
  const isMatchLow = hasMatchTimer && !isFinalRound && matchRemaining <= 60;
  const isMatchCritical = hasMatchTimer && !isFinalRound && matchRemaining <= 15;
  const isTensionHigh = !isBoardPaused && (isTurnCritical || isMatchCritical || isFinalRound);

  const burnedCount = Object.keys(roomState.burnedWords || {}).length;
  const latestPlay = useMemo(() => {
    for (let i = roomState.chain.length - 1; i >= 0; i--) {
      if (!roomState.chain[i].isImported) return roomState.chain[i];
    }
    return null;
  }, [roomState.chain]);

  const activeViolation =
    roomState.recentViolation && roomState.recentViolation.timestamp !== dismissedViolationTs
      ? roomState.recentViolation
      : null;

  const displayedPlayers = useMemo(() => {
    if (rosterView === 'rank') return rankPlayersForStandings(roomState.players);
    return roomState.players;
  }, [rosterView, roomState.players]);

  const renderPlayersRoster = (compactList = false) => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">
          Players ({roomState.players.length})
        </h3>
        <SlidingTabs
          ariaLabel="Player roster sort"
          value={rosterView}
          onChange={setRosterView}
          size="xs"
          options={[
            { id: 'order', label: 'Turns' },
            { id: 'rank', label: 'Rank' }
          ]}
        />
      </div>

      <div className={`space-y-1.5 ${compactList ? 'max-h-[340px]' : 'max-h-60'} overflow-y-auto pr-1`}>
        {displayedPlayers.map((p, idx) => {
          const isActive = p.id === activePlayer?.id;
          const isNext = !isActive && nextPlayer?.id === p.id && !p.isEliminated;
          const isSelf = !isSpectator && !isPassAndPlay && p.id === currentPlayer?.id;
          const isReconnecting = !p.isConnected && !p.isEliminated;
          const canModerate = !isPassAndPlay && isHost && !isSelf;
          const hasFinalTurnPending =
            isFinalRound && (roomState.finalRoundRemainingIds || []).includes(p.id);

          return (
            <div
              key={p.id}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                isActive
                  ? 'bg-teal-tint/60 border-teal'
                  : p.isEliminated
                  ? 'bg-board/40 border-line/60 opacity-50'
                  : isReconnecting
                  ? 'bg-vermilion-tint/50 border-vermilion/40'
                  : 'bg-board border-line'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {rosterView === 'rank' && (
                  <span className="font-mono text-xs font-bold text-ink-muted w-5 shrink-0 tabular-nums">
                    #{idx + 1}
                  </span>
                )}
                <PlayerAvatar
                  avatar={p.avatar}
                  name={p.name}
                  color={p.color}
                  frame={p.avatarFrame}
                  size="xs"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-sm font-semibold truncate max-w-[110px] ${
                        p.isEliminated ? 'line-through text-ink-muted' : 'text-ink'
                      }`}
                    >
                      {p.name}
                    </span>
                    {isSelf && <span className="text-[11px] text-ink-muted">(You)</span>}
                    {isActive && (
                      <span className="w-2 h-2 rounded-full bg-teal shrink-0" title="Active turn" />
                    )}
                    {isNext && (
                      <span className="text-[11px] font-medium text-felt-dark bg-felt-tint px-1.5 rounded">
                        Next
                      </span>
                    )}
                    {hasFinalTurnPending && !isActive && (
                      <span className="text-[11px] font-medium text-ochre-dark bg-ochre-tint px-1.5 rounded">
                        Final turn
                      </span>
                    )}
                    {isReconnecting && (
                      <WifiOff className="w-3.5 h-3.5 text-vermilion shrink-0" aria-label="Reconnecting" />
                    )}
                    {p.isEliminated && <Skull className="w-3.5 h-3.5 text-vermilion shrink-0" />}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-ink-muted tabular-nums">
                    <span>
                      {p.wordsPlayedCount} {p.wordsPlayedCount === 1 ? 'word' : 'words'}
                    </span>
                    {(p.streak || 0) >= 2 && !p.isEliminated && (
                      <span className="inline-flex items-center gap-0.5 text-ochre-dark font-semibold">
                        <Flame className="w-3 h-3" />
                        {p.streak}x
                      </span>
                    )}
                    {roomState.settings.gameMode === 'strikes' && !p.isEliminated && (
                      <span className="inline-flex items-center gap-0.5">
                        {Array.from({ length: roomState.settings.maxStrikes }).map((_, i) => (
                          <span
                            key={i}
                            className={`w-1.5 h-1.5 rounded-full ${
                              i < p.strikes ? 'bg-vermilion' : 'bg-line'
                            }`}
                          />
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {canModerate && !p.isEliminated && p.isConnected && onRequestTransferHost && (
                  <button
                    type="button"
                    onClick={() => onRequestTransferHost(p.id, p.name)}
                    title={`Make ${p.name} host`}
                    aria-label={`Transfer host to ${p.name}`}
                    className="w-6 h-6 rounded-md bg-surface/80 hover:bg-ochre-tint text-ink-muted hover:text-ochre-dark border border-line inline-flex items-center justify-center transition-colors"
                  >
                    <Crown className="w-3 h-3" />
                  </button>
                )}
                {canModerate && onRequestKick && (
                  <button
                    type="button"
                    onClick={() => onRequestKick(p.id, p.name)}
                    title={`Kick ${p.name}`}
                    aria-label={`Kick ${p.name}`}
                    className="w-6 h-6 rounded-md bg-surface/80 hover:bg-vermilion-tint text-ink-muted hover:text-vermilion-dark border border-line inline-flex items-center justify-center transition-colors"
                  >
                    <UserX className="w-3 h-3" />
                  </button>
                )}
                <span className="font-mono text-sm font-bold text-ink tabular-nums min-w-[30px] text-right">
                  <AnimatedScore value={p.score} />
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderReactionsStrip = (compact = false) =>
    onSendReaction ? (
      <div
        className={`flex items-center justify-between gap-2 ${
          compact
            ? 'glass-panel-scroll rounded-xl px-2.5 py-1.5'
            : 'flex-wrap pt-1'
        }`}
      >
        <span className="text-xs text-ink-muted shrink-0">React</span>
        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap justify-end">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={reactCooling}
              onClick={() => handleQuickReact(emoji)}
              aria-label={`Send ${emoji} reaction`}
              className={`${
                compact ? 'h-8 w-9 rounded-lg' : 'h-9 w-10 rounded-xl'
              } glass-pill inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                reactCooling ? 'opacity-55 cursor-not-allowed' : ''
              }`}
            >
              <EmojiGraphic emoji={emoji} sizePx={compact ? 18 : 20} />
            </button>
          ))}
        </div>
      </div>
    ) : null;

  const floatingHud =
    isComposerOffscreen && roomState.status === 'playing' && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed top-2 inset-x-2.5 z-50 lg:hidden pointer-events-none">
            <div
              className={`pointer-events-auto glass-modal rounded-2xl px-2.5 py-2 border-2 flex items-center justify-between gap-2 animate-hud-drop ${
                isTensionHigh
                  ? 'border-vermilion/85'
                  : isTurnUrgent
                  ? 'border-ochre/80'
                  : isMyTurn
                  ? 'border-teal'
                  : 'border-line'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-8 h-8 rounded-lg font-mono font-extrabold text-base text-onaccent flex items-center justify-center letter-tile-accent shrink-0"
                  aria-hidden="true"
                >
                  {currentLetter}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink truncate leading-tight">
                    {isMyTurn
                      ? isPassAndPlay
                        ? `${activePlayer?.name}'s turn`
                        : 'Your turn'
                      : isUpNext
                      ? 'You are up next'
                      : `${activePlayer?.name}'s turn`}
                  </div>
                  <div className="text-[11px] text-ink-muted truncate leading-tight">
                    {latestPlay ? (
                      <>
                        After <span className="font-mono font-semibold text-ink">{latestPlay.word}</span>
                      </>
                    ) : (
                      <>Start with {currentLetter} ({minLen}+)</>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {maxTurnTime > 0 && (
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono text-xs font-bold px-2 py-1 rounded-lg tabular-nums ${
                      isBoardPaused
                        ? 'bg-ochre-tint text-ochre-dark'
                        : isTurnCritical
                        ? 'bg-vermilion-tint text-vermilion-dark animate-pulse'
                        : isTurnUrgent
                        ? 'bg-ochre-tint text-ochre-dark'
                        : 'bg-board text-ink border border-line'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{turnRemaining}s</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => scrollToBoardAndFocus(true)}
                  className="h-8 px-2.5 rounded-lg bg-teal text-onaccent text-xs font-semibold inline-flex items-center gap-1 shadow-board-xs active:scale-95"
                >
                  <span>{isMyTurn ? 'Play' : 'Top'}</span>
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="w-full flex flex-col gap-2 sm:gap-4 animate-fade-in">
      {/* Screen-reader live turn announcement */}
      <div className="sr-only" aria-live="polite">
        {roomState.status === 'playing' && activePlayer
          ? isPassAndPlay
            ? `${activePlayer.name}'s turn. Word must start with ${currentLetter}.`
            : isMyTurn
            ? `Your turn. Word must start with ${currentLetter}.`
            : `Waiting for ${activePlayer.name}.`
          : ''}
      </div>

      {/* Mobile Floating Sticky Turn HUD (portaled to body so animate-fade-in never traps position:fixed) */}
      {floatingHud}

      {/* Desktop / Tablet Top Telemetry Bar (merged into the card header on mobile < sm to keep keyboard viewport clean) */}
      <div className="hidden sm:flex glass-panel rounded-2xl px-4 py-3 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {isFinalRound ? (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl border font-semibold bg-ochre-tint text-ochre-dark border-ochre/50 tabular-nums animate-pulse">
              <Flag className="w-4 h-4 shrink-0" />
              <span>
                Final round · {finalRoundTurnsLeft} {finalRoundTurnsLeft === 1 ? 'turn' : 'turns'} left
              </span>
            </div>
          ) : hasMatchTimer ? (
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-xl border font-mono font-bold tabular-nums ${
                isBoardPaused
                  ? 'bg-ochre-tint text-ochre-dark border-ochre/45'
                  : isMatchCritical
                  ? 'bg-vermilion-tint text-vermilion-dark border-vermilion/50 animate-pulse'
                  : isMatchLow
                  ? 'bg-ochre-tint text-ochre-dark border-ochre/45'
                  : 'bg-board text-ink border-line'
              }`}
            >
              <Timer className="w-4 h-4 shrink-0" />
              <span className="text-base">{formatClock(matchRemaining)}</span>
              <span className="font-sans text-xs font-medium opacity-80">
                {isBoardPaused ? 'paused' : 'left'}
              </span>
            </div>
          ) : null}

          <div className="flex items-center gap-4 text-sm text-ink-muted tabular-nums">
            <span>
              Turn <strong className="text-ink font-mono">{roomState.turnCount + 1}</strong>
            </span>
            <span>
              Chain <strong className="text-ink font-mono">{roomState.chain.length}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5 text-ink-muted" />
              <strong className="text-ink font-mono">{burnedCount}</strong> burned
            </span>
            {(roomState.spectators?.length || 0) > 0 && (
              <span className="inline-flex items-center gap-1 text-teal-text">
                <Eye className="w-3.5 h-3.5" />
                <strong className="font-mono">{roomState.spectators.length}</strong> watching
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-ink-muted flex-wrap">
          {isSpectator && (
            <span className="px-2.5 py-1 rounded-lg bg-teal-tint text-teal-text border border-teal/35 font-semibold inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" />
              <span>Spectating</span>
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-board border border-line font-medium text-ink">
            {roomState.settings.gameMode === 'strikes'
              ? `${roomState.settings.maxStrikes} strikes`
              : roomState.settings.gameMode === 'sudden_death'
              ? 'Sudden death'
              : 'Points only'}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-board border border-line font-medium text-ink tabular-nums">
            {minLen}+ letters
          </span>
          {canEndMatch && onRequestEndMatch && roomState.status === 'playing' && (
            <button
              type="button"
              onClick={onRequestEndMatch}
              disabled={Boolean(endMatchDisabledLabel)}
              title={endMatchDisabledLabel || 'End match'}
              className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vermilion ${
                endMatchDisabledLabel
                  ? 'bg-board border-line text-ink-muted cursor-not-allowed opacity-70'
                  : 'bg-vermilion-tint hover:bg-vermilion hover:text-onaccent border-vermilion/40 text-vermilion-dark'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{endMatchDisabledLabel || 'End match'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Two-Column Tabletop Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(310px,1fr)] gap-3 sm:gap-5 items-start">
        {/* Left: Active Game Table */}
        <section
          ref={boardTopRef}
          className={`relative glass-panel rounded-2xl border-2 overflow-hidden transition-all duration-300 scroll-mt-2 ${
            isTensionHigh
              ? 'border-vermilion/85 shadow-[0_0_36px_-8px_rgba(224,109,92,0.45)]'
              : isTurnUrgent
              ? 'border-ochre/80 shadow-[0_0_28px_-10px_rgba(224,164,58,0.35)]'
              : isMyTurn
              ? 'border-teal'
              : 'border-line/70'
          }`}
        >
          {/* Floating Quick Reactions Overlay */}
          {reactions.length > 0 && (
            <div
              className="pointer-events-none absolute right-3 top-12 sm:top-auto sm:right-4 sm:bottom-20 z-30 flex flex-col items-end gap-1.5"
              aria-live="polite"
            >
              {reactions.map((r) => (
                <div
                  key={r.id}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full glass-modal border text-xs font-semibold text-ink animate-reaction-float"
                  style={{ borderColor: hexToRgba(r.senderColor, 0.6) }}
                >
                  <EmojiGraphic emoji={r.emoji} sizePx={18} />
                  <span className="truncate max-w-[110px]">{r.senderName}</span>
                </div>
              ))}
            </div>
          )}

          {/* Turn Status Bar (+ Compact Mobile Telemetry on < sm) */}
          <div
            className={`px-3 sm:px-5 py-2 sm:py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold border-b ${
              isMyTurn
                ? 'bg-teal text-onaccent border-teal-dark'
                : isUpNext
                ? 'bg-felt-tint text-felt-dark border-felt/30'
                : 'bg-tray/70 text-ink-muted border-line'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span
                className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 ${
                  isMyTurn ? 'bg-onaccent animate-pulse' : isUpNext ? 'bg-felt' : 'bg-ink-muted/50'
                }`}
              />
              <span className="truncate">
                {isMyTurn
                  ? isPassAndPlay
                    ? `Pass to ${activePlayer?.name}`
                    : 'Your turn — play a word'
                  : isUpNext
                  ? isOpponentTyping
                    ? `Up next — ${activePlayer?.name} is typing...`
                    : 'Up next — get ready'
                  : activePlayer?.isConnected === false
                  ? `${activePlayer?.name} reconnecting`
                  : isOpponentTyping
                  ? `${activePlayer?.name} is typing...`
                  : `Waiting for ${activePlayer?.name}`}
              </span>
            </div>

            {/* Mobile compact telemetry controls (< sm) */}
            <div className="flex sm:hidden items-center gap-1.5 shrink-0 tabular-nums">
              {isFinalRound ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-ochre-tint text-ochre-dark border border-ochre/45 text-[11px] font-bold animate-pulse">
                  <Flag className="w-3 h-3" />
                  <span>Final · {finalRoundTurnsLeft}</span>
                </span>
              ) : hasMatchTimer ? (
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold border ${
                    isBoardPaused
                      ? 'bg-ochre-tint text-ochre-dark border-ochre/45'
                      : isMatchCritical
                      ? 'bg-vermilion-tint text-vermilion-dark border-vermilion/50 animate-pulse'
                      : isMyTurn
                      ? 'bg-black/20 text-onaccent border-white/20'
                      : 'bg-board text-ink border-line'
                  }`}
                >
                  <Timer className="w-3 h-3" />
                  <span>{formatClock(matchRemaining)}</span>
                </span>
              ) : (
                <span
                  className={`font-mono text-[11px] font-medium ${
                    isMyTurn ? 'text-onaccent/85' : 'text-ink-muted'
                  }`}
                >
                  T{roomState.turnCount + 1} · {roomState.chain.length}w
                </span>
              )}

              {(roomState.spectators?.length || 0) > 0 && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-mono ${
                    isMyTurn ? 'text-onaccent/85' : 'text-teal-text'
                  }`}
                  title={`${roomState.spectators.length} watching`}
                >
                  <Eye className="w-3 h-3" />
                  <span>{roomState.spectators.length}</span>
                </span>
              )}

              {isSpectator && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-teal-tint text-teal-text border border-teal/35 text-[11px] font-semibold">
                  <Eye className="w-3 h-3" />
                  <span>Live</span>
                </span>
              )}

              {canEndMatch && onRequestEndMatch && roomState.status === 'playing' && (
                <button
                  type="button"
                  onClick={onRequestEndMatch}
                  disabled={Boolean(endMatchDisabledLabel)}
                  title={endMatchDisabledLabel || 'End match'}
                  aria-label={endMatchDisabledLabel || 'End match'}
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                    endMatchDisabledLabel
                      ? 'bg-black/15 border-white/15 opacity-60 cursor-not-allowed'
                      : isMyTurn
                      ? 'bg-black/20 hover:bg-vermilion text-onaccent border-white/25'
                      : 'bg-vermilion-tint hover:bg-vermilion hover:text-onaccent border-vermilion/40 text-vermilion-dark'
                  }`}
                >
                  <Flag className="w-3 h-3" />
                  <span>{endMatchDisabledLabel ? 'Used' : 'End'}</span>
                </button>
              )}
            </div>

            {/* Desktop Next player indicator (sm+) */}
            {nextPlayer && (
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                  isMyTurn ? 'text-onaccent/85' : 'text-ink-muted'
                }`}
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
                <strong className={isMyTurn ? 'text-onaccent' : 'text-ink'}>{nextPlayer.name}</strong>
              </span>
            )}
          </div>

          <div className="p-2 sm:p-6 space-y-1.5 sm:space-y-4">
            {/* Active Player Banner & Keystone Starting Tile — ALWAYS horizontal side-by-side so it fits above mobile keyboards */}
            <div
              className="rounded-xl sm:rounded-2xl border p-1.5 sm:p-4 flex flex-row items-center justify-between gap-2 sm:gap-4"
              style={{
                ...getCardPatternStyle(activePlayer?.cardPattern || 'stripes', activePlayer?.color || '#105666'),
                borderColor: hexToRgba(activePlayer?.color || '#105666', 0.35)
              }}
            >
              <div className="flex items-center gap-2 sm:gap-3.5 min-w-0 flex-1 sm:flex-initial bg-surface/95 backdrop-blur-sm border border-line/70 rounded-xl px-2 py-1 sm:px-3.5 sm:py-2.5 shadow-board-xs">
                <PlayerAvatar
                  avatar={activePlayer?.avatar}
                  name={activePlayer?.name}
                  color={activePlayer?.color}
                  frame={activePlayer?.avatarFrame}
                  size="sm"
                  className="sm:hidden"
                />
                <PlayerAvatar
                  avatar={activePlayer?.avatar}
                  name={activePlayer?.name}
                  color={activePlayer?.color}
                  frame={activePlayer?.avatarFrame}
                  size="lg"
                  className="hidden sm:flex"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5 sm:gap-2">
                    <h2 className="ts-title text-base sm:text-2xl text-ink truncate leading-tight">
                      {activePlayer?.name}
                    </h2>
                    {activePlayer?.title && (
                      <span className="hidden sm:inline text-xs font-medium text-ink-muted truncate">
                        {activePlayer.title}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5 sm:mt-1 text-xs sm:text-sm tabular-nums">
                    <span className="font-mono font-bold text-teal-text">
                      <AnimatedScore value={activePlayer?.score ?? 0} /> pts
                    </span>
                    {(activePlayer?.streak || 0) >= 2 && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] sm:text-xs font-semibold px-1.5 sm:px-2 py-0.5 rounded-md bg-ochre-tint text-ochre-dark">
                        <Flame className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        <span>{activePlayer.streak}x</span>
                      </span>
                    )}
                    {roomState.settings.gameMode === 'strikes' && activePlayer && (
                      <span
                        className="inline-flex items-center gap-1 text-xs text-ink-muted"
                        title={`${activePlayer.strikes} of ${roomState.settings.maxStrikes} strikes`}
                      >
                        {Array.from({ length: roomState.settings.maxStrikes }).map((_, i) => (
                          <span
                            key={i}
                            className={`w-2 h-2 rounded-full ${
                              i < activePlayer.strikes ? 'bg-vermilion' : 'bg-line'
                            }`}
                          />
                        ))}
                      </span>
                    )}
                    {nextPlayer && (
                      <span className="sm:hidden inline-flex items-center gap-0.5 text-[11px] text-ink-muted truncate max-w-[100px]">
                        <ArrowRight className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{nextPlayer.name}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Physical Letterpress Keystone Tile */}
              <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 bg-surface/95 backdrop-blur-sm border border-line/70 rounded-xl px-2 py-1 sm:px-3 sm:py-2 shadow-board-xs">
                <div className="text-right">
                  <span className="text-[11px] sm:text-xs text-ink-muted block leading-tight">
                    Start
                  </span>
                  {hardStartBonus > 0 ? (
                    <span className="text-[11px] sm:text-xs font-semibold text-ochre-dark tabular-nums whitespace-nowrap">
                      +{hardStartBonus} hard
                    </span>
                  ) : (
                    <span className="text-[11px] sm:text-xs font-medium text-ink tabular-nums whitespace-nowrap">
                      {minLen}+ ltr
                    </span>
                  )}
                </div>
                <div
                  key={`${roomState.turnCount}-${currentLetter}`}
                  className="w-11 h-11 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl text-onaccent font-mono font-extrabold text-2xl sm:text-4xl flex items-center justify-center letter-tile-accent select-none animate-tile-flip shrink-0"
                  aria-label={`Required starting letter ${currentLetter}`}
                >
                  {currentLetter}
                </div>
              </div>
            </div>

            {/* Isolated GPU Turn Clock & Live Pace Bonus Bar */}
            <TurnPaceStrip
              turnKey={turnKey}
              turnTimeLimit={maxTurnTime}
              turnRemaining={turnRemaining}
              isPlaying={roomState.status === 'playing'}
              isPaused={isBoardPaused}
            />

            {/* Vote Resumed Notice */}
            {roomState.voteNotice && !roomState.endMatchVote && (
              <div className="rounded-xl bg-ochre-tint/85 border border-ochre/40 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-medium text-ochre-dark flex items-center gap-2 animate-fade-in">
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>{roomState.voteNotice}</span>
              </div>
            )}

            {/* Full-Lap Missed Letter Reset Notice */}
            {roomState.letterResetNotice && (
              <div className="rounded-xl bg-teal-tint/85 border border-teal/40 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-medium text-teal-text flex items-center gap-2 animate-fade-in">
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{roomState.letterResetNotice}</span>
              </div>
            )}

            {/* Instant Context Strip ABOVE Composer: Violation Alert OR Last Word Played */}
            {activeViolation ? (
              <ViolationBanner
                violation={activeViolation}
                onDismiss={() => setDismissedViolationTs(activeViolation.timestamp)}
              />
            ) : latestPlay && latestPlay.scoreBreakdown ? (
              <div
                key={`receipt-${latestPlay.turnNumber}-${latestPlay.word}`}
                className="glass-card rounded-xl px-3 py-2 sm:p-3.5 flex flex-row items-center justify-between gap-2.5 animate-tile-pop"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-xs sm:text-sm">
                    <span className="text-ink-muted">Last:</span>
                    <strong className="font-mono text-ink tracking-wide">
                      <span>{latestPlay.word.slice(0, -1)}</span>
                      <span className="text-teal-text underline decoration-2 underline-offset-2 uppercase">
                        {latestPlay.word.slice(-1)}
                      </span>
                    </strong>
                    <span className="text-ink-muted truncate max-w-[130px] sm:max-w-none">
                      by {latestPlay.playerName}
                    </span>
                  </div>

                  {/* Full score breakdown pills on sm+ */}
                  <div className="hidden sm:flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-surface border border-line text-ink">
                      Length +{latestPlay.scoreBreakdown.baseLength}
                    </span>
                    {latestPlay.scoreBreakdown.speedBonus > 0 && (
                      <span className="px-2 py-0.5 rounded bg-felt-tint text-felt-dark">
                        {latestPlay.scoreBreakdown.speedTier === 'blitz'
                          ? 'Blitz'
                          : latestPlay.scoreBreakdown.speedTier === 'swift'
                          ? 'Swift'
                          : 'Steady'}{' '}
                        +{latestPlay.scoreBreakdown.speedBonus}
                      </span>
                    )}
                    {latestPlay.scoreBreakdown.stallPenalty < 0 && (
                      <span className="px-2 py-0.5 rounded bg-vermilion-tint text-vermilion-dark">
                        Slow {latestPlay.scoreBreakdown.stallPenalty}
                      </span>
                    )}
                    {latestPlay.scoreBreakdown.hardStartBonus > 0 && (
                      <span className="px-2 py-0.5 rounded bg-ochre-tint text-ochre-dark">
                        Hard start +{latestPlay.scoreBreakdown.hardStartBonus}
                      </span>
                    )}
                    {latestPlay.scoreBreakdown.rareLetterBonus > 0 && (
                      <span className="px-2 py-0.5 rounded bg-teal-tint text-teal-text">
                        Rare +{latestPlay.scoreBreakdown.rareLetterBonus}
                      </span>
                    )}
                    {latestPlay.scoreBreakdown.trapEndingBonus > 0 && (
                      <span className="px-2 py-0.5 rounded bg-vermilion-tint text-vermilion-dark">
                        Trap +{latestPlay.scoreBreakdown.trapEndingBonus}
                      </span>
                    )}
                    {latestPlay.scoreBreakdown.streakBonus > 0 && (
                      <span className="px-2 py-0.5 rounded bg-ochre-tint text-ochre-dark">
                        {latestPlay.scoreBreakdown.streakCount}x streak +{latestPlay.scoreBreakdown.streakBonus}
                      </span>
                    )}
                  </div>
                </div>

                <div className="font-mono font-extrabold text-sm sm:text-xl text-felt-dark bg-felt-tint/80 sm:bg-transparent px-2 py-0.5 sm:p-0 rounded-md tabular-nums shrink-0 animate-score-burst">
                  +{latestPlay.scoreBreakdown.total}
                </div>
              </div>
            ) : null}

            {/* Word Composer Form (or Spectator Strip) — single-row inline on mobile so keyboard never clips it */}
            <div ref={composerAnchorRef}>
              {isSpectator ? (
                <div className="rounded-xl bg-board/80 border border-line px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs sm:text-sm text-ink-muted flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <Eye className="w-4 h-4 text-teal-text shrink-0" />
                    <span>
                      Watching live — join the next match when this round finishes.
                    </span>
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-1.5 sm:space-y-3">
                  <div className="flex flex-row items-stretch gap-2 sm:gap-2.5">
                    <input
                      ref={inputRef}
                      type="text"
                      inputMode="text"
                      enterKeyHint="send"
                      value={wordInput}
                      onFocus={handleInputFocus}
                      onChange={(e) => {
                        const next = e.target.value.replace(/[^a-zA-Z]/g, '');
                        if (next.length > 0 && !typedThisTurnRef.current && isMyTurn && !isBoardPaused) {
                          typedThisTurnRef.current = true;
                          onTypingStart?.();
                        }
                        setWordInput(next);
                      }}
                      disabled={!isMyTurn || roomState.status !== 'playing' || isBoardPaused}
                      aria-label={`Enter word starting with ${currentLetter}`}
                      placeholder={
                        isBoardPaused
                          ? 'Match paused...'
                          : isMyTurn
                          ? `Start with ${currentLetter}...`
                          : `Waiting for ${activePlayer?.name}...`
                      }
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck="false"
                      className={`flex-1 min-w-0 py-2 sm:py-3.5 px-3 sm:px-4 rounded-xl text-base sm:text-xl font-mono font-bold tracking-wide focus:outline-none transition-colors ${
                        isMyTurn && !isBoardPaused
                          ? 'bg-board border-2 border-teal text-ink placeholder:text-ink-muted/50 focus:ring-2 focus:ring-teal/20'
                          : 'bg-tray/50 border border-line text-ink-muted cursor-not-allowed'
                      }`}
                    />

                    <button
                      type="submit"
                      disabled={!isMyTurn || roomState.status !== 'playing' || isBoardPaused || cleanDraft.length < minLen}
                      className="ts-button px-3.5 sm:px-5 py-2 sm:py-3 text-sm sm:text-base shrink-0"
                    >
                      <span className="sm:hidden">Play</span>
                      <span className="hidden sm:inline">Play word</span>
                      <Send className="w-4 h-4 shrink-0" />
                    </button>

                    {maxTurnTime === 0 && isMyTurn && onPassTurn && (
                      <button
                        type="button"
                        disabled={roomState.status !== 'playing' || isBoardPaused}
                        onClick={() => {
                          setWordInput('');
                          onPassTurn();
                        }}
                        title="Pass turn (counts as a miss so untimed matches never deadlock)"
                        className="px-3 sm:px-3.5 py-2 sm:py-3 rounded-xl bg-board hover:bg-vermilion-tint border border-line hover:border-vermilion/40 text-xs sm:text-sm font-semibold text-ink-muted hover:text-vermilion-dark inline-flex items-center gap-1.5 transition-colors shrink-0"
                      >
                        <SkipForward className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline">Pass</span>
                      </button>
                    )}
                  </div>

                  {/* Mobile Compact Single-Line Live Draft Feedback (zero +98px keyboard jump!) */}
                  {isMyTurn && cleanDraft.length > 0 && (
                    <div className="sm:hidden bg-board border border-line rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs tabular-nums animate-fade-in">
                      {!draftStartsRight ? (
                        <span className="text-vermilion-dark font-semibold inline-flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>Must start with {currentLetter}</span>
                        </span>
                      ) : cleanDraft.length < minLen ? (
                        <span className="text-ink-muted">
                          {cleanDraft.length}/{minLen} min letters
                        </span>
                      ) : (
                        <>
                          <span className="text-ink-muted inline-flex items-center gap-1 min-w-0">
                            <CheckCircle2 className="w-3.5 h-3.5 text-felt shrink-0" />
                            <span>
                              Passes <strong className="font-mono text-ink uppercase">{draftEndingLetter}</strong>
                            </span>
                            {draftIsTrapEnd && (
                              <span className="px-1.5 py-0.5 rounded bg-vermilion-tint text-vermilion-dark font-semibold text-[11px]">
                                Trap +{draftTrapBonus}
                              </span>
                            )}
                          </span>
                          {liveEstimate && (
                            <span className="px-2 py-0.5 rounded bg-felt-tint text-felt-dark font-mono font-bold shrink-0">
                              Est. +{liveEstimate.total}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Desktop / Tablet Full Letter Tile Preview + Estimated Score */}
                  {isMyTurn && cleanDraft.length > 0 && (
                    <div className="hidden sm:flex bg-board border border-line rounded-xl px-3.5 py-2.5 flex-wrap items-center justify-between gap-3 animate-fade-in">
                      <div className="flex items-center flex-wrap gap-1">
                        {cleanDraft
                          .slice(0, 16)
                          .split('')
                          .map((ch, idx, arr) => {
                            const isFirst = idx === 0;
                            const isLast = idx === arr.length - 1 && cleanDraft.length >= minLen;
                            const tileClass = isFirst
                              ? draftStartsRight
                                ? 'bg-teal text-onaccent border-teal-dark'
                                : 'bg-vermilion text-onaccent border-vermilion-dark'
                              : isLast
                              ? draftIsTrapEnd
                                ? 'bg-vermilion-tint text-vermilion-dark border-vermilion/50'
                                : 'bg-felt-tint text-felt-dark border-felt/45'
                              : 'bg-surface text-ink border-line';
                            return (
                              <span
                                key={`draft-${idx}`}
                                className={`w-7 h-8 rounded-md border font-mono font-bold text-sm inline-flex items-center justify-center uppercase animate-tile-pop ${tileClass}`}
                              >
                                {ch}
                              </span>
                            );
                          })}
                      </div>

                      <div className="flex items-center flex-wrap gap-2 text-xs tabular-nums">
                        {!draftStartsRight ? (
                          <span className="text-vermilion-dark font-semibold inline-flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Must start with {currentLetter}
                          </span>
                        ) : cleanDraft.length < minLen ? (
                          <span className="text-ink-muted">
                            {cleanDraft.length}/{minLen} min letters
                          </span>
                        ) : (
                          <>
                            <span className="text-ink-muted inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-felt" />
                              Passes <strong className="font-mono text-ink uppercase">{draftEndingLetter}</strong>
                            </span>
                            {draftIsTrapEnd && (
                              <span className="px-1.5 py-0.5 rounded bg-vermilion-tint text-vermilion-dark font-semibold">
                                Trap +{draftTrapBonus}
                              </span>
                            )}
                            {liveEstimate && (
                              <span className="px-2 py-0.5 rounded bg-felt-tint text-felt-dark font-mono font-bold">
                                Est. +{liveEstimate.total}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Desktop Quick Reactions Bar (inside card on lg+) */}
            <div className="hidden lg:block">{renderReactionsStrip(false)}</div>
          </div>
        </section>

        {/* Mobile / Tablet Quick Reactions Strip (outside card below composer so it never crowds keyboard view) */}
        {onSendReaction && <div className="lg:hidden">{renderReactionsStrip(true)}</div>}

        {/* Mobile / Tablet Tabbed Inspector: Word Chain & Players immediately visible below the play card */}
        <div className="lg:hidden glass-panel-scroll rounded-2xl p-3 space-y-3">
          <SlidingTabs
            ariaLabel="Game history and players"
            value={mobilePanel}
            onChange={setMobilePanel}
            size="sm"
            fullWidth
            options={[
              { id: 'chain', label: `Word chain (${roomState.chain.length})` },
              { id: 'players', label: `Players (${roomState.players.length})` }
            ]}
          />

          {mobilePanel === 'chain' ? (
            <WordChain chain={roomState.chain} hideHeader />
          ) : (
            renderPlayersRoster(true)
          )}
        </div>

        {/* Desktop Right Sidebar: Live Standings & Word Chain Inspector */}
        <aside className="hidden lg:block space-y-5">
          <div className="glass-panel-scroll rounded-2xl p-4">
            {renderPlayersRoster(false)}
          </div>

          <div className="glass-panel-scroll rounded-2xl p-4">
            <WordChain chain={roomState.chain} />
          </div>
        </aside>
      </div>
    </div>
  );
};
