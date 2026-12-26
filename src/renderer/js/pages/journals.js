// Manual journal entries list.
import { html, raw, $, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, toneChip, select, table, skeletonRows, emptyState, money, toast, sumbar, dateCell } from '../lib/ui.js';
import { todayISO } from '../lib/fmt.js';
import { pageHead, periodBar, readPeriod, defaultFrom, printDialog } from './common.js';

export async function render(host, ctx) {
  const f = { q: '', status: '', from: defaultFrom(), to: todayISO() };
  host.innerHTML = String(html`${pageHead({ title: t('nav.journals'), actions: can('journals', 'create') ? btn(t('jv.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card"><div class="toolbar wrap"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div>${periodBar(f.from, f.to)}${select('status', ['draft', 'posted', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), '', { empty: t('common.all') + ' — ' + t('common.status') })}</div>
  <div data-rows>${skeletonRows(6, 6)}</div><div data-sum></div></div>`);
  const load = async () => {
    const rows = await call('docs.list', { type: 'journal', filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')) });
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.number'), render: r => html`<span class="mono ${r.number ? '' : 'faint'}">${r.number || t('status.draft')}</span>` },
      { label: t('common.date'), render: r => dateCell(r.date) },
      { label: t('jv.memo'), render: r => html`<b class="b">${r.memo || '—'}</b>${r.ref ? html`<div class="faint xs mono">${r.ref}</div>` : ''}` },
      { label: t('jv.lines'), n: 1, render: r => html`<span class="mono">${r.lines || 0}</span>` },
      { label: t('common.amount'), n: 1, render: r => money(r.total || r.amount || 0) },
      { label: '', render: r => (r.is_opening ? toneChip('accent', t('jv.opening')) : '') },
      { label: t('common.status'), render: r => chip(r.status) },
    ], rows, { acts: { edit: { fn: r => ctx.go('/journals/' + r.id), when: r => r.status === 'draft' }, open: { fn: r => ctx.go('/journals/' + r.id), when: r => r.status !== 'draft' }, print: { fn: r => printDialog('journal', { id: r.id, title: r.number || '' }), when: r => r.status !== 'draft' && can('journals', 'print') } }, rowAttrs: r => `class="click" data-id="${r.id}" tabindex="0"`, empty: emptyState('journal', t('common.no_results'), t('common.empty_hint')) }));
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('common.amount'), money(rows.filter(r => r.status === 'posted').reduce((a, r) => a + (r.total || r.amount || 0), 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (readPeriod(e.target, f)) return reload(); if (e.target.name === 'status') { f.status = e.target.value; reload(); } });
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/journals/' + r.dataset.id); if (e.target.closest('[data-act=new]')) ctx.go('/journals/new'); });
  await load();
  return { onNew: () => can('journals', 'create') && ctx.go('/journals/new') };
}
