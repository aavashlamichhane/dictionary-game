#!/usr/bin/env node
/**
 * Headless Match Simulator & Differential Referee.
 *
 * Verifies 100% parity between:
 *  1) A fast compact integer-ID / bitset state engine (foundation for future lookahead/self-play)
 *  2) The official shared/server game engine (shared/dist + server/dist)
 *  3) Deterministic seeded replay from anonymized JSONL event logs
 *
 * Run via: node scripts/replay-verify.mjs [--matches=40]
 */

import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { performance } from 'perf_hooks';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const sharedMod = await import(pathToFileURL(path.join(repoRoot, 'shared/dist/index.js')).href);
const engineMod = await import(pathToFileURL(path.join(repoRoot, 'server/dist/gameEngine.js')).href);
const dictMod = await import(pathToFileURL(path.join(repoRoot, 'server/dist/dictionary.js')).href);

const {
  createSeededRng,
  calculateWordScore,
  getRandomStartingLetter,
  buildMatchLetterReport,
  serializeMatchLogToJsonl,
  RULES_VERSION
} = sharedMod;

const matchesArg = process.argv.find((a) => a.startsWith('--matches='));
const numMatches = matchesArg ? Math.max(1, Number(matchesArg.split('=')[1]) || 40) : 40;

// Load frozen lexicon directly for the fast compact integer engine
const rawLex = JSON.parse(
  zlib.gunzipSync(fs.readFileSync(path.join(repoRoot, 'server/data/lexicon.json.gz'))).toString('utf8')
);
const wordCount = rawLex.words.length;
const familyCount = rawLex.families.length;
const wordToIdx = new Map();
const buckets = Array.from({ length: 26 }, () => []);
for (let i = 0; i < wordCount; i++) {
  const w = rawLex.words[i];
  wordToIdx.set(w, i);
  buckets[w.charCodeAt(0) - 97].push(i);
}

/**
 * Compact fast-engine state (integer word IDs & Uint8Array burned sets).
 */
function createFastState(settings, playerCount, seed) {
  const rng = createSeededRng(seed);
  const initialLetter = getRandomStartingLetter({ random: rng });
  return {
    rng,
    settings,
    currentLetter: initialLetter,
    currentTurnIndex: 0,
    turnCount: 0,
    burnedWords: new Uint8Array(wordCount),
    burnedFamilies: new Uint8Array(familyCount),
    missedLap: new Set(),
    status: 'playing',
    winnerIdx: null,
    players: Array.from({ length: playerCount }, () => ({
      score: 0,
      strikes: 0,
      streak: 0,
      bestStreak: 0,
      wordsPlayed: 0,
      isEliminated: false
    }))
  };
}

function fastNextPlayer(state, from) {
  const n = state.players.length;
  let next = (from + 1) % n;
  for (let i = 0; i < n && state.players[next].isEliminated; i++) {
    next = (next + 1) % n;
  }
  return next;
}

function fastStep(state, action) {
  const pIdx = state.currentTurnIndex;
  const player = state.players[pIdx];
  state.turnCount++;

  const applyMiss = () => {
    player.streak = 0;
    if (state.settings.gameMode === 'sudden_death') {
      player.isEliminated = true;
    } else if (state.settings.gameMode === 'strikes') {
      player.strikes++;
      if (player.strikes >= state.settings.maxStrikes) player.isEliminated = true;
    } else {
      player.score = Math.max(0, player.score - 10);
    }

    const alive = state.players.map((p, idx) => (!p.isEliminated ? idx : -1)).filter((i) => i >= 0);
    if (alive.length <= 1 && state.players.length > 1) {
      state.status = 'game_over';
      state.winnerIdx = alive[0] ?? null;
      return { accepted: false, isGameOver: true };
    }

    if (state.settings.resetLetterAfterMissedLap !== false) {
      state.missedLap.add(pIdx);
      if (alive.length > 0 && alive.every((i) => state.missedLap.has(i))) {
        const nextL = getRandomStartingLetter({ random: state.rng }, state.currentLetter);
        state.currentLetter = nextL;
        state.missedLap.clear();
      }
    }

    state.currentTurnIndex = fastNextPlayer(state, pIdx);
    return { accepted: false, isGameOver: false };
  };

  if (action.kind === 'timeout') {
    return applyMiss();
  }

  const word = action.word.trim().toLowerCase();
  if (word.length < state.settings.minWordLength || word.charAt(0) !== state.currentLetter) {
    return applyMiss();
  }

  const wIdx = wordToIdx.get(word);
  if (wIdx === undefined || state.burnedWords[wIdx]) {
    return applyMiss();
  }

  const fIds = rawLex.wordFamilies[wIdx];
  for (let i = 0; i < fIds.length; i++) {
    if (state.burnedFamilies[fIds[i]]) return applyMiss();
  }

  // Accepted word: burn word & all its (lemma, POS) families
  state.burnedWords[wIdx] = 1;
  for (let i = 0; i < fIds.length; i++) {
    const fId = fIds[i];
    state.burnedFamilies[fId] = 1;
    const formIndices = rawLex.families[fId][2];
    for (let j = 0; j < formIndices.length; j++) {
      state.burnedWords[formIndices[j]] = 1;
    }
  }

  const nextStreak = player.streak + 1;
  const sb = calculateWordScore({
    word,
    startLetter: state.currentLetter,
    responseTimeMs: action.elapsedMs,
    turnTimeLimit: state.settings.turnTimeLimit,
    nextStreak
  });
  player.score += sb.total;
  player.wordsPlayed++;
  player.streak = nextStreak;
  player.bestStreak = Math.max(player.bestStreak, nextStreak);
  state.missedLap.clear();
  state.currentLetter = word.charAt(word.length - 1);
  state.currentTurnIndex = fastNextPlayer(state, pIdx);
  return { accepted: true, points: sb.total, isGameOver: false };
}

