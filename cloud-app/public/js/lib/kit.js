// UI kit v2: date picker (Gregorian + Hijri, range with presets), combobox, live amount formatting, tooltips, toggles.
// Components are progressive enhancements: forms keep plain named inputs (ISO dates, ids, halalas) so readForm() works unchanged.
import { html, raw, el, $, $$, esc } from './dom.js';
import { ic } from './icons.js';
import { t, getLang, isRtl } from './i18n.js';
import { fmtMoney, parseMoney, todayISO } from './fmt.js';
import { float, placeOnce } from './float.js';

// ======================================================================= dates
const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const D = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = D(s); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return iso(d); };
const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
const hcache = new Map();
export function hijriParts(s) {
  if (hcache.has(s)) return hcache.get(s);
  const p = Object.fromEntries(hijriFmt.formatToParts(D(s)).filter(x => x.type !== 'literal').map(x => [x.type, Number(String(x.value).replace(/\D/g, ''))]));
  const r = { y: p.year, m: p.month, d: p.day }; hcache.set(s, r); return r;
}
function hijriMonthStart(hy, hm) {
  const est = new Date(Date.UTC(622, 6, 16) + ((hy - 1) * 354.367 + (hm - 1) * 29.5306) * 86400000);
  let s = iso(est);
  for (let i = 0; i < 40; i++) { const p = hijriParts(s); if (p.y === hy && p.m === hm && p.d === 1) return s; const diff = (hy - p.y) * 354 + (hm - p.m) * 29.5 + (1 - p.d); s = addDays(s, Math.abs(diff) > 2 ? Math.round(diff) : Math.sign(diff) || 1); }
  return s;
}
const monthNames = (cal, L) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(L === 'ar' ? `ar-SA-u-ca-${cal}-nu-latn` : `en-GB-u-ca-${cal}`, { month: 'long', timeZone: 'UTC' }).format(cal === 'gregory' ? new Date(Date.UTC(2026, i, 10)) : D(addDays(hijriMonthStart(1448, i + 1), 10))));
const wdNames = L => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(L === 'ar' ? 'ar-SA' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + i)))); // Sun..Sat
export function hijriLabel(s, L = getLang()) { if (!s) return ''; return new Intl.DateTimeFormat(L === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(D(s)).replace(/\s*(هـ|AH)$/, '') + ' ' + t('common.hijri_suffix'); }
export const showDate = s => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
/** Typed date → ISO. Accepts dd/mm/yyyy, d-m-yy, yyyy-mm-dd, ddmmyyyy, Arabic digits. */
export function parseDate(txt) {
  let s = String(txt || '').trim().replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0));
  if (!s) return '';
  let y, m, d;
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(s)) [y, m, d] = s.split(/[-/.]/).map(Number);
  else if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(s)) { [d, m, y] = s.split(/[-/.]/).map(Number); if (y < 100) y += 2000; }
  else if (/^\d{8}$/.test(s)) { d = +s.slice(0, 2); m = +s.slice(2, 4); y = +s.slice(4); }
  else return null;
  const r = `${y}-${pad(m)}-${pad(d)}`; const dt = D(r);
  return iso(dt) === r && y > 1900 && y < 2200 ? r : null;
}
export const PRESETS = () => {
  const td = todayISO(); const d = D(td); const dow = d.getUTCDay(); // week starts Sunday (KSA)
  const y = td.slice(0, 4); const m = +td.slice(5, 7); const q = Math.floor((m - 1) / 3);
  const lmS = addMonths(td.slice(0, 7) + '-01', -1);
  return [
    ['today', t('dp.today'), td, td], ['week', t('dp.this_week'), addDays(td, -dow), addDays(td, 6 - dow)],
    ['month', t('dp.this_month'), td.slice(0, 7) + '-01', iso(new Date(Date.UTC(+y, m, 0)))],
    ['last_month', t('dp.last_month'), lmS, iso(new Date(Date.UTC(+lmS.slice(0, 4), +lmS.slice(5, 7), 0)))],
    ['quarter', t('dp.this_quarter'), `${y}-${pad(q * 3 + 1)}-01`, iso(new Date(Date.UTC(+y, q * 3 + 3, 0)))],
    ['year', t('dp.this_year'), `${y}-01-01`, `${y}-12-31`], ['last_year', t('dp.last_year'), `${+y - 1}-01-01`, `${+y - 1}-12-31`],
  ];
};

let openPop = null;
function closePop() { if (openPop) { const p = openPop; openPop = null; p.stop && p.stop(); p.el.classList.add('out'); setTimeout(() => p.el.remove(), 140); p.onClose && p.onClose(); } }
document.addEventListener('mousedown', e => { if (openPop && !openPop.el.contains(e.target) && !openPop.anchor.contains(e.target)) closePop(); }, true);
// Positioned by Floating UI (flip above near the bottom edge, shift inside the viewport, follows scroll/resize).
function place(pop, anchor) { if (openPop && openPop.el === pop) { openPop.stop && openPop.stop(); openPop.stop = float(anchor, pop, { placement: 'bottom-start', gap: 6 }); } }

