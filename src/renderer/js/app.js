// AdShop renderer bootstrap: theme, i18n, auth gate, shell (sidebar/topbar), router, palette, shortcuts, lock.
import { sprite, ic } from './lib/icons.js';
import { loadLang, t, getLang } from './lib/i18n.js';
import { call, setHandlers, errMsg } from './lib/api.js';
import { S, can, prefs } from './lib/state.js';
import { html, raw, esc, mount, el, $, $$, debounce, initials } from './lib/dom.js';
import { toast, menu, overlay, closeTop, topOverlay, confirmDialog } from './lib/ui.js';
import { refreshNotifications, openNotifications } from './lib/notify.js';
import { longDate, hijri, todayISO, fmtMoney } from './lib/fmt.js';
import { autoUpgrade } from './lib/kit.js';
import { score, highlight as hiLite } from './lib/fuzzy.js';
import { brandMark } from './lib/brand.js';
import { relayHtml, wireRelay } from './lib/relay.js';
import { wireSateen } from './lib/sateen.js';
import { wirePour } from './lib/pour.js';
import { loadUnits } from './lib/units.js';
import './lib/grid.js'; // list/report tables → TanStack grid (sort, columns, resize, virtual)
import './lib/numflow.js';
import { NAV, ALL_ITEMS, ROUTES, DOC_ROUTE } from './nav.js';
import { PALETTES, isPalette, paletteName } from './lib/palettes.js';
import * as auth from './pages/auth.js';

const root = document.getElementById('root');
let current = null; // { page, nav, path }
let lockTimer = null;

// ---------- theme ----------
const mq = window.matchMedia('(prefers-color-scheme: dark)');
export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && mq.matches);
  const next = dark ? 'dark' : 'light';
  if (document.documentElement.dataset.theme === next) return;
  withThemeReveal(() => { document.documentElement.dataset.theme = next; });
}
/** Starter view-transition wave on theme/palette switch; instant when unsupported or motion is off. */
export function withThemeReveal(apply) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';
  if (reduce || !document.startViewTransition || !document.documentElement.dataset.theme) return apply();
  document.startViewTransition(apply);
}
mq.addEventListener('change', () => S.settings && applyTheme(S.settings.theme));
/** Color palette (per user, prefs.palette): combines with light/dark above. */
export function applyPalette(palette) {
  const next = isPalette(palette) ? palette : 'katha-loon';
  if (document.documentElement.dataset.palette === next) return;
  withThemeReveal(() => { document.documentElement.dataset.palette = next; });
}
export const currentPalette = () => document.documentElement.dataset.palette || 'katha-loon';

setHandlers({
  onWarn: w => toast('warning', t('warn.' + w.code, { ...w.params, balance: fmtMoney(w.params?.balance || 0) })),
  onAuthLost: code => { if (code === 'LOCKED') showLock(); else boot(); },
});

export async function boot() {
  autoUpgrade(document.body);
  const info = await call('app.info');
  S.info = info; S.settings = info.settings; S.user = info.user;
  applyTheme(S.settings.theme || 'system');
  applyPalette(S.settings.palette); // global look from the first screen (login/setup/lock)
  await loadLang(S.settings.lang || 'ar');
  document.title = 'KTHA LOON';
  if (info.needsSetup) return auth.wizard(root, { onDone: boot });
  if (!S.user) return auth.login(root, { onDone: boot });
  await loadUnits();
  renderShell();
  if (info.locked) showLock();
  armAutoLock();
}

