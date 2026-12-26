import { html, raw, $, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, select, table, skeletonRows, emptyState, money, dateCell, toast, sumbar } from '../lib/ui.js';
import { fmtMoney, greg, todayISO } from '../lib/fmt.js';
import { pageHead, periodBar, printDialog } from './common.js';

export async function render(host, ctx) {
  const f = { q: '', status: '', from: '', to: '' };
  host.innerHTML = String(html`${pageHead({ title: t('qt.title'), actions: can('quotations', 'create') ? btn(t('qt.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card"><div class="toolbar"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div>
    ${select('status', ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), '', { empty: t('common.all') + ' — ' + t('common.status') })}${periodBar('', '')}<span class="grow"></span>${can('reports', 'view') ? btn(t('rep.quotations'), { icon: 'chart', act: 'report', size: 'sm' }) : ''}</div>
  <div data-rows>${skeletonRows(8, 6)}</div><div data-sum></div></div>`);
  const today = todayISO();
  const load = async () => {
    const rows = await call('qt.list', Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')));
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.number'), render: r => html`<span class="mono">${r.number}</span>` },
      { label: t('common.date'), render: r => dateCell(r.date) },
      { label: t('common.customer'), render: r => html`<b class="b">${r.customer_name}</b><div class="faint xs ellipsis" style="max-width:300px">${r.title || ''}</div>` },
      { label: t('qt.valid_until'), render: r => html`<span class="mono ${r.valid_until && r.valid_until < today && ['draft', 'sent'].includes(r.status) ? 'neg' : ''}">${greg(r.valid_until)}</span>` },
      { label: t('common.subtotal'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.subtotal)}</span>` },
      { label: t('common.vat'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.vat)}</span>` },
      { label: t('common.total'), n: 1, render: r => html`<span class="amt">${money(r.total)}</span>` },
      { label: t('common.status'), render: r => html`${chip(r.status)}${r.wo_number ? html`<div class="mono faint xs" style="margin-top:var(--s05)">${r.wo_number}</div>` : ''}` },
    ], rows, { acts: { edit: { fn: r => ctx.go('/quotations/' + r.id), when: r => r.status === 'draft' }, open: { fn: r => ctx.go('/quotations/' + r.id), when: r => r.status !== 'draft' }, print: { fn: r => printDialog('quotation', { id: r.id }), when: () => can('quotations', 'print') } }, rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-id="${r.id}" tabindex="0"`, empty: emptyState('quote', t('common.no_results'), t('common.empty_hint')) }));
    const conv = rows.filter(r => r.status === 'converted').length;
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('rep.conversion'), html`<span class="mono">${rows.length ? Math.round(conv * 1000 / rows.length) / 10 : 0}%</span>`], [t('common.vat'), money(rows.reduce((s, r) => s + r.vat, 0))], [t('common.total'), money(rows.reduce((s, r) => s + r.total, 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/quotations/' + r.dataset.id); const a = e.target.closest('[data-act]'); if (a?.dataset.act === 'new') ctx.go('/quotations/new'); if (a?.dataset.act === 'report') ctx.go('/reports/quotations'); });
  await load();
  return {};
}
