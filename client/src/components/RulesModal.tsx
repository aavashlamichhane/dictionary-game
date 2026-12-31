import React, { useEffect } from 'react';
import { X, Flame, Zap, Timer, Layers } from 'lucide-react';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 dark:bg-black/75 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
    >
      <div className="relative w-full max-w-2xl max-h-[88vh] flex flex-col glass-modal rounded-2xl overflow-hidden animate-tile-pop">
        <div className="flex items-center justify-between px-6 py-4 border-b border-line/80">
          <h2 id="rules-title" className="ts-title text-xl text-ink">
            How to play WordChain
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-tray transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm text-ink leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-semibold text-base text-ink">Link the last letter</h3>
            <p className="text-ink-muted">
              Every word must start with the final letter of the previous word and appear in the English dictionary (290,000+ words).
            </p>
            <div className="flex items-center gap-2 font-mono text-sm bg-board border border-line rounded-xl px-4 py-2.5 text-ink">
              <span>
                appl<strong className="text-teal-text">e</strong>
              </span>
              <span className="text-ink-muted">→</span>
              <span>
                <strong className="text-teal-text">e</strong>lephan<strong className="text-felt-dark">t</strong>
              </span>
              <span className="text-ink-muted">→</span>
              <span>
                <strong className="text-felt-dark">t</strong>ige<strong className="text-ochre-dark">r</strong>
              </span>
            </div>
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-vermilion-tint border border-vermilion/40 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-vermilion-dark">
                <Flame className="w-4 h-4" />
                <span>Verb-burn lock</span>
              </div>
              <p className="text-xs text-ink leading-relaxed">
                Play any verb form and its entire root family is locked for everyone. Playing <strong>took</strong> burns <strong>take, takes, taking, taken</strong>.
              </p>
            </div>

            <div className="bg-teal-tint border border-teal/40 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-teal-text">
                <Layers className="w-4 h-4" />
                <span>Exact word-family lock</span>
              </div>
              <p className="text-xs text-ink leading-relaxed">
                Singulars, plurals, and comparatives share a family by part of speech: <strong>leaf</strong> locks <strong>leaves</strong> (not <strong>left</strong>); <strong>mouse</strong> locks <strong>mice</strong>; <strong>fast</strong> locks <strong>faster / fastest</strong>. Playing a bridge word like <strong>leaves</strong> locks both families.
              </p>
            </div>
          </section>

          <section className="space-y-2.5 bg-board border border-line rounded-xl p-4">
            <div className="flex items-center gap-2 font-semibold text-base text-ink">
              <Zap className="w-4 h-4 text-felt" />
              <span>Fair scoring system</span>
            </div>
            <p className="text-xs text-ink-muted">
              Points balance vocabulary, speed, and board difficulty so stalling for long words or spamming 3-letter words cannot break the game.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="bg-surface border border-line rounded-lg p-3 space-y-0.5">
                <strong className="text-ink block">Diminishing word length</strong>
                <span className="text-ink-muted">3 letters = 15 pts, 4–6 = +6 each, 7–9 = +4 each, 10–14 = +2 each (capped at 55).</span>
              </div>
              <div className="bg-surface border border-line rounded-lg p-3 space-y-0.5">
                <strong className="text-ink block">Speed bonus &amp; anti-stall</strong>
                <span className="text-ink-muted">Fast plays earn Blitz (+28) or Swift (+10 to +25). On timed turns, stalling past 80% trims 25% of extra length points (no penalty when untimed).</span>
              </div>
              <div className="bg-surface border border-line rounded-lg p-3 space-y-0.5">
                <strong className="text-ink block">Hard letters &amp; traps</strong>
                <span className="text-ink-muted">Surviving a Q/X/Z/J/Y start gives +15 (+8 for K/V/W). Rare letters inside add up to +15. Ending on X/Z/Q/J gives +12 (+6 for Y).</span>
              </div>
              <div className="bg-surface border border-line rounded-lg p-3 space-y-0.5">
                <strong className="text-ink block">Streaks &amp; stuck-letter reset</strong>
                <span className="text-ink-muted">Clean turns add +5 per streak step (up to +25). If every active player misses the same letter in a row, a fresh letter is drawn (toggleable).</span>
              </div>
            </div>
          </section>

          <section className="flex items-start gap-3 bg-ochre-tint border border-ochre/40 rounded-xl p-4">
            <Timer className="w-5 h-5 text-ochre-dark shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-semibold text-ink">Total match time &amp; equal final round</h3>
              <p className="text-xs text-ink leading-relaxed">
                Hosts can set any total match duration (5, 10, or custom minutes). When the match clock hits 0:00, the game enters a <strong>Final Round</strong> so every remaining player in the round gets their turn before the highest scorer wins.
              </p>
            </div>
          </section>
        </div>

        <div className="px-6 py-3.5 border-t border-line/80 flex justify-end">
          <button type="button" onClick={onClose} className="ts-button text-sm">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