/** Calendar popover. opts: { value, range:[from,to]|null, min, max, onPick(iso), onRange(from,to), presets } */
function calendar(anchor, opts) {
  closePop();
  const L = getLang(); const rtl = isRtl();
  let cal = localStorage.getItem('adshop.dp.cal') === 'hijri' ? 'hijri' : 'gregory';
  let view = 'days'; let focus = opts.value || (opts.range && opts.range[0]) || todayISO(); let rangeStart = null; let hover = null;
  const pop = el(html`<div class="dp-pop" role="dialog" aria-label="${t('dp.calendar')}"></div>`);
  document.body.append(pop);
  const state = { el: pop, anchor, onClose: opts.onClose };
  openPop = state;
  const disabled = s => (opts.min && s < opts.min) || (opts.max && s > opts.max);
  const inRange = s => { const [a, b] = rangeStart ? [rangeStart, hover || rangeStart].sort() : (opts.range || []); return a && b && s >= a && s <= b; };
  const draw = (dir = 0) => {
    const td = todayISO(); let headLabel, grid = '';
    if (view === 'days') {
      let first, monthKey;
      if (cal === 'gregory') { first = focus.slice(0, 7) + '-01'; headLabel = [monthNames('gregory', L)[+focus.slice(5, 7) - 1], focus.slice(0, 4)]; monthKey = focus.slice(0, 7); }
      else { const hp = hijriParts(focus); first = hijriMonthStart(hp.y, hp.m); headLabel = [monthNames('islamic-umalqura', L)[hp.m - 1], String(hp.y)]; monthKey = `${hp.y}-${hp.m}`; }
      const start = addDays(first, -D(first).getUTCDay());
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const s = addDays(start, i); const hp = hijriParts(s);
        const inMonth = cal === 'gregory' ? s.slice(0, 7) === monthKey : `${hp.y}-${hp.m}` === monthKey;
        const big = cal === 'gregory' ? +s.slice(8) : hp.d; const small = cal === 'gregory' ? hp.d : +s.slice(8);
        const sel = s === opts.value || (opts.range && (s === opts.range[0] || s === opts.range[1]) && !rangeStart) || s === rangeStart;
        cells.push(html`<button type="button" class="dp-d ${inMonth ? '' : 'om'} ${[5, 6].includes(D(s).getUTCDay()) ? 'we' : ''} ${s === td ? 'td' : ''} ${sel ? 'sel' : ''} ${inRange(s) ? 'rg' : ''} ${s === focus ? 'fx' : ''}" data-d="${s}" ${disabled(s) ? raw('disabled') : ''} tabindex="${s === focus ? 0 : -1}" aria-label="${showDate(s)} — ${hijriLabel(s, L)}" aria-pressed="${sel}"><b>${big}</b><small>${small}</small></button>`);
        if (i === 34 && !cells.slice(28).some(() => false)) { /* keep 6 rows for stable height */ }
      }
      grid = html`<div class="dp-wd">${wdNames(L).map(w => html`<span>${w}</span>`)}</div><div class="dp-grid ${dir ? (dir > 0 ? 'nx' : 'pv') : ''}">${cells}</div>`;
    } else if (view === 'months') {
      const names = monthNames(cal === 'gregory' ? 'gregory' : 'islamic-umalqura', L); const cur = cal === 'gregory' ? +focus.slice(5, 7) : hijriParts(focus).m;
      headLabel = [cal === 'gregory' ? focus.slice(0, 4) : String(hijriParts(focus).y)];
      grid = html`<div class="dp-mg">${names.map((n, i) => html`<button type="button" class="${i + 1 === cur ? 'sel' : ''}" data-m="${i + 1}">${n}</button>`)}</div>`;
    } else {
      const y = cal === 'gregory' ? +focus.slice(0, 4) : hijriParts(focus).y; const base = y - (y % 12);
      headLabel = [`${base} – ${base + 11}`];
      grid = html`<div class="dp-mg">${Array.from({ length: 12 }, (_, i) => base + i).map(v => html`<button type="button" class="${v === y ? 'sel' : ''}" data-y="${v}">${v}</button>`)}</div>`;
    }
    pop.innerHTML = String(html`${opts.presets ? html`<div class="dp-pre">${PRESETS().map(([k, label, a, b]) => html`<button type="button" data-pre="${k}" data-a="${a}" data-b="${b}" class="${opts.range && opts.range[0] === a && opts.range[1] === b ? 'on' : ''}">${label}</button>`)}</div>` : ''}
    <div class="dp-main"><div class="dp-h">
      <button type="button" class="dp-nav" data-nav="-1" aria-label="${t('dp.prev')}">${raw(ic('chev-left', 'sm'))}</button>
      <div class="dp-t">${view === 'days' ? html`<button type="button" data-view="months">${headLabel[0]}</button><button type="button" data-view="years" class="mono">${headLabel[1]}</button>` : html`<button type="button" data-view="${view === 'months' ? 'years' : 'days'}" class="mono">${headLabel[0]}</button>`}</div>
      <button type="button" class="dp-nav" data-nav="1" aria-label="${t('dp.next')}">${raw(ic('chev-right', 'sm'))}</button></div>
      ${grid}
      <div class="dp-f"><div class="seg sm" role="radiogroup"><button type="button" data-cal="gregory" class="${cal === 'gregory' ? 'on' : ''}">${t('dp.gregorian')}</button><button type="button" data-cal="hijri" class="${cal === 'hijri' ? 'on' : ''}">${t('dp.hijri')}</button></div>
      <span class="grow"></span>${opts.clearable !== false ? html`<button type="button" class="btn btn-ghost btn-sm" data-clear>${t('dp.clear')}</button>` : ''}<button type="button" class="btn btn-secondary btn-sm" data-today>${t('dp.today')}</button></div></div>`);
    place(pop, anchor);
    const fx = $('.dp-d.fx', pop); if (fx && document.activeElement && pop.contains(document.activeElement)) fx.focus();
  };
  const step = n => { if (view === 'days') { if (cal === 'gregory') focus = addMonths(focus, n); else { const hp = hijriParts(focus); const nm = hp.m + n; const y = hp.y + Math.floor((nm - 1) / 12); const m = ((nm - 1) % 12 + 12) % 12 + 1; focus = addDays(hijriMonthStart(y, m), Math.min(hp.d, 29) - 1); } } else if (view === 'months') focus = addMonths(focus, 12 * n); else focus = addMonths(focus, 144 * n); draw(n); };
  pop.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.nav) return step(+b.dataset.nav);
    if (b.dataset.view) { view = b.dataset.view; return draw(); }
    if (b.dataset.cal) { cal = b.dataset.cal; localStorage.setItem('adshop.dp.cal', cal); view = 'days'; return draw(); }
    if (b.dataset.m) { if (cal === 'gregory') focus = `${focus.slice(0, 4)}-${pad(b.dataset.m)}-01`; else focus = hijriMonthStart(hijriParts(focus).y, +b.dataset.m); view = 'days'; return draw(); }
    if (b.dataset.y) { if (cal === 'gregory') focus = `${b.dataset.y}-${focus.slice(5, 7)}-01`; else focus = hijriMonthStart(+b.dataset.y, hijriParts(focus).m); view = 'months'; return draw(); }
    if (b.dataset.pre) { opts.onRange(b.dataset.a, b.dataset.b); return closePop(); }
    if (b.hasAttribute('data-today')) { const td = todayISO(); if (opts.range) { opts.onRange(td, td); closePop(); } else { opts.onPick(td); closePop(); } return; }
    if (b.hasAttribute('data-clear')) { if (opts.range) opts.onRange('', ''); else opts.onPick(''); return closePop(); }
    if (b.dataset.d) pick(b.dataset.d);
  });
  pop.addEventListener('mouseover', e => { const b = e.target.closest('.dp-d'); if (b && rangeStart) { hover = b.dataset.d; $$('.dp-d', pop).forEach(x => x.classList.toggle('rg', inRange(x.dataset.d))); } });
  const pick = s => {
    if (disabled(s)) return;
    if (!opts.range) { opts.onPick(s); closePop(); anchor.querySelector('input:not([type=hidden])')?.focus(); return; }
    if (!rangeStart) { rangeStart = s; hover = s; focus = s; draw(); return; }
    const [a, b] = [rangeStart, s].sort(); rangeStart = null; opts.onRange(a, b); closePop();
  };
  pop.addEventListener('keydown', e => {
    const k = e.key; const h = rtl ? -1 : 1;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); anchor.querySelector('input:not([type=hidden])')?.focus(); return; }
    if (view !== 'days' || !e.target.classList.contains('dp-d')) return;
    const mv = { ArrowRight: h, ArrowLeft: -h, ArrowDown: 7, ArrowUp: -7 }[k];
    if (mv) { e.preventDefault(); const old = focus; focus = addDays(focus, mv); const needRedraw = !$(`.dp-d[data-d="${focus}"]:not(.om)`, pop); if (needRedraw) draw(Math.sign(mv)); else { $$('.dp-d', pop).forEach(x => { x.classList.toggle('fx', x.dataset.d === focus); x.tabIndex = x.dataset.d === focus ? 0 : -1; }); } $(`.dp-d[data-d="${focus}"]`, pop)?.focus(); return void old; }
    if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); step(k === 'PageUp' ? -1 : 1); $('.dp-d.fx', pop)?.focus(); return; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); const dw = D(focus).getUTCDay(); focus = addDays(focus, k === 'Home' ? -dw : 6 - dw); draw(); $('.dp-d.fx', pop)?.focus(); return; }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); pick(focus); }
  });
  draw();
  requestAnimationFrame(() => pop.classList.add('in'));
  return state;
}

