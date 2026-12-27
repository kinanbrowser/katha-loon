import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { unitLabel } from '../lib/units.js';
import { call } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, table, money, dateCell, emptyState, toast, seg } from '../lib/ui.js';
import { sortable } from '../lib/dnd.js';
import { ctip } from '../lib/kit.js';
import { errMsg } from '../lib/api.js';
import { fmtMoney, fmtQty, monthName, greg } from '../lib/fmt.js';
import { pageHead } from './common.js';
import { nf } from '../lib/numflow.js';
import { DOC_ROUTE } from '../nav.js';
import { miniCalendar } from './calendar.js';

function kpi(icon, label, val, sub, href, cur = true) {
  return html`<a class="kpi wdg-kpi" href="#${href}"><div class="top"><span class="lbl">${label}</span><span class="ico">${raw(ic(icon, 'sm'))}</span></div><div class="val mono">${val}${cur ? html`<small>${t('app.currency')}</small>` : ''}</div><div class="sub">${sub}</div></a>`;
}
function delta(cur, prev, invert = false) {
  if (!prev) return html`<span class="delta flat">—</span>`;
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
  const up = pct > 0; const good = invert ? !up : up;
  return html`<span class="delta ${pct === 0 ? 'flat' : good ? 'up' : 'down'}">${pct !== 0 ? raw(ic(up ? 'arrow-up' : 'arrow-down')) : ''}<span class="mono">${Math.abs(pct)}%</span></span>`;
}
function chart(data) {
  const W = 640, H = 236, pl = 52, pr = 8, pt = 12, pb = 28; const ih = H - pt - pb;
  const max = Math.max(1, ...data.map(d => Math.max(d.receipts, d.expenses)));
  const stepRaw = max / 3; const mag = Math.pow(10, Math.floor(Math.log10(stepRaw))); const step = Math.ceil(stepRaw / mag) * mag; const top = step * 3;
  const rtl = getLang() === 'ar'; const g = [];
  const fmtK = v => (v >= 100000000 ? (v / 100000000).toFixed(1).replace(/\.0$/, '') + 'M' : v >= 100000 ? Math.round(v / 100000) + 'k' : String(Math.round(v / 100)));
  for (let k = 0; k <= 3; k++) { const v = step * k; const y = pt + ih - ih * v / top; g.push(`<line x1="${pl}" x2="${W - pr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--border)" ${k ? 'stroke-dasharray="3 4"' : ''}/><text x="${pl - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${fmtK(v)}</text>`); }
  const slot = (W - pl - pr) / data.length;
  data.forEach((d, i) => {
    const idx = rtl ? data.length - 1 - i : i; const cx = pl + slot * idx + slot / 2;
    [[d.receipts, 'var(--chart-a)', rtl ? 2 : -24], [d.expenses, 'var(--chart-b)', rtl ? -24 : 2]].forEach(([v, col, off]) => {
      const bh = Math.max(v > 0 ? 2 : 0, ih * Math.max(0, v) / top);
      g.push(`<rect class="cbar" data-g="${idx}" x="${(cx + off).toFixed(1)}" y="${(pt + ih - bh).toFixed(1)}" width="22" height="${bh.toFixed(1)}" rx="5" fill="${col}"></rect>`);
    });
    const tip = ctip(monthName(d.month, getLang()), [[t('nav.receipts'), 'var(--chart-a)', `${fmtMoney(d.receipts)} ${t('app.currency')}`], [t('nav.expenses'), 'var(--chart-b)', `${fmtMoney(d.expenses)} ${t('app.currency')}`]]);
    g.push(`<rect class="cband" data-g="${idx}" x="${(pl + slot * idx).toFixed(1)}" y="${pt}" width="${slot.toFixed(1)}" height="${ih}" rx="6" tabindex="0" data-ctip="${tip}" aria-label="${monthName(d.month, getLang())}: ${t('nav.receipts')} ${fmtMoney(d.receipts)}, ${t('nav.expenses')} ${fmtMoney(d.expenses)}"></rect>`);
    g.push(`<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle">${monthName(d.month, getLang(), true)}</text>`);
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="direction:ltr" role="img">${g.join('')}</svg>`;
}

/** Widget registry: id → [icon, title key, default size, module needed]. Sizes: S = 3/12, M = 6/12, L = 12/12 columns. */
export const WIDGETS = [
  ['cash', 'vault', 'dash.cash', 'S', 'cashboxes'], ['receivables', 'customer', 'dash.receivables', 'S', 'invoices'], ['payables', 'truck', 'dash.supplier_dues', 'S', 'suppliers'],
  ['vat_q', 'vat', 'dash.vat_q', 'S', 'reports'], ['sales_month', 'invoice', 'dash.sales_month', 'S', 'invoices'], ['expenses_month', 'expense', 'dash.expenses_month', 'S', 'expenses'],
  ['open_wo', 'orders', 'dash.open_wo', 'S', 'work_orders'], ['low_stock_n', 'alert', 'dash.low_stock', 'S', 'products'],
  ['calendar', 'calendar', 'dash.calendar', 'M', 'calendar'], ['chart', 'chart', 'dash.chart', 'M', 'reports'], ['wo_status', 'board', 'dash.wo_status', 'M', 'work_orders'], ['late_wo', 'clock', 'dash.late_wo', 'M', 'work_orders'], ['low_stock', 'product', 'dash.low_stock_list', 'M', 'products'],
  ['recent', 'file', 'dash.recent', 'L', null],
];
const SPAN = { S: 3, M: 6, L: 12 };
const upref = () => { let up = (S.user && S.user.prefs) || {}; if (typeof up === 'string') { try { up = JSON.parse(up); } catch (_) { up = {}; } } return up; };
/** Effective layout for the signed-in user: {order:[ids], hidden:[ids], size:{id:S|M|L}} merged with defaults. */
export function layoutOf() {
  const d = upref().dashboard || {}; const ids = WIDGETS.map(w => w[0]);
  const order = [...(d.order || []).filter(x => ids.includes(x)), ...ids.filter(x => !(d.order || []).includes(x))];
  return { order, hidden: (d.hidden || []).filter(x => ids.includes(x)), size: { ...Object.fromEntries(WIDGETS.map(w => [w[0], w[3]])), ...(d.size || {}) } };
}
export async function saveLayout(l) { S.user.prefs = await call('app.userPrefs', { dashboard: { order: l.order, hidden: l.hidden, size: l.size } }); }
const allowed = w => !w[4] || can(w[4]) || (w[4] === 'invoices' && can('receipts'));

export async function render(host, ctx) {
  host.innerHTML = String(html`<div class="page-h"><div><div class="sk" style="width:120px;height:14px;margin-bottom:var(--s2)"></div><div class="sk" style="width:200px;height:28px"></div></div></div><div class="dash-grid">${Array.from({ length: 8 }, () => html`<div class="w card" style="--span:3;padding:var(--s4)"><div class="sk" style="width:60%"></div><div class="sk" style="width:80%;height:24px;margin-top:var(--s3)"></div></div>`)}</div>`);
  const d = await call('dash.get'); const k = d.kpi; const v = d.v2 || {};
  const hour = new Date().getHours(); const L = getLang();
  const greet = t(hour < 12 ? 'app.greeting_morning' : 'app.greeting_evening', { name: (S.user.name || '').split(' ')[0] });
  const ST = [['new', 'var(--info)'], ['design', 'var(--accent)'], ['printing', 'var(--warning)'], ['installation', 'var(--text-3)']];
  const maxSt = Math.max(1, ...ST.map(s => d.wo_status[s[0]] || 0), d.wo_status.delivered_month || 0);
  const typeIcon = new Proxy({ receipt: ['receipt-in', 'in'], payment: ['receipt-out', 'out'], expense: ['expense', 'out'], bill: ['bill', 'neu'], advance: ['advance', 'out'], invoice: ['invoice', 'in'], credit: ['credit-note', 'out'], debit: ['debit-note', 'in'], journal: ['journal', 'neu'], stock: ['stock-move', 'neu'], payroll: ['salary', 'out'], transfer: ['swap', 'neu'], opening: ['book', 'neu'] }, { get: (o, x) => o[x] || ['file', 'neu'] });
  const pn = p => (L === 'en' ? p.name_en || p.name_ar : p.name_ar);
  const vq = v.vat_quarter || {};
  // body renderers: KPI widgets return a full kpi; panel widgets return [headerExtra, body]
  const R = {
    cash: () => kpi('vault', t('dash.cash'), raw(nf(k.cash, 'dash.cash', { from0: true })), html`${delta(k.cash, k.cash - k.cash_delta)}<span>${t('dash.vs_yesterday')}</span>`, '/cashboxes'),
    receivables: () => kpi('customer', t('dash.receivables'), raw(nf(v.receivables || 0, 'dash.receivables', { from0: true })), v.receivables_overdue ? html`<span class="chip warning">${t('dash.overdue_amt', { x: fmtMoney(v.receivables_overdue) })}</span>` : html`<span>${t('dash.none_overdue')}</span>`, '/reports/customer_aging'),
    payables: () => kpi('truck', t('dash.supplier_dues'), raw(nf(v.payables ?? k.supplier_dues, 'dash.payables', { from0: true })), html`<span>${t('dash.suppliers_n', { n: k.supplier_dues_count })}</span>`, '/reports/supplier_aging'),
    vat_q: () => kpi('vat', t('dash.vat_q'), raw(nf(vq.due || 0, 'dash.vat_q', { from0: true })), html`<span class="chip accent plain">${vq.period ? t('rv.q_label', { q: vq.period.slice(-1), y: vq.period.slice(0, 4) }) : ''}</span><span>${t('vat.output')} ${fmtMoney(vq.output || 0)}</span>`, `/reports/vat_return?period=${vq.period || ''}`),
    sales_month: () => kpi('invoice', t('dash.sales_month'), raw(nf(v.sales_month || 0, 'dash.sales_month', { from0: true })), html`${delta(v.sales_month || 0, v.sales_prev || 0)}<span>${t('dash.vs_last_month')}</span>`, '/invoices'),
    expenses_month: () => kpi('expense', t('dash.expenses_month'), raw(nf(k.expenses_month, 'dash.expenses_month', { from0: true })), html`${delta(k.expenses_month, k.expenses_prev, true)}<span>${t('dash.vs_last_month')}</span>`, '/expenses'),
    open_wo: () => kpi('orders', t('dash.open_wo'), String(k.open_wo), k.late_wo ? html`<span class="chip warning">${t('dash.late', { n: k.late_wo })}</span>` : html`<span>${t('status.open')}</span>`, '/work-orders', false),
    low_stock_n: () => kpi('alert', t('dash.low_stock'), String(v.low_stock_count || 0), html`<span>${t('dash.below_min')}</span>`, '/reports/low_stock', false),
    calendar: () => [btn(t('common.view_all'), { kind: 'ghost', size: 'sm', act: 'go', attrs: 'data-to="/calendar"' }), html`<div data-mini-cal></div>`],
    chart: () => [html`<div class="legend"><span><i style="background:var(--chart-a)"></i>${t('nav.receipts')}</span><span><i style="background:var(--chart-b)"></i>${t('nav.expenses')}</span></div>`, html`<div class="chart">${raw(chart(d.chart))}</div>`],
    wo_status: () => [btn(t('common.view_all'), { kind: 'ghost', size: 'sm', act: 'go', attrs: 'data-to="/work-orders"' }), html`<div class="st-total"><b class="mono">${k.open_wo}</b><span class="muted">${t('dash.open_total')}${k.late_wo ? ' · ' + t('dash.late_note', { n: k.late_wo }) : ''}</span></div>
      <div class="st-list">${ST.map(([st, col]) => { const n = d.wo_status[st] || 0; const tot = ST.reduce((s, [x]) => s + (d.wo_status[x] || 0), 0) + (d.wo_status.delivered_month || 0); return html`<a class="st-row" href="#/work-orders?status=${st}" data-ctip="${ctip(t('status.' + st), [[t('dash.open_total'), col, String(n)], [t('dash.share'), col, (tot ? Math.round(n * 1000 / tot) / 10 : 0) + '%']])}">${chip(st)}<div class="bar"><i style="width:${raw(String(Math.round(n * 100 / maxSt)))}%;background:${raw(col)}"></i></div><b class="mono end-text">${n}</b></a>`; })}
      <a class="st-row" href="#/work-orders?status=delivered" data-ctip="${ctip(t('dash.delivered_month'), [[t('dash.open_total'), 'var(--success)', String(d.wo_status.delivered_month || 0)]])}"><span class="chip success">${t('dash.delivered_month')}</span><div class="bar"><i style="width:${raw(String(Math.round((d.wo_status.delivered_month || 0) * 100 / maxSt)))}%;background:var(--success)"></i></div><b class="mono end-text">${d.wo_status.delivered_month || 0}</b></a></div>`],
    late_wo: () => ['', (v.late_wo || []).length ? html`<div class="wlist">${v.late_wo.map(w => html`<a href="#/work-orders/${w.id}"><span class="typ"><i class="out">${raw(ic('clock'))}</i></span><div class="grow"><b>${w.title || w.customer_name}</b><span class="faint xs"><span class="mono">${w.number}</span> · ${w.customer_name}</span></div><span class="mono late-chip nw">${greg(w.due_date)}</span></a>`)}</div>` : emptyState('check-circle', t('dash.no_late'))],
    low_stock: () => [btn(t('common.view_all'), { kind: 'ghost', size: 'sm', act: 'go', attrs: 'data-to="/reports/low_stock"' }), (v.low_stock || []).length ? html`<div class="wlist">${v.low_stock.map(p => html`<a href="#/products/${p.id}"><span class="typ"><i class="neu">${raw(ic('product'))}</i></span><div class="grow"><b>${pn(p)}</b><span class="faint xs mono">${p.sku || ''}</span></div><span class="mono nw"><b class="neg">${fmtQty(p.qty)}</b> <span class="faint">/ ${fmtQty(p.min)} ${unitLabel(p.unit)}</span></span></a>`)}</div>` : emptyState('check-circle', t('dash.stock_ok'))],
    recent: () => ['', table([
      { label: t('common.type'), render: r => html`<span class="typ"><i class="${typeIcon[r.type][1]}">${raw(ic(typeIcon[r.type][0]))}</i>${t('doctypes.' + r.type)}</span>` },
      { label: t('common.number'), render: r => html`<span class="mono faint">${r.number || '—'}</span>` },
      { label: t('common.date'), render: r => dateCell(r.date) },
      { label: t('common.party'), render: r => r.party || '—' },
      { label: t('common.memo'), cls: 'muted-cell wrap-cell', render: r => r.memo || '—' },
      { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` },
      { label: t('common.status'), render: r => chip(r.status) },
    ], d.recent, { rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="${DOC_ROUTE[r.type]}/${r.id}"`, empty: emptyState('file', t('common.no_data')) })],
  };
  let lay = layoutOf(); let edit = false; let sorter = null;
  const W = Object.fromEntries(WIDGETS.map(w => [w[0], w]));
  const tools = id => html`<div class="wtools">${seg('sz_' + id, ['S', 'M', 'L'].map(x => ({ value: x, label: t('dash.size_' + x) })), lay.size[id])}<button type="button" class="btn btn-icon btn-ghost btn-sm" data-hide="${id}" data-tip="${t('dash.hide')}" aria-label="${t('dash.hide')}">${raw(ic('eye-off', 'sm'))}</button></div>`;
  const widget = id => {
    const w = W[id]; const out = R[id](); const span = SPAN[lay.size[id]] || 3;
    if (!Array.isArray(out)) return html`<div class="w card wdg kpi2" data-w="${id}" style="--span:${span}" aria-label="${t(w[2])}">${edit ? html`<div class="wh wh-kpi"><span class="grow"></span>${tools(id)}</div>` : ''}${out}</div>`;
    return html`<div class="w card wdg" data-w="${id}" style="--span:${span}" aria-label="${t(w[2])}"><div class="wh"><h3>${raw(ic(w[1], 'sm'))}${t(w[2])}</h3><span class="grow"></span>${edit ? tools(id) : out[0]}</div><div class="wb${id === 'recent' ? ' flush' : ''}">${out[1]}</div></div>`;
  };
  const draw = () => {
    const vis = lay.order.filter(id => !lay.hidden.includes(id) && allowed(W[id]));
    const hid = lay.order.filter(id => lay.hidden.includes(id) && allowed(W[id]));
    host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('dash.title') }], title: greet, titleCls: 'dash-greet', actions: edit ? html`${btn(t('dash.reset'), { kind: 'ghost', icon: 'undo', act: 'reset' })}${btn(t('dash.done'), { kind: 'primary', icon: 'check', act: 'done' })}` : html`${btn(t('dash.customize'), { icon: 'sliders', act: 'edit' })}${can('work_orders', 'create') ? btn(t('dash.new_wo'), { kind: 'primary', icon: 'plus', act: 'new-wo' }) : ''}` })}
    ${edit ? html`<div class="notice info dash-tip">${raw(ic('info', 'sm'))}<span>${t('dash.edit_hint')}</span></div>${hid.length ? html`<div class="dash-tray"><span class="faint small">${t('dash.hidden_w')}</span>${hid.map(id => html`<button type="button" class="chip plain dash-add" data-show="${id}">${raw(ic('plus', 'sm'))}${t(W[id][2])}</button>`)}</div>` : ''}` : ''}
    <div class="dash-grid${edit ? ' dash-edit' : ''}" data-grid>${vis.map(widget)}</div>`);
    if (sorter) sorter.destroy(); sorter = null;
    if (edit) sorter = sortable([host.querySelector('[data-grid]')], { item: '.w', grid: true, ignore: 'input,select,textarea,button,[contenteditable]', label: n => n.getAttribute('aria-label'),
      messages: { grab: n => t('wo.dnd_grab', { x: n }), moved: (n, i) => t('wo.dnd_moved', { x: n, i }), drop: n => t('wo.dnd_drop', { x: n }), cancel: n => t('wo.dnd_cancel', { x: n }) },
      onDrop: ({ order }) => { const vis2 = order.map(n => n.dataset.w); lay.order = [...vis2, ...lay.order.filter(x => !vis2.includes(x))]; persist(); } });
  };
  const persist = async () => { try { await saveLayout(lay); } catch (e) { toast('error', errMsg(e)); } };
  draw();
  const fillMini = () => { const m = host.querySelector('[data-mini-cal]'); if (m && !edit) miniCalendar(m, ctx.go); };
  fillMini();
  host.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-href]'); if (tr && !edit) return ctx.go(tr.dataset.href);
    if (edit && e.target.closest('.wdg a')) { e.preventDefault(); }
    const sb = e.target.closest('.wtools .seg button'); if (sb) { const id = sb.closest('[data-w]').dataset.w; lay.size[id] = sb.dataset.v; sb.closest('[data-w]').style.setProperty('--span', SPAN[sb.dataset.v]); sb.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === sb)); return persist(); }
    const hb = e.target.closest('[data-hide]'); if (hb) { lay.hidden = [...new Set([...lay.hidden, hb.dataset.hide])]; persist(); return draw(); }
    const sh = e.target.closest('[data-show]'); if (sh) { lay.hidden = lay.hidden.filter(x => x !== sh.dataset.show); persist(); return draw(); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'new-wo') ctx.go('/work-orders/new');
    if (act === 'go') ctx.go(a.dataset.to);
    if (act === 'edit' || act === 'done') { edit = act === 'edit'; draw(); fillMini(); }
    if (act === 'reset') { lay = { order: WIDGETS.map(w => w[0]), hidden: [], size: Object.fromEntries(WIDGETS.map(w => [w[0], w[3]])) }; persist(); draw(); }
  });
  return {};
}
