#!/usr/bin/env node
/**
 * Family-collapsed English Letter Graph Report computed from server/data/lexicon.json.gz.
 *
 * Usage:
 *   node scripts/letter-report.mjs [--min-length=3] [--json]
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const lexiconPath = path.join(repoRoot, 'server/data/lexicon.json.gz');

const FLAG_BOT_SPEAKABLE = 1 << 7;

const minLenArg = process.argv.find((a) => a.startsWith('--min-length='));
const minLength = minLenArg ? Math.max(2, Math.min(12, Number(minLenArg.split('=')[1]) || 3)) : 3;
const asJson = process.argv.includes('--json');

if (!fs.existsSync(lexiconPath)) {
  console.error('Frozen lexicon not found. Run "pnpm run build:lexicon" first.');
  process.exit(1);
}

const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(lexiconPath)).toString('utf8'));
const { words, flags, tagsense, wordFamilies, lexiconVersion, stats } = data;

function analyzeAtMinLength(minLen) {
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(97 + i));
  const transition = Array.from({ length: 26 }, () => new Float64Array(26));
  const perLetter = letters.map((letter) => ({
    letter,
    legalStarts: 0,
    speakableStarts: 0,
    coreStarts: 0,
    legalEnds: 0,
    speakableEnds: 0,
    startFamSet: new Set(),
    singletonStarts: 0,
    speakableFamSet: new Set(),
    speakableSingletons: 0
  }));

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.length < minLen) continue;
    const sIdx = w.charCodeAt(0) - 97;
    const eIdx = w.charCodeAt(w.length - 1) - 97;
    if (sIdx < 0 || sIdx >= 26 || eIdx < 0 || eIdx >= 26) continue;

    const isSpeakable = Boolean(flags[i] & FLAG_BOT_SPEAKABLE);
    const isCore = tagsense[i] > 0;
    const fIds = wordFamilies[i];

    const sRec = perLetter[sIdx];
    const eRec = perLetter[eIdx];

    sRec.legalStarts++;
    eRec.legalEnds++;
    if (isCore) sRec.coreStarts++;

    if (fIds.length === 0) sRec.singletonStarts++;
    else for (const fid of fIds) sRec.startFamSet.add(fid);

    if (isSpeakable) {
      sRec.speakableStarts++;
      eRec.speakableEnds++;
      transition[sIdx][eIdx] += 1;
      if (fIds.length === 0) sRec.speakableSingletons++;
      else for (const fid of fIds) sRec.speakableFamSet.add(fid);
    }
  }

  // Stationary visit distribution via power iteration on the speakable 26x26 letter graph
  let dist = new Float64Array(26).fill(1 / 26);
  const rowSums = transition.map((row) => row.reduce((a, b) => a + b, 0));
  for (let iter = 0; iter < 80; iter++) {
    const next = new Float64Array(26);
    for (let u = 0; u < 26; u++) {
      if (rowSums[u] === 0) continue;
      const p = dist[u] / rowSums[u];
      for (let v = 0; v < 26; v++) {
        next[v] += p * transition[u][v];
      }
    }
    const norm = next.reduce((a, b) => a + b, 0) || 1;
    for (let v = 0; v < 26; v++) next[v] /= norm;
    dist = next;
  }

  return perLetter.map((r, idx) => {
    const distinctLegalFamilies = r.startFamSet.size + r.singletonStarts;
    const distinctSpeakableFamilies = r.speakableFamSet.size + r.speakableSingletons;
    const endToStart = r.speakableStarts > 0 ? r.speakableEnds / r.speakableStarts : 0;
    return {
      letter: r.letter,
      legalStarts: r.legalStarts,
      distinctLegalFamilies,
      speakableStarts: r.speakableStarts,
      distinctSpeakableFamilies,
      coreStarts: r.coreStarts,
      speakableEnds: r.speakableEnds,
      endToStartRatio: Number(endToStart.toFixed(2)),
      stationarySharePct: Number((dist[idx] * 100).toFixed(2))
    };
  });
}

const mainRows = analyzeAtMinLength(minLength);
const lengthSweep = {};
for (const ml of [2, 3, 4, 5, 7, 10, 12]) {
  const rows = analyzeAtMinLength(ml);
  const map = {};
  for (const ch of ['x', 'y', 'z', 'q', 'j', 'k', 'v', 'w']) {
    const r = rows.find((x) => x.letter === ch);
    map[ch] = {
      legal: r.legalStarts,
      speakableFamilies: r.distinctSpeakableFamilies,
      core: r.coreStarts
    };
  }
  lengthSweep[ml] = map;
}

if (asJson) {
  console.log(JSON.stringify({ lexiconVersion, stats, minLength, letters: mainRows, lengthSweep }, null, 2));
  process.exit(0);
}

console.log(`WordChain Family-Collapsed Letter Graph Report`);
console.log(`Lexicon: ${lexiconVersion} | Total: ${stats.totalWords.toLocaleString()} words | Families: ${stats.totalFamilies.toLocaleString()} | minLength >= ${minLength}\n`);

const header = [
  'Ltr',
  'Legal',
  'LegalFam',
  'Speakable',
  'SpeakFam',
  'Core(WN)',
  'SpeakEnd',
  'End/Start',
  'Visit%'
].map((h, i) => (i === 0 ? h.padEnd(4) : h.padStart(10))).join(' ');

console.log(header);
console.log('-'.repeat(header.length));

const sorted = [...mainRows].sort((a, b) => b.endToStartRatio - a.endToStartRatio);
for (const r of sorted) {
  console.log(
    [
      r.letter.toUpperCase().padEnd(4),
      String(r.legalStarts).padStart(10),
      String(r.distinctLegalFamilies).padStart(10),
      String(r.speakableStarts).padStart(10),
      String(r.distinctSpeakableFamilies).padStart(10),
      String(r.coreStarts).padStart(10),
      String(r.speakableEnds).padStart(10),
      `${r.endToStartRatio.toFixed(2)}x`.padStart(10),
      `${r.stationarySharePct.toFixed(2)}%`.padStart(10)
    ].join(' ')
  );
}

console.log('\nHard-letter speakable family supply by minWordLength:');
const hCols = ['MinLen', 'X', 'Y', 'Z', 'Q', 'J', 'K', 'V', 'W'];
console.log(hCols.map((c, i) => (i === 0 ? c.padEnd(8) : c.padStart(8))).join(' '));
console.log('-'.repeat(79));
for (const ml of [2, 3, 4, 5, 7, 10, 12]) {
  const row = lengthSweep[ml];
  console.log(
    [
      `${ml}+`.padEnd(8),
      ...['x', 'y', 'z', 'q', 'j', 'k', 'v', 'w'].map((ch) => String(row[ch].speakableFamilies).padStart(8))
    ].join(' ')
  );
}
