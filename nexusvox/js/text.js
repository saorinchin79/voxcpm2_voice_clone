// Text handling for speech and subtitles. Pure functions: the unit tests run this file in Node.

export const TEXT_LIMIT = 5000;     // user-perceived characters (graphemes) per run
export const CHARS_PER_SEC = 14;    // speaking rate the engine settles at, in UTF-16 units
export const MAX_PART = 406;        // UTF-16 units per engine call: 29 s of speech, the proven ceiling
export const FIRST_PART_MAX = 160;  // a shorter first part, so streamed playback starts sooner
export const CUE_MAX = 84;          // graphemes a subtitle cue may hold before it is split
const CUE_GROUP = 42;               // target size of the word groups a long sentence becomes

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter('km', { granularity: 'word' });

const ENDS = new Set(['!', '?', '។', '៕', '।', '。', '！', '？']);
const CLOSERS = new Set(['"', "'", ')', ']', '»', '”', '’', '」', '』', '）']);
const KHMER = 'ក-៿᧠-᧿';
const KHMER_GAP = new RegExp(`([${KHMER}])[ \\t]+(?=[${KHMER}])`, 'g');

export function graphemeCount(s) {
  let n = 0;
  for (const _ of graphemes.segment(String(s || ''))) n++;
  return n;
}

export function graphemeSlice(s, max) {
  let out = '';
  let n = 0;
  for (const { segment } of graphemes.segment(String(s || ''))) {
    if (n >= max) break;
    out += segment;
    n++;
  }
  return out;
}

export function estimateSeconds(text) {
  return String(text || '').length / CHARS_PER_SEC;
}

const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/** Text as the engine should receive it: no zero-width marks, single spaces. */
export function forEngine(s) {
  return collapse(String(s || '').replace(/[​⁠﻿]/g, ''));
}

/**
 * Sentences, in order, with their end marks. A full stop ends a sentence only
 * when followed by a space, a closing quote or the end, so 3.14 stays whole.
 * Line breaks also end a sentence.
 */
export function splitSentences(text) {
  const s = String(text || '');
  const out = [];
  const n = s.length;
  let start = 0;
  let i = 0;
  while (i < n) {
    const ch = s[i];
    const next = s[i + 1];
    const isEnd = ch === '\n' || ENDS.has(ch) ||
      (ch === '.' && (i + 1 >= n || /\s/.test(next) || CLOSERS.has(next)));
    if (!isEnd) { i++; continue; }
    let j = i + 1;
    while (j < n && (ENDS.has(s[j]) || s[j] === '.' || CLOSERS.has(s[j]))) j++;
    const piece = collapse(s.slice(start, j));
    if (piece) out.push(piece);
    start = j;
    i = j;
  }
  const tail = collapse(s.slice(start));
  if (tail) out.push(tail);
  return out;
}

/** Break a run of graphemes into pieces of at most `max` UTF-16 units. */
export function hardSplit(s, max) {
  const out = [];
  let cur = '';
  for (const { segment } of graphemes.segment(s)) {
    if (cur && cur.length + segment.length > max) { out.push(cur); cur = ''; }
    cur += segment;
  }
  if (cur) out.push(cur);
  return out;
}

/** Split one over-long sentence at word boundaries (Khmer has no spaces between words). */
export function splitAtWords(s, max) {
  const out = [];
  let cur = '';
  for (const { segment } of words.segment(s)) {
    if (segment.length > max) {
      if (cur.trim()) out.push(cur);
      cur = '';
      out.push(...hardSplit(segment, max));
      continue;
    }
    if (cur && (cur + segment).length > max) {
      out.push(cur);
      cur = segment.trimStart();
    } else {
      cur += segment;
    }
  }
  if (cur.trim()) out.push(cur);
  return out.map(collapse).filter(Boolean);
}

/**
 * Split a text into the parts the engine reads one call at a time.
 * Blank lines separate paragraphs; a part never crosses one, and the last
 * part of each paragraph carries paraEnd so the player can pause longer.
 * Whole sentences are packed together up to `max`. The first part may be
 * capped lower (`firstMax`) to start streamed playback sooner, but a single
 * sentence is only ever cut at words when it exceeds `max`.
 */
export function splitParts(raw, { max = MAX_PART, firstMax = max } = {}) {
  const text = forEngineKeepBreaks(raw);
  const paras = text.split(/\n[^\S\n]*\n/).map((p) => p.trim()).filter(Boolean);
  const parts = [];
  const cap = () => (parts.length === 0 ? firstMax : max);
  for (const para of paras) {
    let cur = '';
    const flush = () => {
      if (cur) parts.push({ text: collapse(cur), paraEnd: false });
      cur = '';
    };
    for (const sentence of splitSentences(para)) {
      const pieces = sentence.length > max ? splitAtWords(sentence, max) : [sentence];
      for (const piece of pieces) {
        const joined = cur ? `${cur} ${piece}` : piece;
        if (cur && joined.length > cap()) {
          flush();
          cur = piece;
        } else {
          cur = joined;
        }
      }
    }
    flush();
    if (parts.length) parts[parts.length - 1].paraEnd = true;
  }
  return parts;
}

function forEngineKeepBreaks(s) {
  return String(s || '').replace(/\r\n?/g, '\n').replace(/[​⁠﻿]/g, '');
}

/**
 * Subtitle cues for spoken parts. parts: [{text, start, end}] in seconds.
 * Each part becomes one cue per sentence; a sentence longer than CUE_MAX
 * graphemes becomes word groups of about CUE_GROUP. Time inside a part is
 * shared out by grapheme count, which tracks speaking time closely enough
 * for reading along.
 */
export function buildCues(parts) {
  const cues = [];
  for (const part of parts) {
    const pieces = [];
    for (const sentence of splitSentences(part.text)) {
      if (graphemeCount(sentence) <= CUE_MAX) pieces.push(sentence);
      else pieces.push(...groupWords(sentence, CUE_GROUP));
    }
    if (!pieces.length) continue;
    const weights = pieces.map((p) => Math.max(1, graphemeCount(p)));
    const total = weights.reduce((a, b) => a + b, 0);
    const span = Math.max(0, part.end - part.start);
    let at = part.start;
    pieces.forEach((text, i) => {
      const end = i === pieces.length - 1 ? part.end : at + (span * weights[i]) / total;
      cues.push({ start: round3(at), end: round3(end), text, part: part.index });
      at = end;
    });
  }
  return cues;
}

function groupWords(sentence, target) {
  const out = [];
  let cur = '';
  let n = 0;
  for (const { segment } of words.segment(sentence)) {
    const g = graphemeCount(segment);
    if (cur.trim() && n + g > target) {
      out.push(collapse(cur));
      cur = '';
      n = 0;
    }
    cur += segment;
    n += g;
  }
  if (cur.trim()) out.push(collapse(cur));
  return out;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Whisper writes spaces between Khmer words. Khmer leaves words unspaced and
 * uses a space as a pause mark, so turn word gaps into zero-width spaces:
 * the text reads naturally and still wraps between words.
 */
export function khmerTidy(s) {
  return String(s || '').replace(KHMER_GAP, '$1​').replace(/[ \t]{2,}/g, ' ').trim();
}

export function hasKhmer(s) {
  return new RegExp(`[${KHMER}]`).test(String(s || ''));
}
