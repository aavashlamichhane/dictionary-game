import { randomUUID } from 'crypto';
import { Server, Socket } from 'socket.io';
import {
  MAX_PLAYERS,
  MAX_SPECTATORS,
  QUICK_REACTIONS,
  RoomState,
  Player,
  Spectator,
  GameReaction,
  GameSettings,
  CardPattern,
  AvatarFrame,
  VoteChoice,
  CreateRoomPayload,
  JoinRoomPayload,
  RejoinRoomPayload,
  ClientToServerEvents,
  ServerToClientEvents,
  ExportedGameData,
  getRequiredEndMatchVotes
} from '@dict-game/shared';
import {
  generateRoomCode,
  createInitialRoom,
  applyImportedGame,
  clearImportedGame,
  processWordSubmission,
  handleTimeout,
  handleMatchClockReachedZero,
  handleFinalRoundPlayerRemoved,
  handleMatchEndedManually,
  resetGame,
  getNextPlayerIndex,
  getActivePlayers
} from './gameEngine.js';

const DEFAULT_RECONNECT_GRACE_MS = 25_000;
const END_MATCH_VOTE_DURATION_SEC = 20;
const END_MATCH_VOTE_COOLDOWN_MS = 60_000;
const REACTION_COOLDOWN_MS = 1_500;

export class RoomManager {
  private submittingRooms = new Set<string>();
  private rooms = new Map<string, RoomState>();
  private socketToRoom = new Map<string, string>();
  private roomTimers = new Map<string, NodeJS.Timeout>();
  private roomTokens = new Map<string, Map<string, Player>>();
  private graceTimers = new Map<string, NodeJS.Timeout>();
  private pausedTurnElapsedMs = new Map<string, number>();
  private playerVoteCooldownUntil = new Map<string, number>(); // key: `${code}:${playerId}`
  private reactionCooldownUntil = new Map<string, number>(); // key: socket.id
  private io: Server<ClientToServerEvents, ServerToClientEvents>;
  private reconnectGraceMs: number;

  constructor(io: Server<ClientToServerEvents, ServerToClientEvents>, reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS) {
    this.io = io;
    this.reconnectGraceMs = reconnectGraceMs;
  }

