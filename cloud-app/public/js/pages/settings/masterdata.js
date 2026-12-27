// Master-data settings: category trees (expenses, items) and the units master.
import { html, raw } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, getLang } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { can } from '../../lib/state.js';
import { btn, chip, field, input, select, table, toast, emptyState } from '../../lib/ui.js';
import { formDrawer } from '../common.js';
import { loadUnits } from '../../lib/units.js';
import { hd } from './ui.js';

/** Shared manager for a category tree (expense categories, item categories): indented list, parent picker, activate/deactivate. */
function treeManager({ body, ctx, sec, icon, list, save, toggle, canEdit, newLabel, hint }) {
  const draw = async () => {
    const rows = await list(); const L = getLang();
    body.innerHTML = String(html`<div class="card">${hd(t('set.' + sec), icon, canEdit ? btn(newLabel, { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}${hint ? html`<div class="card-b"><p class="hint">${hint}</p></div>` : ''}
      ${rows.length ? table([{ label: t('ex.name_ar'), render: r => html`<span class="tree-n" style="--d:${r.depth || 0}" title="${L === 'en' ? r.path_en : r.path_ar}">${r.depth ? raw(ic('chev-left', 'sm')) : ''}<b class="b">${r.name_ar}</b></span>` },
        { label: t('ex.name_en'), render: r => html`<span dir="ltr">${r.name_en}</span>` },
        { label: t('common.status'), render: r => (r.active ? chip('posted', t('common.active')) : chip('cancelled', t('common.inactive'))) },
        { label: '', render: r => (canEdit ? html`<div class="row" style="justify-content:flex-end">${btn(t('tree.add_child'), { kind: 'ghost', size: 'sm', icon: 'plus', attrs: `data-child="${r.id}"${r.active && (r.depth || 0) < 3 ? '' : ' disabled'}` })}${btn(t('common.edit'), { kind: 'ghost', size: 'sm', icon: 'pen', attrs: `data-edit="${r.id}"` })}${btn(r.active ? t('common.deactivate') : t('common.activate'), { kind: 'ghost', size: 'sm', attrs: `data-tog="${r.id}"` })}</div>` : '') }], rows)
        : emptyState(icon, t('tree.empty'))}</div>`);
    const edit = (c0, parent) => {
      const opts = rows.filter(r => r.active && (!c0 || (r.id !== c0.id && !(L === 'en' ? r.path_en : r.path_ar).startsWith((L === 'en' ? c0.path_en : c0.path_ar) + ' › '))) && (r.depth || 0) < 3).map(r => ({ value: r.id, label: L === 'en' ? r.path_en : r.path_ar }));
      formDrawer({ title: c0 ? t('common.edit') : newLabel, icon, body: html`${field(t('ex.name_ar'), input('name_ar', c0?.name_ar), { req: true })}${field(t('ex.name_en'), input('name_en', c0?.name_en, { attrs: 'dir="ltr"' }))}${field(t('tree.parent'), select('parent_id', opts, c0 ? c0.parent_id || '' : parent || '', { empty: t('tree.root') }))}`,
        onSubmit: async v => { await save({ ...v, parent_id: v.parent_id ? Number(v.parent_id) : null, id: c0?.id }); toast('success', t('common.saved')); draw(); } });
    };
    body.onclick = async e => {
      if (e.target.closest('[data-act=new]')) return edit(null);
      const ch = e.target.closest('[data-child]'); if (ch) return edit(null, Number(ch.dataset.child));
      const ed1 = e.target.closest('[data-edit]'); if (ed1) return edit(rows.find(x => x.id === +ed1.dataset.edit));
      const tg = e.target.closest('[data-tog]'); if (tg) { const x = rows.find(y => y.id === +tg.dataset.tog); try { await toggle(x.id, !x.active); draw(); } catch (err) { toast('error', errMsg(err)); } }
    };
  };
  return draw();
}

export async function categories({ body, ctx }) {
  return treeManager({ body, ctx, sec: 'categories', icon: 'tag', canEdit: can('expenses', 'create'), newLabel: t('ex.new_category'), hint: t('tree.exp_hint'),
    list: () => call('categories.list', { all: true }), save: x => call('categories.save', x), toggle: (id, active) => call('categories.setActive', { id, active }) });
}
export async function item_categories({ body, ctx }) {
  return treeManager({ body, ctx, sec: 'item_categories', icon: 'folder', canEdit: can('products', 'create'), newLabel: t('tree.new_item_cat'),
    list: () => call('pcat.listAll'), save: x => call('pcat.save', x), toggle: (id, active) => call('pcat.setActive', { id, active }) });
}

/** Units master: built-ins (renamable, symbols) + the shop's own units; deactivated units disappear from pickers only. */
export async function units({ body }) {
  const editable = can('settings', 'edit');
  const draw = async () => {
    const rows = await call('units.list', { all: true }); await loadUnits();
    body.innerHTML = String(html`<div class="card">${hd(t('set.units'), 'scale', editable ? btn(t('unt.new'), { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}<div class="card-b"><p class="hint">${t('unt.hint')}</p></div>
      ${table([{ label: t('ex.name_ar'), render: r => html`<b class="b">${r.name_ar}</b>` }, { label: t('ex.name_en'), render: r => html`<span dir="ltr">${r.name_en}</span>` },
        { label: t('unt.symbol'), render: r => html`<span class="mono">${r.sym_ar || '—'}</span> · <span class="mono" dir="ltr">${r.sym_en || '—'}</span>` },
        { label: t('common.type'), render: r => chip(r.system ? 'draft' : 'sent', r.system ? t('unt.builtin') : t('unt.custom')) },
        { label: t('unt.used'), n: 1, render: r => html`<span class="mono">${r.used || 0}</span>` },
        { label: t('common.status'), render: r => (r.active ? chip('posted', t('common.active')) : chip('cancelled', t('common.inactive'))) },
        { label: '', render: r => (editable ? html`<div class="row" style="justify-content:flex-end">${btn(t('common.edit'), { kind: 'ghost', size: 'sm', icon: 'pen', attrs: `data-edit="${r.id}"` })}${r.code === 'piece' ? '' : btn(r.active ? t('common.deactivate') : t('common.activate'), { kind: 'ghost', size: 'sm', attrs: `data-tog="${r.id}"` })}</div>` : '') }], rows)}</div>`);
    const edit = u => formDrawer({ title: u ? t('common.edit') : t('unt.new'), icon: 'scale', body: html`<div class="grid2">${field(t('ex.name_ar'), input('name_ar', u?.name_ar), { req: true })}${field(t('ex.name_en'), input('name_en', u?.name_en, { attrs: 'dir="ltr"' }))}
      ${field(t('unt.sym_ar'), input('sym_ar', u?.sym_ar), { hint: t('unt.sym_hint') })}${field(t('unt.sym_en'), input('sym_en', u?.sym_en, { attrs: 'dir="ltr"' }))}</div>`,
      onSubmit: async v => { await call('units.save', { ...v, id: u?.id }); toast('success', t('common.saved')); draw(); } });
    body.onclick = async e => {
      if (e.target.closest('[data-act=new]')) return edit(null);
      const ed1 = e.target.closest('[data-edit]'); if (ed1) return edit(rows.find(x => x.id === +ed1.dataset.edit));
      const tg = e.target.closest('[data-tog]'); if (tg) { const x = rows.find(y => y.id === +tg.dataset.tog); try { await call('units.setActive', { id: x.id, active: !x.active }); draw(); } catch (err) { toast('error', errMsg(err)); } }
    };
  };
  return draw();
}
