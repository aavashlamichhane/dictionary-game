import React, { useState, useEffect } from 'react';
import {
  AVATAR_FRAMES,
  CARD_PATTERNS,
  CURATED_COLORS,
  EMOJI_AVATARS,
  MAX_PLAYERS,
  type AvatarFrame,
  type CardPattern
} from '@dict-game/shared';
import { Users, Smartphone, KeyRound, AlertCircle } from 'lucide-react';
import { sounds } from '../utils/audio.js';
import { PlayerCardEditor, type PlayerCardProfile } from '../components/PlayerCardEditor.js';
import { LandingDemoVisualizer } from '../components/LandingDemoVisualizer.js';

interface HomeProps {
  onCreateRoom: (profile: PlayerCardProfile) => void;
  onJoinRoom: (code: string, profile: PlayerCardProfile, asSpectator?: boolean) => void;
  onStartPassAndPlay: () => void;
  onOpenRules: () => void;
  initialRoomCode?: string;
  serverError?: string | null;
}

function loadSavedProfile(): PlayerCardProfile {
  const savedPattern = localStorage.getItem('wordchain_player_pattern');
  const savedFrame = localStorage.getItem('wordchain_player_frame');
  return {
    name: localStorage.getItem('wordchain_player_name') || '',
    avatar: localStorage.getItem('wordchain_player_avatar') || EMOJI_AVATARS[0],
    color: localStorage.getItem('wordchain_player_color') || CURATED_COLORS[0],
    title: localStorage.getItem('wordchain_player_title') || 'Wordsmith',
    cardPattern: (CARD_PATTERNS as readonly string[]).includes(savedPattern || '')
      ? (savedPattern as CardPattern)
      : 'stripes',
    avatarFrame: (AVATAR_FRAMES as readonly string[]).includes(savedFrame || '')
      ? (savedFrame as AvatarFrame)
      : 'rounded'
  };
}

