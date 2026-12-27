import React, { useState } from 'react';
import {
  MAX_PLAYERS,
  RoomState,
  Player,
  GameSettings,
  CardPattern,
  AvatarFrame
} from '@dict-game/shared';
import {
  Copy,
  Check,
  Users,
  Play,
  Crown,
  CheckCircle2,
  Circle,
  Link2,
  Upload,
  AlertCircle,
  Palette
} from 'lucide-react';
import { sounds } from '../utils/audio.js';
import { parseGameFile } from '../utils/gameStorage.js';
import { PlayerAvatar, getCardPatternStyle, hexToRgba } from './PlayerAvatar.js';
import { PlayerCardEditor } from './PlayerCardEditor.js';
import { MatchRulesForm } from './MatchRulesForm.js';

interface LobbyProps {
  roomState: RoomState;
  currentPlayer: Player;
  onUpdateSettings: (settings: Partial<GameSettings>) => void;
  onUpdateProfile: (profile: {
    avatar?: string;
    color?: string;
    title?: string;
    cardPattern?: CardPattern;
    avatarFrame?: AvatarFrame;
  }) => void;
  onToggleReady: () => void;
  onStartGame: () => void;
  onImportGame: (gameData: any) => Promise<void>;
  onClearImportedGame: () => void;
}

