// Preferences kept in this browser only. One JSON record, read once, written on change.
const KEY = 'nexusvox.prefs.v1';

const DEFAULTS = {
  uiLang: null,            // null = follow the browser
  theme: null,             // null = follow the system
  navCollapsed: false,
  asrLang: 'km',
  asrModel: { km: 'km-accurate', en: 'whisper-base', zh: 'whisper-small' },
  sampleLang: 'km',
  streamPlayback: true,
  scriptLang: 'km',
  voice: {
    cfg: 2.0,
    steps: 10,
    partPause: 0.25,
    paraPause: 0.6,
    normalize: false,
    denoise: false,
    lock: true,
  },
};

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function merge(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return base;
  for (const k of Object.keys(base)) {
    if (!(k in over)) continue;
    const b = base[k], o = over[k];
    if (b && typeof b === 'object' && !Array.isArray(b)) base[k] = merge(b, o);
    else if (b === null || typeof o === typeof b) base[k] = o;
  }
  return base;
}

const state = merge(clone(DEFAULTS), read());

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: keep in memory */ }
}

function walk(path) {
  const parts = path.split('.');
  let obj = state;
  for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
  return [obj, parts[parts.length - 1]];
}

export function getPref(path) {
  const [obj, k] = walk(path);
  return obj ? obj[k] : undefined;
}

export function setPref(path, value) {
  const [obj, k] = walk(path);
  if (!obj || obj[k] === value) return;
  obj[k] = value;
  save();
  window.dispatchEvent(new CustomEvent('nv:prefs', { detail: { path, value } }));
}

export function defaultPref(path) {
  return path.split('.').reduce((o, k) => (o ? o[k] : undefined), DEFAULTS);
}

export function resetVoicePrefs() {
  state.voice = clone(DEFAULTS.voice);
  save();
  window.dispatchEvent(new CustomEvent('nv:prefs', { detail: { path: 'voice' } }));
}
