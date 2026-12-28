import React from 'react';
import { Violation } from '@dict-game/shared';
import { AlertTriangle, Flame, Clock, XCircle, X, Layers } from 'lucide-react';

interface ViolationBannerProps {
  violation: Violation | null;
  onDismiss?: () => void;
}

export const ViolationBanner: React.FC<ViolationBannerProps> = ({ violation, onDismiss }) => {
  if (!violation) return null;

  const getIcon = () => {
    switch (violation.type) {
      case 'VERB_FORM_BURNED':
        return <Flame className="w-5 h-5 text-vermilion shrink-0" />;
      case 'WORD_FORM_BURNED':
        return <Layers className="w-5 h-5 text-vermilion shrink-0" />;
      case 'TIMEOUT':
        return <Clock className="w-5 h-5 text-vermilion shrink-0" />;
      case 'DUPLICATE_WORD':
        return <AlertTriangle className="w-5 h-5 text-vermilion shrink-0" />;
      default:
        return <XCircle className="w-5 h-5 text-vermilion shrink-0" />;
    }
  };

  const getTitle = () => {
    switch (violation.type) {
      case 'VERB_FORM_BURNED':
        return 'Verb family already burned';
      case 'WORD_FORM_BURNED':
        return violation.formKind === 'noun'
          ? 'Singular/plural already burned'
          : 'Word family already burned';
      case 'DUPLICATE_WORD':
        return 'Word already played';
      case 'WRONG_START_LETTER':
        return 'Wrong starting letter';
      case 'INVALID_DICTIONARY_WORD':
        return 'Not in dictionary';
      case 'TIMEOUT':
        return 'Turn time expired';
      case 'TOO_SHORT':
        return 'Word too short';
      default:
        return 'Rule violation';
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="w-full bg-vermilion-tint border border-vermilion/45 rounded-xl px-3 py-2 sm:p-3.5 animate-shake"
    >
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="flex items-start gap-2 sm:gap-3 min-w-0">
          <div className="mt-0.5 shrink-0">{getIcon()}</div>
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
              <span className="text-xs sm:text-sm font-semibold text-vermilion-dark leading-tight">
                {getTitle()}
              </span>
              <span className="text-[11px] sm:text-xs text-ink-muted tabular-nums">
                Turn {violation.turnNumber}
              </span>
            </div>

            <p className="text-xs sm:text-sm text-ink leading-snug">{violation.message}</p>

            {violation.originalWord && violation.originalPlayerName && (
              <p className="text-[11px] sm:text-xs text-ink-muted pt-0.5">
                Earlier: <strong className="font-mono text-ink">{violation.originalWord}</strong> by{' '}
                <strong className="text-ink">{violation.originalPlayerName}</strong> (T{violation.originalTurn})
              </p>
            )}
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss alert"
            className="text-ink-muted hover:text-ink p-1 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
