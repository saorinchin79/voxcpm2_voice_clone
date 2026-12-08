// Speech recognition off the main thread: transformers.js Whisper on ONNX Runtime Web (WASM).
// Model files come from huggingface.co once and stay in the browser's Cache Storage.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

env.allowLocalModels = false;
const wasm = env.backends?.onnx?.wasm;
if (wasm) wasm.numThreads = Math.max(1, Math.min(8, (self.navigator.hardwareConcurrency || 4) - 1));

let asr = null;
let loadedKey = '';

// A worker posts to the page that made it: there is no target origin to give.
// oxlint-disable-next-line unicorn/require-post-message-target-origin
const post = (m) => self.postMessage(m);

async function load({ id, repo, dtype }) {
  const key = JSON.stringify([repo, dtype]);
  if (asr && loadedKey === key) { post({ type: 'ready', id }); return; }
  if (asr) {
    await asr.dispose?.();
    asr = null;
    loadedKey = '';
  }
  asr = await pipeline('automatic-speech-recognition', repo, {
    dtype,
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress') post({ type: 'progress', id, file: p.file, loaded: p.loaded || 0, total: p.total || 0 });
      else if (p.status === 'done') post({ type: 'file-done', id, file: p.file });
    },
  });
  loadedKey = key;
  post({ type: 'ready', id });
}

async function run({ id, audio, language, offset, duration, timestamps = true }) {
  if (!asr) throw new Error('model-not-loaded');
  // Without timestamps the whole piece comes back as one text (handled below).
  const out = await asr(audio, { language, task: 'transcribe', ...(timestamps ? { return_timestamps: true } : {}) });
  const segments = [];
  for (const c of out.chunks || []) {
    const text = String(c.text || '').trim();
    if (!text) continue;
    const [a, b] = c.timestamp || [];
    const start = offset + Math.min(duration, Math.max(0, a ?? 0));
    const end = offset + Math.min(duration, b ?? duration);
    segments.push({ start, end: Math.max(end, start + 0.2), text });
  }
  if (!segments.length && String(out.text || '').trim()) {
    segments.push({ start: offset, end: offset + duration, text: String(out.text).trim() });
  }
  post({ type: 'result', id, segments });
}

self.addEventListener('message', async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') await load(msg);
    else if (msg.type === 'run') await run(msg);
  } catch (err) {
    post({ type: 'error', id: msg.id, message: String(err?.message || err) });
  }
});
