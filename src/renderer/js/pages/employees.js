import { html, raw, $, debounce, initials } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, textarea, moneyInput, dateInput, table, skeletonRows, emptyState, money, toast, sumbar, check } from '../lib/ui.js';
import { fmtMoney, greg } from '../lib/fmt.js';
import { pageHead, formDrawer } from './common.js';

export function employeeDrawer(e, onSaved) {
  e = e || {};
  return formDrawer({ title: e.id ? t('emp.edit') : t('emp.new'), icon: 'users', body: html`
    ${field(t('common.name'), input('name', e.name), { req: true })}
    <div class="grid2">${field(t('emp.job'), input('job', e.job))}${field(t('common.phone'), input('phone', e.phone, { attrs: 'dir="ltr"' }))}
    ${field(t('emp.national_id'), input('national_id', e.national_id, { attrs: 'dir="ltr"' }))}${field(t('emp.hire_date'), dateInput('hire_date', e.hire_date))}
    ${field(t('emp.basic'), moneyInput('basic', e.basic ?? null), { req: true })}${field(t('emp.allowances'), moneyInput('allowances', e.allowances ?? null))}</div>
    ${field(t('emp.iban'), input('iban', e.iban, { attrs: 'dir="ltr"', ph: 'SA00 0000 0000 0000 0000 0000' }))}${field(t('common.notes'), textarea('notes', e.notes))}`,
    onSubmit: async v => { const id = await call('employees.save', { ...v, id: e.id, basic: v.basic ?? 0, allowances: v.allowances ?? 0, hire_date: v.hire_date || null }); toast('success', t('common.saved')); onSaved(id); } });
}

export async function render(host, ctx) {
  let q = '', all = false;
  host.innerHTML = String(html`${pageHead({ title: t('emp.title'), actions: can('employees', 'create') ? btn(t('emp.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card"><div class="toolbar"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div>${check('all', false, t('common.inactive'))}</div><div data-rows>${skeletonRows(6, 6)}</div><div data-sum></div></div>`);
  const load = async () => {
    const rows = await call('employees.list', { q, all });
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.employee'), render: r => html`<span class="row"><span class="avatar">${initials(r.name)}</span><span><b class="b" style="display:block">${r.name}</b><span class="faint xs mono">${r.code}</span></span></span>${r.active ? '' : html` ${chip('cancelled', t('common.inactive'))}`}` },
      { label: t('emp.job'), render: r => r.job || '—' },
      { label: t('common.phone'), render: r => html`<span class="mono">${r.phone || '—'}</span>` },
      { label: t('emp.hire_date'), render: r => html`<span class="mono">${greg(r.hire_date)}</span>` },
      { label: t('emp.basic'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.basic)}</span>` },
      { label: t('emp.allowances'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.allowances)}</span>` },
      { label: t('emp.gross'), n: 1, render: r => html`<span class="amt">${money(r.basic + r.allowances)}</span>` },
      { label: t('emp.adv_balance'), n: 1, render: r => (r.adv_balance ? html`<span class="mono b" style="color:var(--warning)">${fmtMoney(r.adv_balance)}</span>` : html`<span class="faint">—</span>`) },
    ], rows, { rowAttrs: r => `class="click" data-id="${r.id}" tabindex="0"`, empty: emptyState('users', t('common.no_results'), t('common.empty_hint')) }));
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('emp.adv_balance'), money(rows.reduce((s, r) => s + r.adv_balance, 0))], [t('dash.salaries_month'), money(rows.filter(r => r.active).reduce((s, r) => s + r.basic + r.allowances, 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { q = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name === 'all') { all = e.target.checked; reload(); } });
  const openNew = () => employeeDrawer(null, id => ctx.go('/employees/' + id));
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/employees/' + r.dataset.id); if (e.target.closest('[data-act=new]')) openNew(); });
  await load();
  if (ctx.query.new && can('employees', 'create')) openNew();
  return { onNew: () => can('employees', 'create') && openNew() };
}
