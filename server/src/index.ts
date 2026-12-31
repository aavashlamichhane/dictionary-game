import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  RULES_VERSION,
  ClientToServerEvents,
  ServerToClientEvents
} from '@dict-game/shared';
import { RoomManager } from './roomManager.js';
import {
  verifyWordSync,
  getDictionarySize,
  getLexiconVersion,
  getLetterSupplySummary,
  isWordNetReady
} from './dictionary.js';
import { TelemetryStore } from './telemetryStore.js';
import {
  object,
  text,
  settings as validateSettings,
  profile,
  partialProfile,
  importedGame,
  telemetryEventsPayload
} from './validation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '512kb' }));

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  maxHttpBufferSize: 256 * 1024,
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const telemetryStore = new TelemetryStore();
const roomManager = new RoomManager(io, { telemetryStore });

// REST API
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: Date.now(),
    dictionarySize: getDictionarySize(),
    lexiconVersion: getLexiconVersion(),
    rulesVersion: RULES_VERSION,
    wordnetReady: isWordNetReady(),
    telemetryEnabled: telemetryStore.isEnabled(),
    storedMatches: telemetryStore.getStoredMatchCount(),
    activeRooms: roomManager.getRoomCount()
  });
});

app.get('/api/rooms/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const room = roomManager.getRoom(code);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  res.json({
    code: room.code,
    status: room.status,
    playerCount: room.players.length,
    hostName: room.players.find((p) => p.isHost)?.name
  });
});

app.get('/api/word/:word', (req, res) => {
  const word = req.params.word;
  const minLenParam = Number(req.query.minLength);
  const minLength = Number.isInteger(minLenParam) && minLenParam >= 1 && minLenParam <= 12 ? minLenParam : 3;
  if (word.length > 80 || !/^[a-z]+$/i.test(word)) {
    res.status(400).json({ error: 'Invalid word' });
    return;
  }
  res.json(verifyWordSync(word, minLength));
});

// Download anonymized match event log (.jsonl) for a completed match
app.get('/api/matches/:matchId/jsonl', (req, res) => {
  const matchId = req.params.matchId;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(matchId)) {
    res.status(400).json({ error: 'Invalid match ID' });
    return;
  }
  const jsonl = roomManager.getMatchJsonl(matchId);
  if (!jsonl) {
    res.status(404).json({ error: 'Match log not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="wordchain-log-${matchId.slice(0, 8)}.jsonl"`);
  res.send(jsonl);
});

// Opt-in anonymized Pass & Play match telemetry persistence
app.post('/api/telemetry/match', (req, res) => {
  if (!telemetryStore.isEnabled()) {
    res.status(200).json({ saved: false, reason: 'Telemetry storage disabled' });
    return;
  }
  try {
    const events = telemetryEventsPayload(req.body);
    const saved = telemetryStore.saveMatch(events);
    res.status(saved ? 201 : 500).json({ saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid telemetry payload' });
  }
});

// Aggregate anonymous real-world turn stats & lexicon letter supply
app.get('/api/analytics/summary', (req, res) => {
  const minLenParam = Number(req.query.minLength);
  const minLength = Number.isInteger(minLenParam) && minLenParam >= 2 && minLenParam <= 12 ? minLenParam : 3;
  res.json({
    lexiconVersion: getLexiconVersion(),
    rulesVersion: RULES_VERSION,
    minLength,
    telemetry: telemetryStore.getAggregateSummary(),
    letterSupply: getLetterSupplySummary(minLength)
  });
});

// Production client serving
const clientDistPath = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDistPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
    if (err) next();
  });
});

