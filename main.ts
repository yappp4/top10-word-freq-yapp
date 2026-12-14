// SPDX-License-Identifier: MIT
// Fastest Top-10 Word Frequency Sprint in Node.
//
// Design: one pass over the raw bytes, no per-word string allocation for
// the common case.
//  - Words of at most 10 letters are packed base-32 (5 bits per letter,
//    digits 1..26) into an exact integer key (< 2^50) and counted in a
//    custom open-addressing hash table over typed arrays. Equality is
//    the full packed key, so distinct words never merge.
//  - Longer words go to a second open-addressing table keyed by a
//    sampled hash plus length, but a hit is only counted after a full
//    byte-for-byte comparison (Buffer.compare), so hash collisions
//    between different long words are resolved exactly.
//  - The top 10 are selected in one pass over the distinct entries,
//    ordered by count descending, then word ascending (byte order).
//    Numeric keys are decoded back to letters only for candidates that
//    can reach the top 10.
// Both tables grow (rehash, doubling) before their load factor passes
// 3/4, so no input size or distinct-word count can fill a table.

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const inName = readdirSync(inputDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(join(inputDir, inName));
const n = buf.length;

// ---- numeric table for words of <= 10 letters ----
let cap = 1024;
while (cap < n / 8) cap <<= 1;
if (cap > 1048576) cap = 1048576;
let mask = cap - 1;
let keys = new Float64Array(cap); // 0 = empty slot; packed keys are >= 1
let counts = new Int32Array(cap);
let slots = new Int32Array(cap); // indices of occupied slots, insertion order
let slotCount = 0;

function growNumeric() {
  const oldKeys = keys, oldCounts = counts, oldSlots = slots, oldCount = slotCount;
  cap <<= 1;
  mask = cap - 1;
  keys = new Float64Array(cap);
  counts = new Int32Array(cap);
  slots = new Int32Array(cap);
  slotCount = 0;
  for (let s = 0; s < oldCount; s++) {
    const key = oldKeys[oldSlots[s]];
    const h = Math.imul(key, 2654435761);
    let idx = (h ^ (h >>> 16)) & mask;
    while (keys[idx] !== 0) idx = (idx + 1) & mask;
    keys[idx] = key;
    counts[idx] = oldCounts[oldSlots[s]];
    slots[slotCount++] = idx;
  }
}

// ---- byte table for words longer than 10 letters (allocated lazily) ----
let lcap = 0, lmask = 0;
let lstarts = null, llens = null, lcounts = null, lhashes = null, lslots = null;
let lslotCount = 0;

function initLong() {
  lcap = 4096;
  while (lcap < n / 64) lcap <<= 1;
  if (lcap > 262144) lcap = 262144;
  lmask = lcap - 1;
  lstarts = new Int32Array(lcap).fill(-1);
  llens = new Int32Array(lcap);
  lcounts = new Int32Array(lcap);
  lhashes = new Uint32Array(lcap);
  lslots = new Int32Array(lcap);
}

function growLong() {
  const oStarts = lstarts, oLens = llens, oCounts = lcounts, oHashes = lhashes;
  const oSlots = lslots, oCount = lslotCount;
  lcap <<= 1;
  lmask = lcap - 1;
  lstarts = new Int32Array(lcap).fill(-1);
  llens = new Int32Array(lcap);
  lcounts = new Int32Array(lcap);
  lhashes = new Uint32Array(lcap);
  lslots = new Int32Array(lcap);
  lslotCount = 0;
  for (let s = 0; s < oCount; s++) {
    const o = oSlots[s];
    const h = oHashes[o];
    let idx = ((h ^ (h >>> 16)) >>> 0) & lmask;
    const step = ((h >>> 8) & lmask) | 1;
    while (lstarts[idx] !== -1) idx = (idx + step) & lmask;
    lstarts[idx] = oStarts[o];
    llens[idx] = oLens[o];
    lcounts[idx] = oCounts[o];
    lhashes[idx] = h;
    lslots[lslotCount++] = idx;
  }
}

// ---- single scan over the bytes; a word is a maximal run of a-z ----
let i = 0;
while (i < n) {
  let c = buf[i];
  if (c < 97 || c > 122) { i++; continue; }
  const start = i;
  let key = 0;
  let len = 0;
  do {
    key = key * 32 + (c - 96);
    i++;
    len++;
    c = i < n ? buf[i] : 0;
  } while (c >= 97 && c <= 122);

  if (len <= 10) {
    const h = Math.imul(key, 2654435761);
    let idx = (h ^ (h >>> 16)) & mask;
    for (;;) {
      const k = keys[idx];
      if (k === key) { counts[idx]++; break; }
      if (k === 0) {
        if (slotCount * 4 > cap * 3) {
          growNumeric();
          const h2 = Math.imul(key, 2654435761);
          idx = (h2 ^ (h2 >>> 16)) & mask;
          while (keys[idx] !== 0) idx = (idx + 1) & mask;
        }
        keys[idx] = key;
        counts[idx] = 1;
        slots[slotCount++] = idx;
        break;
      }
      idx = (idx + 1) & mask;
    }
    continue;
  }

  // Long word: sampled hash for bucketing, full byte compare for equality.
  if (!lstarts) initLong();
  let h = Math.imul(len, 2654435761);
  h = Math.imul(h ^ buf[start], 16777619);
  h = Math.imul(h ^ buf[i - 1], 16777619);
  h = Math.imul(h ^ buf[start + (len >> 1)], 16777619);
  h = Math.imul(h ^ buf[start + (len >> 2)], 16777619);
  h = Math.imul(h ^ buf[start + ((len * 3) >> 2)], 16777619);
  if (len > 32) {
    h = Math.imul(h ^ buf[start + 16], 16777619);
    h = Math.imul(h ^ buf[i - 17], 16777619);
  }
  let idx = (h ^ (h >>> 16)) & lmask;
  const step = ((h >>> 8) & lmask) | 1;
  for (;;) {
    const st = lstarts[idx];
    if (st === -1) {
      if (lslotCount * 4 > lcap * 3) {
        growLong();
        idx = (h ^ (h >>> 16)) & lmask;
        const step2 = ((h >>> 8) & lmask) | 1;
        while (lstarts[idx] !== -1) idx = (idx + step2) & lmask;
      }
      lstarts[idx] = start;
      llens[idx] = len;
      lcounts[idx] = 1;
      lhashes[idx] = h;
      lslots[lslotCount++] = idx;
      break;
    }
    if (lhashes[idx] === (h >>> 0) && llens[idx] === len &&
        buf.compare(buf, start, i, st, st + len) === 0) {
      lcounts[idx]++;
      break;
    }
    idx = (idx + step) & lmask;
  }
}

// ---- top 10: count descending, then word ascending ----
function decodeKey(key) {
  let len = 0, t = key;
  while (t > 0) { len++; t = Math.floor(t / 32); }
  const chars = new Array(len);
  t = key;
  for (let j = len - 1; j >= 0; j--) {
    chars[j] = String.fromCharCode(96 + (t % 32));
    t = Math.floor(t / 32);
  }
  return chars.join('');
}

const best = []; // [word, count], kept sorted, at most 10
function consider(word, count) {
  if (best.length === 10) {
    const last = best[9];
    if (count < last[1] || (count === last[1] && word > last[0])) return;
  }
  let j = best.length;
  while (j > 0 && (best[j - 1][1] < count ||
      (best[j - 1][1] === count && best[j - 1][0] > word))) j--;
  best.splice(j, 0, [word, count]);
  if (best.length > 10) best.length = 10;
}

for (let s = 0; s < slotCount; s++) {
  const idx = slots[s];
  const count = counts[idx];
  if (best.length === 10 && count < best[9][1]) continue;
  consider(decodeKey(keys[idx]), count);
}
for (let s = 0; s < lslotCount; s++) {
  const idx = lslots[s];
  const count = lcounts[idx];
  if (best.length === 10 && count < best[9][1]) continue;
  consider(buf.toString('latin1', lstarts[idx], lstarts[idx] + llens[idx]), count);
}

mkdirSync(outputDir, { recursive: true });
const outName = inName.slice(0, -3) + '.out';
writeFileSync(
  join(outputDir, outName),
  best.length ? best.map(([w, c]) => w + ' ' + c).join('\n') + '\n' : '',
);
