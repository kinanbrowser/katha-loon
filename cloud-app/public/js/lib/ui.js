// UI component system: buttons, fields, tables, chips, modal/drawer, toasts, menus, skeletons.
import { html, raw, esc, el, $, $$ } from './dom.js';
import { ic } from './icons.js';
import { t } from './i18n.js';
import { fmtMoney, parseMoney, parseQty, fmtQty, greg, hijri } from './fmt.js';
import { getLang } from './i18n.js';
import { errMsg } from './api.js';
import { comboField, dateField } from './kit.js';
import { float } from './float.js';

// ---------- buttons ----------
export function btn(label, { kind = 'secondary', icon, act, size, attrs = '', title, id, type = 'button', disabled } = {}) {
  return html`<button type="${type}" class="btn btn-${kind}${size ? ' btn-' + size : ''}"${act ? raw(` data-act="${esc(act)}"`) : ''}${id ? raw(` id="${esc(id)}"`) : ''}${title ? raw(` title="${esc(title)}"`) : ''}${disabled ? raw(' disabled') : ''} ${raw(attrs)}>${icon ? raw(ic(icon, 'sm')) : ''}${label ? html`<span>${label}</span>` : ''}</button>`;
}
export const iconBtn = (icon, title, act, extra = '') => html`<button type="button" class="btn btn-icon ${raw(extra)}" title="${title}" aria-label="${title}" data-act="${act}">${raw(ic(icon, 'sm'))}</button>`;
export async function busy(button, fn) {
  if (!button) return fn();
  const old = button.innerHTML; button.classList.add('is-busy'); button.innerHTML = `<span class="spin"></span>${button.querySelector('span') ? `<span>${button.querySelector('span').textContent}</span>` : ''}`;
  try { return await fn(); } finally { button.classList.remove('is-busy'); button.innerHTML = old; }
}

// ---------- chips ----------
const STATUS_TONE = { draft: 'neutral', posted: 'success', cancelled: 'danger', new: 'info', design: 'accent', printing: 'warning', installation: 'neutral', delivered: 'success', sent: 'info', accepted: 'success', rejected: 'danger', expired: 'neutral', converted: 'accent', none: 'neutral', late: 'danger' };
export const chip = (status, label) => html`<span class="chip ${STATUS_TONE[status] || 'neutral'}">${label || t('status.' + status)}</span>`;
export const toneChip = (tone, label) => html`<span class="chip ${tone}">${label}</span>`;

// ---------- money / dates ----------
export const money = (h, { cur = true, cls = '' } = {}) => html`<span class="mono ${raw(cls)}">${fmtMoney(h)}</span>${cur ? html`<span class="cur">${t('app.currency')}</span>` : ''}`;
export const dateCell = iso => html`<span class="mono" title="${iso ? hijri(iso, getLang()) : ''}">${greg(iso)}</span>`;
export const dateBoth = iso => html`<span class="mono">${greg(iso)}</span> <span class="faint xs">${hijri(iso, getLang())}</span>`;

