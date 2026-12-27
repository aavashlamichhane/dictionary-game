import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { importedGame, settings } from '../server/dist/validation.js';
import { createInitialRoom, processWordSubmission, getNextPlayerIndex } from '../server/dist/gameEngine.js';
import { calculateWordScore } from '../shared/dist/index.js';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const { io } = require('socket.io-client');
const root = new URL('../', import.meta.url);
let child, base, log = '';
const sockets = [];
const player = (id) => ({
  id,
  name: id,
  color: '#105666',
  avatar: '🦊',
  isHost: false,
  isReady: true,
  isConnected: true,
  strikes: 0,
  isEliminated: false,
  score: 0,
  wordsPlayedCount: 0,
  streak: 0,
  bestStreak: 0,
  totalResponseMs: 0
});

before(async () => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  base = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (data) => (log += data));
  child.stderr.on('data', (data) => (log += data));
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(base + '/api/health');
      if (res.ok) {
        const body = await res.json();
        if (body.wordnetReady) return;
      }
    } catch {}
    if (child.exitCode !== null) throw new Error(log);
    await delay(100);
  }
  throw new Error('Server did not start: ' + log);
});

after(async () => {
  sockets.forEach((socket) => socket.disconnect());
  if (child && child.exitCode === null) {
    const done = once(child, 'exit');
    child.kill('SIGTERM');
    await done;
  }
});

