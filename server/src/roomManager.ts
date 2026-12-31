import { randomUUID } from 'crypto';
import { Server, Socket } from 'socket.io';
import {
  MAX_PLAYERS,
  MAX_SPECTATORS,
  QUICK_REACTIONS,
  RULES_VERSION,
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
  MatchLogEvent,
  RuleRuntime,
  anonymizeGameOverReason,
  buildMatchLetterReport,
  createSeededRng,
  generateMatchSeed,
  getConnectedHumanPlayers,
  getEligibleHumanVoters,
  getRequiredEndMatchVotes,
  rankPlayersForStandings,
  serializeMatchLogToJsonl
} from '@dict-game/shared';
import {
  generateRoomCode,
  createInitialRoom,
  applyImportedGame,
  clearImportedGame,
  processWordSubmissionSync,
  handleTimeout,
  handlePassTurn,
  handleMatchClockReachedZero,
  handleFinalRoundPlayerRemoved,
  handleMatchEndedManually,
  resetGame,
  getNextPlayerIndex,
  getActivePlayers
} from './gameEngine.js';
import {
  countRemainingStarts,
  getLexiconVersion,
  isKnownDictionaryWord
} from './dictionary.js';
import type { TelemetryStore } from './telemetryStore.js';

const DEFAULT_RECONNECT_GRACE_MS = 25_000;
const END_MATCH_VOTE_DURATION_SEC = 20;
const END_MATCH_VOTE_COOLDOWN_MS = 60_000;
const REACTION_COOLDOWN_MS = 1_500;
const TICK_POLL_INTERVAL_MS = 200;
const MAX_RECENT_LOGS = 50;

interface ParticipantLink {
  code: string;
  seatId: string;
  role: 'player' | 'spectator';
}

/**
 * Server-only room runtime state. Stored strictly outside RoomState so internal
 * deadlines, RNG state, typing timestamps, event logs, and future bot internals
 * are NEVER broadcast to clients.
 */
interface RoomRuntime {
  rng: () => number;
  turnDeadlineMs: number | null;
  turnPausedRemainingMs: number | null;
  turnPausedElapsedMs: number | null;
  turnFirstKeystrokeMs: number | null;
  matchDeadlineMs: number | null;
  matchPausedRemainingMs: number | null;
  voteDeadlineMs: number | null;
  lastEmittedTurnSec: number;
  lastEmittedMatchSec: number;
  lastEmittedVoteSec: number | undefined;
  matchEvents: MatchLogEvent[];
  matchFinalized: boolean;
}

export class RoomManager {
  private rooms = new Map<string, RoomState>();
  private runtimes = new Map<string, RoomRuntime>();
  private socketToParticipant = new Map<string, ParticipantLink>();
  private seatToSocket = new Map<string, string>(); // key: `${code}:${seatId}` -> socket.id
  private roomTimers = new Map<string, NodeJS.Timeout>();
  private roomTokens = new Map<string, Map<string, Player>>();
  private graceTimers = new Map<string, NodeJS.Timeout>();
  private playerVoteCooldownUntil = new Map<string, number>(); // key: `${code}:${seatId}`
  private reactionCooldownUntil = new Map<string, number>(); // key: `${code}:${seatId}`
  private recentMatchJsonl = new Map<string, string>(); // bounded cache for immediate post-match download
  private io: Server<ClientToServerEvents, ServerToClientEvents>;
  private telemetryStore?: TelemetryStore;
  private reconnectGraceMs: number;

  constructor(
    io: Server<ClientToServerEvents, ServerToClientEvents>,
    options: { reconnectGraceMs?: number; telemetryStore?: TelemetryStore } | number = {}
  ) {
    this.io = io;
    if (typeof options === 'number') {
      this.reconnectGraceMs = options;
    } else {
      this.reconnectGraceMs = options.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS;
      this.telemetryStore = options.telemetryStore;
    }
  }

  private seatKey(code: string, seatId: string): string {
    return `${code}:${seatId}`;
  }

  private getRuntime(code: string): RoomRuntime | undefined {
    return this.runtimes.get(code);
  }

  private makeRuleRuntime(code: string): RuleRuntime {
    const rt = this.runtimes.get(code);
    return {
      now: () => Date.now(),
      random: rt ? rt.rng : Math.random
    };
  }

  private getSocketForSeat(code: string, seatId: string): Socket<ClientToServerEvents, ServerToClientEvents> | undefined {
    const socketId = this.seatToSocket.get(this.seatKey(code, seatId));
    if (!socketId) return undefined;
    return this.io.sockets.sockets.get(socketId);
  }

  private bindSocket(code: string, seatId: string, role: 'player' | 'spectator', socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    this.socketToParticipant.set(socket.id, { code, seatId, role });
    this.seatToSocket.set(this.seatKey(code, seatId), socket.id);
    socket.join(code);
  }

  private unbindSocket(socket: Socket<ClientToServerEvents, ServerToClientEvents>): ParticipantLink | undefined {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return undefined;
    this.socketToParticipant.delete(socket.id);
    const key = this.seatKey(link.code, link.seatId);
    if (this.seatToSocket.get(key) === socket.id) {
      this.seatToSocket.delete(key);
    }
    socket.leave(link.code);
    return link;
  }

  private createDefaultRuntime(): RoomRuntime {
    return {
      rng: Math.random,
      turnDeadlineMs: null,
      turnPausedRemainingMs: null,
      turnPausedElapsedMs: null,
      turnFirstKeystrokeMs: null,
      matchDeadlineMs: null,
      matchPausedRemainingMs: null,
      voteDeadlineMs: null,
      lastEmittedTurnSec: 0,
      lastEmittedMatchSec: 0,
      lastEmittedVoteSec: undefined,
      matchEvents: [],
      matchFinalized: false
    };
  }