// ---------- fields ----------
export function field(label, control, { req, hint, span, name, cls = '' } = {}) {
  return html`<div class="field ${raw(span ? 'span-all' : '')} ${raw(cls)}" ${raw(name ? `data-field="${esc(name)}"` : '')}><label>${label}${req ? html` <span class="req">*</span>` : ''}</label>${control}${hint ? html`<span class="hint">${hint}</span>` : ''}</div>`;
}
const dis = d => (d ? raw(' disabled') : '');
export const input = (name, value = '', { type = 'text', ph = '', disabled, attrs = '', cls = '' } = {}) => html`<input class="input ${raw(cls)}" type="${type}" name="${name}" value="${value ?? ''}" placeholder="${ph}"${dis(disabled)} ${raw(attrs)}>`;
export const textarea = (name, value = '', { ph = '', disabled, rows = 3, dir: d } = {}) => html`<textarea class="input" name="${name}" rows="${rows}" placeholder="${ph}"${d ? raw(` dir="${d}"`) : ''}${dis(disabled)}>${value ?? ''}</textarea>`;
export function select(name, options, value, { disabled, empty, attrs = '' } = {}) {
  // v2: every select is a searchable combobox (hidden input carries the value; change/input events bubble as before)
  return comboField(name, value ?? '', { options, placeholder: empty !== undefined ? (empty || t('common.select')) : t('common.select'), disabled, attrs, clearable: empty !== undefined });
}
export function moneyInput(name, h, { disabled, big, ph = '0.00' } = {}) {
  return html`<div class="ibox money${big ? ' big' : ''}"><input name="${name}" data-type="money" inputmode="decimal" autocomplete="off" value="${h == null || h === '' ? '' : fmtMoney(h)}" placeholder="${ph}"${dis(disabled)}><span class="adorn">${t('app.currency')}</span></div>`;
}
export function dateInput(name, iso, { disabled, min, max } = {}) {
  return dateField(name, iso, { disabled, min, max });
}
export const check = (name, checked, label, { disabled } = {}) => html`<label class="check"><input type="checkbox" name="${name}"${checked ? raw(' checked') : ''}${dis(disabled)}><span>${label}</span></label>`;
export function seg(name, options, value, { lg, disabled } = {}) {
  return html`<div class="seg${lg ? ' lg' : ''}" data-seg="${name}" role="radiogroup">${options.map(o => html`<button type="button" role="radio" aria-checked="${String(o.value) === String(value)}" class="${String(o.value) === String(value) ? 'on' : ''}" data-v="${o.value}"${dis(disabled)}>${o.icon ? raw(ic(o.icon, 'sm')) : ''}${o.label}</button>`)}<input type="hidden" name="${name}" value="${value ?? ''}"></div>`;
}
/** Wire generic behaviours inside a form root: segmented controls, money formatting, hijri hints. */
export function wireForm(root, onChange = () => {}) {
  root.addEventListener('click', e => {
    const b = e.target.closest('.seg button'); if (!b || !root.contains(b) || b.disabled) return;
    const s = b.closest('.seg'); $$('button', s).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    const hid = $('input[type=hidden]', s); hid.value = b.dataset.v; onChange(hid.name, hid.value, hid);
  });
  root.addEventListener('focusout', e => { const i = e.target; if (i.dataset && i.dataset.type === 'money') { const v = parseMoney(i.value); if (Number.isFinite(v)) i.value = fmtMoney(v); } });
  root.addEventListener('input', e => {
    const i = e.target; if (!i.name) return;
    if (i.type === 'hidden' && i.closest('[data-cb],[data-dp],[data-dr]')) return; // handled by 'change'
    if (i.dataset.type === 'date') { const h = root.querySelector(`[data-hijri-for="${i.name}"]`); if (h) h.textContent = i.value ? hijri(i.value, getLang()) : ''; }
    clearError(i);
    onChange(i.name, i.type === 'checkbox' ? i.checked : i.value, i);
  });
  root.addEventListener('change', e => { const i = e.target; if (i.tagName === 'SELECT' || (i.type === 'hidden' && i.closest('[data-cb],[data-dp],[data-dr]')) || i.type === 'checkbox' || i.type === 'date' || i.type === 'month') { clearError(i); onChange(i.name, i.type === 'checkbox' ? i.checked : i.value, i, true); } });
}
/** Read named controls of a container into an object (money -> halalas, qty -> milli, checkbox -> bool). */
export function readForm(root) {
  const o = {};
  for (const i of $$('[name]', root)) {
    if (i.closest('[data-skip]')) continue;
    const n = i.name;
    if (i.type === 'checkbox') o[n] = i.checked;
    else if (i.dataset.type === 'money') { const v = parseMoney(i.value); o[n] = v === null ? null : Number.isFinite(v) ? v : 'NaN'; }
    else if (i.dataset.type === 'qty') { const v = i.value.trim() === '' ? null : parseQty(i.value); o[n] = v === null || Number.isFinite(v) ? v : 'NaN'; }
    else if (i.dataset.type === 'int') o[n] = i.value === '' ? null : Number(i.value);
    else o[n] = i.value;
  }
  return o;
}
export function clearError(i) { const f = i.closest('.field'); if (f) { f.querySelectorAll('.err').forEach(x => x.remove()); f.querySelectorAll('.has-error').forEach(x => { x.classList.remove('has-error'); x.removeAttribute('aria-invalid'); }); } }
/** Show an API validation error next to its field (by params.field) or as a toast. Returns true if placed. */
export function showError(root, e) {
  const msg = errMsg(e);
  const f = e && e.params && e.params.field;
  const target = f && root ? root.querySelector(`[name="${f}"]`) : null;
  if (target) {
    const fld = target.closest('.field');
    (target.closest('.ibox') || target).classList.add('has-error'); target.setAttribute('aria-invalid', 'true');
    if (fld && !fld.querySelector('.err')) fld.insertAdjacentHTML('beforeend', `<span class="err">${esc(msg)}</span>`);
    (target.type === 'hidden' ? (target.closest('.ibox')?.querySelector('input:not([type=hidden])') || target) : target).focus({ preventScroll: false });
    toast('error', msg);
    return true;
  }
  toast('error', msg); return false;
}

