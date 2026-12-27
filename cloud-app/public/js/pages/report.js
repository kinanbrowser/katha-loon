// Report viewer (v2 catalog): filters each report needs → summary chips → sections (on-screen tables) → Preview/Print · Excel · CSV.
import { dateField, rangeField, comboField, setCombo, setDate } from '../lib/kit.js';
import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang, has } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, select, seg, wireForm, table, emptyState, dateCell, toast, skeletonRows } from '../lib/ui.js';
import { fmtMoney, fmtQty, todayISO, addDays, monthName } from '../lib/fmt.js';
import { pageHead, printDialog } from './common.js';
import { unitLabel } from '../lib/units.js';
import { catalog, LEGACY, REP_ICON } from './reports.js';

const pad = n => String(n).padStart(2, '0');
const lbl = v => (v && typeof v === 'object' ? (v.key ? t(v.key) : getLang() === 'en' ? v.en || v.ar : v.ar || v.en) : typeof v === 'string' && /^[a-z][a-z0-9_]*\.[a-z0-9_.]+$/.test(v) ? t(v) : v);
const pctS = bp => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;
const NUM = new Set(['money', 'qty', 'int', 'pct']);

function cell(c, v) {
  if (v === null || v === undefined || v === '') return html`<span class="faint">—</span>`;
  switch (c.t) {
    case 'money': return v === 0 ? html`<span class="mono faint">0.00</span>` : html`<span class="mono${v < 0 ? ' neg' : ''}">${fmtMoney(v)}</span>`;
    case 'qty': return html`<span class="mono">${fmtQty(v)}</span>`;
    case 'int': return html`<span class="mono">${String(v)}</span>`;
    case 'pct': return html`<span class="mono">${pctS(v)}</span>`;
    case 'date': return dateCell(v);
    case 'code': return html`<span class="mono faint">${v}</span>`;
    case 'unit': return unitLabel(v);
    case 'chip': { const s = String(v); if (s.includes('.')) return html`<span class="chip plain">${t(s)}</span>`; if (has('status.' + s)) return chip(s); return html`<span class="chip plain">${has('doctypes.' + s) ? t('doctypes.' + s) : s}</span>`; }
    default: return lbl(v);
  }
}

