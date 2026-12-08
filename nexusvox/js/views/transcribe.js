// Transcribe: speech to text with timestamps, in this browser.
import { add, h, icon, clear, toast, confirmDialog, downloadBlob, fileStem, segmented, dropzone, MEDIA_ACCEPT } from '../ui.js';
import { t, fmtDur, fmtRelative } from '../i18n.js';
import { decodeToMono, Recorder } from '../audio.js';
import { toSrt, toVtt, toTxt } from '../subs.js';
import { khmerTidy } from '../text.js';
import { WavePlayer } from '../player.js';
import { asr, SAMPLE_RATE } from '../asr.js';
import * as store from '../store.js';
import { createAsrPanel, modelLabel } from './asr-panel.js';
import { createSegmentEditor } from './segments.js';

const MAX_RECORD_SEC = 15 * 60;
const MAX_UPLOAD = 2 * 1024 ** 3;
const STAGES = ['prepare', 'load', 'transcribe', 'done'];

// U+FFFD is a token the model cut through a character: never real text.
export const tidySegments = (segs, lang) => segs
  .map((x) => { const text = x.text.replace(/\uFFFD/g, ''); return { ...x, text: lang === 'km' ? khmerTidy(text) : text.trim() }; })
  .filter((x) => x.text);

/**
 * Run a full transcription: decode, load the model, read every piece.
 * Shared with Subtitles. onStage(name, detail), onPart({index, total, segments}).
 */
export async function transcribeBlob(blob, { lang, modelId, onStage, onPart, cached }) {
  onStage('prepare');
  const samples = cached || await decodeToMono(blob, SAMPLE_RATE);
  onStage('load');
  await asr.load(modelId, (p) => onStage('load', p));
  onStage('transcribe', { index: 0, total: 0 });
  const all = [];
  await asr.transcribe(samples, lang, {
    onChunk: (c) => {
      const segs = tidySegments(c.segments, lang);
      all.push(...segs);
      onStage('transcribe', { index: c.index + 1, total: c.total });
      onPart?.({ ...c, segments: segs });
    },
  });
  onStage('done');
  return { samples, segments: all };
}

export function stageList(active, detail) {
  const at = STAGES.indexOf(active);
  return h('ol', { class: 'stages' }, STAGES.slice(0, 3).map((name, i) => {
    let state = 'todo';
    if (i < at) state = 'done';
    else if (i === at) state = 'active';
    let label = t(`stage.${name}`);
    if (name === 'transcribe' && i === at && detail?.total) label = t('stage.transcribePart', { n: detail.index, total: detail.total });
    if (name === 'load' && i === at && detail?.total) label = t('stage.loadPct', { pct: Math.round((detail.loaded / detail.total) * 100) });
    return h('li', { class: 'stage', dataset: { state } },
      h('span', { class: 'mark', 'aria-hidden': 'true' }, state === 'done' ? icon('check', 14) : null), label);
  }));
}

