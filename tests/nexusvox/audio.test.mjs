// node --test 'tests/nexusvox/*.test.mjs'
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeWav, joinParts, parseWav, peaks, rms } from '../../nexusvox/js/audio.js';

/** Build a RIFF/WAVE file from chunks: [{id, bytes, size?}]. Odd sizes get their pad byte. */
function riff(chunks) {
  const total = 12 + chunks.reduce((n, c) => n + 8 + c.bytes.length + (c.bytes.length & 1), 0);
  const buf = new Uint8Array(total);
  const v = new DataView(buf.buffer);
  const tag = (o, s) => { for (let i = 0; i < 4; i++) buf[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF');
  v.setUint32(4, total - 8, true);
  tag(8, 'WAVE');
  let o = 12;
  for (const c of chunks) {
    tag(o, c.id);
    v.setUint32(o + 4, c.size ?? c.bytes.length, true);
    buf.set(c.bytes, o + 8);
    o += 8 + c.bytes.length + (c.bytes.length & 1);
  }
  return buf.buffer;
}

function fmtChunk({ format = 1, channels = 1, rate = 16000, bits = 16, extensible = false }) {
  const v = new DataView(new ArrayBuffer(extensible ? 40 : 16));
  v.setUint16(0, extensible ? 0xFFFE : format, true);
  v.setUint16(2, channels, true);
  v.setUint32(4, rate, true);
  v.setUint32(8, (rate * channels * bits) / 8, true);
  v.setUint16(12, (channels * bits) / 8, true);
  v.setUint16(14, bits, true);
  if (extensible) {
    v.setUint16(16, 22, true);       // extension size
    v.setUint16(18, bits, true);     // valid bits
    v.setUint16(24, format, true);   // first two bytes of the sub-format GUID
  }
  return { id: 'fmt ', bytes: new Uint8Array(v.buffer) };
}

function dataChunk(bytesPer, values, write, size) {
  const v = new DataView(new ArrayBuffer(values.length * bytesPer));
  values.forEach((x, i) => { write(v, i * bytesPer, x); });
  return { id: 'data', bytes: new Uint8Array(v.buffer), size };
}

const i16 = (v, o, x) => v.setInt16(o, x, true);
const put24 = (v, o, x) => { v.setUint8(o, x & 0xFF); v.setUint8(o + 1, (x >> 8) & 0xFF); v.setUint8(o + 2, (x >> 16) & 0xFF); };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('encodeWav and parseWav round-trip 16-bit mono', async () => {
  const input = Float32Array.from([-1, -0.5, 0, 0.25, 0.999, 1.5, -2]);
  const blob = encodeWav(input, 48000);
  assert.equal(blob.type, 'audio/wav');
  const buf = await blob.arrayBuffer();
  assert.equal(buf.byteLength, 44 + input.length * 2);
  const v = new DataView(buf);
  assert.equal(v.getUint32(4, true), 36 + input.length * 2);
  assert.equal(v.getUint32(28, true), 96000, 'byte rate');
  const { sampleRate, samples } = parseWav(buf);
  assert.equal(sampleRate, 48000);
  // Positives are written scaled by 32767 and read back over 32768: within two steps.
  const clipped = [-1, -0.5, 0, 0.25, 0.999, 1, -1];
  clipped.forEach((x, i) => { near(samples[i], x, 2 / 32768); });
});

test('parseWav averages stereo to mono', () => {
  const buf = riff([fmtChunk({ channels: 2 }), dataChunk(2, [1000, 3000, -32768, 32767], i16)]);
  const { samples } = parseWav(buf);
  assert.equal(samples.length, 2);
  near(samples[0], 2000 / 32768);
  near(samples[1], -0.5 / 32768);
});

test('parseWav reads 8, 24 and 32-bit PCM and float', () => {
  const u8 = parseWav(riff([fmtChunk({ bits: 8 }), dataChunk(1, [0, 128, 255], (v, o, x) => v.setUint8(o, x))]));
  assert.deepEqual([...u8.samples], [-1, 0, 127 / 128]);

  const s24 = parseWav(riff([fmtChunk({ bits: 24 }), dataChunk(3, [0x7FFFFF, -0x800000, -1, 1], put24)]));
  [8388607 / 8388608, -1, -1 / 8388608, 1 / 8388608].forEach((x, i) => { near(s24.samples[i], x, 1e-9); });

  const s32 = parseWav(riff([fmtChunk({ bits: 32 }), dataChunk(4, [2147483647, -2147483648], (v, o, x) => v.setInt32(o, x, true))]));
  near(s32.samples[0], 1, 1e-6);
  near(s32.samples[1], -1, 1e-9);

  const f32 = parseWav(riff([fmtChunk({ format: 3, bits: 32 }), dataChunk(4, [0.5, -0.25], (v, o, x) => v.setFloat32(o, x, true))]));
  assert.deepEqual([...f32.samples], [0.5, -0.25]);

  const f64 = parseWav(riff([fmtChunk({ format: 3, bits: 64 }), dataChunk(8, [0.125, -1], (v, o, x) => v.setFloat64(o, x, true))]));
  assert.deepEqual([...f64.samples], [0.125, -1]);
});

test('parseWav follows the extensible header to its real encoding', () => {
  const { samples, sampleRate } = parseWav(riff([
    fmtChunk({ extensible: true, rate: 44100 }),
    dataChunk(2, [16384], i16),
  ]));
  assert.equal(sampleRate, 44100);
  near(samples[0], 0.5);
});

test('parseWav skips unknown chunks, padding included', () => {
  const list = { id: 'LIST', bytes: Uint8Array.from([1, 2, 3]) }; // odd size: one pad byte follows
  const { samples } = parseWav(riff([fmtChunk({}), list, dataChunk(2, [-16384, 8192], i16)]));
  assert.deepEqual([...samples], [-0.5, 0.25]);
});

test('parseWav reads a stream whose data size was never filled in', () => {
  const { samples } = parseWav(riff([fmtChunk({}), dataChunk(2, [100, 200, 300], i16, 0xFFFFFFFF)]));
  assert.equal(samples.length, 3);
});

test('parseWav names what it cannot read', () => {
  assert.throws(() => parseWav(new ArrayBuffer(4)), /Not a WAV file/);
  assert.throws(() => parseWav(new TextEncoder().encode('RIFF....AVI LIST').buffer), /Not a WAV file/);
  assert.throws(() => parseWav(riff([fmtChunk({})])), /no audio data/);
  assert.throws(() => parseWav(riff([fmtChunk({ channels: 0 }), dataChunk(2, [1], i16)])), /no audio data/);
  assert.throws(() => parseWav(riff([fmtChunk({ format: 0x55 }), dataChunk(2, [1], i16)])), /Unsupported WAV encoding \(85\)/);
  assert.throws(() => parseWav(riff([fmtChunk({ bits: 12 }), dataChunk(2, [1], i16)])), /Unsupported WAV bit depth \(12\)/);
  assert.throws(() => parseWav(riff([fmtChunk({ bits: 0 }), dataChunk(2, [1], i16)])), /Unsupported WAV bit depth \(0\)/);
});

test('joinParts puts the requested silence between parts only', () => {
  const out = joinParts([Float32Array.from([1, 1]), Float32Array.from([2, 2, 2])], 4, [0.5, 9]);
  assert.deepEqual([...out], [1, 1, 0, 0, 2, 2, 2]);
  assert.deepEqual([...joinParts([Float32Array.from([1])], 4, [])], [1]);
});

test('peaks and rms measure loudness', () => {
  assert.deepEqual([...peaks(Float32Array.from([0, -0.5, 0.25, 1]), 2)], [0.5, 1]);
  near(rms(new Float32Array(100).fill(0.5)), 0.5);
  assert.equal(rms(new Float32Array(0)), 0);
});
