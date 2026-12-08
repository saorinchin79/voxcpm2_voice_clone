// Audio player with a clickable waveform. Used for finished speech, samples and transcripts.
import { h, icon } from './ui.js';
import { peaks } from './audio.js';
import { clock } from './subs.js';
import { t } from './i18n.js';

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

export class WavePlayer {
  constructor({ onTime, label } = {}) {
    this.onTime = onTime;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.peaks = null;
    this.speed = 0;
    this.playBtn = h('button', { type: 'button', class: 'play-btn', 'aria-label': t('player.play') }, icon('play', 22));
    this.canvas = h('canvas', {
      class: 'wave', tabindex: '0', role: 'slider', 'aria-label': label || t('player.position'),
      'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0',
    });
    this.time = h('span', { class: 'player-time', 'aria-live': 'off' }, '0:00 / 0:00');
    this.speedBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost speed-btn', 'aria-label': t('player.speed') }, '1×');
    this.el = h('div', { class: 'player' },
      this.playBtn, this.canvas,
      h('div', { class: 'player-bar' }, this.time, this.speedBtn));

    this.playBtn.addEventListener('click', () => this.toggle());
    this.speedBtn.addEventListener('click', () => {
      this.speed = (this.speed + 1) % SPEEDS.length;
      this.audio.playbackRate = SPEEDS[this.speed];
      this.speedBtn.textContent = `${SPEEDS[this.speed]}×`;
    });
    for (const ev of ['play', 'pause', 'ended']) this.audio.addEventListener(ev, () => this.syncButton());
    this.audio.addEventListener('timeupdate', () => this.tick());
    this.audio.addEventListener('loadedmetadata', () => this.tick());
    this.bindSeek();
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(this.canvas);
    this.onTheme = () => this.draw();
    window.addEventListener('nv:theme', this.onTheme);
  }

  load(blob, samples, duration) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    this.audio.src = this.url;
    this.duration = duration;
    this.peaks = samples ? peaks(samples, 600) : null;
    this.canvas.setAttribute('aria-valuemax', String(Math.round(duration)));
    this.tick();
    this.draw();
  }

  get position() { return this.audio.currentTime || 0; }

  play() { return this.audio.play().catch(() => {}); }
  pause() { this.audio.pause(); }
  toggle() { if (this.audio.paused) this.play(); else this.pause(); }

  seek(sec) {
    const d = this.duration || this.audio.duration || 0;
    this.audio.currentTime = Math.max(0, Math.min(d, sec));
    this.tick();
  }

  syncButton() {
    const playing = !this.audio.paused;
    this.playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 22));
    this.playBtn.setAttribute('aria-label', playing ? t('player.pause') : t('player.play'));
    if (playing) this.loop();
  }

  loop() {
    cancelAnimationFrame(this.raf);
    const step = () => {
      this.tick();
      if (!this.audio.paused) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  tick() {
    const d = this.duration || this.audio.duration || 0;
    const p = this.position;
    this.time.textContent = `${clock(p)} / ${clock(d)}`;
    this.canvas.setAttribute('aria-valuenow', String(Math.round(p)));
    this.canvas.setAttribute('aria-valuetext', `${clock(p)} / ${clock(d)}`);
    this.draw();
    if (this.onTime) this.onTime(p);
  }

  bindSeek() {
    const at = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const d = this.duration || this.audio.duration || 0;
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d;
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.seek(at(e));
    });
    this.canvas.addEventListener('pointermove', (e) => { if (this.dragging) this.seek(at(e)); });
    this.canvas.addEventListener('pointerup', () => { this.dragging = false; });
    this.canvas.addEventListener('keydown', (e) => {
      const d = this.duration || 0;
      const moves = { ArrowLeft: -5, ArrowRight: 5, ArrowDown: -5, ArrowUp: 5, PageDown: -30, PageUp: 30 };
      if (e.key in moves) this.seek(this.position + moves[e.key]);
      else if (e.key === 'Home') this.seek(0);
      else if (e.key === 'End') this.seek(d);
      else if (e.key === ' ' || e.key === 'Enter') this.toggle();
      else return;
      e.preventDefault();
    });
  }

  draw() {
    const c = this.canvas;
    const w = c.clientWidth;
    const hgt = c.clientHeight;
    if (!w || !hgt) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hgt * dpr);
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const css = getComputedStyle(document.documentElement);
    const base = css.getPropertyValue('--wave').trim() || '#b5c8c5';
    const played = css.getPropertyValue('--wave-played').trim() || '#0a7a72';
    const d = this.duration || this.audio.duration || 0;
    const frac = d ? this.position / d : 0;
    const bar = 3;
    const gap = 2;
    const n = Math.max(1, Math.floor(w / (bar + gap)));
    const src = this.peaks;
    let top = 0;
    if (src) for (let i = 0; i < src.length; i++) if (src[i] > top) top = src[i];
    for (let i = 0; i < n; i++) {
      let v = 0.08;
      if (src && top > 0) {
        const from = Math.floor((i / n) * src.length);
        const to = Math.max(from + 1, Math.floor(((i + 1) / n) * src.length));
        let m = 0;
        for (let j = from; j < to; j++) if (src[j] > m) m = src[j];
        v = Math.max(0.06, m / top);
      }
      const bh = Math.max(2, v * (hgt - 6));
      g.fillStyle = (i + 0.5) / n <= frac ? played : base;
      g.beginPath();
      g.roundRect(i * (bar + gap), (hgt - bh) / 2, bar, bh, 1.5);
      g.fill();
    }
  }

  destroy() {
    this.pause();
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    window.removeEventListener('nv:theme', this.onTheme);
    if (this.url) URL.revokeObjectURL(this.url);
    this.audio.removeAttribute('src');
  }
}
