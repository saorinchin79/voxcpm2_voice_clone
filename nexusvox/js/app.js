// NexusVox shell: navigation, routing, theme and language.
import { add, h, icon, clear, segmented } from './ui.js';
import { t, setLang, getLang, applyI18n } from './i18n.js';
import { getPref, setPref } from './prefs.js';

const ROUTES = [
  { id: 'voice', icon: 'voice', group: 'main', load: () => import('./views/voice.js') },
  { id: 'transcribe', icon: 'transcribe', group: 'studio', load: () => import('./views/transcribe.js') },
  { id: 'subtitles', icon: 'subtitles', group: 'studio', load: () => import('./views/subtitles.js') },
  { id: 'cut', icon: 'cut', group: 'studio', planned: true },
  { id: 'dub', icon: 'dub', group: 'studio', planned: true },
  { id: 'docs', icon: 'docs', group: 'office', planned: true },
  { id: 'sheets', icon: 'sheets', group: 'office', planned: true },
  { id: 'slides', icon: 'slides', group: 'office', planned: true },
  { id: 'settings', icon: 'settings', group: 'foot', load: () => import('./views/settings.js') },
];
const byId = Object.fromEntries(ROUTES.map((r) => [r.id, r]));
const root = document.documentElement;
const embedded = (() => { try { return window.self !== window.top; } catch { return true; } })();
const views = new Map();   // id -> {el, show?, hide?, lang?, receive?}
let current = null;
let firstRoute = true;

const ctx = {
  embedded,
  navigate(id) { location.hash = `#/${id}`; },
  /** Hand something to another page, creating it first if needed. */
  async send(id, message) {
    const v = await ensureView(id);
    v.receive?.(message);
    ctx.navigate(id);
  },
  /** Open a page of the surrounding studio, when NexusVox runs inside it. */
  openStudio(page) {
    if (embedded) window.parent.postMessage({ type: 'nexusvox:studio', page }, location.origin);
    else location.href = '/studio.html';
  },
};

// ── Theme ────────────────────────────────────────────────────────────────
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = getPref('theme');
  const theme = pref || (darkQuery.matches ? 'dark' : 'light');
  if (root.dataset.theme !== theme) {
    root.dataset.theme = theme;
    window.dispatchEvent(new CustomEvent('nv:theme'));
  }
  const btn = document.getElementById('theme-btn');
  if (btn) {
    btn.replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon'));
    const label = t(theme === 'dark' ? 'shell.lightTheme' : 'shell.darkTheme');
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }
}
darkQuery.addEventListener('change', () => { if (!getPref('theme')) applyTheme(); });
window.addEventListener('nv:prefs', (e) => { if (e.detail.path === 'theme') applyTheme(); });

// ── Navigation ───────────────────────────────────────────────────────────
function navLink(r) {
  const label = t(`nav.${r.id}`);
  return h('a', { class: 'nav-link', href: `#/${r.id}`, dataset: { route: r.id }, title: label },
    icon(r.icon),
    h('span', { class: 'label', i18n: `nav.${r.id}` }),
    r.planned ? h('span', { class: 'badge badge-planned', i18n: 'nav.planned' }) : null);
}

function buildNav() {
  const links = document.getElementById('nav-links');
  clear(links);
  add(links, 
    navLink(byId.voice),
    h('div', { class: 'nav-group', i18n: 'nav.groupStudio' }),
    ...ROUTES.filter((r) => r.group === 'studio').map(navLink),
    h('div', { class: 'nav-group', i18n: 'nav.groupOffice' }),
    ...ROUTES.filter((r) => r.group === 'office').map(navLink));

  const foot = document.getElementById('nav-foot');
  clear(foot);
  const langSwitch = segmented({
    label: t('shell.language'),
    items: [{ value: 'km', label: 'ខ្មែរ' }, { value: 'en', label: 'EN' }],
    value: getLang(),
    onChange: (v) => { setPref('uiLang', v); setLang(v); },
  });
  langSwitch.classList.add('lang-switch');
  add(foot, 
    navLink(byId.settings),
    h('div', { class: 'nav-prefs' },
      langSwitch,
      h('button', { type: 'button', class: 'icon-btn', id: 'theme-btn', onclick: () => {
        setPref('theme', root.dataset.theme === 'dark' ? 'light' : 'dark');
        applyTheme();
      } })),
    embedded ? null : h('div', { class: 'account', id: 'account', hidden: true }));
  applyTheme();
  if (!embedded) loadAccount();
}

