import React, { useState, useEffect } from 'react';
import { Flame, Pause, Play, Zap, ShieldAlert } from 'lucide-react';
import { EmojiGraphic } from './EmojiGraphic.js';

interface DemoStep {
  player: 0 | 1;
  startLetter: string;
  word: string;
  points?: number;
  speedTag?: string;
  verbBurn?: string;
  rejected?: string;
  nextLetter: string;
}

const DEMO_PLAYERS = [
  { name: 'Maya', emoji: '🦊', color: '#105666' },
  { name: 'Liam', emoji: '🦉', color: '#B68938' }
] as const;

const DEMO_SCRIPT: DemoStep[] = [
  {
    player: 0,
    startLetter: 'A',
    word: 'apple',
    points: 53,
    speedTag: 'Blitz +24',
    nextLetter: 'E'
  },
  {
    player: 1,
    startLetter: 'E',
    word: 'elephant',
    points: 64,
    speedTag: 'Swift +18',
    nextLetter: 'T'
  },
  {
    player: 0,
    startLetter: 'T',
    word: 'took',
    points: 56,
    speedTag: 'Blitz +24',
    verbBurn: 'take',
    nextLetter: 'K'
  },
  {
    player: 1,
    startLetter: 'K',
    word: 'knight',
    points: 68,
    speedTag: 'Hard start +8',
    nextLetter: 'T'
  },
  {
    player: 0,
    startLetter: 'T',
    word: 'taking',
    rejected: "Blocked — verb 'take' burned on turn 3",
    nextLetter: 'T'
  }
];

