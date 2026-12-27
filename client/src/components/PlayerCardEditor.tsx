import React, { useState } from 'react';
import {
  AVATAR_FRAMES,
  CARD_PATTERNS,
  CURATED_COLORS,
  EMOJI_AVATARS,
  EMOJI_FAMILIES,
  ICON_AVATARS,
  ICON_FAMILIES,
  PLAYER_TITLES,
  type AvatarFrame,
  type CardPattern
} from '@dict-game/shared';
import { Pipette } from 'lucide-react';
import {
  ICON_MAP,
  PlayerAvatar,
  getCardPatternStyle,
  getVibrantEmblemColor,
  hexToRgba
} from './PlayerAvatar.js';
import { PlayerCardPreview } from './PlayerCardPreview.js';
import { EmojiGraphic } from './EmojiGraphic.js';
import { SlidingTabs } from './SlidingTabs.js';
import { sounds } from '../utils/audio.js';

export interface PlayerCardProfile {
  name: string;
  avatar: string;
  color: string;
  title: string;
  cardPattern: CardPattern;
  avatarFrame: AvatarFrame;
}

const PATTERN_LABELS: Record<CardPattern, string> = {
  none: 'Solid',
  stripes: 'Stripes',
  dots: 'Dots',
  grid: 'Grid',
  waves: 'Waves',
  chevrons: 'Weave'
};

const FRAME_LABELS: Record<AvatarFrame, string> = {
  rounded: 'Tile',
  circle: 'Round',
  hex: 'Hex',
  ring: 'Ring',
  stamp: 'Stamp'
};

interface PlayerCardEditorProps {
  profile: PlayerCardProfile;
  onChange: (patch: Partial<PlayerCardProfile>) => void;
  showNameInput?: boolean;
  nameWarning?: boolean;
  compact?: boolean;
}