function pickAction(fastState, pickerRng) {
  const roll = pickerRng();
  if (roll < 0.14) return { kind: 'timeout', elapsedMs: fastState.settings.turnTimeLimit * 1000 };

  const bucket = buckets[fastState.currentLetter.charCodeAt(0) - 97];
  const minLen = fastState.settings.minWordLength;
  const elapsedMs = Math.round(800 + pickerRng() * Math.max(4000, fastState.settings.turnTimeLimit * 950));

  // Occasionally intentionally attempt an already-burned word to test family-burn parity
  if (roll < 0.22 && bucket.length > 0) {
    const w = rawLex.words[bucket[Math.floor(pickerRng() * bucket.length)]];
    return { kind: 'word', word: w, elapsedMs };
  }

  // Probe random candidates from the required-letter bucket
  for (let tries = 0; tries < 40; tries++) {
    const idx = bucket[Math.floor(pickerRng() * bucket.length)];
    const w = rawLex.words[idx];
    if (w.length < minLen || fastState.burnedWords[idx]) continue;
    const fIds = rawLex.wordFamilies[idx];
    if (fIds.some((f) => fastState.burnedFamilies[f])) continue;
    return { kind: 'word', word: w, elapsedMs };
  }
  return { kind: 'timeout', elapsedMs: fastState.settings.turnTimeLimit * 1000 };
}

const t0 = performance.now();
let totalTurnsVerified = 0;
let totalLetterResets = 0;

const modes = ['strikes', 'sudden_death', 'casual'];

