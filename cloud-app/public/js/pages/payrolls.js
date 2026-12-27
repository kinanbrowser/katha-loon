import { html, raw, $, el } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, table, emptyState, money, toast, overlay, busy, showError, readForm, wireForm, sumbar } from '../lib/ui.js';
import { fmtMoney, monthName, curPeriod } from '../lib/fmt.js';
import { pageHead, printDialog } from './common.js';

export function generateDialog(ctx) {
  const body = el(html`<form class="stack" novalidate>${field(t('pr.period'), input('period', curPeriod(), { type: 'month' }), { req: true })}<div class="notice">${raw(ic('info', 'sm'))}<span>${t('pr.basic')} + ${t('pr.allowances')} − ${t('pr.deductions')} − ${t('pr.advance')} = ${t('pr.net')}</span></div></form>`);
  wireForm(body);
  const foot = el(html`<div style="display:contents">${btn(t('common.cancel'), { kind: 'ghost', act: 'x' })}${btn(t('pr.generate'), { kind: 'primary', icon: 'salary', act: 'go' })}</div>`);
  const o = overlay({ title: t('pr.new'), icon: 'salary', body, foot, size: 'sm' });
  const go = async b => { await busy(b, async () => { try { const id = await call('payroll.generate', { period: readForm(body).period }); o.close(); toast('success', t('common.saved')); ctx.go('/payroll/' + id); } catch (e) { showError(body, e); } }); };
  body.onsubmit = e => { e.preventDefault(); go(foot.querySelector('[data-act=go]')); };
  foot.onclick = e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'x') o.close(); else go(a); };
}

export async function render(host, ctx) {
  const rows = await call('docs.list', { type: 'payroll', filters: {} });
  host.innerHTML = String(html`${pageHead({ title: t('pr.title'), actions: can('payroll', 'create') ? btn(t('pr.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card">${table([
    { label: t('pr.period'), render: r => html`<b class="b">${monthName(r.period, getLang())}</b>` },
    { label: t('common.number'), render: r => html`<span class="mono faint">${r.number || t('common.expected_no')}</span>` },
    { label: t('pr.employees'), n: 1, render: r => html`<span class="mono">${r.employees}</span>` },
    { label: t('pr.gross'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.gross)}</span>` },
    { label: t('pr.deductions'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.deductions)}</span>` },
    { label: t('pr.advance'), n: 1, render: r => html`<span class="mono">${fmtMoney(r.advances)}</span>` },
    { label: t('pr.net'), n: 1, render: r => html`<span class="amt">${money(r.net)}</span>` },
    { label: t('pr.paid'), n: 1, render: r => html`<span class="mono ${r.paid >= r.net && r.status === 'posted' ? 'pos' : ''}">${fmtMoney(r.paid)}</span>` },
    { label: t('common.status'), render: r => chip(r.status) },
  ], rows, { acts: { edit: { fn: r => ctx.go('/payroll/' + r.id), when: r => r.status === 'draft' }, open: { fn: r => ctx.go('/payroll/' + r.id), when: r => r.status !== 'draft' }, print: { fn: r => printDialog('payroll', { id: r.id, title: monthName(r.period, getLang()) }), when: () => can('payroll', 'print') } }, rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-id="${r.id}" tabindex="0"`, empty: emptyState('salary', t('common.no_data'), t('common.empty_hint')) })}
  ${sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('pr.net'), money(rows.filter(r => r.status === 'posted').reduce((s, r) => s + r.net, 0))], [t('pr.paid'), money(rows.reduce((s, r) => s + r.paid, 0)), true]])}</div>`);
  host.addEventListener('click', e => { const r = e.target.closest('[data-id]'); if (r) return ctx.go('/payroll/' + r.dataset.id); if (e.target.closest('[data-act=new]')) generateDialog(ctx); });
  if (ctx.query.new && can('payroll', 'create')) generateDialog(ctx);
  return { onNew: () => can('payroll', 'create') && generateDialog(ctx) };
}
