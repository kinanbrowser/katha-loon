import { html, raw, $, el } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, moneyInput, table, toast, overlay, busy, showError, readForm, wireForm, sumbar, confirmDialog, money } from '../lib/ui.js';
import { fmtMoney, monthName } from '../lib/fmt.js';
import { pageHead, journalCard, auditCard, printDialog } from './common.js';
import { generateDialog } from './payrolls.js';
import { appointmentSection } from '../lib/cal.js';

export async function render(host, ctx) {
  const id = +ctx.params[0]; const p = await call('docs.get', { type: 'payroll', id });
  const draft = p.status === 'draft', posted = p.status === 'posted';
  const M = v => html`<span class="mono">${fmtMoney(v)}</span>`;
  const Mz = v => (v ? M(v) : html`<span class="faint">—</span>`);
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('pr.title'), href: '/payroll' }, { label: monthName(p.period, getLang()) }], title: `${t('pr.sheet')} — ${monthName(p.period, getLang())}`, no: p.number || '', status: chip(p.status),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${draft && can('payroll', 'create') ? btn(t('common.delete'), { kind: 'danger', icon: 'trash', act: 'delete' }) : ''}${posted && can('payroll', 'cancel') ? btn(t('common.cancel'), { kind: 'danger', icon: 'x', act: 'cancel' }) : ''}${can('payroll', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print' }) : ''}${draft && can('payroll', 'post') ? btn(t('pr.approve'), { kind: 'primary', icon: 'check', act: 'post' }) : ''}` })}
  <div class="col" style="gap:var(--s4)">
  <div class="card">${table([
    { label: t('common.employee'), render: l => html`<b class="b">${l.name}</b><div class="faint xs"><span class="mono">${l.code}</span> · ${l.job || ''}</div>` },
    { label: t('pr.basic'), n: 1, render: l => M(l.basic) }, { label: t('pr.allowances'), n: 1, render: l => Mz(l.allowances) },
    { label: t('pr.additions'), n: 1, render: l => Mz(l.additions) }, { label: t('pr.deductions'), n: 1, render: l => Mz(l.deductions) },
    { label: t('pr.advance'), n: 1, render: l => html`${Mz(l.advance_deduction)}${l.allocations.length ? html`<div class="faint xs mono">${l.allocations.map(a => a.number).join(t('common.list_sep'))}</div>` : ''}` },
    { label: t('pr.net'), n: 1, render: l => html`<b class="mono">${fmtMoney(l.net)}</b>` },
    ...(posted || p.status === 'cancelled' ? [{ label: t('pr.paid'), n: 1, render: l => html`<span class="mono ${l.paid >= l.net ? 'pos' : ''}">${fmtMoney(l.paid)}</span>` }] : []),
    { label: '', render: l => (draft && can('payroll', 'create') ? html`<button class="btn btn-ghost btn-sm" data-line="${l.id}">${raw(ic('pen', 'sm'))}<span>${t('common.edit')}</span></button>` : posted && l.paid < l.net && can('payments', 'create') ? html`<button class="btn btn-secondary btn-sm" data-pay="${l.id}" data-amt="${l.net - l.paid}">${raw(ic('receipt-out', 'sm'))}<span>${t('pr.pay')}</span></button>` : l.note ? html`<span class="faint xs">${l.note}</span>` : '') },
  ], p.lines)}
  ${sumbar([[t('pr.gross'), money(p.gross)], [t('pr.deductions'), money(p.deductions)], [t('pr.advance'), money(p.advances)], [t('pr.net'), money(p.net), true]])}</div>
  ${journalCard(p.entries)}${auditCard(p.audit)}</div>`);
  const editLine = l => {
    const body = el(html`<form class="stack" novalidate><div class="notice">${raw(ic('user', 'sm'))}<span><b>${l.name}</b> — ${t('emp.gross')}: ${fmtMoney(l.basic + l.allowances)}</span></div>
      <div class="grid2">${field(t('pr.additions'), moneyInput('additions', l.additions))}${field(t('pr.deductions'), moneyInput('deductions', l.deductions))}</div>
      ${field(t('pr.advance'), moneyInput('advance_deduction', l.advance_deduction))}${field(t('pr.note'), input('note', l.note))}</form>`);
    wireForm(body);
    const foot = el(html`<div style="display:contents">${btn(t('common.cancel'), { kind: 'ghost', act: 'x' })}${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'ok' })}</div>`);
    const o = overlay({ title: t('pr.edit_line'), icon: 'salary', body, foot, size: 'sm' });
    const go = async b => { const v = readForm(body); await busy(b, async () => { try { await call('payroll.updateLine', { id: l.id, additions: v.additions ?? 0, deductions: v.deductions ?? 0, advance_deduction: v.advance_deduction ?? 0, note: v.note }); o.close(); ctx.go('/payroll/' + id); } catch (e) { showError(body, e); } }); };
    body.onsubmit = e => { e.preventDefault(); go(foot.querySelector('[data-act=ok]')); };
    foot.onclick = e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'x') o.close(); else go(a); };
  };
  const appt = appointmentSection({ entityType: 'payroll', entityId: id, kinds: ['salary', 'payment', 'general'], editable: can('payroll', 'create') });
  host.querySelector('.col').append(appt.el);
  const apptSave = el(String(html`<div class="row" style="justify-content:flex-end">${btn(t('common.save'), { icon: 'save', act: 'save-appt' })}</div>`));
  host.querySelector('.col').append(apptSave);
  host.addEventListener('click', async e => {
    if (e.target.closest('[data-act=save-appt]')) { try { await appt.save(id); toast('success', t('common.saved')); } catch (err) { toast('error', errMsg(err)); } return; }
    const ln = e.target.closest('[data-line]'); if (ln) return editLine(p.lines.find(l => l.id === +ln.dataset.line));
    const py = e.target.closest('[data-pay]'); if (py) return ctx.go(`/payments/new?purpose=salary&payroll_line_id=${py.dataset.pay}&amount=${py.dataset.amt}`);
    const a = e.target.closest('.page-h [data-act]'); if (!a) return;
    const act = a.dataset.act;
    try {
      if (act === 'back') ctx.go('/payroll');
      if (act === 'print') printDialog('payroll', { id });
      if (act === 'post' && await confirmDialog({ title: t('confirm.post_title'), body: t('confirm.post_body'), ok: t('pr.approve'), icon: 'check' })) { const r = await call('docs.post', { type: 'payroll', id }); toast('success', `${t('common.posted')} — ${r.number}`); ctx.go('/payroll/' + id); }
      if (act === 'delete' && await confirmDialog({ title: t('confirm.delete_title'), body: t('confirm.delete_body'), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { await call('docs.delete', { type: 'payroll', id }); ctx.go('/payroll'); }
      if (act === 'cancel') { const r = await confirmDialog({ title: t('confirm.cancel_title'), body: t('confirm.cancel_body'), tone: 'danger', icon: 'alert', ok: t('common.yes_cancel'), reason: true }); if (r) { await call('docs.cancel', { type: 'payroll', id, reason: r.reason }); toast('success', t('common.cancelled_ok')); ctx.go('/payroll/' + id); } }
    } catch (err) { toast('error', errMsg(err)); }
  });
  return { onPrint: () => printDialog('payroll', { id }), onNew: () => can('payroll', 'create') && generateDialog(ctx) };
}
