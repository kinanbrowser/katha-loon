import { html, raw, $, $$, el, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang, has } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, textarea, select, seg, check, wireForm, readForm, showError, table, toast, busy, confirmDialog, emptyState } from '../lib/ui.js';
import { dateTime, dateTimeShort, greg, fmtMoney } from '../lib/fmt.js';
import { pageHead, formDrawer } from './common.js';
import { updateSession, applyPalette, currentPalette } from '../app.js';
import { PALETTES, paletteName } from '../lib/palettes.js';
import { rolePreset, applyRolePreset } from '../lib/role-presets.js';
import { downscaleImage } from '../lib/image.js';
import { toggle } from '../lib/kit.js';
import { DOC_ROUTE } from '../nav.js';
import { EXT } from './settings2.js';
import { WIDGETS, layoutOf, saveLayout } from './dashboard.js';

// Settings grouped by type (owner 2026-12-26). [key, icon, perm module]; a key starting with '/' is a link to that page.
// User preferences (per-user: appearance, dashboard layout, notification categories) live with the
// account/profile area; program settings (company, tax, numbering, print, backup, users) stay here.
const USER_GROUPS = [
  ['g_look', [['appearance', 'palette', null], ['dashboard', 'home', null], ['notifications', 'bell', null]]],
];
const GROUPS = [
  ['g_company', [['company', 'building', 'settings']]],
  ['g_sales', [['sales', 'invoice', 'settings']]],
  ['g_stock', [['inventory', 'product', 'settings'], ['units', 'scale', 'settings'], ['item_categories', 'folder', 'products'], ['/warehouses', 'warehouse', 'settings']]],
  ['g_expenses', [['categories', 'tag', 'settings']]],
  ['g_finance', [['numbering', 'hash', 'settings'], ['/cashboxes', 'vault', 'cashboxes']]],
  ['g_zatca', [['zatca', 'zatca', 'zatca']]],
  ['g_print', [['printing', 'printer', 'settings']]],
  ['g_users', [['users', 'users', 'users'], ['roles', 'shield-user', 'users']]],
  ['g_cloud', [['cloud', 'database', 'settings']]],
  ['g_data', [['backup', 'database', 'settings'], ['import', 'upload', 'settings'], ['audit', 'clock', 'users'], ['integrity', 'check-circle', 'reports'], ['about', 'info', 'settings']]],
];
const SECTIONS = [...USER_GROUPS, ...GROUPS].flatMap(([, it]) => it).filter(([k]) => !k.startsWith('/'));
const USER_SECS = new Set(USER_GROUPS.flatMap(([, it]) => it).map(([k]) => k));
const PERM_MODULES = ['dashboard', 'calendar', 'tasks', 'work_orders', 'quotations', 'receipts', 'payments', 'expenses', 'cashboxes', 'suppliers', 'employees', 'advances', 'payroll', 'reports', 'settings', 'users'];

