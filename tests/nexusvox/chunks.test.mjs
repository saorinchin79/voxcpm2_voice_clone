// node --test 'tests/nexusvox/*.test.mjs'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planChunks } from '../../nexusvox/js/chunks.js';

const RATE = 16000;
const MAX_SEC = 28;

/** A 220 Hz tone, silent inside each [from, to) second range of `quiet`. */
function signal(sec, quiet = []) {
  const out = new Float32Array(Math.round(sec * RATE));
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = quiet.some(([a, b]) => t >= a && t < b) ? 0 : 0.3 * Math.sin(2 * Math.PI * 220 * t);
  }
  return out;
}

function assertCovers(chunks, length) {
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, length);
  for (let i = 0; i + 1 < chunks.length; i++) assert.equal(chunks[i].end, chunks[i + 1].start);
  for (const c of chunks) {
    assert.ok(c.end > c.start);
    assert.ok((c.end - c.start) / RATE <= MAX_SEC + 0.02, `chunk of ${(c.end - c.start) / RATE} s`);
  }
}

test('nothing in, nothing out', () => {
  assert.deepEqual(planChunks(new Float32Array(0), RATE), []);
});

const bounds = (chunks) => chunks.map(({ start, end, silent }) => ({ start, end, silent }));

test('a short recording is one chunk', () => {
  const s = signal(10);
  assert.deepEqual(bounds(planChunks(s, RATE)), [{ start: 0, end: s.length, silent: false }]);
  assert.deepEqual(bounds(planChunks(new Float32Array(RATE * 5), RATE)), [{ start: 0, end: RATE * 5, silent: true }]);
});

test('each chunk knows where its sound starts and ends', () => {
  const [c] = planChunks(signal(10, [[0, 2], [7, 10]]), RATE);
  // Speech runs 2–7 s; the span is padded by 0.1 s on each side.
  assert.ok(Math.abs(c.voiceStart / RATE - 1.9) <= 0.021, `voice starts at ${c.voiceStart / RATE}`);
  assert.ok(Math.abs(c.voiceEnd / RATE - 7.1) <= 0.021, `voice ends at ${c.voiceEnd / RATE}`);
  const [full] = planChunks(signal(4), RATE);
  assert.equal(full.voiceStart, 0);
  assert.equal(full.voiceEnd, full.end);
});

test('short pieces for models that cannot time themselves still cut at pauses', () => {
  const pauses = [[5, 5.6], [11, 11.6], [18, 18.6]];
  const s = signal(24, pauses);
  const chunks = planChunks(s, RATE, { maxSec: 12, minSec: 4 });
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok((c.end - c.start) / RATE <= 12.02);
  for (const c of chunks.slice(0, -1)) {
    const at = c.end / RATE;
    assert.ok(pauses.some(([a, b]) => at > a && at < b), `cut at ${at} s is not in a pause`);
  }
});

test('long recordings are cut inside pauses', () => {
  const gaps = [[20, 21.5], [44, 45.5]];
  const s = signal(70, gaps);
  const chunks = planChunks(s, RATE);
  assert.equal(chunks.length, 3);
  assertCovers(chunks, s.length);
  chunks.slice(0, -1).forEach((c, i) => {
    const at = c.end / RATE;
    assert.ok(at > gaps[i][0] && at < gaps[i][1], `cut at ${at} s is outside the pause ${gaps[i]}`);
  });
  assert.ok(chunks.every((c) => !c.silent));
});

test('without pauses the cuts fall at the limit', () => {
  const s = signal(70);
  const chunks = planChunks(s, RATE);
  assert.equal(chunks.length, 3);
  assertCovers(chunks, s.length);
});

test('a stretch of silence is marked so it can be skipped', () => {
  const s = signal(60, [[20, 50]]);
  const chunks = planChunks(s, RATE);
  assertCovers(chunks, s.length);
  const silent = chunks.filter((c) => c.silent);
  assert.equal(silent.length, 1);
  assert.ok(silent[0].start / RATE >= 20 && silent[0].end / RATE <= 50);
  assert.ok(!chunks[0].silent && !chunks.at(-1).silent);
});
