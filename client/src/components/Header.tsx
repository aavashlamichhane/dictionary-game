import React, { useState } from 'react';
import { Volume2, VolumeX, HelpCircle, ArrowLeft, WifiOff, Sun, Moon, Check, Copy } from 'lucide-react';
import { sounds } from '../utils/audio.js';

interface HeaderProps {
  roomCode?: string;
  isConnected?: boolean;
  onLeave?: () => void;
  onOpenRules: () => void;
  title?: string;
  theme?: 'light' | 'dark';
  onToggleTheme?: (event?: React.MouseEvent) => void;
  compactMobile?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  roomCode,
  isConnected,
  onLeave,
  onOpenRules,
  title,
  theme = 'light',
  onToggleTheme,
  compactMobile = false
}) => {
  const [soundEnabled, setSoundEnabled] = useState(sounds.isEnabled());
  const [copiedRoom, setCopiedRoom] = useState(false);

  const handleToggleSound = () => {
    setSoundEnabled(sounds.toggle());
  };

  const handleCopyRoom = () => {
    if (!roomCode) return;
    navigator.clipboard.writeText(roomCode);
    setCopiedRoom(true);
    sounds.playChime();
    setTimeout(() => setCopiedRoom(false), 1800);
  };

  const isDark = theme === 'dark';

  return (
    <header
      className={`w-full glass-header z-40 ${
        compactMobile
          ? 'lg:sticky lg:top-0 px-2.5 sm:px-6 lg:px-8 py-1.5 sm:py-3'
          : 'sticky top-0 px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3'
      }`}
    >
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Brand & back control */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          {onLeave && (
            <button
              type="button"
              onClick={onLeave}
              aria-label="Back to home"
              className={`${
                compactMobile ? 'h-8 sm:h-9 px-2 sm:px-2.5' : 'h-9 px-2.5'
              } rounded-xl glass-pill text-ink text-sm font-medium inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal shrink-0`}
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          )}

          <div
            className={`${
              roomCode ? 'hidden sm:flex' : 'flex'
            } items-center gap-2 sm:gap-2.5 min-w-0`}
          >
            <img
              src="/favicon.svg"
              alt=""
              width={32}
              height={32}
              className={`${
                compactMobile ? 'w-7 h-7 sm:w-8 sm:h-8' : 'w-8 h-8'
              } rounded-lg shrink-0 shadow-board-xs transition-transform duration-300 hover:scale-105`}
              aria-hidden="true"
            />
            <div className="flex items-baseline gap-2 min-w-0">
              <span
                className={`ts-title text-base sm:text-xl text-ink leading-none truncate ${
                  roomCode ? 'hidden sm:inline' : ''
                }`}
              >
                WordChain
              </span>
              {title && (
                <span className="hidden sm:inline text-sm text-ink-muted truncate">
                  {title}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center room code */}
        {roomCode && (
          <button
            type="button"
            onClick={handleCopyRoom}
            title="Copy room code"
            className={`flex items-center gap-1.5 sm:gap-2 glass-pill ${
              compactMobile ? 'px-2.5 py-1 sm:px-3 sm:py-1.5' : 'px-3 py-1.5'
            } rounded-xl shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal`}
          >
            <span className="font-mono text-xs sm:text-sm font-bold text-ink tracking-wider">
              {roomCode}
            </span>
            {copiedRoom ? (
              <Check className="w-3.5 h-3.5 text-felt animate-score-burst" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-ink-muted" />
            )}
          </button>
        )}

        {/* Right navigation controls */}
        <nav aria-label="Game controls" className="flex items-center gap-1 sm:gap-2 shrink-0">
          {isConnected !== undefined && (
            <div
              className={`inline-flex items-center gap-1.5 text-sm px-2 sm:px-2.5 ${
                compactMobile ? 'h-8 sm:h-9' : 'h-9'
              } rounded-xl border backdrop-blur-md transition-colors ${
                isConnected
                  ? 'bg-felt-tint/75 text-felt-dark border-felt/35'
                  : 'bg-vermilion-tint/75 text-vermilion-dark border-vermilion/35'
              }`}
              title={isConnected ? 'Connected to server' : 'Reconnecting'}
            >
              {isConnected ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-felt animate-pulse" />
                  <span className="hidden md:inline font-medium">Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" />
                  <span className="hidden md:inline font-medium">Offline</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Game rules"
            className={`${
              compactMobile ? 'h-8 sm:h-9 px-2 sm:px-3' : 'h-9 px-3'
            } rounded-xl glass-pill text-ink text-sm sm:text-base font-medium inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal`}
          >
            <HelpCircle className="w-4 h-4 text-ink-muted" />
            <span className="hidden sm:inline">Rules</span>
          </button>

          {/* Animated Liquid Glass Sun / Moon Theme Switcher */}
          {onToggleTheme && (
            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              onClick={(e) => onToggleTheme(e)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className={`relative ${
                compactMobile ? 'w-[52px] h-8 sm:w-[60px] sm:h-9' : 'w-[60px] h-9'
              } rounded-full p-1 border transition-all duration-500 overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
                isDark
                  ? 'bg-[#12262B]/85 border-white/15 shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)]'
                  : 'bg-[#F5E6C4]/85 border-ochre/30 shadow-[inset_0_2px_6px_rgba(181,122,26,0.18)]'
              }`}
            >
              {/* Ambient stars (night) */}
              <span
                aria-hidden="true"
                className={`absolute left-2.5 top-2 w-1 h-1 rounded-full bg-[#B5EEF6] transition-all duration-500 ${
                  isDark ? 'opacity-90 scale-100 animate-twinkle' : 'opacity-0 scale-0'
                }`}
              />
              <span
                aria-hidden="true"
                className={`absolute left-4 bottom-2 w-1.5 h-1.5 rounded-full bg-[#F5CF76] transition-all duration-500 ${
                  isDark ? 'opacity-80 scale-100 animate-twinkle' : 'opacity-0 scale-0'
                }`}
                style={{ animationDelay: '0.8s' }}
              />

              {/* Ambient warm cloud dot (day) */}
              <span
                aria-hidden="true"
                className={`absolute right-2.5 bottom-2 w-2.5 h-1.5 rounded-full bg-white/80 transition-all duration-500 ${
                  isDark ? 'opacity-0 translate-y-2' : 'opacity-90 translate-y-0'
                }`}
              />

              {/* Spring-gliding Liquid Glass Thumb */}
              <span
                aria-hidden="true"
                className={`relative z-10 ${
                  compactMobile ? 'w-6 h-6 sm:w-7 sm:h-7' : 'w-7 h-7'
                } rounded-full flex items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] shadow-[0_2px_8px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.65)] ${
                  isDark
                    ? `${compactMobile ? 'translate-x-[20px] sm:translate-x-[24px]' : 'translate-x-[24px]'} bg-gradient-to-br from-[#2A4952] to-[#172D33] text-[#F6D57A]`
                    : 'translate-x-0 bg-gradient-to-br from-[#FFFDF7] to-[#F7DE9C] text-[#C47C15]'
                }`}
              >
                <Sun
                  className={`${
                    compactMobile ? 'w-3.5 h-3.5 sm:w-4 sm:h-4' : 'w-4 h-4'
                  } absolute transition-all duration-500 ${
                    isDark ? 'opacity-0 rotate-90 scale-50' : 'opacity-100 rotate-0 scale-100'
                  }`}
                  strokeWidth={2.3}
                />
                <Moon
                  className="w-3.5 h-3.5 absolute transition-all duration-500"
                  style={{
                    opacity: isDark ? 1 : 0,
                    transform: isDark ? 'rotate(0deg) scale(1)' : 'rotate(-90deg) scale(0.5)'
                  }}
                  strokeWidth={2.3}
                />
              </span>
            </button>
          )}

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Unmute sound effects'}
            title={soundEnabled ? 'Mute sound' : 'Enable sound'}
            className={`${
              compactMobile ? 'w-8 h-8 sm:w-9 sm:h-9' : 'w-9 h-9'
            } rounded-xl border inline-flex items-center justify-center transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
              soundEnabled
                ? 'bg-teal text-onaccent border-teal-dark shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_12px_rgba(10,58,67,0.3)] hover:-translate-y-0.5'
                : 'glass-pill text-ink-muted'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </nav>
      </div>
    </header>
  );
};
