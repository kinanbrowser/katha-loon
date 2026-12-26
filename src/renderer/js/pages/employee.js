import { html, raw, $, initials } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, table, emptyState, money, dateCell, toast, confirmDialog } from '../lib/ui.js';
import { fmtMoney, greg, monthName } from '../lib/fmt.js';
import { pageHead } from './common.js';
import { employeeDrawer } from './employees.js';

export async function render(host, ctx) {
  const id = +ctx.params[0]; const e = await call('employees.get', { id }); let tab = 'advances';
  const kv = (k, v) => html`<dt>${k}</dt><dd>${v}</dd>`;
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('emp.title'), href: '/employees' }, { label: e.code }], title: e.name, status: e.active ? '' : chip('cancelled', t('common.inactive')),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${can('employees', 'create') ? btn(t('common.edit'), { icon: 'pen', act: 'edit' }) : ''}${can('employees', 'cancel') ? btn(e.active ? t('common.deactivate') : t('common.activate'), { icon: e.active ? 'x' : 'check', act: 'toggle' }) : ''}${can('reports', 'view') ? btn(t('rep.advance_statement'), { icon: 'chart', act: 'statement' }) : ''}${can('advances', 'create') ? btn(t('adv.new'), { kind: 'primary', icon: 'advance', act: 'advance' }) : ''}` })}
  <div class="doc wide"><div class="col" style="gap:var(--s4)">
    <div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr));margin:0">
      <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('emp.basic')}</span><span class="ico">${raw(ic('salary', 'sm'))}</span></div><div class="val mono">${fmtMoney(e.basic)}<small>${t('app.currency')}</small></div></div>
      <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('emp.allowances')}</span><span class="ico">${raw(ic('plus', 'sm'))}</span></div><div class="val mono">${fmtMoney(e.allowances)}<small>${t('app.currency')}</small></div></div>
      <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('emp.gross')}</span><span class="ico">${raw(ic('chart', 'sm'))}</span></div><div class="val mono">${fmtMoney(e.basic + e.allowances)}<small>${t('app.currency')}</small></div></div>
      <div class="card kpi" style="cursor:default"><div class="top"><span class="lbl">${t('emp.adv_balance')}</span><span class="ico">${raw(ic('advance', 'sm'))}</span></div><div class="val mono" style="${e.adv_balance ? 'color:var(--warning)' : ''}">${fmtMoney(e.adv_balance)}<small>${t('app.currency')}</small></div></div>
    </div>
    <div class="card"><div class="tabs">${['advances', 'payroll', 'work_orders'].map(k => html`<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t(k === 'advances' ? 'adv.title' : k === 'payroll' ? 'pr.title' : 'emp.open_wo')}</button>`)}</div><div data-body></div></div>
  </div>
  <aside class="side"><div class="card box-card" style="align-items:center;text-align:center"><div class="avatar lg">${initials(e.name)}</div><div><b style="font-size:var(--fs-lg)">${e.name}</b><div class="muted small">${e.job || ''}</div></div></div>
    <div class="card box-card"><dl class="kv">${kv(t('common.code'), html`<span class="mono">${e.code}</span>`)}${kv(t('common.phone'), html`<span class="mono">${e.phone || '—'}</span>`)}${kv(t('emp.national_id'), html`<span class="mono">${e.national_id || '—'}</span>`)}${kv(t('emp.hire_date'), html`<span class="mono">${greg(e.hire_date)}</span>`)}${kv(t('emp.iban'), html`<span class="mono xs">${e.iban || '—'}</span>`)}</dl>${e.notes ? html`<div class="hint">${e.notes}</div>` : ''}</div></aside></div>`);
  const body = $('[data-body]', host);
  const draw = () => {
    if (tab === 'advances') body.innerHTML = String(table([{ label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('adv.installments'), render: r => html`<span class="mono">${r.installments} × ${fmtMoney(r.installment)}</span>` }, { label: t('adv.start'), render: r => monthName(r.start_period, getLang()) }, { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` }, { label: t('adv.remaining'), n: 1, render: r => html`<span class="mono b">${fmtMoney(r.remaining)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }], e.advances, { rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="/advances/${r.id}"`, empty: emptyState('advance') }));
    if (tab === 'payroll') body.innerHTML = String(table([{ label: t('adv.month'), render: r => monthName(r.period, getLang()) }, { label: t('pr.basic'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.basic + r.allowances)}</span>` }, { label: t('pr.additions'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.additions)}</span>` }, { label: t('pr.deductions'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.deductions)}</span>` }, { label: t('pr.advance'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.advance_deduction)}</span>` }, { label: t('pr.net'), n: 1, render: r => html`<b class="mono">${fmtMoney(r.net)}</b>` }, { label: t('pr.paid'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.paid)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }], e.payroll, { rowAttrs: r => `class="click" data-href="/payroll/${r.payroll_id}"`, empty: emptyState('salary') }));
    if (tab === 'work_orders') body.innerHTML = String(table([{ label: t('common.number'), render: r => html`<span class="mono">${r.number}</span>` }, { label: t('common.title'), render: r => r.title }, { label: t('common.due_date'), render: r => html`<span class="mono">${greg(r.due_date)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }], e.work_orders, { rowAttrs: r => `class="click" data-href="/work-orders/${r.id}"`, empty: emptyState('orders') }));
  };
  host.addEventListener('click', async ev => {
    const tb = ev.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; host.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b === tb)); return draw(); }
    const h = ev.target.closest('[data-href]'); if (h) return ctx.go(h.dataset.href);
    const a = ev.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'back') ctx.go('/employees');
    if (a.dataset.act === 'edit') employeeDrawer(e, () => ctx.go('/employees/' + id));
    if (a.dataset.act === 'advance') ctx.go('/advances/new?employee_id=' + id);
    if (a.dataset.act === 'statement') ctx.go('/reports/advance_statement?employee_id=' + id);
    if (a.dataset.act === 'toggle' && await confirmDialog({ title: e.active ? t('common.deactivate') : t('common.activate'), body: e.name, icon: 'alert', tone: 'warning' })) { try { await call('employees.setActive', { id, active: !e.active }); ctx.go('/employees/' + id); } catch (err) { toast('error', errMsg(err)); } }
  });
  draw();
  return { onNew: () => ctx.go('/advances/new?employee_id=' + id) };
}