// ---------- tables ----------
/** cols: [{key,label,n(umeric),cls,render(row)}] */
// Row actions: table(cols, rows, { acts: { print: row => ..., edit: row => ... } }) adds an actions column (print / edit / open).
const ACTS = new Map(); let actSeq = 0;
const ACT_DEF = { print: ['printer', 'common.print'], edit: ['pen', 'common.edit'], open: ['eye', 'common.open'], pdf: ['download', 'common.pdf'], delete: ['trash', 'common.delete'], cancel: ['x', 'common.cancel'], approve: ['check', 'common.confirm'] };
const DANGER_ACTS = new Set(['delete', 'cancel']);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-ract],[data-rmenu]'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  const tb = b.closest('table[data-tid]'); const reg = tb && ACTS.get(tb.dataset.tid); if (!reg) return;
  const row = reg.rows.find(r => String(r.id) === b.dataset.rid); if (!row) return;
  if (b.dataset.ract) { const fn = reg.acts[b.dataset.ract]; if (fn) fn(row); return; }
  const keys = Object.keys(reg.acts).filter(k => !['open', 'print'].includes(k) && reg.acts[k] && (!reg.acts[k].when || reg.acts[k].when(row))); // eye+print stay visible buttons
  const items = [];
  for (const k of keys.filter(k => !DANGER_ACTS.has(k))) { const [icn, lbl] = ACT_DEF[k] || ['file', k]; items.push({ icon: icn, label: t(lbl), run: () => reg.acts[k](row) }); }
  const danger = keys.filter(k => DANGER_ACTS.has(k));
  if (danger.length) { if (items.length) items.push('-'); for (const k of danger) { const [icn, lbl] = ACT_DEF[k]; items.push({ icon: icn, label: t(lbl), danger: true, run: () => reg.acts[k](row) }); } }
  menu(b, items, { header: t('common.actions') });
}, true);
export function table(cols, rows, { rowAttrs = () => '', empty, foot, acts } = {}) {
  if (!rows.length) return empty || emptyState('inbox');
  const tid = String(++actSeq); // also the grid hook (lib/grid.js hydrates list/report tables)
  if (acts) {
    ACTS.set(tid, { acts, rows }); if (ACTS.size > 30) ACTS.delete(ACTS.keys().next().value);
    const keys = Object.keys(acts).filter(k => acts[k]);
    cols = [...cols, { label: '', cls: 'ract-c', render: r => { const ks = keys.filter(k => !acts[k].when || acts[k].when(r)); if (!ks.length) return '';
      const vis = ks.filter(k => ['open', 'print'].includes(k)); const rest = ks.filter(k => !vis.includes(k));
      const btn1 = k => { const [icn, lbl] = ACT_DEF[k] || ['file', k]; const L = esc(t(lbl)); return `<button type="button" class="btn btn-icon btn-ghost btn-sm" data-ract="${k}" data-rid="${esc(String(r.id))}" data-tip="${L}" aria-label="${L}">${ic(icn, 'sm')}</button>`; };
      const L = esc(t('common.actions'));
      return raw(`<div class="ract">${vis.map(btn1).join('')}${rest.length === 1 ? btn1(rest[0]) : rest.length ? `<button type="button" class="btn btn-icon btn-ghost btn-sm" data-rmenu data-rid="${esc(String(r.id))}" data-tip="${L}" aria-label="${L}" aria-haspopup="menu">${ic('more', 'sm')}</button>` : ''}</div>`); } }];
    for (const k of keys) if (acts[k].fn) acts[k] = Object.assign(acts[k].fn, { when: acts[k].when });
  }
  return html`<div class="tbl-wrap"><table class="t" data-tid="${tid}"><thead><tr>${cols.map(c => html`<th class="${raw((c.n ? 'n ' : '') + (c.cls || ''))}"${c.w ? raw(` style="width:${c.w}"`) : ''}>${c.label}</th>`)}</tr></thead>
  <tbody>${rows.map(r => html`<tr ${raw(rowAttrs(r))}>${cols.map(c => html`<td class="${raw((c.n ? 'n ' : '') + (c.cls || ''))}">${c.render ? c.render(r) : r[c.key] ?? ''}</td>`)}</tr>`)}</tbody>${foot ? raw(foot) : ''}</table></div>`;
}
export function skeletonRows(n = 6, cols = 5) {
  return html`<div class="tbl-wrap"><table class="t"><tbody>${Array.from({ length: n }, () => html`<tr>${Array.from({ length: cols }, (_, i) => html`<td><div class="sk" style="width:${raw(String(40 + ((i * 37) % 50)))}%"></div></td>`)}</tr>`)}</tbody></table></div>`;
}
export function emptyState(icon = 'file', title, hint, action) {
  return html`<div class="empty"><div class="ico">${raw(ic(icon === 'inbox' ? 'file' : icon, 'lg'))}</div><b>${title || t('common.no_data')}</b><span class="small">${hint || ''}</span>${action || ''}</div>`;
}
export const sumbar = items => html`<div class="sumbar" style="--n:${items.length}">${items.map(([k, v, hl]) => html`<div class="${hl ? 'hl' : ''}"><span>${k}</span><b>${v}</b></div>`)}</div>`;

