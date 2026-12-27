import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'neutral';
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onCancel
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 dark:bg-black/75 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div className="relative w-full max-w-md glass-modal rounded-2xl p-6 space-y-5 animate-tile-pop">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                tone === 'danger'
                  ? 'bg-vermilion-tint text-vermilion-dark border-vermilion/40'
                  : 'bg-teal-tint text-teal-text border-teal/35'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 id="confirm-dialog-title" className="ts-title text-lg text-ink leading-snug">
                {title}
              </h2>
              <p id="confirm-dialog-desc" className="text-sm text-ink-muted leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-tray transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-line/80">
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            className="h-10 px-4 rounded-xl bg-board hover:bg-tray border border-line text-sm font-medium text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className={`h-10 px-4 rounded-xl text-sm font-semibold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 ${
              tone === 'danger'
                ? 'bg-vermilion hover:bg-vermilion-dark text-onaccent border border-vermilion-dark shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_16px_rgba(150,53,39,0.35)] focus-visible:ring-vermilion'
                : 'ts-button'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
