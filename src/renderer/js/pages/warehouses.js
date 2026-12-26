// Warehouses: list with stock value and item count, add/edit, activate/deactivate.
import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, toneChip, field, input, table, skeletonRows, emptyState, money, toast, sumbar, check } from '../lib/ui.js';
import { pageHead, formDrawer } from './common.js';

export async function render(host, ctx) {
  let all = false;
  host.innerHTML = String(html`${pageHead({ title: t('nav.warehouses'), actions: can('warehouses', 'create') ? btn(t('wh.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
    <div class="card"><div class="toolbar">${check('all', false, t('common.inactive'))}<span class="grow"></span>${can('stock', 'view') ? btn(t('nav.stock'), { icon: 'stock-move', act: 'moves', size: 'sm' }) : ''}</div><div data-rows>${skeletonRows(4, 4)}</div><div data-sum></div></div>`);
  const drawer = w => formDrawer({ title: w && w.id ? t('wh.edit') : t('wh.new'), icon: 'warehouse', body: html`${field(t('common.name'), input('name', w && w.name), { req: true })}${field(t('common.address'), input('address', w && w.address))}`,
    onSubmit: async v => { await call('warehouses.save', { ...v, id: w && w.id }); toast('success', t('common.saved')); load(); } });
  let rows = [];
  const load = async () => {
    rows = await call('warehouses.list', { all });
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.name'), render: r => html`<b class="b">${r.name}</b> ${r.is_default ? toneChip('accent', t('wh.default')) : ''}${r.active ? '' : chip('cancelled', t('common.inactive'))}` },
      { label: t('common.address'), render: r => r.address || html`<span class="faint">—</span>` },
      { label: t('wh.items'), n: 1, render: r => html`<span class="mono">${r.items || 0}</span>` },
      { label: t('prd.value'), n: 1, render: r => money(r.value || 0) },
      { label: '', render: r => html`${can('stock', 'view') ? html`<button class="btn btn-ghost btn-sm" data-moves="${r.id}">${raw(ic('stock-move', 'sm'))}<span>${t('nav.stock')}</span></button>` : ''}${can('warehouses', 'cancel') && !r.is_default ? html`<button class="btn btn-ghost btn-sm" data-tog="${r.id}" data-on="${r.active ? 0 : 1}">${t(r.active ? 'common.deactivate' : 'common.activate')}</button>` : ''}` },
    ], rows, { rowAttrs: r => `class="click" data-id="${r.id}" tabindex="0"`, empty: emptyState('warehouse', t('common.no_data')) }));
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('prd.value'), money(rows.reduce((a, r) => a + (r.value || 0), 0)), true]]));
  };
  host.addEventListener('change', e => { if (e.target.name === 'all') { all = e.target.checked; load(); } });
  host.addEventListener('click', async e => {
    const m = e.target.closest('[data-moves]'); if (m) { e.stopPropagation(); return ctx.go('/stock?warehouse_id=' + m.dataset.moves); }
    const tg = e.target.closest('[data-tog]'); if (tg) { e.stopPropagation(); try { await call('warehouses.setActive', { id: +tg.dataset.tog, active: tg.dataset.on === '1' }); load(); } catch (err) { toast('error', errMsg(err)); } return; }
    const r = e.target.closest('[data-id]'); if (r && can('warehouses', 'edit')) return drawer(rows.find(x => x.id === +r.dataset.id));
    const a = e.target.closest('[data-act]'); if (a?.dataset.act === 'new') drawer(null); if (a?.dataset.act === 'moves') ctx.go('/stock');
  });
  await load();
  return { onNew: () => can('warehouses', 'create') && drawer(null) };
}
