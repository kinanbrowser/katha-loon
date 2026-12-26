import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, table, emptyState, money, dateCell, toast, sumbar, confirmDialog } from '../lib/ui.js';
import { fmtMoney, todayISO, monthStart, addDays, greg } from '../lib/fmt.js';
import { pageHead, printDialog, periodBar, readPeriod } from './common.js';
import { supplierDrawer } from './suppliers.js';
import { statementTable } from './report1.js';

export async function render(host, ctx) {
  const id = +ctx.params[0];
  const s = await call('suppliers.get', { id });
  let tab = 'statement'; const per = { from: monthStart(addDays(todayISO(), -170)), to: todayISO() };
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('sup.title'), href: '/suppliers' }, { label: s.code }], title: s.name, status: s.active ? '' : chip('cancelled', t('common.inactive')),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${can('suppliers', 'create') ? btn(t('common.edit'), { icon: 'pen', act: 'edit' }) : ''}${can('suppliers', 'cancel') ? btn(s.active ? t('common.deactivate') : t('common.activate'), { icon: s.active ? 'x' : 'check', act: 'toggle' }) : ''}${can('suppliers', 'create') ? btn(t('sup.new_bill'), { icon: 'file', act: 'bill' }) : ''}${can('payments', 'create') ? btn(t('sup.pay'), { kind: 'primary', icon: 'receipt-out', act: 'pay' }) : ''}` })}
  <div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
    <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('sup.balance')}</span><span class="ico">${raw(ic('truck', 'sm'))}</span></div><div class="val mono">${fmtMoney(s.balance)}<small>${t('app.currency')}</small></div><div class="sub">${s.balance > 0 ? t('sup.with_dues') : '—'}</div></div>
    <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('sup.purchases')}</span><span class="ico">${raw(ic('file', 'sm'))}</span></div><div class="val mono">${fmtMoney(s.totals.purchases)}<small>${t('app.currency')}</small></div><div class="sub">${s.bills.length} ${t('sup.bills')}</div></div>
    <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('sup.payments')}</span><span class="ico">${raw(ic('receipt-out', 'sm'))}</span></div><div class="val mono">${fmtMoney(s.totals.payments)}<small>${t('app.currency')}</small></div><div class="sub">${s.payments.length} ${t('nav.payments')}</div></div>
    <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('sup.vat_no')}</span><span class="ico">${raw(ic('hash', 'sm'))}</span></div><div class="val mono" style="font-size:var(--fs-lg)">${s.vat_no || '—'}</div><div class="sub"><span class="mono">${s.phone || ''}</span>${s.contact ? ' · ' + s.contact : ''}</div></div>
  </div>
  <div class="card"><div class="tabs" role="tablist">${['statement', 'bills', 'payments'].map(k => html`<button role="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}">${t(k === 'statement' ? 'sup.statement' : 'sup.' + k)}</button>`)}</div><div data-tabbody></div></div>`);
  const body = $('[data-tabbody]', host);
  const draw = async () => {
    if (tab === 'statement') {
      body.innerHTML = String(html`<div class="toolbar">${periodBar(per.from, per.to)}<span class="grow"></span>${can('reports', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print-st', size: 'sm' }) : ''}</div><div data-st></div>`);
      const r = await call('reports.run', { name: 'supplier_statement', params: { supplier_id: id, ...per } });
      $('[data-st]', body).innerHTML = String(statementTable(r, { a: 'credit', b: 'debit', al: t('rep.purchases_cr'), bl: t('rep.payments_dr'), closing: t('rep.closing_due') }));
    } else if (tab === 'bills') {
      body.innerHTML = String(table([{ label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('sup.ref_no'), render: r => html`<span class="mono">${r.ref_no || '—'}</span>` }, { label: t('common.memo'), cls: 'wrap-cell muted-cell', render: r => r.memo }, { label: t('common.total'), n: 1, render: r => html`<span class="amt">${money(r.total)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }], s.bills, { rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="/bills/${r.id}"`, empty: emptyState('file') }));
    } else {
      body.innerHTML = String(table([{ label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('common.method'), render: r => t('methods.' + r.method) }, { label: t('common.memo'), cls: 'wrap-cell muted-cell', render: r => r.memo }, { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }], s.payments, { rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="/payments/${r.id}"`, empty: emptyState('receipt-out') }));
    }
  };
  host.addEventListener('change', e => { if (readPeriod(e.target, per)) draw(); });
  host.addEventListener('click', async e => {
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; host.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b === tb)); return draw(); }
    const rw = e.target.closest('[data-href]'); if (rw) return ctx.go(rw.dataset.href);
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'back') ctx.go('/suppliers');
    if (act === 'edit') supplierDrawer(s, () => ctx.go('/suppliers/' + id));
    if (act === 'bill') ctx.go('/bills/new?supplier_id=' + id);
    if (act === 'pay') ctx.go(`/payments/new?purpose=supplier&supplier_id=${id}`);
    if (act === 'print-st') printDialog('supplier_statement', { params: { supplier_id: id, ...per } });
    if (act === 'toggle') { if (await confirmDialog({ title: s.active ? t('common.deactivate') : t('common.activate'), body: s.name, icon: 'alert', tone: 'warning' })) { try { await call('suppliers.setActive', { id, active: !s.active }); ctx.go('/suppliers/' + id); } catch (err) { toast('error', errMsg(err)); } } }
  });
  await draw();
  return { onPrint: () => printDialog('supplier_statement', { params: { supplier_id: id, ...per } }), onNew: () => ctx.go('/bills/new?supplier_id=' + id) };
}