/** Date input markup (single). The named hidden input carries the ISO value. */
export function dateField(name, value, { disabled, min, max, required, clearable = true } = {}) {
  return html`<div class="dp ibox${disabled ? ' is-disabled' : ''}" data-dp="${name}" ${min ? raw(`data-min="${esc(min)}"`) : ''} ${max ? raw(`data-max="${esc(max)}"`) : ''} ${clearable ? '' : raw('data-noclear')}>
    <input class="dp-in" type="text" inputmode="numeric" autocomplete="off" placeholder="${t('dp.placeholder')}" value="${showDate(value || '')}" aria-label="${t('common.date')}" ${disabled ? raw('disabled') : ''}${required ? raw(' required') : ''}>
    <input type="hidden" name="${name}" value="${value || ''}" data-type="date">
    <span class="dp-hj" data-hijri-for="${name}">${value ? hijriLabel(value) : ''}</span>
    <button type="button" class="dp-btn" tabindex="-1" aria-label="${t('dp.open')}" ${disabled ? raw('disabled') : ''}>${raw(ic('calendar', 'sm'))}</button></div>`;
}
/** Date range (from/to) with presets. */
export function rangeField(from, to, { names = ['from', 'to'] } = {}) {
  return html`<div class="dr ibox" data-dr>
    <span class="adorn">${raw(ic('calendar', 'sm'))}</span>
    <input class="dr-in" type="text" data-k="0" inputmode="numeric" placeholder="${t('common.from')}" value="${showDate(from || '')}" aria-label="${t('common.from')}">
    <span class="dr-sep">${raw(ic('arrow-right', 'sm'))}</span>
    <input class="dr-in" type="text" data-k="1" inputmode="numeric" placeholder="${t('common.to')}" value="${showDate(to || '')}" aria-label="${t('common.to')}">
    <input type="hidden" name="${names[0]}" value="${from || ''}" data-type="date"><input type="hidden" name="${names[1]}" value="${to || ''}" data-type="date">
    <button type="button" class="dp-btn" tabindex="-1" aria-label="${t('dp.presets')}">${raw(ic('chev-down', 'sm'))}</button></div>`;
}
function setHidden(h, v) { if (h.value === v) return; h.value = v; h.dispatchEvent(new Event('input', { bubbles: true })); h.dispatchEvent(new Event('change', { bubbles: true })); }
function wireDate(w) {
  if (w._wired) return; w._wired = true;
  const vis = $('.dp-in', w), hid = $('input[type=hidden]', w), hj = $('.dp-hj', w);
  const sync = () => { vis.value = showDate(hid.value); if (hj) hj.textContent = hid.value ? hijriLabel(hid.value) : ''; w.classList.remove('has-error'); };
  const open = () => { if (vis.disabled) return; calendar(w, { value: hid.value || null, min: w.dataset.min, max: w.dataset.max, clearable: !w.hasAttribute('data-noclear'), onPick: v => { setHidden(hid, v); sync(); } }); w.classList.add('open'); openPop.onClose = () => w.classList.remove('open'); };
  $('.dp-btn', w).addEventListener('click', () => (openPop && openPop.anchor === w ? closePop() : open()));
  vis.addEventListener('keydown', e => { if (e.key === 'ArrowDown' && (e.altKey || !vis.value)) { e.preventDefault(); open(); setTimeout(() => $('.dp-d.fx', openPop && openPop.el)?.focus(), 30); } else if (e.key === 'Enter') { commit(); } });
  vis.addEventListener('input', () => { const v = parseDate(vis.value); if (v) { hid.value = v; if (hj) hj.textContent = hijriLabel(v); } w.classList.toggle('has-error', vis.value !== '' && v === null && vis.value.length >= 8); });
  const commit = () => { const v = parseDate(vis.value); if (v === null) { w.classList.add('has-error'); return; } if ((w.dataset.min && v && v < w.dataset.min) || (w.dataset.max && v && v > w.dataset.max)) { w.classList.add('has-error'); return; } setHidden(hid, v || ''); sync(); };
  vis.addEventListener('blur', commit);
  vis.addEventListener('dblclick', open);
  w.addEventListener('mousedown', e => { if (!e.target.closest('input,button') && !vis.disabled) { e.preventDefault(); openPop && openPop.anchor === w ? closePop() : open(); } });
  hid.addEventListener('dp:set', sync);
}
function wireRange(w) {
  if (w._wired) return; w._wired = true;
  const ins = $$('.dr-in', w), hs = $$('input[type=hidden]', w);
  const sync = () => { ins.forEach((v, i) => { v.value = showDate(hs[i].value); }); };
  const open = () => { calendar(w, { range: [hs[0].value, hs[1].value], presets: true, onRange: (a, b) => { const ch = hs[0].value !== a || hs[1].value !== b; hs[0].value = a; hs[1].value = b; sync(); if (ch) hs.forEach(h => { if (h.isConnected) h.dispatchEvent(new Event('change', { bubbles: true })); }); } }); w.classList.add('open'); openPop.onClose = () => w.classList.remove('open'); };
  hs.forEach(h => h.addEventListener('dp:set', sync)); // setDate() on a range end
  $('.dp-btn', w).addEventListener('click', () => (openPop && openPop.anchor === w ? closePop() : open()));
  w.addEventListener('mousedown', e => { if (!e.target.closest('input,button')) { e.preventDefault(); openPop && openPop.anchor === w ? closePop() : open(); } });
  ins.forEach((v, i) => {
    v.addEventListener('dblclick', open);
    v.addEventListener('blur', () => { const d = parseDate(v.value); if (d === null) { v.closest('.dr').classList.add('has-error'); return; } w.classList.remove('has-error'); setHidden(hs[i], d || ''); sync(); });
    v.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } if (e.key === 'Enter') v.blur(); });
  });
}
/** set value programmatically */
export function setDate(root, name, v) { const h = root.querySelector(`input[type=hidden][name="${name}"]`); if (h) { h.value = v || ''; h.dispatchEvent(new Event('dp:set')); } }

