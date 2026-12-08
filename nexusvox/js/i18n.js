// Two peer UI languages, Khmer and English. Khmer UI shows Khmer digits.
import en from './i18n/en.js';
import km from './i18n/km.js';
import { getPref } from './prefs.js';

const DICTS = { en, km };
const rules = { en: new Intl.PluralRules('en'), km: new Intl.PluralRules('km') };

function initial() {
  const pref = getPref('uiLang');
  if (pref === 'km' || pref === 'en') return pref;
  const list = navigator.languages || [navigator.language || 'en'];
  return list.some((l) => String(l).toLowerCase().startsWith('km')) ? 'km' : 'en';
}

let lang = initial();

export const getLang = () => lang;
const locale = () => (lang === 'km' ? 'km-u-nu-khmr' : 'en');

export function setLang(next) {
  const l = next === 'km' ? 'km' : 'en';
  const changed = l !== lang;
  lang = l;
  document.documentElement.lang = l;
  if (changed) window.dispatchEvent(new CustomEvent('nv:lang'));
}

function lookup(dict, key, n) {
  if (typeof n === 'number') {
    const form = (dict === km ? rules.km : rules.en).select(n);
    if (dict[`${key}_${form}`] !== undefined) return dict[`${key}_${form}`];
    if (dict[`${key}_other`] !== undefined) return dict[`${key}_other`];
  }
  return dict[key];
}

/** t('voice.parts', {n: 3, time: '20 s'}) */
export function t(key, vars) {
  const n = vars && typeof vars.n === 'number' ? vars.n : undefined;
  let s = lookup(DICTS[lang], key, n);
  if (s === undefined) s = lookup(en, key, n);
  if (s === undefined) return key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, name) => {
    if (!(name in vars)) return m;
    const v = vars[name];
    return typeof v === 'number' ? fmtNum(v) : String(v);
  });
}

export function fmtNum(n, opts) {
  return new Intl.NumberFormat(locale(), opts).format(n);
}

export function fmtBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1e9) return `${fmtNum(b / 1e9, { maximumFractionDigits: 1 })} GB`;
  if (b >= 1e6) return `${fmtNum(Math.round(b / 1e6))} MB`;
  if (b >= 1e3) return `${fmtNum(Math.round(b / 1e3))} kB`;
  return `${fmtNum(b)} B`;
}

/** 8 s, 1 min 5 s, 1 h 2 min */
export function fmtDur(sec) {
  // Whole seconds elapsed, as the player clocks show them: a 5.7 s clip reads 5 s next to 0:05.
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s < 60) return t('time.s', { n: Math.max(1, s) });
  if (s < 3600) return t('time.ms', { m: Math.floor(s / 60), s: s % 60 });
  return t('time.hm', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) });
}

export function fmtRelative(ts) {
  const diff = (ts - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86400) return rtf.format(Math.round(diff / 86400), 'day');
  return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(ts);
}

/** Re-translate everything marked with data-i18n* under root. */
export function applyI18n(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const vars = el.dataset.i18nVars ? JSON.parse(el.dataset.i18nVars) : undefined;
    el.textContent = t(el.dataset.i18n, vars);
  }
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  for (const el of root.querySelectorAll('[data-i18n-ph]')) el.setAttribute('placeholder', t(el.dataset.i18nPh));
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.setAttribute('title', t(el.dataset.i18nTitle));
}