// ---------- overlays ----------
const stack = [];
export function topOverlay() { return stack[stack.length - 1]; }
export function overlay({ title, icon, tone, body, foot, size = '', drawer = false, onClose, closable = true }) {
  const ov = el(html`<div class="overlay ${drawer ? 'drawer-ov' : ''}" role="dialog" aria-modal="true">
    <div class="${drawer ? 'drawer' : 'modal'} ${raw(size)}">
      <div class="modal-h">${icon ? html`<span class="mi ${tone || ''}">${raw(ic(icon))}</span>` : ''}<h3>${title}</h3>${closable ? html`<button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="${t('common.close')}" style="border:0">${raw(ic('x', 'sm'))}</button>` : ''}</div>
      <div class="modal-b"></div>${foot !== null ? html`<div class="modal-f"></div>` : ''}
    </div></div>`);
  const b = $('.modal-b', ov); if (body instanceof Node) b.append(body); else b.innerHTML = String(body ?? '');
  const f = $('.modal-f', ov); if (f && foot) { if (foot instanceof Node) f.append(foot); else f.innerHTML = String(foot); }
  const prevFocus = document.activeElement;
  let closed = false;
  const api = {
    el: ov, body: b, foot: f,
    close(result) {
      if (closed) return; closed = true;
      ov.classList.add('closing');
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      setTimeout(() => { ov.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); }, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dur')) || 0);
      onClose && onClose(result);
    },
    closable,
  };
  ov.addEventListener('mousedown', e => { if (e.target === ov && closable) api.close(); });
  ov.addEventListener('click', e => { if (e.target.closest('[data-close]')) api.close(); });
  ov.addEventListener('keydown', e => { // focus trap
    if (e.key !== 'Tab') return;
    const f = $$('button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]', ov).filter(x => x.offsetParent !== null);
    if (!f.length) return; const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  });
  document.body.append(ov); stack.push(api);
  setTimeout(() => { const fi = $('[autofocus], .modal-b input:not([type=hidden]):not([disabled]), .modal-b select, .modal-b textarea, .modal-f .btn-primary', ov); if (fi) fi.focus(); }, 30);
  return api;
}
export function closeTop() { const o = topOverlay(); if (o && o.closable) { o.close(); return true; } return false; }