// ======================================================================= combobox
/**
 * comboField(name, value, { options:[{value,label,sub,meta}], loader(q)→Promise<options>, placeholder, create:{label} })
 * Keyboard: ↑/↓ move, Enter pick, Esc close, typing filters (Arabic/English, accents-insensitive).
 */
export function comboField(name, value, { options = [], label = '', placeholder, disabled, attrs = '', clearable = true, free = false } = {}) {
  const cur = options.find(o => String(o.value) === String(value ?? ''));
  const opts = options.map(o => ({ value: String(o.value), label: String(o.label ?? ''), ...(o.sub ? { sub: String(o.sub) } : {}) }));
  return html`<div class="cb ibox${disabled ? ' is-disabled' : ''}${value || label ? ' has-value' : ''}" data-cb="${name}"${free ? raw(' data-free="1"') : ''} data-opts="${JSON.stringify(opts)}" ${raw(attrs)}>
    <input class="cb-in" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off" placeholder="${placeholder || t('common.select')}" value="${cur ? cur.label : label}" ${disabled ? raw('disabled') : ''}>
    <input type="hidden" name="${name}" value="${value ?? ''}">
    ${clearable ? html`<button type="button" class="cb-x" tabindex="-1" aria-label="${t('common.clear')}">${raw(ic('x', 'sm'))}</button>` : ''}
    <span class="cb-car">${raw(ic('chev-down', 'sm'))}</span></div>`;
}
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const combos = new WeakMap();
/** Attach data to a combobox: options list or async loader. onPick(option) optional. */
export function setCombo(root, name, { options, loader, onPick, create } = {}) {
  const w = root.querySelector(`[data-cb="${name}"]`); if (!w) return;
  const st = combos.get(w) || {}; if (options) st.options = options; if (loader) st.loader = loader; if (onPick) st.onPick = onPick; if (create) st.create = create; combos.set(w, st);
  wireCombo(w);
  const hid = $('input[type=hidden]', w); const cur = (st.options || []).find(o => String(o.value) === hid.value); if (cur) $('.cb-in', w).value = cur.label;
}
export function comboValue(root, name, value, label) { const w = root.querySelector(`[data-cb="${name}"]`);
  if (!w) { const f = root.querySelector(`.facet-wrap input[type=hidden][name="${name}"]`); if (f) { f.value = value ?? ''; const b = f.closest('.facet-wrap').querySelector('.facet'); b.querySelector('.facet-badge')?.remove(); if (label) b.insertAdjacentHTML('beforeend', `<span class="facet-badge">${label}</span>`); } return; }
  $('input[type=hidden]', w).value = value ?? ''; $('.cb-in', w).value = label ?? ''; w.classList.toggle('has-value', !!(value || label)); }