// ---------- shell ----------
function renderShell() {
  applyUserPrefs();
  const c = S.settings.company || {}; const L = getLang();
  const cname = (L === 'en' ? c.name_en || c.name_ar : c.name_ar || c.name_en) || 'KTHA LOON';
  const tag = (L === 'en' ? c.tagline_en || c.tagline_ar : c.tagline_ar || c.tagline_en) || '';
  const collapsed = prefs.get('sidebar.collapsed', false);
  const logo = c.logo ? html`<img src="${c.logo}" alt="">` : brandMark();
  const openGrp = prefs.get('nav.open', null);
  const cur = (location.hash.slice(1) || '').split('?')[0];
  const link = i => html`<a href="#${i.route}" data-nav="${i.id}" ${i.act ? raw(`data-act="${i.act}"`) : ''} title="${t('nav.' + i.id)}">${raw(ic(i.icon))}<span class="lbl">${t('nav.' + i.id)}</span>${i.badge ? html`<span class="badge-n mono hidden" data-badge="${i.badge}"></span><i class="dot hidden" data-dot="${i.badge}"></i>` : ''}</a>`;
  const navHtml = NAV.map(g => {
    const items = g.items.filter(i => ALL_ITEMS.includes(i) && (!i.mod || can(i.mod, 'view')));
    if (!items.length) return '';
    if (!g.group) return html`<div class="ngrp solo">${items.map(link)}</div>`;
    const open = items.some(i => cur.startsWith(i.route)) || (!NAV.some(x => x.group && x.items.some(i => cur.startsWith(i.route))) && openGrp === g.group);
    return html`<div class="ngrp ${open ? 'open' : ''}" data-grp="${g.group}"><button type="button" class="grail" data-fly="${g.group}" aria-haspopup="menu" aria-expanded="false" aria-label="${t('nav.' + g.group)}">${raw(ic(g.icon))}<i class="dot hidden"></i></button><button type="button" class="grp" data-act="grp" aria-expanded="${open}">${raw(ic(g.icon))}<span class="lbl">${t('nav.' + g.group)}</span><i class="gdot hidden" data-gdot></i>${raw(ic('chev-down', 'sm gchev'))}</button><div class="gitems">${items.map(link)}</div></div>`;
  });
  const u = S.user;
  mount(root, html`<div class="app ${collapsed ? 'collapsed' : ''}" id="app">
  <aside class="sidebar">
    <div class="brand"><div class="logo">${logo}</div><div class="nm"><b title="${cname}">${cname}</b>${cname.length < 22 ? html`<small class="ellipsis">${tag}</small>` : ""}</div>
      <button class="btn btn-icon collapse-btn" data-act="collapse" title="${t(collapsed ? 'nav.expand' : 'nav.collapse')}" aria-label="${t('nav.collapse')}">${raw(ic('panel', 'sm'))}</button></div>
    <nav class="nav" aria-label="main">${navHtml}</nav>
    <div class="sb-user" data-act="user" role="button" tabindex="0" aria-haspopup="menu" title="${u.name}"><span class="avw"><span class="avatar">${u.avatar ? html`<img src="${u.avatar}" alt="">` : initials(u.name)}</span><i class="st"></i></span><span class="txt"><b>${u.name}</b><small>${t('roles.' + u.role)}</small></span>${raw(ic('more', 'sm'))}</div>
  </aside>
  <div class="main">
    <header class="topbar">
      <div class="search" data-act="palette" role="button" tabindex="0">${raw(ic('search', 'sm'))}<span class="ph">${t('top.search')}</span><span class="kbd">Ctrl K</span></div>
      <span class="grow"></span>
      <div class="date">${raw(ic('calendar', 'sm'))}<b>${longDate(todayISO(), L)}</b><i class="sep"></i><span class="mono">${hijri(todayISO(), L)}</span></div>
      ${can('settings', 'edit') ? raw(relayHtml()) : ''}
      <button class="btn btn-icon notify-btn" data-act="notify" title="${t('notify.title')}" aria-label="${t('notify.title')}" aria-haspopup="dialog">${raw(ic('bell', 'sm'))}<span class="notify-badge hidden" data-notify-badge></span></button>
      <button class="btn btn-icon lang-btn" data-act="lang" title="${t('top.lang')}" aria-label="${t('top.lang')}">${L === 'ar' ? 'EN' : 'ع'}</button>
      <button class="btn btn-icon" data-act="theme" title="${t(document.documentElement.dataset.theme === 'dark' ? 'top.theme_light' : 'top.theme_dark')}">${raw(ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 'sm'))}</button>
    </header>
    <main class="content" id="content"></main>
  </div></div>`);
  const app = $('#app');
  app.addEventListener('click', onShellClick);
  $('.search', app).addEventListener('keydown', e => { if (e.key === 'Enter') openPalette(); });
  $('.sb-user', app).addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); userMenu($('.sb-user', app)); } });
  if (window.innerWidth < 1200) $('.date', app)?.remove();
  wireRelay($('[data-relay]', app));
  wireSateen($('#content', app));
  wirePour($('#content', app));
  refreshBadges(); refreshNotifications(go);
  route();
}