/** VAT period helpers: month YYYY-MM | quarter YYYY-Qn | year YYYY */
function periodsOf(kind) {
  const td = todayISO(); const y = +td.slice(0, 4), m = +td.slice(5, 7); const out = [];
  if (kind === 'month') for (let i = 0; i < 18; i++) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); const p = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; out.push({ value: p, label: `${monthName(p, getLang())}` }); }
  if (kind === 'quarter') { let q = Math.floor((m - 1) / 3) + 1, yy = y; for (let i = 0; i < 8; i++) { out.push({ value: `${yy}-Q${q}`, label: t('rv.q_label', { q, y: yy }) }); if (--q === 0) { q = 4; yy--; } } }
  if (kind === 'year') for (let i = 0; i < 5; i++) out.push({ value: String(y - i), label: String(y - i) });
  return out;
}
const curOf = kind => periodsOf(kind)[0].value;
/** Date range a VAT period covers (same rule as the core's presetRange). */
const rangeOfPeriod = per => {
  if (/^\d{4}-Q[1-4]$/.test(per)) { const y = +per.slice(0, 4), m1 = (+per[6] - 1) * 3 + 1; return [`${y}-${pad(m1)}-01`, new Date(Date.UTC(y, m1 + 2, 0)).toISOString().slice(0, 10)]; }
  if (/^\d{4}-\d{2}$/.test(per)) { const [y, m] = per.split('-').map(Number); return [`${per}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]; }
  if (/^\d{4}$/.test(per)) return [`${per}-01-01`, `${per}-12-31`];
  return ['', ''];
};
/** The shortcut a range matches exactly (month, quarter or year), or '' for a custom range. */
const periodOfRange = (from, to) => { if (!from || !to) return ''; const y = from.slice(0, 4); for (const per of [from.slice(0, 7), `${y}-Q${Math.floor((+from.slice(5, 7) - 1) / 3) + 1}`, y]) { const [a, b] = rangeOfPeriod(per); if (a === from && b === to) return per; } return ''; };
const kindOf = p => (/^\d{4}-Q\d$/.test(p) ? 'quarter' : /^\d{4}-\d{2}$/.test(p) ? 'month' : 'year');

const LISTS = {
  customer: ['customer_id', () => call('customers.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: c.name, sub: c.code }))), 'common.customer'],
  supplier: ['supplier_id', () => call('suppliers.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: c.name, sub: c.code }))), 'common.supplier'],
  product: ['product_id', () => call('products.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: getLang() === 'en' ? c.name_en || c.name_ar : c.name_ar, sub: c.sku }))), 'rv.product'],
  warehouse: ['warehouse_id', () => call('warehouses.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: getLang() === 'en' ? c.name_en || c.name_ar || c.name : c.name_ar || c.name }))), 'rv.warehouse'],
  account: ['account_id', () => call('accounts.tree', {}).then(r => (r.rows || r).filter(a => !a.is_group).map(a => ({ value: a.id, label: `${a.code} — ${getLang() === 'en' ? a.name_en : a.name_ar}` }))), 'common.account'],
  box: ['box_id', () => call('boxes.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: c.name }))), 'common.box'],
  category: ['category_id', () => call('categories.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: getLang() === 'en' ? c.path_en || c.name_en : c.path_ar || c.name_ar }))), 'common.category'],
  cost_center: ['cost_center_id', () => call('cc.list', {}).then(r => r.map(c => ({ value: c.id, label: `${c.code ? c.code + ' — ' : ''}${getLang() === 'en' ? c.name_en || c.name_ar : c.name_ar}` }))), 'rv.cost_center'],
  employee: ['employee_id', () => call('employees.list', { all: true }).then(r => r.map(c => ({ value: c.id, label: c.name, sub: c.code }))), 'common.employee'],
};
const WO_ST = ['open', 'new', 'design', 'printing', 'installation', 'delivered', 'cancelled'];

export async function render(host, ctx) {
  const name = ctx.params[0];
  const cat = await catalog();
  const meta = cat.find(r => r.name === name);
  if (!meta) { if (LEGACY.some(([k]) => k === name)) return (await import('./report1.js')).render(host, ctx); return ctx.go('/reports'); }
  const need = meta.params.map(s => ({ k: s.replace('?', ''), opt: s.endsWith('?') }));
  const q = ctx.query || {};
  const td = todayISO(); const qx = Math.floor((+td.slice(5, 7) - 1) / 3);
  const p = { from: q.from || `${td.slice(0, 4)}-${pad(qx * 3 + 1)}-01`, to: q.to || td, period: q.period || curOf('quarter'), level: q.level || '4', status: q.status || '' };
  if (need.some(n => n.k === 'range') && !q.from) p.from = `${td.slice(0, 7)}-01`;
  if (need.some(n => n.k === 'vat_period')) { // VAT: a date range; month/quarter/year shortcuts fill it
    if (q.period) [p.from, p.to] = rangeOfPeriod(q.period); else if (!q.from) [p.from, p.to] = rangeOfPeriod(p.period);
    p.period = periodOfRange(p.from, p.to);
  }
  const opts = {};
  await Promise.all(need.filter(n => LISTS[n.k]).map(async n => { try { opts[n.k] = await LISTS[n.k][1](); } catch { opts[n.k] = []; } }));
  for (const n of need) if (LISTS[n.k]) { const key = LISTS[n.k][0]; p[key] = q[key] || (n.opt ? '' : String(opts[n.k][0]?.value ?? '')); }

  const ctrl = n => {
    if (n.k === 'vat_period') { const kd = p.period ? kindOf(p.period) : 'quarter'; return html`<div class="rv-f">${seg('vp_kind', [['month', t('rv.monthly')], ['quarter', t('rv.quarterly')], ['year', t('rv.yearly')]].map(([value, label]) => ({ value, label })), p.period ? kd : '')}<div class="rv-w">${comboField('period', p.period, { options: periodsOf(kd), clearable: false, placeholder: t('rv.custom_range') })}</div></div><div class="rv-f rv-w2">${rangeField(p.from, p.to)}</div>`; }
    if (n.k === 'range') return html`<div class="rv-f rv-w2">${rangeField(p.from, p.to)}</div>`;
    if (n.k === 'asof') return html`<div class="rv-f"><span class="rv-l">${t('rep.as_of')}</span><div class="rv-w">${dateField('to', p.to, { clearable: false })}</div></div>`;
    if (n.k === 'level') return html`<div class="rv-f"><span class="rv-l">${t('rv.level')}</span>${seg('level', [1, 2, 3, 4].map(v => ({ value: String(v), label: v === 4 ? t('rv.level_all') : String(v) })), p.level)}</div>`;
    if (n.k === 'wo_status') return html`<div class="rv-f rv-w">${select('status', WO_ST.map(s => ({ value: s, label: t('status.' + s) })), p.status, { empty: t('common.all') + ' — ' + t('common.status') })}</div>`;
    if (LISTS[n.k]) { const [key, , l] = LISTS[n.k]; return html`<div class="rv-f rv-w">${comboField(key, p[key], { options: opts[n.k], clearable: n.opt, placeholder: n.opt ? `${t('common.all')} — ${t(l)}` : t(l) })}</div>`; }
    return '';
  };
  const mayPrint = can('reports', 'print'), mayExport = can('reports', 'export');
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('rep.title'), href: '/reports' }, { label: t('reports.cat.' + meta.category), href: '/reports?cat=' + meta.category }], title: t('reports.' + name),
    actions: html`${name === 'vat_return' && can('reports', 'edit') ? btn(t('cal.vat_mark_filed'), { icon: 'check-circle', act: 'vat-filed' }) : ''}${mayExport ? html`${btn(t('rv.excel'), { icon: 'download', act: 'xlsx' })}${btn(t('rv.csv'), { icon: 'download', act: 'csv' })}` : ''}${mayPrint ? btn(t('rv.preview'), { kind: 'primary', icon: 'printer', act: 'print' }) : ''}` })}
  <div class="card rv"><div class="rv-filters"><span class="rv-ico">${raw(ic(REP_ICON[name] || 'chart', 'sm'))}</span>${need.map(ctrl)}</div><div data-out>${skeletonRows(8, 6)}</div></div>`);
  wireForm(host, (nm, v, hid) => { if (hid.closest('.seg')) hid.dispatchEvent(new Event('change', { bubbles: true })); }); // only segmented controls need a change event; combobox/date hiddens already fire one (re-dispatching looped)
  for (const n of need) if (LISTS[n.k]) setCombo(host, LISTS[n.k][0], { options: opts[n.k] });
  if (need.some(n => n.k === 'vat_period')) setCombo(host, 'period', { options: periodsOf(kindOf(p.period)) });
  const out = $('[data-out]', host);
  const params = () => {
    const o = {};
    for (const n of need) {
      if (n.k === 'vat_period') { if (p.period) o.period = p.period; else { if (p.from) o.from = p.from; if (p.to) o.to = p.to; } }
      else if (n.k === 'range') { if (p.from) o.from = p.from; if (p.to) o.to = p.to; }
      else if (n.k === 'asof') o.to = p.to;
      else if (n.k === 'level') o.level = +p.level;
      else if (n.k === 'wo_status') { if (p.status) o.status = p.status; }
      else if (LISTS[n.k]) { const key = LISTS[n.k][0]; if (p[key]) o[key] = +p[key]; }
    }
    return o;
  };
  let last = null;
  const view = r => {
    const sum = r.summary && r.summary.length ? html`<div class="rv-sum" style="--n:${Math.min(r.summary.length, 5)}">${r.summary.map(s => html`<div class="${s.hl ? 'hl' : ''}"><span>${t(s.l)}</span><b class="mono">${s.t === 'money' ? fmtMoney(s.v) : s.t === 'pct' ? pctS(s.v) : s.t === 'qty' ? fmtQty(s.v) : String(s.v)}${s.t === 'money' ? html`<small class="cur">${t('app.currency')}</small>` : ''}</b></div>`)}</div>` : '';
    const chk = r.check ? html`<div class="notice ${r.check.ok ? 'success' : 'danger'} rv-note">${raw(ic(r.check.ok ? 'check-circle' : 'alert', 'sm'))}<span>${t(r.check.ok ? 'rv.ledger_ok' : 'rv.ledger_diff')}</span></div>` : '';
    const sub = r.subtitle ? html`<div class="rv-subt">${r.subtitle}</div>` : '';
    const secs = r.sections.map(s => {
      const multi = r.sections.length > 1; const cols = s.columns.map((c, i) => ({ label: t(c.l), n: NUM.has(c.t), w: multi ? (NUM.has(c.t) ? '15%' : c.t === 'code' || c.t === 'date' ? '110px' : '') : '', cls: c.t === 'label' || c.k === 'description' || c.k === 'title' ? 'wrap-cell' : '', render: x => { const v = cell(c, x[c.k]); return i <= 1 && x._level && (c.t === 'label' || c.k === 'name') ? html`<span class="lv" style="--lv:${x._level}">${v}</span>` : v; } }));
      let rows = s.rows;
      if (s.opening !== undefined) rows = [{ _open: true }, ...rows];
      const colsO = cols.map((c, i) => ({ ...c, render: x => (x._open ? (i === cols.length - 1 ? html`<b class="mono">${fmtMoney(s.opening)}</b>` : i === Math.max(0, cols.findIndex(z => !z.n && i >= 1)) ? html`<b>${t('common.opening_balance')}</b>` : '') : c.render(x)) }));
      const foot = s.total ? `<tfoot><tr class="tt">${s.columns.map((c, i) => `<td class="${NUM.has(c.t) ? 'n' : ''}">${i === 0 ? t('rc.total') : s.total[c.k] !== undefined ? String(cell(c, s.total[c.k])) : ''}</td>`).join('')}</tr></tfoot>` : '';
      return html`<div class="rv-sec">${s.title ? html`<h4>${t(s.title)}</h4>` : ''}${table(colsO, rows, { foot, rowAttrs: x => (x._hl ? 'class="hl"' : x._bold ? 'class="bold"' : x._open ? 'class="sub"' : ''), empty: emptyState('chart', t('common.no_data'), t('rv.no_rows')) })}</div>`;
    });
    return html`${sub}${sum}${chk}${secs}`;
  };
  const run = async () => {
    try {
      for (const n of need) if (LISTS[n.k] && !n.opt && !p[LISTS[n.k][0]]) { out.innerHTML = String(emptyState(REP_ICON[name] || 'chart', t('rv.pick_first', { x: t(LISTS[n.k][2]) }))); return; }
      out.innerHTML = String(skeletonRows(8, 6));
      last = await call('reports.run', { name, params: params() });
      out.innerHTML = String(view(last));
      ctx.replaceQuery && ctx.replaceQuery(params());
    } catch (e) { out.innerHTML = String(emptyState('alert', errMsg(e))); }
  };
  host.addEventListener('change', e => {
    const nm = e.target.name; if (!nm) return;
    const isVat = need.some(n => n.k === 'vat_period');
    const segTo = kind => { const sg = host.querySelector('[data-seg="vp_kind"]'); if (!sg) return; sg.querySelectorAll('button').forEach(b => { const on = b.dataset.v === kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); sg.querySelector('input[type=hidden]').value = kind; };
    const setPeriod = (per, kind) => { // shortcut → fill the range (pickers show it, Hijri included)
      p.period = per; [p.from, p.to] = rangeOfPeriod(per); setDate(host, 'from', p.from); setDate(host, 'to', p.to);
      const w = host.querySelector('[data-cb="period"]'); if (w) { setCombo(host, 'period', { options: periodsOf(kind) }); w.querySelector('input[type=hidden]').value = per; w.querySelector('.cb-in').value = (periodsOf(kind).find(o => o.value === per) || {}).label || ''; }
      segTo(kind);
    };
    if (nm === 'vp_kind') { setPeriod(curOf(e.target.value), e.target.value); return run(); }
    if (isVat && nm === 'period') { if (e.target.value) setPeriod(e.target.value, kindOf(e.target.value)); return run(); }
    if (isVat && (nm === 'from' || nm === 'to')) { // typed/picked range: keep the shortcut only when it still matches exactly
      p[nm] = e.target.value; const per = periodOfRange(p.from, p.to); p.period = per;
      const w = host.querySelector('[data-cb="period"]'); if (w) { if (per) setPeriod(per, kindOf(per)); else { w.querySelector('input[type=hidden]').value = ''; w.querySelector('.cb-in').value = ''; segTo(''); } }
      return run();
    }
    if (nm in p || Object.values(LISTS).some(l => l[0] === nm)) { p[nm] = e.target.value; run(); }
  });
  const exp = async fmt => { try { const r = await call('reports.export', { name, params: params(), format: fmt, lang: getLang() }); if (r && r.saved) toast('success', t('rv.saved', { p: r.path })); } catch (e) { toast('error', errMsg(e)); } };
  host.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'print') printDialog('report', { name, params: params(), title: t('reports.' + name) });
    if (a.dataset.act === 'xlsx' || a.dataset.act === 'csv') exp(a.dataset.act);
    if (a.dataset.act === 'vat-filed') { const per = params().period; if (!per) return toast('error', t('cal.t_vat_return'));
      call('calendar.vatFiled', { period: per, filed: true }).then(() => toast('success', t('cal.vat_filed'))).catch(e => toast('error', errMsg(e))); }
  });
  await run();
  return { onPrint: () => mayPrint && printDialog('report', { name, params: params(), title: t('reports.' + name) }) };
}
