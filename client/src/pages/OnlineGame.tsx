import React, { useState } from 'react';
import { useSocket } from '../hooks/useSocket.js';
import { Header } from '../components/Header.js';
import { Lobby } from '../components/Lobby.js';
import { GameBoard } from '../components/GameBoard.js';
import { GameOverModal } from '../components/GameOverModal.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { EndMatchVoteModal } from '../components/EndMatchVoteModal.js';
import { AlertCircle, Loader2 } from 'lucide-react';

interface OnlineGameProps {
  socketHook: ReturnType<typeof useSocket>;
  onLeave: () => void;
  onOpenRules: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: (event?: React.MouseEvent) => void;
}

export const OnlineGame: React.FC<OnlineGameProps> = ({
  socketHook,
  onLeave,
  onOpenRules,
  theme,
  onToggleTheme
}) => {
  const {
    isConnected,
    room,
    currentPlayer,
    error,
    updateSettings,
    updateProfile,
    toggleReady,
    startGame,
    submitWord,
    endMatch,
    voteEndMatch,
    restartGame,
    importGame,
    clearImportedGame
  } = socketHook;

  const [confirmAction, setConfirmAction] = useState<'leave' | 'end_match' | null>(null);

  if (!room || !currentPlayer) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-ink animate-fade-in">
        <div className="flex items-center gap-2.5 text-ink text-lg font-semibold">
          <Loader2 className="w-5 h-5 text-teal-text animate-spin" />
          <span>Joining room...</span>
        </div>
        <p className="text-sm text-ink-muted mt-1">Syncing match state with server</p>
        {error && (
          <div className="mt-5 p-3.5 bg-vermilion-tint border border-vermilion/40 rounded-xl text-vermilion-dark text-sm flex items-center gap-2 max-w-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    );
  }

  const isHost = currentPlayer.isHost;
  const hostForceEnd = isHost && Boolean(room.settings.hostCanForceEnd);
  const playerVoteLimit = room.settings.playerEndVoteLimit ?? 1;
  const myUsedVotes = room.endVoteUsageByPlayer?.[currentPlayer.id] ?? 0;
  const canSeeEndButton =
    isHost || (!currentPlayer.isEliminated && room.settings.allowPlayerEndVotes !== false);
  const endMatchDisabledLabel =
    !isHost && playerVoteLimit > 0 && myUsedVotes >= playerVoteLimit
      ? 'Vote used'
      : undefined;

  const majorityText =
    room.settings.endVoteMajority === 'unanimous'
      ? 'unanimous agreement'
      : room.settings.endVoteMajority === 'super'
      ? 'a two-thirds (⅔) majority'
      : 'a majority (>50%)';

  const handleLeaveRequest = () => {
    if (room.status === 'playing' || (room.status === 'lobby' && room.players.length > 1)) {
      setConfirmAction('leave');
    } else {
      onLeave();
    }
  };

  return (
    <div className="min-h-screen flex flex-col text-ink">
      <Header
        roomCode={room.code}
        isConnected={isConnected}
        onLeave={handleLeaveRequest}
        onOpenRules={onOpenRules}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex flex-col">
        {error && (
          <div className="mb-4 p-3.5 bg-vermilion-tint border border-vermilion/40 rounded-xl text-vermilion-dark text-sm flex items-center gap-2.5 animate-shake">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {room.status === 'lobby' && (
          <Lobby
            roomState={room}
            currentPlayer={currentPlayer}
            onUpdateSettings={updateSettings}
            onUpdateProfile={updateProfile}
            onToggleReady={toggleReady}
            onStartGame={startGame}
            onImportGame={importGame}
            onClearImportedGame={clearImportedGame}
          />
        )}

        {(room.status === 'playing' || room.status === 'game_over') && (
          <>
            <GameBoard
              roomState={room}
              currentPlayer={currentPlayer}
              onSubmitWord={submitWord}
              canEndMatch={canSeeEndButton && !room.endMatchVote}
              endMatchDisabledLabel={endMatchDisabledLabel}
              onRequestEndMatch={() => setConfirmAction('end_match')}
            />

            {room.status === 'playing' && room.endMatchVote && (
              <EndMatchVoteModal
                vote={room.endMatchVote}
                players={room.players}
                currentPlayerId={currentPlayer.id}
                majorityMode={room.settings.endVoteMajority}
                onVote={voteEndMatch}
              />
            )}

            {room.status === 'game_over' && (
              <GameOverModal
                roomState={room}
                isHost={isHost}
                onRestart={restartGame}
                onLeave={onLeave}
              />
            )}
          </>
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmAction === 'leave'}
        title={room.status === 'playing' ? 'Leave active match?' : 'Leave room lobby?'}
        description={
          room.status === 'playing'
            ? 'Leaving now will remove you from the ongoing match and count as a forfeit. Are you sure?'
            : 'You will disconnect from this room lobby. Are you sure you want to leave?'
        }
        confirmLabel={room.status === 'playing' ? 'Yes, leave match' : 'Yes, leave room'}
        cancelLabel="Stay"
        onConfirm={() => {
          setConfirmAction(null);
          onLeave();
        }}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        isOpen={confirmAction === 'end_match'}
        title={hostForceEnd ? 'End match immediately?' : 'Call a vote to end the match?'}
        description={
          hostForceEnd
            ? 'Host override is enabled in this room. Ending now stops the match immediately without a vote and crowns the current highest scorer.'
            : `Timers will pause while active players vote (${majorityText} needed; both players in 2-player games).${
                !isHost && playerVoteLimit > 0
                  ? ` You have ${Math.max(0, playerVoteLimit - myUsedVotes)} vote ${
                      playerVoteLimit - myUsedVotes === 1 ? 'call' : 'calls'
                    } left this game.`
                  : ''
              }`
        }
        confirmLabel={hostForceEnd ? 'Yes, end match' : 'Call vote'}
        cancelLabel="Keep playing"
        onConfirm={() => {
          setConfirmAction(null);
          endMatch();
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
