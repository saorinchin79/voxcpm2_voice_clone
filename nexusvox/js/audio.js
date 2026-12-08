// Audio in and out: WAV parsing and writing, decoding any file the browser can
// play, joining parts, MP3 encoding, and microphone recording.

const LAME_URL = 'https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js';

/** Read a RIFF/WAVE file. Returns {sampleRate, samples} with channels averaged to mono. */
export function parseWav(arrayBuffer) {
  const v = new DataView(arrayBuffer);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (v.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let fmt = null;
  let dataAt = -1;
  let dataLen = 0;
  let o = 12;
  while (o + 8 <= v.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') {
      let format = v.getUint16(o + 8, true);
      if (format === 0xFFFE && size >= 26) format = v.getUint16(o + 32, true);
      fmt = { format, channels: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
    } else if (id === 'data') {
      dataAt = o + 8;
      dataLen = Math.min(size, v.byteLength - dataAt); // streaming writers leave a placeholder size
      break;
    }
    o += 8 + size + (size & 1);
  }
  if (!fmt || dataAt < 0 || !fmt.channels || !fmt.rate) throw new Error('WAV file has no audio data');
  const { format, channels, rate, bits } = fmt;
  // Resolve the reader first: an encoding we cannot read should say so, not
  // fail later on a nonsense frame count.
  const read = sampleReader(v, format, bits);
  const bytes = bits / 8;
  const frames = Math.floor(dataLen / (bytes * channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < channels; c++) acc += read(dataAt + (i * channels + c) * bytes);
    out[i] = acc / channels;
  }
  return { sampleRate: rate, samples: out };
}

function sampleReader(v, format, bits) {
  if (format === 3 && bits === 32) return (p) => v.getFloat32(p, true);
  if (format === 3 && bits === 64) return (p) => v.getFloat64(p, true);
  if (format !== 1) throw new Error(`Unsupported WAV encoding (${format})`);
  if (bits === 16) return (p) => v.getInt16(p, true) / 32768;
  if (bits === 8) return (p) => (v.getUint8(p) - 128) / 128;
  if (bits === 24) return (p) => ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608);
  if (bits === 32) return (p) => v.getInt32(p, true) / 2147483648;
  throw new Error(`Unsupported WAV bit depth (${bits})`);
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples, sampleRate) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const put = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  put(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7FFF), true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export function mixdown(audioBuffer) {
  const ch = audioBuffer.numberOfChannels;
  if (ch === 1) return new Float32Array(audioBuffer.getChannelData(0));
  const out = new Float32Array(audioBuffer.length);
  for (let c = 0; c < ch; c++) {
    const d = audioBuffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / ch;
  }
  return out;
}

/**
 * Decode any audio or video file the browser can play into mono samples at
 * `rate`. decodeAudioData on an OfflineAudioContext resamples to the
 * context's rate, so no separate resampler is needed.
 */
export async function decodeToMono(blob, rate) {
  const data = await blob.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, rate);
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(data);
  } catch {
    const err = new Error('undecodable');
    err.code = 'undecodable';
    throw err;
  }
  return mixdown(decoded);
}

/** Join parts with silence: gaps[i] seconds after part i (none after the last). */
export function joinParts(parts, rate, gaps) {
  let total = 0;
  parts.forEach((p, i) => { total += p.length + (i < parts.length - 1 ? Math.round((gaps[i] || 0) * rate) : 0); });
  const out = new Float32Array(total);
  let at = 0;
  parts.forEach((p, i) => {
    out.set(p, at);
    at += p.length + (i < parts.length - 1 ? Math.round((gaps[i] || 0) * rate) : 0);
  });
  return out;
}

/** Loudest absolute sample in each of `buckets` equal slices. */
export function peaks(samples, buckets) {
  const out = new Float32Array(buckets);
  const step = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * step);
    const to = Math.min(samples.length, Math.floor((b + 1) * step));
    let m = 0;
    for (let i = from; i < to; i++) {
      const a = Math.abs(samples[i]);
      if (a > m) m = a;
    }
    out[b] = m;
  }
  return out;
}

export function rms(samples) {
  let acc = 0;
  for (let i = 0; i < samples.length; i++) acc += samples[i] * samples[i];
  return Math.sqrt(acc / Math.max(1, samples.length));
}

let lamePromise = null;
function loadLame() {
  if (window.lamejs) return Promise.resolve();
  if (!lamePromise) {
    lamePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LAME_URL;
      s.crossOrigin = 'anonymous';
      s.addEventListener('load', () => resolve());
      s.addEventListener('error', () => { lamePromise = null; reject(new Error('mp3-encoder-unavailable')); });
      document.head.appendChild(s);
    });
  }
  return lamePromise;
}

