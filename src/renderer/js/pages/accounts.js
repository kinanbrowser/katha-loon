// Chart of accounts: collapsible tree with rolled-up balances (as of a date), add sub-account / group, rename, (de)activate, delete unused.
import { html, raw, $, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, prefs } from '../lib/state.js';
import { btn, toneChip, field, input, check, toast, menu, confirmDialog, emptyState, skeletonRows } from '../lib/ui.js';
import { dateField } from '../lib/kit.js';
import { fmtMoney, todayISO } from '../lib/fmt.js';
import { pageHead, formDrawer } from './common.js';

const TYPES = { 1: 'asset', 2: 'liability', 3: 'equity', 4: 'income', 5: 'expense' };
export async function render(host, ctx) {
  let to = todayISO(); let q = ''; const open = new Set(prefs.get('coa.open', ['1', '2', '3', '4', '5'])); let rows = [];
  const nm = a => (getLang() === 'en' ? a.name_en || a.name_ar : a.name_ar);
  host.innerHTML = String(html`${pageHead({ title: t('nav.accounts'), actions: html`${btn(t('coa.expand_all'), { kind: 'ghost', act: 'exp', size: 'sm' })}${btn(t('coa.collapse_all'), { kind: 'ghost', act: 'col', size: 'sm' })}` })}
  <div class="card"><div class="toolbar"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('coa.search')}"></div><span class="grow"></span><span class="faint xs">${t('rep.as_of')}</span><div style="width:236px;flex:none">${dateField('to', to, { clearable: false })}</div></div><div data-tree>${skeletonRows(10, 4)}</div></div>`);
  const visible = a => { if (q) return true; let p = a.parent_code; while (p) { if (!open.has(p)) return false; const pa = rows.find(r => r.code === p); p = pa && pa.parent_code; } return true; };
  const draw = () => {
    const ql = q.toLowerCase(); const list = rows.filter(a => (!q || a.code.startsWith(q) || nm(a).toLowerCase().includes(ql)) && visible(a));
    $('[data-tree]', host).innerHTML = String(list.length ? html`<div class="tbl-wrap"><table class="t tree"><thead><tr><th>${t('coa.account')}</th><th>${t('coa.type')}</th><th class="n">${t('common.debit')}</th><th class="n">${t('common.credit')}</th><th class="n">${t('common.balance')}</th><th></th></tr></thead><tbody>
      ${list.map(a => html`<tr class="${a.is_group ? 'grp' : ''} ${a.active ? '' : 'is-cancelled'}" data-code="${a.code}"><td><span class="tr-ind" style="--d:${a.depth}">${a.has_children ? html`<button type="button" class="tr-tog ${open.has(a.code) || q ? 'open' : ''}" data-tog="${a.code}" aria-expanded="${open.has(a.code)}" aria-label="${nm(a)}">${raw(ic('chev-down', 'sm'))}</button>` : html`<span class="tr-sp"></span>`}<span class="mono faint">${a.code}</span> <span class="${a.is_group ? 'b' : ''}">${nm(a)}</span>${a.system ? html` <span class="faint xs">${raw(ic('lock', 'sm'))}</span>` : ''}</span></td>
        <td>${toneChip({ asset: 'info', liability: 'warning', equity: 'accent', income: 'success', expense: 'danger' }[a.type || TYPES[a.code[0]]] || 'neutral', t('coa.t_' + (a.type || TYPES[a.code[0]])))}</td>
        <td class="n mono">${a.debit ? fmtMoney(a.debit) : ''}</td><td class="n mono">${a.credit ? fmtMoney(a.credit) : ''}</td><td class="n mono ${a.is_group ? 'b' : ''}">${a.lines ? fmtMoney(a.balance) : html`<span class="faint">—</span>`}</td>
        <td class="act">${(a.is_group && can('accounts', 'create')) || (can('accounts', 'edit') && !a.system) || (!a.is_group && !a.lines && !a.system && !a.ref_id && can('accounts', 'cancel')) ? html`<button class="btn btn-icon btn-ghost btn-sm" data-amenu="${a.id}" data-tip="${t('common.actions')}" aria-label="${t('common.actions')}" aria-haspopup="menu">${raw(ic('more', 'sm'))}</button>` : ''}</td></tr>`)}</tbody></table></div>` : emptyState('tree', t('common.no_results')));
  };
  const load = async () => { rows = (await call('accounts.tree', { to })).map(a => ({ ...a, parent_code: a.parent_id ? null : null })); const byId = new Map(rows.map(a => [a.id, a])); rows.forEach(a => { a.parent_code = a.parent_id && byId.get(a.parent_id) ? byId.get(a.parent_id).code : null; }); draw(); };
  const drawer = (a, parent) => formDrawer({ title: a ? t('coa.edit') : t('coa.add_sub'), icon: 'tree', body: html`${parent ? html`<div class="hint">${t('coa.under')} <b class="mono">${parent.code}</b> ${nm(parent)}</div>` : ''}
      ${field(t('cus.name_ar'), input('name_ar', a && a.name_ar), { req: true })}${field(t('cus.name_en'), input('name_en', a && a.name_en, { attrs: 'dir="ltr"' }))}
      ${a && !a.is_group && !a.lines ? field(t('coa.code'), input('code', a.code, { attrs: 'dir="ltr" inputmode="numeric"' })) : ''}${!a && parent.code.length < 4 ? check('is_group', false, t('coa.is_group')) : ''}${field(t('common.notes'), input('notes', a && a.notes))}`,
    onSubmit: async v => { await call('accounts.save', a ? { ...v, id: a.id } : { ...v, parent_id: parent.id }); toast('success', t('common.saved')); load(); } });
  host.addEventListener('click', async e => {
    const tg = e.target.closest('[data-tog]'); if (tg) { const c = tg.dataset.tog; if (open.has(c)) open.delete(c); else open.add(c); prefs.set('coa.open', [...open]); return draw(); }
    const am = e.target.closest('[data-amenu]'); if (am) { const a = rows.find(r => r.id === +am.dataset.amenu); const items = [];
      if (a.is_group && can('accounts', 'create')) items.push({ icon: 'plus', label: t('coa.add_sub'), run: () => drawer(null, a) });
      if (can('accounts', 'edit') && !a.system) items.push({ icon: 'pen', label: t('common.edit'), run: () => drawer(a) });
      if (!a.is_group && !a.lines && !a.system && !a.ref_id && can('accounts', 'cancel')) { if (items.length) items.push('-'); items.push({ icon: 'trash', label: t('common.delete'), danger: true, run: async () => { if (await confirmDialog({ title: t('common.delete'), body: t('confirm.delete_body'), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('accounts.delete', { id: a.id }); load(); } catch (err) { toast('error', errMsg(err)); } } } }); }
      return menu(am, items, { header: t('common.actions') }); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'exp') { rows.filter(r => r.has_children).forEach(r => open.add(r.code)); prefs.set('coa.open', [...open]); draw(); }
    if (a.dataset.act === 'col') { open.clear(); prefs.set('coa.open', []); draw(); }
  });
  host.addEventListener('input', e => { if (e.target.name === 'q') { q = e.target.value.trim(); draw(); } });
  host.addEventListener('change', e => { if (e.target.name === 'to') { to = e.target.value || todayISO(); load().catch(err => toast('error', errMsg(err))); } });
  await load();
  return {};
}