export const Home: React.FC<HomeProps> = ({
  onCreateRoom,
  onJoinRoom,
  onStartPassAndPlay,
  onOpenRules,
  initialRoomCode = '',
  serverError = null
}) => {
  const [profile, setProfile] = useState<PlayerCardProfile>(loadSavedProfile);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [showJoinForm, setShowJoinForm] = useState(Boolean(initialRoomCode));
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [nameWarning, setNameWarning] = useState(false);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode);
      setShowJoinForm(true);
    }
  }, [initialRoomCode]);

  const updateProfile = (patch: Partial<PlayerCardProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      if (patch.name !== undefined && patch.name.trim()) setNameWarning(false);
      return next;
    });
  };

  const savePlayerProfile = (p: PlayerCardProfile) => {
    if (p.name.trim()) localStorage.setItem('wordchain_player_name', p.name.trim());
    localStorage.setItem('wordchain_player_avatar', p.avatar);
    localStorage.setItem('wordchain_player_color', p.color);
    localStorage.setItem('wordchain_player_title', p.title.trim());
    localStorage.setItem('wordchain_player_pattern', p.cardPattern);
    localStorage.setItem('wordchain_player_frame', p.avatarFrame);
  };

  const handleHostClick = () => {
    if (!profile.name.trim()) {
      setNameWarning(true);
      document.getElementById('home-player-name')?.focus();
      return;
    }
    setNameWarning(false);
    const cleaned = { ...profile, name: profile.name.trim(), title: profile.title.trim() };
    savePlayerProfile(cleaned);
    sounds.playChime();
    onCreateRoom(cleaned);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile.name.trim()) {
      setNameWarning(true);
      document.getElementById('home-player-name')?.focus();
      return;
    }
    if (!roomCode.trim()) return;
    setNameWarning(false);
    const cleaned = { ...profile, name: profile.name.trim(), title: profile.title.trim() };
    savePlayerProfile(cleaned);
    sounds.playChime();
    onJoinRoom(roomCode.trim(), cleaned, joinAsSpectator);
  };

  return (
    <div className="w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(340px,1fr)] gap-6 lg:gap-10 items-start animate-fade-in">
      {/* Left: Offer, Visual Tile Example, and Mode Actions */}
      <section className="space-y-6">
        <div className="space-y-3">
          <h1 className="ts-title text-3xl sm:text-5xl text-ink leading-[1.1]">
            Link words fast. Burn whole word families.
          </h1>
          <p className="text-base text-ink-muted max-w-xl leading-relaxed">
            Play real-time word chains for 2 to {MAX_PLAYERS} players. Every word starts with the last letter of the previous play, and every verb or plural locks its full family for the rest of the match.
          </p>
        </div>

        {/* Interactive Live Tabletop Demo Visualizer */}
        <LandingDemoVisualizer />

        {serverError && (
          <div className="p-3.5 bg-vermilion-tint border border-vermilion/40 rounded-xl text-vermilion-dark text-sm flex items-center gap-2.5 animate-shake">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        )}

        {/* Primary Play Actions */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleHostClick}
              className="ts-button px-5 py-3 text-base"
            >
              <Users className="w-4 h-4" />
              <span>Host online match</span>
            </button>

            <button
              type="button"
              onClick={() => setShowJoinForm((prev) => !prev)}
              aria-expanded={showJoinForm}
              className="min-h-[2.75rem] px-4 py-2.5 rounded-xl glass-pill text-ink font-medium text-base inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              <KeyRound className="w-4 h-4 text-teal-text" />
              <span>Join room</span>
            </button>

            <button
              type="button"
              onClick={() => {
                savePlayerProfile(profile);
                onStartPassAndPlay();
              }}
              className="min-h-[2.75rem] px-4 py-2.5 rounded-xl glass-pill text-ink font-medium text-base inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              <Smartphone className="w-4 h-4 text-felt" />
              <span>Pass &amp; Play</span>
            </button>
          </div>

          {showJoinForm && (
            <form
              onSubmit={handleJoinSubmit}
              className="glass-panel rounded-2xl p-4 space-y-3 animate-fade-in"
            >
              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                <div className="flex-1 space-y-1.5">
                  <label htmlFor="join-room-code" className="text-sm font-medium text-ink block">
                    Room code
                  </label>
                  <input
                    id="join-room-code"
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="WORD-XXXX"
                    maxLength={9}
                    autoFocus
                    className="w-full px-3.5 py-2.5 bg-board border border-line rounded-xl text-ink font-mono font-bold text-base tracking-widest uppercase placeholder:text-ink-muted/50 focus:outline-none focus:border-teal focus:ring-2 focus:ring-teal/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!roomCode.trim()}
                  className="ts-button px-5 py-2.5 text-sm sm:text-base shrink-0"
                >
                  {joinAsSpectator ? 'Watch room' : 'Enter room'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-ink-muted">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-ink">
                  <input
                    type="checkbox"
                    checked={joinAsSpectator}
                    onChange={(e) => setJoinAsSpectator(e.target.checked)}
                    className="w-4 h-4 rounded border-line accent-teal"
                  />
                  <span>Join as spectator</span>
                </label>
                <span>In-progress matches automatically join as spectator</span>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-sm text-ink-muted">
            <span>Host rooms with custom match clocks (5 min, 10 min, or any limit) and fair speed-balanced scoring.</span>
            <button
              type="button"
              onClick={onOpenRules}
              className="min-h-[44px] py-2 text-teal-text font-medium underline underline-offset-2 hover:opacity-85 inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal rounded"
            >
              Read scoring &amp; rules
            </button>
          </div>
        </div>
      </section>

      {/* Right: Collectible Personalizable Player Card Studio */}
      <aside className="glass-panel rounded-2xl p-4 sm:p-5">
        <PlayerCardEditor
          profile={profile}
          onChange={updateProfile}
          showNameInput={true}
          nameWarning={nameWarning}
        />
      </aside>
    </div>
  );
};
