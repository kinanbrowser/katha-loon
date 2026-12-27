import { html, raw, $, $$, initials } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, textarea, select, dateInput, check, wireForm, readForm, showError, confirmDialog, toast, busy, money, dateCell } from '../lib/ui.js';
import { fmtMoney, todayISO, addDays, greg, dateTime } from '../lib/fmt.js';
import { pageHead, auditCard, printDialog, attachmentsCard, statusTrack, wireTrack } from './common.js';
import { itemsEditor, readItems, wireItems, totals, totalsBox } from './items.js';
import { appointmentSection } from '../lib/cal.js';
import { customerCombo, wireCustomerCombo, customerNameOf } from '../lib/party.js';
import { comboField, setCombo, comboValue } from '../lib/kit.js';

const PIPE = ['new', 'design', 'printing', 'installation', 'delivered'];
export async function render(host, ctx) {
  const isNew = ctx.params[0] === 'new';
  const [emps, customers, w, qts, invs] = await Promise.all([call('employees.list', {}), call('customers.list', {}).catch(() => []), isNew ? null : call('wo.get', { id: +ctx.params[0] }),
    can('quotations', 'view') ? call('qt.list', {}).catch(() => []) : [],
    can('invoices', 'view') ? call('docs.list', { type: 'invoice', filters: { kind: 'invoice' } }).catch(() => []) : []]);
  const qtOpts = qts.filter(q => q.status !== 'cancelled').map(q => ({ value: q.id, label: `${q.number} · ${q.customer_name}`, sub: `${q.title || ''} · ${t('status.' + q.status)}`, meta: fmtMoney(q.total), doc: q }));
  const invOpts = invs.filter(i => i.status !== 'cancelled').map(i => ({ value: i.id, label: `${i.number || t('status.draft')} · ${i.customer_name || i.buyer_name || ''}`, sub: `${i.memo || ''} · ${t('status.' + i.status)}`, meta: fmtMoney(i.total), doc: i }));
  const d = w || { date: ctx.query.date || todayISO(), due_date: addDays(ctx.query.date || todayISO(), 7), priority: 'normal', vat_enabled: 1, items: [], status: 'new', vat_rate: S.settings.vat_rate };
  const rate = d.vat_rate; const editable = can('work_orders', 'create') && !['delivered', 'cancelled'].includes(d.status);
  const ro = !editable; let dirty = false;
  const vatOn = () => !!($('[name=vat_enabled]', host)?.checked ?? d.vat_enabled);
  const curIdx = PIPE.indexOf(d.status);
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('wo.title'), href: '/work-orders' }, { label: isNew ? t('common.new') : d.number }], title: isNew ? t('wo.new') : t('doctypes.work_order'), no: d.number || '', status: isNew ? '' : chip(d.status),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${!isNew && d.status !== 'cancelled' && can('work_orders', 'cancel') ? btn(t('wo.cancel_wo'), { kind: 'danger', icon: 'x', act: 'cancel' }) : ''}${!isNew && can('work_orders', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print' }) : ''}${d.quotation_id ? html`<a class="btn btn-ghost" href="#/quotations/${d.quotation_id}">${raw(ic('quote', 'sm'))}<span>${t('doctypes.quotation')} ${d.qt_number || ''}</span></a>` : ''}${d.invoice_id ? html`<a class="btn btn-secondary" href="#/invoices/${d.invoice_id}">${raw(ic('invoice', 'sm'))}<span>${t('wo.invoice_link')}</span></a>` : !isNew && d.status !== 'cancelled' && can('invoices', 'create') ? btn(t('wo.to_invoice'), { icon: 'invoice', act: 'to-inv' }) : ''}${editable ? btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save' }) : ''}` })}
  <div class="${isNew ? '' : 'doc'}">
    <div class="col" style="gap:var(--s3)">
      <form class="card" data-form novalidate autocomplete="off"><div class="card-h"><h3>${t('wo.info')}</h3>${d.qt_number ? html`<span class="chip accent">${t('wo.from_qt')} <span class="mono">${d.qt_number}</span></span>` : html`<span class="faint xs">${ro ? '' : t('common.required_note')}</span>`}</div>
        <div class="card-b grid2">
          ${field(t('common.customer'), customerCombo(customers, d.customer_id, d.customer_name, { disabled: ro }), { req: true })}${field(t('common.customer_phone'), input('customer_phone', d.customer_phone, { disabled: ro, attrs: 'dir="ltr" inputmode="tel"' }))}
          ${field(t('common.title'), input('title', d.title, { disabled: ro }), { req: true, span: true })}
          ${field(t('wo.link_qt'), comboField('quotation_id', d.quotation_id || '', { options: qtOpts, placeholder: t('wo.link_ph'), disabled: ro }))}
          ${field(t('wo.link_inv'), comboField('invoice_id', d.invoice_id || '', { options: invOpts, placeholder: t('wo.link_ph'), disabled: ro }))}
          <div class="link-chips" data-link-chips></div>
          ${field(t('common.date'), dateInput('date', d.date, { disabled: ro }), { req: true })}${field(t('common.due_date'), dateInput('due_date', d.due_date, { disabled: ro }))}
          ${field(t('wo.assigned'), select('employee_id', emps.map(e => ({ value: e.id, label: `${e.name}${e.job ? ' — ' + e.job : ''}` })), d.employee_id, { empty: '', disabled: ro }))}
          ${field(t('priority.label'), select('priority', ['low', 'normal', 'high', 'urgent'].map(p => ({ value: p, label: t('priority.' + p) })), d.priority, { disabled: ro }))}
          ${field(t('common.notes'), textarea('notes', d.notes, { disabled: ro, rows: 2 }), { span: true })}
        </div></form>
    </div>
    <aside class="side" data-side>
      ${!isNew ? html`<div class="card box-card"><div class="sec-t">${raw(ic('chart', 'sm'))}${t('wo.pipeline')}</div>
        <div class="pipeline">${PIPE.map((s, i) => html`<button type="button" data-status="${s}" class="${i < curIdx ? 'done' : i === curIdx ? 'cur' : ''}"${!editable || d.status === 'cancelled' ? raw(' disabled') : ''}><span class="pdot">${i <= curIdx ? raw(ic('check', 'sm')) : ''}</span><span>${t('status.' + s)}</span></button>`)}</div></div>
      <div class="card box-card"><div class="sec-t">${raw(ic('receipt-in', 'sm'))}${t('wo.payments')}</div>
        <div class="bal"><span class="muted">${t('common.grand_total')}</span><b class="mono">${fmtMoney(d.total)}</b></div>
        <div class="bal"><span class="muted">${t('common.paid')}</span><b class="mono pos">${fmtMoney(d.paid)}</b></div>
        <div class="bal total"><span>${t('common.remaining')}</span><b class="mono">${fmtMoney(d.remaining)} <span class="cur">${t('app.currency')}</span></b></div>
        <div class="progress"><i style="width:${raw(String(d.total ? Math.min(100, Math.round(d.paid * 100 / d.total)) : 0))}%"></i></div>
        ${d.receipts.length ? html`<div class="wo-rcpts">${d.receipts.map(r => html`<a class="wo-rc${r.status === 'cancelled' ? ' is-cancelled' : ''}" href="#/receipts/${r.id}"><span class="typ"><i class="in">${raw(ic('receipt-in', 'sm'))}</i></span><span class="grow"><b class="mono">${r.number}</b><span class="faint xs mono">${greg(r.date)}</span></span><span class="mono b nw">${fmtMoney(r.amount)}</span>${chip(r.status)}<span class="wo-rc-go" data-tip="${t('common.open')}">${raw(ic('eye', 'sm'))}</span></a>`)}</div>` : ''}
        ${d.remaining > 0 && d.status !== 'cancelled' && can('receipts', 'create') ? html`${btn(t('wo.receive'), { kind: 'secondary', icon: 'plus', act: 'receive', attrs: 'style="width:100%"' })}<p class="hint-xs">${t('wo.receive_hint')}</p>` : ''}</div>` : ''}
    </aside>
  </div>
      <div class="card" data-items-card style="margin-top:var(--s3)"><div class="card-h"><h3>${raw(ic('orders', 'sm'))}${t('common.items')}</h3>${check('vat_enabled', !!d.vat_enabled, `${t('qt.vat_toggle')} ${rate / 100}%`, { disabled: ro })}</div>
        <div data-items-wrap>${itemsEditor(d.items, { ro, vatOn: !!d.vat_enabled, rate })}</div><div data-totals style="border-top:1px solid var(--border)">${totalsBox(totals(d.items, rate, !!d.vat_enabled), rate, 'wo.' + (d.id || 'new'))}</div></div>
  ${!isNew && d.log.length ? html`<div class="card" style="margin-top:var(--s3)"><div class="card-h"><h3>${raw(ic('clock', 'sm'))}${t('wo.log')}</h3></div><div class="card-b">${statusTrack(d.log)}</div></div>` : ''}`);
  wireTrack(host);
  const appt = appointmentSection({ entityType: 'work_order', entityId: d.id || null, kinds: ['delivery', 'payment', 'followup', 'general'], editable });
  host.querySelector('.col').append(appt.el);
  const form = $('[data-form]', host), itemsCard = $('[data-items-card]', host);
  if (!isNew) $('[data-side]', host).append(await attachmentsCard('work_order', d.id, { editable: editable || d.status === 'delivered' }));
  if (!ro) {
    wireForm(form, () => { dirty = true; });
    wireCustomerCombo(form, customers, { fill: { customer_phone: 'phone' }, onChange: () => { dirty = true; } });
    const linkChips = () => {
      const qid = form.querySelector('[name=quotation_id]').value, iid = form.querySelector('[name=invoice_id]').value;
      const q = qtOpts.find(o => String(o.value) === qid), i2 = invOpts.find(o => String(o.value) === iid);
      $('[data-link-chips]', form).innerHTML = String(html`${q ? html`<span class="chip accent">${raw(ic('quote', 'sm'))}${t('wo.linked')}: <a href="#/quotations/${q.value}">${q.doc.number}</a><button type="button" class="chip-x" data-unlink="quotation_id" data-tip="${t('wo.unlink')}">${raw(ic('x', 'sm'))}</button></span>` : ''}${i2 ? html`<span class="chip accent">${raw(ic('invoice', 'sm'))}${t('wo.linked')}: <a href="#/invoices/${i2.value}">${i2.doc.number || t('status.draft')}</a><button type="button" class="chip-x" data-unlink="invoice_id" data-tip="${t('wo.unlink')}">${raw(ic('x', 'sm'))}</button></span>` : ''}`);
    };
    const fillFromDoc = async (kind, doc) => {
      dirty = true; linkChips();
      const cust = customers.find(c => c.id === doc.customer_id);
      if (cust && !form.querySelector('[name=customer_id]').value) { comboValue(form, 'customer_id', cust.id, cust.name); const ph = form.querySelector('[name=customer_phone]'); if (ph && !ph.value) ph.value = cust.phone || doc.customer_phone || ''; }
      const titleEl = form.querySelector('[name=title]'); if (titleEl && !titleEl.value) titleEl.value = doc.title || doc.memo || doc.customer_name || '';
      const cur = readItems(itemsCard).items || [];
      if (cur.some(x => (x.description || '').trim())) return;
      try {
        const full = kind === 'quotation' ? await call('qt.get', { id: doc.id }) : await call('docs.get', { type: 'invoice', id: doc.id });
        const lines = (full.items || full.lines || []).map(l => ({ ...l }));
        if (!lines.length) return;
        $('[data-items-wrap]', itemsCard).innerHTML = String(itemsEditor(lines, { ro: false, vatOn: vatOn(), rate }));
        wireItems(itemsCard, { rate, vatOn, onChange: x => { dirty = true; $('[data-totals]', host).innerHTML = String(totalsBox(x, rate, 'wo.' + (d.id || 'new'))); } })();
      } catch (_) { /* link still saved; items stay manual */ }
    };
    setCombo(form, 'quotation_id', { options: qtOpts, onPick: o => fillFromDoc('quotation', o.doc) });
    setCombo(form, 'invoice_id', { options: invOpts, onPick: o => fillFromDoc('invoice', o.doc) });
    form.addEventListener('click', e => { const u = e.target.closest('[data-unlink]'); if (u) { comboValue(form, u.dataset.unlink, '', ''); dirty = true; linkChips(); } });
    form.addEventListener('change', e => { if (['quotation_id', 'invoice_id'].includes(e.target.name)) linkChips(); });
    linkChips();
    const recalc = wireItems(itemsCard, { rate, vatOn, onChange: x => { dirty = true; $('[data-totals]', host).innerHTML = String(totalsBox(x, rate, 'wo.' + (d.id || 'new'))); } });
    $('[name=vat_enabled]', itemsCard).addEventListener('change', recalc);
  }
  const save = async button => {
    const v = readForm(form); const it = readItems(itemsCard);
    if (it.error) { showError(itemsCard, it.error); it.error.el?.focus(); return; }
    const payload = { ...v, customer_id: +v.customer_id || null, customer_name: customerNameOf(form), id: d.id, employee_id: +v.employee_id || null, quotation_id: +v.quotation_id || null, invoice_id: +v.invoice_id || null, due_date: v.due_date || null, vat_enabled: vatOn(), items: it.items };
    await busy(button, async () => {
      try { const id = await call('wo.save', payload); await appt.save(id); dirty = false; toast('success', t('common.saved')); ctx.refreshBadges(); ctx.go('/work-orders/' + id); }
      catch (e) { if (e.params?.field === 'items') showError(itemsCard, e); else showError(form, e); }
    });
  };
  host.addEventListener('click', async e => {
    const s = e.target.closest('[data-status]');
    if (s && !s.disabled) { try { await call('wo.setStatus', { id: d.id, status: s.dataset.status }); toast('success', t('common.saved')); ctx.refreshBadges(); ctx.go('/work-orders/' + d.id); } catch (err) { toast('error', errMsg(err)); } return; }
    const a = e.target.closest('[data-act]'); if (!a || a.closest('[data-side] .att')) return;
    const act = a.dataset.act;
    if (act === 'back') ctx.go('/work-orders');
    if (act === 'save') save(a);
    if (act === 'print') printDialog('work_order', { id: d.id });
    if (act === 'to-inv') { try { const r = await call('wo.toInvoice', { id: d.id }); toast('success', t('qt.invoice_created')); ctx.go('/invoices/' + (r.invoice_id || r)); } catch (err) { toast('error', errMsg(err)); } }
    if (act === 'receive') ctx.go(`/receipts/new?work_order_id=${d.id}&amount=${d.remaining}&back=${encodeURIComponent('/work-orders/' + d.id)}`);
    if (act === 'cancel') { const r = await confirmDialog({ title: t('wo.cancel_wo'), body: t('wo.cancel_confirm'), tone: 'danger', icon: 'alert', ok: t('common.yes_cancel'), reason: true }); if (r) { try { await call('wo.setStatus', { id: d.id, status: 'cancelled', note: r.reason }); ctx.refreshBadges(); ctx.go('/work-orders/' + d.id); } catch (err) { toast('error', errMsg(err)); } } }
  });
  return { isDirty: () => dirty, onSave: () => editable && save($('[data-act=save]', host)), onPrint: () => !isNew && printDialog('work_order', { id: d.id }), onNew: () => ctx.go('/work-orders/new') };
}
