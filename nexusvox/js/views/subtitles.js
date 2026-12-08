// Subtitles: a video, its speech turned into timed captions, edited as it plays.
import { add, h, icon, clear, toast, confirmDialog, downloadBlob, fileStem, dropzone } from '../ui.js';
import { t, fmtDur, fmtRelative, fmtBytes } from '../i18n.js';
import { toSrt, toVtt, parseSubs } from '../subs.js';
import * as store from '../store.js';
import { createAsrPanel } from './asr-panel.js';
import { createSegmentEditor } from './segments.js';
import { transcribeBlob, stageList } from './transcribe.js';
import { asr } from '../asr.js';

const VIDEO_ACCEPT = 'video/*,.mkv,.mov,.mp4,.m4v,.webm,.avi';
const MAX_VIDEO = 2 * 1024 ** 3;

function videoDuration(blob) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    const url = URL.createObjectURL(blob);
    const done = (d) => { URL.revokeObjectURL(url); resolve(Number.isFinite(d) ? d : 0); };
    v.addEventListener('loadedmetadata', () => done(v.duration));
    v.addEventListener('error', () => done(0));
    v.src = url;
  });
}

export function create() {
  const s = { project: null, running: false, stage: null, detail: null, error: '' };
  const el = h('div');

  // ── Landing ────────────────────────────────────────────────────────────
  const fileInput = h('input', { type: 'file', accept: VIDEO_ACCEPT, hidden: true });
  const drop = h('div', { class: 'drop drop-hero' },
    h('div', { class: 'drop-icon', 'aria-hidden': 'true' }, icon('film', 28)),
    h('div', { class: 'drop-title', i18n: 'subs.dropTitle' }),
    h('div', { class: 'drop-hint', i18n: 'subs.dropHint' }),
    h('button', { type: 'button', class: 'btn btn-primary btn-lg', onclick: () => fileInput.click() }, h('span', { i18n: 'subs.choose' })),
    h('p', { class: 'help', i18n: 'subs.localNote' }),
    fileInput);
  dropzone(drop, fileInput, importVideo);
  const projectList = h('ul', { class: 'rows' });
  const storageLine = h('p', { class: 'help', style: { marginTop: '12px' } });
  const landing = h('div', null,
    h('header', { class: 'page-head' }, h('div', null,
      h('h1', { class: 'page-title', tabindex: '-1', i18n: 'subs.title' }),
      h('p', { class: 'page-lede', i18n: 'subs.lede' }))),
    h('div', { class: 'stack' }, drop,
      h('section', { class: 'panel panel-pad' },
        h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'subs.projects' })),
        projectList, storageLine)));

  async function importVideo(file) {
    if (!file.type.startsWith('video/') && !/\.(mkv|mov|mp4|m4v|webm|avi)$/i.test(file.name)) { toast(t('subs.notVideo'), 'err'); return; }
    if (file.size > MAX_VIDEO) { toast(t('transcribe.tooBig'), 'err', 5000); return; }
    const duration = await videoDuration(file);
    const project = {
      id: store.uid(), createdAt: Date.now(), updatedAt: Date.now(),
      name: file.name.replace(/\.[a-z0-9]+$/i, ''), video: file, size: file.size, duration, cues: [],
    };
    try {
      await store.put('subtitles', project);
    } catch {
      toast(t('subs.storageFull'), 'err', 6000);
      return;
    }
    open(project);
  }

  async function loadProjects() {
    let rows = [];
    try { rows = await store.all('subtitles'); } catch { /* storage unavailable */ }
    clear(projectList);
    if (!rows.length) add(projectList, h('li', { class: 'empty', i18n: 'subs.noProjects' }));
    for (const p of rows) {
      add(projectList, h('li', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, p.name),
          h('div', { class: 'row-meta' },
            h('span', null, fmtDur(p.duration)),
            h('span', null, fmtBytes(p.size || p.video?.size || 0)),
            h('span', null, t('subs.cueCount', { n: p.cues.length })),
            h('span', null, fmtRelative(p.updatedAt || p.createdAt)))),
        h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => open(p) }, h('span', { i18n: 'common.open' })),
          h('button', { type: 'button', class: 'icon-btn ghost', title: t('common.delete'), 'aria-label': t('common.delete'), onclick: async () => {
            if (await confirmDialog({ title: t('subs.deleteTitle'), body: t('subs.deleteBody', { name: p.name }), confirm: t('common.delete'), danger: true })) {
              await store.del('subtitles', p.id);
            }
          } }, icon('trash', 18)))));
    }
    const est = await store.estimate().catch(() => null);
    storageLine.textContent = est ? t('subs.storage', { used: fmtBytes(est.usage), free: fmtBytes(Math.max(0, est.quota - est.usage)) }) : '';
  }
  window.addEventListener('nv:store', (e) => { if (e.detail.store === 'subtitles' && !s.project) loadProjects(); });

  // ── Editor ─────────────────────────────────────────────────────────────
  let videoUrl = '';
  let saveTimer = 0;
  let panel = null;
  let paintGoNow = () => {};

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      s.project.updatedAt = Date.now();
      store.put('subtitles', s.project).catch(() => toast(t('subs.saveFailed'), 'err'));
    }, 400);
  }

  function open(project) {
    s.project = project;
    s.error = '';
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(project.video);
    renderEditor();
    window.scrollTo({ top: 0 });
  }

  function close() {
    s.project = null;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = '';
    add(clear(el), landing);
    loadProjects();
  }

  function renderEditor() {
    const p = s.project;
    const video = h('video', { controls: true, playsinline: true, preload: 'metadata', src: videoUrl });
    const overlay = h('div', { class: 'caption-overlay', hidden: true });
    const cues = createSegmentEditor({
      editTimes: true, lang: panel ? panel.lang() : 'km',
      onChange: (list) => { p.cues = list; emptyNote.hidden = list.length > 0; persist(); paintOverlay(); },
      onSeek: (sec) => { video.currentTime = sec; video.play().catch(() => {}); },
    });
    cues.set(p.cues);
    const paintOverlay = () => {
      const now = video.currentTime;
      const cue = p.cues.find((c) => now >= c.start && now < c.end && c.text.trim());
      overlay.hidden = !cue;
      overlay.lang = p.lang || '';
      overlay.textContent = cue ? cue.text : '';
      cues.highlight(now);
    };
    let raf = 0;
    const loop = () => { paintOverlay(); if (!video.paused) raf = requestAnimationFrame(loop); };
    video.addEventListener('play', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); });
    video.addEventListener('seeked', paintOverlay);
    video.addEventListener('timeupdate', paintOverlay);

    const name = h('input', { class: 'input title-input title-input-lg', value: p.name, i18nAria: 'subs.nameLabel' });
    name.addEventListener('input', () => { p.name = name.value; persist(); });
    const importInput = h('input', { type: 'file', accept: '.srt,.vtt,text/vtt', hidden: true });
    importInput.addEventListener('change', async () => {
      const f = importInput.files?.[0];
      importInput.value = '';
      if (!f) return;
      const parsed = parseSubs(await f.text());
      if (!parsed.length) { toast(t('subs.importEmpty'), 'err'); return; }
      if (p.cues.length && !(await confirmDialog({ title: t('subs.replaceTitle'), body: t('subs.replaceBody', { n: p.cues.length }), confirm: t('subs.replace') }))) return;
      setCues(parsed);
      persist();
      toast(t('subs.imported', { n: parsed.length }));
    });
    const stem = () => fileStem(p.name, 'subtitles');

    if (!panel) panel = createAsrPanel({ onChange: () => paintGoNow() });
    const goBtn = h('button', { type: 'button', class: 'btn btn-primary btn-lg' }, icon('subtitles'), h('span', { i18n: 'subs.create' }));
    const reason = h('p', { class: 'actionbar-status', 'aria-live': 'polite' });
    const runBox = h('div', { 'aria-live': 'polite' });
    const paintGo = () => {
      let why = '';
      if (s.running) why = t('transcribe.reasonRunning');
      else if (panel.isBusy()) why = t('transcribe.reasonDownloading');
      else if (!panel.isReady()) why = t('transcribe.reasonModel');
      goBtn.disabled = Boolean(why);
      reason.textContent = why || (p.cues.length ? t('subs.replaceWarning') : t('subs.readyHint'));
    };
    paintGoNow = paintGo;
    const emptyNote = h('p', { class: 'empty', i18n: 'subs.noCues', hidden: p.cues.length > 0 });
    const setCues = (list) => { p.cues = list; cues.set(list); emptyNote.hidden = list.length > 0; };
    const paintRun = () => {
      clear(runBox);
      if (s.error) add(runBox, h('div', { class: 'verdict', dataset: { state: 'err' } }, h('span', { class: 'verdict-body' }, s.error)));
      if (!s.running) return;
      add(runBox, h('div', { class: 'stack-sm', style: { marginTop: '12px' } },
        stageList(s.stage, s.detail),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => asr.stop() }, icon('stop', 14), h('span', { i18n: 'common.stop' }))));
    };
    goBtn.addEventListener('click', async () => {
      if (p.cues.length && !(await confirmDialog({ title: t('subs.replaceTitle'), body: t('subs.replaceBody', { n: p.cues.length }), confirm: t('subs.replace') }))) return;
      s.running = true;
      s.error = '';
      paintGo();
      const found = [];
      try {
        const out = await transcribeBlob(p.video, {
          lang: panel.lang(), modelId: panel.modelId(),
          onStage: (stage, detail) => { s.stage = stage; s.detail = detail; paintRun(); },
          onPart: ({ segments }) => { found.push(...segments); setCues([...found]); },
        });
        p.cues = out.segments;
        p.lang = panel.lang();
        toast(t('subs.created', { n: p.cues.length }));
      } catch (err) {
        if (err.code === 'stopped') { p.cues = found; toast(t('transcribe.stopped')); }
        else if (err.code === 'undecodable') s.error = t('subs.noAudio');
        else s.error = t('transcribe.failed', { detail: String(err.message || err) });
      } finally {
        s.running = false;
        setCues(p.cues);
        persist();
        paintRun();
        paintGo();
      }
    });

    add(clear(el), 
      h('header', { class: 'page-head' },
        h('div', { class: 'cluster', style: { flex: '1', minWidth: '0' } },
          h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: close }, h('span', { i18n: 'subs.back' })),
          h('h1', { class: 'sr-only', tabindex: '-1', i18n: 'subs.title' }),
          name),
        h('div', { class: 'cluster' },
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => importInput.click() }, icon('upload', 16), h('span', { i18n: 'subs.import' })),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadBlob(new Blob([toSrt(p.cues)], { type: 'application/x-subrip' }), `${stem()}.srt`) }, icon('download', 16), 'SRT'),
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => downloadBlob(new Blob([toVtt(p.cues)], { type: 'text/vtt' }), `${stem()}.vtt`) }, icon('download', 16), 'VTT'),
          importInput)),
      h('div', { class: 'workspace' },
        h('div', { class: 'workspace-main' },
          h('div', { class: 'video-wrap' }, video, overlay),
          h('section', { class: 'panel panel-pad' },
            h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', i18n: 'subs.cues' })),
            emptyNote,
            cues.el)),
        h('aside', { class: 'side', 'aria-label': t('subs.create') },
          h('div', { class: 'side-scroll' },
            panel.el,
            h('div', { class: 'panel panel-pad', style: { marginTop: '16px' } },
              h('p', { class: 'small', i18n: 'subs.burnNote' }))),
          h('div', { class: 'side-pin' }, h('div', { class: 'actionbar' },
            h('div', { class: 'actionbar-btns' }, goBtn), reason, runBox)))));
    paintGo();
    paintRun();
  }

  add(el, landing);
  loadProjects();
  return {
    el,
    lang() {
      if (s.project) renderEditor();
      else loadProjects();
    },
  };
}
