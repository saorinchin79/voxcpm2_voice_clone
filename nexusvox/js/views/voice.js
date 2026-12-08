// Voice: text to speech. The home page.
import { add, h, icon, clear, toast, confirmDialog, promptDialog, downloadBlob, fileStem, segmented, switchControl, rangeField, dropzone, MEDIA_ACCEPT } from '../ui.js';
import { t, fmtNum, fmtDur, fmtRelative } from '../i18n.js';
import { getPref, setPref, resetVoicePrefs } from '../prefs.js';
import { TEXT_LIMIT, MAX_PART, FIRST_PART_MAX, graphemeCount, graphemeSlice, splitParts, estimateSeconds, buildCues, khmerTidy } from '../text.js';
import { parseWav, encodeWav, decodeToMono, joinParts, encodeMp3, Recorder, StreamPlayer } from '../audio.js';
import { toSrt, toVtt } from '../subs.js';
import { WavePlayer } from '../player.js';
import { engineStatus, upload, synthesize, recognizeOnEngine, EngineError } from '../engine.js';
import { asr, modelState, MODELS, SAMPLE_RATE } from '../asr.js';
import * as store from '../store.js';

// Described voices from the studio's Khmer persona set: same names, same descriptions,
// so a voice picked here sounds like the one picked in the Create tab.
const PERSONAS = [
  { name: 'Sokha', tag: 'clear', gender: 'f', desc: 'Khmer female voice, calm and clear, natural mid pitch, neutral broadcast delivery' },
  { name: 'Chantha', tag: 'warm', gender: 'f', desc: 'Khmer female voice, warm and gentle, soft and reassuring, unhurried pace' },
  { name: 'Davi', tag: 'bright', gender: 'f', desc: 'Khmer female voice, young and bright, cheerful and upbeat, lively pace' },
  { name: 'Kanha', tag: 'news', gender: 'f', desc: 'Khmer female voice, professional news anchor, crisp articulation, authoritative and neutral' },
  { name: 'Sophea', tag: 'story', gender: 'f', desc: 'Khmer female voice, soft storytelling tone, intimate and immersive, slow and expressive' },
  { name: 'Mealea', tag: 'doc', gender: 'f', desc: 'Khmer female voice, mature and composed, documentary narration, measured and thoughtful' },
  { name: 'Dara', tag: 'warm', gender: 'm', desc: 'Khmer male voice, warm and friendly, natural conversational tone, relaxed pace' },
  { name: 'Vuthy', tag: 'deep', gender: 'm', desc: 'Khmer male voice, deep and calm, authoritative and grounded, slow steady delivery' },
  { name: 'Rithi', tag: 'energetic', gender: 'm', desc: 'Khmer male voice, young and energetic, enthusiastic and fast-paced, upbeat' },
  { name: 'Piseth', tag: 'news', gender: 'm', desc: 'Khmer male voice, professional news anchor, clear and neutral, confident broadcast delivery' },
  { name: 'Sarith', tag: 'elder', gender: 'm', desc: 'Khmer male voice, elderly and wise, slow and thoughtful, gentle gravelly warmth' },
  { name: 'Kosal', tag: 'narrator', gender: 'm', desc: 'Khmer male voice, smooth narrator, rich and even tone, cinematic and unhurried' },
];

const SAMPLES = [
  { key: 'story', text: 'នៅមាត់ទន្លេមេគង្គ មានក្មេងប្រុសម្នាក់ឈ្មោះ វិចិត្រ។ រៀងរាល់ល្ងាច គេអង្គុយមើលទូកនេសាទត្រឡប់មកវិញ ហើយស្រមៃចង់ឃើញសមុទ្រធំ។ ថ្ងៃមួយ ជីតារបស់គេប្រាប់ថា៖ ទឹកទន្លេនេះហូរទៅដល់សមុទ្រ ដូច្នេះក្តីសុបិនរបស់ចៅ ក៏នឹងទៅដល់ដែរ។' },
  { key: 'greeting', text: 'សួស្តី! សូមស្វាគមន៍មកកាន់ NexusVox។ គ្រាន់តែវាយ ឬបិទភ្ជាប់អត្ថបទ ជ្រើសរើសសំឡេង ហើយចុចប៊ូតុងបង្កើតសំឡេង។ អ្នកអាចស្តាប់ ទាញយក និងប្រើវាក្នុងវីដេអូរបស់អ្នកបានភ្លាមៗ។' },
  { key: 'weather', text: 'ព្យាករណ៍អាកាសធាតុសម្រាប់ថ្ងៃស្អែក។ រាជធានីភ្នំពេញមានពពកច្រើន ហើយអាចមានភ្លៀងធ្លាក់នៅពេលរសៀល។ សីតុណ្ហភាពខ្ពស់បំផុត សាមសិបបួនអង្សាសេ។ សូមយកឆ័ត្រតាមខ្លួន ប្រសិនបើអ្នកចេញក្រៅ។' },
  { key: 'heritage', text: 'រៀងរាល់រដូវវស្សា ទឹកទន្លេមេគង្គឡើងខ្ពស់ ហើយរុញទន្លេសាបឱ្យហូរបញ្ច្រាសចូលទៅក្នុងបឹងទន្លេសាប។ បាតុភូតដ៏កម្រនេះ ធ្វើឱ្យបឹងរីកធំជាងមុនច្រើនដង និងផ្តល់ជម្រកដល់ត្រីរាប់រយប្រភេទ។ នៅពេលទឹកស្រកវិញ ប្រជាជនប្រារព្ធពិធីបុណ្យអុំទូក ដើម្បីអរគុណដល់ទន្លេ។' },
];

const SCRIPTS = {
  km: 'ខ្ញុំកំពុងថតសំឡេងរបស់ខ្ញុំ នៅក្នុងបន្ទប់ស្ងាត់មួយ។ ថ្ងៃនេះមេឃស្រឡះល្អ ហើយខ្ញុំមានអារម្មណ៍រីករាយណាស់។ ខ្ញុំនិយាយយឺតៗ និងច្បាស់ៗ ដើម្បីឱ្យសំឡេងនេះស្តាប់ទៅធម្មជាតិ។',
  en: "I'm recording my voice in a quiet room. The sky is clear today and I feel calm and happy. I'm speaking slowly and clearly so this sample sounds natural.",
};

// The Ctrl+Enter hint is only worth showing where there is a keyboard and mouse.
const KEYBOARD = window.matchMedia('(pointer: fine)');
const PROMPT_MAX = 200;
const STYLE_MAX = 160;
const SAMPLE_MAX_SEC = 30;
const DRAFT_KEY = 'nexusvox.draft';

