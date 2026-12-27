import React, { useState, useEffect } from 'react';

const APPLE_EMOJI_BASE = 'https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/';

function emojiToCodepoint(emoji: string): string {
  return Array.from(emoji)
    .map((ch) => ch.codePointAt(0)?.toString(16))
    .filter(Boolean)
    .join('-');
}

interface EmojiGraphicProps {
  emoji: string;
  sizePx?: number;
  className?: string;
}

/**
 * Renders high-DPI sculpted Apple-style dimensional emoji artwork
 * with automatic graceful fallback to native emoji when offline.
 */
export const EmojiGraphic: React.FC<EmojiGraphicProps> = ({
  emoji,
  sizePx = 22,
  className = ''
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [emoji]);

  if (failed || !emoji) {
    return (
      <span
        className={`leading-none select-none ${className}`}
        style={{ fontSize: `${Math.round(sizePx * 0.92)}px` }}
        aria-hidden="true"
      >
        {emoji}
      </span>
    );
  }

  const code = emojiToCodepoint(emoji);
  const src = `${APPLE_EMOJI_BASE}${code}.png`;

  return (
    <img
      src={src}
      alt=""
      width={sizePx}
      height={sizePx}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`object-contain select-none pointer-events-none drop-shadow-[0_2px_3px_rgba(0,0,0,0.26)] ${className}`}
      style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
      aria-hidden="true"
    />
  );
};