export const Lobby: React.FC<LobbyProps> = ({
  roomState,
  currentPlayer,
  onUpdateSettings,
  onUpdateProfile,
  onToggleReady,
  onStartGame,
  onImportGame,
  onClearImportedGame
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);

  const isHost = currentPlayer.isHost;
  const connectedCount = roomState.players.filter((p) => p.isConnected).length;
  const allReady = roomState.players.every((p) => !p.isConnected || p.isReady);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomState.code);
    setCopiedCode(true);
    sounds.playChime();
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyLink = () => {
    const url = `${window.location.origin}?room=${roomState.code}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    sounds.playChime();
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setImportError(null);

    try {
      const data = await parseGameFile(file);
      await onImportGame(data);
    } catch (err: any) {
      setImportError(err.message || 'Could not import match file');
      sounds.playError();
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  return (
    <div className="w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,1fr)] gap-6 items-start animate-fade-in">
      {/* Left: Room Code, Players Roster, Saved Match Resume */}
      <div className="space-y-5">
        {/* Room Share Card */}
        <section className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs text-ink-muted block">Room code</span>
            <span className="text-3xl sm:text-4xl font-mono font-extrabold tracking-widest text-ink">
              {roomState.code}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCode}
              className="h-9 px-3.5 rounded-lg bg-board hover:bg-tray border border-line text-sm font-medium text-ink inline-flex items-center gap-1.5 transition-colors"
            >
              {copiedCode ? <Check className="w-4 h-4 text-felt" /> : <Copy className="w-4 h-4 text-ink-muted" />}
              <span>{copiedCode ? 'Copied' : 'Copy code'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="h-9 px-3.5 rounded-lg bg-teal-tint hover:bg-teal/20 border border-teal/35 text-sm font-medium text-teal-text inline-flex items-center gap-1.5 transition-colors"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              <span>{copiedLink ? 'Link copied' : 'Copy invite link'}</span>
            </button>
          </div>
        </section>

        {/* Players Roster */}
        <section className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-text" />
              <h2 className="text-base font-semibold text-ink">
                Players ({roomState.players.length}/{MAX_PLAYERS})
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setShowCustomize((v) => !v)}
              className="h-8 px-2.5 rounded-lg bg-board hover:bg-tray border border-line text-xs font-medium text-ink inline-flex items-center gap-1.5 transition-colors"
            >
              <Palette className="w-3.5 h-3.5 text-teal-text" />
              <span>{showCustomize ? 'Done' : 'Edit my card'}</span>
            </button>
          </div>

          {showCustomize && (
            <div className="p-4 rounded-xl bg-board border border-line animate-fade-in">
              <PlayerCardEditor
                profile={{
                  name: currentPlayer.name,
                  avatar: currentPlayer.avatar,
                  color: currentPlayer.color,
                  title: currentPlayer.title || '',
                  cardPattern: currentPlayer.cardPattern || 'stripes',
                  avatarFrame: currentPlayer.avatarFrame || 'rounded'
                }}
                onChange={(patch) => onUpdateProfile(patch)}
                showNameInput={false}
                compact
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
            {roomState.players.map((player) => {
              const isSelf = player.id === currentPlayer.id;
              return (
                <div
                  key={player.id}
                  className="rounded-2xl border overflow-hidden bg-board shadow-board-xs transition-all"
                  style={{
                    borderColor: isSelf
                      ? hexToRgba(player.color, 0.72)
                      : hexToRgba(player.color, 0.42)
                  }}
                >
                  {/* Full visible patterned card banner */}
                  <div
                    className="h-11 w-full px-3 pt-2 flex items-start justify-between gap-2 border-b"
                    style={{
                      ...getCardPatternStyle(player.cardPattern || 'stripes', player.color),
                      borderColor: hexToRgba(player.color, 0.28)
                    }}
                  >
                    {player.isHost ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-surface/92 text-ochre-dark border border-line/70 shadow-board-xs">
                        <Crown className="w-3 h-3" />
                        <span>Host</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md bg-surface/88 text-ink-muted border border-line/70">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: player.color }}
                        />
                        <span>{isSelf ? 'You' : 'Player'}</span>
                      </span>
                    )}

                    <div className="shrink-0">
                      {player.isHost || player.isReady ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-felt-dark bg-surface/95 px-2 py-0.5 rounded-md border border-felt/35 shadow-board-xs">
                          <CheckCircle2 className="w-3 h-3 text-felt" />
                          <span>Ready</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted bg-surface/90 px-2 py-0.5 rounded-md border border-line">
                          <Circle className="w-2.5 h-2.5" />
                          <span>Waiting</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card body with overlapping framed avatar */}
                  <div className="px-3 pb-3 pt-2 flex items-center gap-2.5 min-w-0">
                    <div className="-mt-7 p-0.5 rounded-2xl bg-board shrink-0 shadow-board-xs">
                      <PlayerAvatar
                        avatar={player.avatar}
                        name={player.name}
                        color={player.color}
                        frame={player.avatarFrame}
                        size="md"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-ink text-sm truncate">
                          {player.name}
                        </span>
                        {isSelf && player.isHost && (
                          <span className="text-[11px] text-ink-muted shrink-0">(You)</span>
                        )}
                      </div>
                      <span className="block text-xs text-ink-muted truncate">
                        {player.title || (player.isHost ? 'Room host' : 'Ready to play')}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Continue Saved Match (.json) */}
        {roomState.importedMatchInfo ? (
          <div className="bg-vermilion-tint/60 border border-vermilion/35 rounded-2xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center flex-wrap gap-2">
                <span className="text-sm font-semibold text-vermilion-dark">Resuming saved match</span>
                <span className="text-xs font-mono text-vermilion-dark bg-surface/80 px-2 py-0.5 rounded tabular-nums">
                  {roomState.importedMatchInfo.totalImportedWords} burned words
                </span>
              </div>
              <p className="text-xs text-ink-muted">
                All previous words and word families stay locked.
                {roomState.importedMatchInfo.lastWord && (
                  <>
                    {' '}Starts with letter <strong className="text-ink">{roomState.currentLetter.toUpperCase()}</strong> (after "{roomState.importedMatchInfo.lastWord}").
                  </>
                )}
              </p>
            </div>
            {isHost && (
              <button
                type="button"
                onClick={onClearImportedGame}
                className="text-xs font-medium text-vermilion-dark px-2.5 py-1.5 rounded-lg bg-surface border border-vermilion/30 hover:bg-tray shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        ) : isHost ? (
          <div className="glass-card border-dashed rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <span className="text-sm font-medium text-ink block">Continue a previous match?</span>
              <span className="text-xs text-ink-muted">Import a .json export to keep past words burned.</span>
            </div>

            <label className="cursor-pointer h-9 px-3.5 bg-board hover:bg-tray text-sm font-medium text-ink border border-line rounded-lg inline-flex items-center gap-1.5 shrink-0">
              <Upload className="w-3.5 h-3.5 text-teal-text" />
              <span>{isImporting ? 'Importing...' : 'Import .json'}</span>
              <input
                type="file"
                accept=".json"
                onChange={handleFileImport}
                disabled={isImporting}
                className="hidden"
              />
            </label>
          </div>
        ) : null}

        {importError && (
          <div className="p-3 bg-vermilion-tint border border-vermilion/40 rounded-xl text-vermilion-dark text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}
      </div>

      {/* Right: Match Rules & Primary Action */}
      <aside className="glass-panel rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-line">
          <h2 className="text-base font-semibold text-ink">Match rules</h2>
          {!isHost && <span className="text-xs text-ink-muted">Set by host</span>}
        </div>

        <MatchRulesForm
          settings={roomState.settings}
          editable={isHost}
          showOnlineVoteSettings={true}
          onChange={onUpdateSettings}
        />

        <div className="pt-2 border-t border-line">
          {isHost ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={onStartGame}
                disabled={connectedCount < 2 || !allReady}
                className="ts-button w-full py-3 text-base"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {connectedCount < 2
                    ? 'Need at least 2 players'
                    : !allReady
                    ? 'Waiting for everyone to ready up'
                    : 'Start match'}
                </span>
              </button>
              {connectedCount < 2 && (
                <p className="text-xs text-center text-ink-muted">
                  Share the room code or invite link above so another player can join.
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onToggleReady}
              className={`w-full min-h-[2.75rem] py-3 px-5 rounded-xl font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors border ${
                currentPlayer.isReady
                  ? 'bg-felt-tint hover:bg-tray text-felt-dark border-felt/40'
                  : 'ts-button'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{currentPlayer.isReady ? 'Ready (click to cancel)' : 'Ready up'}</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
};