export async function render(host, ctx) {
  const sec = ctx.params[0];
  const isUser = USER_SECS.has(sec);
  const groups = isUser ? USER_GROUPS : GROUPS;
  const secs = SECTIONS.filter(([k, , m]) => USER_SECS.has(k) === isUser && (!m || can(m, 'view')));
  if (!secs.find(s => s[0] === sec)) return ctx.go('/settings/' + (secs[0] || ['company'])[0]);
  const s = await call('settings.get').catch(() => S.settings);
  host.innerHTML = String(html`${pageHead({ title: sec === 'users' ? t('nav.users') : t(isUser ? 'set.user_title' : 'set.program_title') })}
  <div class="set-layout"><nav class="card set-nav">${groups.map(([g, items]) => { const vis = items.filter(([, , m]) => !m || can(m, 'view')); return vis.length ? html`<div class="set-grp">${html`<div class="set-gt">${t('set.' + g)}</div>`}${vis.map(([k, i]) => (k.startsWith('/') ? html`<button type="button" data-go="${k}">${raw(ic(i, 'sm'))}<span>${t('nav.' + k.slice(1))}</span>${raw(ic('chev-right', 'sm'))}</button>` : html`<button type="button" data-sec="${k}" class="${k === sec ? 'on' : ''}" aria-current="${k === sec ? 'page' : 'false'}">${raw(ic(i, 'sm'))}<span>${t('set.' + k)}</span></button>`))}</div>` : ''; })}</nav><div data-sec-body></div></div>`);
  host.querySelector('.set-nav').addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) return ctx.go(g.dataset.go); const b = e.target.closest('[data-sec]'); if (b) ctx.go('/settings/' + b.dataset.sec); });
  const body = $('[data-sec-body]', host);
  const editable = isUser || can(sec === 'users' ? 'users' : 'settings', 'create');
  const card = (title, inner, foot = true) => html`<form class="card" novalidate data-form><div class="card-h"><h3>${title}</h3></div><div class="card-b">${inner}</div>${foot && editable ? html`<div class="modal-f" style="border-radius:0 0 var(--r-xl) var(--r-xl)">${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}</div>` : ''}</form>`;
  const saveSettings = async (patch, form) => { const b = $('[data-act=save]', form); await busy(b, async () => { try { const ns = await call('settings.save', patch); toast('success', t('common.saved')); await updateSession(null, ns); } catch (e) { showError(form, e); } }); };
  const c = s.company || {}; const P = s.print || {};
  if (EXT[sec]) { await EXT[sec]({ body, ctx, s, editable, saveSettings }); return {}; }

  if (sec === 'company') {
    let logo = c.logo || '';
    body.innerHTML = String(card(t('set.company'), html`<div class="grid2">
      <div class="field span-all"><label>${t('set.logo')}</label><div class="row" style="gap:var(--s4)"><div class="logo-prev" data-logo>${logo ? html`<img src="${logo}" alt="">` : t('set.logo')}</div><div class="col">${editable ? html`<div class="row">${btn(t('common.choose_file'), { icon: 'upload', act: 'logo', size: 'sm' })}${btn(t('common.remove'), { kind: 'ghost', act: 'nologo', size: 'sm' })}</div>` : ''}<span class="hint">${t('set.logo_hint')}</span><span class="hint" data-logo-info></span></div></div></div>
      ${field(t('set.name_ar'), input('name_ar', c.name_ar), { req: true })}${field(t('set.name_en'), input('name_en', c.name_en, { attrs: 'dir="ltr"' }))}
      ${field(t('set.tagline_ar'), input('tagline_ar', c.tagline_ar))}${field(t('set.tagline_en'), input('tagline_en', c.tagline_en, { attrs: 'dir="ltr"' }))}
      ${field(t('set.cr'), input('cr', c.cr, { attrs: 'dir="ltr"' }))}${field(t('set.vat_no'), input('vat_no', c.vat_no, { attrs: 'dir="ltr"' }))}
      ${field(t('set.address_ar'), input('address_ar', c.address_ar))}${field(t('set.address_en'), input('address_en', c.address_en, { attrs: 'dir="ltr"' }))}
      ${field(t('common.phone'), input('phone', c.phone, { attrs: 'dir="ltr"' }))}${field(t('common.email'), input('email', c.email, { attrs: 'dir="ltr"' }))}</div>`));
    const form = $('[data-form]', body); wireForm(form);
    form.addEventListener('click', async e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'logo') { try { const d = await call('settings.pickLogo'); if (d) { const r = await downscaleImage(d); logo = r.dataUrl; $('[data-logo]', form).innerHTML = `<img src="${esc(logo)}" alt="">`; $('[data-logo-info]', form).textContent = t(r.resized ? 'set.logo_resized' : 'set.logo_ok', { w: r.width, h: r.height }); } } catch (err) { toast('error', errMsg(err)); } } if (a.dataset.act === 'nologo') { logo = ''; $('[data-logo]', form).textContent = t('set.logo'); } });
    form.onsubmit = e => { e.preventDefault(); saveSettings({ company: { ...readForm(form), logo } }, form); };
  }
  if (sec === 'dashboard') {
    const lay = layoutOf(); const ws = lay.order.map(id => WIDGETS.find(w => w[0] === id)).filter(w => !w[4] || can(w[4]));
    body.innerHTML = String(html`<form class="card" novalidate data-form><div class="card-h"><h3>${t('set.dashboard')}</h3><a class="btn btn-ghost btn-sm" href="#/">${raw(ic('home', 'sm'))}<span>${t('dash.customize')}</span></a></div><div class="card-b"><p class="hint" style="margin-bottom:var(--s4)">${t('set.dash_note')}</p>
      <div class="dw-list">${ws.map(w => html`<div class="dw-row"><span class="ri">${raw(ic(w[1], 'sm'))}</span>${toggle('show_' + w[0], !lay.hidden.includes(w[0]), t(w[2]))}<span class="grow"></span>${seg('size_' + w[0], [['S', 'set.dash_s'], ['M', 'set.dash_m'], ['L', 'set.dash_l']].map(([value, l]) => ({ value, label: t(l) })), lay.size[w[0]])}</div>`)}</div></div>
      <div class="modal-f" style="border-radius:0 0 var(--r-xl) var(--r-xl)">${btn(t('dash.reset'), { kind: 'ghost', icon: 'undo', act: 'dreset' })}<span class="grow"></span>${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}</div></form>`);
    const form = $('[data-form]', body); wireForm(form);
    form.addEventListener('click', async e => { if (e.target.closest('[data-act=dreset]')) { await saveLayout({ order: WIDGETS.map(w => w[0]), hidden: [], size: Object.fromEntries(WIDGETS.map(w => [w[0], w[3]])) }); toast('success', t('common.saved')); ctx.go('/settings/dashboard'); } });
    form.onsubmit = async e => { e.preventDefault(); const v = readForm(form); const l = layoutOf();
      for (const w of ws) { l.size[w[0]] = v['size_' + w[0]] || l.size[w[0]]; l.hidden = l.hidden.filter(x => x !== w[0]); if (!v['show_' + w[0]]) l.hidden.push(w[0]); }
      try { await saveLayout(l); toast('success', t('common.saved')); } catch (err) { toast('error', errMsg(err)); } };
  }
  if (sec === 'appearance') {
    // Color palette picker: each card is drawn with that palette's own colors
    // (mini sidebar + chart bars, like the starter's Theme picker). Picking a
    // card applies + saves immediately to the current user's prefs; the
    // light/dark/system control below keeps working with every palette.
    const dark = document.documentElement.dataset.theme === 'dark';
    const cur = currentPalette();
    const bars = [42, 68, 54, 88, 62];
    const palCard = x => { const pv = x.preview[dark ? 'dark' : 'light'];
      const style = `--pv-bg:${pv.bg};--pv-card:${pv.card};--pv-sidebar:${pv.sidebar};--pv-primary:${pv.primary};--pv-fg:${pv.fg};--pv-muted:${pv.muted};--pv-border:${pv.border}`;
      return html`<button type="button" class="pal-card ${x.value === cur ? 'on' : ''}" data-pal="${x.value}" role="radio" aria-checked="${x.value === cur}" style="${style}">
        <span class="pal-prev"><span class="pv-side"><i class="pv-dot"></i><i class="pv-line"></i><i class="pv-line"></i><i class="pv-line"></i></span>
        <span class="pv-main"><span class="pv-aa">Aa</span><span class="pv-bars">${bars.map((h, i) => html`<i style="height:${h}%;background:${pv.chart[i % pv.chart.length]}"></i>`)}</span><i class="pv-pill"></i></span></span>
        <span class="pal-meta"><b>${paletteName(x, getLang()) || t('set.palette_brand')}</b><i class="pal-radio"></i></span></button>`; };
    body.innerHTML = String(card(t('set.appearance'), html`<div class="stack" style="max-width:520px">${field(t('set.theme'), seg('theme', [{ value: 'light', label: t('set.light'), icon: 'sun' }, { value: 'dark', label: t('set.dark'), icon: 'moon' }, { value: 'system', label: t('set.system') }], s.theme, { lg: true }))}${field(t('set.language'), seg('lang', [{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }], s.lang, { lg: true }))}${field(t('us.density'), seg('density', [{ value: 'comfortable', label: t('us.comfortable') }, { value: 'compact', label: t('us.compact') }], (S.user.prefs || {}).density || 'comfortable', { lg: true }))}${field(t('us.motion'), seg('motion', [{ value: 'full', label: t('us.motion_full') }, { value: 'reduced', label: t('us.motion_reduced') }], (S.user.prefs || {}).motion || 'full', { lg: true }))}${field(t('set.auto_lock'), input('auto_lock_minutes', s.auto_lock_minutes, { type: 'number', attrs: 'min="0" max="240" data-type="int" dir="ltr"' }))}</div>
      <div class="field" style="margin-top:var(--s6)"><label>${t('set.palette')}</label><span class="hint">${t('set.palette_hint')}</span>
      <div class="pal-grid" role="radiogroup" aria-label="${t('set.palette')}" style="margin-top:var(--s3)">${PALETTES.map(palCard)}</div></div>`));
    const form = $('[data-form]', body); wireForm(form);
    form.addEventListener('click', async e => { const b = e.target.closest('[data-pal]'); if (!b) return;
      const prev = currentPalette(); applyPalette(b.dataset.pal);
      $$('.pal-card', form).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
      try { S.user.prefs = await call('app.userPrefs', { palette: b.dataset.pal }); S.settings = await call('app.prefs', { palette: b.dataset.pal }); toast('success', t('common.saved')); }
      catch (err) { applyPalette(prev); toast('error', errMsg(err)); } });
    form.onsubmit = async e => { e.preventDefault(); const v = readForm(form);
      try { S.user.prefs = await call('app.userPrefs', { density: v.density, motion: v.motion }); document.documentElement.dataset.density = v.density; document.documentElement.dataset.motion = v.motion; } catch (err) { return toast('error', errMsg(err)); }
      saveSettings({ theme: v.theme, lang: v.lang, auto_lock_minutes: v.auto_lock_minutes ?? 0 }, form); };
  }
  if (sec === 'numbering') {
    const boxes = await call('boxes.list', {});
    const codes = Object.keys(s.prefixes); const year = new Date().getFullYear();
    body.innerHTML = String(card(t('set.numbering'), html`<div class="grid3">
      ${field(t('set.vat_rate'), input('vat_rate', (s.vat_rate / 100).toString(), { attrs: 'inputmode="decimal" dir="ltr"' }))}${field(t('set.pad'), input('number_pad', s.number_pad, { type: 'number', attrs: 'min="3" max="8" data-type="int" dir="ltr"' }))}
      ${field(t('set.default_box'), select('default_box_id', boxes.map(b => ({ value: b.id, label: b.name })), s.default_box_id))}<div class="field span2"><label>&nbsp;</label>${check('allow_negative_box', s.allow_negative_box, t('set.allow_negative'))}</div></div>
      <div style="height:20px"></div><div class="sec-t" style="margin-bottom:var(--s25)">${raw(ic('hash', 'sm'))}${t('set.numbering')}</div>
      <div class="grid4">${codes.map(k => field(t('set.prefix', { type: t('doctypes.' + { RV: 'receipt', PV: 'payment', EX: 'expense', PI: 'bill', TR: 'transfer', OB: 'opening', ADV: 'advance', PR: 'payroll', WO: 'work_order', QT: 'quotation' }[k]) }), html`<div class="ibox" dir="ltr"><input name="prefix_${k}" value="${s.prefixes[k]}" dir="ltr" maxlength="8" style="text-transform:uppercase"><span class="adorn mono xs" data-sample="${k}">-${year}-${'1'.padStart(s.number_pad, '0')}</span></div>`))}</div>
      `));
    const form = $('[data-form]', body); wireForm(form);
    form.onsubmit = e => { e.preventDefault(); const v = readForm(form); const rate = Math.round(parseFloat(String(v.vat_rate).replace(',', '.')) * 100); if (!Number.isFinite(rate)) return showError(form, { code: 'INVALID_NUMBER', params: { field: 'vat_rate' } });
      const prefixes = {}; for (const k of codes) prefixes[k] = v['prefix_' + k];
      saveSettings({ vat_rate: rate, number_pad: v.number_pad, default_box_id: +v.default_box_id || null, allow_negative_box: v.allow_negative_box, prefixes}, form); };
  }
  if (sec === 'sales') {
    body.innerHTML = String(card(t('set.sales'), html`<div class="grid3">
      ${field(t('set.due_days'), input('default_due_days', s.default_due_days ?? 30, { type: 'number', attrs: 'min="0" max="365" data-type="int" dir="ltr"' }), { hint: t('set.due_days_hint') })}
      ${field(t('set.qt_validity'), input('quotation_validity_days', s.quotation_validity_days, { type: 'number', attrs: 'min="1" max="365" data-type="int" dir="ltr"' }))}</div>
      <div style="height:20px"></div><div class="grid2">${field(t('set.inv_terms') + ' (AR)', textarea('invoice_terms_ar', s.invoice_terms_ar, { rows: 4 }))}${field(t('set.inv_terms') + ' (EN)', textarea('invoice_terms_en', s.invoice_terms_en, { rows: 4, dir: 'ltr' }))}
      ${field(t('set.qt_terms') + ' (AR)', textarea('quotation_terms_ar', s.quotation_terms_ar, { rows: 4 }))}${field(t('set.qt_terms') + ' (EN)', textarea('quotation_terms_en', s.quotation_terms_en, { rows: 4, dir: 'ltr' }))}</div>`));
    const form = $('[data-form]', body); wireForm(form);
    form.onsubmit = e => { e.preventDefault(); const v = readForm(form); saveSettings({ default_due_days: v.default_due_days, quotation_validity_days: v.quotation_validity_days, invoice_terms_ar: v.invoice_terms_ar, invoice_terms_en: v.invoice_terms_en, quotation_terms_ar: v.quotation_terms_ar, quotation_terms_en: v.quotation_terms_en }, form); };
  }
  if (sec === 'inventory') {
    body.innerHTML = String(card(t('set.inventory'), html`<div class="stack" style="max-width:560px">
      ${toggle('allow_negative_stock', !!s.allow_negative_stock, t('set.neg_stock'), { hint: t('set.neg_stock_hint') })}
      ${toggle('cost_centers_enabled', !!s.cost_centers_enabled, t('set.cost_centers'), { hint: t('set.cost_centers_hint') })}</div>`));
    const form = $('[data-form]', body); wireForm(form);
    form.onsubmit = e => { e.preventDefault(); const v = readForm(form); saveSettings({ allow_negative_stock: !!v.allow_negative_stock, cost_centers_enabled: !!v.cost_centers_enabled }, form); };
  }
  if (sec === 'integrity') {
    body.innerHTML = String(html`<div class="card"><div class="card-h"><h3>${raw(ic('check-circle', 'sm'))}${t('set.integrity')}</h3>${btn(t('set.run_check'), { kind: 'primary', icon: 'refresh', act: 'run', size: 'sm' })}</div><div class="card-b"><p class="hint">${t('integ.intro')}</p><div data-res></div></div></div>`);
    const M = v => fmtMoney(v) + ' ' + t('app.currency');
    const DOCN = /\b[A-Z]{2,4}-\d{4}-\d{3,}\b/g;
    const item = x => {
      let m = /^(.*): ledger (-?\d+) vs (?:docs|advances) (-?\d+)$/.exec(x); if (m) return html`<span>${t('integ.mismatch', { x: m[1], a: M(+m[2]), b: M(+m[3]) })}</span>`;
      m = /^(.*):? negative(?: advance balance)?$/.exec(x); if (m) return html`<span>${t('integ.negative', { x: m[1].replace(/:$/, '') })}</span>`;
      m = /^([a-z_]+)#(\d+)(?:\((\w+)\))?$/.exec(x); if (m) return html`<span>${t('doctypes.' + m[1])} <span class="mono">#${m[2]}</span>${m[3] ? html` · ${t('status.' + m[3])}` : ''}</span>`;
      m = /^([a-z_]+) (\d{4})$/.exec(x); if (m) return html`<span>${has('doctypes.' + m[1]) ? t('doctypes.' + m[1]) : has('nav.' + m[1]) ? t('nav.' + m[1]) : m[1]} — <span class="mono">${m[2]}</span></span>`;
      const nums = x.match(DOCN); if (nums) return html`${nums.map(n => html`<a class="chip plain ig-doc mono" href="#" data-find="${n}">${n}</a>`)}`;
      return html`<span class="mono">${x}</span>`;
    };
    const fmtV = v => Object.fromEntries(Object.entries(v || {}).map(([k, x]) => [k, ['n', 'neg', 'missing', 'count'].includes(k) ? String(x) : M(x)]));
    const show = r => {
      const bad = r.checks.filter(c0 => !c0.ok);
      $('[data-res]', body).innerHTML = String(html`<div class="ig-head ${r.ok ? 'ok' : 'bad'}"><span class="ig-ico">${raw(ic(r.ok ? 'check-circle' : 'alert'))}</span><div class="grow"><b>${r.ok ? t('integ.ok_title') : t('integ.bad_title', { n: bad.length })}</b><small>${t('integ.passed', { n: r.checks.length - bad.length, m: r.checks.length })} · <span class="nw">${t('integ.last', { t: dateTimeShort(r.at, getLang()) })}</span></small></div></div>
      <ul class="ig-list">${[...bad, ...r.checks.filter(c0 => c0.ok)].map(c0 => html`<li class="${c0.ok ? 'ok' : 'bad'}"><span class="ig-i">${raw(ic(c0.ok ? 'check-circle' : 'alert', 'sm'))}</span><div class="grow"><div>${t('integ.' + c0.name + (c0.ok ? '.ok' : '.bad'), { ...fmtV(c0.v), count: String(c0.count || (c0.items || []).length) })}</div>${!c0.ok && c0.items && c0.items.length ? html`<div class="ig-items">${c0.items.map(item)}${c0.count > c0.items.length ? html`<span class="faint">${t('integ.more', { n: c0.count - c0.items.length })}</span>` : ''}</div>` : ''}</div></li>`)}</ul>`);
    };
    const run = async b => { const el2 = $('[data-res]', body); if (!b) el2.innerHTML = `<div class="pv-load"><span class="spin"></span>${t('integ.running')}</div>`;
      try { const r = await (b ? busy(b, () => call('integrity.run')) : call('integrity.run')); show(r); if (b) toast(r.ok ? 'success' : 'warning', r.ok ? t('integ.toast_ok') : t('integ.toast_bad', { n: r.checks.filter(c0 => !c0.ok).length })); } catch (e) { toast('error', errMsg(e)); } };
    body.addEventListener('click', async e => {
      const b = e.target.closest('[data-act=run]'); if (b) return run(b);
      const f = e.target.closest('[data-find]'); if (f) { e.preventDefault(); try { const hits = await call('search.query', { q: f.dataset.find }); const h = (hits || []).find(x => DOC_ROUTE[x.type]); if (h) ctx.go(`${DOC_ROUTE[h.type]}/${h.id}`); } catch (_) { /* */ } }
    });
    run();
  }
  if (sec === 'users') {
    const users = await call('users.list');
    body.innerHTML = String(html`<div class="card"><div class="card-h"><h3>${t('set.users')}</h3>${editable ? btn(t('set.new_user'), { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : ''}</div>
    ${table([{ label: t('common.name'), render: u => html`<span class="row"><span class="avatar">${u.avatar ? html`<img src="${u.avatar}" alt="">` : u.name.slice(0, 1)}</span><span><b class="b" style="display:block">${u.name}</b><span class="mono faint xs">${u.username}</span></span></span>` }, { label: t('set.role'), render: u => chip(u.role === 'admin' ? 'converted' : u.role === 'accountant' ? 'sent' : 'draft', t('roles.' + u.role)) }, { label: t('set.perms'), render: u => (u.perms ? html`<span class="chip warning">${t('set.perm_custom')}</span>` : '—') }, { label: t('set.last_login'), render: u => html`<span class="mono small">${u.last_login ? dateTime(u.last_login, getLang()) : '—'}</span>` }, { label: t('common.status'), render: u => (u.active ? chip('posted', t('common.active')) : chip('cancelled', t('common.inactive'))) }],
      users, { rowAttrs: u => (editable ? `class="click" data-user="${u.id}"` : '') })}</div>`);
    const edit = u => {
      u = u || { role: 'staff' }; const pm = u.permissions || rolePreset(u.role || 'staff');
      const o = formDrawer({ title: u.id ? u.name : t('set.new_user'), icon: 'shield-user', size: 'lg', body: html`<div class="grid2">${field(t('common.name'), input('name', u.name), { req: true })}${field(t('login.username'), input('username', u.username, { attrs: 'dir="ltr"' }), { req: true })}
        ${field(t('common.email'), input('email', u.email || '', { type: 'email', attrs: 'dir="ltr" autocomplete="email"' }))}${field(t('common.phone'), input('phone', u.phone || '', { type: 'tel', attrs: 'dir="ltr" autocomplete="tel"' }))}${field(t('set.role'), select('role', ['admin', 'accountant', 'staff'].map(r => ({ value: r, label: t('roles.' + r) })), u.role))}${field(u.id ? t('set.new_password') : t('login.password'), input('password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }), { req: !u.id, hint: t('set.pw_hint') })}</div>
        <div class="field"><label>${check('custom', !!u.perms, t('set.perm_custom'))}</label><span class="hint">${t('set.perm_note')}</span></div>
        <div class="tbl-wrap" data-perms style="border:1px solid var(--border);border-radius:var(--r-md)"><table class="t perm-grid"><thead><tr><th></th>${['view', 'create', 'post', 'cancel', 'print'].map(a => html`<th>${t('perm.' + a)}</th>`)}</tr></thead><tbody>${PERM_MODULES.map(m => html`<tr><td>${t('nav.' + m)}</td>${['view', 'create', 'post', 'cancel', 'print'].map(a => html`<td><label class="check" style="justify-content:center"><input type="checkbox" data-skip name="p_${m}_${a}"${pm[m] && pm[m][a] ? raw(' checked') : ''}></label></td>`)}</tr>`)}</tbody></table></div>
        ${u.id ? html`<div class="row" data-skip>${btn(u.active ? t('common.deactivate') : t('common.activate'), { kind: u.active ? 'danger' : 'secondary', act: 'toggle', size: 'sm', icon: u.active ? 'x' : 'check' })}</div>` : ''}`,
        onSubmit: async (v, form) => {
          const perms = {}; if (v.custom) for (const m of PERM_MODULES) { perms[m] = {}; for (const a of ['view', 'create', 'post', 'cancel', 'print']) perms[m][a] = form.querySelector(`[name=p_${m}_${a}]`).checked; }
          await call('users.save', { id: u.id, name: v.name, username: v.username, email: v.email, phone: v.phone, role: v.role, password: v.password || undefined, perms: v.custom ? perms : null }); toast('success', t('common.saved')); ctx.go('/settings/users');
        } });
      o.el.addEventListener('change', e => { if (e.target.name === 'role') applyRolePreset(o.el, e.target.value); });
      o.el.addEventListener('click', async e => { if (e.target.closest('[data-act=toggle]')) { try { await call('users.setActive', { id: u.id, active: !u.active }); o.close(); ctx.go('/settings/users'); } catch (err) { toast('error', errMsg(err)); } } });
    };
    body.addEventListener('click', e => { if (e.target.closest('[data-act=new]')) edit(null); const r = e.target.closest('[data-user]'); if (r) edit(users.find(u => u.id === +r.dataset.user)); });
    return { onNew: () => editable && edit(null) };
  }
  return {};
}
