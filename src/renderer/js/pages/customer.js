// Customer profile: KPIs, details & national address (edit), open invoices, recent documents, statement (range + preview).
import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, table, emptyState, money, toast, dateCell, skeletonRows, toneChip } from '../lib/ui.js';
import { fmtMoney, todayISO } from '../lib/fmt.js';
import { pageHead, printDialog, periodBar, readPeriod, defaultFrom } from './common.js';
import { customerDrawer } from './customers.js';

const kindLabel = r => (r.kind === 'credit' ? t('doctypes.credit') : r.kind === 'debit' ? t('doctypes.debit') : r.inv_type === 'simplified' ? t('inv.simplified') : t('inv.standard'));
export const docHref = r => (r.kind === 'invoice' ? '/invoices/' : '/notes/') + r.id;

export async function render(host, ctx) {
  const id = +ctx.params[0]; const per = { from: defaultFrom(), to: todayISO() }; let tab = ctx.query.tab || 'overview';
  const c = await call('customers.get', { id });
  const addr = [c.building_no, c.street, c.district, c.city, c.postal_code, c.additional_no && `${t('cus.additional_no')} ${c.additional_no}`, c.country].filter(Boolean).join(t('common.list_sep'));
  const kpi = (label, v, tone = '') => html`<div class="card kpi ${tone}"><div class="lbl">${label}</div><div class="val mono ${tone === 'bad' ? 'danger' : ''}">${fmtMoney(v)} <small>${t('app.currency')}</small></div></div>`;
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('nav.customers'), href: '/customers' }, { label: c.code }], title: c.name, no: c.code, status: c.active ? '' : chip('cancelled', t('common.inactive')),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${can('customers', 'edit') ? btn(t('common.edit'), { icon: 'pen', act: 'edit' }) : ''}${can('receipts', 'create') ? btn(t('cus.receive'), { icon: 'receipt-in', act: 'receive' }) : ''}${can('invoices', 'create') ? btn(t('inv.new'), { kind: 'primary', icon: 'invoice', act: 'invoice' }) : ''}` })}
  <div class="grid4 stagger" style="margin-bottom:var(--s4)">${kpi(t('cus.balance'), c.balance, c.balance > 0 ? 'hl' : '')}${kpi(t('cus.overdue'), c.overdue, c.overdue > 0 ? 'bad' : '')}${kpi(t('cus.sales_ytd'), c.sales_ytd)}${kpi(t('cus.unallocated'), c.unallocated)}</div>
  <div class="seg-wrap" style="margin-bottom:var(--s3)"><div class="seg lg" data-tabs>${['overview', 'open', 'statement'].map(k => html`<button type="button" data-v="${k}" class="${tab === k ? 'on' : ''}">${t('cus.tab_' + k)}</button>`)}</div></div>
  <div data-body></div>`);
  const body = $('[data-body]', host);
  const draw = async () => {
    if (tab === 'overview') {
      body.innerHTML = String(html`<div class="grid2" style="align-items:start"><div class="card"><div class="card-h"><h3>${raw(ic('customer', 'sm'))}${t('cus.details')}</h3></div><div class="card-b kvs">
        ${[[t('cus.kind'), t(c.kind === 'individual' ? 'cus.individual' : 'cus.business')], [t('cus.name_en'), c.name_en], [t('sup.vat_no'), c.vat_no, 1], [t('sup.cr_no'), c.cr_no, 1], [t('cus.id_type'), c.id_type ? `${c.id_type} ${c.id_no || ''}` : ''], [t('common.phone'), c.phone, 1], [t('common.email'), c.email, 1], [t('sup.contact'), c.contact], [t('cus.credit_limit'), c.credit_limit ? fmtMoney(c.credit_limit) : ''], [t('cus.payment_terms'), c.payment_terms ? `${c.payment_terms} ${t('cus.days')}` : '']].map(([k, v, ltr]) => html`<div><span class="muted">${k}</span><b ${ltr ? raw('dir="ltr" class="mono"') : ''}>${v || '—'}</b></div>`)}</div>
        <div class="card-b"><div class="sec-t">${raw(ic('building', 'sm'))}${t('cus.national_address')}</div><div class="addr">${addr || html`<span class="faint">${t('cus.no_address')}</span>`}</div>${c.kind === 'business' && (!c.building_no || !c.postal_code) ? html`<div class="hint warn">${raw(ic('alert', 'sm'))}${t('cus.address_needed')}</div>` : ''}</div></div>
        <div class="card"><div class="card-h"><h3>${raw(ic('invoice', 'sm'))}${t('cus.recent')}</h3></div>${table([
          { label: t('common.number'), render: r => html`<span class="mono">${r.number || '—'}</span>` }, { label: t('common.type'), render: r => kindLabel(r) },
          { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('common.status'), render: r => chip(r.status) }, { label: t('common.total'), n: 1, render: r => money(r.kind === 'credit' ? -r.total : r.total) }],
          c.recent, { rowAttrs: r => `class="click" data-href="${docHref(r)}" tabindex="0"`, empty: emptyState('invoice', t('common.no_data')) })}</div></div>`);
    } else if (tab === 'open') {
      const tot = c.open_invoices.reduce((a, i) => a + i.remaining, 0);
      body.innerHTML = String(html`<div class="card">${table([
        { label: t('common.number'), render: r => html`<span class="mono">${r.number}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) },
        { label: t('common.due_date'), render: r => (r.due_date ? html`${dateCell(r.due_date)}${r.due_date < todayISO() ? html` ${toneChip('danger', t('cus.overdue'))}` : ''}` : '—') },
        { label: t('common.total'), n: 1, render: r => money(r.total) }, { label: t('common.paid'), n: 1, render: r => money(r.paid + r.credited) }, { label: t('common.remaining'), n: 1, render: r => html`<b>${money(r.remaining)}</b>` },
        { label: '', render: r => (can('receipts', 'create') ? html`<button class="btn btn-sm btn-ghost" data-pay="${r.id}" data-amt="${r.remaining}">${raw(ic('receipt-in', 'sm'))}<span>${t('cus.receive')}</span></button>` : '') }],
        c.open_invoices, { rowAttrs: r => `class="click" data-href="/invoices/${r.id}"`, empty: emptyState('check-circle', t('cus.no_open')) })}
        <div class="row" style="justify-content:flex-end;padding:var(--s3) var(--s5);border-top:1px solid var(--border)"><span class="muted">${t('common.remaining')}</span>&nbsp;<b class="mono">${fmtMoney(tot)}</b></div></div>`);
    } else {
      body.innerHTML = String(html`<div class="card"><div class="toolbar">${periodBar(per.from, per.to)}<span class="grow"></span>${can('reports', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print-st' }) : ''}</div><div data-st>${skeletonRows(6, 6)}</div></div>`);
      try {
        const r = await call('reports.run', { name: 'customer_statement', params: { customer_id: id, from: per.from, to: per.to } });
        const s = r.sections[0];
        $('[data-st]', body).innerHTML = String(html`<div class="tbl-wrap"><table class="t"><thead><tr><th>${t('common.date')}</th><th>${t('common.reference')}</th><th>${t('common.description')}</th><th class="n">${t('common.debit')}</th><th class="n">${t('common.credit')}</th><th class="n">${t('common.balance')}</th></tr></thead><tbody>
          <tr class="sub"><td colspan="5"><b>${t('cus.opening')}</b></td><td class="n mono"><b>${fmtMoney(s.opening || 0)}</b></td></tr>
          ${s.rows.map(x => html`<tr><td>${dateCell(x.date)}</td><td class="mono">${x.ref || ''}</td><td>${x.description || ''}</td><td class="n mono">${x.debit ? fmtMoney(x.debit) : ''}</td><td class="n mono">${x.credit ? fmtMoney(x.credit) : ''}</td><td class="n mono">${fmtMoney(x.balance)}</td></tr>`)}
          </tbody><tfoot><tr><td colspan="3"><b>${t('common.total')}</b></td><td class="n mono"><b>${fmtMoney(s.total.debit)}</b></td><td class="n mono"><b>${fmtMoney(s.total.credit)}</b></td><td class="n mono"><b>${fmtMoney(s.total.balance ?? 0)}</b></td></tr></tfoot></table></div>`);
      } catch (e) { $('[data-st]', body).innerHTML = String(emptyState('alert', errMsg(e))); }
    }
  };
  const stPrint = () => printDialog('report', { params: { customer_id: id, from: per.from, to: per.to }, name: 'customer_statement' });
  host.addEventListener('click', e => {
    const tb = e.target.closest('[data-tabs] button'); if (tb) { tab = tb.dataset.v; host.querySelectorAll('[data-tabs] button').forEach(b => b.classList.toggle('on', b === tb)); draw(); return; }
    const pay = e.target.closest('[data-pay]'); if (pay) { e.stopPropagation(); return ctx.go(`/receipts/new?customer_id=${id}&invoice_id=${pay.dataset.pay}&amount=${pay.dataset.amt}`); }
    const h = e.target.closest('[data-href]'); if (h) return ctx.go(h.dataset.href);
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'back') ctx.go('/customers');
    if (a.dataset.act === 'edit') customerDrawer(c, () => ctx.go('/customers/' + id + '?tab=' + tab));
    if (a.dataset.act === 'invoice') ctx.go('/invoices/new?customer_id=' + id);
    if (a.dataset.act === 'receive') ctx.go('/receipts/new?customer_id=' + id);
    if (a.dataset.act === 'print-st') stPrint();
  });
  host.addEventListener('change', e => { if (readPeriod(e.target, per)) draw(); });
  await draw();
  return { onPrint: () => tab === 'statement' && stPrint(), onNew: () => can('invoices', 'create') && ctx.go('/invoices/new?customer_id=' + id) };
}