// Voice lock: the first finished part of a described or standard voice becomes the
// reference for every later part, so one speaker reads the whole text. Kept for the
// session, keyed by the voice choice.
const anchors = new Map();          // key -> {file, text}
const uploadedVoices = new Map();   // saved voice id -> FileData

const prefOf = (k) => getPref(`voice.${k}`);
const fmt1 = (x) => fmtNum(x, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtSec = (x) => t('common.seconds', { n: Number(x.toFixed(2)) });
const gapAfter = (run, i) => (run.parts[i].paraEnd ? run.settings.paraPause : run.settings.partPause);
const fmtMB = (b) => `${fmtNum(Math.round(b / 1e6))} MB`;
const dlButton = (label, fn) => h('button', { type: 'button', class: 'btn btn-sm', onclick: fn }, icon('download', 16), label);

async function ensureUploaded(sample, signal) {
  if (!sample.file) sample.file = await upload(sample.wav, 'voice-sample.wav', signal);
  return sample.file;
}

/** Keep the first part of a result as a saved voice, so a voice you like survives the session. */
async function keepVoice(rec) {
  const name = await promptDialog({ title: t('voice.keepTitle'), label: t('voice.voiceName'), value: rec.voice, confirm: t('common.save') });
  if (!name) return;
  const { sampleRate, samples } = parseWav(await rec.wav.arrayBuffer());
  const end = Math.min(samples.length, Math.round(rec.firstPart.end * sampleRate));
  await store.put('voices', {
    id: store.uid(), createdAt: Date.now(), name, sample: encodeWav(samples.slice(0, end), sampleRate),
    duration: end / sampleRate, transcript: rec.firstPart.text, style: '', source: 'kept',
  });
  toast(t('voice.voiceSaved', { name }));
}

export function create(_ctx) {
  const s = {
    mode: 'read',              // read | clone
    voice: 'standard',         // standard | describe | saved
    prompt: PERSONAS[0].desc,
    savedId: null,
    saved: [],
    sample: null,              // {wav, samples, duration, name, file?}
    transcript: '',
    style: '',
    consent: false,
    engine: 'unknown',         // unknown | checking | online | offline
    run: null,
    result: null,
  };

  // ── Page head ──────────────────────────────────────────────────────────
  const enginePill = h('button', { type: 'button', class: 'pill', dataset: { state: 'checking' }, onclick: () => checkEngine() },
    h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'pill-text' }));
  const head = h('header', { class: 'page-head' },
    h('div', null,
      h('h1', { class: 'page-title', tabindex: '-1', i18n: 'voice.title' }),
      h('p', { class: 'page-lede', i18n: 'voice.lede' })),
    enginePill);

  // ── Text sheet ─────────────────────────────────────────────────────────
  const modeTabs = segmented({
    role: 'tablist', label: t('voice.modeLabel'), value: s.mode,
    items: [{ value: 'read', label: t('voice.modeRead') }, { value: 'clone', label: t('voice.modeClone') }],
    onChange: (v) => { s.mode = v; renderVoicePanel(); refresh(); },
  });
  const editor = h('textarea', { class: 'editor', id: 'nv-text', i18nPh: 'voice.placeholder', i18nAria: 'voice.textLabel', spellcheck: 'false' });
  const counter = h('span', { class: 'counter' });
  const partsPill = h('span', { class: 'status-pill' });
  const pasteBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, icon('paste', 18), h('span', { i18n: 'voice.paste' }));
  const clearBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, icon('close', 18), h('span', { i18n: 'common.clear' }));
  const sheet = h('section', { class: 'sheet', 'aria-label': t('voice.textLabel') },
    h('div', { class: 'sheet-head' }, modeTabs),
    editor,
    h('div', { class: 'sheet-foot' }, counter, partsPill, h('span', { class: 'grow' }), pasteBtn, clearBtn));

  const starter = h('div', null,
    h('p', { class: 'samples-label', i18n: 'voice.samplesLabel' }),
    h('div', { class: 'chips' }, SAMPLES.map((x) => h('button', {
      type: 'button', class: 'chip', onclick: () => { setText(x.text); editor.focus(); },
    }, h('span', { i18n: `voice.sample.${x.key}` })))),
    h('p', { class: 'help', style: { marginTop: '10px' }, i18n: 'voice.langNote' }));

  // ── Run, result and history panels ─────────────────────────────────────
  const runPanel = h('section', { class: 'panel panel-pad', hidden: true, 'aria-live': 'polite' });
  const resultPanel = h('section', { class: 'panel panel-pad', hidden: true });
  const historyList = h('ul', { class: 'rows' });
  const historyPanel = h('section', { class: 'panel panel-pad' },
    h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'voice.historyTitle' })),
    h('p', { class: 'help', style: { marginBottom: '12px' }, i18n: 'voice.historyNote' }),
    historyList);

  // ── Side column ────────────────────────────────────────────────────────
  const voiceSection = h('div', { class: 'section' });
  const engineSection = h('div', { class: 'section' });
  const tuneSection = h('div', { class: 'section' });
  const streamSwitch = switchControl({
    checked: getPref('streamPlayback'), label: t('voice.streamLabel'), id: 'nv-stream',
    onChange: (on) => setPref('streamPlayback', on),
  });
  const genBtn = h('button', { type: 'button', class: 'btn btn-primary btn-lg' }, icon('voice'), h('span', { i18n: 'voice.generate' }));
  const cancelBtn = h('button', { type: 'button', class: 'btn btn-lg', hidden: true }, h('span', { i18n: 'common.cancel' }));
  const reason = h('p', { class: 'actionbar-status', 'aria-live': 'polite' });
  const side = h('aside', { class: 'side', 'aria-labelledby': 'nv-voice-settings' },
    h('h2', { class: 'sr-only', id: 'nv-voice-settings', i18n: 'voice.settingsHeading' }),
    h('div', { class: 'side-scroll' }, h('div', { class: 'panel side-panel' }, voiceSection, engineSection, tuneSection)),
    h('div', { class: 'side-pin' }, h('div', { class: 'actionbar is-sticky' },
      h('div', { class: 'switch-row' }, h('label', { class: 'switch-label', for: 'nv-stream', i18n: 'voice.streamLabel' }), streamSwitch),
      h('div', { class: 'actionbar-btns' }, genBtn, cancelBtn),
      reason)));

  const el = h('div', null, head, h('div', { class: 'workspace' },
    h('div', { class: 'workspace-main' }, sheet, starter, runPanel, resultPanel, historyPanel),
    side));

  // ── Text box behaviour ─────────────────────────────────────────────────
  function setText(v) {
    editor.value = v;
    onText();
  }
  let draftTimer = 0;
  function onText() {
    refresh();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { try { localStorage.setItem(DRAFT_KEY, editor.value); } catch { /* full */ } }, 400);
  }
  editor.addEventListener('input', onText);
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generate(); }
  });
  pasteBtn.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      const at = editor.selectionStart ?? editor.value.length;
      editor.setRangeText(clip, at, editor.selectionEnd ?? at, 'end');
      onText();
      editor.focus();
    } catch {
      toast(t('voice.pasteBlocked'), 'err');
    }
  });
  clearBtn.addEventListener('click', () => { setText(''); editor.focus(); });
  try { editor.value = localStorage.getItem(DRAFT_KEY) || ''; } catch { /* no storage */ }

  // ── Voice panel ────────────────────────────────────────────────────────
  let promptCounter = null;
  let personaChips = [];

  function renderVoicePanel() {
    clear(voiceSection);
    add(voiceSection, h('h3', { class: 'section-title', i18n: 'voice.voiceTitle' }));
    if (s.mode === 'read') renderReadVoice();
    else renderCloneVoice();
  }

  function choice(value, titleKey, descKey, disabled) {
    const input = h('input', { type: 'radio', name: 'nv-voice', value, checked: s.voice === value, disabled });
    input.addEventListener('change', () => { s.voice = value; renderVoicePanel(); refresh(); });
    return h('label', { class: 'choice', style: disabled ? { opacity: '0.6', cursor: 'not-allowed' } : null },
      input,
      h('span', null, h('span', { class: 'choice-title', i18n: titleKey }), h('br'), h('span', { class: 'choice-desc', i18n: descKey })));
  }

  function renderReadVoice() {
    const group = h('div', { role: 'radiogroup', 'aria-label': t('voice.voiceTitle') },
      choice('standard', 'voice.standard', 'voice.standardDesc'),
      choice('describe', 'voice.describe', 'voice.describeDesc'),
      choice('saved', 'voice.saved', s.saved.length ? 'voice.savedDesc' : 'voice.savedNone', !s.saved.length));
    add(voiceSection, group);
    if (s.voice === 'describe') add(voiceSection, describeBox());
    if (s.voice === 'saved' && s.saved.length) add(voiceSection, savedBox());
  }

  function describeBox() {
    const ta = h('textarea', { class: 'textarea', rows: '3', maxlength: PROMPT_MAX, value: s.prompt, i18nAria: 'voice.promptLabel' });
    promptCounter = h('span', { class: 'counter' });
    ta.addEventListener('input', () => { s.prompt = ta.value; paintPrompt(); refresh(); });
    const chipFor = (p) => {
      const b = h('button', { type: 'button', class: 'chip', dataset: { desc: p.desc }, 'aria-pressed': 'false', onclick: () => {
        s.prompt = p.desc;
        ta.value = p.desc;
        paintPrompt();
        refresh();
      } }, p.name, h('span', { class: 'muted', i18n: `tag.${p.tag}` }));
      return b;
    };
    const women = PERSONAS.filter((p) => p.gender === 'f').map(chipFor);
    const men = PERSONAS.filter((p) => p.gender === 'm').map(chipFor);
    personaChips = [...women, ...men];
    const box = h('div', { class: 'stack', style: { marginTop: '14px' } },
      h('div', { class: 'field' },
        h('div', { class: 'field-label' }, h('span', { class: 'grow', i18n: 'voice.promptLabel' }), promptCounter),
        ta,
        h('p', { class: 'help', i18n: 'voice.promptHelp' })),
      h('div', { class: 'stack-sm' }, h('span', { class: 'small muted', i18n: 'voice.women' }), h('div', { class: 'chips' }, women)),
      h('div', { class: 'stack-sm' }, h('span', { class: 'small muted', i18n: 'voice.men' }), h('div', { class: 'chips' }, men)));
    paintPrompt();
    return box;
  }

  function paintPrompt() {
    if (promptCounter) promptCounter.textContent = `${fmtNum(s.prompt.length)} / ${fmtNum(PROMPT_MAX)}`;
    for (const c of personaChips) c.setAttribute('aria-pressed', c.dataset.desc === s.prompt.trim() ? 'true' : 'false');
  }

  function savedBox() {
    if (!s.saved.some((v) => v.id === s.savedId)) s.savedId = s.saved[0].id;
    const sel = h('select', { class: 'select', i18nAria: 'voice.savedPick' },
      s.saved.map((v) => h('option', { value: v.id, selected: v.id === s.savedId }, v.name)));
    sel.addEventListener('change', () => { s.savedId = sel.value; refresh(); });
    const del = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, icon('trash', 16), h('span', { i18n: 'voice.savedDelete' }));
    del.addEventListener('click', async () => {
      const v = s.saved.find((x) => x.id === s.savedId);
      if (!v) return;
      const ok = await confirmDialog({ title: t('voice.savedDeleteTitle', { name: v.name }), body: t('voice.savedDeleteBody'), confirm: t('common.delete'), danger: true });
      if (!ok) return;
      await store.del('voices', v.id);
      uploadedVoices.delete(v.id);
      toast(t('voice.savedDeleted'));
    });
    return h('div', { class: 'stack-sm', style: { marginTop: '14px' } },
      h('label', { class: 'field' }, h('span', { class: 'field-label', i18n: 'voice.savedPick' }), sel),
      h('div', { class: 'cluster' }, del));
  }

  // Clone mode ---------------------------------------------------------------
  let recorder = null;
  const recBtn = h('button', { type: 'button', class: 'rec-btn', i18nAria: 'voice.record' }, icon('mic', 28));
  const recTime = h('span', { class: 'rec-time' }, '0:00');
  const recHint = h('span', { class: 'small muted', i18n: 'voice.recordHint' });
  const meterFill = h('span');
  const fileInput = h('input', { type: 'file', accept: MEDIA_ACCEPT, hidden: true });
  const drop = h('div', { class: 'drop is-compact' },
    h('div', { class: 'drop-icon', 'aria-hidden': 'true' }, icon('upload')),
    h('div', { class: 'drop-text' }, h('div', { class: 'drop-title', i18n: 'voice.uploadTitle' }), h('div', { class: 'drop-hint', i18n: 'voice.uploadHint' })),
    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => fileInput.click() }, h('span', { i18n: 'common.chooseFile' })),
    fileInput);
  dropzone(drop, fileInput, (f) => loadSample(f, f.name));

  recBtn.addEventListener('click', async () => {
    if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
    recorder = new Recorder({
      maxSeconds: SAMPLE_MAX_SEC, raw: true,
      onLevel: (v) => { meterFill.style.width = `${Math.round(v * 100)}%`; },
      onTick: (sec) => { recTime.textContent = `0:${String(Math.floor(sec)).padStart(2, '0')}`; },
      onStop: (blob) => {
        recBtn.classList.remove('is-recording');
        recBtn.replaceChildren(icon('mic', 28));
        recBtn.setAttribute('aria-label', t('voice.record'));
        meterFill.style.width = '0';
        loadSample(blob, t('voice.recordingName'));
      },
    });
    try {
      await recorder.start();
      recBtn.classList.add('is-recording');
      recBtn.replaceChildren(icon('stop', 24));
      recBtn.setAttribute('aria-label', t('voice.stopRecording'));
    } catch {
      recorder = null;
      toast(t('voice.micBlocked'), 'err', 5000);
    }
  });

  const sampleBox = h('div');
  let sampleState = '';   // '' | preparing | error

  async function loadSample(blob, name) {
    sampleState = 'preparing';
    renderSample();
    try {
      let samples = await decodeToMono(blob, SAMPLE_RATE);
      let trimmed = false;
      if (samples.length > SAMPLE_MAX_SEC * SAMPLE_RATE) {
        samples = samples.slice(0, SAMPLE_MAX_SEC * SAMPLE_RATE);
        trimmed = true;
      }
      const duration = samples.length / SAMPLE_RATE;
      s.sample = { wav: encodeWav(samples, SAMPLE_RATE), samples, duration, name, trimmed, file: null };
      s.transcript = '';
      sampleState = '';
    } catch {
      s.sample = null;
      sampleState = 'error';
    }
    renderVoicePanel();
    refresh();
  }

  function renderSample() {
    clear(sampleBox);
    if (sampleState === 'preparing') {
      add(sampleBox, h('div', { class: 'verdict', dataset: { state: 'busy' } }, h('span', { class: 'verdict-body', i18n: 'voice.preparing' })));
      return;
    }
    if (sampleState === 'error') {
      add(sampleBox, h('div', { class: 'verdict', dataset: { state: 'err' } }, h('span', { class: 'verdict-body', i18n: 'voice.sampleUnreadable' })));
      return;
    }
    if (!s.sample) return;
    const d = s.sample.duration;
    let verdict = 'ok';
    let key = 'voice.sampleGood';
    if (d < 3) { verdict = 'err'; key = 'voice.sampleTooShort'; }
    else if (d < 5) { verdict = 'warn'; key = 'voice.sampleShort'; }
    else if (d > 20) { verdict = 'warn'; key = 'voice.sampleLong'; }
    const audio = h('audio', { controls: true, preload: 'metadata', src: URL.createObjectURL(s.sample.wav) });
    add(sampleBox, h('div', { class: 'sample' },
      audio,
      h('div', { class: 'sample-meta' },
        h('span', null, s.sample.name),
        h('span', null, fmtDur(d)),
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => {
          s.sample = null;
          s.transcript = '';
          renderVoicePanel();
          refresh();
        } }, icon('trash', 16), h('span', { i18n: 'common.remove' }))),
      h('div', { class: 'verdict', dataset: { state: verdict } }, h('span', { class: 'verdict-body', i18n: key })),
      s.sample.trimmed ? h('p', { class: 'help', i18n: 'voice.sampleTrimmed' }) : null));
  }

  function renderCloneVoice() {
    const scriptLang = getPref('scriptLang') === 'en' ? 'en' : 'km';
    const scriptText = h('p', { lang: scriptLang }, SCRIPTS[scriptLang]);
    const scriptSwitch = h('button', { type: 'button', class: 'linkish', onclick: () => {
      setPref('scriptLang', scriptLang === 'km' ? 'en' : 'km');
      renderVoicePanel();
    } }, scriptLang === 'km' ? 'English' : 'ខ្មែរ');
    const useScript = h('button', { type: 'button', class: 'linkish', i18n: 'voice.useScript', onclick: () => {
      s.transcript = SCRIPTS[scriptLang];
      renderVoicePanel();
      refresh();
    } });

    const transcript = h('textarea', { class: 'textarea', rows: '3', value: s.transcript, i18nAria: 'voice.transcriptLabel' });
    transcript.addEventListener('input', () => {
      s.transcript = transcript.value;
      styleInput.disabled = Boolean(s.transcript.trim());
      refresh();
    });
    const sampleLang = h('select', { class: 'select', style: { width: 'auto', minHeight: '36px', paddingBlock: '4px' }, i18nAria: 'voice.sampleLang' },
      [['km', 'ខ្មែរ'], ['en', 'English'], ['zh', '中文']].map(([v, label]) => h('option', { value: v, selected: getPref('sampleLang') === v }, label)));
    sampleLang.addEventListener('change', () => setPref('sampleLang', sampleLang.value));
    const autoBtn = h('button', { type: 'button', class: 'btn btn-sm btn-soft', disabled: !s.sample }, icon('spark', 16), h('span', { i18n: 'voice.autoFill' }));
    const autoNote = h('p', { class: 'help', 'aria-live': 'polite' });
    autoBtn.addEventListener('click', () => autoTranscribe(sampleLang.value, autoBtn, autoNote, transcript));

    const styleInput = h('input', { class: 'input', maxlength: STYLE_MAX, value: s.style, i18nPh: 'voice.stylePlaceholder', i18nAria: 'voice.styleLabel', disabled: Boolean(s.transcript.trim()) });
    styleInput.addEventListener('input', () => { s.style = styleInput.value; });

    const consent = h('input', { type: 'checkbox', checked: s.consent });
    consent.addEventListener('change', () => { s.consent = consent.checked; refresh(); });

    const saveBtn = h('button', { type: 'button', class: 'btn btn-sm', disabled: !s.sample || !s.consent }, icon('plus', 16), h('span', { i18n: 'voice.saveVoice' }));
    saveBtn.addEventListener('click', saveSampleAsVoice);

    add(voiceSection, h('div', { class: 'stack' },
      h('p', { class: 'small', style: { color: 'var(--ink-2)' }, i18n: 'voice.cloneIntro' }),
      h('div', { class: 'script' },
        h('div', { class: 'script-head' }, h('span', { i18n: 'voice.scriptLabel' }), scriptSwitch),
        scriptText,
        h('div', { style: { marginTop: '6px', fontSize: 'var(--fs-xs)' } }, useScript)),
      h('div', { class: 'rec' }, recBtn, h('div', { class: 'rec-info' }, recTime, h('div', { class: 'meter' }, meterFill), recHint)),
      h('div', { class: 'or', i18n: 'common.or' }),
      drop,
      sampleBox,
      h('div', { class: 'field' },
        h('div', { class: 'field-label' }, h('span', { class: 'grow', i18n: 'voice.transcriptLabel' }), h('span', { class: 'tag', i18n: 'common.optional' })),
        transcript,
        h('div', { class: 'cluster' }, autoBtn, sampleLang),
        autoNote,
        h('p', { class: 'help', i18n: 'voice.transcriptHelp' })),
      h('div', { class: 'field' },
        h('div', { class: 'field-label' }, h('span', { class: 'grow', i18n: 'voice.styleLabel' }), h('span', { class: 'tag', i18n: 'common.optional' })),
        styleInput,
        h('p', { class: 'help', i18n: 'voice.styleHelp' })),
      h('label', { class: 'check' }, consent, h('span', { i18n: 'voice.consent' })),
      h('p', { class: 'help', i18n: 'voice.ethics' }),
      h('div', { class: 'cluster' }, saveBtn)));
    renderSample();
  }

  async function autoTranscribe(lang, btn, note, ta) {
    if (!s.sample) return;
    btn.disabled = true;
    try {
      let text = '';
      if (lang === 'km') {
        const id = getPref('asrModel.km') || 'km-accurate';
        const st = await modelState(id);
        if (!st.downloaded && asr.loadedId !== id) {
          const ok = await confirmDialog({
            title: t('voice.autoDownloadTitle'),
            body: t('voice.autoDownloadBody', { size: fmtMB(MODELS[id].bytes) }),
            confirm: t('voice.autoDownloadConfirm'),
          });
          if (!ok) return;
        }
        note.textContent = t('voice.autoLoading');
        await asr.load(id, ({ loaded, total }) => {
          if (total) note.textContent = t('voice.autoDownloading', { pct: Math.round((loaded / total) * 100) });
        });
        note.textContent = t('voice.autoListening');
        const segs = await asr.transcribe(s.sample.samples, 'km');
        text = khmerTidy(segs.map((x) => x.text).join(' ')).replace(/​/g, '');
      } else {
        note.textContent = t('voice.autoListening');
        text = await recognizeOnEngine(await ensureUploaded(s.sample));
      }
      if (!text) { note.textContent = t('voice.autoEmpty'); return; }
      s.transcript = text;
      ta.value = text;
      ta.dispatchEvent(new Event('input'));
      note.textContent = t('voice.autoDone');
    } catch (err) {
      note.textContent = err instanceof EngineError && err.kind === 'offline' ? t('engine.offlineShort') : t('voice.autoFailed');
    } finally {
      btn.disabled = !s.sample;
    }
  }

  async function saveSampleAsVoice() {
    const name = await promptDialog({ title: t('voice.saveVoiceTitle'), label: t('voice.voiceName'), value: '', confirm: t('common.save') });
    if (!name) return;
    await store.put('voices', {
      id: store.uid(), createdAt: Date.now(), name, sample: s.sample.wav, duration: s.sample.duration,
      transcript: s.transcript.trim(), style: s.style.trim(), source: 'clone',
    });
    toast(t('voice.voiceSaved', { name }));
  }

  // ── Engine section ─────────────────────────────────────────────────────
  function renderEngine() {
    clear(engineSection);
    const state = s.engine === 'online' ? 'ok' : s.engine === 'offline' ? 'err' : 'busy';
    const key = s.engine === 'online' ? 'engine.online' : s.engine === 'offline' ? 'engine.offline' : 'engine.checking';
    add(engineSection, 
      h('h3', { class: 'section-title', i18n: 'engine.title' }),
      h('div', { class: 'verdict', dataset: { state } }, h('div', { class: 'verdict-body' },
        h('b', { i18n: key }), ' ', h('span', { i18n: `${key}Detail` }))),
      h('p', { class: 'help', style: { marginTop: '10px' }, i18n: 'engine.privacy' }),
      s.engine === 'offline'
        ? h('button', { type: 'button', class: 'btn btn-sm', style: { marginTop: '10px' }, onclick: () => checkEngine() }, icon('refresh', 16), h('span', { i18n: 'engine.checkAgain' }))
        : null);
    enginePill.dataset.state = s.engine === 'unknown' ? 'checking' : s.engine;
    enginePill.querySelector('.pill-text').textContent = t(s.engine === 'online' ? 'engine.pillOnline' : s.engine === 'offline' ? 'engine.pillOffline' : 'engine.pillChecking');
    enginePill.setAttribute('aria-label', `${enginePill.querySelector('.pill-text').textContent}. ${t('engine.checkAgain')}`);
  }

  async function checkEngine() {
    s.engine = 'checking';
    renderEngine();
    const r = await engineStatus();
    s.engine = r.online ? 'online' : 'offline';
    renderEngine();
    refresh();
  }

  // ── Fine-tune section ──────────────────────────────────────────────────
  let tuneFields = [];
  const lockState = h('p', { class: 'help' });
  function renderTune() {
    clear(tuneSection);
    const v = prefOf;
    tuneFields = [
      ['cfg', rangeField({ label: t('tune.cfg'), min: 1, max: 3, step: 0.1, value: v('cfg'), format: fmt1, ends: [t('tune.cfgLow'), t('tune.cfgHigh')], help: t('tune.cfgHelp'), onChange: (x) => setPref('voice.cfg', x) })],
      ['steps', rangeField({ label: t('tune.steps'), min: 4, max: 30, step: 1, value: v('steps'), format: (x) => fmtNum(x), ends: [t('tune.stepsLow'), t('tune.stepsHigh')], help: t('tune.stepsHelp'), onChange: (x) => setPref('voice.steps', x) })],
      ['partPause', rangeField({ label: t('tune.partPause'), min: 0, max: 2, step: 0.05, value: v('partPause'), format: fmtSec, help: t('tune.partPauseHelp'), onChange: (x) => setPref('voice.partPause', x) })],
      ['paraPause', rangeField({ label: t('tune.paraPause'), min: 0, max: 3, step: 0.1, value: v('paraPause'), format: fmtSec, help: t('tune.paraPauseHelp'), onChange: (x) => setPref('voice.paraPause', x) })],
    ];
    const lockSwitch = switchControl({ checked: v('lock'), label: t('tune.lock'), id: 'nv-lock', onChange: (on) => { setPref('voice.lock', on); paintLock(); } });
    const normSwitch = switchControl({ checked: v('normalize'), label: t('tune.normalize'), id: 'nv-norm', onChange: (on) => setPref('voice.normalize', on) });
    const newVoice = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => {
      anchors.delete(voiceKey());
      paintLock();
      toast(t('tune.newVoiceDone'));
    } }, icon('refresh', 16), h('span', { i18n: 'tune.newVoice' }));
    const details = h('details', { class: 'disclosure' },
      h('summary', null, h('span', { i18n: 'tune.title' }), icon('chevron')),
      h('div', { class: 'stack' },
        ...tuneFields.map(([, f]) => f),
        h('div', null,
          h('div', { class: 'switch-row' }, h('label', { class: 'switch-label', for: 'nv-lock', i18n: 'tune.lock' }), lockSwitch),
          lockState,
          h('div', { class: 'cluster', style: { marginTop: '8px' } }, newVoice)),
        h('div', null,
          h('div', { class: 'switch-row' }, h('label', { class: 'switch-label', for: 'nv-norm', i18n: 'tune.normalize' }), normSwitch),
          h('p', { class: 'help', i18n: 'tune.normalizeHelp' })),
        h('div', null, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => {
          resetVoicePrefs();
          renderTune();
          tuneSection.querySelector('details').open = true;
          toast(t('tune.resetDone'));
        } }, icon('refresh', 16), h('span', { i18n: 'tune.reset' })))));
    add(tuneSection, details);
    paintLock();
  }

  function voiceKey() {
    if (s.mode !== 'read' || s.voice === 'saved') return null;
    return s.voice === 'describe' && s.prompt.trim() ? `describe:${s.prompt.trim()}` : 'standard';
  }

  function paintLock() {
    const key = voiceKey();
    if (!getPref('voice.lock')) lockState.textContent = t('tune.lockOff');
    else if (!key) lockState.textContent = t('tune.lockNotNeeded');
    else lockState.textContent = anchors.has(key) ? t('tune.lockHeld') : t('tune.lockReady');
  }

  // ── Readiness ──────────────────────────────────────────────────────────
  function blocker() {
    const text = editor.value.trim();
    if (s.run?.state === 'running') return t('voice.reasonRunning');
    if (!text) return t('voice.reasonEmpty');
    if (graphemeCount(text) > TEXT_LIMIT) return t('voice.reasonLong', { max: TEXT_LIMIT });
    if (s.engine === 'offline') return t('voice.reasonOffline');
    if (s.mode === 'clone') {
      if (!s.sample) return t('voice.reasonSample');
      if (s.sample.duration < 3) return t('voice.reasonSampleShort');
      if (!s.consent) return t('voice.reasonConsent');
    }
    if (s.mode === 'read' && s.voice === 'saved' && !s.saved.length) return t('voice.reasonSaved');
    return '';
  }

  function refresh() {
    const text = editor.value;
    const n = graphemeCount(text);
    counter.textContent = t('voice.counter', { n, max: TEXT_LIMIT });
    counter.classList.toggle('is-over', n > TEXT_LIMIT);
    const parts = text.trim() ? splitParts(text, { max: MAX_PART }).length : 0;
    partsPill.textContent = parts
      ? t('voice.parts', { n: parts, time: fmtDur(estimateSeconds(text)) })
      : t('voice.partsEmpty');
    clearBtn.hidden = !text;
    const why = blocker();
    const running = s.run?.state === 'running';
    genBtn.disabled = Boolean(why) && !running;
    genBtn.hidden = running;
    cancelBtn.hidden = !running;
    if (running) reason.textContent = runStatusLine();
    else reason.textContent = why || t(KEYBOARD.matches ? 'voice.ready' : 'voice.readyTouch');
    reason.classList.toggle('is-warn', Boolean(why) && !running && why !== t('voice.reasonEmpty'));
    paintLock();
  }

  // ── Generation ─────────────────────────────────────────────────────────
  genBtn.addEventListener('click', generate);
  cancelBtn.addEventListener('click', () => s.run?.abort?.abort());

  function snapshotVoice() {
    if (s.mode === 'clone') {
      return { kind: 'clone', label: t('voice.labelClone'), sample: s.sample, transcript: s.transcript.trim(), style: s.style.trim() };
    }
    if (s.voice === 'saved') {
      const v = s.saved.find((x) => x.id === s.savedId);
      return { kind: 'saved', label: v.name, voice: v };
    }
    if (s.voice === 'describe' && s.prompt.trim()) {
      const persona = PERSONAS.find((p) => p.desc === s.prompt.trim());
      return { kind: 'describe', label: persona ? persona.name : t('voice.labelDescribed'), control: s.prompt.trim(), key: voiceKey() };
    }
    return { kind: 'standard', label: t('voice.labelStandard'), control: '', key: 'standard' };
  }

  function generate() {
    if (blocker()) return;
    const text = editor.value;
    const stream = getPref('streamPlayback');
    const parts = splitParts(text, { max: MAX_PART, firstMax: stream ? FIRST_PART_MAX : MAX_PART })
      .map((p, index) => ({ ...p, index, state: 'queued' }));
    if (s.run?.player) s.run.player.stop();
    s.run = {
      id: store.uid(), text, parts, state: 'running', voice: snapshotVoice(),
      settings: { ...getPref('voice') },
      // Created inside the click so the browser lets it play sound.
      player: stream ? new StreamPlayer() : null,
      startedAt: Date.now(),
    };
    showResult(null);
    process(s.run, 0);
  }

  async function process(run, from) {
    run.state = 'running';
    run.error = null;
    run.abort = new AbortController();
    const { signal } = run.abort;
    renderRun();
    refresh();
    const v = run.voice;
    const opts = { cfg: run.settings.cfg, steps: run.settings.steps, normalize: run.settings.normalize, denoise: false, signal };
    try {
      // Who speaks: a sample, a saved voice, a locked take, or a description.
      let ref = null;
      let promptText = '';
      let control = v.control || '';
      if (v.kind === 'clone') {
        ref = await ensureUploaded(v.sample, signal);
        promptText = v.transcript;
        control = v.transcript ? '' : v.style;
      } else if (v.kind === 'saved') {
        if (!uploadedVoices.has(v.voice.id)) uploadedVoices.set(v.voice.id, await upload(v.voice.sample, 'saved-voice.wav', signal));
        ref = uploadedVoices.get(v.voice.id);
        promptText = v.voice.transcript || '';
        control = promptText ? '' : (v.voice.style || '');
      } else if (run.settings.lock && anchors.has(v.key)) {
        const a = anchors.get(v.key);
        ref = a.file;
        promptText = a.text;
      }
      for (let i = from; i < run.parts.length; i++) {
        const part = run.parts[i];
        if (part.state === 'done') continue;
        part.state = 'running';
        part.began = performance.now();
        run.current = i;
        renderRun();
        refresh();
        let blob;
        try {
          blob = await synthesize({ text: part.text, control, ref, promptText, ...opts });
        } catch (err) {
          // A locked take lives on the engine; after an engine restart it is gone. Retry unlocked once.
          if (err.kind === 'failed' && ref && v.key && anchors.get(v.key)?.file === ref) {
            anchors.delete(v.key);
            ref = null;
            promptText = '';
            control = v.control || '';
            blob = await synthesize({ text: part.text, control, ref, promptText, ...opts });
          } else {
            throw err;
          }
        }
        const { sampleRate, samples } = parseWav(await blob.arrayBuffer());
        part.samples = samples;
        part.rate = sampleRate;
        part.ms = performance.now() - part.began;
        part.state = 'done';
        part.start = run.parts.slice(0, i).reduce((acc, p, j) => acc + p.samples.length / p.rate + gapAfter(run, j), 0);
        part.end = part.start + samples.length / sampleRate;
        if (run.player) {
          run.player.enqueue(samples, sampleRate, part.start, i);
          run.player.gap(gapAfter(run, i));
        }
        if (run.settings.lock && v.key && !anchors.has(v.key)) {
          try {
            anchors.set(v.key, { file: await upload(blob, 'voice-take.wav', signal), text: part.text });
            ref = anchors.get(v.key).file;
            promptText = part.text;
            control = '';
          } catch (err) {
            if (err.kind === 'auth' || err.kind === 'aborted') throw err;
          }
        }
        renderRun();
      }
      await finish(run);
    } catch (err) {
      const failed = run.parts.find((p) => p.state === 'running');
      if (failed) failed.state = err.kind === 'aborted' ? 'queued' : 'failed';
      run.state = err.kind === 'aborted' ? 'cancelled' : 'failed';
      run.error = err;
      if (err.kind === 'aborted') run.player?.stop();
      if (err.kind === 'offline') { s.engine = 'offline'; renderEngine(); }
      renderRun();
    }
    refresh();
  }

  function runStatusLine() {
    const run = s.run;
    if (!run) return '';
    const done = run.parts.filter((p) => p.state === 'done');
    const total = run.parts.length;
    if (!done.length) return t('run.warming');
    const ms = done.reduce((a, p) => a + p.ms, 0);
    const chars = done.reduce((a, p) => a + p.text.length, 0);
    const left = run.parts.filter((p) => p.state !== 'done').reduce((a, p) => a + p.text.length, 0);
    const secLeft = (left * (ms / chars)) / 1000;
    return t('run.progress', { done: done.length, total, time: fmtDur(secLeft) });
  }

  let runTimer = 0;
  function renderRun() {
    const run = s.run;
    clear(runPanel);
    clearInterval(runTimer);
    if (!run || run.state === 'done') { runPanel.hidden = true; return; }
    runPanel.hidden = false;
    const total = run.parts.length;
    const done = run.parts.filter((p) => p.state === 'done').length;
    const bar = h('span', { style: { width: `${Math.round((done / total) * 100)}%` } });
    const status = h('p', { class: 'small', style: { color: 'var(--ink-2)' } });
    const list = h('ol', { class: 'parts' }, run.parts.map((p) => {
      const stateText = h('span', { class: 'part-state' });
      const li = h('li', { class: 'part', dataset: { state: p.state } },
        h('span', { class: 'part-n' }, fmtNum(p.index + 1)),
        h('span', { class: 'part-text', title: p.text }, p.text),
        stateText);
      li.stateText = stateText;
      li.part = p;
      return li;
    }));
    const paintStates = () => {
      for (const li of list.children) {
        const p = li.part;
        let txt = t(`run.state.${p.state}`);
        if (p.state === 'running') txt = t('run.state.runningFor', { time: fmtDur((performance.now() - p.began) / 1000) });
        if (p.state === 'done') txt = fmtDur(p.samples.length / p.rate);
        li.stateText.textContent = txt;
      }
      if (run.state === 'running') status.textContent = runStatusLine();
    };
    let heading = 'run.title';
    let recovery = null;
    if (run.state === 'failed' || run.state === 'cancelled') {
      heading = run.state === 'failed' ? 'run.failedTitle' : 'run.cancelledTitle';
      const e = run.error;
      let msg = t('run.cancelled', { done, total });
      if (run.state === 'failed') msg = e?.kind === 'offline' ? t('engine.offlineLong') : t('run.failed', { detail: e?.message || '' });
      status.textContent = msg;
      const from = run.parts.findIndex((p) => p.state !== 'done');
      recovery = h('div', { class: 'cluster' },
        done ? h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { s.run.player = getPref('streamPlayback') ? new StreamPlayer() : null; process(s.run, from); } },
          h('span', { i18n: 'run.continue' })) : null,
        h('button', { type: 'button', class: 'btn', onclick: () => generate() }, h('span', { i18n: 'run.tryAgain' })));
    }
    add(runPanel, 
      h('div', { class: 'panel-head' },
        h('h2', { class: 'panel-title', i18n: heading }),
        h('span', { class: run.state === 'running' ? 'badge badge-live' : 'badge' }, t('run.partOf', { n: Math.min(done + (run.state === 'running' ? 1 : 0), total), total }))),
      h('div', { class: 'stack' },
        h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(done), 'aria-label': t('run.title') }, bar),
        status, list, recovery));
    paintStates();
    if (run.state === 'running') runTimer = setInterval(() => { paintStates(); refresh(); }, 1000);
  }

  async function finish(run) {
    clearInterval(runTimer);
    const rate = run.parts[0].rate;
    const gaps = run.parts.map((_, i) => gapAfter(run, i));
    const samples = joinParts(run.parts.map((p) => p.samples), rate, gaps);
    const wav = encodeWav(samples, rate);
    const duration = samples.length / rate;
    const cues = buildCues(run.parts.map((p) => ({ text: p.text, start: p.start, end: p.end, index: p.index })));
    const paraEnds = run.parts.filter((p) => p.paraEnd).map((p) => p.index);
    run.state = 'done';
    const record = {
      id: run.id, createdAt: Date.now(), text: run.text, title: graphemeSlice(run.text.trim().replace(/\s+/g, ' '), 60),
      wav, duration, cues, paraEnds, voice: run.voice.label, firstPart: { text: run.parts[0].text, start: 0, end: run.parts[0].end },
    };
    renderRun();
    showResult(record, samples, run.player);
    run.player = null;
    try { await store.put('history', record); } catch { toast(t('voice.historyFailed'), 'err'); }
  }

  // ── Result ─────────────────────────────────────────────────────────────
  let player = null;
  function showResult(rec, samples, stream) {
    if (player) { player.destroy(); player = null; }
    clear(resultPanel);
    s.result = rec;
    if (!rec) { resultPanel.hidden = true; return; }
    resultPanel.hidden = false;
    const reading = h('div', { class: 'reading', lang: 'km', tabindex: '-1' });
    const cueEls = [];
    rec.cues.forEach((c, i) => {
      const span = h('span', { class: 'cue', tabindex: '0', role: 'button', dataset: { i: String(i) } }, c.text);
      span.addEventListener('click', () => { player.seek(c.start + 0.01); player.play(); });
      span.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); span.click(); } });
      cueEls.push(span);
      add(reading, span);
      const next = rec.cues[i + 1];
      const breaksPara = next && next.part !== c.part && rec.paraEnds?.includes(c.part);
      add(reading, breaksPara ? h('br') : ' ');
      if (breaksPara) add(reading, h('br'));
    });
    let now = -1;
    player = new WavePlayer({
      label: t('player.position'),
      onTime: (pos) => {
        let idx = -1;
        for (let i = 0; i < rec.cues.length; i++) if (pos >= rec.cues[i].start - 0.02) idx = i;
        if (idx === now) return;
        now = idx;
        cueEls.forEach((c, i) => {
          c.classList.toggle('is-now', i === idx);
          c.classList.toggle('is-past', i < idx);
        });
        if (idx >= 0 && !player.audio.paused) {
          const c = cueEls[idx];
          const top = c.offsetTop - reading.offsetTop;
          if (top < reading.scrollTop || top > reading.scrollTop + reading.clientHeight - 40) reading.scrollTo({ top: top - 20, behavior: 'smooth' });
        }
      },
    });
    player.load(rec.wav, samples || null, rec.duration);
    if (!samples) {
      const p = player;
      rec.wav.arrayBuffer().then((b) => { if (player === p) p.load(rec.wav, parseWav(b).samples, rec.duration); }).catch(() => {});
    }

    const stem = fileStem(rec.title);
    const mp3Btn = dlButton('MP3', async () => {
      mp3Btn.disabled = true;
      try {
        const pcm = samples || parseWav(await rec.wav.arrayBuffer()).samples;
        downloadBlob(await encodeMp3(pcm, 48000), `${stem}.mp3`);
      } catch {
        toast(t('voice.mp3Failed'), 'err');
      } finally {
        mp3Btn.disabled = false;
      }
    });
    const keepBtn = h('button', { type: 'button', class: 'btn btn-sm btn-soft' }, icon('plus', 16), h('span', { i18n: 'voice.keepVoice' }));
    keepBtn.addEventListener('click', () => keepVoice(rec));
    add(resultPanel, 
      h('div', { class: 'panel-head' },
        h('h2', { class: 'panel-title', i18n: 'voice.resultTitle' }),
        h('span', { class: 'badge' }, rec.voice)),
      h('div', { class: 'stack' },
        player.el,
        h('div', null,
          h('p', { class: 'small muted', style: { marginBottom: '6px' }, i18n: 'voice.readAlong' }),
          reading),
        h('div', { class: 'cluster' },
          dlButton('WAV', () => downloadBlob(rec.wav, `${stem}.wav`)),
          mp3Btn,
          dlButton('SRT', () => downloadBlob(new Blob([toSrt(rec.cues)], { type: 'application/x-subrip' }), `${stem}.srt`)),
          dlButton('VTT', () => downloadBlob(new Blob([toVtt(rec.cues, t('voice.aiNote'))], { type: 'text/vtt' }), `${stem}.vtt`)),
          h('span', { class: 'grow', style: { flex: '1' } }),
          keepBtn,
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => {
            showResult(null);
            setText('');
            editor.focus();
          } }, h('span', { i18n: 'voice.startOver' }))),
        h('p', { class: 'disclosure-note' }, icon('info', 16), h('span', { i18n: 'voice.aiNote' }))));

    if (stream) {
      const at = stream.now();
      stream.stop();
      if (at) { player.seek(at.position); player.play(); }
    }
    resultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ── History ────────────────────────────────────────────────────────────
  async function loadHistory() {
    let rows = [];
    try { rows = await store.all('history'); } catch { /* storage unavailable */ }
    clear(historyList);
    if (!rows.length) {
      add(historyList, h('li', { class: 'empty', i18n: 'voice.historyEmpty' }));
      return;
    }
    for (const r of rows.slice(0, 50)) {
      add(historyList, h('li', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title', lang: 'km' }, r.title),
          h('div', { class: 'row-meta' },
            h('span', null, fmtDur(r.duration)),
            h('span', null, r.voice),
            h('span', null, fmtRelative(r.createdAt)))),
        h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'icon-btn ghost', title: t('voice.historyOpen'), 'aria-label': t('voice.historyOpen'), onclick: () => showResult(r) }, icon('play', 18)),
          h('button', { type: 'button', class: 'icon-btn ghost', title: t('voice.historyDownload'), 'aria-label': t('voice.historyDownload'), onclick: () => downloadBlob(r.wav, `${fileStem(r.title)}.wav`) }, icon('download', 18)),
          h('button', { type: 'button', class: 'icon-btn ghost', title: t('common.delete'), 'aria-label': t('common.delete'), onclick: async () => {
            const ok = await confirmDialog({ title: t('voice.historyDeleteTitle'), body: r.title, confirm: t('common.delete'), danger: true });
            if (ok) await store.del('history', r.id);
          } }, icon('trash', 18)))));
    }
  }

  async function loadVoices() {
    try { s.saved = await store.all('voices'); } catch { s.saved = []; }
    if (s.voice === 'saved' && !s.saved.length) s.voice = 'standard';
    renderVoicePanel();
    refresh();
  }

  window.addEventListener('nv:store', (e) => {
    if (e.detail.store === 'history') loadHistory();
    if (e.detail.store === 'voices') loadVoices();
  });

  renderVoicePanel();
  renderEngine();
  renderTune();
  refresh();
  loadHistory();
  loadVoices();
  checkEngine();

  return {
    el,
    show() { if (s.engine === 'offline') checkEngine(); },
    lang() {
      for (const b of modeTabs.querySelectorAll('.seg-btn')) b.firstChild.textContent = t(b.dataset.value === 'read' ? 'voice.modeRead' : 'voice.modeClone');
      renderVoicePanel();
      renderEngine();
      const open = tuneSection.querySelector('details')?.open;
      renderTune();
      if (open) tuneSection.querySelector('details').open = true;
      renderRun();
      loadHistory();
      refresh();
      if (s.result) showResult(s.result);
    },
    receive(msg) {
      if (msg?.text) {
        setText(msg.text);
        setTimeout(() => editor.focus(), 50);
      }
    },
  };
}