async function loadAccount() {
  let res;
  try { res = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' }); } catch { return; }
  if (!res.ok) return;
  const data = await res.json().catch(() => ({}));
  const name = data?.user?.username;
  const box = document.getElementById('account');
  if (!name || !box) return;
  add(clear(box), 
    icon('user'),
    h('span', { class: 'account-name' }, name),
    h('a', { class: 'icon-btn ghost', href: '/studio.html', i18nAria: 'shell.openStudio', title: t('shell.openStudio') }, icon('film', 18)),
    h('button', { type: 'button', class: 'icon-btn ghost', i18nAria: 'shell.signOut', title: t('shell.signOut'), onclick: signOut }, icon('logout', 18)));
  box.hidden = false;
}

async function signOut() {
  try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* leave anyway */ }
  location.replace('/login.html');
}

function setDrawer(open) {
  root.classList.toggle('nav-open', open);
  document.getElementById('backdrop').hidden = !open;
  const nav = document.getElementById('nav');
  if (open) nav.querySelector('a, button')?.focus();
  else document.getElementById('menu-btn')?.focus({ preventScroll: true });
}

function setCollapsed(on) {
  root.classList.toggle('nav-collapsed', on);
  setPref('navCollapsed', on);
  const btn = document.getElementById('collapse-btn');
  btn.replaceChildren(icon(on ? 'expand' : 'collapse'));
  const label = t(on ? 'shell.expandNav' : 'shell.collapseNav');
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.setAttribute('aria-expanded', on ? 'false' : 'true');
}

// ── Routing ──────────────────────────────────────────────────────────────
async function ensureView(id) {
  if (views.has(id)) return views.get(id);
  const r = byId[id];
  const mod = r.planned ? await import('./views/planned.js') : await r.load();
  const view = mod.create(ctx, id);
  view.el.hidden = true;
  view.el.classList.add('view');
  document.getElementById('views').appendChild(view.el);
  applyI18n(view.el);
  views.set(id, view);
  return view;
}

async function route() {
  const id = (location.hash.match(/^#\/([a-z]+)/) || [])[1];
  const target = byId[id] ? id : 'voice';
  if (!byId[id] && location.hash !== '#/voice') history.replaceState(null, '', '#/voice');
  if (current === target) return;
  const view = await ensureView(target);
  if (current && views.has(current)) {
    const prev = views.get(current);
    prev.el.hidden = true;
    prev.hide?.();
    root.classList.remove(`view-${current}`);
  }
  current = target;
  view.el.hidden = false;
  root.classList.add(`view-${target}`);
  view.show?.();
  markCurrent();
  updateTitles();
  if (root.classList.contains('nav-open')) setDrawer(false);
  if (!firstRoute) {
    window.scrollTo({ top: 0 });
    (view.el.querySelector('h1') || document.getElementById('main')).focus({ preventScroll: true });
  }
  firstRoute = false;
}

function updateTitles() {
  if (!current) return;
  const name = t(`nav.${current}`);
  document.title = `${name} – NexusVox`;
  document.getElementById('topbar-title').textContent = name;
}

function markCurrent() {
  for (const a of document.querySelectorAll('.nav-link')) {
    if (a.dataset.route === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function onLanguage() {
  buildNav();
  markCurrent();
  applyI18n(document);
  setCollapsed(root.classList.contains('nav-collapsed'));
  for (const v of views.values()) v.lang?.();
  updateTitles();
}

function init() {
  if (embedded) root.classList.add('embedded');
  setLang(getLang());
  buildNav();
  setCollapsed(Boolean(getPref('navCollapsed')));
  document.getElementById('collapse-btn').addEventListener('click', () => setCollapsed(!root.classList.contains('nav-collapsed')));
  document.getElementById('menu-btn').addEventListener('click', () => setDrawer(true));
  document.getElementById('close-btn').addEventListener('click', () => setDrawer(false));
  document.getElementById('backdrop').addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('nav-open')) setDrawer(false); });
  window.addEventListener('nv:lang', onLanguage);
  window.addEventListener('hashchange', route);
  applyI18n(document);
  route();
  // Fetch every page's code once the first one is up. A page fetched later,
  // after a deploy, would be newer than the strings this tab already holds.
  const later = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  later(() => {
    for (const r of ROUTES) r.load?.().catch(() => {});
    import('./views/planned.js').catch(() => {});
  });
}

init();
