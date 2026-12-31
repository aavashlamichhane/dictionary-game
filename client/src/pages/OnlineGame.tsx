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

type ConfirmState =
  | { type: 'leave' }
  | { type: 'end_match' }
  | { type: 'kick'; targetId: string; targetName: string }
  | { type: 'transfer_host'; targetId: string; targetName: string }
  | null;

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
    currentSpectator,
    isSpectator,
    reactions,
    error,
    updateSettings,
    updateProfile,
    toggleReady,
    startGame,
    submitWord,
    emitTypingStart,
    passTurn,
    sendReaction,
    kickPlayer,
    transferHost,
    joinAsPlayer,
    becomeSpectator,
    endMatch,
    voteEndMatch,
    restartGame,
    importGame,
    clearImportedGame
  } = socketHook;

  const [confirmState, setConfirmState] = useState<ConfirmState>(null);

  if (!room || (!currentPlayer && !currentSpectator)) {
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

  const isHost = Boolean(currentPlayer?.isHost);
  const hostForceEnd = isHost && Boolean(room.settings.hostCanForceEnd);
  const playerVoteLimit = room.settings.playerEndVoteLimit ?? 1;
  const myUsedVotes = currentPlayer ? room.endVoteUsageByPlayer?.[currentPlayer.id] ?? 0 : 0;
  const canSeeEndButton =
    !isSpectator &&
    Boolean(currentPlayer) &&
    (isHost || (!currentPlayer!.isEliminated && room.settings.allowPlayerEndVotes !== false));
  const endMatchDisabledLabel =
    !isHost && playerVoteLimit > 0 && myUsedVotes >= playerVoteLimit ? 'Vote used' : undefined;

  const majorityText =
    room.settings.endVoteMajority === 'unanimous'
      ? 'unanimous agreement'
      : room.settings.endVoteMajority === 'super'
      ? 'a two-thirds (⅔) majority'
      : 'a majority (>50%)';

  const handleLeaveRequest = () => {
    if (!isSpectator && (room.status === 'playing' || (room.status === 'lobby' && room.players.length > 1))) {
      setConfirmState({ type: 'leave' });
    } else {
      onLeave();
    }
  };

  const isInMatch = room.status === 'playing' || room.status === 'game_over';

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col text-ink">
      <Header
        roomCode={room.code}
        isConnected={isConnected}
        onLeave={handleLeaveRequest}
        onOpenRules={onOpenRules}
        theme={theme}
        onToggleTheme={onToggleTheme}
        compactMobile={isInMatch}
      />

      <main
        className={`flex-1 max-w-6xl w-full mx-auto flex flex-col ${
          isInMatch
            ? 'px-2.5 sm:px-6 lg:px-8 py-2 sm:py-6'
            : 'px-4 sm:px-6 lg:px-8 py-5 sm:py-6'
        }`}
      >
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
            isSpectator={isSpectator}
            onUpdateSettings={updateSettings}
            onUpdateProfile={updateProfile}
            onToggleReady={toggleReady}
            onStartGame={startGame}
            onImportGame={importGame}
            onClearImportedGame={clearImportedGame}
            onRequestKick={(targetId, targetName) => setConfirmState({ type: 'kick', targetId, targetName })}
            onRequestTransferHost={(targetId, targetName) =>
              setConfirmState({ type: 'transfer_host', targetId, targetName })
            }
            onJoinAsPlayer={joinAsPlayer}
            onBecomeSpectator={becomeSpectator}
          />
        )}

        {(room.status === 'playing' || room.status === 'game_over') && (
          <>
            <GameBoard
              roomState={room}
              currentPlayer={currentPlayer}
              isSpectator={isSpectator}
              onSubmitWord={submitWord}
              onTypingStart={emitTypingStart}
              onPassTurn={passTurn}
              canEndMatch={canSeeEndButton && !room.endMatchVote}
              endMatchDisabledLabel={endMatchDisabledLabel}
              onRequestEndMatch={() => setConfirmState({ type: 'end_match' })}
              reactions={reactions}
              onSendReaction={sendReaction}
              onRequestKick={(targetId, targetName) => setConfirmState({ type: 'kick', targetId, targetName })}
              onRequestTransferHost={(targetId, targetName) =>
                setConfirmState({ type: 'transfer_host', targetId, targetName })
              }
            />

            {room.status === 'playing' && room.endMatchVote && (
              <EndMatchVoteModal
                vote={room.endMatchVote}
                players={room.players}
                currentPlayerId={currentPlayer?.id || currentSpectator?.id || ''}
                majorityMode={room.settings.endVoteMajority}
                onVote={voteEndMatch}
              />
            )}

            {room.status === 'game_over' && (
              <GameOverModal
                roomState={room}
                isHost={isHost}
                isSpectator={isSpectator}
                onJoinAsPlayer={joinAsPlayer}
                onRestart={restartGame}
                onLeave={onLeave}
              />
            )}
          </>
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmState?.type === 'leave'}
        title={room.status === 'playing' ? 'Leave active match?' : 'Leave room lobby?'}
        description={
          room.status === 'playing'
            ? 'Leaving now will remove you from the ongoing match and count as a forfeit. Are you sure?'
            : 'You will disconnect from this room lobby. Are you sure you want to leave?'
        }
        confirmLabel={room.status === 'playing' ? 'Yes, leave match' : 'Yes, leave room'}
        cancelLabel="Stay"
        onConfirm={() => {
          setConfirmState(null);
          onLeave();
        }}
        onCancel={() => setConfirmState(null)}
      />

      <ConfirmDialog
        isOpen={confirmState?.type === 'end_match'}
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
          setConfirmState(null);
          endMatch();
        }}
        onCancel={() => setConfirmState(null)}
      />

      <ConfirmDialog
        isOpen={confirmState?.type === 'kick'}
        title={`Remove ${confirmState?.type === 'kick' ? confirmState.targetName : ''}?`}
        description={
          room.status === 'playing'
            ? 'They will be removed from the room and eliminated from the current match immediately.'
            : 'They will be removed from this room lobby immediately.'
        }
        confirmLabel="Remove"
        cancelLabel="Cancel"
        onConfirm={() => {
          if (confirmState?.type === 'kick') kickPlayer(confirmState.targetId);
          setConfirmState(null);
        }}
        onCancel={() => setConfirmState(null)}
      />

      <ConfirmDialog
        isOpen={confirmState?.type === 'transfer_host'}
        title={`Make ${confirmState?.type === 'transfer_host' ? confirmState.targetName : ''} the host?`}
        description="They will gain full host controls for room settings, rematches, and moderation."
        confirmLabel="Transfer host"
        cancelLabel="Cancel"
        tone="neutral"
        onConfirm={() => {
          if (confirmState?.type === 'transfer_host') transferHost(confirmState.targetId);
          setConfirmState(null);
        }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};