  public createRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: CreateRoomPayload
  ): { room: RoomState; player: Player; reconnectToken: string } {
    this.leaveRoom(socket);

    let code = generateRoomCode();
    while (this.rooms.has(code)) code = generateRoomCode();

    const seatId = `seat-${randomUUID()}`;
    const host: Player = {
      id: seatId,
      name: payload.playerName.trim() || 'Host',
      avatar: payload.avatar || '🦊',
      color: payload.color || '#105666',
      title: payload.title || undefined,
      cardPattern: payload.cardPattern || 'stripes',
      avatarFrame: payload.avatarFrame || 'rounded',
      isHost: true,
      isBot: false,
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
    this.runtimes.set(code, this.createDefaultRuntime());
    this.roomTokens.set(code, tokenMap);
    this.bindSocket(code, seatId, 'player', socket);

    return { room, player: host, reconnectToken };
  }

  public joinRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: JoinRoomPayload
  ): {
    success: boolean;
    error?: string;
    room?: RoomState;
    player?: Player;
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
      const specId = `spec-${randomUUID()}`;
      const spectator: Spectator = {
        id: specId,
        name: trimmed,
        avatar: payload.avatar || '🦉',
        color: payload.color || '#5D7A3A',
        title: payload.title || undefined,
        cardPattern: payload.cardPattern || 'stripes',
        avatarFrame: payload.avatarFrame || 'rounded',
        joinedAt: Date.now()
      };
      room.spectators.push(spectator);
      this.bindSocket(code, specId, 'spectator', socket);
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

    const seatId = `seat-${randomUUID()}`;
    const player: Player = {
      id: seatId,
      name: finalName || `Player ${room.players.length + 1}`,
      avatar: payload.avatar || '🦉',
      color: payload.color || '#5D7A3A',
      title: payload.title || undefined,
      cardPattern: payload.cardPattern || 'stripes',
      avatarFrame: payload.avatarFrame || 'rounded',
      isHost: false,
      isBot: false,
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
    this.bindSocket(code, seatId, 'player', socket);

    this.broadcastRoomUpdate(code);
    return { success: true, room, player, isSpectator: false, reconnectToken };
  }

  public rejoinRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    payload: RejoinRoomPayload
  ): { success: boolean; error?: string; room?: RoomState; player?: Player; reconnectToken?: string } {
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
  ): { success: boolean; room: RoomState; player: Player; reconnectToken: string } {
    const seatId = player.id;
    const graceKey = this.seatKey(code, seatId);
    const graceTimer = this.graceTimers.get(graceKey);
    if (graceTimer) {
      clearTimeout(graceTimer);
      this.graceTimers.delete(graceKey);
    }

    // Seat ID stays completely stable across reconnects — only rebind socket!
    player.isConnected = true;
    this.bindSocket(code, seatId, 'player', socket);

    const rt = this.getRuntime(code);
    if (room.status === 'playing' && rt) {
      const seatIndex = room.players.indexOf(player);
      if (room.matchId) {
        rt.matchEvents.push({
          type: 'reconnect',
          matchId: room.matchId,
          turnNumber: room.turnCount,
          timestamp: Date.now(),
          seatIndex
        });
      }

      // If this player was the active turn holder whose clocks were paused on disconnect, resume cleanly
      const activePlayer = room.players[room.currentTurnIndex];
      if (!room.endMatchVote && activePlayer?.id === seatId) {
        this.resumeClocks(code, room);
      }
      this.ensureTimerLoop(code);
    }

    this.broadcastRoomUpdate(code);
    return { success: true, room, player, reconnectToken };
  }

  public leaveRoom(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    options: { allowGrace?: boolean } = {}
  ): void {
    const link = this.unbindSocket(socket);
    if (!link) return;

    const { code, seatId, role } = link;
    const room = this.rooms.get(code);
    if (!room) return;

    if (role === 'spectator') {
      const spectatorIdx = (room.spectators || []).findIndex((s) => s.id === seatId);
      if (spectatorIdx !== -1) {
        room.spectators.splice(spectatorIdx, 1);
      }
      this.reactionCooldownUntil.delete(this.seatKey(code, seatId));
      if (getConnectedHumanPlayers(room).length === 0 && room.spectators.length === 0) {
        this.destroyRoom(code);
        return;
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    const playerIndex = room.players.findIndex((p) => p.id === seatId);
    if (playerIndex === -1) return;

    const leavingPlayer = room.players[playerIndex];

    if (room.status === 'lobby') {
      room.players.splice(playerIndex, 1);
      this.removePlayerToken(code, leavingPlayer);
      this.reactionCooldownUntil.delete(this.seatKey(code, seatId));
      if (getConnectedHumanPlayers(room).length === 0) {
        this.kickAllSpectatorsAndDestroy(code, room, 'All players left the room.');
        return;
      }
      if (leavingPlayer.isHost) {
        const nextHost = room.players.find((p) => p.isConnected && !p.isBot);
        if (nextHost) {
          nextHost.isHost = true;
          nextHost.isReady = true;
          room.hostId = nextHost.id;
        }
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    leavingPlayer.isConnected = false;

    // Never allow bots to keep an abandoned human-empty room alive
    if (getConnectedHumanPlayers(room).length === 0) {
      this.kickAllSpectatorsAndDestroy(code, room, 'All players left the room.');
      return;
    }

    if (leavingPlayer.isHost) {
      leavingPlayer.isHost = false;
      const nextHost = room.players.find((p) => p.isConnected && !p.isBot);
      if (nextHost) {
        nextHost.isHost = true;
        room.hostId = nextHost.id;
      }
    }

    const rt = this.getRuntime(code);
    if (room.status === 'playing' && rt && room.matchId) {
      rt.matchEvents.push({
        type: 'disconnect',
        matchId: room.matchId,
        turnNumber: room.turnCount,
        timestamp: Date.now(),
        seatIndex: playerIndex
      });
    }

    // During an unexpected disconnect in an active game, grant a short reconnect grace period
    if (options.allowGrace && room.status === 'playing' && !leavingPlayer.isEliminated && this.reconnectGraceMs > 0) {
      // If active player disconnected, pause turn & match clocks cleanly so elapsed response time is not corrupted
      if (!room.endMatchVote && room.players[room.currentTurnIndex]?.id === seatId) {
        this.pauseClocks(code, room);
      }

      const graceKey = this.seatKey(code, seatId);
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

  private kickAllSpectatorsAndDestroy(code: string, room: RoomState, reason: string): void {
    for (const spec of room.spectators || []) {
      const specSock = this.getSocketForSeat(code, spec.id);
      if (specSock) {
        specSock.emit('room:kicked', { reason });
        this.unbindSocket(specSock);
      }
    }
    this.destroyRoom(code);
  }

  private eliminateDisconnectedPlayer(code: string, room: RoomState, leavingPlayer: Player): void {
    const playerIndex = room.players.indexOf(leavingPlayer);
    leavingPlayer.isEliminated = true;

    const rt = this.getRuntime(code);
    if (room.status === 'playing' && rt && room.matchId) {
      rt.matchEvents.push({
        type: 'eliminated_disconnect',
        matchId: room.matchId,
        turnNumber: room.turnCount,
        timestamp: Date.now(),
        seatIndex: playerIndex
      });
    }

    if (room.status === 'playing') {
      const active = getActivePlayers(room);
      if (active.length <= 1 && room.players.length > 1) {
        room.status = 'game_over';
        room.isFinalRound = false;
        room.finalRoundRemainingIds = [];
        room.endMatchVote = null;
        room.winner = active[0] || null;
        room.gameOverReason = 'All other players left or were eliminated.';
        this.finalizeAndBroadcastGameOver(code, room);
        return;
      }

      if (room.isFinalRound && handleFinalRoundPlayerRemoved(room, leavingPlayer.id)) {
        this.finalizeAndBroadcastGameOver(code, room, room.gameOverReason || 'Final round complete!');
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
        // Resume match clock (if paused for disconnect) and start fresh turn deadline for next player
        if (!room.endMatchVote) {
          this.resumeMatchClockOnly(code, room);
          this.resetTurnDeadline(code, room);
        }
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

  public importGame(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    gameData: ExportedGameData
  ): { success: boolean; error?: string } {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return { success: false, error: 'Not in a room' };
    const room = this.rooms.get(link.code);
    if (!room) return { success: false, error: 'Room not found' };
    if (room.hostId !== link.seatId) return { success: false, error: 'Only the host can import a previous game' };
    if (room.status !== 'lobby') return { success: false, error: 'Cannot import during an active match' };

    applyImportedGame(room, gameData, this.makeRuleRuntime(link.code));
    this.broadcastRoomUpdate(link.code);
    return { success: true };
  }

  public clearImportedGame(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const room = this.rooms.get(link.code);
    if (!room || room.hostId !== link.seatId || room.status !== 'lobby') return;

    clearImportedGame(room, this.makeRuleRuntime(link.code));
    this.broadcastRoomUpdate(link.code);
  }

  public updateSettings(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    settings: Partial<GameSettings>
  ): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const room = this.rooms.get(link.code);
    if (!room || room.hostId !== link.seatId || room.status !== 'lobby') return;

    room.settings = { ...room.settings, ...settings };
    room.timeRemaining = room.settings.turnTimeLimit;
    room.matchTimeRemaining = room.settings.matchTimeLimit;
    this.broadcastRoomUpdate(link.code);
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
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const room = this.rooms.get(link.code);
    if (!room || room.status !== 'lobby') return;

    const player = room.players.find((p) => p.id === link.seatId);
    if (!player) return;

    if (updates.playerName) {
      const duplicate = room.players.some(
        (p) => p.id !== link.seatId && p.name.toLowerCase() === updates.playerName!.toLowerCase()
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

    this.broadcastRoomUpdate(link.code);
  }

  public toggleReady(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const room = this.rooms.get(link.code);
    if (!room || room.status !== 'lobby') return;

    const player = room.players.find((p) => p.id === link.seatId);
    if (player) {
      player.isReady = !player.isReady;
      this.broadcastRoomUpdate(link.code);
    }
  }

  public kickPlayer(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    targetSeatId: string
  ): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== seatId) return;
    if (targetSeatId === seatId) return;

    // Check spectators first
    const specIdx = (room.spectators || []).findIndex((s) => s.id === targetSeatId);
    if (specIdx !== -1) {
      room.spectators.splice(specIdx, 1);
      this.reactionCooldownUntil.delete(this.seatKey(code, targetSeatId));
      const targetSock = this.getSocketForSeat(code, targetSeatId);
      if (targetSock) {
        targetSock.emit('room:kicked', { reason: 'You were removed from the room by the host.' });
        this.unbindSocket(targetSock);
      }
      this.broadcastRoomUpdate(code);
      return;
    }

    const playerIndex = room.players.findIndex((p) => p.id === targetSeatId);
    if (playerIndex === -1) return;
    const targetPlayer = room.players[playerIndex];

    const graceKey = this.seatKey(code, targetPlayer.id);
    const graceTimer = this.graceTimers.get(graceKey);
    if (graceTimer) {
      clearTimeout(graceTimer);
      this.graceTimers.delete(graceKey);
    }
    this.removePlayerToken(code, targetPlayer);
    this.reactionCooldownUntil.delete(graceKey);

    const targetSock = this.getSocketForSeat(code, targetPlayer.id);
    if (targetSock) {
      targetSock.emit('room:kicked', { reason: 'You were removed from the room by the host.' });
      this.unbindSocket(targetSock);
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
    targetSeatId: string
  ): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== seatId) return;
    if (targetSeatId === seatId) return;

    const currentHost = room.players.find((p) => p.id === seatId);
    const target = room.players.find((p) => p.id === targetSeatId && p.isConnected && !p.isBot);
    if (!currentHost || !target) return;

    currentHost.isHost = false;
    target.isHost = true;
    target.isReady = true;
    room.hostId = target.id;
    this.broadcastRoomUpdate(code);
  }

  public joinAsPlayer(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'spectator') return;
    const { code, seatId: specId } = link;
    const room = this.rooms.get(code);
    if (!room || room.status === 'playing') return;

    const specIdx = (room.spectators || []).findIndex((s) => s.id === specId);
    if (specIdx === -1) return;

    if (room.players.length >= MAX_PLAYERS) {
      socket.emit('room:error', { message: `Room is full (max ${MAX_PLAYERS} players).` });
      return;
    }

    const [spec] = room.spectators.splice(specIdx, 1);
    this.seatToSocket.delete(this.seatKey(code, specId));

    const nameExists = room.players.some(
      (p) => p.name.toLowerCase() === spec.name.toLowerCase()
    );
    const finalName = nameExists ? `${spec.name} (${room.players.length + 1})` : spec.name;

    const newSeatId = `seat-${randomUUID()}`;
    const player: Player = {
      id: newSeatId,
      name: finalName,
      avatar: spec.avatar,
      color: spec.color,
      title: spec.title,
      cardPattern: spec.cardPattern,
      avatarFrame: spec.avatarFrame,
      isHost: false,
      isBot: false,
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
    this.bindSocket(code, newSeatId, 'player', socket);

    socket.emit('room:joined', {
      player,
      isSpectator: false,
      roomState: room,
      reconnectToken
    });
    this.broadcastRoomUpdate(code);
  }

  public becomeSpectator(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'lobby') return;

    const playerIdx = room.players.findIndex((p) => p.id === seatId);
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
    this.seatToSocket.delete(this.seatKey(code, seatId));

    const specId = `spec-${randomUUID()}`;
    const spectator: Spectator = {
      id: specId,
      name: player.name,
      avatar: player.avatar,
      color: player.color,
      title: player.title,
      cardPattern: player.cardPattern,
      avatarFrame: player.avatarFrame,
      joinedAt: Date.now()
    };
    room.spectators.push(spectator);
    this.bindSocket(code, specId, 'spectator', socket);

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
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const { code, seatId, role } = link;
    const room = this.rooms.get(code);
    if (!room) return;
    if (!(QUICK_REACTIONS as readonly string[]).includes(emoji)) return;

    const now = Date.now();
    const cooldownKey = this.seatKey(code, seatId);
    const cooldown = this.reactionCooldownUntil.get(cooldownKey) ?? 0;
    if (now < cooldown) return;

    const player = role === 'player' ? room.players.find((p) => p.id === seatId) : undefined;
    const spectator = role === 'spectator' ? (room.spectators || []).find((s) => s.id === seatId) : undefined;
    const sender = player || spectator;
    if (!sender) return;

    this.reactionCooldownUntil.set(cooldownKey, now + REACTION_COOLDOWN_MS);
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

  public markTypingStart(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    const rt = this.getRuntime(code);
    if (!room || !rt || room.status !== 'playing' || room.endMatchVote) return;

    const activePlayer = room.players[room.currentTurnIndex];
    if (!activePlayer || activePlayer.id !== seatId) return;
    if (rt.turnFirstKeystrokeMs !== null) return;

    const now = Date.now();
    rt.turnFirstKeystrokeMs = room.turnStartTime > 0 ? Math.max(0, now - room.turnStartTime) : 0;
    room.typingPlayerId = seatId;
    this.io.to(code).emit('game:typing', {
      playerId: activePlayer.id,
      playerName: activePlayer.name,
      turnNumber: room.turnCount + 1
    });
  }

  private beginMatchSession(code: string, room: RoomState): void {
    const now = Date.now();
    const matchId = randomUUID();
    const matchSeed = generateMatchSeed();
    const rng = createSeededRng(matchSeed);

    const rt = this.createDefaultRuntime();
    rt.rng = rng;
    this.runtimes.set(code, rt);

    resetGame(room, { now: () => now, random: rng });
    room.matchId = matchId;
    room.matchSeed = matchSeed;
    room.rulesVersion = RULES_VERSION;
    room.lexiconVersion = getLexiconVersion();

    rt.matchEvents.push({
      type: 'match_start',
      schemaVersion: '1.0',
      matchId,
      startedAt: now,
      mode: 'online',
      lexiconVersion: room.lexiconVersion,
      rulesVersion: RULES_VERSION,
      seed: matchSeed,
      settings: { ...room.settings },
      playerCount: room.players.length,
      seats: room.players.map((p, idx) => ({ seatIndex: idx, isBot: Boolean(p.isBot) })),
      importedWordCount: room.importedMatchInfo?.totalImportedWords ?? 0,
      initialLetter: room.currentLetter
    });

    rt.turnDeadlineMs = room.settings.turnTimeLimit > 0 ? now + room.settings.turnTimeLimit * 1000 : null;
    rt.matchDeadlineMs = room.settings.matchTimeLimit > 0 ? now + room.settings.matchTimeLimit * 1000 : null;
    rt.lastEmittedTurnSec = room.settings.turnTimeLimit;
    rt.lastEmittedMatchSec = room.settings.matchTimeLimit;
  }

  public startGame(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (!room || room.hostId !== seatId || room.status !== 'lobby') return;

    if (room.players.filter((p) => p.isConnected).length < 2 || room.players.some((p) => p.isConnected && !p.isReady)) {
      socket.emit('room:error', { message: 'At least two ready players are required' });
      return;
    }

    this.beginMatchSession(code, room);
    this.broadcastRoomUpdate(code);
    this.ensureTimerLoop(code);
  }

  public submitWord(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    word: string
  ): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    this.submitWordForSeat(link.code, link.seatId, word);
  }

  /**
   * Seat-based synchronous word submission (decoupled from Socket.IO so future bots
   * can invoke the exact same rule pipeline with zero socket shim).
   */
  public submitWordForSeat(code: string, seatId: string, word: string): void {
    const room = this.rooms.get(code);
    const rt = this.getRuntime(code);
    if (!room || !rt || room.status !== 'playing' || room.endMatchVote) return;

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== seatId) {
      return;
    }

    const now = Date.now();
    room.voteNotice = null;
    const responseTimeMs = room.turnStartTime > 0 ? Math.max(200, now - room.turnStartTime) : 4000;
    const ttkMs = rt.turnFirstKeystrokeMs;

    // Capture pre-turn telemetry snapshot BEFORE mutating room state
    const seatIndex = room.currentTurnIndex;
    const requiredLetter = room.currentLetter.toLowerCase();
    const scoreBefore = currentPlayer.score;
    const leaderScore = room.players.reduce((m, p) => Math.max(m, p.score), 0);
    const scoreGapToLeader = scoreBefore - leaderScore;
    const streakBefore = currentPlayer.streak;
    const strikesBefore = currentPlayer.strikes;
    const isFinalRound = room.isFinalRound;
    const burnedWordsBefore = Object.keys(room.burnedWords).length;
    const burnedFamiliesBefore = Object.keys(room.burnedFamilyKeys || {}).length;
    const supply = countRemainingStarts(
      requiredLetter,
      room.settings.minWordLength,
      room.burnedWords,
      room.burnedFamilyKeys
    );

    const result = processWordSubmissionSync(
      room,
      currentPlayer,
      word,
      responseTimeMs,
      { now: () => now, random: rt.rng },
      ttkMs ?? undefined
    );

    if (room.matchId) {
      if (result.accepted && result.wordEntry) {
        rt.matchEvents.push({
          type: 'turn',
          matchId: room.matchId,
          turnNumber: result.wordEntry.turnNumber,
          timestamp: now,
          seatIndex,
          isBot: Boolean(currentPlayer.isBot),
          requiredLetter,
          outcome: 'accepted',
          elapsedMs: result.wordEntry.responseTimeMs ?? responseTimeMs,
          timeToFirstKeystrokeMs: ttkMs,
          typingDurationMs: ttkMs !== null ? Math.max(0, (result.wordEntry.responseTimeMs ?? responseTimeMs) - ttkMs) : null,
          scoreBefore,
          scoreGapToLeader,
          streakBefore,
          strikesBefore,
          isFinalRound,
          burnedWordsBefore,
          burnedFamiliesBefore,
          remainingLegalStarts: supply.legal,
          remainingSpeakableStarts: supply.speakable,
          word: result.wordEntry.word,
          wordLength: result.wordEntry.word.length,
          endingLetter: result.wordEntry.word.charAt(result.wordEntry.word.length - 1),
          pointsEarned: result.wordEntry.pointsEarned,
          scoreBreakdown: result.wordEntry.scoreBreakdown,
          familyIds: result.verified?.familyIds,
          isVerb: result.wordEntry.isVerb,
          tagsenseCount: result.verified?.tagsenseCount,
          wordnetTopic: result.verified?.wordnetTopic
        });
      } else if (result.violation) {
        const cleanSubmitted = word.trim().toLowerCase();
        const isDictWord = isKnownDictionaryWord(cleanSubmitted);
        const origTurn = typeof result.violation.originalTurn === 'number' ? result.violation.originalTurn : null;
        rt.matchEvents.push({
          type: 'turn',
          matchId: room.matchId,
          turnNumber: result.violation.turnNumber,
          timestamp: now,
          seatIndex,
          isBot: Boolean(currentPlayer.isBot),
          requiredLetter,
          outcome: 'violation',
          elapsedMs: responseTimeMs,
          timeToFirstKeystrokeMs: ttkMs,
          typingDurationMs: ttkMs !== null ? Math.max(0, responseTimeMs - ttkMs) : null,
          scoreBefore,
          scoreGapToLeader,
          streakBefore,
          strikesBefore,
          isFinalRound,
          burnedWordsBefore,
          burnedFamiliesBefore,
          remainingLegalStarts: supply.legal,
          remainingSpeakableStarts: supply.speakable,
          violationType: result.violation.type,
          submittedDictionaryWord: isDictWord ? cleanSubmitted : null,
          originalTurn: origTurn,
          forgettingLagTurns: origTurn !== null ? Math.max(0, result.violation.turnNumber - origTurn) : null
        });

        if (result.letterReset) {
          rt.matchEvents.push({
            type: 'letter_reset',
            matchId: room.matchId,
            turnNumber: result.violation.turnNumber,
            timestamp: now,
            fromLetter: result.letterReset.fromLetter,
            toLetter: result.letterReset.toLetter,
            missedCount: result.letterReset.missedCount
          });
        }
      }
    }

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
      this.finalizeAndBroadcastGameOver(
        code,
        room,
        room.gameOverReason || `${currentPlayer.name} was eliminated!`
      );
      return;
    }

    // Reset exact turn deadline cleanly for the next player (never steals up to 1s!)
    this.resetTurnDeadline(code, room);
    this.ensureTimerLoop(code);
    this.broadcastRoomUpdate(code);
  }

  public passTurn(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    this.passTurnForSeat(link.code, link.seatId);
  }

  public passTurnForSeat(code: string, seatId: string): void {
    const room = this.rooms.get(code);
    const rt = this.getRuntime(code);
    if (!room || !rt || room.status !== 'playing' || room.endMatchVote) return;
    if (room.settings.turnTimeLimit > 0) return; // Explicit pass is only for untimed matches

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== seatId) return;

    const now = Date.now();
    const responseTimeMs = room.turnStartTime > 0 ? Math.max(200, now - room.turnStartTime) : 0;
    const ttkMs = rt.turnFirstKeystrokeMs;
    const seatIndex = room.currentTurnIndex;
    const requiredLetter = room.currentLetter.toLowerCase();
    const scoreBefore = currentPlayer.score;
    const leaderScore = room.players.reduce((m, p) => Math.max(m, p.score), 0);
    const burnedWordsBefore = Object.keys(room.burnedWords).length;
    const burnedFamiliesBefore = Object.keys(room.burnedFamilyKeys || {}).length;
    const supply = countRemainingStarts(
      requiredLetter,
      room.settings.minWordLength,
      room.burnedWords,
      room.burnedFamilyKeys
    );

    const result = handlePassTurn(room, currentPlayer, { now: () => now, random: rt.rng });

    if (room.matchId && result.violation) {
      rt.matchEvents.push({
        type: 'turn',
        matchId: room.matchId,
        turnNumber: result.violation.turnNumber,
        timestamp: now,
        seatIndex,
        isBot: Boolean(currentPlayer.isBot),
        requiredLetter,
        outcome: 'pass',
        elapsedMs: responseTimeMs,
        timeToFirstKeystrokeMs: ttkMs,
        typingDurationMs: null,
        scoreBefore,
        scoreGapToLeader: scoreBefore - leaderScore,
        streakBefore: 0,
        strikesBefore: Math.max(0, currentPlayer.strikes - (room.settings.gameMode === 'strikes' ? 1 : 0)),
        isFinalRound: room.isFinalRound,
        burnedWordsBefore,
        burnedFamiliesBefore,
        remainingLegalStarts: supply.legal,
        remainingSpeakableStarts: supply.speakable,
        violationType: 'PASSED_TURN',
        submittedDictionaryWord: null,
        originalTurn: null,
        forgettingLagTurns: null
      });

      if (result.letterReset) {
        rt.matchEvents.push({
          type: 'letter_reset',
          matchId: room.matchId,
          turnNumber: result.violation.turnNumber,
          timestamp: now,
          fromLetter: result.letterReset.fromLetter,
          toLetter: result.letterReset.toLetter,
          missedCount: result.letterReset.missedCount
        });
      }
    }

    if (result.violation) {
      this.io.to(code).emit('game:violation', result.violation);
    }

    if (result.isGameOver) {
      this.finalizeAndBroadcastGameOver(code, room);
      return;
    }

    this.resetTurnDeadline(code, room);
    this.broadcastRoomUpdate(code);
  }

  public endMatch(socket: Socket<ClientToServerEvents, ServerToClientEvents>): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    const rt = this.getRuntime(code);
    if (!room || !rt || room.status !== 'playing') return;
    if (room.endMatchVote) return;

    const proposer = room.players.find((p) => p.id === seatId);
    if (!proposer || !proposer.isConnected || proposer.isBot) return;
    const isHost = room.hostId === seatId;

    if (!isHost) {
      if (proposer.isEliminated) return;
      if (!room.settings.allowPlayerEndVotes) {
        socket.emit('room:error', {
          message: 'Only the room host can end the match in this room.'
        });
        return;
      }
    }

    if (isHost && room.settings.hostCanForceEnd) {
      this.clearRoomVoteCooldowns(code);
      const outcome = handleMatchEndedManually(room, proposer.name);
      this.finalizeAndBroadcastGameOver(code, room, outcome.reason);
      return;
    }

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

    const cooldownKey = this.seatKey(code, proposer.id);
    const cooldownUntil = this.playerVoteCooldownUntil.get(cooldownKey) ?? 0;
    if (Date.now() < cooldownUntil) {
      const waitSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
      socket.emit('room:error', {
        message: `Please wait ${waitSec}s before calling another end-match vote.`
      });
      return;
    }

    // Bots are strictly excluded from human voting thresholds
    const eligible = getEligibleHumanVoters(room);
    if (eligible.length <= 1) {
      const outcome = handleMatchEndedManually(room, proposer.name);
      this.finalizeAndBroadcastGameOver(code, room, outcome.reason);
      return;
    }

    room.endVoteUsageByPlayer[proposer.id] = usedCount + 1;

    // Freeze both turn & match deadlines cleanly
    this.pauseClocks(code, room);

    const now = Date.now();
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
      startedAt: now,
      timeRemaining: END_MATCH_VOTE_DURATION_SEC
    };
    rt.voteDeadlineMs = now + END_MATCH_VOTE_DURATION_SEC * 1000;
    rt.lastEmittedVoteSec = END_MATCH_VOTE_DURATION_SEC;

    this.ensureTimerLoop(code);
    this.broadcastRoomUpdate(code);
  }

  public voteEndMatch(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    vote: VoteChoice
  ): void {
    const link = this.socketToParticipant.get(socket.id);
    if (!link || link.role !== 'player') return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing' || !room.endMatchVote) return;

    if (!room.endMatchVote.eligiblePlayerIds.includes(seatId)) return;
    room.endMatchVote.votes[seatId] = vote;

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
      this.clearRoomVoteCooldowns(code);
      const outcome = handleMatchEndedManually(room);
      this.finalizeAndBroadcastGameOver(code, room, outcome.reason);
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

    const rt = this.getRuntime(code);
    if (rt) {
      rt.voteDeadlineMs = null;
      rt.lastEmittedVoteSec = undefined;
    }

    // Resume turn & match clocks unless active player is disconnected in grace
    const activePlayer = room.players[room.currentTurnIndex];
    if (activePlayer?.isConnected) {
      this.resumeClocks(code, room);
    }

    if (proposerId) {
      this.playerVoteCooldownUntil.set(this.seatKey(code, proposerId), Date.now() + END_MATCH_VOTE_COOLDOWN_MS);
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
    const link = this.socketToParticipant.get(socket.id);
    if (!link) return;
    const { code, seatId } = link;
    const room = this.rooms.get(code);
    if (
      !room ||
      room.hostId !== seatId ||
      room.status === 'lobby' ||
      room.players.filter((p) => p.isConnected).length < 2
    ) {
      return;
    }

    this.clearRoomVoteCooldowns(code);
    this.beginMatchSession(code, room);
    this.broadcastRoomUpdate(code);
    this.ensureTimerLoop(code);
  }

  public getRoom(code: string): RoomState | undefined {
    return this.rooms.get(code);
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getMatchJsonl(matchId: string): string | null {
    const cached = this.recentMatchJsonl.get(matchId);
    if (cached) return cached;
    return this.telemetryStore?.getMatchJsonl(matchId) ?? null;
  }

  public close(): void {
    for (const code of this.rooms.keys()) this.destroyRoom(code);
    this.socketToParticipant.clear();
    this.seatToSocket.clear();
  }

  private pauseClocks(code: string, room: RoomState): void {
    const rt = this.getRuntime(code);
    if (!rt) return;
    const now = Date.now();
    if (rt.turnPausedElapsedMs === null) {
      rt.turnPausedElapsedMs = room.turnStartTime > 0 ? Math.max(0, now - room.turnStartTime) : 0;
    }
    if (rt.turnDeadlineMs !== null) {
      rt.turnPausedRemainingMs = Math.max(0, rt.turnDeadlineMs - now);
      rt.turnDeadlineMs = null;
    }
    if (rt.matchDeadlineMs !== null) {
      rt.matchPausedRemainingMs = Math.max(0, rt.matchDeadlineMs - now);
      rt.matchDeadlineMs = null;
    }
  }

  private resumeClocks(code: string, room: RoomState): void {
    const rt = this.getRuntime(code);
    if (!rt) return;
    const now = Date.now();
    if (rt.turnPausedElapsedMs !== null) {
      room.turnStartTime = now - rt.turnPausedElapsedMs;
      rt.turnPausedElapsedMs = null;
    }
    if (rt.turnPausedRemainingMs !== null) {
      rt.turnDeadlineMs = now + rt.turnPausedRemainingMs;
      rt.turnPausedRemainingMs = null;
    }
    this.resumeMatchClockOnly(code, room);
  }

  private resumeMatchClockOnly(code: string, room: RoomState): void {
    const rt = this.getRuntime(code);
    if (!rt) return;
    if (rt.matchPausedRemainingMs !== null && !room.isFinalRound) {
      rt.matchDeadlineMs = Date.now() + rt.matchPausedRemainingMs;
      rt.matchPausedRemainingMs = null;
    }
  }

  private resetTurnDeadline(code: string, room: RoomState): void {
    const rt = this.getRuntime(code);
    if (!rt) return;
    const now = Date.now();
    room.turnStartTime = now;
    room.timeRemaining = room.settings.turnTimeLimit;
    rt.turnFirstKeystrokeMs = null;
    rt.turnPausedElapsedMs = null;
    rt.turnPausedRemainingMs = null;
    rt.turnDeadlineMs = room.settings.turnTimeLimit > 0 ? now + room.settings.turnTimeLimit * 1000 : null;
    rt.lastEmittedTurnSec = room.settings.turnTimeLimit;
  }

  private finalizeAndBroadcastGameOver(code: string, room: RoomState, reasonOverride?: string): void {
    this.stopTimer(code);
    const rt = this.getRuntime(code);
    const reason = reasonOverride || room.gameOverReason || 'Match concluded.';
    room.gameOverReason = reason;

    if (rt && !rt.matchFinalized && room.matchId) {
      rt.matchFinalized = true;
      const winnerIdx = room.winner ? room.players.findIndex((p) => p.id === room.winner?.id) : -1;
      const acceptedCount = room.chain.filter((e) => !e.isImported).length;
      const ranked = rankPlayersForStandings(room.players);

      rt.matchEvents.push({
        type: 'match_end',
        matchId: room.matchId,
        endedAt: Date.now(),
        reason: anonymizeGameOverReason(reason),
        winnerSeatIndex: winnerIdx >= 0 ? winnerIdx : null,
        totalTurns: room.turnCount,
        totalAcceptedWords: acceptedCount,
        standings: ranked.map((p) => ({
          seatIndex: room.players.indexOf(p),
          isBot: Boolean(p.isBot),
          score: p.score,
          wordsPlayed: p.wordsPlayedCount,
          strikes: p.strikes,
          isEliminated: p.isEliminated,
          bestStreak: p.bestStreak || 0,
          avgResponseMs: p.wordsPlayedCount > 0 ? Math.round((p.totalResponseMs || 0) / p.wordsPlayedCount) : null
        }))
      });

      room.matchReport = buildMatchLetterReport(room.matchId, rt.matchEvents);
      const jsonl = serializeMatchLogToJsonl(rt.matchEvents);
      this.cacheRecentMatchJsonl(room.matchId, jsonl);

      if (room.settings.collectTelemetry !== false && this.telemetryStore?.isEnabled()) {
        this.telemetryStore.saveMatch(rt.matchEvents);
      }
    }

    this.io.to(code).emit('game:over', {
      winner: room.winner,
      reason,
      roomState: room
    });
    this.broadcastRoomUpdate(code);
  }

  private cacheRecentMatchJsonl(matchId: string, jsonl: string): void {
    this.recentMatchJsonl.set(matchId, jsonl);
    if (this.recentMatchJsonl.size > MAX_RECENT_LOGS) {
      const oldestKey = this.recentMatchJsonl.keys().next().value;
      if (oldestKey) this.recentMatchJsonl.delete(oldestKey);
    }
  }

  private ensureTimerLoop(code: string): void {
    if (this.roomTimers.has(code)) return;
    const room = this.rooms.get(code);
    if (!room || room.status !== 'playing') return;

    const hasTurnLimit = room.settings.turnTimeLimit > 0;
    const hasMatchLimit = room.settings.matchTimeLimit > 0;
    const hasActiveVote = Boolean(room.endMatchVote);
    if (!hasTurnLimit && !hasMatchLimit && !hasActiveVote) return;

    const timer = setInterval(() => {
      const currentRoom = this.rooms.get(code);
      const rt = this.getRuntime(code);
      if (!currentRoom || !rt || currentRoom.status !== 'playing') {
        this.stopTimer(code);
        return;
      }

      const now = Date.now();

      // Active end-match vote: turn & match clocks stay frozen; only vote deadline counts down
      if (currentRoom.endMatchVote && rt.voteDeadlineMs !== null) {
        const voteSec = Math.max(0, Math.ceil((rt.voteDeadlineMs - now) / 1000));
        if (voteSec !== rt.lastEmittedVoteSec) {
          rt.lastEmittedVoteSec = voteSec;
          currentRoom.endMatchVote.timeRemaining = voteSec;
          this.io.to(code).emit('game:tick', {
            timeRemaining: currentRoom.timeRemaining,
            matchTimeRemaining: currentRoom.matchTimeRemaining,
            voteTimeRemaining: voteSec
          });
        }
        if (now >= rt.voteDeadlineMs) {
          this.resumeAfterFailedVote(code, currentRoom, 'End-match vote timed out — match resumed.');
        }
        return;
      }

      const turnLimited = currentRoom.settings.turnTimeLimit > 0;
      const matchLimited = currentRoom.settings.matchTimeLimit > 0;
      const activePlayer = currentRoom.players[currentRoom.currentTurnIndex];

      let nextMatchSec = currentRoom.matchTimeRemaining;
      let matchExpired = false;
      if (matchLimited && !currentRoom.isFinalRound && rt.matchDeadlineMs !== null) {
        nextMatchSec = Math.max(0, Math.ceil((rt.matchDeadlineMs - now) / 1000));
        matchExpired = now >= rt.matchDeadlineMs;
      }

      let nextTurnSec = currentRoom.timeRemaining;
      let turnExpired = false;
      if (turnLimited && activePlayer?.isConnected && rt.turnDeadlineMs !== null) {
        nextTurnSec = Math.max(0, Math.ceil((rt.turnDeadlineMs - now) / 1000));
        turnExpired = now >= rt.turnDeadlineMs;
      }

      if (nextTurnSec !== rt.lastEmittedTurnSec || nextMatchSec !== rt.lastEmittedMatchSec) {
        rt.lastEmittedTurnSec = nextTurnSec;
        rt.lastEmittedMatchSec = nextMatchSec;
        currentRoom.timeRemaining = nextTurnSec;
        currentRoom.matchTimeRemaining = nextMatchSec;
        this.io.to(code).emit('game:tick', {
          timeRemaining: nextTurnSec,
          matchTimeRemaining: nextMatchSec
        });
      }

      // Match clock hit 0 -> enter Final Round so everyone gets equal turns
      if (matchLimited && !currentRoom.isFinalRound && matchExpired) {
        rt.matchDeadlineMs = null;
        const finalCheck = handleMatchClockReachedZero(currentRoom);
        if (finalCheck.isGameOver) {
          this.finalizeAndBroadcastGameOver(code, currentRoom, finalCheck.reason || "Time's up!");
          return;
        }
        if (finalCheck.startedFinalRound) {
          this.broadcastRoomUpdate(code);
        }
      }

      // Exact turn deadline reached -> handle timeout
      if (turnLimited && activePlayer?.isConnected && turnExpired) {
        const seatIndex = currentRoom.currentTurnIndex;
        const requiredLetter = currentRoom.currentLetter.toLowerCase();
        const scoreBefore = activePlayer.score;
        const leaderScore = currentRoom.players.reduce((m, p) => Math.max(m, p.score), 0);
        const streakBefore = activePlayer.streak;
        const strikesBefore = activePlayer.strikes;
        const isFinalRound = currentRoom.isFinalRound;
        const burnedWordsBefore = Object.keys(currentRoom.burnedWords).length;
        const burnedFamiliesBefore = Object.keys(currentRoom.burnedFamilyKeys || {}).length;
        const supply = countRemainingStarts(
          requiredLetter,
          currentRoom.settings.minWordLength,
          currentRoom.burnedWords,
          currentRoom.burnedFamilyKeys
        );
        const ttkMs = rt.turnFirstKeystrokeMs;
        const elapsedMs = currentRoom.settings.turnTimeLimit * 1000;

        const result = handleTimeout(currentRoom, { now: () => now, random: rt.rng });

        if (currentRoom.matchId && 'violation' in result && result.violation) {
          rt.matchEvents.push({
            type: 'turn',
            matchId: currentRoom.matchId,
            turnNumber: result.violation.turnNumber,
            timestamp: now,
            seatIndex,
            isBot: Boolean(activePlayer.isBot),
            requiredLetter,
            outcome: 'timeout',
            elapsedMs,
            timeToFirstKeystrokeMs: ttkMs,
            typingDurationMs: null,
            scoreBefore,
            scoreGapToLeader: scoreBefore - leaderScore,
            streakBefore,
            strikesBefore,
            isFinalRound,
            burnedWordsBefore,
            burnedFamiliesBefore,
            remainingLegalStarts: supply.legal,
            remainingSpeakableStarts: supply.speakable,
            violationType: 'TIMEOUT',
            submittedDictionaryWord: null,
            originalTurn: null,
            forgettingLagTurns: null
          });

          if (result.letterReset) {
            rt.matchEvents.push({
              type: 'letter_reset',
              matchId: currentRoom.matchId,
              turnNumber: result.violation.turnNumber,
              timestamp: now,
              fromLetter: result.letterReset.fromLetter,
              toLetter: result.letterReset.toLetter,
              missedCount: result.letterReset.missedCount
            });
          }
        }

        if ('violation' in result && result.violation) {
          this.io.to(code).emit('game:violation', result.violation);
        }

        if ('isGameOver' in result && result.isGameOver) {
          this.finalizeAndBroadcastGameOver(
            code,
            currentRoom,
            currentRoom.gameOverReason || 'Turn time limit expired!'
          );
          return;
        }

        this.resetTurnDeadline(code, currentRoom);
        this.broadcastRoomUpdate(code);
      }
    }, TICK_POLL_INTERVAL_MS);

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
    const prefix = `${code}:`;
    for (const [key, timer] of this.graceTimers.entries()) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.graceTimers.delete(key);
      }
    }
    for (const key of this.seatToSocket.keys()) {
      if (key.startsWith(prefix)) this.seatToSocket.delete(key);
    }
    for (const key of this.reactionCooldownUntil.keys()) {
      if (key.startsWith(prefix)) this.reactionCooldownUntil.delete(key);
    }
    this.clearRoomVoteCooldowns(code);
    this.roomTokens.delete(code);
    this.runtimes.delete(code);
    this.rooms.delete(code);
  }

  private broadcastRoomUpdate(code: string): void {
    const room = this.rooms.get(code);
    if (room) {
      this.io.to(code).emit('room:updated', room);
    }
  }
}