function wireCombo(w) {
  if (w._wired) return; w._wired = true;
  const inp = $('.cb-in', w), hid = $('input[type=hidden]', w); let list = [], sel = 0, pop = null, seq = 0, stopF = null;
  // typed: the user has edited the text since the list opened. Until then the list shows ALL options (current one checked
  // and scrolled into view); the text box still shows the current label, selected so typing replaces it.
  let typed = false, prev = null, fresh = false;
  const query = () => (typed ? inp.value.trim() : '');
  const st = () => combos.get(w) || {};
  const close = () => { if (pop) { stopF && stopF(); stopF = null; pop.remove(); pop = null; inp.setAttribute('aria-expanded', 'false'); w.classList.remove('open'); } };
  const render = () => {
    if (!pop) { pop = el('<div class="cb-pop" role="listbox"></div>'); document.body.append(pop); w.classList.add('open'); inp.setAttribute('aria-expanded', 'true');
      pop.addEventListener('mousedown', e => e.preventDefault()); pop.addEventListener('click', e => { const it = e.target.closest('[data-i]'); if (it) choose(+it.dataset.i); }); }
    const q = norm(query()); const hl = s => { if (!q) return esc(s); const n = norm(s); const i = n.indexOf(q); return i < 0 ? esc(s) : esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length)); };
    pop.innerHTML = list.length ? list.map((o, i) => `<div class="cb-it ${i === sel ? 'on' : ''} ${String(o.value) === hid.value ? 'cur' : ''}" role="option" data-i="${i}" aria-selected="${i === sel}">${o.icon ? ic(o.icon, 'sm') : ''}<div class="grow"><b>${hl(o.label)}</b>${o.sub ? `<small>${hl(o.sub)}</small>` : ''}</div>${o.meta ? `<span class="cb-meta">${esc(o.meta)}</span>` : ''}${String(o.value) === hid.value ? ic('check', 'sm') : ''}</div>`).join('')
      : `<div class="cb-empty">${esc(t('common.no_results'))}</div>`;
    if (st().create) pop.insertAdjacentHTML('beforeend', `<div class="cb-create" data-create>${ic('plus', 'sm')}<span>${esc(st().create.label)}${typed && inp.value ? ` “${esc(inp.value)}”` : ''}</span></div>`);
    const c = pop.querySelector('[data-create]'); if (c) c.onclick = () => { const v = inp.value; close(); st().create.run(v); };
    if (!stopF) stopF = float(w, pop, { placement: 'bottom-start', gap: 4, fitHeight: true, matchWidth: true });
    pop.querySelector('.cb-it.on')?.scrollIntoView({ block: 'nearest' });
  };
  const refresh = async () => {
    const my = ++seq; const q = query();
    let opts = st().options || [];
    if (st().loader) { try { opts = await st().loader(q); } catch (_) { opts = []; } if (my !== seq) return; }
    else if (q) { const nq = norm(q); opts = opts.filter(o => norm(o.label + ' ' + (o.sub || '') + ' ' + (o.meta || '')).includes(nq)); }
    list = opts.slice(0, 80); sel = Math.max(0, list.findIndex(o => String(o.value) === hid.value)); render();
  };
  const choose = i => { const o = list[i]; if (!o) return; typed = false; hid.value = o.value; inp.value = o.label; w.classList.add('has-value'); close(); hid.dispatchEvent(new Event('change', { bubbles: true })); hid.dispatchEvent(new Event('input', { bubbles: true })); st().onPick && st().onPick(o); };
  const open = () => { typed = false; prev = { value: hid.value, label: inp.value }; refresh(); };
  inp.addEventListener('focus', () => { fresh = true; open(); });
  inp.addEventListener('mouseup', e => { if (fresh) { e.preventDefault(); fresh = false; } }); // keep the select-all from focus
  inp.addEventListener('mousedown', () => { if (document.activeElement === inp && !pop) { fresh = true; open(); } });
  inp.addEventListener('input', () => { typed = true; fresh = false; if (w.dataset.free) { const cur = (st().options || []).find(o => String(o.value) === hid.value); if (!cur || norm(inp.value) !== norm(cur.label)) hid.value = ''; w.classList.toggle('has-value', !!inp.value); } refresh(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!pop) return open(); sel = Math.min(list.length - 1, sel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
    else if (e.key === 'Enter') { if (pop) { e.preventDefault(); choose(sel); } }
    else if (e.key === 'Escape') { if (pop) { e.preventDefault(); e.stopPropagation(); if (prev) { hid.value = prev.value; inp.value = prev.label; } typed = false; close(); } }
    else if (e.key === 'Tab') { if (pop && typed && inp.value && list[sel] && !w.dataset.free) choose(sel); close(); }
  });
  inp.addEventListener('blur', () => setTimeout(() => { close(); const cur = (st().options || list).find(o => String(o.value) === hid.value); if (!inp.value) { w.classList.remove('has-value'); if (hid.value) { hid.value = ''; hid.dispatchEvent(new Event('change', { bubbles: true })); } } else if (cur && !w.dataset.free) inp.value = cur.label; else if (w.dataset.free) w.classList.add('has-value'); }, 120));
  $('.cb-x', w)?.addEventListener('click', () => { inp.value = ''; hid.value = ''; w.classList.remove('has-value'); hid.dispatchEvent(new Event('change', { bubbles: true })); inp.focus(); });
  // Caret click toggles immediately. When the input is already focused (e.g. right after picking an
  // option) focus() is a no-op and fires no focus event, so open directly — otherwise the menu only
  // appeared after clicking outside and back in.
  $('.cb-car', w)?.addEventListener('mousedown', e => { e.preventDefault(); if (pop) close(); else if (document.activeElement === inp) { fresh = true; open(); } else inp.focus(); });
}

