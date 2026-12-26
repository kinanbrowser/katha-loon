import { html, raw, $, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, textarea, table, skeletonRows, emptyState, money, toast, sumbar, check } from '../lib/ui.js';
import { fmtMoney } from '../lib/fmt.js';
import { pageHead, formDrawer } from './common.js';

export function supplierDrawer(s, onSaved) {
  s = s || {};
  return formDrawer({ title: s.id ? t('sup.edit') : t('sup.new'), icon: 'truck', body: html`
    ${field(t('common.name'), input('name', s.name), { req: true })}
    <div class="grid2">${field(t('sup.vat_no'), input('vat_no', s.vat_no, { attrs: 'dir="ltr" inputmode="numeric"', ph: '3XXXXXXXXXXXXX3' }))}${field(t('sup.cr_no'), input('cr_no', s.cr_no, { attrs: 'dir="ltr"' }))}
    ${field(t('common.phone'), input('phone', s.phone, { attrs: 'dir="ltr"' }))}${field(t('common.email'), input('email', s.email, { attrs: 'dir="ltr"' }))}</div>
    ${field(t('sup.contact'), input('contact', s.contact))}${field(t('common.address'), input('address', s.address))}${field(t('common.notes'), textarea('notes', s.notes))}`,
    onSubmit: async v => { const id = await call('suppliers.save', { ...v, id: s.id }); toast('success', t('common.saved')); onSaved(id); } });
}

export async function render(host, ctx) {
  let q = '', all = false;
  host.innerHTML = String(html`${pageHead({ title: t('sup.title'), actions: html`${can('reports', 'view') ? btn(t('rep.supplier_balances'), { icon: 'chart', act: 'report' }) : ''}${can('suppliers', 'create') ? btn(t('sup.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : ''}` })}
  <div class="card"><div class="toolbar"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div>${check('all', false, t('common.inactive'))}</div><div data-rows>${skeletonRows(6, 6)}</div><div data-sum></div></div>`);
  const load = async () => {
    const rows = await call('suppliers.list', { q, all });
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.code'), render: r => html`<span class="mono faint">${r.code}</span>` },
      { label: t('common.name'), render: r => html`<b class="b">${r.name}</b>${r.active ? '' : html` ${chip('cancelled', t('common.inactive'))}`}` },
      { label: t('common.phone'), render: r => html`<span class="mono">${r.phone || '—'}</span>` },
      { label: t('sup.vat_no'), render: r => html`<span class="mono">${r.vat_no || '—'}</span>` },
      { label: t('sup.contact'), render: r => r.contact || '—' },
      { label: t('sup.balance'), n: 1, render: r => html`<span class="amt ${r.balance > 0 ? '' : 'faint'}">${money(r.balance)}</span>` },
    ], rows, { rowAttrs: r => `class="click" data-id="${r.id}" tabindex="0"`, empty: emptyState('truck', t('common.no_results'), t('common.empty_hint')) }));
    const due = rows.filter(r => r.balance > 0);
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('sup.with_dues'), html`<span class="mono">${due.length}</span>`], [t('dash.supplier_dues'), money(due.reduce((s, r) => s + r.balance, 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { q = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name === 'all') { all = e.target.checked; reload(); } });
  const openNew = () => supplierDrawer(null, id => ctx.go('/suppliers/' + id));
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/suppliers/' + r.dataset.id); const a = e.target.closest('[data-act]'); if (a?.dataset.act === 'new') openNew(); if (a?.dataset.act === 'report') ctx.go('/reports/supplier_balances'); });
  await load();
  if (ctx.query.new && can('suppliers', 'create')) openNew();
  return { onNew: () => can('suppliers', 'create') && openNew() };
}
