// Report viewer: parameters → table + totals (on screen) → Print / PDF (same data via print templates).
import { dateField, ctip } from '../lib/kit.js';
import { html, raw, $, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, select, table, emptyState, money, dateCell, toast, sumbar, skeletonRows } from '../lib/ui.js';
import { fmtMoney, todayISO, monthStart, addDays, greg, monthName, curPeriod } from '../lib/fmt.js';
import { pageHead, printDialog, periodBar } from './common.js';

const M = v => html`<span class="mono">${fmtMoney(v)}</span>`;
const Mz = v => (v ? M(v) : html`<span class="faint">—</span>`);

/** Running-balance statement (supplier / box / advances). */
// Accepts the legacy statement shape ({ rows, opening, total_debit, ... }) and the sectioned report shape ({ sections: [{ rows, opening, total }] }).
function asStatement(r) {
  if (!r || !r.sections) return r;
  const s = r.sections[0] || { rows: [], total: {} }; const tt = s.total || {};
  return { ...r, from: r.params?.from, to: r.params?.to, rows: s.rows || [], opening: s.opening || 0, total_debit: tt.debit || 0, total_credit: tt.credit || 0, closing: tt.balance ?? s.opening ?? 0 };
}
export function statementTable(r0, { a, b, al, bl, closing }) {
  const r = asStatement(r0);
  const rows = [{ ob: true }, ...r.rows];
  return html`${table([
    { label: '#', render: x => (x.ob ? '—' : html`<span class="faint mono">${rows.indexOf(x)}</span>`), w: '40px' },
    { label: t('common.date'), render: x => dateCell(x.ob ? r.from : x.date) },
    { label: t('common.doc'), render: x => html`<span class="mono">${x.ob ? '—' : x.ref}</span>` },
    { label: t('common.memo'), cls: 'wrap-cell', render: x => (x.ob ? html`<b>${t('common.opening_balance')}</b>` : x.description) },
    { label: al, n: 1, render: x => (x.ob ? '—' : Mz(x[a])) },
    { label: bl, n: 1, render: x => (x.ob ? '—' : Mz(x[b])) },
    { label: t('common.balance'), n: 1, render: x => html`<b class="mono">${fmtMoney(x.ob ? r.opening : x.balance)}</b>` },
  ], rows, { rowAttrs: x => (x.ob ? 'class="sub"' : '') })}${sumbar([[t('rep.opening'), M(r.opening)], [al, M(a === 'credit' ? r.total_credit : r.total_debit)], [bl, M(b === 'debit' ? r.total_debit : r.total_credit)], [closing, html`${M(r.closing)} <span class="cur">${t('app.currency')}</span>`, true]])}`;
}