async function connect() {
  const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

const ack = (socket, event, payload) =>
  new Promise((resolve, reject) =>
    socket.timeout(2000).emit(event, payload, (err, value) => (err ? reject(err) : resolve(value)))
  );
const profile = (name) => ({ playerName: name, avatar: '🦊', color: '#105666' });

test('production serves frontend and expanded dictionary; unknown API stays 404', async () => {
  assert.match(await (await fetch(base + '/')).text(), /WordChain/);
  const apple = await (await fetch(base + '/api/word/apple')).json();
  assert.equal(apple.isValid, true);
  const apples = await (await fetch(base + '/api/word/apples')).json();
  assert.equal(apples.isValid, true);
  assert.ok(apples.definition, 'Plural lookup should inherit singular WordNet definition');
  for (const modern of ['selfie', 'emoji', 'wifi']) {
    const res = await (await fetch(base + '/api/word/' + modern)).json();
    assert.equal(res.isValid, true, `${modern} should be accepted in expanded dictionary`);
  }
  assert.equal((await fetch(base + '/api/word/' + 'a'.repeat(81))).status, 400);
  assert.equal((await fetch(base + '/api/unknown')).status, 404);
});

test('malformed events without acknowledgements do not terminate the server', async () => {
  const socket = await connect();
  socket.emit('room:create', null);
  socket.emit('room:join', {});
  socket.emit('room:import_game', null);
  socket.emit('game:submit_word', { word: 42 });
  socket.emit('room:update_settings', { gameMode: {} });
  await delay(100);
  assert.equal((await fetch(base + '/api/health')).status, 200);
  assert.equal(
    (await ack(socket, 'room:create', { ...profile('Host'), settings: { turnTimeLimit: -1 } })).success,
    false
  );
  socket.disconnect();
});

test('settings and imported match schemas reject malformed fields', () => {
  assert.throws(() => settings({ turnTimeLimit: Infinity }));
  assert.throws(() => settings({ matchTimeLimit: -5 }));
  assert.throws(() => settings({ matchTimeLimit: 99999 }));
  assert.deepEqual(settings({ matchTimeLimit: 300 }), { matchTimeLimit: 300 });
  assert.throws(() => importedGame({ version: '2.0', chain: [], burnedWords: {}, burnedVerbRoots: {} }));
  assert.throws(() =>
    importedGame({ version: '1.0', chain: [], burnedWords: { apple: null }, burnedVerbRoots: {}, exportedAt: Date.now() })
  );
  assert.deepEqual(settings({ gameMode: 'casual', turnTimeLimit: 0, unknown: 'ignored' }), {
    gameMode: 'casual',
    turnTimeLimit: 0
  });
  assert.equal(
    importedGame({ version: '1.0', chain: [], burnedWords: {}, burnedVerbRoots: {}, exportedAt: Date.now() }).version,
    '1.0'
  );
});

test('word validation does not treat inherited object names as played words', async () => {
  const host = player('Host');
  const room = createInitialRoom('WORD-TEST', host, { turnTimeLimit: 0 });
  room.players.push(player('Guest'));
  room.status = 'playing';
  room.currentLetter = 'c';
  const result = await processWordSubmission(room, host, 'constructor');
  assert.notEqual(result.violation?.type, 'DUPLICATE_WORD');
  room.players.push(player('Third'));
  room.players[1].isEliminated = true;
  assert.equal(getNextPlayerIndex(room, 0), 2);
});

test('singular, plural, irregular, verb, and comparative word families are burned bidirectionally', async () => {
  const setup = (letter) => {
    const p1 = player('P1');
    const p2 = player('P2');
    const room = createInitialRoom('WORD-INF', p1, { turnTimeLimit: 0, gameMode: 'casual' });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = letter;
    return { room, p1, p2 };
  };

  // apple -> apples
  {
    const { room, p1, p2 } = setup('a');
    assert.equal((await processWordSubmission(room, p1, 'apple')).accepted, true);
    room.currentLetter = 'a';
    const res = await processWordSubmission(room, p2, 'apples');
    assert.equal(res.accepted, false);
    assert.equal(res.violation?.type, 'WORD_FORM_BURNED');
  }

  // apples -> apple
  {
    const { room, p1, p2 } = setup('a');
    assert.equal((await processWordSubmission(room, p1, 'apples')).accepted, true);
    room.currentLetter = 'a';
    const res = await processWordSubmission(room, p2, 'apple');
    assert.equal(res.accepted, false);
    assert.equal(res.violation?.type, 'WORD_FORM_BURNED');
  }

  // irregular plurals: child -> children, mouse -> mice, leaf -> leaves, cactus -> cacti
  for (const [first, second] of [
    ['child', 'children'],
    ['mouse', 'mice'],
    ['leaf', 'leaves'],
    ['cactus', 'cacti'],
    ['box', 'boxes']
  ]) {
    const { room, p1, p2 } = setup(first[0]);
    assert.equal((await processWordSubmission(room, p1, first)).accepted, true, `${first} should be accepted`);
    room.currentLetter = second[0];
    const res = await processWordSubmission(room, p2, second);
    assert.equal(res.accepted, false, `${second} should be rejected after ${first}`);
    assert.ok(
      res.violation?.type === 'WORD_FORM_BURNED' || res.violation?.type === 'VERB_FORM_BURNED',
      `Expected form violation for ${first}/${second}, got ${res.violation?.type}`
    );
  }

  // verb edge cases: bake -> baked -> baking, stop -> stopped -> stopping
  for (const [first, second] of [
    ['bake', 'baked'],
    ['baked', 'bake'],
    ['bake', 'baking'],
    ['stop', 'stopped'],
    ['stop', 'stopping']
  ]) {
    const { room, p1, p2 } = setup(first[0]);
    assert.equal((await processWordSubmission(room, p1, first)).accepted, true, `${first} should be accepted`);
    room.currentLetter = second[0];
    const res = await processWordSubmission(room, p2, second);
    assert.equal(res.accepted, false, `${second} should be rejected after ${first}`);
    assert.equal(res.violation?.type, 'VERB_FORM_BURNED');
  }

  // comparatives/superlatives: fast -> faster, fastest
  {
    const { room, p1, p2 } = setup('f');
    assert.equal((await processWordSubmission(room, p1, 'fast')).accepted, true);
    room.currentLetter = 'f';
    assert.equal((await processWordSubmission(room, p2, 'faster')).accepted, false);
    room.currentLetter = 'f';
    assert.equal((await processWordSubmission(room, p1, 'fastest')).accepted, false);
  }
});

test('false-positive guards allow unrelated words like news/new, butter/butt, morning/morn', async () => {
  for (const [first, second] of [
    ['news', 'new'],
    ['butter', 'butt'],
    ['morning', 'morn']
  ]) {
    const p1 = player('P1');
    const p2 = player('P2');
    const room = createInitialRoom('WORD-GUARD', p1, { turnTimeLimit: 0, gameMode: 'casual' });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = first[0];
    assert.equal((await processWordSubmission(room, p1, first)).accepted, true);
    room.currentLetter = second[0];
    assert.equal(
      (await processWordSubmission(room, p2, second)).accepted,
      true,
      `${second} must remain valid after ${first}`
    );
  }
});

test('rooms support up to 16 players and reject the 17th', async () => {
  const host = await connect();
  const joined = once(host, 'room:joined');
  const { roomCode } = await ack(host, 'room:create', profile('Host'));
  await joined;

  const guests = [];
  for (let i = 2; i <= 16; i++) {
    const g = await connect();
    guests.push(g);
    const res = await ack(g, 'room:join', { ...profile(`Player${i}`), roomCode });
    assert.equal(res.success, true, `Player ${i} should be allowed to join`);
  }

  const extra = await connect();
  const rejected = await ack(extra, 'room:join', { ...profile('Player17'), roomCode });
  assert.equal(rejected.success, false);

  host.disconnect();
  guests.forEach((g) => g.disconnect());
  extra.disconnect();
  await delay(100);
});

test('overlapping submissions only consume one turn; connected identities cannot be hijacked; reconnect token restores seat', async () => {
  const host = await connect();
  const guest = await connect();
  const attacker = await connect();

  const joined = once(host, 'room:joined');
  const { roomCode } = await ack(host, 'room:create', {
    ...profile('Alice'),
    settings: { turnTimeLimit: 0 },
    importedGame: {
      version: '1.0',
      exportedAt: Date.now(),
      chain: [],
      burnedWords: {},
      burnedVerbRoots: {},
      lastLetter: 'a'
    }
  });
  await joined;

  const guestJoin = await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
  assert.equal(guestJoin.success, true);
  assert.ok(guestJoin.reconnectToken);

  guest.emit('room:toggle_ready');
  await delay(50);

  const started = once(host, 'room:updated');
  host.emit('room:start_game');
  const [room] = await started;
  assert.equal(room.status, 'playing');

  // Connected identity cannot be hijacked: late joiner becomes a spectator, Alice's seat is untouched
  const attackerJoin = await ack(attacker, 'room:join', { ...profile('Alice'), roomCode });
  assert.equal(attackerJoin.success, true);
  assert.equal(attackerJoin.isSpectator, true);
  // Spectator cannot submit words on Alice's turn
  attacker.emit('game:submit_word', { word: 'apple' });
  await delay(80);

  // Overlapping submissions only consume one turn
  host.emit('game:submit_word', { word: 'apple' });
  host.emit('game:submit_word', { word: 'apple' });
  await delay(250);

  // Guest drops unexpectedly -> enters reconnect grace period instead of instant elimination
  const afterDropPromise = once(host, 'room:updated');
  guest.disconnect();
  const [afterDrop] = await afterDropPromise;
  const bobAfterDrop = afterDrop.players.find((p) => p.name === 'Bob');
  assert.equal(bobAfterDrop.isConnected, false);
  assert.equal(bobAfterDrop.isEliminated, false);

  // Guest reconnects with reconnectToken -> seat restored!
  const guestReconnect = await connect();
  const rejoinRes = await ack(guestReconnect, 'room:rejoin', {
    roomCode,
    playerName: 'Bob',
    reconnectToken: guestJoin.reconnectToken
  });
  assert.equal(rejoinRes.success, true);

  let snapshot;
  host.once('room:updated', (state) => (snapshot = state));
  guestReconnect.emit('room:leave');
  await delay(100);
  assert.equal(snapshot.turnCount, 1);

  host.disconnect();
  guestReconnect.disconnect();
  attacker.disconnect();
  await delay(100);
  assert.equal((await fetch(base + '/api/rooms/' + roomCode)).status, 404);
});

test('fair scoring prevents stalling for long words and rewards speed, difficulty, and streaks', () => {
  // Fast 6-letter word beats stalling 13.5s on a 15s clock for a 12-letter word
  const fastMedium = calculateWordScore({
    word: 'planet',
    startLetter: 'p',
    responseTimeMs: 2400,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  const stalledLong = calculateWordScore({
    word: 'architecture',
    startLetter: 'a',
    responseTimeMs: 13800,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  assert.equal(fastMedium.speedTier, 'blitz');
  assert.equal(stalledLong.speedTier, 'slow');
  assert.ok(stalledLong.stallPenalty < 0, 'Stalling must incur a stall penalty');
  assert.ok(
    fastMedium.total > stalledLong.total,
    `Fast 6-letter (${fastMedium.total}) should beat stalled 12-letter (${stalledLong.total})`
  );

  // Fast 3-letter spam still scores less than a fast 6-letter word
  const fastShort = calculateWordScore({
    word: 'cat',
    startLetter: 'c',
    responseTimeMs: 1500,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  assert.ok(fastMedium.total > fastShort.total);

  // Hard start rescue + rare letter + trap ending + streak bonuses all stack transparently
  const clutchPlay = calculateWordScore({
    word: 'quartz',
    startLetter: 'q',
    responseTimeMs: 3000,
    turnTimeLimit: 15,
    nextStreak: 4
  });
  assert.equal(clutchPlay.hardStartBonus, 15);
  assert.equal(clutchPlay.trapEndingBonus, 12);
  assert.equal(clutchPlay.streakBonus, 15);
  assert.ok(clutchPlay.rareLetterBonus >= 6);
});

test('total match time limit triggers equal-rounds Final Round so every player finishes the round', async () => {
  const host = await connect();
  const guest = await connect();

  const joined = once(host, 'room:joined');
  const { roomCode } = await ack(host, 'room:create', {
    ...profile('Alice'),
    settings: { turnTimeLimit: 0, matchTimeLimit: 1, gameMode: 'casual' },
    importedGame: {
      version: '1.0',
      exportedAt: Date.now(),
      chain: [],
      burnedWords: {},
      burnedVerbRoots: {},
      lastLetter: 'a'
    }
  });
  await joined;

  await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
  guest.emit('room:toggle_ready');
  await delay(50);

  let latestRoom = null;
  host.on('room:updated', (state) => {
    latestRoom = state;
  });

  host.emit('room:start_game');

  // Wait for the 1s match clock to hit 0 while it's still Alice's (Player 1's) turn
  await delay(1250);
  assert.equal(latestRoom.status, 'playing', 'Game must not end mid-round before everyone plays');
  assert.equal(latestRoom.isFinalRound, true, 'Must enter Final Round when match clock hits 0');
  assert.equal(latestRoom.finalRoundRemainingIds.length, 2, 'Both Alice and Bob must get their turn in the final round');

  // Alice finishes her final-round turn -> Bob still gets his turn!
  const accepted1 = once(host, 'game:word_accepted');
  host.emit('game:submit_word', { word: 'apple' });
  await accepted1;
  await delay(50);
  assert.equal(latestRoom.status, 'playing', 'Bob must still get his turn after Alice plays');
  assert.equal(latestRoom.finalRoundRemainingIds.length, 1);

  // Bob plays his equal final-round turn -> match immediately concludes!
  const gameOverPromise = once(host, 'game:over');
  guest.emit('game:submit_word', { word: 'elephant' });

  const [gameOver] = await gameOverPromise;
  assert.equal(gameOver.roomState.status, 'game_over');
  assert.equal(gameOver.roomState.matchTimeRemaining, 0);
  assert.equal(gameOver.roomState.players[0].wordsPlayedCount, 1);
  assert.equal(gameOver.roomState.players[1].wordsPlayedCount, 1);
  assert.ok(gameOver.winner?.score > 0);

  host.disconnect();
  guest.disconnect();
  await delay(100);
});

test('end-match vote requires both in 2p (with timer pause & clean resume) and majority in 3p', async () => {
  // 1) 2-player match: requires both to agree; timers pause during vote and resume on decline
  {
    const host = await connect();
    const guest = await connect();

    const joined = once(host, 'room:joined');
    const { roomCode } = await ack(host, 'room:create', {
      ...profile('Alice'),
      settings: { turnTimeLimit: 20, matchTimeLimit: 60, gameMode: 'casual' }
    });
    await joined;

    await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
    guest.emit('room:toggle_ready');
    await delay(50);

    let latest = null;
    let lastTick = null;
    host.on('room:updated', (s) => (latest = s));
    host.on('game:tick', (t) => (lastTick = t));

    host.emit('room:start_game');
    await delay(150);

    // Propose ending the match
    host.emit('game:end_match');
    await delay(100);
    assert.ok(latest.endMatchVote, 'End-match vote should be active');
    assert.equal(latest.endMatchVote.requiredVotes, 2, '2-player match must require both players');
    const pausedTurnTime = latest.timeRemaining;
    const pausedMatchTime = latest.matchTimeRemaining;

    // Wait 1.2s and verify turn & match timers stay completely frozen while vote ticks
    await delay(1200);
    assert.ok(typeof lastTick?.voteTimeRemaining === 'number', 'Vote timer should tick during active vote');
    assert.equal(lastTick.timeRemaining, pausedTurnTime, 'Turn timer must stay paused during vote');
    assert.equal(lastTick.matchTimeRemaining, pausedMatchTime, 'Match timer must stay paused during vote');

    // Bob votes 'no' -> vote immediately fails and match resumes cleanly
    guest.emit('game:vote_end_match', { vote: 'no' });
    await delay(100);
    assert.equal(latest.endMatchVote, null, 'Declined vote should clear endMatchVote');
    assert.ok(latest.voteNotice, 'Declined vote should set a resume notice');
    assert.equal(latest.status, 'playing');

    // Timers resume ticking after failed vote
    await delay(1200);
    assert.equal(lastTick.voteTimeRemaining, undefined);
    assert.ok(lastTick.matchTimeRemaining < pausedMatchTime, 'Match timer must resume ticking after vote fails');
    assert.ok(lastTick.timeRemaining < pausedTurnTime, 'Turn timer must resume ticking after vote fails');

    host.disconnect();
    guest.disconnect();
    await delay(100);
  }

  // 2) 3-player match: passes immediately when 2 of 3 (majority) agree
  {
    const p1 = await connect();
    const p2 = await connect();
    const p3 = await connect();

    const joined = once(p1, 'room:joined');
    const { roomCode } = await ack(p1, 'room:create', {
      ...profile('Alice'),
      settings: { turnTimeLimit: 0, matchTimeLimit: 0, gameMode: 'casual' }
    });
    await joined;

    await ack(p2, 'room:join', { ...profile('Bob'), roomCode });
    await ack(p3, 'room:join', { ...profile('Charlie'), roomCode });
    p2.emit('room:toggle_ready');
    p3.emit('room:toggle_ready');
    await delay(50);

    let latest = null;
    p1.on('room:updated', (s) => (latest = s));

    p1.emit('room:start_game');
    await delay(100);

    p1.emit('game:end_match');
    await delay(100);
    assert.equal(latest.endMatchVote?.requiredVotes, 2, '3-player match needs 2 of 3 majority');

    const overPromise = once(p1, 'game:over');
    p2.emit('game:vote_end_match', { vote: 'yes' });
    const [over] = await overPromise;
    assert.equal(over.roomState.status, 'game_over');

    p1.disconnect();
    p2.disconnect();
    p3.disconnect();
    await delay(100);
  }
});

test('end-match room settings enforce per-user 1/game limit, unanimous mode, allowPlayerEndVotes, and hostCanForceEnd', async () => {
  // 1) Non-host 1/game limit & unanimous 3/3 threshold
  {
    const host = await connect();
    const p2 = await connect();
    const p3 = await connect();

    const joined = once(host, 'room:joined');
    const { roomCode } = await ack(host, 'room:create', {
      ...profile('Host'),
      settings: {
        turnTimeLimit: 0,
        matchTimeLimit: 0,
        gameMode: 'casual',
        endVoteMajority: 'unanimous',
        allowPlayerEndVotes: true,
        playerEndVoteLimit: 1,
        hostCanForceEnd: false
      }
    });
    await joined;
    await ack(p2, 'room:join', { ...profile('Bob'), roomCode });
    await ack(p3, 'room:join', { ...profile('Charlie'), roomCode });
    p2.emit('room:toggle_ready');
    p3.emit('room:toggle_ready');
    await delay(50);

    let latest = null;
    host.on('room:updated', (s) => (latest = s));
    host.emit('room:start_game');
    await delay(100);

    // Bob calls his 1 allowed vote -> requires all 3 in unanimous mode
    p2.emit('game:end_match');
    await delay(100);
    assert.equal(latest.endMatchVote?.requiredVotes, 3, 'Unanimous 3p match must require 3 votes');

    // Host votes 'no' -> immediately fails
    host.emit('game:vote_end_match', { vote: 'no' });
    await delay(100);
    assert.equal(latest.endMatchVote, null);

    // Bob tries to call a 2nd vote -> blocked by 1-per-game limit!
    const errPromise = once(p2, 'room:error');
    p2.emit('game:end_match');
    const [err] = await errPromise;
    assert.match(err.message, /once per game/i);
    assert.equal(latest.endMatchVote, null);

    host.disconnect();
    p2.disconnect();
    p3.disconnect();
    await delay(100);
  }

  // 2) allowPlayerEndVotes: false blocks non-host, while hostCanForceEnd: true ends immediately
  {
    const host = await connect();
    const guest = await connect();

    const joined = once(host, 'room:joined');
    const { roomCode } = await ack(host, 'room:create', {
      ...profile('Host'),
      settings: {
        turnTimeLimit: 0,
        matchTimeLimit: 0,
        gameMode: 'casual',
        allowPlayerEndVotes: false,
        hostCanForceEnd: true
      }
    });
    await joined;
    await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
    guest.emit('room:toggle_ready');
    await delay(50);

    host.emit('room:start_game');
    await delay(100);

    const errPromise = once(guest, 'room:error');
    guest.emit('game:end_match');
    const [err] = await errPromise;
    assert.match(err.message, /only the room host/i);

    const overPromise = once(host, 'game:over');
    host.emit('game:end_match');
    const [over] = await overPromise;
    assert.equal(over.roomState.status, 'game_over');
    assert.equal(over.roomState.endMatchVote, null);

    host.disconnect();
    guest.disconnect();
    await delay(100);
  }
});

test('quick reactions (with rate limit), spectators, host transfer, and host kick work end-to-end', async () => {
  const host = await connect();
  const bob = await connect();
  const charlie = await connect();
  const viewer = await connect();

  const joined = once(host, 'room:joined');
  const { roomCode } = await ack(host, 'room:create', {
    ...profile('Alice'),
    settings: { turnTimeLimit: 0, matchTimeLimit: 0, gameMode: 'casual', hostCanForceEnd: true }
  });
  await joined;

  await ack(bob, 'room:join', { ...profile('Bob'), roomCode });
  await ack(charlie, 'room:join', { ...profile('Charlie'), roomCode });
  bob.emit('room:toggle_ready');
  charlie.emit('room:toggle_ready');
  await delay(50);

  let latest = null;
  host.on('room:updated', (s) => (latest = s));
  host.emit('room:start_game');
  await delay(100);

  // Mid-match join puts viewer in spectator seat
  const viewerJoin = await ack(viewer, 'room:join', { ...profile('Viewer'), roomCode });
  assert.equal(viewerJoin.success, true);
  assert.equal(viewerJoin.isSpectator, true);
  await delay(50);
  assert.equal(latest.spectators.length, 1);

  // Quick reactions broadcast cleanly and rate-limit rapid spam
  const receivedReactions = [];
  host.on('game:reaction', (r) => receivedReactions.push(r));
  viewer.emit('game:react', { emoji: '🔥' });
  viewer.emit('game:react', { emoji: '👏' }); // immediate spam should be dropped by 1.5s cooldown
  await delay(100);
  assert.equal(receivedReactions.length, 1);
  assert.equal(receivedReactions[0].emoji, '🔥');
  assert.equal(receivedReactions[0].isSpectator, true);

  // Host transfers host to Bob
  host.emit('room:transfer_host', { targetPlayerId: bob.id });
  await delay(100);
  assert.equal(latest.hostId, bob.id);

  // Old host (Alice) can no longer kick Charlie, but new host (Bob) can
  host.emit('room:kick_player', { targetPlayerId: charlie.id });
  await delay(80);
  assert.equal(latest.players.find((p) => p.id === charlie.id)?.isEliminated, false);

  const kickedPromise = once(charlie, 'room:kicked');
  bob.emit('room:kick_player', { targetPlayerId: charlie.id });
  const [kickedPayload] = await kickedPromise;
  assert.match(kickedPayload.reason, /removed/i);
  await delay(80);
  assert.equal(latest.players.find((p) => p.id === charlie.id)?.isEliminated, true);

  // New host (Bob) ends match -> Spectator promotes into player roster for next match
  const overPromise = once(bob, 'game:over');
  bob.emit('game:end_match');
  await overPromise;

  const promotedPromise = once(viewer, 'room:joined');
  viewer.emit('room:join_as_player');
  const [promoted] = await promotedPromise;
  assert.equal(promoted.isSpectator, false);
  assert.ok(promoted.player);

  host.disconnect();
  bob.disconnect();
  charlie.disconnect();
  viewer.disconnect();
  await delay(100);
});
