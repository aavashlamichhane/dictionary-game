import React from 'react';
import type { EndMatchVote, EndVoteMajority, Player, VoteChoice } from '@dict-game/shared';
import { Check, Clock, Flag, Pause, X } from 'lucide-react';
import { PlayerAvatar } from './PlayerAvatar.js';

interface EndMatchVoteModalProps {
  vote: EndMatchVote;
  players: Player[];
  currentPlayerId: string;
  majorityMode?: EndVoteMajority;
  onVote: (choice: VoteChoice) => void;
}

export const EndMatchVoteModal: React.FC<EndMatchVoteModalProps> = ({
  vote,
  players,
  currentPlayerId,
  majorityMode = 'simple',
  onVote
}) => {
  const eligiblePlayers = vote.eligiblePlayerIds
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const isEligible = vote.eligiblePlayerIds.includes(currentPlayerId);
  const myVote = vote.votes[currentPlayerId];

  const yesCount = vote.eligiblePlayerIds.filter((id) => vote.votes[id] === 'yes').length;
  const progressPct = Math.min(100, (yesCount / Math.max(1, vote.requiredVotes)) * 100);
  const needsUnanimous = vote.eligiblePlayerIds.length === 2;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 dark:bg-black/75 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-vote-title"
    >
      <div className="relative w-full max-w-md glass-modal rounded-2xl p-6 space-y-5 animate-tile-pop">
        {/* Top status chips */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-ochre-tint text-ochre-dark border border-ochre/40">
            <Pause className="w-3.5 h-3.5" />
            <span>Timers paused</span>
          </span>

          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold px-2.5 py-1 rounded-full bg-board border border-line text-ink tabular-nums">
            <Clock className="w-3.5 h-3.5 text-teal-text" />
            <span>{vote.timeRemaining}s left</span>
          </span>
        </div>

        {/* Title & Rule */}
        <div className="space-y-1.5">
          <h2 id="end-vote-title" className="ts-title text-xl text-ink flex items-center gap-2">
            <Flag className="w-5 h-5 text-vermilion shrink-0" />
            <span>{vote.proposedByName} wants to end the match</span>
          </h2>
          <p className="text-sm text-ink-muted">
            {needsUnanimous
              ? 'Both players must agree to end the match early. If declined, timers resume right where they paused.'
              : majorityMode === 'unanimous'
              ? `Unanimous agreement (${vote.requiredVotes} of ${vote.eligiblePlayerIds.length} active players) required to end early. If it fails, timers resume cleanly.`
              : majorityMode === 'super'
              ? `Two-thirds supermajority (${vote.requiredVotes} of ${vote.eligiblePlayerIds.length} active players) required to end early. If it fails, timers resume cleanly.`
              : `Majority (${vote.requiredVotes} of ${vote.eligiblePlayerIds.length} active players) required to end early. If it fails, timers resume cleanly.`}
          </p>
        </div>

        {/* Vote Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
            <span className="text-ink-muted">Agreement progress</span>
            <span className="text-ink font-mono">
              {yesCount} / {vote.requiredVotes} needed
            </span>
          </div>
          <div className="w-full h-2.5 bg-tray rounded-full overflow-hidden">
            <div
              className="h-full bg-teal rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Per-player live vote badges */}
        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {eligiblePlayers.map((p) => {
            const choice = vote.votes[p.id];
            return (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-board border border-line text-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <PlayerAvatar
                    avatar={p.avatar}
                    name={p.name}
                    color={p.color}
                    frame={p.avatarFrame}
                    size="xs"
                  />
                  <span className="font-semibold text-ink truncate">
                    {p.name}
                    {p.id === currentPlayerId ? ' (You)' : ''}
                  </span>
                </div>

                {choice === 'yes' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-felt-dark bg-felt-tint px-2 py-0.5 rounded-md shrink-0">
                    <Check className="w-3.5 h-3.5" />
                    <span>Agreed</span>
                  </span>
                ) : choice === 'no' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-vermilion-dark bg-vermilion-tint px-2 py-0.5 rounded-md shrink-0">
                    <X className="w-3.5 h-3.5" />
                    <span>Keep playing</span>
                  </span>
                ) : (
                  <span className="text-xs text-ink-muted px-2 py-0.5 rounded-md bg-tray shrink-0">
                    Waiting...
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Vote Action Controls */}
        <div className="pt-2 border-t border-line/80">
          {!isEligible ? (
            <p className="text-xs text-center text-ink-muted py-1">
              Active players are voting on whether to end the match.
            </p>
          ) : myVote ? (
            <p className="text-xs text-center text-ink-muted py-1">
              You voted <strong className="text-ink">{myVote === 'yes' ? 'Agree to end' : 'Keep playing'}</strong> — waiting for other players...
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onVote('no')}
                className="h-11 px-4 rounded-xl bg-board hover:bg-tray border border-line text-sm font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
              >
                <X className="w-4 h-4 text-vermilion" />
                <span>Keep playing</span>
              </button>

              <button
                type="button"
                onClick={() => onVote('yes')}
                className="h-11 px-4 rounded-xl bg-vermilion hover:bg-vermilion-dark text-onaccent border border-vermilion-dark text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_16px_rgba(150,53,39,0.35)] transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vermilion"
              >
                <Check className="w-4 h-4" />
                <span>Agree to end</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