export function create(ctx) {
  const s = { tab: 'record', source: null, samples: null, running: false, stage: null, detail: null, error: '', record: null, partial: [] };

  const panel = createAsrPanel({ onChange: () => refresh() });

  // ── Audio card ─────────────────────────────────────────────────────────
  const audioBody = h('div');
  const tabs = segmented({
    role: 'tablist', label: t('transcribe.audioTitle'), value: s.tab,
    items: [{ value: 'record', label: t('transcribe.tabRecord') }, { value: 'upload', label: t('transcribe.tabUpload') }],
    onChange: (v) => { s.tab = v; renderAudio(); },
  });
  const audioCard = h('section', { class: 'panel panel-pad' },
    h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'transcribe.audioTitle' }), tabs),
    audioBody);

  let recorder = null;
  const recBtn = h('button', { type: 'button', class: 'rec-btn', i18nAria: 'transcribe.record' }, icon('mic', 28));
  const recTime = h('span', { class: 'rec-time' }, '0:00');
  const meter = h('span');
  recBtn.addEventListener('click', async () => {
    if (recorder?.state === 'recording') { recorder.stop(); return; }
    recorder = new Recorder({
      maxSeconds: MAX_RECORD_SEC,
      onLevel: (v) => { meter.style.width = `${Math.round(v * 100)}%`; },
      onTick: (sec) => { recTime.textContent = fmtClock(sec); },
      onStop: (blob, sec) => {
        recBtn.classList.remove('is-recording');
        recBtn.replaceChildren(icon('mic', 28));
        recBtn.setAttribute('aria-label', t('transcribe.record'));
        meter.style.width = '0';
        if (sec >= MAX_RECORD_SEC - 0.5) toast(t('transcribe.recordLimit'));
        setSource(blob, t('transcribe.recordingName', { date: new Date().toLocaleString() }), sec);
      },
    });
    try {
      await recorder.start();
      recBtn.classList.add('is-recording');
      recBtn.replaceChildren(icon('stop', 24));
      recBtn.setAttribute('aria-label', t('transcribe.stopRecording'));
    } catch {
      recorder = null;
      toast(t('voice.micBlocked'), 'err', 5000);
    }
  });

  const fileInput = h('input', { type: 'file', accept: MEDIA_ACCEPT, hidden: true });
  const drop = h('div', { class: 'drop' },
    h('div', { class: 'drop-icon', 'aria-hidden': 'true' }, icon('upload', 26)),
    h('div', { class: 'drop-title', i18n: 'transcribe.dropTitle' }),
    h('div', { class: 'drop-hint', i18n: 'transcribe.dropHint' }),
    h('button', { type: 'button', class: 'btn', onclick: () => fileInput.click() }, h('span', { i18n: 'common.chooseFile' })),
    fileInput);
  dropzone(drop, fileInput, (f) => {
    if (f.size > MAX_UPLOAD) { toast(t('transcribe.tooBig'), 'err', 5000); return; }
    setSource(f, f.name);
  });

  function setSource(blob, name, seconds) {
    s.source = { blob, name, seconds };
    s.samples = null;
    s.error = '';
    renderAudio();
    refresh();
  }

  function renderAudio() {
    clear(audioBody);
    if (s.tab === 'record') {
      add(audioBody, h('div', { class: 'rec' }, recBtn,
        h('div', { class: 'rec-info' }, recTime, h('div', { class: 'meter' }, meter), h('span', { class: 'small muted', i18n: 'transcribe.recordHint' }))));
    } else {
      add(audioBody, drop);
    }
    if (s.source) {
      const url = URL.createObjectURL(s.source.blob);
      const media = h('audio', { controls: true, preload: 'metadata', src: url });
      const dur = h('span');
      const showDur = (d) => { dur.textContent = Number.isFinite(d) && d > 0 ? fmtDur(d) : ''; };
      showDur(s.source.seconds);
      media.addEventListener('loadedmetadata', () => { if (!s.source.seconds) showDur(media.duration); });
      add(audioBody, h('div', { class: 'sample', style: { marginTop: '16px' } }, media,
        h('div', { class: 'sample-meta' }, h('span', null, s.source.name), dur, h('span', { class: 'grow' }),
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', disabled: s.running, onclick: () => { s.source = null; s.samples = null; renderAudio(); refresh(); } },
            icon('trash', 16), h('span', { i18n: 'common.remove' })))));
    }
  }

  // ── Action + run card ──────────────────────────────────────────────────
  const goBtn = h('button', { type: 'button', class: 'btn btn-primary btn-lg' }, icon('transcribe'), h('span', { i18n: 'transcribe.go' }));
  const reason = h('p', { class: 'actionbar-status', 'aria-live': 'polite' });
  const action = h('div', { class: 'actionbar' }, h('div', { class: 'actionbar-btns' }, goBtn), reason);
  const runCard = h('section', { class: 'panel panel-pad', hidden: true, 'aria-live': 'polite' });
  goBtn.addEventListener('click', run);

  function blocker() {
    if (s.running) return t('transcribe.reasonRunning');
    if (panel.isBusy()) return t('transcribe.reasonDownloading');
    if (!panel.isReady()) return t('transcribe.reasonModel');
    if (!s.source) return t('transcribe.reasonAudio');
    return '';
  }

  function refresh() {
    const why = blocker();
    goBtn.disabled = Boolean(why);
    reason.textContent = why || t('transcribe.ready', { model: modelLabel(panel.modelId()) });
  }

  function renderRun() {
    clear(runCard);
    if (!s.running && !s.error) { runCard.hidden = true; return; }
    runCard.hidden = false;
    if (s.error) {
      add(runCard, h('div', { class: 'verdict', dataset: { state: 'err' } }, h('span', { class: 'verdict-body' }, s.error)));
      return;
    }
    const pct = s.stage === 'transcribe' && s.detail?.total ? Math.round(((s.detail.index) / s.detail.total) * 100) : 0;
    add(runCard, 
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'transcribe.runTitle' }),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => asr.stop() }, icon('stop', 14), h('span', { i18n: 'common.stop' }))),
      h('div', { class: 'stack' },
        stageList(s.stage, s.detail),
        h('div', { class: s.stage === 'transcribe' && s.detail?.total ? 'progress' : 'progress is-indeterminate' }, h('span', { style: { width: `${pct}%` } })),
        h('p', { class: 'help', i18n: 'transcribe.slowNote' })));
  }

  async function run() {
    if (blocker()) return;
    s.running = true;
    s.error = '';
    s.partial = [];
    const lang = panel.lang();
    const modelId = panel.modelId();
    const source = s.source;
    showTranscript(null);
    refresh();
    try {
      const out = await transcribeBlob(source.blob, {
        lang, modelId, cached: s.samples,
        onStage: (stage, detail) => { s.stage = stage; s.detail = detail; renderRun(); },
        onPart: ({ segments }) => {
          s.partial.push(...segments);
          showLive(source);
        },
      });
      s.samples = out.samples;
      await save(source, out.segments, lang, modelId, false);
    } catch (err) {
      if (err.code === 'stopped') {
        if (s.partial.length) await save(source, s.partial, lang, modelId, true);
        toast(t('transcribe.stopped'));
      } else if (err.code === 'undecodable') {
        s.error = t('transcribe.undecodable');
      } else {
        s.error = t('transcribe.failed', { detail: String(err.message || err) });
      }
    } finally {
      s.running = false;
      s.stage = null;
      renderRun();
      renderAudio();
      refresh();
    }
  }

  async function save(source, segments, lang, modelId, partial) {
    const duration = s.samples ? s.samples.length / SAMPLE_RATE : (segments.at(-1)?.end || 0);
    const rec = {
      id: store.uid(), createdAt: Date.now(), title: source.name.replace(/\.[a-z0-9]+$/i, ''),
      lang, model: modelId, duration, segments, partial,
    };
    showTranscript(rec, source.blob);
    try { await store.put('transcripts', rec); } catch { toast(t('transcribe.saveFailed'), 'err'); }
  }

  // ── Transcript card ────────────────────────────────────────────────────
  const transcriptCard = h('section', { class: 'panel panel-pad', hidden: true });
  let player = null;
  let saveTimer = 0;

  function showLive(source) {
    if (!s.partial.length) return;
    if (s.record?.live !== true) {
      showTranscript({ id: 'live', live: true, title: source.name, lang: panel.lang(), duration: 0, segments: s.partial }, null);
    } else {
      editorRef.set(s.partial);
    }
  }

  let editorRef = null;
  function showTranscript(rec, mediaBlob) {
    if (player) { player.destroy(); player = null; }
    clear(transcriptCard);
    s.record = rec;
    if (!rec) { transcriptCard.hidden = true; return; }
    transcriptCard.hidden = false;
    const persist = () => {
      if (rec.live) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => store.put('transcripts', rec).catch(() => {}), 500);
    };
    const editor = createSegmentEditor({
      lang: rec.lang,
      onChange: (segs) => { rec.segments = segs; persist(); },
      onSeek: (sec) => { if (player) { player.seek(sec); player.play(); } },
    });
    editorRef = editor;
    editor.set(rec.segments);
    if (mediaBlob) {
      player = new WavePlayer({ label: t('player.position'), onTime: (p) => editor.highlight(p) });
      player.load(mediaBlob, s.samples, rec.duration || (s.samples ? s.samples.length / SAMPLE_RATE : 0));
    }
    const title = h('input', { class: 'input title-input', value: rec.title, i18nAria: 'transcribe.titleLabel', disabled: rec.live });
    title.addEventListener('input', () => { rec.title = title.value; persist(); });
    const stem = () => fileStem(rec.title, 'transcript');
    const cues = () => rec.segments.filter((x) => x.text.trim());
    add(transcriptCard, 
      h('div', { class: 'panel-head' },
        h('h2', { class: 'panel-title', i18n: rec.live ? 'transcribe.liveTitle' : 'transcribe.transcriptTitle' }),
        rec.partial ? h('span', { class: 'badge', i18n: 'transcribe.partialBadge' }) : null),
      h('div', { class: 'stack' },
        rec.live ? null : title,
        player ? player.el : null,
        rec.segments.length ? editor.el : h('p', { class: 'empty', i18n: rec.live ? 'transcribe.liveEmpty' : 'transcribe.nothingHeard' }),
        rec.live ? null : h('div', { class: 'cluster' },
          h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
            try { await navigator.clipboard.writeText(toTxt(cues()).trim()); toast(t('common.copied')); } catch { toast(t('common.copyFailed'), 'err'); }
          } }, icon('copy', 16), h('span', { i18n: 'common.copy' })),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadBlob(new Blob([toTxt(cues())], { type: 'text/plain' }), `${stem()}.txt`) }, icon('download', 16), 'TXT'),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadBlob(new Blob([toSrt(cues())], { type: 'application/x-subrip' }), `${stem()}.srt`) }, icon('download', 16), 'SRT'),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadBlob(new Blob([toVtt(cues())], { type: 'text/vtt' }), `${stem()}.vtt`) }, icon('download', 16), 'VTT'),
          h('span', { style: { flex: '1' } }),
          h('button', { type: 'button', class: 'btn btn-sm btn-soft', onclick: () => ctx.send('voice', { text: toTxt(cues()).replace(/​/g, '').trim() }) },
            icon('voice', 16), h('span', { i18n: 'transcribe.useInVoice' })))));
  }

  // ── Recent transcripts ─────────────────────────────────────────────────
  const recentList = h('ul', { class: 'rows' });
  const recentCard = h('section', { class: 'panel panel-pad' },
    h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'transcribe.recentTitle' })),
    recentList);

  async function loadRecent() {
    let rows = [];
    try { rows = await store.all('transcripts'); } catch { /* storage unavailable */ }
    clear(recentList);
    if (!rows.length) { add(recentList, h('li', { class: 'empty', i18n: 'transcribe.recentEmpty' })); return; }
    for (const r of rows.slice(0, 30)) {
      add(recentList, h('li', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, r.title),
          h('div', { class: 'row-meta' },
            h('span', null, fmtDur(r.duration)),
            h('span', null, t(`lang.${r.lang}`)),
            h('span', null, t('transcribe.segmentCount', { n: r.segments.length })),
            h('span', null, fmtRelative(r.createdAt)))),
        h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { showTranscript(r, null); transcriptCard.scrollIntoView({ behavior: 'smooth' }); } }, h('span', { i18n: 'common.open' })),
          h('button', { type: 'button', class: 'icon-btn ghost', title: t('common.delete'), 'aria-label': t('common.delete'), onclick: async () => {
            if (await confirmDialog({ title: t('transcribe.deleteTitle'), body: r.title, confirm: t('common.delete'), danger: true })) {
              await store.del('transcripts', r.id);
              if (s.record?.id === r.id) showTranscript(null);
            }
          } }, icon('trash', 18)))));
    }
  }
  window.addEventListener('nv:store', (e) => { if (e.detail.store === 'transcripts') loadRecent(); });

  const head = h('header', { class: 'page-head' }, h('div', null,
    h('h1', { class: 'page-title', tabindex: '-1', i18n: 'transcribe.title' }),
    h('p', { class: 'page-lede', i18n: 'transcribe.lede' })));
  const el = h('div', null, head,
    h('div', { class: 'workspace side-first' },
      h('aside', { class: 'side', 'aria-label': t('asr.language') }, h('div', { class: 'side-scroll' }, panel.el)),
      h('div', { class: 'workspace-main' }, audioCard, action, runCard, transcriptCard, recentCard)));

  renderAudio();
  refresh();
  loadRecent();

  return {
    el,
    lang() {
      for (const b of tabs.querySelectorAll('.seg-btn')) b.firstChild.textContent = t(b.dataset.value === 'record' ? 'transcribe.tabRecord' : 'transcribe.tabUpload');
      panel.refresh();
      renderAudio();
      renderRun();
      if (s.record && !s.record.live) showTranscript(s.record, player ? s.source?.blob : null);
      loadRecent();
      refresh();
    },
  };
}

function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  return `${m}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}
