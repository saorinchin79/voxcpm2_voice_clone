// Editable list of timed text: transcript segments and subtitle cues.
import { add, h, icon, clear, autosize } from '../ui.js';
import { t } from '../i18n.js';
import { clock } from '../subs.js';

const span = (seg) => `${clock(seg.start)} – ${clock(seg.end)}`;

/**
 * editTimes adds start/end fields and row actions (subtitles); without it only
 * the text is editable (transcripts). onSeek(sec) runs when a time is pressed.
 */
export function createSegmentEditor({ onChange, onSeek, editTimes = false, lang = 'km' }) {
  const list = h('ol', { class: 'segments' });
  let segs = [];
  let rows = [];
  let now = -1;

  function timeField(seg, key) {
    const input = h('input', {
      class: 'input time-input', type: 'number', min: '0', step: '0.1', value: seg[key].toFixed(1),
      'aria-label': t(key === 'start' ? 'segments.start' : 'segments.end'),
    });
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v) || v < 0) { input.value = seg[key].toFixed(1); return; }
      seg[key] = v;
      if (seg.end <= seg.start) seg.end = seg.start + 0.5;
      onChange?.(segs);
    });
    return input;
  }

  function row(seg, i) {
    const text = h('textarea', { class: 'seg-text', rows: '1', lang, 'aria-label': t('segments.text', { time: span(seg) }) });
    text.value = seg.text;
    text.addEventListener('input', () => { seg.text = text.value; autosize(text); onChange?.(segs); });
    const timeBtn = h('button', { type: 'button', class: 'seg-time', title: t('segments.playFrom'), onclick: () => onSeek?.(seg.start) }, span(seg));
    const li = h('li', { class: 'seg-row' }, timeBtn, h('div', null, text,
      editTimes ? h('div', { class: 'seg-tools' },
        timeField(seg, 'start'), h('span', { 'aria-hidden': 'true' }, '–'), timeField(seg, 'end'),
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'icon-btn ghost', title: t('segments.addAfter'), 'aria-label': t('segments.addAfter'), onclick: () => addAfter(i) }, icon('plus', 16)),
        h('button', { type: 'button', class: 'icon-btn ghost', title: t('common.delete'), 'aria-label': t('common.delete'), onclick: () => removeAt(i) }, icon('trash', 16))) : null));
    requestAnimationFrame(() => autosize(text));
    return li;
  }

  function addAfter(i) {
    const prev = segs[i];
    const next = segs[i + 1];
    const start = prev.end;
    const end = next ? Math.max(start + 0.5, Math.min(next.start, start + 2)) : start + 2;
    segs.splice(i + 1, 0, { start, end, text: '' });
    set(segs);
    onChange?.(segs);
    rows[i + 1]?.querySelector('textarea')?.focus();
  }

  function removeAt(i) {
    segs.splice(i, 1);
    set(segs);
    onChange?.(segs);
  }

  function set(next) {
    segs = next;
    clear(list);
    rows = segs.map(row);
    add(list, ...rows);
    now = -1;
  }

  function highlight(pos) {
    let idx = -1;
    for (let i = 0; i < segs.length; i++) if (pos >= segs[i].start && pos < segs[i].end + 0.05) idx = i;
    if (idx === now) return;
    rows[now]?.classList.remove('is-now');
    rows[idx]?.classList.add('is-now');
    now = idx;
  }

  return { el: list, set, get: () => segs, highlight };
}
