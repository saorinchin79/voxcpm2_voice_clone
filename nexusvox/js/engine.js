// Client for the VoxCPM2 engine behind server.py's /gradio_api proxy.
// Every request is same-origin: the page is cross-origin isolated, and the
// engine's own host sends no CORS headers.

// The proxy answers with these when the engine host is asleep or offline.
const ENGINE_DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

export class EngineError extends Error {
  constructor(kind, message, httpStatus) {
    super(message || kind);
    this.kind = kind;       // offline | failed | auth | aborted
    this.status = httpStatus;
  }
}

/** Send the whole tab to sign-in and come back to where the user was. */
export function bounceToLogin() {
  let win = window;
  try { if (window.top && window.top.location.origin === location.origin) win = window.top; } catch { /* cross-origin parent */ }
  const here = win.location.pathname + win.location.search + win.location.hash;
  win.location.replace(`/login.html?next=${encodeURIComponent(here)}`);
}

function failFor(res, detail) {
  if (res.status === 401) {
    bounceToLogin();
    return new EngineError('auth', 'Session expired', 401);
  }
  if (ENGINE_DOWN.has(res.status)) return new EngineError('offline', '', res.status);
  const plain = String(detail || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  return new EngineError('failed', plain || `HTTP ${res.status}`, res.status);
}

async function call(url, init, signal) {
  try {
    return await fetch(url, { credentials: 'same-origin', ...init, signal });
  } catch (e) {
    if (signal?.aborted) throw new EngineError('aborted');
    throw new EngineError('offline', String(e?.message || e));
  }
}

/** {online, status}. Never throws except to bounce an expired session. */
export async function engineStatus() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const res = await fetch('/gradio_api/info', { credentials: 'same-origin', signal: ctl.signal, cache: 'no-store' });
    if (res.status === 401) { bounceToLogin(); return { online: false, status: 401 }; }
    return { online: res.ok, status: res.status };
  } catch {
    return { online: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** Upload a file to the engine; returns the FileData its endpoints take. */
export async function upload(blob, name, signal) {
  const fd = new FormData();
  fd.append('files', blob, name);
  const res = await call('/gradio_api/upload', { method: 'POST', body: fd }, signal);
  if (!res.ok) throw failFor(res, await res.text().catch(() => ''));
  const [path] = await res.json();
  return { path, meta: { _type: 'gradio.FileData' }, orig_name: name };
}

/** Read the final event of a Gradio SSE stream: {event, data}. */
async function readEvents(res, signal) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let event = '';
  const stop = () => reader.cancel().catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new EngineError('aborted');
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const raw of lines) {
        const line = raw.trim();
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:') && (event === 'complete' || event === 'error')) {
          const text = line.slice(5).trim();
          let data = null;
          try { data = JSON.parse(text); } catch { data = text; }
          return { event, data };
        }
      }
    }
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  if (signal?.aborted) throw new EngineError('aborted');
  throw new EngineError('failed', 'The engine closed the connection without a result');
}

async function runEndpoint(name, data, signal) {
  const res = await call(`/gradio_api/call/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  }, signal);
  if (!res.ok) throw failFor(res, await res.text().catch(() => ''));
  const { event_id: id } = await res.json();
  if (!id) throw new EngineError('failed', 'The engine did not accept the request');
  const stream = await call(`/gradio_api/call/${name}/${id}`, { cache: 'no-store' }, signal);
  if (!stream.ok) throw failFor(stream, await stream.text().catch(() => ''));
  const out = await readEvents(stream, signal);
  if (out.event === 'error') {
    const msg = typeof out.data === 'string' ? out.data : (out.data?.error || out.data?.message || '');
    throw new EngineError('failed', String(msg || 'The engine could not finish this part'));
  }
  return out.data;
}

/**
 * One call to the engine. Returns the WAV it made.
 * ref: FileData of a voice sample or anchor. promptText: its transcript, which
 * switches the engine to exact cloning (it then ignores `control`).
 */
export async function synthesize({ text, control = '', ref = null, promptText = '', cfg = 2, normalize = false, denoise = false, steps = 10, signal }) {
  const usePrompt = Boolean(ref && promptText);
  const data = await runEndpoint('generate',
    [text, usePrompt ? '' : control, ref, usePrompt, usePrompt ? promptText : '', cfg, normalize, denoise, steps], signal);
  const file = Array.isArray(data) ? data[0] : null;
  if (!file || !(file.url || file.path)) throw new EngineError('failed', 'The engine returned no audio');
  // The engine reports an absolute URL on its own host; fetch it through the proxy instead.
  let url = file.url || `/gradio_api/file=${encodeURIComponent(file.path)}`;
  const at = url.indexOf('/gradio_api/');
  if (at > 0) url = url.slice(at);
  const res = await call(url, { cache: 'no-store' }, signal);
  if (!res.ok) throw failFor(res);
  return res.blob();
}

/**
 * The engine's own recogniser (SenseVoice). Quick and needs no download, but
 * it knows Chinese, English, Japanese, Korean and Cantonese only, not Khmer.
 */
export async function recognizeOnEngine(fileData, signal) {
  const data = await runEndpoint('_run_asr_if_needed', [true, fileData], signal);
  const first = Array.isArray(data) ? data[0] : data;
  const text = typeof first === 'string' ? first : first?.value;
  return String(text || '').trim();
}