/** confirm dialog → resolves {reason} | true | false */
export function confirmDialog({ title, body, ok, tone = 'accent', icon = 'info', reason = false, okKind }) {
  return new Promise(res => {
    const content = el(html`<div><p class="text">${body}</p>${reason ? html`<div class="field" style="margin-top:var(--s35)"><label>${t('common.reason')} <span class="req">*</span></label><textarea class="input" name="reason" rows="2"></textarea></div>` : ''}</div>`);
    const foot = el(html`<div style="display:contents">${btn(t('common.keep'), { kind: 'ghost', act: 'no' })}${btn(ok || t('common.confirm'), { kind: okKind || (tone === 'danger' ? 'danger solid' : 'primary'), act: 'yes' })}</div>`);
    let done = false;
    const o = overlay({ title, icon, tone: tone === 'accent' ? '' : tone, body: content, foot, size: 'sm', onClose: () => { if (!done) res(false); } });
    foot.querySelector('[data-act=no]').onclick = () => o.close();
    foot.querySelector('[data-act=yes]').onclick = () => {
      if (reason) { const r = content.querySelector('[name=reason]'); if (!r.value.trim()) { r.classList.add('has-error'); r.setAttribute('aria-invalid', 'true'); r.focus(); return; } done = true; res({ reason: r.value.trim() }); }
      else { done = true; res(true); }
      o.close();
    };
  });
}

