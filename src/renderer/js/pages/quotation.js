import { comboField } from '../lib/kit.js';
import { html, raw, $, el } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, textarea, select, dateInput, check, wireForm, readForm, showError, toast, busy, overlay, menu, confirmDialog } from '../lib/ui.js';
import { fmtMoney, todayISO, addDays } from '../lib/fmt.js';
import { pageHead, printDialog } from './common.js';
import { itemsEditor, readItems, wireItems, totals, totalsBox } from './items.js';
import { appointmentSection } from '../lib/cal.js';

export async function render(host, ctx) {
  const isNew = ctx.params[0] === 'new';
  const q = isNew ? { date: ctx.query.date || todayISO(), valid_until: addDays(ctx.query.date || todayISO(), S.settings.quotation_validity_days || 15), vat_enabled: 1, items: [], status: 'draft', vat_rate: S.settings.vat_rate, terms: getLang() === 'en' ? S.settings.quotation_terms_en : S.settings.quotation_terms_ar } : await call('qt.get', { id: +ctx.params[0] });
  const customers = await call('customers.list', {}).catch(() => []);
  const rate = q.vat_rate; const editable = can('quotations', 'create') && ['draft', 'sent'].includes(q.status); const ro = !editable; let dirty = false;
  const vatOn = () => !!$('[name=vat_enabled]', host)?.checked;
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('qt.title'), href: '/quotations' }, { label: isNew ? t('common.new') : q.number }], title: isNew ? t('qt.new') : t('doctypes.quotation'), no: q.number || '', status: isNew ? '' : chip(q.status),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${!isNew && editable ? btn(t('qt.mark'), { icon: 'tag', act: 'status' }) : ''}${!isNew && can('quotations', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print' }) : ''}${!isNew && ['draft', 'sent'].includes(q.status) && can('quotations', 'edit') ? btn(t('qt.approve'), { icon: 'check-circle', act: 'approve' }) : ''}${!isNew && ['accepted', 'converted'].includes(q.status) && !q.invoice_id && can('invoices', 'create') ? btn(t('qt.to_invoice'), { icon: 'invoice', act: 'to-inv' }) : ''}${!isNew && ['accepted', 'converted'].includes(q.status) && !q.work_order_id && can('work_orders', 'create') ? btn(t('qt.to_wo'), { icon: 'orders', act: 'convert' }) : ''}${q.work_order_id ? html`<a class="btn btn-secondary" href="#/work-orders/${q.work_order_id}">${raw(ic('orders', 'sm'))}<span>${t('qt.converted_to', { no: q.wo_number || '' })}</span></a>` : ''}${q.invoice_id ? html`<a class="btn btn-secondary" href="#/invoices/${q.invoice_id}">${raw(ic('invoice', 'sm'))}<span>${t('qt.invoiced_as', { no: q.invoice_number || t('status.draft') })}</span></a>` : ''}${editable ? btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save' }) : ''}` })}
  <div class="col" style="gap:var(--s4)">
    <form class="card" data-form novalidate autocomplete="off"><div class="card-h"><h3>${t('qt.info')}</h3><span class="faint xs">${ro ? '' : t('common.required_note')}</span></div>
      <div class="card-b grid4">
        ${field(t('qt.customer_link'), comboField('customer_id', q.customer_id || '', { options: customers.map(c => ({ value: c.id, label: c.name, sub: [c.code, c.vat_no].filter(Boolean).join(' · '), c })), placeholder: t('qt.customer_link_ph'), disabled: ro }), { cls: 'span2', hint: t('qt.customer_link_hint') })}${field(t('common.customer'), input('customer_name', q.customer_name, { disabled: ro }), { req: true, cls: 'span2' })}${field(t('common.customer_phone'), input('customer_phone', q.customer_phone, { disabled: ro, attrs: 'dir="ltr"' }))}${field(t('qt.customer_vat'), input('customer_vat', q.customer_vat, { disabled: ro, attrs: 'dir="ltr"' }))}
        ${field(t('common.title'), input('title', q.title, { disabled: ro }), { cls: 'span2' })}${field(t('common.date'), dateInput('date', q.date, { disabled: ro }), { req: true })}${field(t('qt.valid_until'), dateInput('valid_until', q.valid_until, { disabled: ro }))}
      </div></form>
    <div class="card" data-items-card><div class="card-h"><h3>${raw(ic('quote', 'sm'))}${t('common.items')}</h3>${check('vat_enabled', !!q.vat_enabled, `${t('qt.vat_toggle')} ${rate / 100}%`, { disabled: ro })}</div>
      ${itemsEditor(q.items, { ro, vatOn: !!q.vat_enabled, rate })}
      <div class="row" style="align-items:flex-start;border-top:1px solid var(--border)"><div class="grow" style="padding:var(--s4) var(--s5)">${field(t('qt.terms'), textarea('terms', q.terms, { disabled: ro, rows: 4 }), { name: 'terms' })}</div><div data-totals>${totalsBox(totals(q.items, rate, !!q.vat_enabled), rate, 'qt.' + (q.id || 'new'))}</div></div></div>
  </div>`);
  const appt = appointmentSection({ entityType: 'quotation', entityId: q.id || null, kinds: ['followup', 'delivery', 'payment', 'general'], editable });
  host.querySelector('.col').append(appt.el);
  const form = $('[data-form]', host), itemsCard = $('[data-items-card]', host);
  if (!ro) {
    wireForm(form, name => { dirty = true; if (name === 'customer_id') { const c = customers.find(x => String(x.id) === $('[name=customer_id]', form).value); if (c) { for (const [k, v] of [['customer_name', c.name], ['customer_phone', c.phone], ['customer_vat', c.vat_no]]) { const i = $(`[name=${k}]`, form); if (i && v) i.value = v; } } } });
    const recalc = wireItems(itemsCard, { rate, vatOn, onChange: x => { dirty = true; $('[data-totals]', host).innerHTML = String(totalsBox(x, rate, 'qt.' + (q.id || 'new'))); } });
    $('[name=vat_enabled]', itemsCard).addEventListener('change', recalc);
  }
  const save = async b => {
    const v = readForm(form); const it = readItems(itemsCard);
    if (it.error) { showError(itemsCard, it.error); return; }
    await busy(b, async () => {
      try { const id = await call('qt.save', { ...v, id: q.id, valid_until: v.valid_until || null, terms: $('[name=terms]', itemsCard).value, vat_enabled: vatOn(), items: it.items }); await appt.save(id); dirty = false; toast('success', t('common.saved')); ctx.refreshBadges(); ctx.go('/quotations/' + id); }
      catch (e) { showError(e.params?.field === 'items' ? itemsCard : form, e); }
    });
  };
  const convert = async () => {
    const emps = await call('employees.list', {});
    const body = el(html`<div class="stack"><p class="text">${t('qt.convert_confirm')}</p><div class="grid2">${field(t('common.due_date'), dateInput('due_date', addDays(todayISO(), 7)))}${field(t('wo.assigned'), select('employee_id', emps.map(e => ({ value: e.id, label: e.name })), '', { empty: '' }))}</div></div>`);
    wireForm(body);
    const foot = el(html`<div style="display:contents">${btn(t('common.cancel'), { kind: 'ghost', act: 'x' })}${btn(t('qt.convert'), { kind: 'primary', icon: 'orders', act: 'go' })}</div>`);
    const o = overlay({ title: t('qt.convert'), icon: 'orders', body, foot });
    foot.onclick = async e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'x') return o.close(); const v = readForm(body); await busy(a, async () => { try { const woId = await call('qt.convert', { id: q.id, to: 'work_order', due_date: v.due_date || null, employee_id: +v.employee_id || null }); o.close(); toast('success', t('common.saved')); ctx.refreshBadges(); ctx.go('/work-orders/' + (woId && woId.work_order_id || woId)); } catch (err) { showError(body, err); } }); };
  };
  host.addEventListener('click', async e => {
    const a = e.target.closest('.page-h [data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'back') ctx.go('/quotations');
    if (act === 'save') save(a);
    if (act === 'print') printDialog('quotation', { id: q.id });
    if (act === 'convert') convert();
    if (act === 'approve') { try { await call('qt.setStatus', { id: q.id, status: 'accepted' }); toast('success', t('qt.approved')); ctx.refreshBadges(); ctx.go('/quotations/' + q.id); } catch (err) { toast('error', errMsg(err)); } }
    if (act === 'to-inv') { if (!q.customer_id) return toast('error', t('qt.need_customer')); await busy(a, async () => { try { const r = await call('qt.convert', { id: q.id, to: 'invoice' }); toast('success', t('qt.invoice_created')); ctx.go('/invoices/' + r.invoice_id); } catch (err) { toast('error', errMsg(err)); } }); }
    if (act === 'status') menu(a, ['sent', 'accepted', 'rejected', 'expired', 'cancelled'].filter(s => s !== q.status).map(s => ({ label: t('status.' + s), icon: s === 'cancelled' ? 'x' : 'tag', danger: s === 'cancelled', run: async () => {
      if (s === 'cancelled' && !(await confirmDialog({ title: t('common.cancel'), body: t('confirm.cancel_body'), tone: 'danger', icon: 'alert', ok: t('common.yes_cancel') }))) return;
      try { await call('qt.setStatus', { id: q.id, status: s }); ctx.refreshBadges(); ctx.go('/quotations/' + q.id); } catch (err) { toast('error', errMsg(err)); } } })));
  });
  return { isDirty: () => dirty, onSave: () => editable && save($('[data-act=save]', host)), onPrint: () => !isNew && printDialog('quotation', { id: q.id }), onNew: () => ctx.go('/quotations/new') };
}
