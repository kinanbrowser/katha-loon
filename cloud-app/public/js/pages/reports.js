// Reports hub (v2 catalog): VAT return first & prominent, then categories as a card grid with a category filter.
import { html, raw, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call } from '../lib/api.js';
import { fmtMoney, todayISO } from '../lib/fmt.js';
import { pageHead } from './common.js';
import { nf } from '../lib/numflow.js';

export const CATS = [['vat', 'vat'], ['customers', 'customer'], ['suppliers', 'truck'], ['expenses', 'expense'], ['inventory', 'product'], ['financial', 'scale'], ['payroll', 'salary'], ['operations', 'orders']];
export const REP_ICON = {
  vat_return: 'vat', vat_detail: 'percent', customer_statement: 'customer', customer_aging: 'clock', customer_balances: 'users', sales_by_customer: 'customer', sales_by_product: 'product', sales_by_period: 'calendar',
  supplier_statement: 'truck', supplier_aging: 'clock', supplier_balances: 'scale', purchases: 'bill', expenses: 'expense', stock_balance: 'warehouse', stock_card: 'barcode', stock_valuation: 'tag', low_stock: 'alert',
  stock_movements: 'stock-move', general_journal: 'journal', general_ledger: 'book', trial_balance: 'scale', income_statement: 'chart', balance_sheet: 'tree', cash_flow: 'swap', box_movements: 'vault',
  payroll_summary: 'salary', work_orders: 'orders', quotations: 'quote', payroll_sheet: 'salary', advance_statement: 'advance',
};
/** v1 reports kept for payroll detail (no v2 equivalent): [name, category] — titles come from rep.<name>. */
export const LEGACY = [['payroll_sheet', 'payroll'], ['advance_statement', 'payroll']];
let CAT = null;
export async function catalog() { if (!CAT) CAT = await call('reports.catalog', {}); return CAT; }
const titleOf = n => (LEGACY.some(([k]) => k === n) ? t('rep.' + n) : t('reports.' + n));

export async function render(host, ctx) {
  const all = [...(await catalog()).map(r => [r.name, r.category]), ...LEGACY];
  const sel = (ctx.query && ctx.query.cat) || '';
  const td = todayISO(); const qn = Math.floor((+td.slice(5, 7) - 1) / 3) + 1; const period = `${td.slice(0, 4)}-Q${qn}`;
  const card = ([n]) => html`<a class="rh-card" href="#/reports/${n}" data-cat-of="${n}"><span class="ri">${raw(ic(REP_ICON[n] || 'chart'))}</span><div><b>${titleOf(n)}</b><small>${t('rd.' + n)}</small></div></a>`;
  const groups = CATS.map(([c, icn]) => ({ c, icn, items: all.filter(r => r[1] === c && r[0] !== 'vat_return') })).filter(g => g.items.length);
  host.innerHTML = String(html`${pageHead({ title: t('rep.title') })}
  <a class="rh-hero card" href="#/reports/vat_return?period=${period}">
    <span class="ri">${raw(ic('vat', 'lg'))}</span>
    <div class="grow"><b>${t('reports.vat_return')}</b><small>${t('rd.vat_return')}</small><span class="chip accent plain">${t('rv.q_label', { q: qn, y: td.slice(0, 4) })}</span></div>
    <div class="rh-due"><span>${t('vat.net_due')}</span><b class="mono" data-due>—</b></div>
    <span class="rh-go">${raw(ic('chev-right', 'sm'))}</span>
  </a>
  <div class="rh-cats" role="tablist"><button type="button" class="chip plain rh-cat${sel ? '' : ' on'}" data-cat="">${t('common.all')}</button>${groups.map(g => html`<button type="button" class="chip plain rh-cat${sel === g.c ? ' on' : ''}" data-cat="${g.c}">${raw(ic(g.icn, 'sm'))}${t('reports.cat.' + g.c)}<span class="badge-n">${g.items.length + (g.c === 'vat' ? 1 : 0)}</span></button>`)}</div>
  ${groups.map(g => html`<section class="rh-sec" data-sec="${g.c}"${sel && sel !== g.c ? raw(' hidden') : ''}><h3 class="rh-h">${raw(ic(g.icn, 'sm'))}${t('reports.cat.' + g.c)}</h3><div class="rh-grid">${g.items.map(card)}</div></section>`)}`);
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    $$('[data-cat]', host).forEach(x => x.classList.toggle('on', x === b));
    $$('[data-sec]', host).forEach(s => { s.hidden = !!b.dataset.cat && s.dataset.sec !== b.dataset.cat; });
  });
  call('reports.run', { name: 'vat_return', params: { period } }).then(r => { const s = r.summary.find(x => x.hl); const el = host.querySelector('[data-due]'); if (el && s) el.innerHTML = nf(s.v, 'rep.vat_due', { from0: true }); }).catch(() => {});
  return {};
}
