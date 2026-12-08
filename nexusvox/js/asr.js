// Speech models that run in this browser, and the one worker that runs them.
import { planChunks } from './chunks.js';
import { buildCues } from './text.js';

const CACHE = 'transformers-cache';
const COMMON = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json'];

/**
 * Each entry is one download. Two languages may share one (Whisper is multilingual).
 * timestamps: whether the model was trained to time its own words. The Khmer
 * fine-tune was not: asked to, it invents English sentences, so it reads short
 * pieces cut at pauses and its text is timed from where the sound is.
 */
export const MODELS = {
  'km-accurate': {
    name: 'Whisper Small Khmer', variant: 'accurate',
    repo: 'uddompang/whisper-small-khmer-v2-onnx',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
    files: ['onnx/encoder_model.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
    bytes: 507.5e6, langs: ['km'], licence: 'Apache-2.0', timestamps: false,
    about: 'https://huggingface.co/seanghay/whisper-small-khmer-v2',
  },
  'km-compact': {
    name: 'Whisper Small Khmer', variant: 'compact',
    repo: 'uddompang/whisper-small-khmer-v2-onnx',
    dtype: 'q8',
    files: ['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
    bytes: 247e6, langs: ['km'], licence: 'Apache-2.0', timestamps: false,
    about: 'https://huggingface.co/seanghay/whisper-small-khmer-v2',
  },
  'whisper-base': {
    name: 'Whisper Base', variant: 'base',
    repo: 'onnx-community/whisper-base',
    dtype: 'q8',
    files: ['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
    bytes: 76.9e6, langs: ['en', 'zh'], licence: 'Apache-2.0', timestamps: true,
    about: 'https://huggingface.co/openai/whisper-base',
  },
  'whisper-small': {
    name: 'Whisper Small', variant: 'small',
    repo: 'onnx-community/whisper-small',
    dtype: 'q8',
    files: ['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'],
    bytes: 249.1e6, langs: ['en', 'zh'], licence: 'Apache-2.0', timestamps: true,
    about: 'https://huggingface.co/openai/whisper-small',
  },
};

export const LANG_MODELS = {
  km: ['km-accurate', 'km-compact'],
  en: ['whisper-base', 'whisper-small'],
  zh: ['whisper-small', 'whisper-base'],
};

export const WHISPER_LANG = { km: 'khmer', en: 'english', zh: 'chinese' };
export const SAMPLE_RATE = 16000;

const fileUrl = (repo, f) => `https://huggingface.co/${repo}/resolve/main/${f}`;

/**
 * Text from a model that cannot time itself: one piece's text, spread over
 * the stretch of the piece that holds sound. Sentences and long phrases each
 * get a share of that time by length, as the reading cues do.
 */
function timeFromSound(segments, chunk) {
  const text = segments.map((x) => x.text).join(' ').trim();
  if (!text) return [];
  const start = chunk.voiceStart / SAMPLE_RATE;
  const end = Math.max(start + 0.3, chunk.voiceEnd / SAMPLE_RATE);
  return buildCues([{ text, start, end, index: 0 }]).map((x) => ({ start: x.start, end: x.end, text: x.text }));
}

async function openCache() {
  if (!('caches' in self)) return null;
  try { return await caches.open(CACHE); } catch { return null; }
}

/** {downloaded, bytes} from what Cache Storage holds for this model. */
export async function modelState(id) {
  const m = MODELS[id];
  const cache = await openCache();
  if (!cache) return { downloaded: false, bytes: 0 };
  let bytes = 0;
  let downloaded = true;
  for (const f of m.files) {
    const res = await cache.match(fileUrl(m.repo, f));
    if (!res) { downloaded = false; continue; }
    bytes += Number(res.headers.get('content-length')) || 0;
  }
  return { downloaded, bytes: downloaded ? (bytes || m.bytes) : bytes };
}

/** Delete a model's files, keeping any another downloaded model still needs. */
export async function removeModel(id) {
  const m = MODELS[id];
  const cache = await openCache();
  if (!cache) return;
  const keep = new Set();
  for (const [otherId, o] of Object.entries(MODELS)) {
    if (otherId === id || !(await modelState(otherId)).downloaded) continue;
    for (const f of [...o.files, ...COMMON]) keep.add(fileUrl(o.repo, f));
  }
  for (const f of [...m.files, ...COMMON]) {
    const url = fileUrl(m.repo, f);
    if (!keep.has(url)) await cache.delete(url);
  }
  if (asr.loadedId === id) asr.stop();
  window.dispatchEvent(new CustomEvent('nv:asr'));
}

class AsrService {
  constructor() {
    this.worker = null;
    this.loadedId = null;
    this.state = 'idle';      // idle | loading | ready | running
    this.seq = 0;
    this.pending = new Map();
    this.progress = null;
  }

  emit() { window.dispatchEvent(new CustomEvent('nv:asr', { detail: { state: this.state, id: this.loadedId } })); }

  ensureWorker() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./asr-worker.js', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (e) => this.onMessage(e.data));
    this.worker.addEventListener('error', (e) => this.failAll(new Error(e.message || 'worker-error')));
    return this.worker;
  }

  onMessage(msg) {
    const job = this.pending.get(msg.id);
    if (!job) return;
    if (msg.type === 'progress' || msg.type === 'file-done') { job.onProgress?.(msg); return; }
    this.pending.delete(msg.id);
    if (msg.type === 'error') job.reject(new Error(msg.message));
    else job.resolve(msg);
  }

  failAll(err) {
    for (const job of this.pending.values()) job.reject(err);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
    this.loadedId = null;
    this.state = 'idle';
    this.emit();
  }

  send(message, onProgress) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      // A Worker's postMessage has no target origin.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      this.ensureWorker().postMessage({ ...message, id });
    });
  }

  /**
   * Download (first time) and load a model. onProgress({loaded, total}) sums
   * every file in flight.
   */
  async load(id, onProgress) {
    if (this.loadedId === id && this.worker) return;
    const m = MODELS[id];
    this.state = 'loading';
    this.loadedId = null;
    this.emit();
    const files = new Map();
    try {
      await this.send({ type: 'load', repo: m.repo, dtype: m.dtype }, (p) => {
        if (p.type === 'progress') files.set(p.file, { loaded: p.loaded, total: p.total });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) { loaded += f.loaded; total += f.total; }
        onProgress?.({ loaded, total });
      });
    } catch (err) {
      this.state = 'idle';
      this.emit();
      throw err;
    }
    this.loadedId = id;
    this.state = 'ready';
    this.emit();
  }

  /**
   * Transcribe 16 kHz mono samples. Long audio is cut at quiet moments and
   * read piece by piece; onChunk({index, total, segments}) reports each piece.
   */
  async transcribe(samples, lang, { onChunk } = {}) {
    if (!this.loadedId) throw new Error('model-not-loaded');
    const { timestamps } = MODELS[this.loadedId];
    const plan = planChunks(samples, SAMPLE_RATE, timestamps ? {} : { maxSec: 8, minSec: 2 });
    const all = [];
    this.state = 'running';
    this.emit();
    try {
      for (let i = 0; i < plan.length; i++) {
        const c = plan[i];
        let segments = [];
        if (!c.silent) {
          const audio = samples.slice(c.start, c.end);
          const res = await this.send({
            type: 'run', audio, language: WHISPER_LANG[lang], timestamps,
            offset: c.start / SAMPLE_RATE, duration: (c.end - c.start) / SAMPLE_RATE,
          });
          segments = timestamps ? res.segments : timeFromSound(res.segments, c);
        }
        all.push(...segments);
        onChunk?.({ index: i, total: plan.length, segments });
      }
    } finally {
      if (this.worker) this.state = 'ready';
      this.emit();
    }
    return all;
  }

  /** Stop whatever runs now. The model leaves memory; files stay downloaded. */
  stop() {
    if (!this.worker) return;
    this.failAll(Object.assign(new Error('stopped'), { code: 'stopped' }));
  }
}

export const asr = new AsrService();
