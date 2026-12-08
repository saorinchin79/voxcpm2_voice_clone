// Settings: preferences, the engine, models and data kept in this browser.
import { add, h, icon, clear, segmented, toast, confirmDialog } from '../ui.js';
import { t, setLang, getLang, fmtBytes } from '../i18n.js';
import { getPref, setPref } from '../prefs.js';
import { engineStatus } from '../engine.js';
import { asr, MODELS, modelState, removeModel } from '../asr.js';
import * as store from '../store.js';
import { modelLabel } from './asr-panel.js';

const CREDITS = [
  ['VoxCPM2', 'OpenBMB', 'Apache-2.0', 'https://github.com/OpenBMB/VoxCPM'],
  ['Whisper', 'OpenAI', 'Apache-2.0', 'https://huggingface.co/openai/whisper-small'],
  ['Whisper Small Khmer v2', 'Seanghay Yath; ONNX by uddompang', 'Apache-2.0', 'https://huggingface.co/seanghay/whisper-small-khmer-v2'],
  ['SenseVoice Small', 'FunAudioLLM', 'Model licence', 'https://huggingface.co/FunAudioLLM/SenseVoiceSmall'],
  ['Transformers.js', 'Hugging Face', 'Apache-2.0', 'https://github.com/huggingface/transformers.js'],
  ['ONNX Runtime Web', 'Microsoft', 'MIT', 'https://github.com/microsoft/onnxruntime'],
  ['lamejs', 'Zhuker', 'LGPL-3.0', 'https://github.com/zhuker/lamejs'],
  ['Atkinson Hyperlegible Next', 'Braille Institute', 'OFL-1.1', 'https://fonts.google.com/specimen/Atkinson+Hyperlegible+Next'],
  ['Battambang', 'Danh Hong', 'OFL-1.1', 'https://fonts.google.com/specimen/Battambang'],
];

const DATA = [
  { store: 'history', key: 'history' },
  { store: 'transcripts', key: 'transcripts' },
  { store: 'voices', key: 'voices' },
  { store: 'subtitles', key: 'subtitles' },
];

const card = (titleKey, body, id) => h('section', { class: 'panel panel-pad', id },
  h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: titleKey })), body);

const row = (labelKey, control, helpKey) => h('div', { class: 'field' },
  h('span', { class: 'field-label', i18n: labelKey }), control,
  helpKey ? h('p', { class: 'help', i18n: helpKey }) : null);

