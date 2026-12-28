import React, { useState, useMemo } from 'react';
import { WordEntry } from '@dict-game/shared';
import { Book, Flame, ChevronDown, ChevronUp, Layers, Zap } from 'lucide-react';
import { PlayerAvatar, hexToRgba } from './PlayerAvatar.js';

interface WordChainProps {
  chain: WordEntry[];
  hideHeader?: boolean;
}

const WordChainInner: React.FC<WordChainProps> = ({ chain, hideHeader = false }) => {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const reversed = useMemo(() => [...chain].reverse(), [chain]);

  if (chain.length === 0) {
    return (
      <div className="w-full bg-board/70 border border-dashed border-line rounded-xl p-5 sm:p-6 text-center text-ink-muted space-y-1">
        <p className="text-sm font-medium text-ink">No words played yet</p>
        <p className="text-xs">The first word starts the chain and locks its root family.</p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-2.5">
      {!hideHeader && (
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">Word chain</h3>
          <span className="text-xs text-ink-muted tabular-nums">
            {chain.length} {chain.length === 1 ? 'word' : 'words'}
          </span>
        </div>
      )}

      <div
        className="max-h-[380px] sm:max-h-[360px] overflow-y-auto pr-1 will-change-scroll"
        style={{ contain: 'content', WebkitOverflowScrolling: 'touch' }}
      >
        {reversed.map((entry, idx) => {
          const isLatest = idx === 0;
          const isOldest = idx === reversed.length - 1;
          const isExpanded = expandedIndex === idx || isLatest;
          const firstLetter = entry.word.charAt(0).toUpperCase();
          const middle = entry.word.slice(1, -1);
          const lastLetter = entry.word.charAt(entry.word.length - 1).toUpperCase();
          const hasFamilyBurn = !entry.isVerb && Boolean(entry.familyRoot);
          const sb = entry.scoreBreakdown;
          const pts = entry.pointsEarned ?? sb?.total;
          const nodeColor = entry.playerColor || '#105666';

          return (
            <div
              key={`${entry.turnNumber}-${entry.word}`}
              className="relative flex items-stretch gap-2.5"
            >
              {/* Connected vertical chain spine */}
              <div className="w-4 flex flex-col items-center shrink-0 select-none" aria-hidden="true">
                <div
                  className="w-0.5 h-5"
                  style={{
                    backgroundColor: isLatest ? 'transparent' : hexToRgba(nodeColor, 0.35)
                  }}
                />
                <span
                  className="w-3 h-3 rounded-full shrink-0 border-2"
                  style={{
                    backgroundColor: nodeColor,
                    borderColor: isLatest ? 'rgb(var(--color-surface))' : hexToRgba(nodeColor, 0.4),
                    boxShadow: isLatest ? `0 0 0 3px ${hexToRgba(nodeColor, 0.28)}` : undefined
                  }}
                />
                <div
                  className="w-0.5 flex-1 min-h-[16px]"
                  style={{
                    backgroundColor: isOldest ? 'transparent' : hexToRgba(nodeColor, 0.28)
                  }}
                />
              </div>

              {/* Word Entry Card */}
              <div
                className={`flex-1 min-w-0 mb-2 rounded-xl border ${
                  isLatest
                    ? 'bg-surface border-teal/55 shadow-board-xs'
                    : 'bg-board border-line hover:bg-surface'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpandedIndex(isExpanded && !isLatest ? null : idx)}
                  aria-expanded={isExpanded}
                  className="w-full p-2.5 sm:p-3 flex items-center justify-between gap-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal rounded-xl"
                >
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    <PlayerAvatar
                      avatar={entry.playerAvatar}
                      name={entry.playerName}
                      color={entry.playerColor}
                      size="xs"
                    />

                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-sm sm:text-base font-mono font-bold tracking-wide text-ink break-all">
                          <span className="text-teal-text">{firstLetter}</span>
                          <span>{middle}</span>
                          <span className="text-felt-dark underline decoration-2 underline-offset-2">
                            {lastLetter}
                          </span>
                        </span>

                        {entry.isVerb && (
                          <Flame
                            className="w-3.5 h-3.5 text-vermilion shrink-0"
                            aria-label={`Verb root ${entry.verbRoot} burned`}
                          />
                        )}
                        {hasFamilyBurn && (
                          <Layers
                            className="w-3.5 h-3.5 text-teal-text shrink-0"
                            aria-label={`Word family ${entry.familyRoot} burned`}
                          />
                        )}
                        {entry.isImported && (
                          <span className="text-xs text-ink-muted bg-tray px-1.5 py-0.5 rounded">
                            Saved
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-ink-muted flex items-center gap-1.5">
                        <span className="truncate max-w-[110px]">{entry.playerName}</span>
                        <span>·</span>
                        <span className="tabular-nums">#{entry.turnNumber}</span>
                        {entry.responseTimeMs !== undefined && !entry.isImported && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">{(entry.responseTimeMs / 1000).toFixed(1)}s</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {typeof pts === 'number' && !entry.isImported && (
                      <span className="font-mono text-xs font-bold text-felt-dark bg-felt-tint px-2 py-0.5 rounded-md tabular-nums">
                        +{pts}
                      </span>
                    )}
                    <span className="text-ink-muted">
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-3 pb-3 pt-2 text-xs text-ink border-t border-line/70 space-y-2">
                    {entry.definition ? (
                      <div className="flex items-start gap-2">
                        <Book className="w-3.5 h-3.5 text-ink-muted shrink-0 mt-0.5" />
                        <p className="text-ink-muted leading-relaxed">{entry.definition}</p>
                      </div>
                    ) : (
                      <p className="text-ink-muted">Verified English word.</p>
                    )}

                    {sb && !entry.isImported && (
                      <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                        <span className="px-2 py-0.5 rounded bg-board border border-line text-ink">
                          Length +{sb.baseLength}
                        </span>
                        {sb.speedBonus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-felt-tint text-felt-dark inline-flex items-center gap-1">
                            <Zap className="w-3 h-3" />
                            {sb.speedTier === 'blitz' ? 'Blitz' : sb.speedTier === 'swift' ? 'Swift' : 'Steady'} +{sb.speedBonus}
                          </span>
                        )}
                        {sb.stallPenalty < 0 && (
                          <span className="px-2 py-0.5 rounded bg-vermilion-tint text-vermilion-dark">
                            Slow play {sb.stallPenalty}
                          </span>
                        )}
                        {sb.hardStartBonus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-ochre-tint text-ochre-dark">
                            Hard start +{sb.hardStartBonus}
                          </span>
                        )}
                        {sb.rareLetterBonus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-teal-tint text-teal-text">
                            Rare letters +{sb.rareLetterBonus}
                          </span>
                        )}
                        {sb.trapEndingBonus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-vermilion-tint text-vermilion-dark">
                            Trap end +{sb.trapEndingBonus}
                          </span>
                        )}
                        {sb.streakBonus > 0 && (
                          <span className="px-2 py-0.5 rounded bg-ochre-tint text-ochre-dark">
                            {sb.streakCount}x streak +{sb.streakBonus}
                          </span>
                        )}
                      </div>
                    )}

                    {entry.isVerb && entry.verbRoot && (
                      <p className="text-vermilion-dark">
                        Verb locked: <strong>{entry.verbRoot}</strong> and all conjugations are burned.
                      </p>
                    )}

                    {hasFamilyBurn && entry.familyRoot && (
                      <p className="text-teal-text">
                        Family locked: <strong>{entry.familyRoot}</strong> (plurals and inflections burned).
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const WordChain = React.memo(WordChainInner);