function onShellClick(e) {
  const a = e.target.closest('[data-act]'); if (!a || !a.closest('.sidebar, .topbar')) return;
  const act = a.dataset.act;
  if (act === 'palette') openPalette();
  else if (act === 'collapse') { const app = $('#app'); app.classList.toggle('collapsed'); prefs.set('sidebar.collapsed', app.classList.contains('collapsed')); const lbl = t(app.classList.contains('collapsed') ? 'nav.expand' : 'nav.collapse'); a.setAttribute('data-tip', lbl); a.setAttribute('aria-label', lbl); a.removeAttribute('title'); }
  else if (act === 'theme') { const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; setPrefs({ theme: next }); }
  else if (act === 'lang') setPrefs({ lang: getLang() === 'ar' ? 'en' : 'ar' });
  else if (act === 'user') userMenu(a);
  else if (act === 'notify') openNotifications(a, go);
  else if (act === 'lock') { e.preventDefault(); lockNow(); }
  else if (act === 'grp') { const g = a.closest('.ngrp'); const open = !g.classList.contains('open'); $$('.nav .ngrp[data-grp]').forEach(x => { const on = open && x === g; x.classList.toggle('open', on); x.querySelector('[data-act=grp]')?.setAttribute('aria-expanded', String(on)); }); prefs.set('nav.open', open ? g.dataset.grp : null); syncRailDots(); }
  else if (act === 'boxes') go('/cashboxes');
}
async function setPrefs(p) {
  try {
    S.settings = await call('app.prefs', p);
    applyTheme(S.settings.theme);
    if (p.lang) await loadLang(S.settings.lang);
    const path = currentPath(); renderShell(); if (path) history.replaceState(null, '', '#' + path);
  } catch (e) { toast('error', errMsg(e)); }
}
function userMenu(anchor) {
  const u = S.user; const dark = document.documentElement.dataset.theme === 'dark';
  menu(anchor, [
    { icon: 'user', label: t('top.profile'), run: () => go('/profile') },
    { icon: 'sliders', label: t('top.user_settings'), run: userSettings },
    { icon: dark ? 'sun' : 'moon', label: t(dark ? 'top.theme_light' : 'top.theme_dark'), run: () => setPrefs({ theme: dark ? 'light' : 'dark' }) },
    { group: 'actions', icon: 'globe', label: t('top.lang'), run: () => setPrefs({ lang: getLang() === 'ar' ? 'en' : 'ar' }) },
    { icon: 'keyboard', label: t('top.shortcuts'), kbd: 'F1', run: shortcutsHelp },
    '-',
    { group: 'actions', icon: 'lock', label: t('top.lock'), kbd: 'Ctrl L', run: lockNow },
    { icon: 'logout', label: t('top.logout'), danger: true, run: logout },
  ], { header: html`<span class="avatar">${u.avatar ? html`<img src="${u.avatar}" alt="">` : initials(u.name)}</span><div><b style="display:block">${u.name}</b><small class="faint">${u.username} · ${t('roles.' + u.role)}</small></div>` });
}
/** Per-user settings (stored on the user via app.userPrefs): theme, language, density, motion. */
function userSettings() {
  let up = S.user.prefs || {}; if (typeof up === 'string') { try { up = JSON.parse(up); } catch (_) { up = {}; } }
  const p = { theme: S.settings.theme || 'system', lang: getLang(), density: up.density || 'comfortable', motion: up.motion || 'full', palette: isPalette(up.palette) ? up.palette : 'katha-loon' };
  const sg = (name, opts) => html`<div class="field"><label>${t('us.' + name)}</label><div class="seg lg" role="radiogroup">${opts.map(([v, l]) => html`<button type="button" data-n="${name}" data-v="${v}" class="${p[name] === v ? 'on' : ''}">${l}</button>`)}</div></div>`;
  const palSel = html`<div class="field"><label>${t('us.palette')}</label><select class="input select" data-pal>${PALETTES.map(x => html`<option value="${x.value}" ${x.value === p.palette ? 'selected' : ''}>${paletteName(x, getLang()) || t('set.palette_brand')}</option>`)}</select></div>`;
  const body = el(html`<div class="stack">${palSel}${sg('theme', [['light', t('us.light')], ['dark', t('us.dark')], ['system', t('us.system')]])}${sg('lang', [['ar', 'العربية'], ['en', 'English']])}${sg('density', [['comfortable', t('us.comfortable')], ['compact', t('us.compact')]])}${sg('motion', [['full', t('us.motion_full')], ['reduced', t('us.motion_reduced')]])}</div>`);
  body.addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; p[b.dataset.n] = b.dataset.v; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
  const foot = el(html`<div style="display:contents"><button class="btn btn-ghost" data-x>${t('common.cancel')}</button><button class="btn btn-primary" data-ok>${raw(ic('save', 'sm'))}<span>${t('common.save')}</span></button></div>`);
  const o = overlay({ title: t('top.user_settings'), icon: 'sliders', body, foot, size: 'sm' });
  foot.addEventListener('click', async e => {
    if (e.target.closest('[data-x]')) return o.close();
    if (!e.target.closest('[data-ok]')) return;
    try { p.palette = body.querySelector('[data-pal]').value;
      S.user.prefs = await call('app.userPrefs', { theme: p.theme, lang: p.lang, density: p.density, motion: p.motion, palette: p.palette }); applyUserPrefs(); o.close(); await setPrefs({ theme: p.theme, lang: p.lang, palette: p.palette }); } catch (err) { toast('error', errMsg(err)); }
  });
}
function applyUserPrefs() { let up = (S.user && S.user.prefs) || {}; if (typeof up === 'string') { try { up = JSON.parse(up); } catch (_) { up = {}; } } document.documentElement.dataset.density = up.density || 'comfortable'; document.documentElement.dataset.motion = up.motion || 'full'; applyPalette(up.palette || (S.settings && S.settings.palette)); }
/** collapsed rail: a section icon shows a dot when any of its items has a badge */
function syncRailDots() { $$('.nav .ngrp[data-grp]').forEach(g => { const has = !!g.querySelector('.gitems .badge-n:not(.hidden)'); const d = g.querySelector('.grail .dot'); if (d) d.classList.toggle('hidden', !has); const gd = g.querySelector('[data-gdot]'); if (gd) gd.classList.toggle('hidden', !has || g.classList.contains('open')); }); }
export { syncRailDots };
async function logout() { if (!(await leaveOk())) return; await call('app.logout'); S.user = null; location.hash = ''; boot(); }
export async function refreshBadges() {
  if (!can('dashboard', 'view')) return;
  try {
    const d = await call('dash.get'); S.badges = d.badges; S.dash = d;
    for (const [k, v] of Object.entries(d.badges)) { const b = document.querySelector(`[data-badge="${k}"]`); const dot = document.querySelector(`[data-dot="${k}"]`); if (b) { b.textContent = v; b.classList.toggle('hidden', !v); } if (dot) dot.classList.toggle('hidden', !v); } syncRailDots();
    const bx = d.boxes[0]; if (bx && $('#sb-box')) { $('#sb-box').textContent = bx.name; $('#sb-bal').textContent = fmtMoney(bx.bal) + ' ' + t('app.currency'); }
  } catch (_) { /* ignore */ }
}