// Socket.io connections
io.on('connection', (socket) => {
  console.log(`⚡ Client connected: ${socket.id}`);
  const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Invalid request');
  const respond = (callback: unknown, response: any) => {
    if (typeof callback === 'function') callback(response);
    else if (!response.success) socket.emit('room:error', { message: response.error });
  };

  socket.on('room:create', (payload, callback) => {
    try {
      const input = object(payload);
      const { room, player, reconnectToken } = roomManager.createRoom(socket, {
        ...profile(input),
        settings: validateSettings(input.settings),
        importedGame: input.importedGame === undefined ? undefined : importedGame(input.importedGame)
      });
      socket.emit('room:joined', { player, roomState: room, reconnectToken });
      respond(callback, { success: true, roomCode: room.code, reconnectToken });
    } catch (err: any) {
      respond(callback, { success: false, error: err?.message || 'Failed to create room' });
    }
  });

  socket.on('room:join', (payload, callback) => {
    try {
      const input = object(payload);
      const result = roomManager.joinRoom(socket, {
        ...profile(input),
        roomCode: text(input.roomCode, 'Room code', 9),
        asSpectator: input.asSpectator === true
      });
      if (result.success && result.room) {
        if (result.isSpectator && result.spectator) {
          socket.emit('room:joined', {
            player: null,
            spectator: result.spectator,
            isSpectator: true,
            roomState: result.room
          });
          respond(callback, { success: true, isSpectator: true });
        } else if (result.player) {
          socket.emit('room:joined', {
            player: result.player,
            isSpectator: false,
            roomState: result.room,
            reconnectToken: result.reconnectToken
          });
          respond(callback, { success: true, isSpectator: false, reconnectToken: result.reconnectToken });
        } else {
          respond(callback, { success: false, error: 'Failed to join room' });
        }
      } else {
        respond(callback, { success: false, error: result.error || 'Failed to join room' });
      }
    } catch (err: any) {
      respond(callback, { success: false, error: err?.message || 'Failed to join room' });
    }
  });

  socket.on('room:rejoin', (payload, callback) => {
    try {
      const input = object(payload);
      const result = roomManager.rejoinRoom(socket, {
        roomCode: text(input.roomCode, 'Room code', 9),
        playerName: text(input.playerName, 'Player name', 40),
        reconnectToken: text(input.reconnectToken, 'Reconnect token', 128)
      });
      if (result.success && result.room && result.player) {
        socket.emit('room:joined', {
          player: result.player,
          roomState: result.room,
          reconnectToken: result.reconnectToken
        });
        respond(callback, { success: true, reconnectToken: result.reconnectToken });
      } else {
        respond(callback, { success: false, error: result.error || 'Failed to rejoin room' });
      }
    } catch (err: any) {
      respond(callback, { success: false, error: err?.message || 'Failed to rejoin room' });
    }
  });

  socket.on('room:update_settings', (settings) => {
    try {
      roomManager.updateSettings(socket, validateSettings(settings));
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('room:update_profile', (updates) => {
    try {
      roomManager.updateProfile(socket, partialProfile(updates));
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('room:toggle_ready', () => {
    roomManager.toggleReady(socket);
  });

  socket.on('room:start_game', () => {
    roomManager.startGame(socket);
  });

  socket.on('room:kick_player', (payload) => {
    try {
      const targetPlayerId = text(object(payload).targetPlayerId, 'Player ID', 100);
      roomManager.kickPlayer(socket, targetPlayerId);
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('room:transfer_host', (payload) => {
    try {
      const targetPlayerId = text(object(payload).targetPlayerId, 'Player ID', 100);
      roomManager.transferHost(socket, targetPlayerId);
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('room:join_as_player', () => {
    roomManager.joinAsPlayer(socket);
  });

  socket.on('room:become_spectator', () => {
    roomManager.becomeSpectator(socket);
  });

  socket.on('room:import_game', (payload, callback) => {
    try {
      const result = roomManager.importGame(socket, importedGame(object(payload).gameData));
      respond(callback, result);
    } catch (err: any) {
      respond(callback, { success: false, error: err?.message || 'Failed to import game' });
    }
  });

  socket.on('room:clear_imported_game', () => {
    roomManager.clearImportedGame(socket);
  });

  socket.on('game:submit_word', (payload) => {
    try {
      const word = text(object(payload).word, 'Word', 80);
      roomManager.submitWord(socket, word);
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('game:typing_start', () => {
    roomManager.markTypingStart(socket);
  });

  socket.on('game:pass_turn', () => {
    roomManager.passTurn(socket);
  });

  socket.on('game:react', (payload) => {
    try {
      const emoji = text(object(payload).emoji, 'Reaction', 16);
      roomManager.sendReaction(socket, emoji);
    } catch {
      // Ignore invalid reaction payloads
    }
  });

  socket.on('game:end_match', () => {
    roomManager.endMatch(socket);
  });

  socket.on('game:vote_end_match', (payload) => {
    try {
      const vote = object(payload).vote;
      if (vote !== 'yes' && vote !== 'no') throw new Error('Invalid vote');
      roomManager.voteEndMatch(socket, vote);
    } catch (err) {
      socket.emit('room:error', { message: errorMessage(err) });
    }
  });

  socket.on('game:restart', () => {
    roomManager.restartGame(socket);
  });

  socket.on('room:leave', () => {
    roomManager.leaveRoom(socket, { allowGrace: false });
  });

  socket.on('disconnect', () => {
    console.log(`🔌 Client disconnected: ${socket.id}`);
    roomManager.leaveRoom(socket, { allowGrace: true });
  });
});

const PORT = Number(process.env.PORT) || 3001;
const server = httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 WordChain Server listening on http://0.0.0.0:${PORT}`);
});

const shutdown = (signal: string) => {
  console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);
  roomManager.close();
  telemetryStore.close();
  io.close();
  server.close(() => {
    console.log('Server stopped');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('Forcefully stopping server');
    process.exit(1);
  }, 5000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