// ======================================================================= amounts, toggles, tooltips
/** Live thousands separators while typing (caret-preserving). */
export function liveMoney(input) {
  const raw0 = input.value; const caret = input.selectionStart ?? raw0.length;
  const digitsBefore = raw0.slice(0, caret).replace(/[^\d.\u0660-\u0669]/g, '').length;
  let s = raw0.replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[^\d.-]/g, '');
  const neg = s.startsWith('-'); s = s.replace(/-/g, '');
  const [i = '', ...rest] = s.split('.'); const f = rest.join('').slice(0, 2);
  const out = (neg ? '-' : '') + i.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (s.includes('.') ? '.' + f : '');
  if (out === raw0) return;
  input.value = out;
  let n = 0, pos = 0; while (pos < out.length && n < digitsBefore) { if (/[\d.]/.test(out[pos])) n++; pos++; }
  input.setSelectionRange(pos, pos);
}
export const toggle = (name, checked, label, { disabled, hint } = {}) => html`<label class="tgl${disabled ? ' is-disabled' : ''}"><input type="checkbox" role="switch" name="${name}" ${checked ? raw('checked') : ''} ${disabled ? raw('disabled') : ''}><span class="tr" aria-hidden="true"><i></i></span><span class="tl">${label}${hint ? html`<small>${hint}</small>` : ''}</span></label>`;

let tipEl = null, tipFor = null, tipTimer = null;
function showTip(target) {
  const txt = target.getAttribute('data-tip'); if (!txt) return;
  if (target.closest('.sidebar .nav') && !target.closest('.app.collapsed .ngrp.solo')) return; // nav: labels when expanded, flyout per section when collapsed; solo items get a side tip
  if (!tipEl) { tipEl = el('<div class="tip" role="tooltip"></div>'); document.body.append(tipEl); }
  tipEl.textContent = txt; tipEl.classList.remove('in'); tipFor = target;
  const side = !!target.closest('.sidebar'); // beside the rail, toward the content; elsewhere above (flips below at the top edge)
  tipEl.classList.toggle('side', side);
  placeOnce(target, tipEl, side ? { placement: 'inline-end', gap: 10, pad: 6 } : { placement: 'top', gap: 8, pad: 6 });
  requestAnimationFrame(() => tipEl && tipEl.classList.add('in'));
}
function hideTip() { clearTimeout(tipTimer); if (tipEl) tipEl.classList.remove('in'); tipFor = null; }
// Themed tooltip only (owner 2026-12-27): native title never coexists with data-tip.
const tipify = n => { if (n && n.hasAttribute && n.hasAttribute('title')) { if (!n.hasAttribute('data-tip') && n.title.trim()) n.setAttribute('data-tip', n.title); if (!n.getAttribute('aria-label') && !n.textContent.trim() && n.title.trim()) n.setAttribute('aria-label', n.title); n.removeAttribute('title'); } };
document.addEventListener('mouseover', e => { tipify(e.target.closest && e.target.closest('[title]:not(svg *):not(iframe)')); const t2 = e.target.closest('[data-tip]'); if (t2 === tipFor) return; hideTip(); if (t2) tipTimer = setTimeout(() => showTip(t2), 380); });
document.addEventListener('focusin', e => { tipify(e.target.closest && e.target.closest('[title]')); const t2 = e.target.closest('[data-tip]'); if (t2 && e.target.matches(':focus-visible')) showTip(t2); });
document.addEventListener('focusout', hideTip); document.addEventListener('mousedown', hideTip, true); document.addEventListener('scroll', hideTip, true);

