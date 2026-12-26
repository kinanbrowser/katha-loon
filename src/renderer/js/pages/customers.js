// Customers: list with balances + drawer (identity, VAT/CR, Saudi national address, credit terms).
import { html, raw, $, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, textarea, select, moneyInput, table, skeletonRows, emptyState, money, toast, sumbar, check, seg, dateCell } from '../lib/ui.js';
import { pageHead, formDrawer } from './common.js';

const ID_TYPES = ['CRN', 'MOM', 'MLS', '700', 'SAG', 'NAT', 'GCC', 'IQA', 'PAS', 'OTH'];
export function customerForm(c) {
  return html`
    ${field(t('cus.kind'), seg('kind', [{ value: 'business', label: t('cus.business') }, { value: 'individual', label: t('cus.individual') }], c.kind || 'business', { lg: true }))}
    <div class="grid2">${field(t('cus.name_ar'), input('name', c.name), { req: true })}${field(t('cus.name_en'), input('name_en', c.name_en, { attrs: 'dir="ltr"' }))}
    ${field(t('sup.vat_no'), input('vat_no', c.vat_no, { attrs: 'dir="ltr" inputmode="numeric" maxlength="15"', ph: '3XXXXXXXXXXXXX3' }), { hint: t('cus.vat_hint') })}${field(t('sup.cr_no'), input('cr_no', c.cr_no, { attrs: 'dir="ltr" inputmode="numeric" maxlength="10"' }))}
    ${field(t('cus.id_type'), select('id_type', ID_TYPES.map(v => ({ value: v, label: `${v} — ${t('cus.idt_' + v)}` })), c.id_type || '', { empty: '' }))}${field(t('cus.id_no'), input('id_no', c.id_no, { attrs: 'dir="ltr"' }))}</div>
    <div class="sec-t">${raw(ic('building', 'sm'))}${t('cus.national_address')}</div>
    <div class="grid2">${field(t('cus.building_no'), input('building_no', c.building_no, { attrs: 'dir="ltr" inputmode="numeric" maxlength="4"', ph: '1234' }))}${field(t('cus.street'), input('street', c.street))}
    ${field(t('cus.district'), input('district', c.district))}${field(t('cus.city'), input('city', c.city))}
    ${field(t('cus.postal_code'), input('postal_code', c.postal_code, { attrs: 'dir="ltr" inputmode="numeric" maxlength="5"', ph: '12345' }))}${field(t('cus.additional_no'), input('additional_no', c.additional_no, { attrs: 'dir="ltr" inputmode="numeric" maxlength="4"' }))}
    ${field(t('cus.country'), input('country', c.country || 'SA', { attrs: 'dir="ltr" maxlength="2"' }))}${field(t('common.phone'), input('phone', c.phone, { attrs: 'dir="ltr"' }))}
    ${field(t('common.email'), input('email', c.email, { attrs: 'dir="ltr"' }))}${field(t('sup.contact'), input('contact', c.contact))}</div>
    <div class="sec-t">${raw(ic('scale', 'sm'))}${t('cus.credit')}</div>
    <div class="grid2">${field(t('cus.credit_limit'), moneyInput('credit_limit', c.credit_limit ?? null))}${field(t('cus.payment_terms'), input('payment_terms', c.payment_terms ?? 0, { attrs: 'dir="ltr" inputmode="numeric" data-type="int"' }), { hint: t('cus.terms_hint') })}</div>
    ${field(t('common.notes'), textarea('notes', c.notes))}`;
}
export function customerDrawer(c, onSaved) {
  c = c || {};
  return formDrawer({ title: c.id ? t('cus.edit') : t('cus.new'), icon: 'customer', size: 'lg', body: customerForm(c),
    onSubmit: async v => { const id = await call('customers.save', { ...v, id: c.id, credit_limit: v.credit_limit || 0, payment_terms: v.payment_terms || 0 }); toast('success', t('common.saved')); onSaved(id); } });
}

export async function render(host, ctx) {
  let q = '', all = false;
  host.innerHTML = String(html`${pageHead({ title: t('nav.customers'), actions: html`${can('customers', 'create') ? btn(t('cus.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : ''}` })}
  <div class="card"><div class="toolbar"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('cus.search')}"></div>${check('all', false, t('common.inactive'))}</div><div data-rows>${skeletonRows(6, 7)}</div><div data-sum></div></div>`);
  const load = async () => {
    const rows = await call('customers.list', { q, all });
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.code'), render: r => html`<span class="mono faint">${r.code}</span>` },
      { label: t('common.name'), render: r => html`<b class="b">${r.name}</b>${r.name_en ? html`<div class="faint xs" dir="ltr">${r.name_en}</div>` : ''}${r.active ? '' : html` ${chip('cancelled', t('common.inactive'))}`}` },
      { label: t('sup.vat_no'), render: r => html`<span class="mono">${r.vat_no || '—'}</span>` },
      { label: t('cus.city'), render: r => r.city || '—' },
      { label: t('common.phone'), render: r => html`<span class="mono">${r.phone || '—'}</span>` },
      { label: t('cus.last_invoice'), render: r => (r.last_invoice ? dateCell(r.last_invoice) : html`<span class="faint">—</span>`) },
      { label: t('cus.balance'), n: 1, render: r => html`<span class="amt ${r.balance > 0 ? '' : 'faint'}">${money(r.balance)}</span>` },
    ], rows, { rowAttrs: r => `class="click" data-id="${r.id}" tabindex="0"`, empty: emptyState('customer', t('common.no_results'), t('common.empty_hint')) }));
    const due = rows.filter(r => r.balance > 0);
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('cus.with_balance'), html`<span class="mono">${due.length}</span>`], [t('cus.receivable'), money(due.reduce((s, r) => s + r.balance, 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { q = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name === 'all') { all = e.target.checked; reload(); } });
  const openNew = () => customerDrawer(null, id => ctx.go('/customers/' + id));
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/customers/' + r.dataset.id); const a = e.target.closest('[data-act]'); if (a?.dataset.act === 'new') openNew(); });
  host.addEventListener('keydown', e => { const r = e.target.closest('[data-id]'); if (r && e.key === 'Enter') ctx.go('/customers/' + r.dataset.id); });
  await load();
  if (ctx.query.new && can('customers', 'create')) openNew();
  return { onNew: () => can('customers', 'create') && openNew() };
}
