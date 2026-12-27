import React, { useEffect, useMemo } from 'react';
import confetti from 'canvas-confetti';
import { RoomState, rankPlayersForStandings } from '@dict-game/shared';
import { Trophy, RotateCcw, Home, Skull, CheckCircle2, Download, Zap, Flame, BookOpen, Award, Crown, UserPlus } from 'lucide-react';
import { exportGameFile } from '../utils/gameStorage.js';
import { PlayerAvatar, hexToRgba } from './PlayerAvatar.js';
import { PlayerCardPreview } from './PlayerCardPreview.js';

interface GameOverModalProps {
  roomState: RoomState;
  isHost: boolean;
  isSpectator?: boolean;
  onJoinAsPlayer?: () => void;
  onRestart: () => void;
  onLeave: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  roomState,
  isHost,
  isSpectator = false,
  onJoinAsPlayer,
  onRestart,
  onLeave
}) => {
  const winner = roomState.winner;
  const standings = useMemo(() => rankPlayersForStandings(roomState.players), [roomState.players]);
  const showPodium = standings.length >= 3;

  const awards = useMemo(() => {
    const playedEntries = roomState.chain.filter((e) => !e.isImported);
    const activeWithWords = roomState.players.filter((p) => p.wordsPlayedCount > 0);

    const fastestPlayer = [...activeWithWords].sort((a, b) => {
      const avgA = (a.totalResponseMs || 0) / a.wordsPlayedCount;
      const avgB = (b.totalResponseMs || 0) / b.wordsPlayedCount;
      return avgA - avgB;
    })[0];

    const streakLeader = [...roomState.players].sort((a, b) => (b.bestStreak || 0) - (a.bestStreak || 0))[0];

    const longestWordEntry = [...playedEntries].sort((a, b) => b.word.length - a.word.length)[0];
    const topPlayEntry = [...playedEntries].sort((a, b) => (b.pointsEarned || 0) - (a.pointsEarned || 0))[0];

    const list: { label: string; winnerName: string; detail: string; icon: React.ReactNode }[] = [];

    if (fastestPlayer && fastestPlayer.totalResponseMs > 0) {
      const avgSec = (fastestPlayer.totalResponseMs / fastestPlayer.wordsPlayedCount / 1000).toFixed(1);
      list.push({
        label: 'Fastest hands',
        winnerName: fastestPlayer.name,
        detail: `${avgSec}s avg`,
        icon: <Zap className="w-4 h-4 text-felt" />
      });
    }
    if (streakLeader && (streakLeader.bestStreak || 0) >= 2) {
      list.push({
        label: 'Best streak',
        winnerName: streakLeader.name,
        detail: `${streakLeader.bestStreak}x combo`,
        icon: <Flame className="w-4 h-4 text-ochre" />
      });
    }
    if (longestWordEntry) {
      list.push({
        label: 'Longest word',
        winnerName: longestWordEntry.playerName,
        detail: `${longestWordEntry.word} (${longestWordEntry.word.length})`,
        icon: <BookOpen className="w-4 h-4 text-teal-text" />
      });
    }
    if (topPlayEntry && topPlayEntry.pointsEarned) {
      list.push({
        label: 'Top single play',
        winnerName: topPlayEntry.playerName,
        detail: `${topPlayEntry.word} (+${topPlayEntry.pointsEarned})`,
        icon: <Award className="w-4 h-4 text-vermilion" />
      });
    }
    return list;
  }, [roomState.chain, roomState.players]);

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    confetti({
      particleCount: 65,
      spread: 65,
      origin: { y: 0.6 },
      colors: ['#125C68', '#3B7A4A', '#B84A39', '#B57A1A', '#EAE3D2']
    });
  }, []);

  // Podium order: 2nd (left), 1st (center tallest), 3rd (right)
  const podiumSlots = showPodium
    ? [
        { player: standings[1], place: 2, heightClass: 'pt-4 pb-3', delay: '120ms' },
        { player: standings[0], place: 1, heightClass: 'pt-6 pb-4', delay: '0ms' },
        { player: standings[2], place: 3, heightClass: 'pt-3 pb-2.5', delay: '220ms' }
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 dark:bg-black/75 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-over-title"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto glass-modal rounded-2xl p-6 sm:p-7 space-y-6 animate-tile-pop">
        {/* Header & Winner Podium or Collectible Card */}
        <div className="space-y-4 pb-5 border-b border-line/80">
          <div className="space-y-1">
            <h2 id="match-over-title" className="ts-title text-2xl sm:text-3xl text-ink flex items-center gap-2">
              <Trophy className="w-6 h-6 text-ochre shrink-0" />
              <span>{winner ? `${winner.name} wins` : 'Match finished'}</span>
            </h2>
            <p className="text-sm text-ink-muted">
              {roomState.gameOverReason || 'The match has concluded.'}
            </p>
          </div>

          {showPodium ? (
            <div className="grid grid-cols-3 items-end gap-2.5 sm:gap-3 pt-2">
              {podiumSlots.map(({ player, place, heightClass, delay }) => {
                const isFirst = place === 1;
                return (
                  <div
                    key={player.id}
                    className={`rounded-2xl border px-2.5 sm:px-3 ${heightClass} flex flex-col items-center text-center gap-1.5 glass-card animate-podium-rise`}
                    style={{
                      animationDelay: delay,
                      borderColor: isFirst
                        ? 'rgba(224, 164, 58, 0.72)'
                        : hexToRgba(player.color, 0.45),
                      backgroundImage: `linear-gradient(180deg, ${hexToRgba(player.color, isFirst ? 0.24 : 0.14)} 0%, transparent 100%)`
                    }}
                  >
                    <div className="inline-flex items-center gap-1 text-xs font-mono font-bold text-ink-muted">
                      {isFirst && <Crown className="w-3.5 h-3.5 text-ochre" />}
                      <span className={isFirst ? 'text-ochre-dark' : ''}>#{place}</span>
                    </div>

                    <PlayerAvatar
                      avatar={player.avatar}
                      name={player.name}
                      color={player.color}
                      frame={player.avatarFrame}
                      size={isFirst ? 'lg' : 'md'}
                    />

                    <div className="min-w-0 w-full">
                      <p className="text-sm font-semibold text-ink truncate">{player.name}</p>
                      {player.title && (
                        <p className="text-[11px] text-ink-muted truncate">{player.title}</p>
                      )}
                    </div>

                    <span className="font-mono font-extrabold text-sm sm:text-base text-ink tabular-nums">
                      {player.score} pts
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            winner && (
              <PlayerCardPreview
                name={winner.name}
                avatar={winner.avatar}
                color={winner.color}
                title={winner.title}
                cardPattern={winner.cardPattern}
                avatarFrame={winner.avatarFrame}
                score={winner.score}
                wordsCount={winner.wordsPlayedCount}
                streak={winner.bestStreak}
                badgeLabel="Match winner"
                compact
              />
            )
          )}
        </div>

        {/* Match Awards */}
        {awards.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {awards.map((award) => (
              <div key={award.label} className="bg-board border border-line rounded-xl p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                  {award.icon}
                  <span>{award.label}</span>
                </div>
                <p className="text-sm font-semibold text-ink truncate">{award.winnerName}</p>
                <p className="text-xs font-mono text-ink-muted truncate">{award.detail}</p>
              </div>
            ))}
          </div>
        )}

        {/* Standings Table */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span className="font-semibold text-sm text-ink">Final standings</span>
            <span className="tabular-nums">
              {roomState.chain.length} words in chain · {roomState.turnCount} turns
            </span>
          </div>

          <div className="border border-line rounded-xl overflow-hidden divide-y divide-line max-h-56 overflow-y-auto">
            {standings.map((p, idx) => {
              const avgSec =
                p.wordsPlayedCount > 0 && p.totalResponseMs > 0
                  ? `${(p.totalResponseMs / p.wordsPlayedCount / 1000).toFixed(1)}s`
                  : '—';
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm ${
                    p.id === winner?.id ? 'bg-teal-tint/60' : 'bg-board'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono font-bold text-xs text-ink-muted w-6 shrink-0 tabular-nums">
                      #{idx + 1}
                    </span>
                    <PlayerAvatar
                      avatar={p.avatar}
                      name={p.name}
                      color={p.color}
                      frame={p.avatarFrame}
                      size="xs"
                    />
                    <span className="font-semibold text-ink truncate">{p.name}</span>
                    {p.isEliminated ? (
                      <span className="inline-flex items-center gap-1 text-xs text-vermilion-dark bg-vermilion-tint px-1.5 py-0.5 rounded shrink-0">
                        <Skull className="w-3 h-3" />
                        <span>Out</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-felt-dark bg-felt-tint px-1.5 py-0.5 rounded shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-4 shrink-0 text-xs tabular-nums">
                    <span className="hidden sm:inline text-ink-muted">
                      {p.wordsPlayedCount} {p.wordsPlayedCount === 1 ? 'word' : 'words'}
                    </span>
                    <span className="hidden sm:inline text-ink-muted">{avgSec} avg</span>
                    <span className="font-mono font-bold text-sm text-ink min-w-[60px] text-right">
                      {p.score} pts
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-line/80">
          <button
            type="button"
            onClick={() => exportGameFile(roomState)}
            className="h-10 px-4 rounded-xl bg-board hover:bg-tray border border-line text-sm font-medium text-ink inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4 text-teal-text" />
            <span>Export match (.json)</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onLeave}
              className="h-10 px-4 rounded-xl bg-board hover:bg-tray border border-line text-sm font-medium text-ink inline-flex items-center justify-center gap-1.5 transition-colors flex-1 sm:flex-none"
            >
              <Home className="w-4 h-4" />
              <span>Leave</span>
            </button>

            {isSpectator && onJoinAsPlayer ? (
              <button type="button" onClick={onJoinAsPlayer} className="ts-button text-sm flex-1 sm:flex-none">
                <UserPlus className="w-4 h-4" />
                <span>Join next match</span>
              </button>
            ) : isHost ? (
              <button type="button" onClick={onRestart} className="ts-button text-sm flex-1 sm:flex-none">
                <RotateCcw className="w-4 h-4" />
                <span>Play again</span>
              </button>
            ) : (
              <span className="text-xs text-ink-muted px-2">Waiting for host to start rematch</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
