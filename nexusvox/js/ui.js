// Small DOM helpers, the icon set, toasts and dialogs. No framework.
import { t } from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * h('button', {class: 'btn', onclick: fn, 'aria-label': '…'}, 'text', childNode)
 * Strings become text nodes; nothing is ever parsed as HTML.
 */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'i18n') { el.dataset.i18n = v; el.textContent = t(v, attrs.i18nVars); }
      else if (k === 'i18nVars') el.dataset.i18nVars = JSON.stringify(v);
      else if (k === 'i18nAria') { el.dataset.i18nAria = v; el.setAttribute('aria-label', t(v)); }
      else if (k === 'i18nPh') { el.dataset.i18nPh = v; el.setAttribute('placeholder', t(v)); }
      else if (k === 'i18nTitle') { el.dataset.i18nTitle = v; el.setAttribute('title', t(v)); }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'open' || k === 'selected' || k === 'multiple') el[k] = Boolean(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

/**
 * Append children by h()'s rules. Use this, not Element.append: the DOM call
 * writes a conditional child that came out null as the text "null".
 */
export function add(parent, ...children) {
  append(parent, children);
  return parent;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// Line icons drawn for NexusVox: 24-unit grid, 1.8 stroke, round caps.
const ICONS = {
  voice: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
  transcribe: '<path d="M5 6h14M5 11h9M5 16h6"/><path d="M17 13.5a2.5 2.5 0 0 1 5 0V16a2.5 2.5 0 0 1-5 0z"/><path d="M15.5 17.5a4 4 0 0 0 8 0"/>',
  subtitles: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 15h4M13 15h4M7 11.5h2M11 11.5h6"/>',
  cut: '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8.2 8.3 20 16M8.2 15.7 20 8"/>',
  dub: '<path d="M4 6h8M8 4v2M5.5 6c.5 3 2.6 5.5 5.5 6.5M10.5 6c-.6 3-2.6 5.6-5.5 6.8"/><path d="m13 20 3.5-8 3.5 8M14.2 17.3h4.6"/>',
  docs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  sheets: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  collapse: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M15 10l-2 2 2 2"/>',
  expand: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M13 10l2 2-2 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  paste: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 3.5h6v3H9zM9 12h6M9 16h4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  refresh: '<path d="M20 11A8 8 0 0 0 5.6 6.6L4 8M4 4v4h4M4 13a8 8 0 0 0 14.4 4.4L20 16M20 20v-4h-4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  // Static markup from the table above, never user input.
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

let toastHost = null;
export function toast(message, kind = 'info', ms = 3200) {
  if (!toastHost) toastHost = document.getElementById('toasts');
  if (!toastHost) return;
  const el = h('div', { class: 'toast', dataset: { kind } }, message);
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

function dialogShell(title, bodyNodes, actions) {
  const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
    h('form', { method: 'dialog', class: 'dialog-body' },
      h('h2', { class: 'dialog-title', id: 'dlg-title' }, title),
      bodyNodes,
      h('div', { class: 'dialog-actions' }, actions)));
  document.body.appendChild(dlg);
  return dlg;
}

/** Resolves true when the confirm button is used. */
export function confirmDialog({ title, body, confirm, cancel, danger = false }) {
  return new Promise((resolve) => {
    const dlg = dialogShell(title,
      body ? h('p', { class: 'small', style: { color: 'var(--ink-2)' } }, body) : null,
      [
        h('button', { class: 'btn', value: 'cancel' }, cancel || t('common.cancel')),
        h('button', { class: danger ? 'btn btn-primary btn-danger-solid' : 'btn btn-primary', value: 'ok' }, confirm),
      ]);
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok');
      dlg.remove();
    });
    dlg.showModal();
  });
}

/** Resolves to the entered text, or null when cancelled. */
export function promptDialog({ title, label, value = '', confirm, maxLength = 80 }) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'input', value, maxlength: maxLength, 'aria-label': label, required: true });
    const dlg = dialogShell(title,
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input),
      [
        h('button', { class: 'btn', value: 'cancel', formnovalidate: true }, t('common.cancel')),
        h('button', { class: 'btn btn-primary', value: 'ok' }, confirm),
      ]);
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok' ? input.value.trim() : null);
      dlg.remove();
    });
    dlg.showModal();
    input.select();
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function autosize(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

/** File name safe on every OS, from the first words of a text. */
export function fileStem(text, fallback = 'nexusvox') {
  const words = String(text || '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim().slice(0, 40).trim();
  return words || fallback;
}

/** A radio-like segmented control. items: [{value, label, sub?}] */
export function segmented({ items, value, onChange, label, fill = false, role = 'radiogroup' }) {
  const root = h('div', { class: fill ? 'seg fill' : 'seg', role, 'aria-label': label });
  const itemRole = role === 'tablist' ? 'tab' : 'radio';
  const stateAttr = role === 'tablist' ? 'aria-selected' : 'aria-checked';
  const buttons = items.map((it) => h('button', {
    type: 'button', class: 'seg-btn', role: itemRole, dataset: { value: it.value },
    disabled: it.disabled,
  }, it.label, it.sub ? h('small', null, it.sub) : null));
  const set = (v) => {
    for (const b of buttons) {
      const on = b.dataset.value === String(v);
      b.setAttribute(stateAttr, on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    }
  };
  for (const b of buttons) {
    b.addEventListener('click', () => { set(b.dataset.value); onChange(b.dataset.value); });
    b.addEventListener('keydown', (e) => {
      const i = buttons.indexOf(b);
      let j = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % buttons.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + buttons.length) % buttons.length;
      if (j < 0) return;
      e.preventDefault();
      buttons[j].focus();
      buttons[j].click();
    });
  }
  root.append(...buttons);
  set(value);
  root.setValue = set;
  return root;
}

export function switchControl({ checked, onChange, label, id }) {
  const sw = h('button', { type: 'button', class: 'switch', role: 'switch', id, 'aria-checked': checked ? 'true' : 'false', 'aria-label': label });
  sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    onChange(on);
  });
  sw.setChecked = (on) => sw.setAttribute('aria-checked', on ? 'true' : 'false');
  return sw;
}

