import React from 'react';
import {
  Anchor,
  Bird,
  BookOpen,
  Bug,
  Cat,
  Compass,
  Crown,
  Droplet,
  Feather,
  Fish,
  Flame,
  Gem,
  Ghost,
  Hourglass,
  KeyRound,
  Leaf,
  Lightbulb,
  Medal,
  Moon,
  Mountain,
  Rocket,
  ScrollText,
  Shield,
  Skull,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  Sword,
  Trophy,
  Wand2,
  Wind,
  Zap
} from 'lucide-react';
import type { AvatarFrame, CardPattern } from '@dict-game/shared';
import { EmojiGraphic } from './EmojiGraphic.js';

export const ICON_MAP: Record<
  string,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  // Crests
  'icon:crown': Crown,
  'icon:shield': Shield,
  'icon:sword': Sword,
  'icon:flame': Flame,
  'icon:gem': Gem,
  'icon:sparkles': Sparkles,
  'icon:trophy': Trophy,
  'icon:medal': Medal,
  'icon:star': Star,
  // Nature
  'icon:moon': Moon,
  'icon:sun': Sun,
  'icon:zap': Zap,
  'icon:snowflake': Snowflake,
  'icon:droplet': Droplet,
  'icon:wind': Wind,
  'icon:leaf': Leaf,
  'icon:mountain': Mountain,
  // Lexicon
  'icon:feather': Feather,
  'icon:book': BookOpen,
  'icon:scroll': ScrollText,
  'icon:compass': Compass,
  'icon:hourglass': Hourglass,
  'icon:key': KeyRound,
  'icon:lightbulb': Lightbulb,
  'icon:wand': Wand2,
  // Wild
  'icon:cat': Cat,
  'icon:bird': Bird,
  'icon:fish': Fish,
  'icon:bug': Bug,
  'icon:ghost': Ghost,
  'icon:skull': Skull,
  'icon:rocket': Rocket,
  'icon:anchor': Anchor
};

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (!/^[a-f0-9]{6}$/i.test(clean)) return [18, 92, 104];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Computes a bright, jewel-toned foreground tint from any hex color so icons and
 * monograms stay vibrant and legible even when a player picks a dark color in dark mode.
 */
export function getVibrantEmblemColor(hex: string): string {
  const [r, g, b] = parseHex(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance < 0.52) {
    const mix = 0.42;
    const nr = Math.round(r + (255 - r) * mix);
    const ng = Math.round(g + (255 - g) * mix);
    const nb = Math.round(b + (255 - b) * mix);
    return `rgb(${nr}, ${ng}, ${nb})`;
  }
  return hex;
}

export function getCardPatternStyle(
  pattern: CardPattern = 'stripes',
  color: string = '#105666'
): React.CSSProperties {
  const brightStroke = encodeURIComponent(hexToRgba(getVibrantEmblemColor(color), 0.52));
  const strong = hexToRgba(color, 0.46);
  const medium = hexToRgba(color, 0.34);
  const soft = hexToRgba(color, 0.18);
  const lineTint = hexToRgba(getVibrantEmblemColor(color), 0.44);

  switch (pattern) {
    case 'none':
      return {
        backgroundImage: `linear-gradient(135deg, ${strong} 0%, ${soft} 100%)`
      };
    case 'stripes':
      return {
        backgroundColor: soft,
        backgroundImage: `repeating-linear-gradient(-45deg, ${medium} 0 8px, transparent 8px 18px), linear-gradient(135deg, ${medium} 0%, transparent 100%)`
      };
    case 'dots':
      return {
        backgroundColor: soft,
        backgroundImage: `radial-gradient(${lineTint} 1.8px, transparent 1.8px), linear-gradient(135deg, ${medium} 0%, transparent 100%)`,
        backgroundSize: '12px 12px, 100% 100%'
      };
    case 'grid':
      return {
        backgroundColor: soft,
        backgroundImage: `linear-gradient(${lineTint} 1px, transparent 1px), linear-gradient(90deg, ${lineTint} 1px, transparent 1px), linear-gradient(135deg, ${medium} 0%, transparent 100%)`,
        backgroundSize: '14px 14px, 14px 14px, 100% 100%'
      };
    case 'waves': {
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='16' viewBox='0 0 32 16'><path d='M0 8 Q8 1 16 8 T32 8' fill='none' stroke='${brightStroke}' stroke-width='2'/></svg>`;
      return {
        backgroundColor: soft,
        backgroundImage: `url("data:image/svg+xml,${svg}"), linear-gradient(135deg, ${medium} 0%, transparent 100%)`,
        backgroundSize: '32px 16px, 100% 100%'
      };
    }
    case 'chevrons': {
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='22' height='16' viewBox='0 0 22 16'><path d='M0 12 L11 3 L22 12' fill='none' stroke='${brightStroke}' stroke-width='2'/></svg>`;
      return {
        backgroundColor: soft,
        backgroundImage: `url("data:image/svg+xml,${svg}"), linear-gradient(135deg, ${medium} 0%, transparent 100%)`,
        backgroundSize: '22px 16px, 100% 100%'
      };
    }
    default:
      return {
        backgroundImage: `linear-gradient(135deg, ${medium} 0%, ${soft} 100%)`
      };
  }
}