// ---------- toasts (Toast Stack: a peeking pile, newest on top; hover fans it into a list; swipe sideways to dismiss) ----------
let host;
const GAP = 10, PEEK = 10, SHOW = 3;
function layoutToasts() {
  if (!host) return;
  const items = [...host.querySelectorAll('.toast:not(.out)')].reverse(); // newest first
  const open = host.matches(':hover') || host.contains(document.activeElement);
  host.classList.toggle('fanned', open);
  let y = 0;
  items.forEach((n, i) => {
    const h = n.offsetHeight;
    if (open) { n.style.setProperty('--ty', -y + 'px'); n.style.setProperty('--sc', '1'); n.style.opacity = ''; y += h + GAP; }
    else { n.style.setProperty('--ty', -(i * PEEK) + 'px'); n.style.setProperty('--sc', String(1 - i * 0.05)); n.style.opacity = i < SHOW ? '' : '0'; }
    n.style.zIndex = String(100 - i); n.inert = !open && i > 0;
  });
  host.style.height = (open ? Math.max(0, y - GAP) : (items[0] ? items[0].offsetHeight + Math.min(items.length - 1, SHOW - 1) * PEEK : 0)) + 'px';
}
function swipe(n, kill) {
  let x0 = null, dx = 0, id = null;
  n.addEventListener('pointerdown', e => { if (e.button !== 0 || e.target.closest('.x')) return; x0 = e.clientX; dx = 0; id = e.pointerId; n.setPointerCapture(id); n.classList.add('drag'); });
  n.addEventListener('pointermove', e => { if (x0 === null || e.pointerId !== id) return; dx = e.clientX - x0; n.style.setProperty('--tx', dx + 'px'); n.style.setProperty('--fade', String(Math.max(0, 1 - Math.abs(dx) / 220))); });
  const up = () => { if (x0 === null) return; x0 = null; n.classList.remove('drag'); if (Math.abs(dx) > 90) { n.style.setProperty('--tx', (dx > 0 ? 1 : -1) * 480 + 'px'); n.style.setProperty('--fade', '0'); kill(true); } else { n.style.setProperty('--tx', '0px'); n.style.setProperty('--fade', '1'); } };
  n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up);
}
export function toast(type, msg, ms = 4200) {
  if (!host) {
    host = el('<div class="toasts" aria-live="polite"></div>'); document.body.append(host);
    host.addEventListener('mouseenter', layoutToasts); host.addEventListener('mouseleave', layoutToasts);
    host.addEventListener('focusin', layoutToasts); host.addEventListener('focusout', () => setTimeout(layoutToasts));
  }
  const icons = { success: 'check-circle', error: 'alert', warning: 'alert', info: 'info', loading: null };
  const n = el(html`<div class="toast ${type}" role="status"><span class="ti">${type === 'loading' ? raw('<span class="spin"></span>') : raw(ic(icons[type] || 'info', 'sm'))}</span><span class="tt">${msg}</span><button class="x" aria-label="${t('common.close')}">${raw(ic('x', 'sm'))}</button></div>`);
  let left = ms, t0 = Date.now(), timer = null, dead = false;
  const kill = swiped => { if (dead) return; dead = true; clearTimeout(timer); n.classList.add('out'); if (swiped) n.classList.add('swiped'); layoutToasts(); setTimeout(() => { n.remove(); layoutToasts(); }, 260); };
  const arm = () => { clearTimeout(timer); t0 = Date.now(); timer = setTimeout(() => (host.matches(':hover') ? arm() : kill()), left); };
  n.addEventListener('mouseenter', () => { clearTimeout(timer); left = Math.max(1200, left - (Date.now() - t0)); });
  n.addEventListener('mouseleave', arm);
  n.querySelector('.x').onclick = () => kill();
  swipe(n, kill);
  host.append(n); layoutToasts(); requestAnimationFrame(layoutToasts); if (type !== 'loading') arm();
  return { update(nt, nmsg, nms = 4200) { n.className = 'toast ' + nt; n.querySelector('.ti').innerHTML = nt === 'loading' ? '<span class="spin"></span>' : ic(icons[nt] || 'info', 'sm'); n.querySelector('.tt').textContent = nmsg; left = nms; layoutToasts(); if (nt !== 'loading') arm(); }, close: () => kill() };
}
/** Sonner-style loading toast that resolves in place to success/error. */
export function toastLoading(msg) { return toast('loading', msg || t('common.loading'), 0); }