/** Labelled slider with a live value, end labels and one line of help. */
export function rangeField({ label, min, max, step, value, onChange, ends, help, format = (v) => String(v) }) {
  const out = h('span', { class: 'range-value' }, format(value));
  const input = h('input', { type: 'range', class: 'range', min, max, step, value, 'aria-label': label });
  const paint = () => {
    const pct = ((Number(input.value) - min) / (max - min)) * 100;
    input.style.setProperty('--fill', `${pct}%`);
    out.textContent = format(Number(input.value));
    input.setAttribute('aria-valuetext', format(Number(input.value)));
  };
  input.addEventListener('input', () => { paint(); onChange(Number(input.value)); });
  paint();
  const field = h('div', { class: 'field' },
    h('div', { class: 'field-label' }, h('span', { class: 'grow' }, label), out),
    input,
    ends ? h('div', { class: 'range-ends', 'aria-hidden': 'true' }, h('span', null, ends[0]), h('span', null, ends[1])) : null,
    help ? h('p', { class: 'help' }, help) : null);
  field.setValue = (v) => { input.value = v; paint(); };
  return field;
}

/** Wire a drop zone + hidden file input. Calls onFile(file). */
export function dropzone(el, input, onFile) {
  const over = (on) => el.classList.toggle('is-over', on);
  el.addEventListener('dragover', (e) => { e.preventDefault(); over(true); });
  el.addEventListener('dragleave', () => over(false));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    over(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) onFile(f);
  });
}

export const MEDIA_ACCEPT = 'audio/*,video/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba,.webm,.mp4,.m4v,.mov,.mkv,.3gp,.amr,.wma,.aiff,.aif,.caf';