export function create() {
  const prefsBody = h('div', { class: 'stack' });
  const engineBody = h('div');
  const modelsBody = h('div');
  const storageBody = h('div');
  const dataBody = h('div', { class: 'rows' });

  const el = h('div', null,
    h('header', { class: 'page-head settings-head' }, h('div', null,
      h('h1', { class: 'page-title', tabindex: '-1', i18n: 'settings.title' }),
      h('p', { class: 'page-lede', i18n: 'settings.lede' }))),
    h('div', { class: 'settings' },
      card('settings.prefs', prefsBody),
      card('engine.title', engineBody),
      card('settings.models', modelsBody),
      card('settings.storage', storageBody),
      card('settings.data', dataBody),
      card('settings.credits', h('ul', { class: 'credits' }, CREDITS.map(([name, by, licence, url]) => h('li', null,
        h('span', null, h('a', { href: url, target: '_blank', rel: 'noopener' }, name), h('span', { class: 'muted' }, ` ${by}`)),
        h('span', { class: 'badge' }, licence)))), 'credits')));

  function renderPrefs() {
    add(clear(prefsBody), 
      row('shell.language', segmented({
        label: t('shell.language'), value: getLang(),
        items: [{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }],
        onChange: (v) => { setPref('uiLang', v); setLang(v); },
      })),
      row('settings.theme', segmented({
        label: t('settings.theme'), value: getPref('theme') || 'system',
        items: [{ value: 'system', label: t('settings.themeSystem') }, { value: 'light', label: t('settings.themeLight') }, { value: 'dark', label: t('settings.themeDark') }],
        onChange: (v) => setPref('theme', v === 'system' ? null : v),
      })),
      row('settings.asrLang', segmented({
        label: t('settings.asrLang'), value: getPref('asrLang'),
        items: [{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'English' }, { value: 'zh', label: '中文' }],
        onChange: (v) => setPref('asrLang', v),
      }), 'settings.asrLangHelp'));
  }

  async function renderEngine() {
    add(clear(engineBody), h('div', { class: 'verdict', dataset: { state: 'busy' } }, h('span', { class: 'verdict-body', i18n: 'engine.checking' })));
    const r = await engineStatus();
    const key = r.online ? 'engine.online' : 'engine.offline';
    add(clear(engineBody), 
      h('div', { class: 'verdict', dataset: { state: r.online ? 'ok' : 'err' } }, h('div', { class: 'verdict-body' },
        h('b', { i18n: key }), ' ', h('span', { i18n: `${key}Detail` }))),
      h('p', { class: 'help', style: { marginTop: '10px' }, i18n: 'settings.engineAbout' }),
      h('p', { class: 'help', style: { marginTop: '6px' }, i18n: 'engine.privacy' }),
      h('button', { type: 'button', class: 'btn btn-sm', style: { marginTop: '12px' }, onclick: renderEngine }, icon('refresh', 16), h('span', { i18n: 'engine.checkAgain' })));
  }

  async function renderModels() {
    const rows = [];
    for (const id of Object.keys(MODELS)) {
      const m = MODELS[id];
      const st = await modelState(id);
      const loaded = asr.loadedId === id;
      const running = loaded && asr.state === 'running';
      let status = t('settings.modelAbsent');
      if (st.downloaded) status = t('settings.modelStored', { size: fmtBytes(st.bytes || m.bytes) });
      else if (loaded) status = t('settings.modelSessionOnly');
      else if (st.bytes > 0) status = t('settings.modelPartial', { size: fmtBytes(st.bytes) });
      const actions = h('div', { class: 'cluster' });
      if (loaded) {
        add(actions, h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { asr.stop(); toast(t('settings.unloaded')); } },
          icon('stop', 14), h('span', { i18n: running ? 'common.stop' : 'settings.unload' })));
      }
      if (st.downloaded || st.bytes > 0) {
        add(actions, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: running, onclick: async () => {
          const ok = await confirmDialog({ title: t('asr.removeTitle', { name: modelLabel(id) }), body: t('asr.removeBody', { size: fmtBytes(st.bytes || m.bytes) }), confirm: t('asr.remove'), danger: true });
          if (ok) { await removeModel(id); renderModels(); }
        } }, icon('trash', 16), h('span', { i18n: 'asr.remove' })));
      }
      rows.push(h('div', { class: 'model-row' },
        h('div', null,
          h('div', { class: 'model-name' }, modelLabel(id),
            loaded ? h('span', { class: running ? 'badge badge-live' : 'badge badge-ok', i18n: running ? 'settings.running' : 'settings.loaded' }) : null),
          h('div', { class: 'model-meta' },
            h('span', null, m.langs.map((l) => t(`lang.${l}`)).join(', ')),
            h('span', null, status))),
        actions));
    }
    add(clear(modelsBody), ...rows, h('p', { class: 'help', style: { marginTop: '12px' }, i18n: 'settings.modelsHelp' }));
  }

  async function renderStorage() {
    const est = await store.estimate().catch(() => null);
    const counts = await Promise.all(DATA.map(async (d) => {
      try { return [await store.count(d.store), await store.sizeOf(d.store)]; } catch { return [0, 0]; }
    }));
    clear(storageBody);
    if (est) {
      add(storageBody, 
        h('dl', { class: 'kv' },
          h('dt', { i18n: 'settings.used' }), h('dd', null, fmtBytes(est.usage)),
          h('dt', { i18n: 'settings.available' }), h('dd', null, fmtBytes(Math.max(0, est.quota - est.usage)))),
        h('div', { class: 'switch-row', style: { marginTop: '16px' } },
          h('div', null,
            h('div', { class: 'switch-label', i18n: est.persisted ? 'settings.persisted' : 'settings.notPersisted' }),
            h('p', { class: 'help', i18n: 'settings.persistHelp' })),
          est.persisted ? null : h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
            const ok = await store.persist();
            toast(t(ok ? 'settings.persistOk' : 'settings.persistNo'));
            renderStorage();
          } }, h('span', { i18n: 'settings.persist' }))));
    } else {
      add(storageBody, h('p', { class: 'help', i18n: 'settings.noEstimate' }));
    }
    clear(dataBody);
    DATA.forEach((d, i) => {
      const [n, bytes] = counts[i];
      add(dataBody, h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', i18n: `settings.data.${d.key}` }),
          h('div', { class: 'row-meta' }, h('span', null, t('settings.items', { n })), h('span', null, fmtBytes(bytes)))),
        h('button', { type: 'button', class: 'btn btn-sm btn-danger', disabled: !n, onclick: async () => {
          const ok = await confirmDialog({
            title: t('settings.clearTitle', { what: t(`settings.data.${d.key}`) }),
            body: t('settings.clearBody', { n }), confirm: t('settings.clear'), danger: true,
          });
          if (!ok) return;
          await store.clearStore(d.store);
          toast(t('settings.cleared'));
          renderStorage();
        } }, h('span', { i18n: 'settings.clear' }))));
    });
  }

  window.addEventListener('nv:asr', () => { if (!el.hidden) renderModels(); });
  window.addEventListener('nv:store', () => { if (!el.hidden) renderStorage(); });
  window.addEventListener('nv:prefs', (e) => {
    if ((e.detail.path === 'asrLang' || e.detail.path === 'theme') && !el.hidden) renderPrefs();
  });

  renderPrefs();
  return {
    el,
    show() { renderEngine(); renderModels(); renderStorage(); renderPrefs(); },
    lang() { renderPrefs(); renderEngine(); renderModels(); renderStorage(); },
  };
}