export const LandingDemoVisualizer: React.FC = () => {
  const [stepIdx, setStepIdx] = useState(0);
  const [typedLen, setTypedLen] = useState(DEMO_SCRIPT[0].word.length);
  const [phase, setPhase] = useState<'typing' | 'resolved'>('resolved');
  const [paused, setPaused] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  const step = DEMO_SCRIPT[stepIdx];

  useEffect(() => {
    if (paused) return;

    if (phase === 'typing') {
      if (typedLen < step.word.length) {
        const id = setTimeout(() => setTypedLen((n) => n + 1), 135);
        return () => clearTimeout(id);
      }
      const id = setTimeout(() => setPhase('resolved'), 320);
      return () => clearTimeout(id);
    }

    const holdMs = step.rejected ? 2300 : 1650;
    const id = setTimeout(() => {
      const next = (stepIdx + 1) % DEMO_SCRIPT.length;
      setStepIdx(next);
      setTypedLen(0);
      setPhase('typing');
    }, holdMs);
    return () => clearTimeout(id);
  }, [paused, phase, typedLen, stepIdx, step.word.length, step.rejected]);

  // Compute cumulative scores & accepted chain up to current step
  const scores: [number, number] = [0, 0];
  const chain: { word: string; pts: number; verbBurn?: string }[] = [];
  for (let i = 0; i <= stepIdx; i++) {
    const s = DEMO_SCRIPT[i];
    if (i === stepIdx && phase !== 'resolved') break;
    if (!s.rejected && s.points) {
      scores[s.player] += s.points;
      chain.push({ word: s.word, pts: s.points, verbBurn: s.verbBurn });
    }
  }

  const displayedLetters = step.word.slice(0, typedLen).toUpperCase().split('');
  const activePlayer = DEMO_PLAYERS[step.player];
  const isRejectedNow = phase === 'resolved' && Boolean(step.rejected);
  const isAcceptedNow = phase === 'resolved' && !step.rejected;
  const shownKeystone = isAcceptedNow ? step.nextLetter : step.startLetter;

  return (
    <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3.5 overflow-hidden">
      {/* Top Bar: Mini Scoreboard + Pause Control */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {DEMO_PLAYERS.map((p, idx) => {
            const isTurn = step.player === idx;
            return (
              <div
                key={p.name}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs transition-all duration-300 ${
                  isTurn
                    ? 'bg-teal-tint/70 border-teal/55 text-ink shadow-board-xs'
                    : 'bg-board/60 border-line/70 text-ink-muted'
                }`}
              >
                <EmojiGraphic emoji={p.emoji} sizePx={16} />
                <span className="font-semibold text-ink">{p.name}</span>
                <span className="font-mono font-bold text-teal-text tabular-nums">
                  {scores[idx]}
                </span>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? 'Play live demo' : 'Pause live demo'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink px-2.5 py-1 rounded-lg glass-pill"
        >
          {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          <span>{paused ? 'Resume' : 'Live demo'}</span>
        </button>
      </div>

      {/* Active Mini Tabletop Row: Keystone Tile + Live Typed Tiles */}
      <div
        className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors duration-300 ${
          isRejectedNow
            ? 'bg-vermilion-tint/70 border-vermilion/50 animate-shake'
            : 'bg-board/70 border-line/80'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {/* Flipping Keystone Letter Tile */}
          <div
            key={`${stepIdx}-${shownKeystone}`}
            className="w-11 h-11 rounded-xl text-onaccent font-mono font-extrabold text-xl flex items-center justify-center letter-tile-accent shrink-0 animate-tile-flip select-none"
            title="Required starting letter"
          >
            {shownKeystone}
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1 flex-wrap min-h-[28px]">
              {displayedLetters.map((ch, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === step.word.length - 1 && isAcceptedNow;
                return (
                  <span
                    key={`${stepIdx}-${idx}`}
                    className={`w-6 h-7 rounded-md border font-mono font-bold text-xs inline-flex items-center justify-center animate-tile-pop ${
                      isRejectedNow
                        ? 'bg-vermilion text-onaccent border-vermilion-dark'
                        : isFirst
                        ? 'bg-teal text-onaccent border-teal-dark'
                        : isLast
                        ? 'bg-felt-tint text-felt-dark border-felt/50'
                        : 'bg-surface text-ink border-line'
                    }`}
                  >
                    {ch}
                  </span>
                );
              })}
              {phase === 'typing' && (
                <span className="w-0.5 h-5 bg-teal rounded-full animate-pulse ml-0.5" />
              )}
            </div>

            <div className="text-xs text-ink-muted truncate">
              {isRejectedNow ? (
                <span className="text-vermilion-dark font-semibold inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{step.rejected}</span>
                </span>
              ) : isAcceptedNow && step.verbBurn ? (
                <span className="text-vermilion-dark font-medium inline-flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Verb <strong>{step.verbBurn}</strong> burned (takes, taking, taken locked)
                  </span>
                </span>
              ) : isAcceptedNow ? (
                <span className="text-felt-dark font-medium inline-flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {activePlayer.name} · {step.speedTag}
                  </span>
                </span>
              ) : (
                <span>{activePlayer.name} is typing...</span>
              )}
            </div>
          </div>
        </div>

        {/* Score Burst Pill */}
        {isAcceptedNow && step.points && (
          <div
            key={`pts-${stepIdx}`}
            className="font-mono font-extrabold text-sm text-felt-dark bg-felt-tint border border-felt/35 px-2.5 py-1 rounded-lg tabular-nums shrink-0 animate-score-burst"
          >
            +{step.points}
          </div>
        )}
      </div>

      {/* Compact Growing Chain Trail */}
      <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-xs">
        {chain.length === 0 ? (
          <span className="text-ink-muted">Chain starting with letter A...</span>
        ) : (
          chain.map((item, i) => (
            <React.Fragment key={`${item.word}-${i}`}>
              {i > 0 && <span className="text-ink-muted font-mono">→</span>}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-board/80 border border-line/80 font-mono font-semibold text-ink animate-tile-pop">
                <span className="text-teal-text">{item.word.charAt(0).toUpperCase()}</span>
                <span>{item.word.slice(1, -1)}</span>
                <span className="text-felt-dark">{item.word.charAt(item.word.length - 1).toUpperCase()}</span>
                {item.verbBurn && <Flame className="w-3 h-3 text-vermilion" />}
              </span>
            </React.Fragment>
          ))
        )}
      </div>
    </div>
  );
};