// ---------- router ----------
export const currentPath = () => (location.hash || '#/dashboard').slice(1);
export function go(path) { if ('#' + path === location.hash) route(); else location.hash = path; }
let leaving = false;
async function leaveOk() { if (current && current.page && current.page.isDirty && current.page.isDirty()) return confirmDialog({ title: t('common.dirty'), body: t('common.dirty_q'), tone: 'warning', icon: 'alert', ok: t('common.confirm') }); return true; }
let lastHash = location.hash;
window.addEventListener('hashchange', async () => {
  if (leaving) return;
  if (!(await leaveOk())) { leaving = true; location.hash = lastHash; setTimeout(() => (leaving = false), 0); return; }
  route();
});
async function route() {
  if (!S.user || !$('#content')) return;
  let path = currentPath();
  const [p, qs] = path.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  let match = null;
  for (const [re, page, nav] of ROUTES) { const m = p.match(re); if (m) { match = { page, nav, params: m.slice(1) }; break; } }
  const first = ALL_ITEMS.find(i => can(i.mod, 'view'));
  if (!match) return go(first ? first.route : '/profile');
  const navId = match.nav;
  const item = ALL_ITEMS.find(i => i.id === navId);
  if (item && !can(item.mod, 'view') && !(p === '/settings/users' && can('users', 'view'))) return go(first ? first.route : '/profile');
  lastHash = location.hash;
  $$('.nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === navId));
  // single-open accordion: only the active page's group stays open
  $$('.nav .ngrp[data-grp]').forEach(g => { const on = !!g.querySelector('.gitems a.on'); g.classList.toggle('open', on); g.querySelector('[data-act=grp]')?.setAttribute('aria-expanded', String(on)); g.querySelector('.grail')?.classList.toggle('on', on); });
  if (item) { const g = NAV.find(x => x.group && x.items.includes(item)); if (g) prefs.set('nav.open', g.group); }
  syncRailDots();
  if (current && current.page && current.page.cleanup) current.page.cleanup();
  document.querySelectorAll('.menu').forEach(m => m.remove());
  while (topOverlay()) topOverlay().close();
  const content = $('#content'); content.scrollTop = 0;
  const host = el('<div class="page"></div>'); content.replaceChildren(host);
  const [modName, arg] = match.page.split(':');
  const mod = await import(`./pages/${modName === 'doc' || modName === 'doclist' ? 'docs' : modName}.js`);
  const fn = modName === 'doclist' ? mod.renderList : modName === 'doc' ? mod.renderDoc : mod.render;
  current = { nav: item, path, page: null };
  try {
    const page = await fn(host, { params: match.params, query, type: arg, go, refreshBadges, path }) || {};
    if (current.path === path) current.page = page;
  } catch (e) {
    if (e && (e.code === 'NOT_LOGGED_IN' || e.code === 'LOCKED')) return; // handled by onAuthLost
    console.error(e);
    host.innerHTML = '';
    host.append(el(html`<div class="card"><div class="empty"><div class="ico">${raw(ic('alert', 'lg'))}</div><b>${errMsg(e)}</b><button class="btn btn-secondary" data-back>${t('common.back')}</button></div></div>`));
    host.querySelector('[data-back]').onclick = () => history.back();
  }
}

// ---------- command palette ----------
const COMMANDS = () => [
  ...ALL_ITEMS.filter(i => can(i.mod, 'view')).map(i => ({ group: 'pages', route: i.route, icon: i.icon, label: t('nav.' + i.id), sub: t('palette.go', { x: t('nav.' + i.id) }), run: () => go(i.route), kw: t('nav.' + i.id) })),
  ...ALL_ITEMS.filter(i => i.newRoute && can(i.mod, 'create')).map(i => ({ group: 'actions', route: i.newRoute, icon: 'plus', label: t('palette.create', { x: t('nav.' + i.id) }), run: () => go(i.newRoute), kw: t('common.new') + ' ' + t('nav.' + i.id) })),
  { icon: 'lock', label: t('top.lock'), run: lockNow, kw: 'lock' },
  { group: 'actions', icon: document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', label: t(document.documentElement.dataset.theme === 'dark' ? 'top.theme_light' : 'top.theme_dark'), run: () => setPrefs({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }), kw: 'theme' },
  { icon: 'globe', label: t('top.lang'), run: () => setPrefs({ lang: getLang() === 'ar' ? 'en' : 'ar' }), kw: 'language' },
];
const TYPE_ICON = { work_order: 'orders', quotation: 'quote', receipt: 'receipt-in', payment: 'receipt-out', expense: 'expense', supplier: 'truck', employee: 'users', invoice: 'invoice', customer: 'customer', product: 'product' };
// Palette groups, in display order when there is no query (with a query, groups are ordered by their best score, like cmdk)
const PGROUPS = ['recent', 'pages', 'actions', 'documents', 'customers', 'suppliers', 'employees', 'products'];
const GROUP_OF = { customer: 'customers', supplier: 'suppliers', employee: 'employees', product: 'products' };
const RECENT_KEY = () => 'palette.recent.' + ((S.user && S.user.id) || 0);
export function openPalette() {
  if (document.querySelector('.palette')) return;
  const ov = el(html`<div class="overlay" role="dialog" aria-modal="true" aria-label="${t('common.search')}"><div class="palette"><div class="ibox"><span class="adorn">${raw(ic('search'))}</span><input placeholder="${t('palette.placeholder')}" aria-label="${t('common.search')}" role="combobox" aria-expanded="true" aria-controls="pal-res" aria-autocomplete="list"><span class="adorn"><span class="kbd">Esc</span></span></div><div class="res" id="pal-res" role="listbox"></div><div class="foot">${t('palette.hint')}</div></div></div>`);
  document.body.append(ov);
  const inp = $('input', ov), res = $('.res', ov);
  let items = [], sel = 0, seq = 0;
  const close = () => { ov.classList.add('closing'); setTimeout(() => ov.remove(), 150); };
  const remember = it => { if (!it.rid) return; const r = prefs.get(RECENT_KEY(), []).filter(x => x.rid !== it.rid); r.unshift({ rid: it.rid, icon: it.icon, label: it.label, sub: it.sub || '', route: it.route }); prefs.set(RECENT_KEY(), r.slice(0, 6)); };
  const runIt = it => { close(); remember(it); it.run(); };
  const docItem = h => ({ rid: h.type + ':' + h.id, icon: TYPE_ICON[h.type] || 'file', label: [h.number, h.title].filter(Boolean).join(' · '), sub: `${t('doctypes.' + h.type)}${h.sub && h.type !== 'invoice' ? ' — ' + h.sub : ''}`, route: `${DOC_ROUTE[h.type]}/${h.id}`, group: GROUP_OF[h.type] || 'documents' });
  const cmdItems = () => COMMANDS().map(c => ({ ...c, rid: c.route ? 'route:' + c.route : null, group: c.group }));
  const rank = (list, q) => list.map(it => { const a = score(it.label, q); const b = it.kw ? score(it.kw, q) : { score: 0 }; const c = it.sub ? score(it.sub, q) : { score: 0 };
    return { ...it, s: Math.max(a.score, b.score * 0.9, c.score * 0.8), hl: a.score >= b.score * 0.9 && a.score >= c.score * 0.8 ? a.idx : [] }; }).filter(x => x.s > 0);
  const draw = groups => {
    items = groups.flatMap(g => g.items); sel = Math.min(sel, Math.max(0, items.length - 1)); let i = 0;
    res.innerHTML = groups.map(g => `<div class="grp" role="presentation">${esc(t('palette.g_' + g.id))}</div>` + g.items.map(it => { const k = i++;
      return `<div class="it ${k === sel ? 'on' : ''}" data-i="${k}" role="option" id="pal-${k}" aria-selected="${k === sel}"><span class="pi">${ic(it.icon || 'file', 'sm')}</span><div class="grow"><b class="ellipsis" style="display:block">${it.hl ? hiLite(it.label, it.hl) : esc(it.label)}</b>${it.sub ? `<small class="ellipsis">${esc(it.sub)}</small>` : ''}</div>${it.group === 'recent' ? ic('clock', 'sm') : ''}</div>`; }).join('')).join('')
      || `<div class="empty small">${esc(t('common.no_results'))}</div>`;
    inp.setAttribute('aria-activedescendant', items.length ? 'pal-' + sel : '');
  };
  const update = debounce(async () => {
    const my = ++seq; const q = inp.value.trim();
    if (!q) { // recent first, then pages and actions
      const recent = prefs.get(RECENT_KEY(), []).map(r => ({ ...r, group: 'recent', run: () => go(r.route) }));
      const cmds = cmdItems();
      return draw([{ id: 'recent', items: recent }, { id: 'pages', items: cmds.filter(c => c.group === 'pages').slice(0, 8) }, { id: 'actions', items: cmds.filter(c => c.group === 'actions').slice(0, 6) }].filter(g => g.items.length));
    }
    let hits = []; try { hits = await call('search.query', { q }); } catch (_) { /* */ } if (my !== seq) return;
    const all = rank([...cmdItems(), ...hits.map(h => ({ ...docItem(h), run: () => go(docItem(h).route) }))], q);
    const groups = PGROUPS.slice(1).map(id => ({ id, items: all.filter(x => x.group === id).sort((a, b) => b.s - a.s).slice(0, id === 'documents' ? 8 : 5) })).filter(g => g.items.length);
    groups.sort((a, b) => b.items[0].s - a.items[0].s); sel = 0; draw(groups);
  }, 90);
  inp.addEventListener('input', () => { sel = 0; update(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = items.length ? (sel + 1) % items.length : 0; e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = items.length ? (sel - 1 + items.length) % items.length : 0; e.preventDefault(); }
    else if (e.key === 'Home' && e.ctrlKey) { sel = 0; e.preventDefault(); } else if (e.key === 'End' && e.ctrlKey) { sel = items.length - 1; e.preventDefault(); }
    else if (e.key === 'Enter') { const it = items[sel]; if (it) runIt(it); return; }
    else if (e.key === 'Escape') { close(); return; } else return;
    $$('.it', res).forEach(x => { const on = +x.dataset.i === sel; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    inp.setAttribute('aria-activedescendant', 'pal-' + sel); const on = $('.it.on', res); if (on) on.scrollIntoView({ block: 'nearest' });
  });
  res.addEventListener('mousemove', e => { const x = e.target.closest('.it'); if (x && +x.dataset.i !== sel) { sel = +x.dataset.i; $$('.it', res).forEach(y => y.classList.toggle('on', y === x)); } });
  res.addEventListener('click', e => { const x = e.target.closest('.it'); if (x) runIt(items[+x.dataset.i]); });
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  update(); inp.focus();
}

function shortcutsHelp() {
  const rows = [['Ctrl K', 'keys.k_palette'], ['Ctrl N', 'keys.k_new'], ['Ctrl P', 'keys.k_print'], ['Ctrl S', 'keys.k_save'], ['Ctrl B', 'keys.k_sidebar'], ['Ctrl L', 'keys.k_lock'], ['Esc', 'keys.k_esc']];
  overlay({ title: t('keys.title'), icon: 'keyboard', size: 'sm', body: String(html`<div class="col" style="gap:var(--s25)">${rows.map(([k, l]) => html`<div class="row between"><span>${t(l)}</span><span class="kbd">${k}</span></div>`)}</div>`), foot: null });
}

// ---------- keyboard ----------
document.addEventListener('keydown', e => {
  if (!S.user || document.querySelector('.lockscreen')) return;
  const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
  if (e.key === 'Escape') { if (document.querySelector('.menu')) return; if (closeTop()) e.preventDefault(); return; }
  if (e.key === 'F1') { e.preventDefault(); shortcutsHelp(); return; }
  if (!mod) return;
  if (k === 'k') { e.preventDefault(); openPalette(); }
  else if (k === 'n') { e.preventDefault(); if (topOverlay()) return; const p = current && current.page; if (p && p.onNew) p.onNew(); else if (current && current.nav && current.nav.newRoute && can(current.nav.mod, 'create')) go(current.nav.newRoute); }
  else if (k === 'p') { e.preventDefault(); const p = current && current.page; if (p && p.onPrint) p.onPrint(); }
  else if (k === 's') { e.preventDefault(); const p = current && current.page; if (p && p.onSave) p.onSave(); }
  else if (k === 'b') { e.preventDefault(); $('[data-act=collapse]')?.click(); }
  else if (k === 'l') { e.preventDefault(); lockNow(); }
});

// ---------- lock & auto-lock ----------
async function lockNow() { try { await call('app.lock'); } catch (_) { /* */ } showLock(); }
function showLock() {
  if (document.querySelector('.lockscreen')) return;
  document.querySelectorAll('.menu').forEach(m => m.remove());
  auth.lockScreen(document.body, { user: S.user, onUnlock: () => { armAutoLock(); }, onSwitch: async () => { await call('app.logout'); S.user = null; boot(); } });
}
function armAutoLock() {
  const mins = Number(S.settings.auto_lock_minutes || 0);
  clearTimeout(lockTimer);
  if (!mins) return;
  const reset = () => { clearTimeout(lockTimer); lockTimer = setTimeout(() => { if (S.user && !document.querySelector('.lockscreen')) lockNow(); }, mins * 60000); };
  if (!armAutoLock.wired) { ['mousemove', 'keydown', 'mousedown', 'wheel'].forEach(ev => document.addEventListener(ev, () => armAutoLock.reset && armAutoLock.reset(), { passive: true })); armAutoLock.wired = true; }
  armAutoLock.reset = reset; reset();
}

export async function updateSession(user, settings) { if (user) S.user = user; if (settings) { S.settings = settings; await loadLang(S.settings.lang); } applyTheme(S.settings.theme); renderShell(); }

// ---------- custom window title bar (close / maximize / minimize, at the far left) ----------
function initWinbar() {
  const bar = document.createElement('div'); bar.className = 'winbar';
  // Windows 11 caption glyphs: 10 px, 1 px strokes, drawn crisp
  const svg = p => `<svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">${p}</svg>`;
  const MAX = svg('<rect x=".5" y=".5" width="9" height="9" shape-rendering="crispEdges"/>');
  const RESTORE = svg('<rect x=".5" y="2.5" width="7" height="7" shape-rendering="crispEdges"/><path d="M2.5 2.5V.5h7v7h-2" shape-rendering="crispEdges"/>');
  bar.innerHTML = `<button type="button" class="wb" data-w="close" aria-label="Close">${svg('<path d="M.5.5l9 9M9.5.5l-9 9"/>')}</button>` +
    `<button type="button" class="wb" data-w="max" aria-label="Maximize">${MAX}</button>` +
    `<button type="button" class="wb" data-w="min" aria-label="Minimize">${svg('<path d="M0 5.5h10" shape-rendering="crispEdges"/>')}</button>`;
  document.body.append(bar);
  const maxBtn = bar.querySelector('[data-w="max"]');
  bar.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b && window.adshop && window.adshop.win) window.adshop.win(b.dataset.w); });
  if (window.adshop && window.adshop.onWinState) window.adshop.onWinState(max => { maxBtn.innerHTML = max ? RESTORE : MAX; maxBtn.setAttribute('aria-label', max ? 'Restore' : 'Maximize'); });
}

sprite();
initWinbar();
boot().catch(e => { console.error(e); root.textContent = 'KTHA LOON failed to start: ' + (e && e.message); });
