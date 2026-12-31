import { useState, useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  RoomState,
  Player,
  Spectator,
  GameReaction,
  GameSettings,
  Violation,
  WordEntry,
  CardPattern,
  AvatarFrame,
  VoteChoice,
  ServerToClientEvents,
  ClientToServerEvents
} from '@dict-game/shared';
import { sounds } from '../utils/audio.js';

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SESSION_KEY = 'wordchain_active_session';

interface SavedSession {
  roomCode: string;
  playerName: string;
  reconnectToken: string;
}

function saveSession(session: SavedSession | null) {
  try {
    if (!session) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.roomCode && parsed?.playerName && parsed?.reconnectToken) return parsed;
  } catch {
    // Ignore parse errors
  }
  return null;
}

export function useSocket() {
  const socketRef = useRef<TypedSocket | null>(null);
  const mySeatIdRef = useRef<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [currentPlayer, setCurrentPlayer] = useState<Player | null>(null);
  const [currentSpectator, setCurrentSpectator] = useState<Spectator | null>(null);
  const [isSpectator, setIsSpectator] = useState(false);
  const [reactions, setReactions] = useState<GameReaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recentAcceptedWord, setRecentAcceptedWord] = useState<WordEntry | null>(null);

  useEffect(() => {
    const socket: TypedSocket = io(window.location.origin, {
      transports: ['websocket', 'polling']
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      setError(null);

      // Attempt seamless session restore if page refreshed or socket dropped
      const saved = loadSession();
      if (saved) {
        socket.emit('room:rejoin', saved, (response) => {
          if (!response.success) {
            saveSession(null);
          }
        });
      }
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('room:joined', (data) => {
      mySeatIdRef.current = data.player?.id || data.spectator?.id || null;
      setCurrentPlayer(data.player || null);
      setCurrentSpectator(data.spectator || null);
      setIsSpectator(Boolean(data.isSpectator || (!data.player && data.spectator)));
      setRoom(data.roomState);
      setError(null);
      if (data.reconnectToken && data.player) {
        saveSession({
          roomCode: data.roomState.code,
          playerName: data.player.name,
          reconnectToken: data.reconnectToken
        });
      } else if (data.isSpectator) {
        saveSession(null);
      }
      sounds.playChime();
    });

    socket.on('room:updated', (updatedRoom) => {
      setRoom(updatedRoom);
      const seatId = mySeatIdRef.current;
      if (seatId) {
        const foundPlayer = updatedRoom.players.find((p) => p.id === seatId);
        if (foundPlayer) {
          setCurrentPlayer(foundPlayer);
          setCurrentSpectator(null);
          setIsSpectator(false);
        } else {
          const foundSpec = (updatedRoom.spectators || []).find((s) => s.id === seatId);
          if (foundSpec) {
            setCurrentPlayer(null);
            setCurrentSpectator(foundSpec);
            setIsSpectator(true);
          }
        }
      }
    });

    socket.on('room:kicked', (data) => {
      saveSession(null);
      mySeatIdRef.current = null;
      setRoom(null);
      setCurrentPlayer(null);
      setCurrentSpectator(null);
      setIsSpectator(false);
      setReactions([]);
      setError(data.reason || 'You were removed from the room.');
      sounds.playError();
    });

    socket.on('room:error', (data) => {
      setError(data.message);
      sounds.playError();
    });

    socket.on('game:reaction', (reaction) => {
      setReactions((prev) => [...prev.slice(-7), reaction]);
      sounds.playReaction();
      setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      }, 2400);
    });

    socket.on('game:typing', (data) => {
      setRoom((prev) => (prev ? { ...prev, typingPlayerId: data.playerId } : null));
    });

    socket.on('game:word_accepted', (data) => {
      setRecentAcceptedWord(data.wordEntry);
      sounds.playSuccess(data.wordEntry.scoreBreakdown?.streakCount || 1);
    });

    socket.on('game:violation', (_violation: Violation) => {
      sounds.playError();
    });

    socket.on('game:tick', (data) => {
      setRoom((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          timeRemaining: data.timeRemaining,
          matchTimeRemaining:
            typeof data.matchTimeRemaining === 'number'
              ? data.matchTimeRemaining
              : prev.matchTimeRemaining,
          endMatchVote:
            prev.endMatchVote && typeof data.voteTimeRemaining === 'number'
              ? { ...prev.endMatchVote, timeRemaining: data.voteTimeRemaining }
              : prev.endMatchVote
        };
      });
      if (typeof data.voteTimeRemaining === 'number') {
        return;
      }
      const turnUrgent = data.timeRemaining > 0 && data.timeRemaining <= 3;
      const matchUrgent =
        typeof data.matchTimeRemaining === 'number' &&
        data.matchTimeRemaining > 0 &&
        data.matchTimeRemaining <= 5;
      if (turnUrgent || matchUrgent) {
        sounds.playTick(true);
      } else if (data.timeRemaining > 0 && data.timeRemaining <= 5) {
        sounds.playTick(false);
      }
    });

    socket.on('game:over', (data) => {
      setRoom(data.roomState);
      sounds.playVictory();
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const createRoom = useCallback(
    (
      playerName: string,
      avatar: string,
      color: string,
      options?: {
        title?: string;
        cardPattern?: CardPattern;
        avatarFrame?: AvatarFrame;
        settings?: Partial<GameSettings>;
      }
    ): Promise<string> => {
      return new Promise((resolve, reject) => {
        if (!socketRef.current) return reject(new Error('Not connected'));
        setError(null);

        socketRef.current.emit(
          'room:create',
          {
            playerName,
            avatar,
            color,
            title: options?.title,
            cardPattern: options?.cardPattern,
            avatarFrame: options?.avatarFrame,
            settings: options?.settings
          },
          (response) => {
            if (response.success && response.roomCode) {
              resolve(response.roomCode);
            } else {
              const err = response.error || 'Failed to create room';
              setError(err);
              reject(new Error(err));
            }
          }
        );
      });
    },
    []
  );

  const joinRoom = useCallback(
    (
      roomCode: string,
      playerName: string,
      avatar: string,
      color: string,
      options?: {
        title?: string;
        cardPattern?: CardPattern;
        avatarFrame?: AvatarFrame;
        asSpectator?: boolean;
      }
    ): Promise<void> => {
      return new Promise((resolve, reject) => {
        if (!socketRef.current) return reject(new Error('Not connected'));
        setError(null);

        const saved = loadSession();
        const reconnectToken =
          !options?.asSpectator && saved && saved.roomCode === roomCode.trim().toUpperCase()
            ? saved.reconnectToken
            : undefined;

        socketRef.current.emit(
          'room:join',
          {
            roomCode,
            playerName,
            avatar,
            color,
            title: options?.title,
            cardPattern: options?.cardPattern,
            avatarFrame: options?.avatarFrame,
            asSpectator: options?.asSpectator,
            reconnectToken
          },
          (response) => {
            if (response.success) {
              resolve();
            } else {
              const err = response.error || 'Failed to join room';
              setError(err);
              reject(new Error(err));
            }
          }
        );
      });
    },
    []
  );

  const leaveRoom = useCallback(() => {
    saveSession(null);
    mySeatIdRef.current = null;
    if (socketRef.current) {
      socketRef.current.emit('room:leave');
      setRoom(null);
      setCurrentPlayer(null);
      setCurrentSpectator(null);
      setIsSpectator(false);
      setReactions([]);
      setError(null);
      setRecentAcceptedWord(null);
    }
  }, []);

  const updateSettings = useCallback((settings: Partial<GameSettings>) => {
    if (socketRef.current) {
      socketRef.current.emit('room:update_settings', settings);
    }
  }, []);

  const updateProfile = useCallback(
    (profile: {
      avatar?: string;
      color?: string;
      playerName?: string;
      title?: string;
      cardPattern?: CardPattern;
      avatarFrame?: AvatarFrame;
    }) => {
      if (socketRef.current) {
        socketRef.current.emit('room:update_profile', profile);
      }
    },
    []
  );

  const toggleReady = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('room:toggle_ready');
    }
  }, []);

  const startGame = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('room:start_game');
    }
  }, []);

  const submitWord = useCallback((word: string) => {
    if (socketRef.current) {
      socketRef.current.emit('game:submit_word', { word });
    }
  }, []);

  const emitTypingStart = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('game:typing_start');
    }
  }, []);

  const passTurn = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('game:pass_turn');
    }
  }, []);

  const sendReaction = useCallback((emoji: string) => {
    if (socketRef.current) {
      socketRef.current.emit('game:react', { emoji });
    }
  }, []);

  const kickPlayer = useCallback((targetPlayerId: string) => {
    if (socketRef.current) {
      socketRef.current.emit('room:kick_player', { targetPlayerId });
    }
  }, []);

  const transferHost = useCallback((targetPlayerId: string) => {
    if (socketRef.current) {
      socketRef.current.emit('room:transfer_host', { targetPlayerId });
    }
  }, []);

  const joinAsPlayer = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('room:join_as_player');
    }
  }, []);

  const becomeSpectator = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('room:become_spectator');
    }
  }, []);

  const endMatch = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('game:end_match');
    }
  }, []);

  const voteEndMatch = useCallback((vote: VoteChoice) => {
    if (socketRef.current) {
      socketRef.current.emit('game:vote_end_match', { vote });
    }
  }, []);

  const restartGame = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('game:restart');
    }
  }, []);

  const importGame = useCallback((gameData: any): Promise<void> => {
    return new Promise((resolve, reject) => {
      if (!socketRef.current) return reject(new Error('Not connected'));
      setError(null);
      socketRef.current.emit('room:import_game', { gameData }, (response) => {
        if (response.success) {
          sounds.playChime();
          resolve();
        } else {
          const err = response.error || 'Failed to import game';
          setError(err);
          reject(new Error(err));
        }
      });
    });
  }, []);

  const clearImportedGame = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('room:clear_imported_game');
    }
  }, []);

  return {
    isConnected,
    room,
    currentPlayer,
    currentSpectator,
    isSpectator,
    reactions,
    error,
    recentAcceptedWord,
    createRoom,
    joinRoom,
    leaveRoom,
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
  };
}
