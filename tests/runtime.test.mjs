import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { importedGame, settings } from '../server/dist/validation.js';
import {
  createInitialRoom,
  processWordSubmission,
  processWordSubmissionSync,
  handlePassTurn,
  getNextPlayerIndex
} from '../server/dist/gameEngine.js';
import {
  calculateWordScore,
  createSeededRng,
  getEligibleHumanVoters,
  getConnectedHumanPlayers,
  RULES_VERSION
} from '../shared/dist/index.js';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const { io } = require('socket.io-client');
const root = new URL('../', import.meta.url);
let child, base, log = '';
const sockets = [];
const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordchain-test-'));
const tempDbPath = path.join(tempDbDir, 'test.sqlite');

const player = (id, extra = {}) => ({
  id,
  name: id,
  color: '#105666',
  avatar: '🦊',
  isHost: false,
  isBot: false,
  isReady: true,
  isConnected: true,
  strikes: 0,
  isEliminated: false,
  score: 0,
  wordsPlayedCount: 0,
  streak: 0,
  bestStreak: 0,
  totalResponseMs: 0,
  ...extra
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
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', DB_PATH: tempDbPath },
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
  try {
    fs.rmSync(tempDbDir, { recursive: true, force: true });
  } catch {}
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

test('production serves frontend, frozen versioned lexicon, filters pure Roman numerals, and keeps unknown API 404', async () => {
  assert.match(await (await fetch(base + '/')).text(), /WordChain/);

  const health = await (await fetch(base + '/api/health')).json();
  assert.equal(health.status, 'ok');
  assert.equal(health.rulesVersion, RULES_VERSION);
  assert.match(health.lexiconVersion, /^lex-v1-[a-f0-9]{12}$/);
  assert.equal(health.telemetryEnabled, true);
  assert.ok(health.dictionarySize > 290000);

  const apple = await (await fetch(base + '/api/word/apple')).json();
  assert.equal(apple.isValid, true);
  assert.equal(apple.botSpeakable, true);
  assert.ok(Array.isArray(apple.familyIds) && apple.familyIds.length > 0);
  assert.equal(apple.lexiconVersion, health.lexiconVersion);

  const apples = await (await fetch(base + '/api/word/apples')).json();
  assert.equal(apples.isValid, true);
  assert.ok(apples.definition, 'Plural lookup should inherit singular WordNet definition');

  for (const modern of ['selfie', 'emoji', 'wifi', 'xmas', 'xanax', 'xray', 'xerox', 'mix']) {
    const res = await (await fetch(base + '/api/word/' + modern)).json();
    assert.equal(res.isValid, true, `${modern} should be accepted in frozen lexicon`);
  }

  for (const roman of ['ii', 'iii', 'vi', 'xii', 'xiv', 'xx', 'xxx', 'xcii']) {
    const res = await (await fetch(base + '/api/word/' + roman + '?minLength=2')).json();
    assert.equal(res.isValid, false, `Pure Roman numeral '${roman}' should be excluded from legal play`);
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

test('settings and imported match schemas reject malformed fields and accept new v2 fields', () => {
  assert.throws(() => settings({ turnTimeLimit: Infinity }));
  assert.throws(() => settings({ matchTimeLimit: -5 }));
  assert.throws(() => settings({ matchTimeLimit: 99999 }));
  assert.throws(() => settings({ resetLetterAfterMissedLap: 'yes' }));
  assert.throws(() => settings({ collectTelemetry: 1 }));
  assert.deepEqual(
    settings({ matchTimeLimit: 300, resetLetterAfterMissedLap: false, collectTelemetry: true }),
    { matchTimeLimit: 300, resetLetterAfterMissedLap: false, collectTelemetry: true }
  );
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

test('exact (lemma, POS) word families burn inflections & irregulars without homograph bridge leaks', async () => {
  const setup = (letter) => {
    const p1 = player('P1');
    const p2 = player('P2');
    const room = createInitialRoom('WORD-INF', p1, { turnTimeLimit: 0, gameMode: 'casual' });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = letter;
    return { room, p1, p2 };
  };

  // Must burn: regular plurals, irregular plurals, regular verbs, irregular verbs, compound irregulars, comparatives
  const mustBurn = [
    ['apple', 'apples'],
    ['apples', 'apple'],
    ['child', 'children'],
    ['mouse', 'mice'],
    ['leaf', 'leaves'],
    ['leaves', 'left'],
    ['cactus', 'cacti'],
    ['box', 'boxes'],
    ['bake', 'baked'],
    ['baked', 'bake'],
    ['bake', 'baking'],
    ['stop', 'stopped'],
    ['stop', 'stopping'],
    ['fast', 'faster'],
    ['fast', 'fastest'],
    ['slay', 'slew'],
    ['swell', 'swollen'],
    ['forsake', 'forsook'],
    ['smite', 'smote'],
    ['bid', 'bade'],
    ['dwell', 'dwelt'],
    ['abide', 'abode'],
    ['plead', 'pled'],
    ['string', 'strung'],
    ['spring', 'sprang'],
    ['lay', 'laid'],
    ['lie', 'lying'],
    ['lay', 'lying'], // Bridge word 'lay' belongs to both verb:lay and verb:lie
    ['saw', 'seen'],
    ['saw', 'saws'], // Bridge word 'saw' belongs to verb:see, verb:saw, noun:saw
    ['foot', 'feet'],
    ['foot', 'footing'], // Bridge word 'foot' belongs to noun:foot and verb:foot
    ['foresee', 'foresaw'],
    ['forgo', 'forwent'],
    ['outdo', 'outdid'],
    ['partake', 'partook'],
    ['shear', 'shorn']
  ];

  for (const [first, second] of mustBurn) {
    const { room, p1, p2 } = setup(first[0]);
    assert.equal(processWordSubmissionSync(room, p1, first).accepted, true, `${first} should be accepted`);
    room.currentLetter = second[0];
    const res = processWordSubmissionSync(room, p2, second);
    assert.equal(res.accepted, false, `${second} should be rejected after ${first}`);
    assert.ok(
      res.violation?.type === 'WORD_FORM_BURNED' || res.violation?.type === 'VERB_FORM_BURNED',
      `Expected form violation for ${first}/${second}, got ${res.violation?.type}`
    );
  }

  // Must NOT burn: homograph bridge leaks, cross-POS collisions, and false-positive guards
  const mustNotBurn = [
    ['wounded', 'winding'],
    ['founded', 'finding'],
    ['bored', 'bearing'],
    ['laid', 'lying'],
    ['seen', 'saws'],
    ['saws', 'seen'],
    ['rising', 'roses'],
    ['grind', 'grounds'],
    ['leaf', 'left'],
    ['left', 'leaf'],
    ['dice', 'dying'],
    ['rang', 'rungs'],
    ['bind', 'bounds'],
    ['felled', 'falling'],
    ['feet', 'footing'],
    ['news', 'new'],
    ['butter', 'butt'],
    ['morning', 'morn'],
    ['run', 'runner'],
    ['act', 'action']
  ];

  for (const [first, second] of mustNotBurn) {
    const { room, p1, p2 } = setup(first[0]);
    assert.equal(processWordSubmissionSync(room, p1, first).accepted, true, `${first} should be accepted`);
    room.currentLetter = second[0];
    const res = processWordSubmissionSync(room, p2, second);
    assert.equal(res.accepted, true, `${second} MUST remain legal after ${first} (got ${res.violation?.message})`);
  }
});

test('rebalanced v2 scoring fixes untimed stall penalty, 30s Swift flat-spot, promotes Y, and balances speed vs length', () => {
  // 1. Fast 6-letter word beats stalling 13.8s on a 15s clock for a 12-letter word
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
  assert.ok(stalledLong.stallPenalty < 0, 'Stalling on a timed turn must incur a stall penalty');
  assert.ok(fastMedium.total > stalledLong.total);

  // 2. Fast 7-letter Blitz beats slow 12-letter word at 8s on a 15s clock
  const fastSeven = calculateWordScore({
    word: 'archers',
    startLetter: 'a',
    responseTimeMs: 1500,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  const slowTwelve = calculateWordScore({
    word: 'architecture',
    startLetter: 'a',
    responseTimeMs: 8000,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  assert.ok(
    fastSeven.total > slowTwelve.total,
    `Fast 7-letter (${fastSeven.total}) should beat 8s 12-letter (${slowTwelve.total}) on 15s clock`
  );

  // 3. 30s clock has smooth Swift decay (no flat-spot between 3.6s and 8s)
  const thirtyAt4s = calculateWordScore({
    word: 'archers',
    startLetter: 'a',
    responseTimeMs: 4000,
    turnTimeLimit: 30,
    nextStreak: 1
  });
  const thirtyAt8s = calculateWordScore({
    word: 'archers',
    startLetter: 'a',
    responseTimeMs: 8000,
    turnTimeLimit: 30,
    nextStreak: 1
  });
  assert.ok(
    thirtyAt4s.speedBonus - thirtyAt8s.speedBonus >= 5,
    `30s clock speed bonus should drop smoothly from 4s (${thirtyAt4s.speedBonus}) to 8s (${thirtyAt8s.speedBonus})`
  );

  // 4. Unlimited turn timer (0s) NEVER applies a stall penalty even after 20s
  const unlimitedSlow = calculateWordScore({
    word: 'architecture',
    startLetter: 'a',
    responseTimeMs: 20000,
    turnTimeLimit: 0,
    nextStreak: 1
  });
  assert.equal(unlimitedSlow.stallPenalty, 0, 'Unlimited turn timer must never apply stallPenalty');

  // 5. Y promoted to Tier-1 Hard Start (+15) and Tier-2 Trap Ending (+6); X/Z/Q/J stay +12
  const yStart = calculateWordScore({
    word: 'yellow',
    startLetter: 'y',
    responseTimeMs: 2500,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  assert.equal(yStart.hardStartBonus, 15, 'Y must receive +15 Tier-1 Hard Start rescue bonus');

  const yTrap = calculateWordScore({
    word: 'happy',
    startLetter: 'h',
    responseTimeMs: 2500,
    turnTimeLimit: 15,
    nextStreak: 1
  });
  assert.equal(yTrap.trapEndingBonus, 6, 'Y must receive +6 Tier-2 Trap Ending bonus');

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

test('full-lap missed letter reset replaces stuck X cleanly, respects toggle, and supports untimed pass', () => {
  // With resetLetterAfterMissedLap: true (default)
  {
    const rng = createSeededRng(42);
    const p1 = player('seat-1');
    const p2 = player('seat-2');
    const room = createInitialRoom('WORD-LAP', p1, {
      gameMode: 'strikes',
      maxStrikes: 3,
      turnTimeLimit: 0,
      resetLetterAfterMissedLap: true
    }, undefined, { random: rng });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = 'x';

    const m1 = processWordSubmissionSync(room, p1, 'notaword', 2000, { random: rng });
    assert.equal(m1.accepted, false);
    assert.equal(room.currentLetter, 'x', 'Letter should stay X after only 1 of 2 players missed');
    assert.equal(m1.letterReset, undefined);

    const m2 = processWordSubmissionSync(room, p2, 'alsonotaword', 2000, { random: rng });
    assert.equal(m2.accepted, false);
    assert.ok(m2.letterReset, 'Full missed lap must reset stuck letter');
    assert.equal(m2.letterReset.fromLetter, 'x');
    assert.notEqual(room.currentLetter, 'x');
    assert.ok(room.letterResetNotice);
    assert.equal(p1.strikes, 1, 'Players still keep their strikes from the missed lap');
    assert.equal(p2.strikes, 1);
  }

  // With resetLetterAfterMissedLap: false (sticky X preserved)
  {
    const p1 = player('seat-1');
    const p2 = player('seat-2');
    const room = createInitialRoom('WORD-STICK', p1, {
      gameMode: 'strikes',
      maxStrikes: 3,
      turnTimeLimit: 0,
      resetLetterAfterMissedLap: false
    });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = 'x';

    processWordSubmissionSync(room, p1, 'notaword', 2000);
    const m2 = processWordSubmissionSync(room, p2, 'alsonotaword', 2000);
    assert.equal(m2.letterReset, undefined);
    assert.equal(room.currentLetter, 'x');
  }

  // Untimed Casual pass turn deducts 10 pts and triggers missed-lap reset
  {
    const rng = createSeededRng(99);
    const p1 = player('seat-1');
    const p2 = player('seat-2');
    p1.score = 50;
    p2.score = 50;
    const room = createInitialRoom('WORD-PASS', p1, {
      gameMode: 'casual',
      turnTimeLimit: 0,
      resetLetterAfterMissedLap: true
    }, undefined, { random: rng });
    room.players.push(p2);
    room.status = 'playing';
    room.currentLetter = 'x';

    const r1 = handlePassTurn(room, p1, { random: rng });
    assert.equal(r1.violation?.type, 'PASSED_TURN');
    assert.equal(p1.score, 40);
    const r2 = handlePassTurn(room, p2, { random: rng });
    assert.ok(r2.letterReset, 'Passing around the whole table in Casual must reset the stuck letter');
    assert.notEqual(room.currentLetter, 'x');
  }

  // isBot guardrails exclude bots from human voters and human keep-alive checks
  {
    const human = player('seat-h', { isBot: false });
    const bot = player('seat-b', { isBot: true });
    const room = createInitialRoom('WORD-BOT', human);
    room.players.push(bot);
    assert.equal(getEligibleHumanVoters(room).length, 1);
    assert.equal(getConnectedHumanPlayers(room).length, 1);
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

test('seat IDs stay stable across reconnect; overlapping submissions consume one turn; late joiners cannot hijack', async () => {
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

  const guestJoinedPromise = once(guest, 'room:joined');
  const guestJoin = await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
  const [guestJoinedData] = await guestJoinedPromise;
  const originalBobSeatId = guestJoinedData.player.id;
  assert.equal(guestJoin.success, true);
  assert.ok(guestJoin.reconnectToken);
  assert.match(originalBobSeatId, /^seat-/);
  assert.notEqual(originalBobSeatId, guest.id, 'Player seat ID must be decoupled from Socket.IO socket.id');

  guest.emit('room:toggle_ready');
  await delay(50);

  const started = once(host, 'room:updated');
  host.emit('room:start_game');
  const [room] = await started;
  assert.equal(room.status, 'playing');

  // Connected identity cannot be hijacked: late joiner becomes a spectator
  const attackerJoin = await ack(attacker, 'room:join', { ...profile('Alice'), roomCode });
  assert.equal(attackerJoin.success, true);
  assert.equal(attackerJoin.isSpectator, true);
  attacker.emit('game:submit_word', { word: 'apple' });
  await delay(80);

  // Overlapping submissions only consume one turn
  host.emit('game:submit_word', { word: 'apple' });
  host.emit('game:submit_word', { word: 'apple' });
  await delay(120);

  // Guest drops unexpectedly -> enters reconnect grace period
  const afterDropPromise = once(host, 'room:updated');
  guest.disconnect();
  const [afterDrop] = await afterDropPromise;
  const bobAfterDrop = afterDrop.players.find((p) => p.name === 'Bob');
  assert.equal(bobAfterDrop.isConnected, false);
  assert.equal(bobAfterDrop.isEliminated, false);

  // Guest reconnects with reconnectToken -> seat ID is preserved identically!
  const guestReconnect = await connect();
  const rejoinedPromise = once(guestReconnect, 'room:joined');
  const rejoinRes = await ack(guestReconnect, 'room:rejoin', {
    roomCode,
    playerName: 'Bob',
    reconnectToken: guestJoin.reconnectToken
  });
  const [rejoinedData] = await rejoinedPromise;
  assert.equal(rejoinRes.success, true);
  assert.equal(rejoinedData.player.id, originalBobSeatId, 'Seat ID must remain identical after reconnect');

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

test('typing-start TTK, SQLite telemetry persistence, JSONL export, Post-Match Letter Report, and analytics API work end-to-end', async () => {
  const host = await connect();
  const guest = await connect();

  const joined = once(host, 'room:joined');
  const { roomCode } = await ack(host, 'room:create', {
    ...profile('Alice'),
    settings: { turnTimeLimit: 15, matchTimeLimit: 0, gameMode: 'casual', hostCanForceEnd: true, collectTelemetry: true },
    importedGame: {
      version: '1.0',
      exportedAt: Date.now(),
      chain: [],
      burnedWords: {},
      burnedVerbRoots: {},
      lastLetter: 't'
    }
  });
  await joined;

  await ack(guest, 'room:join', { ...profile('Bob'), roomCode });
  guest.emit('room:toggle_ready');
  await delay(50);

  const typingEvents = [];
  guest.on('game:typing', (ev) => typingEvents.push(ev));

  host.emit('room:start_game');
  await delay(100);

  // Alice starts typing -> emits game:typing and records server TTK
  host.emit('game:typing_start');
  await delay(60);
  assert.equal(typingEvents.length, 1, 'Opponent should receive game:typing indicator');

  // Alice plays 'took' (burns verb:take)
  const acc1 = once(host, 'game:word_accepted');
  host.emit('game:submit_word', { word: 'took' });
  await acc1;
  await delay(40);

  // Bob submits non-dictionary typo 'kzzzzz' (must NOT store raw typo text in log!)
  const v1 = once(guest, 'game:violation');
  guest.emit('game:submit_word', { word: 'kzzzzz' });
  await v1;
  await delay(40);

  // Alice plays 'kite' -> next letter 'e' -> wait, let's test burned family:
  const acc2 = once(host, 'game:word_accepted');
  host.emit('game:submit_word', { word: 'kettle' });
  await acc2;
  await delay(40);

  // Bob plays 'eat' -> next letter 't'
  const acc3 = once(guest, 'game:word_accepted');
  guest.emit('game:submit_word', { word: 'eat' });
  await acc3;
  await delay(40);

  // Alice walks into burned verb family 'taking' -> should record submittedDictionaryWord + forgettingLagTurns!
  const v2 = once(host, 'game:violation');
  host.emit('game:submit_word', { word: 'taking' });
  await v2;
  await delay(40);

  // End match -> triggers matchReport + SQLite save + JSONL log availability
  const overPromise = once(host, 'game:over');
  host.emit('game:end_match');
  const [over] = await overPromise;

  const matchId = over.roomState.matchId;
  assert.ok(matchId, 'Completed match must have a matchId');
  assert.ok(over.roomState.matchReport, 'Completed match must include Post-Match Letter Report');
  assert.equal(over.roomState.matchReport.totalTurns, 5);
  assert.equal(over.roomState.matchReport.acceptedTurns, 3);
  assert.equal(over.roomState.matchReport.missTurns, 2);

  // Verify JSONL download endpoint
  const jsonlRes = await fetch(`${base}/api/matches/${matchId}/jsonl`);
  assert.equal(jsonlRes.status, 200);
  const jsonlText = await jsonlRes.text();
  const lines = jsonlText.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines[0].type, 'match_start');
  assert.equal(lines[lines.length - 1].type, 'match_end');
  assert.ok(!jsonlText.includes('Alice') && !jsonlText.includes('Bob'), 'JSONL log must never contain player names');
  assert.ok(!jsonlText.includes('kzzzzz'), 'JSONL log must omit non-dictionary raw typos');

  const turns = lines.filter((e) => e.type === 'turn');
  assert.equal(turns.length, 5);
  assert.equal(turns[0].word, 'took');
  assert.ok(typeof turns[0].timeToFirstKeystrokeMs === 'number', 'Turn 1 must record server-measured TTK');
  assert.ok(typeof turns[0].remainingLegalStarts === 'number' && turns[0].remainingLegalStarts > 0);
  assert.equal(turns[1].submittedDictionaryWord, null, 'Non-dictionary typo must be stripped');
  assert.equal(turns[4].submittedDictionaryWord, 'taking', 'In-dictionary burned-family slip must be kept');
  assert.equal(turns[4].forgettingLagTurns, 4, 'Forgetting lag must equal turnNumber - originalTurn (5 - 1 = 4)');

  // Verify SQLite aggregate analytics endpoint reflects the persisted match
  const summary = await (await fetch(`${base}/api/analytics/summary`)).json();
  assert.equal(summary.telemetry.enabled, true);
  assert.ok(summary.telemetry.totalMatches >= 1);
  assert.ok(summary.telemetry.totalTurns >= 5);
  assert.equal(summary.letterSupply.length, 26);

  // Verify Pass & Play POST /api/telemetry/match endpoint persists sanitized events
  const localEvents = lines.map((ev) => ({ ...ev, matchId: 'local-test-' + matchId.slice(0, 8), mode: ev.type === 'match_start' ? 'pass_and_play' : undefined }));
  const postRes = await fetch(`${base}/api/telemetry/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: localEvents })
  });
  assert.equal(postRes.status, 201);
  const afterPost = await (await fetch(`${base}/api/analytics/summary`)).json();
  assert.ok(afterPost.telemetry.totalMatches >= summary.telemetry.totalMatches + 1);

  host.disconnect();
  guest.disconnect();
  await delay(100);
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

  await delay(1250);
  assert.equal(latestRoom.status, 'playing', 'Game must not end mid-round before everyone plays');
  assert.equal(latestRoom.isFinalRound, true, 'Must enter Final Round when match clock hits 0');
  assert.equal(latestRoom.finalRoundRemainingIds.length, 2, 'Both Alice and Bob must get their turn in the final round');

  const accepted1 = once(host, 'game:word_accepted');
  host.emit('game:submit_word', { word: 'apple' });
  await accepted1;
  await delay(50);
  assert.equal(latestRoom.status, 'playing', 'Bob must still get his turn after Alice plays');
  assert.equal(latestRoom.finalRoundRemainingIds.length, 1);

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

test('end-match vote requires both in 2p (with deadline pause & clean resume) and majority in 3p', async () => {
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

    host.emit('game:end_match');
    await delay(100);
    assert.ok(latest.endMatchVote, 'End-match vote should be active');
    assert.equal(latest.endMatchVote.requiredVotes, 2, '2-player match must require both players');
    const pausedTurnTime = latest.timeRemaining;
    const pausedMatchTime = latest.matchTimeRemaining;

    await delay(1250);
    assert.ok(typeof lastTick?.voteTimeRemaining === 'number', 'Vote timer should tick during active vote');
    assert.equal(lastTick.timeRemaining, pausedTurnTime, 'Turn timer must stay paused during vote');
    assert.equal(lastTick.matchTimeRemaining, pausedMatchTime, 'Match timer must stay paused during vote');

    guest.emit('game:vote_end_match', { vote: 'no' });
    await delay(100);
    assert.equal(latest.endMatchVote, null, 'Declined vote should clear endMatchVote');
    assert.ok(latest.voteNotice, 'Declined vote should set a resume notice');
    assert.equal(latest.status, 'playing');

    await delay(1250);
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

    p2.emit('game:end_match');
    await delay(100);
    assert.equal(latest.endMatchVote?.requiredVotes, 3, 'Unanimous 3p match must require 3 votes');

    host.emit('game:vote_end_match', { vote: 'no' });
    await delay(100);
    assert.equal(latest.endMatchVote, null);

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

test('quick reactions (with rate limit), spectators, host transfer, and host kick work end-to-end with stable seat IDs', async () => {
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

  const bobSeatId = latest.players.find((p) => p.name === 'Bob').id;
  const charlieSeatId = latest.players.find((p) => p.name === 'Charlie').id;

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
  viewer.emit('game:react', { emoji: '👏' });
  await delay(100);
  assert.equal(receivedReactions.length, 1);
  assert.equal(receivedReactions[0].emoji, '🔥');
  assert.equal(receivedReactions[0].isSpectator, true);

  // Host transfers host to Bob using stable seat ID
  host.emit('room:transfer_host', { targetPlayerId: bobSeatId });
  await delay(100);
  assert.equal(latest.hostId, bobSeatId);

  // Old host (Alice) can no longer kick Charlie, but new host (Bob) can
  host.emit('room:kick_player', { targetPlayerId: charlieSeatId });
  await delay(80);
  assert.equal(latest.players.find((p) => p.id === charlieSeatId)?.isEliminated, false);

  const kickedPromise = once(charlie, 'room:kicked');
  bob.emit('room:kick_player', { targetPlayerId: charlieSeatId });
  const [kickedPayload] = await kickedPromise;
  assert.match(kickedPayload.reason, /removed/i);
  await delay(80);
  assert.equal(latest.players.find((p) => p.id === charlieSeatId)?.isEliminated, true);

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
