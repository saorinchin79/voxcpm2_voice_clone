// Subtitle files: SRT, WebVTT and plain text, in and out. Pure functions.

const pad = (n, w = 2) => String(n).padStart(w, '0');

function stamp(sec, sep) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(r, 3)}`;
}

// A blank line ends a cue in both formats, so cue text may not contain one.
const cueText = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/\n\s*\n+/g, '\n').trim();

const usable = (cues) => cues.filter((c) => cueText(c.text) && c.end > c.start);

export function toSrt(cues) {
  return `${usable(cues).map((c, i) =>
    `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${cueText(c.text)}\n`).join('\n')}`;
}

export function toVtt(cues, note) {
  const head = note ? `WEBVTT\n\nNOTE ${cueText(note).replace(/-->/g, '->')}\n` : 'WEBVTT\n';
  const body = usable(cues).map((c) =>
    `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${cueText(c.text).replace(/-->/g, '->')}\n`).join('\n');
  return `${head}\n${body}`;
}

export function toTxt(cues) {
  return `${usable(cues).map((c) => cueText(c.text)).join('\n')}\n`;
}

function parseStamp(s) {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s);
  if (!m) return Number.NaN;
  const [, h, mm, ss, frac] = m;
  return (Number(h || 0) * 3600) + Number(mm) * 60 + Number(ss) + Number(frac.padEnd(3, '0')) / 1000;
}

/** Read SRT or WebVTT. Returns [{start, end, text}], sorted by start. */
export function parseSubs(source) {
  const text = String(source || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n\s*\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    const start = parseStamp(a);
    const end = parseStamp(b);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const body = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues.toSorted((x, y) => x.start - y.start);
}

/** 0:05, 1:02:03 */
export function clock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