export interface PlayerAvatarProps {
  avatar?: string;
  name?: string;
  color?: string;
  frame?: AvatarFrame;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<PlayerAvatarProps['size']>,
  { box: string; icon: string; emojiPx: number; mono: string }
> = {
  xs: { box: 'w-7 h-7', icon: 'w-4 h-4', emojiPx: 17, mono: 'text-[11px]' },
  sm: { box: 'w-9 h-9', icon: 'w-5 h-5', emojiPx: 22, mono: 'text-xs' },
  md: { box: 'w-11 h-11', icon: 'w-5 h-5', emojiPx: 26, mono: 'text-sm' },
  lg: { box: 'w-14 h-14', icon: 'w-7 h-7', emojiPx: 34, mono: 'text-base' },
  xl: { box: 'w-16 h-16', icon: 'w-8 h-8', emojiPx: 40, mono: 'text-lg' }
};

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  avatar,
  name,
  color = '#105666',
  frame = 'rounded',
  size = 'md',
  className = ''
}) => {
  const s = SIZE_CLASSES[size];
  const IconComp = avatar ? ICON_MAP[avatar] : undefined;
  const isMonogram = Boolean(avatar?.startsWith('monogram:'));
  const monogramText = isMonogram ? avatar!.slice('monogram:'.length).trim().toUpperCase().slice(0, 2) : '';
  const vibrantFg = getVibrantEmblemColor(color);
  const sheenBg = `linear-gradient(145deg, ${hexToRgba(color, 0.34)} 0%, ${hexToRgba(color, 0.14)} 100%)`;

  const content = IconComp ? (
    <IconComp
      className={`${s.icon} drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)]`}
      strokeWidth={2.2}
    />
  ) : isMonogram && monogramText ? (
    <span className={`${s.mono} font-mono font-extrabold tracking-tight leading-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]`}>
      {monogramText}
    </span>
  ) : avatar ? (
    <EmojiGraphic emoji={avatar} sizePx={s.emojiPx} />
  ) : (
    <span className={`${s.mono} font-mono font-bold uppercase`}>
      {(name || '?').charAt(0)}
    </span>
  );

  if (frame === 'hex') {
    return (
      <div
        className={`${s.box} relative flex items-center justify-center shrink-0 select-none ${className}`}
        aria-hidden="true"
      >
        <div
          className="absolute inset-0"
          style={{
            clipPath: 'polygon(25% 4%, 75% 4%, 98% 50%, 75% 96%, 25% 96%, 2% 50%)',
            backgroundColor: color
          }}
        />
        <div
          className="absolute inset-[2px] flex items-center justify-center bg-surface"
          style={{
            clipPath: 'polygon(25% 4%, 75% 4%, 98% 50%, 75% 96%, 25% 96%, 2% 50%)'
          }}
        >
          <div
            className="w-full h-full flex items-center justify-center"
            style={{
              backgroundImage: sheenBg,
              color: vibrantFg
            }}
          >
            {content}
          </div>
        </div>
      </div>
    );
  }

  const shapeClass =
    frame === 'circle'
      ? 'rounded-full border-2'
      : frame === 'ring'
      ? 'rounded-full border-2 ring-2 ring-offset-2 ring-offset-surface'
      : frame === 'stamp'
      ? 'rounded-xl border-2 border-dashed'
      : 'rounded-xl border-2';

  const boxShadowStyle =
    frame === 'rounded'
      ? `inset 0 1px 0 rgba(255,255,255,0.22), 0 2px 0 ${hexToRgba(color, 0.5)}`
      : 'inset 0 1px 0 rgba(255,255,255,0.18)';

  return (
    <div
      className={`${s.box} ${shapeClass} flex items-center justify-center shrink-0 font-semibold select-none bg-surface ${className}`}
      style={{
        backgroundImage: sheenBg,
        borderColor: hexToRgba(color, 0.85),
        color: vibrantFg,
        boxShadow: boxShadowStyle,
        ...(frame === 'ring' ? ({ '--tw-ring-color': hexToRgba(color, 0.58) } as React.CSSProperties) : {})
      }}
      aria-hidden="true"
    >
      {content}
    </div>
  );
};