for (let m = 0; m < numMatches; m++) {
  const seed = (0x9e3779b9 ^ (m * 2654435761)) >>> 0;
  const playerCount = 2 + (m % 5); // 2..6 players
  const settings = {
    gameMode: modes[m % modes.length],
    turnTimeLimit: [10, 15, 30, 0][m % 4],
    matchTimeLimit: 0,
    maxStrikes: 2 + (m % 3),
    minWordLength: 3 + (m % 3),
    resetLetterAfterMissedLap: m % 2 === 0,
    collectTelemetry: false,
    endVoteMajority: 'simple',
    hostCanForceEnd: false,
    allowPlayerEndVotes: true,
    playerEndVoteLimit: 1
  };

  // 1. Setup Fast Engine
  const fast = createFastState(settings, playerCount, seed);

  // 2. Setup Official Referee Engine with IDENTICAL seed
  const refRng = createSeededRng(seed);
  let virtualClock = 1_700_000_000_000;
  const makePlayer = (idx) => ({
    id: `seat-${idx}`,
    name: `P${idx + 1}`,
    avatar: '🦊',
    color: '#105666',
    isHost: idx === 0,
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
  });
  const players = Array.from({ length: playerCount }, (_, idx) => makePlayer(idx));
  const refRoom = engineMod.createInitialRoom('SIM-REF', players[0], settings, undefined, {
    now: () => virtualClock,
    random: refRng
  });
  refRoom.players = players;
  refRoom.status = 'playing';
  refRoom.turnStartTime = virtualClock;

  assert.equal(refRoom.currentLetter, fast.currentLetter, `Seed ${seed}: initial letter mismatch`);

  const events = [
    {
      type: 'match_start',
      schemaVersion: '1.0',
      matchId: `sim-${seed}`,
      startedAt: virtualClock,
      mode: 'headless',
      lexiconVersion: dictMod.getLexiconVersion(),
      rulesVersion: RULES_VERSION,
      seed,
      settings,
      playerCount,
      seats: players.map((_, idx) => ({ seatIndex: idx, isBot: false })),
      importedWordCount: 0,
      initialLetter: refRoom.currentLetter
    }
  ];

  const pickerRng = createSeededRng(seed ^ 0xabcdef01);
  const actions = [];

  for (let step = 0; step < 60 && fast.status === 'playing'; step++) {
    const action = pickAction(fast, pickerRng);
    actions.push(action);
    virtualClock += action.elapsedMs;

    const reqLetter = refRoom.currentLetter;
    const seatIdx = refRoom.currentTurnIndex;
    const fastRes = fastStep(fast, action);

    let refRes;
    if (action.kind === 'timeout') {
      refRes = engineMod.handleTimeout(refRoom, { now: () => virtualClock, random: refRng });
    } else {
      refRes = engineMod.processWordSubmissionSync(
        refRoom,
        refRoom.players[refRoom.currentTurnIndex],
        action.word,
        action.elapsedMs,
        { now: () => virtualClock, random: refRng }
      );
    }

    assert.equal(refRes.accepted, fastRes.accepted, `Match ${m} step ${step} (${action.word || 'TIMEOUT'}): accepted mismatch`);
    assert.equal(Boolean(refRes.isGameOver), Boolean(fastRes.isGameOver), `Match ${m} step ${step}: gameOver mismatch`);
    assert.equal(refRoom.currentLetter, fast.currentLetter, `Match ${m} step ${step}: nextLetter mismatch`);
    assert.equal(refRoom.currentTurnIndex, fast.currentTurnIndex, `Match ${m} step ${step}: turnIndex mismatch`);

    for (let i = 0; i < playerCount; i++) {
      assert.equal(refRoom.players[i].score, fast.players[i].score, `Match ${m} step ${step} P${i}: score mismatch`);
      assert.equal(refRoom.players[i].strikes, fast.players[i].strikes, `Match ${m} step ${step} P${i}: strikes mismatch`);
      assert.equal(refRoom.players[i].isEliminated, fast.players[i].isEliminated, `Match ${m} step ${step} P${i}: eliminated mismatch`);
    }

    if (refRes.letterReset) {
      totalLetterResets++;
      events.push({
        type: 'letter_reset',
        matchId: `sim-${seed}`,
        turnNumber: refRoom.turnCount,
        timestamp: virtualClock,
        fromLetter: refRes.letterReset.fromLetter,
        toLetter: refRes.letterReset.toLetter,
        missedCount: refRes.letterReset.missedCount
      });
    }

    events.push({
      type: 'turn',
      matchId: `sim-${seed}`,
      turnNumber: refRoom.turnCount,
      timestamp: virtualClock,
      seatIndex: seatIdx,
      isBot: false,
      requiredLetter: reqLetter,
      outcome: action.kind === 'timeout' ? 'timeout' : refRes.accepted ? 'accepted' : 'violation',
      elapsedMs: action.elapsedMs,
      timeToFirstKeystrokeMs: null,
      typingDurationMs: null,
      scoreBefore: 0,
      scoreGapToLeader: 0,
      streakBefore: 0,
      strikesBefore: 0,
      isFinalRound: false,
      burnedWordsBefore: 0,
      burnedFamiliesBefore: 0,
      word: refRes.accepted ? action.word : undefined,
      pointsEarned: refRes.wordEntry?.pointsEarned,
      violationType: refRes.violation?.type
    });

    totalTurnsVerified++;
  }

  // 3. Verify JSONL serialization & deterministic replay produces identical final state
  const jsonl = serializeMatchLogToJsonl(events);
  const parsedEvents = jsonl.trim().split('\n').map((l) => JSON.parse(l));
  const report = buildMatchLetterReport(`sim-${seed}`, parsedEvents);
  assert.equal(report.totalTurns, totalTurnsVerified > 0 ? actions.length : 0);

  const replayRng = createSeededRng(seed);
  const replayPlayers = Array.from({ length: playerCount }, (_, idx) => makePlayer(idx));
  const replayRoom = engineMod.createInitialRoom('SIM-REPLAY', replayPlayers[0], settings, undefined, {
    now: () => 1_700_000_000_000,
    random: replayRng
  });
  replayRoom.players = replayPlayers;
  replayRoom.status = 'playing';

  let replayClock = 1_700_000_000_000;
  for (const act of actions) {
    replayClock += act.elapsedMs;
    if (act.kind === 'timeout') {
      engineMod.handleTimeout(replayRoom, { now: () => replayClock, random: replayRng });
    } else {
      engineMod.processWordSubmissionSync(
        replayRoom,
        replayRoom.players[replayRoom.currentTurnIndex],
        act.word,
        act.elapsedMs,
        { now: () => replayClock, random: replayRng }
      );
    }
  }

  assert.equal(replayRoom.currentLetter, refRoom.currentLetter, `Seed ${seed}: replay letter mismatch`);
  assert.equal(replayRoom.turnCount, refRoom.turnCount, `Seed ${seed}: replay turnCount mismatch`);
  for (let i = 0; i < playerCount; i++) {
    assert.equal(replayRoom.players[i].score, refRoom.players[i].score, `Seed ${seed} P${i}: replay score mismatch`);
    assert.equal(replayRoom.players[i].strikes, refRoom.players[i].strikes, `Seed ${seed} P${i}: replay strikes mismatch`);
  }
}

const elapsedMs = performance.now() - t0;
const turnsPerSec = Math.round((totalTurnsVerified / elapsedMs) * 1000);
console.log(
  `Differential referee PASSED: ${numMatches} matches, ${totalTurnsVerified} turns verified (${totalLetterResets} full-lap letter resets) in ${elapsedMs.toFixed(0)}ms (~${turnsPerSec.toLocaleString()} triple-checked turns/sec).`
);
