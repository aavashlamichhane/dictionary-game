import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  RoomState,
  Player,
  GameReaction,
  QUICK_REACTIONS,
  getNextPlayerIndex,
  calculateWordScore,
  getSpeedEvaluation,
  rankPlayersForStandings,
  HARD_START_TIER1_LETTERS,
  HARD_START_TIER2_LETTERS,
  TRICKY_BONUS_LETTERS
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
  Lock,
  Flag,
  Eye,
  Crown,
  UserX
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
    : 'Slow (-25% extra length)';

  const paceStyle = isPaused
    ? 'bg-ochre-tint text-ochre-dark border-ochre/40'
    : liveSpeed.tier === 'blitz'
    ? 'bg-felt-tint text-felt-dark border-felt/35'
    : liveSpeed.tier === 'swift'
    ? 'bg-teal-tint text-teal-text border-teal/30'
    : liveSpeed.tier === 'steady'
    ? 'bg-ochre-tint text-ochre-dark border-ochre/30'
    : 'bg-vermilion-tint text-vermilion-dark border-vermilion/35';

  return (
    <div className="space-y-2 bg-board border border-line rounded-xl p-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-sm">
          <Zap className="w-4 h-4 text-felt shrink-0" />
          <span className="text-ink-muted">Pace bonus:</span>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-md border tabular-nums ${paceStyle}`}>
            {paceLabel}
          </span>
        </div>

        {turnTimeLimit > 0 ? (
          <span
            className={`inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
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
          <span className="text-xs text-ink-muted tabular-nums">
            {Math.floor(elapsedSec)}s elapsed
          </span>
        )}
      </div>

      {turnTimeLimit > 0 && (
        <div className="w-full h-2 bg-tray rounded-full overflow-hidden">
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
  const [reactCooling, setReactCooling] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevTurnKeyRef = useRef<string>('');
  const localTurnStartRef = useRef<number>(Date.now());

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

  // Reset local turn stopwatch whenever the turn advances
  useEffect(() => {
    localTurnStartRef.current = Date.now();
  }, [turnKey]);

  // Auto-focus and play turn-start sound when it becomes your turn
  useEffect(() => {
    if (isMyTurn && roomState.status === 'playing' && prevTurnKeyRef.current !== turnKey) {
      prevTurnKeyRef.current = turnKey;
      if (!isPassAndPlay) {
        sounds.playTurnStart();
      }
      inputRef.current?.focus();
    }
  }, [isMyTurn, isPassAndPlay, roomState.status, turnKey]);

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
  };

  // Live estimated score preview (recomputes only when typing or on 1s clock ticks)
  const cleanDraft = wordInput.trim().toLowerCase();
  const draftStartsRight = cleanDraft.length > 0 && cleanDraft.charAt(0) === currentLetterLower;
  const draftEndingLetter = cleanDraft.length >= minLen ? cleanDraft.charAt(cleanDraft.length - 1) : '';
  const draftIsTrapEnd =
    draftEndingLetter !== '' && (TRICKY_BONUS_LETTERS as readonly string[]).includes(draftEndingLetter);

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

  const hardStartBonus = (HARD_START_TIER1_LETTERS as readonly string[]).includes(currentLetterLower)
    ? 15
    : (HARD_START_TIER2_LETTERS as readonly string[]).includes(currentLetterLower)
    ? 8
    : 0;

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

  const displayedPlayers = useMemo(() => {
    if (rosterView === 'rank') return rankPlayersForStandings(roomState.players);
    return roomState.players;
  }, [rosterView, roomState.players]);

  return (
    <div className="w-full space-y-4 animate-fade-in">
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

      {/* Top Telemetry Bar */}
      <div className="glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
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
            <span className="hidden sm:inline-flex items-center gap-1">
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
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(310px,1fr)] gap-5 items-start">
        {/* Left: Active Game Table */}
        <section
          className={`relative glass-panel rounded-2xl border-2 overflow-hidden transition-all duration-300 ${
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
              className="pointer-events-none absolute right-4 bottom-20 z-30 flex flex-col items-end gap-1.5"
              aria-live="polite"
            >
              {reactions.map((r) => (
                <div
                  key={r.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-modal border text-xs font-semibold text-ink animate-reaction-float"
                  style={{ borderColor: hexToRgba(r.senderColor, 0.6) }}
                >
                  <EmojiGraphic emoji={r.emoji} sizePx={18} />
                  <span className="truncate max-w-[110px]">{r.senderName}</span>
                </div>
              ))}
            </div>
          )}
          {/* Turn Status Bar */}
          <div
            className={`px-5 py-3 flex items-center justify-between gap-2 text-sm font-semibold border-b ${
              isMyTurn
                ? 'bg-teal text-onaccent border-teal-dark'
                : isUpNext
                ? 'bg-felt-tint text-felt-dark border-felt/30'
                : 'bg-tray/70 text-ink-muted border-line'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  isMyTurn ? 'bg-onaccent animate-pulse' : isUpNext ? 'bg-felt' : 'bg-ink-muted/50'
                }`}
              />
              <span className="truncate">
                {isMyTurn
                  ? isPassAndPlay
                    ? `Pass device to ${activePlayer?.name}`
                    : 'Your turn — play a word'
                  : isUpNext
                  ? 'You are up next — get ready'
                  : activePlayer?.isConnected === false
                  ? `Waiting for ${activePlayer?.name} to reconnect`
                  : `Waiting for ${activePlayer?.name}`}
              </span>
            </div>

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

          <div className="p-5 sm:p-6 space-y-5">
            {/* Active Player Banner & Keystone Starting Tile */}
            <div
              className="rounded-2xl border p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
              style={{
                ...getCardPatternStyle(activePlayer?.cardPattern || 'stripes', activePlayer?.color || '#105666'),
                borderColor: hexToRgba(activePlayer?.color || '#105666', 0.35)
              }}
            >
              <div className="flex items-center gap-3.5 min-w-0 bg-surface/92 border border-line/70 rounded-xl px-3.5 py-2.5 shadow-board-xs">
                <PlayerAvatar
                  avatar={activePlayer?.avatar}
                  name={activePlayer?.name}
                  color={activePlayer?.color}
                  frame={activePlayer?.avatarFrame}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <h2 className="ts-title text-xl sm:text-2xl text-ink truncate leading-tight">
                      {activePlayer?.name}
                    </h2>
                    {activePlayer?.title && (
                      <span className="text-xs font-medium text-ink-muted truncate">
                        {activePlayer.title}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center flex-wrap gap-2 mt-1 text-sm tabular-nums">
                    <span className="font-mono font-bold text-teal-text">
                      <AnimatedScore value={activePlayer?.score ?? 0} /> pts
                    </span>
                    {(activePlayer?.streak || 0) >= 2 && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-ochre-tint text-ochre-dark">
                        <Flame className="w-3.5 h-3.5" />
                        <span>{activePlayer.streak}x streak</span>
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
                  </div>
                </div>
              </div>

              {/* Physical Letterpress Keystone Tile */}
              <div className="flex items-center gap-3 self-end sm:self-auto bg-surface/92 border border-line/70 rounded-xl px-3 py-2 shadow-board-xs">
                <div className="text-right">
                  <span className="text-xs text-ink-muted block">Start with</span>
                  {hardStartBonus > 0 ? (
                    <span className="text-xs font-semibold text-ochre-dark tabular-nums">
                      +{hardStartBonus} hard start
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-ink tabular-nums">
                      {minLen}+ letters
                    </span>
                  )}
                </div>
                <div
                  key={`${roomState.turnCount}-${currentLetter}`}
                  className="w-16 h-16 rounded-2xl text-onaccent font-mono font-extrabold text-4xl flex items-center justify-center letter-tile-accent select-none animate-tile-flip"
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

            {/* Word Composer Form (or Spectator Strip) */}
            {isSpectator ? (
              <div className="rounded-xl bg-board/80 border border-line px-4 py-3 text-sm text-ink-muted flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <Eye className="w-4 h-4 text-teal-text shrink-0" />
                  <span>
                    Watching live — you can join the next match when this round finishes.
                  </span>
                </span>
              </div>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  ref={inputRef}
                  type="text"
                  value={wordInput}
                  onChange={(e) => setWordInput(e.target.value.replace(/[^a-zA-Z]/g, ''))}
                  disabled={!isMyTurn || roomState.status !== 'playing' || isBoardPaused}
                  aria-label={`Enter word starting with ${currentLetter}`}
                  placeholder={
                    isBoardPaused
                      ? 'Match paused — waiting for vote...'
                      : isMyTurn
                      ? `Type a word starting with ${currentLetter}...`
                      : `Waiting for ${activePlayer?.name}...`
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  className={`flex-1 py-3.5 px-4 rounded-xl text-xl font-mono font-bold tracking-wide focus:outline-none transition-colors ${
                    isMyTurn && !isBoardPaused
                      ? 'bg-board border-2 border-teal text-ink placeholder:text-ink-muted/45 focus:ring-2 focus:ring-teal/20'
                      : 'bg-tray/50 border border-line text-ink-muted cursor-not-allowed'
                  }`}
                />

                <button
                  type="submit"
                  disabled={!isMyTurn || roomState.status !== 'playing' || isBoardPaused || cleanDraft.length < minLen}
                  className="ts-button px-5 py-3 text-base shrink-0"
                >
                  <span>Play word</span>
                  <Send className="w-4 h-4" />
                </button>
              </div>

              {/* Live Letter Tile Preview + Estimated Score */}
              {isMyTurn && cleanDraft.length > 0 && (
                <div className="bg-board border border-line rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 animate-fade-in">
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
                            Trap +12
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

            {/* Quick Reactions Bar (Online Matches for Players & Spectators) */}
            {onSendReaction && (
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <span className="text-xs text-ink-muted">React</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {QUICK_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      disabled={reactCooling}
                      onClick={() => handleQuickReact(emoji)}
                      aria-label={`Send ${emoji} reaction`}
                      className={`h-9 w-10 rounded-xl glass-pill inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                        reactCooling ? 'opacity-55 cursor-not-allowed' : ''
                      }`}
                    >
                      <EmojiGraphic emoji={emoji} sizePx={20} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Vote Resumed Notice */}
            {roomState.voteNotice && !roomState.endMatchVote && (
              <div className="rounded-xl bg-ochre-tint/85 border border-ochre/40 px-3.5 py-2 text-xs font-medium text-ochre-dark flex items-center gap-2 animate-fade-in">
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>{roomState.voteNotice}</span>
              </div>
            )}

            {/* Instant Feedback Area: Violation OR Last Word Score Receipt */}
            {roomState.recentViolation ? (
              <ViolationBanner violation={roomState.recentViolation} />
            ) : latestPlay && latestPlay.scoreBreakdown ? (
              <div
                key={`receipt-${latestPlay.turnNumber}-${latestPlay.word}`}
                className="glass-card rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-tile-pop"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center flex-wrap gap-2 text-sm">
                    <span className="text-ink-muted">Last play:</span>
                    <strong className="font-mono text-ink">{latestPlay.word}</strong>
                    <span className="text-ink-muted">by {latestPlay.playerName}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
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

                <div className="font-mono font-extrabold text-xl text-felt-dark tabular-nums shrink-0 animate-score-burst">
                  +{latestPlay.scoreBreakdown.total}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* Right: Live Standings & Word Chain Inspector */}
        <aside className="space-y-5">
          {/* Players / Standings */}
          <div className="glass-panel-scroll rounded-2xl p-4 space-y-3">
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

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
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

          {/* Word Chain Ledger */}
          <div className="glass-panel-scroll rounded-2xl p-4">
            <WordChain chain={roomState.chain} />
          </div>
        </aside>
      </div>
    </div>
  );
};