/** Mono MP3 at 128 kbps. Yields to the page every few hundred frames. */
export async function encodeMp3(samples, sampleRate) {
  await loadLame();
  const enc = new window.lamejs.Mp3Encoder(1, sampleRate, 128);
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  const chunks = [];
  const block = 1152;
  for (let i = 0; i < pcm.length; i += block) {
    const out = enc.encodeBuffer(pcm.subarray(i, i + block));
    if (out.length) chunks.push(new Uint8Array(out));
    if (i % (block * 400) === 0) await new Promise((r) => { setTimeout(r, 0); });
  }
  const tail = enc.flush();
  if (tail.length) chunks.push(new Uint8Array(tail));
  return new Blob(chunks, { type: 'audio/mpeg' });
}

const RECORDER_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

/**
 * Microphone recorder with a level meter and an automatic stop.
 * raw: turn off echo cancelling, noise suppression and gain control, which
 * colour a voice sample; leave them on for transcription.
 */
export class Recorder {
  constructor({ maxSeconds, raw = false, onLevel, onTick, onStop }) {
    Object.assign(this, { maxSeconds, raw, onLevel, onTick, onStop });
    this.chunks = [];
    this.state = 'idle';
  }

  async start() {
    const audio = this.raw
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
      : { channelCount: 1 };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio });
    const type = RECORDER_TYPES.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    this.rec = type ? new MediaRecorder(this.stream, { mimeType: type }) : new MediaRecorder(this.stream);
    this.chunks = [];
    this.rec.addEventListener('dataavailable', (e) => { if (e.data?.size) this.chunks.push(e.data); });
    this.rec.addEventListener('stop', () => this.finish());
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    const buf = new Float32Array(this.analyser.fftSize);
    const loop = () => {
      if (this.state !== 'recording') return;
      this.analyser.getFloatTimeDomainData(buf);
      if (this.onLevel) this.onLevel(Math.min(1, rms(buf) * 4));
      this.raf = requestAnimationFrame(loop);
    };
    this.started = performance.now();
    this.state = 'recording';
    this.rec.start(1000);
    this.raf = requestAnimationFrame(loop);
    this.timer = setInterval(() => {
      const sec = (performance.now() - this.started) / 1000;
      if (this.onTick) this.onTick(sec);
      if (sec >= this.maxSeconds) this.stop();
    }, 200);
  }

  stop() {
    if (this.state !== 'recording') return;
    this.state = 'stopping';
    this.rec.stop();
  }

  cancel() {
    this.cancelled = true;
    if (this.state === 'recording') this.rec.stop();
    else this.release();
  }

  finish() {
    const seconds = (performance.now() - this.started) / 1000;
    const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' });
    this.release();
    if (!this.cancelled && this.onStop) this.onStop(blob, seconds);
  }

  release() {
    this.state = 'idle';
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    if (this.stream) for (const tr of this.stream.getTracks()) tr.stop();
    if (this.ctx) this.ctx.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
  }
}

/**
 * Plays parts the moment they arrive, back to back with the same pauses the
 * finished file will have. Create it inside the click that starts a run, so
 * the browser lets it make sound.
 */
export class StreamPlayer {
  constructor() {
    this.ctx = new AudioContext();
    this.ctx.resume().catch(() => {});
    this.at = 0;
    this.items = [];
  }

  /** timelineStart: where this part begins in the finished file, in seconds. */
  enqueue(samples, rate, timelineStart, index) {
    if (!this.ctx) return;
    const buf = this.ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.at < now + 0.05) this.at = now + 0.05;
    src.start(this.at);
    this.items.push({ src, ctxStart: this.at, timelineStart, duration: buf.duration, index });
    this.at += buf.duration;
  }

  /** Silence after the part just queued. */
  gap(seconds) { this.at += seconds; }

  /** {position, index} of what is audible now, or null when nothing is. */
  now() {
    if (!this.ctx) return null;
    const t = this.ctx.currentTime;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (t >= it.ctxStart) {
        const into = t - it.ctxStart;
        if (into > it.duration) return i === this.items.length - 1 ? null : { position: it.timelineStart + it.duration, index: it.index, gap: true };
        return { position: it.timelineStart + into, index: it.index };
      }
    }
    return null;
  }

  stop() {
    for (const it of this.items) { try { it.src.stop(); } catch { /* not started */ } }
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
    this.items = [];
  }
}
