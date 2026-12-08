// Spoken language + speech model, shared by Transcribe and Subtitles.
import { add, h, icon, clear, segmented, toast, confirmDialog } from '../ui.js';
import { t, fmtBytes } from '../i18n.js';
import { getPref, setPref } from '../prefs.js';
import { asr, MODELS, LANG_MODELS, modelState, removeModel } from '../asr.js';

export function modelLabel(id) {
  const m = MODELS[id];
  return `${m.name}, ${t(`model.variant.${m.variant}`)} (${fmtBytes(m.bytes)})`;
}

function lang() {
  const l = getPref('asrLang');
  return LANG_MODELS[l] ? l : 'km';
}

export function createAsrPanel({ onChange } = {}) {
  const st = { downloaded: false, bytes: 0, busy: false, loaded: 0, total: 0, error: '' };
  const langSection = h('div', { class: 'section' });
  const modelSection = h('div', { class: 'section' });
  const el = h('div', { class: 'panel side-panel' }, langSection, modelSection);

  const modelId = () => {
    const id = getPref(`asrModel.${lang()}`);
    return LANG_MODELS[lang()].includes(id) ? id : LANG_MODELS[lang()][0];
  };
  const locked = () => asr.state === 'running' || st.busy;

  function renderLang() {
    clear(langSection);
    const seg = segmented({
      label: t('asr.language'), fill: true, value: lang(),
      items: [{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }, { value: 'zh', label: '中文' }],
      onChange: (v) => { setPref('asrLang', v); renderLang(); check(); onChange?.(); },
    });
    for (const b of seg.querySelectorAll('button')) b.disabled = locked();
    const select = h('select', { class: 'select', i18nAria: 'asr.model', disabled: locked() },
      LANG_MODELS[lang()].map((id) => h('option', { value: id, selected: id === modelId() }, modelLabel(id))));
    select.addEventListener('change', () => { setPref(`asrModel.${lang()}`, select.value); renderLang(); check(); onChange?.(); });
    const m = MODELS[modelId()];
    add(langSection, 
      h('h2', { class: 'section-title', i18n: 'asr.language' }),
      seg,
      h('div', { class: 'field', style: { marginTop: '16px' } },
        h('label', { class: 'field-label', i18n: 'asr.model' }),
        select,
        h('p', { class: 'help' }, t(`model.about.${modelId()}`), ' ',
          h('span', null, t('asr.licence', { licence: m.licence })), ' ',
          h('a', { href: m.about, target: '_blank', rel: 'noopener' }, t('asr.aboutModel')))));
  }

  function renderModel() {
    clear(modelSection);
    const id = modelId();
    const m = MODELS[id];
    const loadedHere = asr.loadedId === id;
    let state = 'warn';
    let key = 'asr.notDownloaded';
    if (st.busy) { state = 'busy'; key = 'asr.downloading'; }
    else if (loadedHere) { state = 'ok'; key = 'asr.loaded'; }
    else if (st.downloaded) { state = 'ok'; key = 'asr.downloaded'; }
    const pct = st.total ? Math.round((st.loaded / st.total) * 100) : 0;
    // "Stored" only when every file is: a private window loads the model but
    // cannot keep its largest file, and must not be told it can.
    let note = null;
    if (!st.busy && st.downloaded) note = t('asr.onDevice', { size: fmtBytes(st.bytes || m.bytes) });
    else if (!st.busy && loadedHere) note = t('asr.sessionOnly');
    const verdict = h('div', { class: 'verdict', dataset: { state } }, h('div', { class: 'verdict-body' },
      h('b', null, t(key, { pct })),
      note ? h('span', null, ' ', note) : null));
    const progress = st.busy
      ? h('div', { class: st.total ? 'progress' : 'progress is-indeterminate', style: { marginTop: '10px' } }, h('span', { style: { width: `${pct}%` } }))
      : null;
    const actions = h('div', { class: 'cluster', style: { marginTop: '12px' } });
    if (!st.downloaded && !loadedHere) {
      add(actions, h('button', { type: 'button', class: 'btn btn-primary btn-block', disabled: st.busy || asr.state === 'running', onclick: download },
        icon('download', 18), h('span', null, t('asr.download', { size: fmtBytes(m.bytes) }))));
    } else if (!st.busy) {
      add(actions, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: asr.state === 'running', onclick: remove },
        icon('trash', 16), h('span', { i18n: 'asr.remove' })));
    }
    add(modelSection, 
      h('h2', { class: 'section-title', i18n: 'asr.modelTitle' }),
      verdict, progress, actions,
      st.error ? h('p', { class: 'help', style: { color: 'var(--err)', marginTop: '8px' } }, st.error) : null,
      h('p', { class: 'help', style: { marginTop: '12px' }, i18n: 'asr.privacy' }));
  }

  async function check() {
    const r = await modelState(modelId());
    st.downloaded = r.downloaded;
    st.bytes = r.bytes;
    renderModel();
    onChange?.();
  }

  async function download() {
    st.busy = true;
    st.error = '';
    st.loaded = 0;
    st.total = 0;
    renderLang();
    renderModel();
    onChange?.();
    // A large model reports progress thousands of times: draw at most once a frame.
    let frame = 0;
    try {
      await asr.load(modelId(), ({ loaded, total }) => {
        st.loaded = loaded;
        st.total = total;
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (st.busy) renderModel(); });
      });
      toast(t('asr.readyToast'));
    } catch (err) {
      if (err.code !== 'stopped') st.error = t('asr.downloadFailed');
    } finally {
      st.busy = false;
      renderLang();
      await check();
    }
  }

  async function remove() {
    const m = MODELS[modelId()];
    const ok = await confirmDialog({
      title: t('asr.removeTitle', { name: modelLabel(modelId()) }),
      body: t('asr.removeBody', { size: fmtBytes(m.bytes) }), confirm: t('asr.remove'), danger: true,
    });
    if (!ok) return;
    await removeModel(modelId());
    await check();
  }

  window.addEventListener('nv:asr', () => { renderLang(); renderModel(); onChange?.(); });

  renderLang();
  renderModel();
  check();

  return {
    el,
    lang,
    modelId,
    isReady: () => asr.loadedId === modelId() || st.downloaded,
    isBusy: () => st.busy,
    refresh() { renderLang(); check(); },
  };
}