// ---------- faceted filter (starter data-table pattern: dashed button + searchable checkmark popover) ----------
const FACETS = new Map(); let facetSeq = 0;
export function facet(name, label, options, value = '') {
  const id = 'f' + (++facetSeq); FACETS.set(id, { label, options }); if (FACETS.size > 60) FACETS.delete(FACETS.keys().next().value);
  const sel = options.find(o => String(o.value) === String(value));
  return html`<span class="facet-wrap"><button type="button" class="btn btn-sm facet" data-facet="${id}" aria-haspopup="listbox" aria-expanded="false">${raw(ic('plus', 'sm'))}<span>${label}</span>${sel ? html`<span class="facet-badge">${sel.label}</span>` : ''}</button><input type="hidden" name="${name}" value="${value ?? ''}"></span>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-facet]'); if (!b) return;
  e.stopPropagation();
  const reg = FACETS.get(b.dataset.facet); if (!reg) return;
  document.querySelectorAll('.menu').forEach(m => (m._close ? m._close() : m.remove()));
  const wrap = b.closest('.facet-wrap'); const hid = wrap.querySelector('input[type=hidden]');
  const m = el(html`<div class="menu facet-menu" role="listbox" aria-label="${reg.label}"><div class="facet-search">${raw(ic('search', 'sm'))}<input type="text" placeholder="${reg.label}…" aria-label="${reg.label}"></div><div class="facet-list"></div></div>`);
  document.body.append(m);
  const draw = q => {
    const list = reg.options.filter(o => !q || o.label.toLowerCase().includes(q.toLowerCase()));
    $('.facet-list', m).innerHTML = list.map(o => { const on = String(o.value) === hid.value; return `<button type="button" role="option" aria-selected="${on}" data-v="${esc(String(o.value))}"><span class="facet-chk">${on ? ic('check', 'sm') : ''}</span><span>${esc(o.label)}</span></button>`; }).join('')
      + (hid.value ? `<hr><button type="button" data-clear class="facet-clear">${esc(t('grid.clear_filter'))}</button>` : '')
      || `<div class="empty small">${esc(t('common.no_results'))}</div>`;
  };
  draw('');
  const stop = float(b, m, { placement: 'bottom-start', gap: 6, fitHeight: true });
  b.setAttribute('aria-expanded', 'true');
  const close = () => { stop(); m.remove(); b.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); };
  m._close = close;
  const out = ev => { if (!m.contains(ev.target) && !b.contains(ev.target)) close(); };
  const key = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); b.focus(); } };
  setTimeout(() => { document.addEventListener('mousedown', out, true); document.addEventListener('keydown', key, true); }, 0);
  $('.facet-search input', m).addEventListener('input', ev => draw(ev.target.value.trim()));
  m.addEventListener('click', ev => {
    const it = ev.target.closest('button[data-v],button[data-clear]'); if (!it) return;
    hid.value = it.dataset.clear !== undefined ? '' : (hid.value === it.dataset.v ? '' : it.dataset.v);
    const sel = reg.options.find(o => String(o.value) === hid.value);
    b.querySelector('.facet-badge')?.remove();
    if (sel) b.insertAdjacentHTML('beforeend', `<span class="facet-badge">${esc(sel.label)}</span>`);
    hid.dispatchEvent(new Event('change', { bubbles: true }));
    close(); b.focus();
  });
  $('.facet-search input', m).focus();
}, true);

// ---------- dropdown menu ----------
export function menu(anchor, items, { header } = {}) {
  document.querySelectorAll('.menu').forEach(m => (m._close ? m._close() : m.remove()));
  const m = el(html`<div class="menu" role="menu">${header ? html`<div class="mh">${header}</div>` : ''}${items.map((it, i) => it === '-' ? html`<hr>` : html`<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? raw(ic(it.icon, 'sm')) : ''}<span>${it.label}</span>${it.kbd ? html`<span class="kbd" style="margin-inline-start:auto">${it.kbd}</span>` : ''}</button>`)}</div>`);
  document.body.append(m);
  // end-aligned under the trigger (logical: right edge in LTR, left edge in RTL); flips above / shifts at viewport edges
  const stop = float(anchor, m, { placement: 'bottom-end', gap: 6, fitHeight: true });
  const close = () => { stop(); m.remove(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); };
  m._close = close;
  const out = e => { if (!m.contains(e.target)) close(); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...m.querySelectorAll('button[data-i]:not([disabled])')]; const i = bs.indexOf(document.activeElement); bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus(); } };
  setTimeout(() => { document.addEventListener('mousedown', out, true); document.addEventListener('keydown', key, true); }, 0);
  m.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; close(); items[+b.dataset.i].run(); });
  const first = m.querySelector('button'); if (first) first.focus();
  return close;
}
export { fmtQty };
