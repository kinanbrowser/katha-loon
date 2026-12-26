// Sales documents list: /invoices (tax invoices) and /notes (credit + debit notes), with filters and totals.
import { html, raw, $, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, select, table, skeletonRows, emptyState, money, toast, sumbar, dateCell, toneChip } from '../lib/ui.js';
import { todayISO } from '../lib/fmt.js';
import { pageHead, periodBar, defaultFrom, printDialog } from './common.js';
import { zatcaChip } from './invoice.js';

export async function render(host, ctx) {
  const notes = ctx.path.startsWith('/notes'); const base = notes ? '/notes' : '/invoices';
  const f = { q: '', status: ctx.query.status || '', inv_type: '', pay_status: ctx.query.pay_status || '', zatca: '', kind: '', from: ctx.query.from || defaultFrom(), to: ctx.query.to || todayISO() };
  const all = html`${t('common.all')} — `;
  host.innerHTML = String(html`${pageHead({ title: t(notes ? 'nav.notes' : 'nav.invoices'), actions: can('invoices', 'create') && !notes ? btn(t('inv.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : notes ? html`<span class="hint">${t('inv.notes_hint')}</span>` : '' })}
  <div class="card"><div class="toolbar wrap">
    <div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('inv.search')}"></div>
    ${periodBar(f.from, f.to)}
    ${select('status', ['draft', 'posted', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), f.status, { empty: all + t('common.status') })}
    ${notes ? select('kind', ['credit', 'debit'].map(s => ({ value: s, label: t('doctypes.' + s) })), '', { empty: all + t('common.type') })
      : html`${select('inv_type', ['standard', 'simplified'].map(s => ({ value: s, label: t('inv.' + s) })), '', { empty: all + t('inv.type') })}${select('pay_status', ['unpaid', 'partial', 'paid', 'overdue'].map(s => ({ value: s, label: t('inv.pay_' + s) })), f.pay_status, { empty: all + t('inv.payment') })}`}
    ${select('zatca', ['local', 'pending', 'reported', 'cleared', 'rejected', 'warning'].map(s => ({ value: s, label: t('zt.st_' + s) })), '', { empty: all + 'ZATCA' })}
  </div><div data-rows>${skeletonRows(8, 8)}</div><div data-sum></div></div>`);
  const load = async () => {
    const filters = { ...f, ...(notes ? { kinds: f.kind ? [f.kind] : ['credit', 'debit'] } : { kind: 'invoice' }) }; delete filters.kind; if (!notes) filters.kind = 'invoice';
    for (const k of Object.keys(filters)) if (filters[k] === '' || filters[k] == null) delete filters[k];
    const rows = await call('docs.list', { type: 'invoice', filters });
    const sign = r => (r.kind === 'credit' ? -1 : 1);
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.number'), render: r => html`<span class="mono ${r.number ? '' : 'faint'}">${r.number || t('status.draft')}</span>` },
      { label: t('common.date'), render: r => dateCell(r.date) },
      { label: t('common.customer'), render: r => html`<b class="b">${r.customer_name || r.buyer_name || '—'}</b>` },
      { label: t('common.type'), render: r => (r.kind === 'invoice' ? toneChip(r.inv_type === 'simplified' ? 'neutral' : 'info', t('inv.' + r.inv_type)) : html`${toneChip(r.kind === 'credit' ? 'warning' : 'accent', t('doctypes.' + r.kind))}${r.ref_number ? html` <span class="faint xs mono">← ${r.ref_number}</span>` : ''}`) },
      { label: t('common.total'), n: 1, render: r => money(sign(r) * r.total) },
      ...(notes ? [] : [{ label: t('common.remaining'), n: 1, render: r => (r.status === 'posted' ? money(r.remaining || 0, { cls: r.remaining > 0 ? '' : 'faint' }) : html`<span class="faint">—</span>`) },
        { label: t('inv.payment'), render: r => (r.pay_status ? chip(r.pay_status === 'paid' ? 'posted' : r.pay_status === 'overdue' ? 'cancelled' : r.pay_status === 'partial' ? 'printing' : 'draft', t('inv.pay_' + r.pay_status)) : '') }]),
      { label: 'ZATCA', render: r => zatcaChip(r.zstatus) },
      { label: t('common.status'), render: r => chip(r.status) },
    ], rows, { acts: { edit: { fn: r => open(r.id), when: r => r.status === 'draft' }, open: { fn: r => open(r.id), when: r => r.status !== 'draft' }, print: { fn: r => printDialog('invoice', { id: r.id, thermal: r.inv_type === 'simplified', title: r.number || '' }), when: r => r.status !== 'draft' && can('invoices', 'print') } }, rowAttrs: r => `class="click ${r.pay_status === 'overdue' ? 'late' : ''}" data-id="${r.id}" data-k="${r.kind}" tabindex="0"`, empty: emptyState(notes ? 'credit-note' : 'invoice', t('common.no_results'), t('common.empty_hint')) }));
    const posted = rows.filter(r => r.status === 'posted');
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('inv.taxable'), money(posted.reduce((a, r) => a + sign(r) * r.taxable, 0))], [t('common.vat'), money(posted.reduce((a, r) => a + sign(r) * r.vat, 0))],
      notes ? [t('common.total'), money(posted.reduce((a, r) => a + sign(r) * r.total, 0)), true] : [t('common.remaining'), money(posted.reduce((a, r) => a + (r.remaining || 0), 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  const open = id => ctx.go(`${base}/${id}`);
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return open(r.dataset.id); const a = e.target.closest('[data-act]'); if (a?.dataset.act === 'new') ctx.go('/invoices/new'); });
  host.addEventListener('keydown', e => { const r = e.target.closest('[data-id]'); if (r && e.key === 'Enter') open(r.dataset.id); });
  await load();
  return { onNew: () => !notes && can('invoices', 'create') && ctx.go('/invoices/new') };
}