export const PlayerCardEditor: React.FC<PlayerCardEditorProps> = ({
  profile,
  onChange,
  showNameInput = true,
  nameWarning = false,
  compact = false
}) => {
  const [section, setSection] = useState<'token' | 'style' | 'title'>('token');
  const initialTokenTab = profile.avatar.startsWith('icon:')
    ? 'icons'
    : profile.avatar.startsWith('monogram:')
    ? 'monogram'
    : 'emoji';
  const [tokenTab, setTokenTab] = useState<'emoji' | 'icons' | 'monogram'>(initialTokenTab);

  const initialEmojiFamily =
    EMOJI_FAMILIES.find((f) => (f.items as readonly string[]).includes(profile.avatar))?.id ||
    EMOJI_FAMILIES[0].id;
  const initialIconFamily =
    ICON_FAMILIES.find((f) => (f.items as readonly string[]).includes(profile.avatar))?.id ||
    ICON_FAMILIES[0].id;

  const [emojiFamilyId, setEmojiFamilyId] = useState<string>(initialEmojiFamily);
  const [iconFamilyId, setIconFamilyId] = useState<string>(initialIconFamily);

  const activeEmojiFamily =
    EMOJI_FAMILIES.find((f) => f.id === emojiFamilyId) || EMOJI_FAMILIES[0];
  const activeIconFamily =
    ICON_FAMILIES.find((f) => f.id === iconFamilyId) || ICON_FAMILIES[0];

  const vibrantIconColor = getVibrantEmblemColor(profile.color);

  const monogramValue = profile.avatar.startsWith('monogram:')
    ? profile.avatar.slice('monogram:'.length)
    : (profile.name.trim().slice(0, 2) || 'WC').toUpperCase();

  const handleShuffle = () => {
    const useIcon = Math.random() < 0.35;
    const nextAvatar = useIcon
      ? ICON_AVATARS[Math.floor(Math.random() * ICON_AVATARS.length)]
      : EMOJI_AVATARS[Math.floor(Math.random() * EMOJI_AVATARS.length)];
    const nextColor = CURATED_COLORS[Math.floor(Math.random() * CURATED_COLORS.length)];
    const nextPattern = CARD_PATTERNS[Math.floor(Math.random() * CARD_PATTERNS.length)];
    const nextFrame = AVATAR_FRAMES[Math.floor(Math.random() * AVATAR_FRAMES.length)];
    const nextTitle = PLAYER_TITLES[Math.floor(Math.random() * PLAYER_TITLES.length)];

    setTokenTab(useIcon ? 'icons' : 'emoji');
    if (useIcon) {
      const fam = ICON_FAMILIES.find((f) => (f.items as readonly string[]).includes(nextAvatar));
      if (fam) setIconFamilyId(fam.id);
    } else {
      const fam = EMOJI_FAMILIES.find((f) => (f.items as readonly string[]).includes(nextAvatar));
      if (fam) setEmojiFamilyId(fam.id);
    }

    sounds.playChime();
    onChange({
      avatar: nextAvatar,
      color: nextColor,
      cardPattern: nextPattern,
      avatarFrame: nextFrame,
      title: nextTitle
    });
  };

  return (
    <div className="space-y-4">
      {/* Live Collectible Card Preview */}
      <PlayerCardPreview
        name={profile.name}
        avatar={profile.avatar}
        color={profile.color}
        title={profile.title}
        cardPattern={profile.cardPattern}
        avatarFrame={profile.avatarFrame}
        onShuffle={handleShuffle}
        compact={compact}
      />

      {/* Nickname input right beneath card */}
      {showNameInput && (
        <div className="space-y-1">
          <label htmlFor="home-player-name" className="text-sm font-medium text-ink block">
            Nickname
          </label>
          <input
            id="home-player-name"
            type="text"
            value={profile.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Enter your name"
            maxLength={18}
            className={`w-full px-3.5 py-2.5 bg-board border rounded-xl text-ink font-medium text-base placeholder:text-ink-muted/55 focus:outline-none focus:ring-2 transition-colors ${
              nameWarning
                ? 'border-vermilion focus:border-vermilion focus:ring-vermilion/20'
                : 'border-line focus:border-teal focus:ring-teal/20'
            }`}
          />
          {nameWarning && (
            <p className="text-xs text-vermilion-dark">Enter a nickname before hosting or joining a room.</p>
          )}
        </div>
      )}

      {/* 3-Tab Studio Switcher (Gliding Liquid Glass) */}
      <SlidingTabs
        ariaLabel="Card customization sections"
        value={section}
        onChange={setSection}
        fullWidth
        size="md"
        options={[
          { id: 'token', label: 'Token' },
          { id: 'style', label: 'Card style' },
          { id: 'title', label: 'Title' }
        ]}
      />

      {/* TAB 1: TOKEN (Emoji Families / Icon Families / Monogram) */}
      {section === 'token' && (
        <div className="space-y-3 animate-fade-in">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <SlidingTabs
              ariaLabel="Token emblem type"
              value={tokenTab}
              size="xs"
              onChange={(next) => {
                setTokenTab(next);
                if (next === 'monogram' && !profile.avatar.startsWith('monogram:')) {
                  const initials = (
                    profile.name.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 2) || 'WC'
                  ).toUpperCase();
                  onChange({ avatar: `monogram:${initials}` });
                }
              }}
              options={[
                { id: 'emoji', label: 'Emoji' },
                { id: 'icons', label: 'Icons' },
                { id: 'monogram', label: 'Letters' }
              ]}
            />

            {/* Family Pills for Emoji / Icons */}
            {tokenTab === 'emoji' && (
              <SlidingTabs
                ariaLabel="Emoji families"
                value={activeEmojiFamily.id}
                onChange={setEmojiFamilyId}
                size="xs"
                options={EMOJI_FAMILIES.map((f) => ({ id: f.id, label: f.label }))}
              />
            )}

            {tokenTab === 'icons' && (
              <SlidingTabs
                ariaLabel="Icon families"
                value={activeIconFamily.id}
                onChange={setIconFamilyId}
                size="xs"
                options={ICON_FAMILIES.map((f) => ({ id: f.id, label: f.label }))}
              />
            )}
          </div>

          {tokenTab === 'monogram' ? (
            <div className="bg-board border border-line rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1 flex-1">
                  <label htmlFor="monogram-input" className="text-sm font-medium text-ink block">
                    1–2 letter monogram
                  </label>
                  <input
                    id="monogram-input"
                    type="text"
                    value={monogramValue}
                    maxLength={2}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 2);
                      onChange({ avatar: `monogram:${clean || 'W'}` });
                    }}
                    placeholder="AL"
                    className="w-28 px-3 py-2 bg-surface border border-line rounded-lg font-mono font-bold text-lg uppercase tracking-widest text-ink text-center focus:outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
                  />
                </div>
                <PlayerAvatar
                  avatar={`monogram:${monogramValue || 'W'}`}
                  color={profile.color}
                  frame={profile.avatarFrame}
                  size="lg"
                />
              </div>
              <p className="text-xs text-ink-muted">
                Embossed initials rendered in your card color and frame.
              </p>
            </div>
          ) : tokenTab === 'emoji' ? (
            <div className={`grid ${compact ? 'grid-cols-4 sm:grid-cols-8 gap-1.5' : 'grid-cols-4 sm:grid-cols-8 gap-2'}`}>
              {activeEmojiFamily.items.map((av) => {
                const isSelected = profile.avatar === av;
                return (
                  <button
                    key={av}
                    type="button"
                    onClick={() => onChange({ avatar: av })}
                    aria-label={`Select emoji ${av}`}
                    aria-pressed={isSelected}
                    className={`h-11 rounded-xl flex items-center justify-center border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                      isSelected
                        ? 'scale-[1.04] shadow-board-xs'
                        : 'bg-board border-line hover:bg-tray hover:-translate-y-0.5'
                    }`}
                    style={
                      isSelected
                        ? {
                            backgroundImage: `linear-gradient(145deg, ${hexToRgba(profile.color, 0.34)}, ${hexToRgba(profile.color, 0.14)})`,
                            borderColor: profile.color
                          }
                        : undefined
                    }
                  >
                    <EmojiGraphic emoji={av} sizePx={26} />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {activeIconFamily.items.map((av) => {
                const isSelected = profile.avatar === av;
                const IconComp = ICON_MAP[av];
                const label = av.replace('icon:', '');
                return (
                  <button
                    key={av}
                    type="button"
                    onClick={() => onChange({ avatar: av })}
                    aria-label={`Select icon ${label}`}
                    aria-pressed={isSelected}
                    className={`py-2.5 px-2 rounded-xl flex flex-col items-center justify-center gap-1.5 border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                      isSelected
                        ? 'shadow-board-xs'
                        : 'bg-board border-line hover:bg-tray hover:-translate-y-0.5'
                    }`}
                    style={
                      isSelected
                        ? {
                            backgroundImage: `linear-gradient(145deg, ${hexToRgba(profile.color, 0.34)}, ${hexToRgba(profile.color, 0.14)})`,
                            borderColor: profile.color
                          }
                        : undefined
                    }
                  >
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center"
                      style={{
                        backgroundColor: hexToRgba(profile.color, isSelected ? 0.28 : 0.16),
                        color: vibrantIconColor
                      }}
                    >
                      {IconComp && <IconComp className="w-4 h-4" strokeWidth={2.2} />}
                    </span>
                    <span className="text-[11px] font-medium text-ink capitalize leading-none">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STYLE (Color + Custom Picker + Pattern + Frame) */}
      {section === 'style' && (
        <div className="space-y-4 animate-fade-in">
          {/* Colors + Custom Hex Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-muted">Card color</span>
              <span className="text-xs font-mono text-ink-muted uppercase">{profile.color}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {CURATED_COLORS.map((c) => {
                const active = profile.color.toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onChange({ color: c })}
                    aria-label={`Select color ${c}`}
                    aria-pressed={active}
                    className={`w-7 h-7 rounded-full transition-transform border border-ink/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                      active
                        ? 'scale-115 ring-2 ring-ink ring-offset-2 ring-offset-surface'
                        : 'opacity-85 hover:opacity-100 hover:scale-110'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                );
              })}

              {/* Custom color picker */}
              <label
                className="relative w-7 h-7 rounded-full border border-dashed border-ink-muted bg-board hover:bg-tray inline-flex items-center justify-center cursor-pointer transition-colors"
                title="Pick any custom color"
              >
                <Pipette className="w-3.5 h-3.5 text-ink" />
                <input
                  type="color"
                  aria-label="Pick custom color"
                  value={profile.color}
                  onChange={(e) => onChange({ color: e.target.value })}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Card Banner Pattern (visual preview on every button) */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink-muted block">Banner pattern</span>
            <div className="grid grid-cols-3 gap-2">
              {CARD_PATTERNS.map((pat) => {
                const active = profile.cardPattern === pat;
                return (
                  <button
                    key={pat}
                    type="button"
                    onClick={() => onChange({ cardPattern: pat })}
                    aria-pressed={active}
                    className={`rounded-xl border overflow-hidden text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                      active ? 'border-teal ring-1 ring-teal' : 'border-line hover:border-ink-muted'
                    }`}
                  >
                    <div
                      className="h-8 w-full border-b border-line/50"
                      style={getCardPatternStyle(pat, profile.color)}
                    />
                    <span className="block px-2 py-1 text-xs font-medium text-ink bg-board">
                      {PATTERN_LABELS[pat]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Avatar Frame (actual shape preview on every button) */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-ink-muted block">Token frame</span>
            <div className="grid grid-cols-5 gap-1.5">
              {AVATAR_FRAMES.map((fr) => {
                const active = profile.avatarFrame === fr;
                return (
                  <button
                    key={fr}
                    type="button"
                    onClick={() => onChange({ avatarFrame: fr })}
                    aria-pressed={active}
                    className={`p-2 rounded-xl border flex flex-col items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                      active
                        ? 'bg-teal-tint/60 border-teal text-ink'
                        : 'bg-board border-line text-ink-muted hover:text-ink hover:bg-tray'
                    }`}
                  >
                    <PlayerAvatar
                      avatar={profile.avatar}
                      name={profile.name}
                      color={profile.color}
                      frame={fr}
                      size="xs"
                    />
                    <span className="text-[11px] font-medium leading-none">{FRAME_LABELS[fr]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TITLE (Preset + Custom Tagline) */}
      {section === 'title' && (
        <div className="space-y-3 animate-fade-in">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="player-title-input" className="text-xs font-medium text-ink-muted">
                Custom title (optional)
              </label>
              {profile.title && (
                <button
                  type="button"
                  onClick={() => onChange({ title: '' })}
                  className="text-xs text-ink-muted hover:text-ink underline"
                >
                  Clear
                </button>
              )}
            </div>
            <input
              id="player-title-input"
              type="text"
              value={profile.title}
              onChange={(e) => onChange({ title: e.target.value })}
              placeholder="e.g. Speed Demon"
              maxLength={24}
              className="w-full px-3 py-2 bg-board border border-line rounded-xl text-sm font-medium text-ink placeholder:text-ink-muted/55 focus:outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-ink-muted block">Quick picks</span>
            <div className="flex flex-wrap gap-1.5">
              {PLAYER_TITLES.map((t) => {
                const active = profile.title === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onChange({ title: t })}
                    aria-pressed={active}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'text-ink border-teal'
                        : 'bg-board text-ink-muted hover:text-ink border-line hover:bg-tray'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: hexToRgba(profile.color, 0.2),
                            borderColor: profile.color
                          }
                        : undefined
                    }
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