  public createRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: CreateRoomPayload
  ): { room: RoomState; reconnectToken: string } {
    this.leaveRoom(socket);

    let code = generateRoomCode();
    while (this.rooms.has(code)) code = generateRoomCode();

    const host: Player = {
      id: socket.id,
      name: payload.playerName.trim() || 'Host',
      avatar: payload.avatar || '🦊',
      color: payload.color || '#105666',
      title: payload.title || undefined,
      cardPattern: payload.cardPattern || 'stripes',
      avatarFrame: payload.avatarFrame || 'rounded',
      isHost: true,
      isReady: true,
      isConnected: true,
      strikes: 0,
      isEliminated: false,
      score: 0,
      wordsPlayedCount: 0,
      streak: 0,
      bestStreak: 0,
      totalResponseMs: 0
    };

    const room = createInitialRoom(code, host, payload.settings, payload.importedGame);
    const reconnectToken = randomUUID();
    const tokenMap = new Map<string, Player>();
    tokenMap.set(reconnectToken, host);

    this.rooms.set(code, room);
    this.roomTokens.set(code, tokenMap);
    this.socketToRoom.set(socket.id, code);

    socket.join(code);
    return { room, reconnectToken };
  }

  public joinRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: JoinRoomPayload
  ): {
    success: boolean;
    error?: string;
    room?: RoomState;
    isSpectator?: boolean;
    spectator?: Spectator;
    reconnectToken?: string;
  } {
    this.leaveRoom(socket);

    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);

    if (!room) {
      return { success: false, error: `Room ${code} does not exist.` };
    }

    // Check token-based reconnect first
    if (payload.reconnectToken) {
      const tokenPlayer = this.roomTokens.get(code)?.get(payload.reconnectToken);
      if (tokenPlayer && !tokenPlayer.isConnected && !tokenPlayer.isEliminated) {
        return this.restoreDisconnectedPlayer(socket, code, room, tokenPlayer, payload.reconnectToken);
      }
    }

    // Join as spectator if explicitly requested OR if the match is already underway
    const shouldSpectate = Boolean(payload.asSpectator) || room.status !== 'lobby';
    if (shouldSpectate) {
      if (!room.spectators) room.spectators = [];
      if (room.spectators.length >= MAX_SPECTATORS) {
        return { success: false, error: `Spectator seats are full (max ${MAX_SPECTATORS}).` };
      }
      const trimmed = payload.playerName.trim() || `Spectator ${room.spectators.length + 1}`;
      const spectator: Spectator = {
        id: socket.id,
        name: trimmed,
        avatar: payload.avatar || '🦉',
        color: payload.color || '#5D7A3A',
        title: payload.title || undefined,
        cardPattern: payload.cardPattern || 'stripes',
        avatarFrame: payload.avatarFrame || 'rounded',
        joinedAt: Date.now()
      };
      room.spectators.push(spectator);
      this.socketToRoom.set(socket.id, code);
      socket.join(code);
      this.broadcastRoomUpdate(code);
      return { success: true, room, isSpectator: true, spectator };
    }

    if (room.players.length >= MAX_PLAYERS) {
      return { success: false, error: `Room is full (max ${MAX_PLAYERS} players).` };
    }

    const nameExists = room.players.some(
      (p) => p.name.toLowerCase() === payload.playerName.trim().toLowerCase()
    );
    const finalName = nameExists
      ? `${payload.playerName.trim()} (${room.players.length + 1})`
      : payload.playerName.trim();

    const player: Player = {
      id: socket.id,
      name: finalName || `Player ${room.players.length + 1}`,
      avatar: payload.avatar || '🦉',
      color: payload.color || '#5D7A3A',
      title: payload.title || undefined,
      cardPattern: payload.cardPattern || 'stripes',
      avatarFrame: payload.avatarFrame || 'rounded',
      isHost: false,
      isReady: false,
      isConnected: true,
      strikes: 0,
      isEliminated: false,
      score: 0,
      wordsPlayedCount: 0,
      streak: 0,
      bestStreak: 0,
      totalResponseMs: 0
    };

    const reconnectToken = randomUUID();
    this.roomTokens.get(code)?.set(reconnectToken, player);

    room.players.push(player);
    this.socketToRoom.set(socket.id, code);
    socket.join(code);

    this.broadcastRoomUpdate(code);
    return { success: true, room, isSpectator: false, reconnectToken };
  }

  public rejoinRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: RejoinRoomPayload
  ): { success: boolean; error?: string; room?: RoomState; reconnectToken?: string } {
    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { success: false, error: `Room ${code} does not exist.` };
    }

    const tokenPlayer = this.roomTokens.get(code)?.get(payload.reconnectToken);
    if (!tokenPlayer || tokenPlayer.name.toLowerCase() !== payload.playerName.trim().toLowerCase()) {
      return { success: false, error: 'Session could not be restored.' };
    }

    if (tokenPlayer.isEliminated) {
      return { success: false, error: 'Your contender was already eliminated.' };
    }

    this.leaveRoom(socket);
    return this.restoreDisconnectedPlayer(socket, code, room, tokenPlayer, payload.reconnectToken);
  }

  private restoreDisconnectedPlayer(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    code: string,
    room: RoomState,
    player: Player,
    reconnectToken: string
  ): { success: boolean; room: RoomState; reconnectToken: string } {
    const oldId = player.id;
    const graceKey = this.getGraceKey(code, oldId);
    const graceTimer = this.graceTimers.get(graceKey);
    if (graceTimer) {
      clearTimeout(graceTimer);
      this.graceTimers.delete(graceKey);
    }

    const wasHost = room.hostId === oldId;
    player.id = socket.id;
    player.isConnected = true;
    if (wasHost) {
      room.hostId = socket.id;
    }

    // Keep final-round queue, vote usage, cooldowns, and active vote synced to new socket ID
    if (room.finalRoundRemainingIds?.length) {
      room.finalRoundRemainingIds = room.finalRoundRemainingIds.map((id) =>
        id === oldId ? socket.id : id
      );
    }
    if (room.endVoteUsageByPlayer && Object.hasOwn(room.endVoteUsageByPlayer, oldId)) {
      room.endVoteUsageByPlayer[socket.id] = room.endVoteUsageByPlayer[oldId];
      delete room.endVoteUsageByPlayer[oldId];
    }
    const oldCooldownKey = `${code}:${oldId}`;
    if (this.playerVoteCooldownUntil.has(oldCooldownKey)) {
      this.playerVoteCooldownUntil.set(`${code}:${socket.id}`, this.playerVoteCooldownUntil.get(oldCooldownKey)!);
      this.playerVoteCooldownUntil.delete(oldCooldownKey);
    }
    if (room.endMatchVote) {
      if (room.endMatchVote.proposedById === oldId) {
        room.endMatchVote.proposedById = socket.id;
      }
      room.endMatchVote.eligiblePlayerIds = room.endMatchVote.eligiblePlayerIds.map((id) =>
        id === oldId ? socket.id : id
      );
      if (Object.hasOwn(room.endMatchVote.votes, oldId)) {
        room.endMatchVote.votes[socket.id] = room.endMatchVote.votes[oldId];
        delete room.endMatchVote.votes[oldId];
      }
    }

    this.socketToRoom.set(socket.id, code);
    socket.join(code);

    // Resume timer if it had been stopped
    if (
      room.status === 'playing' &&
      !this.roomTimers.has(code) &&
      (room.settings.turnTimeLimit > 0 || room.settings.matchTimeLimit > 0 || Boolean(room.endMatchVote))
    ) {
      this.startTimer(code, true);
    }

    this.broadcastRoomUpdate(code);
    return { success: true, room, reconnectToken };
  }

  public leaveRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    options: { allowGrace?: boolean } = {}
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;

    this.socketToRoom.delete(socket.id);
    this.reactionCooldownUntil.delete(socket.id);
    socket.leave(code);

    const room = this.rooms.get(code);
    if (!room) return;

    // Check if leaving socket is a spectator
    const spectatorIdx = (room.spectators || []).findIndex((s) => s.id === socket.id);
    if (spectatorIdx !== -1) {
      room.spectators.splice(spectatorIdx, 1);
      if (!room.players.some((p) => p.isConnected) && room.spectators.length === 0) {
        this.destroyRoom(code);
        return;
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    const playerIndex = room.players.findIndex((p) => p.id === socket.id);
    if (playerIndex === -1) return;

    const leavingPlayer = room.players[playerIndex];

    if (room.status === 'lobby') {
      room.players.splice(playerIndex, 1);
      this.removePlayerToken(code, leavingPlayer);
      if (room.players.length === 0) {
        for (const spec of room.spectators || []) {
          const specSock = this.io.sockets.sockets.get(spec.id);
          if (specSock) {
            specSock.emit('room:kicked', { reason: 'All players left the room.' });
            specSock.leave(code);
          }
          this.socketToRoom.delete(spec.id);
        }
        this.destroyRoom(code);
        return;
      }
      if (leavingPlayer.isHost && room.players.length > 0) {
        room.players[0].isHost = true;
        room.players[0].isReady = true;
        room.hostId = room.players[0].id;
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    leavingPlayer.isConnected = false;

    if (!room.players.some((p) => p.isConnected)) {
      for (const spec of room.spectators || []) {
        const specSock = this.io.sockets.sockets.get(spec.id);
        if (specSock) {
          specSock.emit('room:kicked', { reason: 'All players left the room.' });
          specSock.leave(code);
        }
        this.socketToRoom.delete(spec.id);
      }
      this.destroyRoom(code);
      return;
    }

    if (leavingPlayer.isHost) {
      leavingPlayer.isHost = false;
      const nextHost = room.players.find((p) => p.isConnected)!;
      nextHost.isHost = true;
      room.hostId = nextHost.id;
    }

    // During an unexpected disconnect in an active game, grant a short reconnect grace period
    if (options.allowGrace && room.status === 'playing' && !leavingPlayer.isEliminated && this.reconnectGraceMs > 0) {
      const graceKey = this.getGraceKey(code, leavingPlayer.id);
      const timer = setTimeout(() => {
        this.graceTimers.delete(graceKey);
        const currentRoom = this.rooms.get(code);
        if (!currentRoom || leavingPlayer.isConnected) return;
        this.eliminateDisconnectedPlayer(code, currentRoom, leavingPlayer);
      }, this.reconnectGraceMs);
      this.graceTimers.set(graceKey, timer);
      this.broadcastRoomUpdate(code);
      return;
    }

    this.eliminateDisconnectedPlayer(code, room, leavingPlayer);
  }

  private eliminateDisconnectedPlayer(code: string, room: RoomState, leavingPlayer: Player): void {
    const playerIndex = room.players.indexOf(leavingPlayer);
    leavingPlayer.isEliminated = true;

    if (room.status === 'playing') {
      const active = getActivePlayers(room);
      if (active.length <= 1 && room.players.length > 1) {
        room.status = 'game_over';
        room.isFinalRound = false;
        room.finalRoundRemainingIds = [];
        room.endMatchVote = null;
        room.winner = active[0] || null;
        room.gameOverReason = 'All other players left or were eliminated.';
        this.pausedTurnElapsedMs.delete(code);
        this.stopTimer(code);
        this.io.to(code).emit('game:over', {
          winner: room.winner,
          reason: room.gameOverReason,
          roomState: room
        });
        this.broadcastRoomUpdate(code);
        return;
      }

      if (room.isFinalRound && handleFinalRoundPlayerRemoved(room, leavingPlayer.id)) {
        this.pausedTurnElapsedMs.delete(code);
        this.stopTimer(code);
        this.io.to(code).emit('game:over', {
          winner: room.winner,
          reason: room.gameOverReason || 'Final round complete!',
          roomState: room
        });
        this.broadcastRoomUpdate(code);
        return;
      }

      if (room.endMatchVote) {
        room.endMatchVote.eligiblePlayerIds = room.endMatchVote.eligiblePlayerIds.filter(
          (id) => id !== leavingPlayer.id
        );
        delete room.endMatchVote.votes[leavingPlayer.id];
        room.endMatchVote.requiredVotes = getRequiredEndMatchVotes(
          room.endMatchVote.eligiblePlayerIds.length,
          room.settings.endVoteMajority
        );
        if (this.evaluateEndMatchVote(code, room)) {
          return;
        }
      }

      if (room.currentTurnIndex === playerIndex) {
        const next = getNextPlayerIndex(room, room.currentTurnIndex);
        room.currentTurnIndex = next;
        room.timeRemaining = room.settings.turnTimeLimit;
        room.turnStartTime = Date.now();
      }
    }

    this.broadcastRoomUpdate(code);
  }

  private removePlayerToken(code: string, player: Player): void {
    const tokenMap = this.roomTokens.get(code);
    if (!tokenMap) return;
    for (const [token, p] of tokenMap.entries()) {
      if (p === player) {
        tokenMap.delete(token);
        break;
      }
    }
  }

  private getGraceKey(code: string, playerId: string): string {
    return `${code}:${playerId}`;
  }

  public importGame(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    gameData: ExportedGameData
  ): { success: boolean; error?: string } {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return { success: false, error: 'Not in a room' };
    const room = this.rooms.get(code);
    if (!room) return { success: false, error: 'Room not found' };
    if (room.hostId !== socket.id) return { success: false, error: 'Only the host can import a previous game' };
    if (room.status !== 'lobby') return { success: false, error: 'Cannot import during an active match' };

    applyImportedGame(room, gameData);
    this.broadcastRoomUpdate(code);
    return { success: true };
  }

  public clearImportedGame(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;

    clearImportedGame(room);
    this.broadcastRoomUpdate(code);
  }

  public updateSettings(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    settings: Partial<GameSettings>
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;

    room.settings = { ...room.settings, ...settings };
    room.timeRemaining = room.settings.turnTimeLimit;
    room.matchTimeRemaining = room.settings.matchTimeLimit;
    this.broadcastRoomUpdate(code);
  }

  public updateProfile(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    updates: {
      playerName?: string;
      avatar?: string;
      color?: string;
      title?: string;
      cardPattern?: CardPattern;
      avatarFrame?: AvatarFrame;
    }
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'lobby') return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    if (updates.playerName) {
      const duplicate = room.players.some(
        (p) => p.id !== socket.id && p.name.toLowerCase() === updates.playerName!.toLowerCase()
      );
      if (!duplicate) {
        player.name = updates.playerName;
      }
    }
    if (updates.avatar) player.avatar = updates.avatar;
    if (updates.color) player.color = updates.color;
    if (updates.title !== undefined) player.title = updates.title || undefined;
    if (updates.cardPattern) player.cardPattern = updates.cardPattern;
    if (updates.avatarFrame) player.avatarFrame = updates.avatarFrame;

    this.broadcastRoomUpdate(code);
  }

  public toggleReady(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'lobby') return;

    const player = room.players.find((p) => p.id === socket.id);
    if (player) {
      player.isReady = !player.isReady;
      this.broadcastRoomUpdate(code);
    }
  }

  public kickPlayer(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    targetPlayerId: string
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (targetPlayerId === socket.id) return;

    // Check spectators first
    const specIdx = (room.spectators || []).findIndex((s) => s.id === targetPlayerId);
    if (specIdx !== -1) {
      room.spectators.splice(specIdx, 1);
      this.socketToRoom.delete(targetPlayerId);
      this.reactionCooldownUntil.delete(targetPlayerId);
      const targetSock = this.io.sockets.sockets.get(targetPlayerId);
      if (targetSock) {
        targetSock.emit('room:kicked', { reason: 'You were removed from the room by the host.' });
        targetSock.leave(code);
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    const playerIndex = room.players.findIndex((p) => p.id === targetPlayerId);
    if (playerIndex === -1) return;
    const targetPlayer = room.players[playerIndex];

    // Cancel any reconnect grace timer & remove token so kicked user cannot auto-rejoin
    const graceKey = this.getGraceKey(code, targetPlayer.id);
    const graceTimer = this.graceTimers.get(graceKey);
    if (graceTimer) {
      clearTimeout(graceTimer);
      this.graceTimers.delete(graceKey);
    }
    this.removePlayerToken(code, targetPlayer);
    this.socketToRoom.delete(targetPlayer.id);
    this.reactionCooldownUntil.delete(targetPlayer.id);

    const targetSock = this.io.sockets.sockets.get(targetPlayer.id);
    if (targetSock) {
      targetSock.emit('room:kicked', { reason: 'You were removed from the room by the host.' });
      targetSock.leave(code);
    }

    if (room.status === 'lobby') {
      room.players.splice(playerIndex, 1);
      this.broadcastRoomUpdate(code);
      return;
    }

    targetPlayer.isConnected = false;
    this.eliminateDisconnectedPlayer(code, room, targetPlayer);
  }

  public transferHost(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    targetPlayerId: string
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (targetPlayerId === socket.id) return;

    const currentHost = room.players.find((p) => p.id === socket.id);
    const target = room.players.find((p) => p.id === targetPlayerId && p.isConnected);
    if (!currentHost || !target) return;

    currentHost.isHost = false;
    target.isHost = true;
    target.isReady = true;
    room.hostId = target.id;
    this.broadcastRoomUpdate(code);
  }

  public joinAsPlayer(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status === 'playing') return;

    const specIdx = (room.spectators || []).findIndex((s) => s.id === socket.id);
    if (specIdx === -1) return;

    if (room.players.length >= MAX_PLAYERS) {
      socket.emit('room:error', { message: `Room is full (max ${MAX_PLAYERS} players).` });
      return;
    }

    const [spec] = room.spectators.splice(specIdx, 1);
    const nameExists = room.players.some(
      (p) => p.name.toLowerCase() === spec.name.toLowerCase()
    );
    const finalName = nameExists ? `${spec.name} (${room.players.length + 1})` : spec.name;

    const player: Player = {
      id: socket.id,
      name: finalName,
      avatar: spec.avatar,
      color: spec.color,
      title: spec.title,
      cardPattern: spec.cardPattern,
      avatarFrame: spec.avatarFrame,
      isHost: false,
      isReady: room.status === 'game_over',
      isConnected: true,
      strikes: 0,
      isEliminated: room.status === 'game_over',
      score: 0,
      wordsPlayedCount: 0,
      streak: 0,
      bestStreak: 0,
      totalResponseMs: 0
    };

    const reconnectToken = randomUUID();
    this.roomTokens.get(code)?.set(reconnectToken, player);
    room.players.push(player);

    socket.emit('room:joined', {
      player,
      isSpectator: false,
      roomState: room,
      reconnectToken
    });
    this.broadcastRoomUpdate(code);
  }

  public becomeSpectator(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'lobby') return;

    const playerIdx = room.players.findIndex((p) => p.id === socket.id);
    if (playerIdx === -1) return;
    const player = room.players[playerIdx];
    if (player.isHost) {
      socket.emit('room:error', { message: 'Transfer host before switching to spectator.' });
      return;
    }
    if ((room.spectators || []).length >= MAX_SPECTATORS) {
      socket.emit('room:error', { message: `Spectator seats are full (max ${MAX_SPECTATORS}).` });
      return;
    }

    room.players.splice(playerIdx, 1);
    this.removePlayerToken(code, player);

    const spectator: Spectator = {
      id: socket.id,
      name: player.name,
      avatar: player.avatar,
      color: player.color,
      title: player.title,
      cardPattern: player.cardPattern,
      avatarFrame: player.avatarFrame,
      joinedAt: Date.now()
    };
    room.spectators.push(spectator);

    socket.emit('room:joined', {
      player: null,
      spectator,
      isSpectator: true,
      roomState: room
    });
    this.broadcastRoomUpdate(code);
  }

  public sendReaction(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    emoji: string
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) return;
    if (!(QUICK_REACTIONS as readonly string[]).includes(emoji)) return;

    const now = Date.now();
    const cooldown = this.reactionCooldownUntil.get(socket.id) ?? 0;
    if (now < cooldown) return;

    const player = room.players.find((p) => p.id === socket.id);
    const spectator = player ? undefined : (room.spectators || []).find((s) => s.id === socket.id);
    const sender = player || spectator;
    if (!sender) return;

    this.reactionCooldownUntil.set(socket.id, now + REACTION_COOLDOWN_MS);
    const reaction: GameReaction = {
      id: randomUUID(),
      emoji,
      senderId: sender.id,
      senderName: sender.name,
      senderColor: sender.color,
      isSpectator: Boolean(spectator),
      timestamp: now
    };
    this.io.to(code).emit('game:reaction', reaction);
  }

  public startGame(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;

    if (room.players.filter((p) => p.isConnected).length < 2 || room.players.some((p) => p.isConnected && !p.isReady)) {
      socket.emit('room:error', { message: 'At least two ready players are required' });
      return;
    }
    room.status = 'playing';
    resetGame(room);
    this.broadcastRoomUpdate(code);
    this.startTimer(code);
  }

  public async submitWord(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    word: string
  ): Promise<void> {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing' || room.endMatchVote) return;

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== socket.id) {
      return;
    }

    if (this.submittingRooms.has(code)) return;
    this.submittingRooms.add(code);
    room.voteNotice = null;
    const responseTimeMs = room.turnStartTime > 0 ? Math.max(200, Date.now() - room.turnStartTime) : 4000;
    let result;
    try {
      result = await processWordSubmission(room, currentPlayer, word, responseTimeMs);
    } finally {
      this.submittingRooms.delete(code);
    }
    if (this.rooms.get(code) !== room) return;
    if (!result.accepted && !result.violation && room.status !== 'playing') return;

    if (result.accepted && result.wordEntry) {
      this.io.to(code).emit('game:word_accepted', {
        wordEntry: result.wordEntry,
        nextLetter: result.nextLetter || room.currentLetter,
        nextPlayer: room.players[room.currentTurnIndex]
      });
    } else if (result.violation) {
      this.io.to(code).emit('game:violation', result.violation);
    }

    if (result.isGameOver) {
      this.stopTimer(code);
      this.io.to(code).emit('game:over', {
        winner: room.winner,
        reason: room.gameOverReason || `${currentPlayer.name} was eliminated!`,
        roomState: room
      });
    } else if (!this.roomTimers.has(code)) {
      this.startTimer(code, true);
    }

    this.broadcastRoomUpdate(code);
  }

  public endMatch(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing') return;
    if (room.endMatchVote) return;

    const proposer = room.players.find((p) => p.id === socket.id);
    if (!proposer || !proposer.isConnected) return;
    const isHost = room.hostId === socket.id;

    // Non-host players must be active contenders and allowed by room settings
    if (!isHost) {
      if (proposer.isEliminated) return;
      if (!room.settings.allowPlayerEndVotes) {
        socket.emit('room:error', {
          message: 'Only the room host can end the match in this room.'
        });
        return;
      }
    }

    // Host force-end override: ends immediately without requiring a vote
    if (isHost && room.settings.hostCanForceEnd) {
      this.pausedTurnElapsedMs.delete(code);
      this.clearRoomVoteCooldowns(code);
      this.stopTimer(code);
      const outcome = handleMatchEndedManually(room, proposer.name);
      this.io.to(code).emit('game:over', {
        winner: outcome.winner,
        reason: outcome.reason,
        roomState: room
      });
      this.broadcastRoomUpdate(code);
      return;
    }

    // Enforce per-player limit for non-hosts (default: 1 per game) and cooldown for host / multi-use
    if (!room.endVoteUsageByPlayer) room.endVoteUsageByPlayer = {};
    const usedCount = room.endVoteUsageByPlayer[proposer.id] || 0;
    const limit = room.settings.playerEndVoteLimit ?? 1;

    if (!isHost && limit > 0 && usedCount >= limit) {
      socket.emit('room:error', {
        message:
          limit === 1
            ? 'You can only call an end-match vote once per game.'
            : `You have reached the limit of ${limit} end-match votes this game.`
      });
      return;
    }

    const cooldownKey = `${code}:${proposer.id}`;
    const cooldownUntil = this.playerVoteCooldownUntil.get(cooldownKey) ?? 0;
    if (Date.now() < cooldownUntil) {
      const waitSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
      socket.emit('room:error', {
        message: `Please wait ${waitSec}s before calling another end-match vote.`
      });
      return;
    }

    const eligible = getActivePlayers(room);
    if (eligible.length <= 1) {
      this.stopTimer(code);
      const outcome = handleMatchEndedManually(room, proposer.name);
      this.io.to(code).emit('game:over', {
        winner: outcome.winner,
        reason: outcome.reason,
        roomState: room
      });
      this.broadcastRoomUpdate(code);
      return;
    }

    // Record usage & cooldown for proposer
    room.endVoteUsageByPlayer[proposer.id] = usedCount + 1;

    // Freeze both turn & match timers cleanly and record elapsed turn time
    const turnElapsed = room.turnStartTime > 0 ? Math.max(0, Date.now() - room.turnStartTime) : 0;
    this.pausedTurnElapsedMs.set(code, turnElapsed);

    const requiredVotes = getRequiredEndMatchVotes(eligible.length, room.settings.endVoteMajority);
    const initialVotes: Record<string, VoteChoice> = {};
    if (eligible.some((p) => p.id === proposer.id)) {
      initialVotes[proposer.id] = 'yes';
    }

    room.voteNotice = null;
    room.endMatchVote = {
      proposedById: proposer.id,
      proposedByName: proposer.name,
      eligiblePlayerIds: eligible.map((p) => p.id),
      requiredVotes,
      votes: initialVotes,
      startedAt: Date.now(),
      timeRemaining: END_MATCH_VOTE_DURATION_SEC
    };

    // Ensure 1s ticker is active so the vote countdown ticks even in untimed games
    if (!this.roomTimers.has(code)) {
      this.startTimer(code, true);
    }

    this.broadcastRoomUpdate(code);
  }

  public voteEndMatch(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    vote: VoteChoice
  ): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing' || !room.endMatchVote) return;

    if (!room.endMatchVote.eligiblePlayerIds.includes(socket.id)) return;
    room.endMatchVote.votes[socket.id] = vote;

    if (!this.evaluateEndMatchVote(code, room)) {
      this.broadcastRoomUpdate(code);
    }
  }

  private evaluateEndMatchVote(code: string, room: RoomState): boolean {
    const voteState = room.endMatchVote;
    if (!voteState) return false;

    const eligibleCount = voteState.eligiblePlayerIds.length;
    let yesCount = 0;
    let noCount = 0;
    for (const id of voteState.eligiblePlayerIds) {
      const choice = voteState.votes[id];
      if (choice === 'yes') yesCount++;
      else if (choice === 'no') noCount++;
    }

    if (yesCount >= voteState.requiredVotes) {
      this.pausedTurnElapsedMs.delete(code);
      this.clearRoomVoteCooldowns(code);
      this.stopTimer(code);
      const outcome = handleMatchEndedManually(room);
      this.io.to(code).emit('game:over', {
        winner: outcome.winner,
        reason: outcome.reason,
        roomState: room
      });
      this.broadcastRoomUpdate(code);
      return true;
    }

    const maxPossibleYes = eligibleCount - noCount;
    if (maxPossibleYes < voteState.requiredVotes) {
      this.resumeAfterFailedVote(code, room, 'End-match vote declined — match resumed.');
      return true;
    }

    return false;
  }

  private resumeAfterFailedVote(code: string, room: RoomState, notice: string): void {
    const proposerId = room.endMatchVote?.proposedById;
    room.endMatchVote = null;
    room.voteNotice = notice;
    const prevElapsed = this.pausedTurnElapsedMs.get(code) ?? 0;
    this.pausedTurnElapsedMs.delete(code);
    room.turnStartTime = Date.now() - prevElapsed;

    if (proposerId) {
      this.playerVoteCooldownUntil.set(`${code}:${proposerId}`, Date.now() + END_MATCH_VOTE_COOLDOWN_MS);
    }

    if (room.settings.turnTimeLimit <= 0 && room.settings.matchTimeLimit <= 0) {
      this.stopTimer(code);
    }
    this.broadcastRoomUpdate(code);
  }

  private clearRoomVoteCooldowns(code: string): void {
    const prefix = `${code}:`;
    for (const key of this.playerVoteCooldownUntil.keys()) {
      if (key.startsWith(prefix)) this.playerVoteCooldownUntil.delete(key);
    }
  }

  public restartGame(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const code = this.socketToRoom.get(socket.id);
    if (!code) return;
    const room = this.rooms.get(code);
    if (
      !room ||
      room.hostId !== socket.id ||
      room.status === 'lobby' ||
      this.submittingRooms.has(code) ||
      room.players.filter((p) => p.isConnected).length < 2
    ) {
      return;
    }

    this.pausedTurnElapsedMs.delete(code);
    this.clearRoomVoteCooldowns(code);
    resetGame(room);
    this.broadcastRoomUpdate(code);
    this.startTimer(code);
  }

  public getRoom(code: string): RoomState | undefined {
    return this.rooms.get(code);
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public close(): void {
    for (const code of this.rooms.keys()) this.destroyRoom(code);
    this.socketToRoom.clear();
  }

  private startTimer(code: string, preserveRemaining = false): void {
    this.stopTimer(code);
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing') return;

    const hasTurnLimit = room.settings.turnTimeLimit > 0;
    const hasMatchLimit = room.settings.matchTimeLimit > 0;
    const hasActiveVote = Boolean(room.endMatchVote);
    if (!hasTurnLimit && !hasMatchLimit && !hasActiveVote) return;

    if (hasTurnLimit && (!preserveRemaining || room.timeRemaining <= 0)) {
      room.timeRemaining = room.settings.turnTimeLimit;
      room.turnStartTime = Date.now();
    }
    if (hasMatchLimit && !room.isFinalRound && (!preserveRemaining || room.matchTimeRemaining <= 0)) {
      room.matchTimeRemaining = room.settings.matchTimeLimit;
      room.matchStartTime = Date.now();
    }

    const timer = setInterval(() => {
      const currentRoom = this.rooms.get(code);
      if (!currentRoom || currentRoom.status !== 'playing') {
        this.stopTimer(code);
        return;
      }

      // While an end-match vote is active, pause match & turn clocks and tick ONLY the vote countdown
      if (currentRoom.endMatchVote) {
        currentRoom.endMatchVote.timeRemaining = Math.max(0, currentRoom.endMatchVote.timeRemaining - 1);
        this.io.to(code).emit('game:tick', {
          timeRemaining: currentRoom.timeRemaining,
          matchTimeRemaining: currentRoom.matchTimeRemaining,
          voteTimeRemaining: currentRoom.endMatchVote.timeRemaining
        });
        if (currentRoom.endMatchVote.timeRemaining <= 0) {
          this.resumeAfterFailedVote(code, currentRoom, 'End-match vote timed out — match resumed.');
        }
        return;
      }

      const turnLimited = currentRoom.settings.turnTimeLimit > 0;
      const matchLimited = currentRoom.settings.matchTimeLimit > 0;

      if (matchLimited && !currentRoom.isFinalRound) {
        currentRoom.matchTimeRemaining = Math.max(0, currentRoom.matchTimeRemaining - 1);
      }

      const activePlayer = currentRoom.players[currentRoom.currentTurnIndex];
      const canTickTurn = turnLimited && !this.submittingRooms.has(code) && Boolean(activePlayer?.isConnected);
      if (canTickTurn) {
        currentRoom.timeRemaining = Math.max(0, currentRoom.timeRemaining - 1);
      }

      this.io.to(code).emit('game:tick', {
        timeRemaining: currentRoom.timeRemaining,
        matchTimeRemaining: currentRoom.matchTimeRemaining
      });

      // When total match clock hits 0, enter Final Round so everyone gets equal rounds
      if (matchLimited && !currentRoom.isFinalRound && currentRoom.matchTimeRemaining <= 0) {
        const finalCheck = handleMatchClockReachedZero(currentRoom);
        if (finalCheck.isGameOver) {
          this.stopTimer(code);
          this.io.to(code).emit('game:over', {
            winner: finalCheck.winner ?? null,
            reason: finalCheck.reason || "Time's up!",
            roomState: currentRoom
          });
          this.broadcastRoomUpdate(code);
          return;
        }
        if (finalCheck.startedFinalRound) {
          this.broadcastRoomUpdate(code);
        }
      }

      if (canTickTurn && currentRoom.timeRemaining <= 0) {
        const result = handleTimeout(currentRoom);
        if (result.violation) {
          this.io.to(code).emit('game:violation', result.violation);
        }

        if (result.isGameOver) {
          this.stopTimer(code);
          this.io.to(code).emit('game:over', {
            winner: currentRoom.winner,
            reason: currentRoom.gameOverReason || 'Turn time limit expired!',
            roomState: currentRoom
          });
        }

        this.broadcastRoomUpdate(code);
      }
    }, 1000);

    this.roomTimers.set(code, timer);
  }

  private stopTimer(code: string): void {
    const timer = this.roomTimers.get(code);
    if (timer) {
      clearInterval(timer);
      this.roomTimers.delete(code);
    }
  }

  private destroyRoom(code: string): void {
    this.stopTimer(code);
    for (const [key, timer] of this.graceTimers.entries()) {
      if (key.startsWith(`${code}:`)) {
        clearTimeout(timer);
        this.graceTimers.delete(key);
      }
    }
    this.pausedTurnElapsedMs.delete(code);
    this.clearRoomVoteCooldowns(code);
    this.roomTokens.delete(code);
    this.rooms.delete(code);
  }

  private broadcastRoomUpdate(code: string): void {
    const room = this.rooms.get(code);
    if (room) {
      this.io.to(code).emit('room:updated', room);
    }
  }
}
