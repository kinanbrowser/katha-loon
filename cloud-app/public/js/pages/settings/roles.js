// Roles & permissions matrix.
import { html, $, $$ } from '../../lib/dom.js';
import { t, has } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { can } from '../../lib/state.js';
import { btn, field, input, select, check, table, toast, confirmDialog, emptyState } from '../../lib/ui.js';
import { formDrawer } from '../common.js';
import { hd } from './ui.js';
import { rolePreset, applyRolePreset } from '../../lib/role-presets.js';

const MODS = ['dashboard', 'customers', 'quotations', 'invoices', 'receipts', 'work_orders', 'suppliers', 'bills', 'payments', 'products', 'warehouses', 'stock', 'cashboxes', 'expenses', 'journals', 'accounts', 'employees', 'advances', 'payroll', 'reports', 'zatca', 'settings', 'users'];
const ACTS = ['view', 'create', 'edit', 'post', 'cancel', 'print', 'export'];
const modLabel = m => (has('nav.' + m) ? t('nav.' + m) : has('rl.m_' + m) ? t('rl.m_' + m) : m);

export async function roles({ body, ctx }) {
  const draw = async () => {
    const list = await call('roles.list');
    body.innerHTML = String(html`<div class="card">${hd(t('rl.title'), 'shield-user', can('users', 'edit') ? btn(t('rl.new'), { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}
      <div class="card-b"><p class="hint">${t('rl.note')}</p></div>
      ${table([{ label: t('common.name'), render: r => html`<b class="b">${r.name}</b>` }, { label: t('rl.base'), render: r => t('roles.' + r.base) },
        { label: t('rl.modules'), n: 1, render: r => html`<span class="mono">${Object.values(r.perms || {}).filter(p => p.view).length}</span>` }, { label: t('rl.users'), n: 1, render: r => html`<span class="mono">${r.users}</span>` }],
      list, { acts: { edit: { fn: r => edit(r), when: () => can('users', 'edit') } }, empty: emptyState('shield-user', t('rl.empty'), t('rl.note')) })}</div>`);
  };
  const edit = r0 => {
    const perms = rolePreset(r0?.base || 'staff');
    if (r0) for (const [m, row] of Object.entries(r0.perms || {})) for (const [a, v] of Object.entries(row || {})) if (perms[m] && a in perms[m]) perms[m][a] = !!v;
    const matrix = () => html`<div class="pm"><table><thead><tr><th>${t('rl.module')}</th>${ACTS.map(a => html`<th><button type="button" class="pm-col" data-col="${a}">${t('rl.a_' + a)}</button></th>`)}</tr></thead><tbody>${MODS.map(m => html`<tr><td><button type="button" class="pm-row" data-row="${m}">${modLabel(m)}</button></td>${ACTS.map(a => html`<td>${check(`p_${m}_${a}`, !!(perms[m] && perms[m][a]), '', {})}</td>`)}</tr>`)}</tbody></table></div>`;
    const o = formDrawer({ title: r0 ? r0.name : t('rl.new'), icon: 'shield-user', size: 'lg', submitLabel: t('common.save'),
      body: html`<div class="grid2">${field(t('common.name'), input('name', r0?.name || ''), { req: true })}${field(t('rl.base'), select('base', ['staff', 'accountant', 'admin'].map(v => ({ value: v, label: t('roles.' + v) })), r0?.base || 'staff'), { hint: t('rl.base_hint') })}</div><div style="height:var(--s3)"></div>${matrix()}${r0 && can('users', 'cancel') ? html`<div style="margin-top:var(--s3)">${btn(t('common.delete'), { kind: 'danger', icon: 'trash', act: 'del', size: 'sm' })}</div>` : ''}`,
      onSubmit: async (v, f) => { const p = {}; for (const m of MODS) { const row = {}; let any = false; for (const a of ACTS) { row[a] = !!$(`[name=p_${m}_${a}]`, f).checked; any = any || row[a]; } if (any) p[m] = row; } await call('roles.save', { id: r0?.id, name: v.name, base: v.base, perms: p }); toast('success', t('common.saved')); await draw(); } });
    const root = o.el;
    root.addEventListener('change', e => { if (e.target.name === 'base') applyRolePreset(root, e.target.value); });
    root.addEventListener('click', async e => {
      const col = e.target.closest('[data-col]'); const row = e.target.closest('[data-row]');
      if (col) { const bx = $$(`input[name$="_${col.dataset.col}"]`, root); const on = !bx.every(b => b.checked); bx.forEach(b => { b.checked = on; }); }
      if (row) { const bx = $$(`input[name^="p_${row.dataset.row}_"]`, root); const on = !bx.every(b => b.checked); bx.forEach(b => { b.checked = on; }); }
      if (e.target.closest('[data-act=del]') && r0) { if (await confirmDialog({ title: t('confirm.delete_title'), body: t('rl.del_body', { n: r0.users }), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('roles.delete', { id: r0.id }); toast('success', t('common.deleted')); o.close(); await draw(); } catch (err) { toast('error', errMsg(err)); } } }
    });
  };
  await draw();
  body.addEventListener('click', e => { if (e.target.closest('[data-act=new]')) edit(null); });
}
