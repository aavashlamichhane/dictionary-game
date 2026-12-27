import React, { useState, useRef } from 'react';
import type { AvatarFrame, CardPattern } from '@dict-game/shared';
import { Dices, Flame, Trophy } from 'lucide-react';
import { PlayerAvatar, getCardPatternStyle, hexToRgba } from './PlayerAvatar.js';

export interface PlayerCardPreviewProps {
  name: string;
  avatar: string;
  color: string;
  title?: string;
  cardPattern?: CardPattern;
  avatarFrame?: AvatarFrame;
  score?: number;
  streak?: number;
  wordsCount?: number;
  badgeLabel?: string;
  onShuffle?: () => void;
  compact?: boolean;
}

export const PlayerCardPreview: React.FC<PlayerCardPreviewProps> = ({
  name,
  avatar,
  color,
  title,
  cardPattern = 'stripes',
  avatarFrame = 'rounded',
  score,
  streak,
  wordsCount,
  badgeLabel,
  onShuffle,
  compact = false
}) => {
  const [spinning, setSpinning] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 25, active: false });
  const cardRef = useRef<HTMLDivElement>(null);

  const displayName = name.trim() || 'Your Name';
  const displayTitle = title?.trim();
  const hasRealStats = typeof score === 'number';

  const triggerShuffle = () => {
    if (!onShuffle) return;
    setSpinning(true);
    onShuffle();
    setTimeout(() => setSpinning(false), 460);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * 11;
    const rx = (0.5 - py) * 9;
    setTilt({
      rx,
      ry,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true
    });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 25, active: false });
  };

  return (
    <div style={{ perspective: '850px' }}>
      <div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="relative rounded-2xl overflow-hidden border glass-card will-change-transform"
        style={{
          borderColor: hexToRgba(color, tilt.active ? 0.72 : 0.5),
          transform: tilt.active
            ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(4px)`
            : 'rotateX(0deg) rotateY(0deg) translateZ(0px)',
          transition: tilt.active
            ? 'transform 90ms ease-out, border-color 200ms ease'
            : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), border-color 260ms ease'
        }}
      >
        {/* Dynamic interactive specular glass sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-300"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(240px circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 38%, transparent 72%)`
          }}
        />

        {/* Top Patterned Banner */}
        <div
          className={`relative w-full ${compact ? 'h-12' : 'h-16'} border-b flex items-start justify-between px-3.5 pt-2.5 transition-all duration-300`}
          style={{
            ...getCardPatternStyle(cardPattern, color),
            borderColor: hexToRgba(color, 0.32)
          }}
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full glass-pill text-ink">
            <span
              className="w-2 h-2 rounded-full shrink-0 transition-colors duration-300"
              style={{ backgroundColor: color }}
            />
            <span>{badgeLabel || 'Player card'}</span>
          </span>

          {onShuffle && (
            <button
              type="button"
              onClick={triggerShuffle}
              className="relative z-30 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full glass-pill text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
              title="Shuffle card style"
            >
              <Dices className={`w-3.5 h-3.5 text-teal-text ${spinning ? 'animate-spin-dice' : ''}`} />
              <span>Shuffle</span>
            </button>
          )}
        </div>

        {/* Card Body with Overlapping Framed Avatar */}
        <div className={`${compact ? 'px-3.5 pb-3 pt-2' : 'px-4 pb-4 pt-2.5'} relative z-10`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`${compact ? '-mt-7' : '-mt-9'} p-1 rounded-2xl bg-board shrink-0 shadow-board-xs`}>
                <PlayerAvatar
                  avatar={avatar}
                  name={displayName}
                  color={color}
                  frame={avatarFrame}
                  size={compact ? 'md' : 'lg'}
                />
              </div>

              <div className="min-w-0">
                <div className="ts-title text-lg sm:text-xl text-ink leading-tight truncate">
                  {displayName}
                </div>
                {displayTitle ? (
                  <div className="text-xs font-medium text-ink-muted truncate mt-0.5">
                    {displayTitle}
                  </div>
                ) : (
                  <div className="text-xs text-ink-muted/75 mt-0.5">No title set</div>
                )}
              </div>
            </div>

            {/* Right Stat Chip (real match stats or tabletop preview) */}
            <div className="shrink-0">
              {hasRealStats ? (
                <div className="flex flex-col items-end tabular-nums">
                  <span className="inline-flex items-center gap-1 font-mono font-bold text-base text-ink">
                    <Trophy className="w-3.5 h-3.5 text-ochre" />
                    {score} pts
                  </span>
                  <span className="text-xs text-ink-muted">
                    {wordsCount ?? 0} {wordsCount === 1 ? 'word' : 'words'}
                    {streak && streak >= 2 ? ` · ${streak}x` : ''}
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold px-2.5 py-1 rounded-lg bg-surface/90 border border-line text-ink tabular-nums">
                  <Flame className="w-3.5 h-3.5 text-ochre" />
                  <span>3x</span>
                  <span className="text-ink-muted">·</span>
                  <span className="text-felt-dark">+68</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