const DEF = {
  supplier_statement: { params: ['supplier', 'period'], view: r => statementTable(r, { a: 'credit', b: 'debit', al: t('rep.purchases_cr'), bl: t('rep.payments_dr'), closing: t('rep.closing_due') }) },
  advance_statement: { params: ['employee', 'period'], view: r => statementTable(r, { a: 'debit', b: 'credit', al: t('rep.given'), bl: t('rep.recovered'), closing: t('common.closing_balance') }) },
  box_movements: { params: ['box', 'period'], view: r => statementTable(r, { a: 'debit', b: 'credit', al: t('rep.in'), bl: t('rep.out'), closing: t('common.closing_balance') }) },
  supplier_balances: { params: ['period'], view: r => html`${table([{ label: t('common.code'), render: x => html`<span class="mono faint">${x.code}</span>` }, { label: t('common.supplier'), render: x => html`<b class="b">${x.name}</b>` }, { label: t('rep.opening'), n: 1, render: x => M(x.opening) }, { label: t('sup.purchases'), n: 1, render: x => Mz(x.purchases) }, { label: t('sup.payments'), n: 1, render: x => Mz(x.payments) }, { label: t('common.balance'), n: 1, render: x => html`<b class="mono">${fmtMoney(x.balance)}</b>` }], r.rows, { rowAttrs: x => `class="click" data-href="/suppliers/${x.id}"` })}${sumbar([[t('rep.opening'), M(r.totals.opening)], [t('rep.total_purchases'), M(r.totals.purchases)], [t('rep.total_payments'), M(r.totals.payments)], [t('common.closing_balance'), M(r.totals.balance), true]])}` },
  expenses: { params: ['category', 'period'], view: r => html`<div class="grid2" style="padding:var(--s4) var(--s5);gap:var(--s3) var(--s8)">${r.categories.map(c => html`<div><div class="row between small"><span>${getLang() === 'en' ? c.name_en : c.name_ar} <span class="faint">(${c.count})</span></span><b class="mono">${fmtMoney(c.amount)}</b></div><div class="bar" style="margin-top:var(--s15)" tabindex="0" data-ctip="${ctip(getLang() === 'en' ? c.name_en : c.name_ar, [[t('common.amount'), 'var(--chart-b)', `${fmtMoney(c.amount)} ${t('app.currency')}`], [t('dash.share'), 'var(--chart-b)', (r.total ? Math.round(c.amount * 1000 / r.total) / 10 : 0) + '%'], [t('common.count'), 'var(--chart-b)', String(c.count)]])}"><i style="width:${raw(String(r.total ? Math.round(c.amount * 100 / r.total) : 0))}%;background:var(--chart-b)"></i></div></div>`)}</div>
    ${table([{ label: t('common.date'), render: x => dateCell(x.date) }, { label: t('common.doc'), render: x => html`<span class="mono">${x.ref}</span>` }, { label: t('common.category'), render: x => (getLang() === 'en' ? x.name_en : x.name_ar) }, { label: t('common.memo'), cls: 'wrap-cell muted-cell', render: x => x.description }, { label: t('common.amount'), n: 1, render: x => html`<span class="amt mono">${fmtMoney(x.amount)}</span>` }], r.rows)}${sumbar([[t('common.count'), html`<span class="mono">${r.rows.length}</span>`], [t('rep.vat_input'), r.vat_input == null ? '—' : M(r.vat_input)], [t('common.total'), html`${M(r.total)} <span class="cur">${t('app.currency')}</span>`, true]])}` },
  payroll_sheet: { params: ['payroll'], view: p => html`${table([{ label: t('common.code'), render: l => html`<span class="mono faint">${l.code}</span>` }, { label: t('common.employee'), render: l => html`<b class="b">${l.name}</b><div class="faint xs">${l.job || ''}</div>` }, { label: t('pr.basic'), n: 1, render: l => M(l.basic) }, { label: t('pr.allowances'), n: 1, render: l => Mz(l.allowances) }, { label: t('pr.additions'), n: 1, render: l => Mz(l.additions) }, { label: t('pr.deductions'), n: 1, render: l => Mz(l.deductions) }, { label: t('pr.advance'), n: 1, render: l => Mz(l.advance_deduction) }, { label: t('pr.net'), n: 1, render: l => html`<b class="mono">${fmtMoney(l.net)}</b>` }], p.lines)}${sumbar([[t('pr.gross'), M(p.gross)], [t('pr.deductions'), M(p.deductions)], [t('pr.advance'), M(p.advances)], [t('pr.net'), M(p.net), true]])}` },
  work_orders: { params: ['wo_status', 'period'], view: r => html`${table([{ label: t('common.number'), render: x => html`<span class="mono">${x.number}</span>` }, { label: t('common.date'), render: x => dateCell(x.date) }, { label: t('common.customer'), render: x => html`<b class="b">${x.customer_name}</b><div class="faint xs ellipsis" style="max-width:260px">${x.title}</div>` }, { label: t('common.status'), render: x => chip(x.status) }, { label: t('common.total'), n: 1, render: x => M(x.total) }, { label: t('common.paid'), n: 1, render: x => Mz(x.paid) }, { label: t('common.remaining'), n: 1, render: x => html`<b class="mono">${fmtMoney(x.remaining)}</b>` }], r.rows, { rowAttrs: x => `class="click ${x.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="/work-orders/${x.id}"` })}${sumbar([[t('common.count'), html`<span class="mono">${r.rows.length}</span>`], [t('common.total'), M(r.totals.total)], [t('common.paid'), M(r.totals.paid)], [t('common.remaining'), M(r.totals.remaining), true]])}` },
  quotations: { params: ['qt_status', 'period'], view: r => html`${table([{ label: t('common.number'), render: x => html`<span class="mono">${x.number}</span>` }, { label: t('common.date'), render: x => dateCell(x.date) }, { label: t('common.customer'), render: x => html`<b class="b">${x.customer_name}</b>` }, { label: t('common.status'), render: x => chip(x.status) }, { label: t('common.subtotal'), n: 1, render: x => M(x.subtotal) }, { label: t('common.vat'), n: 1, render: x => Mz(x.vat) }, { label: t('common.total'), n: 1, render: x => html`<b class="mono">${fmtMoney(x.total)}</b>` }], r.rows, { rowAttrs: x => `class="click" data-href="/quotations/${x.id}"` })}${sumbar([[t('common.count'), html`<span class="mono">${r.rows.length}</span>`], [t('rep.conversion'), html`<span class="mono">${r.conversion}%</span>`], [t('common.vat'), M(r.totals.vat)], [t('common.total'), M(r.totals.total), true]])}` },
  journal: { params: ['period'], view: r => html`<div class="card-b col" style="gap:var(--s25)">${r.entries.slice(-300).reverse().map(e => html`<div class="entry"><div class="eh"><span><b class="mono">${e.ref || '#' + e.id}</b> · <span class="mono">${greg(e.date)}</span> · ${e.memo}</span>${e.is_reversal ? html`<span class="chip danger">${t('status.cancelled')}</span>` : ''}</div><table class="t"><tbody>${e.lines.map(l => html`<tr><td><span class="mono faint">${l.code}</span> ${getLang() === 'en' ? l.name_en : l.name_ar}</td><td class="n" style="width:140px">${Mz(l.debit)}</td><td class="n" style="width:140px">${Mz(l.credit)}</td></tr>`)}</tbody></table></div>`)}</div>${sumbar([[t('common.count'), html`<span class="mono">${r.entries.length}</span>`], [t('common.debit'), M(r.total_debit)], [t('common.credit'), M(r.total_credit), true]])}` },
  trial_balance: { params: ['to'], view: r => html`${r.balanced ? html`<div class="notice success" style="margin:var(--s4) var(--s5) 0">${raw(ic('check-circle', 'sm'))}<b>${t('rep.balanced')}</b></div>` : html`<div class="notice danger" style="margin:var(--s4) var(--s5) 0">${raw(ic('alert', 'sm'))}<b>${t('rep.unbalanced')}</b></div>`}
    <div style="height:12px"></div>${table([{ label: t('rep.account_code'), render: x => html`<span class="mono faint">${x.code}</span>` }, { label: t('common.account'), render: x => (getLang() === 'en' ? x.name_en : x.name_ar) }, { label: t('common.debit'), n: 1, render: x => M(x.debit) }, { label: t('common.credit'), n: 1, render: x => M(x.credit) }, { label: t('rep.bal_debit'), n: 1, render: x => Mz(x.bal_debit) }, { label: t('rep.bal_credit'), n: 1, render: x => Mz(x.bal_credit) }], r.rows)}${sumbar([[t('common.debit'), M(r.total_debit)], [t('common.credit'), M(r.total_credit)], [t('rep.bal_debit'), M(r.bal_debit)], [t('rep.bal_credit'), M(r.bal_credit), true]])}` },
};

export async function render(host, ctx) {
  const name = ctx.params[0]; const def = DEF[name]; if (!def) return ctx.go('/reports');
  const need = def.params;
  const [sups, emps, boxes, cats, prs] = await Promise.all([need.includes('supplier') ? call('suppliers.list', { all: true }) : [], need.includes('employee') ? call('employees.list', { all: true }) : [], need.includes('box') ? call('boxes.list', { all: true }) : [], need.includes('category') ? call('categories.list', { all: true }) : [], need.includes('payroll') ? call('docs.list', { type: 'payroll', filters: {} }) : []]);
  const p = { from: ctx.query.from || monthStart(addDays(todayISO(), -170)), to: ctx.query.to || todayISO(), supplier_id: ctx.query.supplier_id || sups[0]?.id || '', employee_id: ctx.query.employee_id || emps[0]?.id || '', box_id: ctx.query.box_id || boxes[0]?.id || '', category_id: '', payroll_id: ctx.query.payroll_id || prs.find(x => x.status !== 'cancelled')?.id || '', status: ctx.query.status || '' };
  const ctrl = {
    supplier: select('supplier_id', sups.map(s => ({ value: s.id, label: s.name })), p.supplier_id),
    employee: select('employee_id', emps.map(s => ({ value: s.id, label: s.name })), p.employee_id),
    box: select('box_id', boxes.map(s => ({ value: s.id, label: s.name })), p.box_id),
    category: select('category_id', cats.map(c => ({ value: c.id, label: getLang() === 'en' ? c.path_en || c.name_en : c.path_ar || c.name_ar })), '', { empty: t('common.all') + ' — ' + t('common.category') }),
    payroll: select('payroll_id', prs.filter(x => x.status !== 'cancelled').map(x => ({ value: x.id, label: `${monthName(x.period, getLang())} — ${t('status.' + x.status)}` })), p.payroll_id),
    wo_status: select('status', ['open', 'new', 'design', 'printing', 'installation', 'delivered', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), p.status, { empty: t('common.all') + ' — ' + t('common.status') }),
    qt_status: select('status', ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), p.status, { empty: t('common.all') + ' — ' + t('common.status') }),
    period: periodBar(p.from, p.to),
    to: html`<div class="row small muted"><span>${t('rep.as_of')}</span><div style="width:236px;flex:none">${dateField('to', p.to, { clearable: false })}</div></div>`,
  };
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('rep.title'), href: '/reports' }], title: t('rep.' + name), actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${can('reports', 'print') ? html`${btn(t('common.pdf'), { icon: 'download', act: 'pdf' })}${btn(t('common.print'), { kind: 'primary', icon: 'printer', act: 'print' })}` : ''}` })}
  <div class="card"><div class="toolbar">${need.map(k => ctrl[k])}</div><div data-out>${skeletonRows(8, 6)}</div></div>`);
  const out = $('[data-out]', host);
  const params = () => { const o = {}; if (need.includes('period')) { o.from = p.from; o.to = p.to; } if (need.includes('to')) o.to = p.to; for (const [k, key] of [['supplier', 'supplier_id'], ['employee', 'employee_id'], ['box', 'box_id'], ['category', 'category_id'], ['payroll', 'payroll_id']]) if (need.includes(k) && p[key]) o[key] = +p[key]; if ((need.includes('wo_status') || need.includes('qt_status')) && p.status) o.status = p.status; return o; };
  const run = async () => {
    try {
      if (need.includes('payroll') && !p.payroll_id) { out.innerHTML = String(emptyState('salary', t('common.no_data'))); return; }
      const r = await call('reports.run', { name, params: params() });
      out.innerHTML = String(def.view(r));
    } catch (e) { out.innerHTML = String(emptyState('alert', errMsg(e))); }
  };
  host.addEventListener('change', e => { if (e.target.name in p) { p[e.target.name] = e.target.value; run(); } });
  host.addEventListener('click', e => {
    const h = e.target.closest('[data-href]'); if (h) return ctx.go(h.dataset.href);
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'back') ctx.go('/reports');
    if (a.dataset.act === 'print' || a.dataset.act === 'pdf') printDialog(name, { params: params() });
  });
  await run();
  return { onPrint: () => can('reports', 'print') && printDialog(name, { params: params() }) };
}