// Chart tooltip, ported from the starter's ChartTooltipContent (indicator='dashed'):
// rounded popover, category title, one row per series with a dashed vertical color
// marker, muted label and mono value aligned to the far side. Any element carrying
// data-ctip (see ctip()) gets it on hover, focus and tap; an SVG .cband anchor also
// lights its category band and dims the other groups' bars (the hover cursor).
export const ctip = (title, rows) => encodeURIComponent(JSON.stringify({ t: title, r: rows }));
let ctEl = null, ctFor = null;
function ctHide() {
  if (ctEl) ctEl.classList.remove('in');
  if (ctFor) { ctFor.classList.remove('on'); const svg = ctFor.closest('svg'); if (svg) svg.querySelectorAll('.cbar.dim').forEach(b => b.classList.remove('dim')); }
  ctFor = null;
}
function ctShow(target) {
  let data; try { data = JSON.parse(decodeURIComponent(target.getAttribute('data-ctip'))); } catch (_) { return; }
  if (!ctEl) { ctEl = el('<div class="ctip" role="tooltip"></div>'); document.body.append(ctEl); }
  ctHide(); ctFor = target; target.classList.add('on');
  const svg = target.closest('svg');
  if (svg && target.dataset.g != null) svg.querySelectorAll('.cbar').forEach(b => b.classList.toggle('dim', b.dataset.g !== target.dataset.g));
  ctEl.replaceChildren();
  const title = el('<div class="ctip-t"></div>'); title.textContent = data.t; ctEl.append(title);
  for (const [label, color, value] of data.r) {
    const row = el('<div class="ctip-r"><i></i><span class="ctip-l"></span><b class="mono"></b></div>');
    row.querySelector('i').style.borderColor = color;
    row.querySelector('.ctip-l').textContent = label;
    row.querySelector('b').textContent = value;
    ctEl.append(row);
  }
  ctEl.classList.add('in');
  const a = target.getBoundingClientRect(), w = ctEl.offsetWidth, h = ctEl.offsetHeight;
  const x = Math.min(Math.max(8, a.left + a.width / 2 - w / 2), innerWidth - w - 8);
  const y = a.top - h - 10 >= 8 ? a.top - h - 10 : Math.min(a.bottom + 10, innerHeight - h - 8);
  ctEl.style.left = x + 'px'; ctEl.style.top = y + 'px';
}
document.addEventListener('pointerover', e => { const t2 = e.target.closest && e.target.closest('[data-ctip]'); if (t2 && t2 !== ctFor) ctShow(t2); });
document.addEventListener('pointerout', e => { const t2 = e.target.closest && e.target.closest('[data-ctip]'); if (t2 && t2 === ctFor && !(e.relatedTarget && t2.contains(e.relatedTarget))) ctHide(); });
document.addEventListener('focusin', e => { const t2 = e.target.closest && e.target.closest('[data-ctip]'); if (t2) ctShow(t2); });
document.addEventListener('focusout', e => { if (ctFor && e.target === ctFor) ctHide(); });
document.addEventListener('click', e => { const t2 = e.target.closest && e.target.closest('[data-ctip]'); if (e.pointerType === 'touch' || matchMedia('(hover:none)').matches) { if (t2 && t2 !== ctFor) ctShow(t2); else if (!t2) ctHide(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') ctHide(); });
addEventListener('hashchange', ctHide);
document.addEventListener('scroll', () => { if (!(ctFor && ctFor.matches(':hover'))) ctHide(); }, true); addEventListener('resize', ctHide);

/** Enhance a subtree: date pickers, ranges, comboboxes, icon-button tooltips, live money. Idempotent. */
export function upgrade(root) {
  $$('[data-dp]', root).forEach(wireDate);
  $$('[data-dr]', root).forEach(wireRange);
  $$('[data-cb]', root).concat(root.matches && root.matches('[data-cb]') ? [root] : []).forEach(w => { if (!combos.has(w)) { let o = []; try { o = JSON.parse(w.dataset.opts || '[]'); } catch (_) { /* */ } combos.set(w, { options: o }); } wireCombo(w); });
  if (root.matches && root.matches('[data-dp]')) wireDate(root); if (root.matches && root.matches('[data-dr]')) wireRange(root);
  $$('[title]', root).forEach(b => { if (!b.closest('svg')) tipify(b); }); if (root.matches && root.matches('[title]')) tipify(root);
  if (!root._money) { root._money = true; root.addEventListener('input', e => { const i = e.target; if (i.dataset && i.dataset.type === 'money') liveMoney(i); }); }
}
const mo = new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) upgrade(n); });
export function autoUpgrade(root = document.body) { upgrade(root); mo.observe(root, { childList: true, subtree: true }); }
export { closePop, parseMoney, fmtMoney };

// ======================================================================= collapsed sidebar flyout
// Collapsed rail = one icon per section. Hover or click a section icon → flyout beside the rail (toward the content) with the
// section title and its items (full labels). Click pins/unpins; Esc, outside click or leaving (when not pinned) closes.
// Keyboard: Enter/Space/ArrowDown on the icon opens and focuses the first item; ↑/↓ move, Home/End, Esc returns to the icon.
let fly = null, flyFor = null, flyT = null, flyPinned = false, flyStop = null;
// distance from the section icon to the rail's outer edge, so the flyout sits beside the rail, not over it
const railGap = b => { const r = b.getBoundingClientRect(), rail = b.closest('.sidebar').getBoundingClientRect(); return document.documentElement.dir === 'rtl' ? r.left - rail.left : rail.right - r.right; };
const railOn = () => !!document.querySelector('.app.collapsed');
function flyClose(focusBack) {
  clearTimeout(flyT); if (!fly) return; flyStop && flyStop(); flyStop = null; fly.classList.remove('in'); const b = flyFor && flyFor.querySelector('.grail');
  if (b) { b.setAttribute('aria-expanded', 'false'); b.classList.remove('open'); if (focusBack) b.focus(); }
  flyFor = null; flyPinned = false;
}
const flyHideSoon = () => { if (flyPinned) return; clearTimeout(flyT); flyT = setTimeout(() => flyClose(false), 160); };
function flyShow(g, { pin = false, focus = false } = {}) {
  clearTimeout(flyT);
  if (flyFor && flyFor !== g) flyClose(false);
  if (!fly) {
    fly = el('<div class="nav-fly" role="menu"></div>'); document.body.append(fly);
    fly.addEventListener('mouseenter', () => clearTimeout(flyT)); fly.addEventListener('mouseleave', flyHideSoon);
    fly.addEventListener('click', e => { if (e.target.closest('a')) flyClose(false); });
    fly.addEventListener('keydown', e => {
      const items = [...fly.querySelectorAll('a')]; const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1]?.focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); flyClose(true); }
    });
  }
  flyPinned = flyPinned && flyFor === g ? true : pin;
  if (flyFor !== g || !fly.classList.contains('in')) {
    flyFor = g; const title = g.querySelector('button.grp .lbl')?.textContent || '';
    fly.setAttribute('aria-label', title);
    fly.innerHTML = `<div class="fly-t">${title.replace(/</g, '&lt;')}</div>` + [...g.querySelectorAll('.gitems a')].map(a => { const c = a.cloneNode(true); c.removeAttribute('data-tip'); c.removeAttribute('title'); c.setAttribute('role', 'menuitem'); c.setAttribute('tabindex', '-1'); if (a.classList.contains('on')) c.setAttribute('aria-current', 'page'); return c.outerHTML; }).join('');
    const b = g.querySelector('.grail');
    flyStop && flyStop(); flyStop = float(b, fly, { placement: 'inline-end-start', gap: 8 + Math.max(0, railGap(b)), fitHeight: true });
    b.setAttribute('aria-expanded', 'true'); b.classList.add('open');
    requestAnimationFrame(() => fly.classList.add('in'));
  }
  if (focus) requestAnimationFrame(() => fly.querySelector('a')?.focus());
}
document.addEventListener('mouseover', e => {
  if (!railOn()) return;
  const b = e.target.closest && e.target.closest('.app.collapsed .sidebar .grail');
  if (b) return flyShow(b.closest('.ngrp'));
  if (flyFor && !flyPinned && !(e.target.closest && e.target.closest('.nav-fly'))) flyHideSoon();
});
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.sidebar .grail');
  if (b) { e.preventDefault(); const g = b.closest('.ngrp'); if (flyFor === g && flyPinned) flyClose(false); else flyShow(g, { pin: true }); return; }
  if (fly && flyFor && !e.target.closest('.nav-fly')) flyClose(false);
}, true);
document.addEventListener('keydown', e => {
  const b = e.target.closest && e.target.closest('.sidebar .grail');
  if (b && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) { e.preventDefault(); flyShow(b.closest('.ngrp'), { pin: true, focus: true }); return; }
  if (b && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
  if (e.key === 'Escape' && flyFor) { e.stopPropagation(); flyClose(true); }
}, true);
window.addEventListener('resize', () => flyClose(false)); window.addEventListener('hashchange', () => flyClose(false));

// ======================================================================= numeric fields: zero clears, values select
// Every numeric input (amounts, qty, price, discount, rates, payroll, opening balances, table cells): on focus a zero
// (0 / 0.00 / ٠٫٠٠) is cleared so typing starts fresh; any other value is fully selected so typing replaces it.
// On blur an emptied zero gets its original formatted text back (0.00), so nothing reads as blank.
const NUM_SEL = 'input[inputmode="decimal"], input[data-type="money"], input[data-type="int"], input[data-type="qty"], input.num, input[type="number"]';
const numOf = v => Number(String(v).replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[\u066B]/g, '.').replace(/[,\u066C\s]/g, ''));
let numSkipUp = null;
document.addEventListener('focusin', e => {
  const n = e.target; if (!(n instanceof HTMLInputElement) || !n.matches(NUM_SEL) || n.readOnly || n.disabled || n.closest('.cb, .dp, .dr')) return;
  const v = n.value.trim();
  if (v !== '' && numOf(v) === 0) { n.dataset.zero = v; n.value = ''; }
  else if (v !== '') { delete n.dataset.zero; requestAnimationFrame(() => { try { n.select(); } catch (_) {} }); numSkipUp = n; }
});
document.addEventListener('mouseup', e => { if (numSkipUp && e.target === numSkipUp) { e.preventDefault(); } numSkipUp = null; }, true);
document.addEventListener('focusout', e => {
  const n = e.target; if (!(n instanceof HTMLInputElement) || n.dataset.zero === undefined) return;
  if (n.value.trim() === '') n.value = n.dataset.zero;
  delete n.dataset.zero;
});
