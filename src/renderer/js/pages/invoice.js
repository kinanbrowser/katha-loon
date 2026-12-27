// Sales document editor: tax invoice (standard B2B / simplified B2C), credit note and debit note (linked to an invoice).
// Lines: product picker or free text, unit, size (m²), qty, price, line discount %, VAT category + ZATCA exemption reason,
// drag (or keyboard) to reorder. Document discount (amount or %), live totals box, save draft / post, ZATCA status, preview.
import { html, raw, el, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { productDrawer } from './products.js';
import { btn, chip, toneChip, field, input, textarea, select, moneyInput, dateInput, check, seg, wireForm, readForm, showError, confirmDialog, toast, busy, money, dateCell } from '../lib/ui.js';
import { comboField, setCombo } from '../lib/kit.js';
import { wireCustomerCombo } from '../lib/party.js';
import { fmtMoney, parseMoney, parseQty, fmtQty, divRound, todayISO } from '../lib/fmt.js';
import { sortable } from '../lib/dnd.js';
import { nf } from '../lib/numflow.js';
import { EXEMPT_CODES, CAT_CODES, VAT_CATS } from '../lib/vatcodes.js';
import { pageHead, journalCard, auditCard, printDialog } from './common.js';
import { appointmentSection } from '../lib/cal.js';

import { unitOptions, unitLabel } from '../lib/units.js';
const MEANS = ['10', '30', '42', '48', '1'];
const ZTONE = { local: 'neutral', pending: 'warning', reported: 'success', cleared: 'success', rejected: 'danger', warning: 'warning' };
export const zatcaChip = z => (z ? toneChip(ZTONE[z] || 'neutral', `ZATCA · ${t('zt.st_' + z)}`) : '');
const exLabel = c => (EXEMPT_CODES[c] ? `${c} — ${getLang() === 'en' ? EXEMPT_CODES[c][1] : EXEMPT_CODES[c][0]}` : c);

/** Client mirror of core/sales.computeDoc (display only; the server recomputes on save). */
export function computeDoc(lines, { doc_discount = 0, doc_discount_pct = 0 }, rate) {
  const out = lines.map(l => {
    const bq = l.unit === 'm2' && l.width_cm > 0 && l.height_cm > 0 ? divRound(l.width_cm * l.height_cm * l.qty, 10000) : l.qty;
    const gross = divRound(bq * (l.unit_price || 0), 1000); const ld = Math.min(gross, l.disc_pct ? divRound(gross * l.disc_pct, 10000) : 0);
    return { gross, ld, base: gross - ld, rate: l.vat_cat === 'S' ? rate : 0 };
  });
  const sumBase = out.reduce((a, l) => a + l.base, 0);
  const D = Math.min(sumBase, doc_discount_pct ? divRound(sumBase * doc_discount_pct, 10000) : doc_discount || 0);
  let given = 0; const rem = [];
  out.forEach((l, i) => { const ex = sumBase ? D * l.base : 0; const q = sumBase ? Math.floor(ex / sumBase) : 0; l.dd = q; given += q; rem.push([sumBase ? ex - q * sumBase : 0, i]); });
  rem.sort((a, b) => b[0] - a[0] || a[1] - b[1]); for (let k = 0; k < D - given; k++) out[rem[k % rem.length][1]].dd += 1;
  const r = { gross: 0, discount: 0, taxable: 0, vat: 0, byCat: {} };
  for (const l of out) { l.net = l.base - l.dd; l.vat = divRound(l.net * l.rate, 10000); r.gross += l.gross; r.discount += l.ld + l.dd; r.taxable += l.net; r.vat += l.vat; }
  r.total = r.taxable + r.vat; r.lines = out; return r;
}

export async function render(host, ctx) {
  const notes = ctx.path.startsWith('/notes'); const isNew = ctx.params[0] === 'new'; const rate = S.settings.vat_rate;
  let d;
  if (!isNew) d = await call('docs.get', { type: 'invoice', id: +ctx.params[0] });
  else {
    d = { kind: notes ? (ctx.query.kind === 'debit' ? 'debit' : 'credit') : 'invoice', inv_type: 'standard', date: ctx.query.date || todayISO(), due_date: ctx.query.date || null, status: 'draft', payment_means: '10', lines: [], restock: 1, customer_id: ctx.query.customer_id ? +ctx.query.customer_id : null };
    if (notes && ctx.query.ref) {
      const ref = await call('docs.get', { type: 'invoice', id: +ctx.query.ref });
      Object.assign(d, { ref_invoice_id: ref.id, ref_number: ref.number, ref_date: ref.date, inv_type: ref.inv_type, customer_id: ref.customer_id, customer_name: ref.customer_name, warehouse_id: ref.warehouse_id, payment_means: ref.payment_means });
      if (d.kind === 'credit') d.lines = ref.lines.map(l => ({ ref_line_id: l.id, product_id: l.product_id, description: l.description, unit: l.unit, width_cm: l.width_cm, height_cm: l.height_cm, qty: l.qty, unit_price: l.unit_price, disc_pct: l.disc_pct, vat_cat: l.vat_cat, exempt_code: l.exempt_code }));
    }
  }
  const editable = d.status === 'draft' && can('invoices', d.id ? 'edit' : 'create'); const ro = !editable;
  const st = { lines: (d.lines || []).map(l => ({ ...l })), dirty: false };
  if (!st.lines.length && editable) st.lines.push(blank());
  const [customers, warehouses] = await Promise.all([call('customers.list', {}).catch(() => []), call('warehouses.list', {}).catch(() => [])]);
  const title = d.kind === 'credit' ? t('doctypes.credit') : d.kind === 'debit' ? t('doctypes.debit') : d.inv_type === 'simplified' ? t('inv.simplified_title') : t('inv.standard_title');
  const listHref = notes ? '/notes' : '/invoices';

  const actions = () => html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}
    ${d.id && d.status === 'draft' && can('invoices', 'edit') ? btn(t('common.delete'), { kind: 'ghost', icon: 'trash', act: 'del' }) : ''}
    ${d.id && can('invoices', 'print') ? btn(t('pv2.preview'), { icon: 'printer', act: 'print' }) : ''}
    ${d.status === 'posted' && d.kind !== 'credit' && can('invoices', 'create') ? btn(t('inv.credit_note'), { icon: 'credit-note', act: 'credit' }) : ''}
    ${d.status === 'posted' && d.kind === 'invoice' && can('invoices', 'create') ? btn(t('inv.debit_note'), { icon: 'debit-note', act: 'debit' }) : ''}
    ${d.status === 'posted' && d.kind !== 'credit' && d.remaining > 0 && can('receipts', 'create') ? btn(t('cus.receive'), { icon: 'receipt-in', act: 'pay' }) : ''}
    ${editable ? btn(t('common.save_draft'), { icon: 'save', act: 'save' }) : ''}${editable && can('invoices', 'post') ? btn(t('common.save_post'), { kind: 'primary', icon: 'check', act: 'post' }) : ''}`;

  const links = () => html`${d.ref_invoice_id ? html`<a class="chip info" href="#/invoices/${d.ref_invoice_id}">${raw(ic('invoice', 'sm'))}${t('inv.ref_invoice')} ${d.ref_number}</a>` : ''}
    ${d.quotation_id ? html`<a class="chip accent" href="#/quotations/${d.quotation_id}">${raw(ic('quote', 'sm'))}${t('doctypes.quotation')} ${d.qt_number || ''}</a>` : ''}
    ${d.work_order_id ? html`<a class="chip accent" href="#/work-orders/${d.work_order_id}">${raw(ic('orders', 'sm'))}${t('doctypes.work_order')} ${d.wo_number || ''}</a>` : ''}`;

  const header = () => html`<form class="card" data-form novalidate autocomplete="off"><div class="card-h"><h3>${raw(ic(d.kind === 'invoice' ? 'invoice' : d.kind === 'credit' ? 'credit-note' : 'debit-note', 'sm'))}${t('inv.info')}</h3><div class="row">${links()}</div></div>
    <div class="card-b grid4">
      ${d.kind === 'invoice' ? field(t('inv.type'), seg('inv_type', [{ value: 'standard', label: t('inv.standard') }, { value: 'simplified', label: t('inv.simplified') }], d.inv_type, { lg: true, disabled: ro }), { cls: 'span2', hint: t(d.inv_type === 'simplified' ? 'inv.simplified_hint' : 'inv.standard_hint') }) : field(t('inv.ref_invoice'), html`<div class="ibox"><input value="${d.ref_number || ''} · ${d.ref_date || ''}" disabled dir="ltr"></div>`, { cls: 'span2' })}
      ${field(t('common.customer'), d.ref_invoice_id ? html`<div class="ibox"><input value="${d.customer_name || ''}" disabled></div><input type="hidden" name="customer_id" value="${d.customer_id || ''}">` : comboField('customer_id', d.customer_id || '', { options: customers.map(c => ({ value: c.id, label: c.name, sub: [c.code, c.phone, c.vat_no].filter(Boolean).join(' · ') })), placeholder: d.inv_type === 'simplified' ? t('inv.walk_in') : t('common.select'), disabled: ro }), { req: d.inv_type === 'standard', cls: 'span2' })}
      ${d.inv_type === 'simplified' && d.kind === 'invoice' ? html`${field(t('inv.buyer_name'), input('buyer_name', d.buyer_name || '', { disabled: ro, ph: t('common.optional') }), { hint: t('inv.buyer_hint') })}${field(t('inv.buyer_phone'), input('buyer_phone', d.buyer_phone ?? ((d.buyer || {}).phone || ''), { disabled: ro, ph: t('common.optional'), attrs: 'dir="ltr" inputmode="tel" maxlength="30"' }))}` : ''}
      ${field(t('common.date'), dateInput('date', d.date, { disabled: ro }), { req: true })}
      ${d.kind !== 'credit' ? field(t('common.due_date'), dateInput('due_date', d.due_date, { disabled: ro, min: d.date })) : ''}
      ${field(t('inv.supply_date'), dateInput('supply_date', d.supply_date, { disabled: ro }))}
      ${field(t('inv.payment_means'), select('payment_means', MEANS.map(m => ({ value: m, label: t('inv.pm_' + m) })), d.payment_means || '10', { disabled: ro }))}
      ${warehouses.length > 1 ? field(t('nav.warehouses'), select('warehouse_id', warehouses.map(w => ({ value: w.id, label: w.name })), d.warehouse_id || '', { empty: t('inv.default_wh'), disabled: ro })) : ''}
      ${d.kind !== 'invoice' ? field(t('inv.reason'), input('reason', d.reason || '', { disabled: ro, ph: t('inv.reason_ph') }), { req: true, cls: 'span2' }) : ''}
      ${d.kind === 'credit' ? html`<div class="field"><label>&nbsp;</label>${check('restock', d.restock !== 0, t('inv.restock'), { disabled: ro })}</div>` : ''}
    </div></form>`;

  const lineRow = (l, i) => {
    const vc = l.vat_cat || 'S'; const exOpts = (CAT_CODES[vc] || []).map(c => ({ value: c, label: exLabel(c) }));
    const r = computeDoc([l], {}, rate).lines[0];
    return html`<tr data-i="${i}" class="ln">
      <td class="gripc">${ro ? html`<span class="faint mono">${i + 1}</span>` : html`<button type="button" class="grip" aria-label="${t('inv.drag')} ${i + 1}" title="${t('inv.drag')}">${raw(ic('grip', 'sm'))}</button>`}</td>
      <td class="itm">${ro ? '' : comboField('p_' + i, l.product_id || '', { label: l.product_id ? l.description : '', placeholder: t('inv.pick_product'), clearable: true })}
        <input class="input" name="description" value="${l.description || ''}" placeholder="${t('inv.free_text')}" aria-label="${t('common.description')}"${ro ? raw(' disabled') : ''}></td>
      <td style="width:118px">${comboField('unit_' + i, l.unit || 'piece', { options: unitOptions(l.unit || 'piece'), disabled: ro, clearable: false })}</td>
      <td style="width:104px"><input class="input mono num" name="qty" value="${fmtQty(l.qty || 0)}" inputmode="decimal" dir="ltr"${ro ? raw(' disabled') : ''} aria-label="${t('common.qty')}">
        ${l.unit === 'm2' ? html`<div class="dims"><input class="input mono num" name="width_cm" value="${l.width_cm || ''}" placeholder="${t('common.width')}" inputmode="numeric" dir="ltr"${ro ? raw(' disabled') : ''}><span>×</span><input class="input mono num" name="height_cm" value="${l.height_cm || ''}" placeholder="${t('common.height')}" inputmode="numeric" dir="ltr"${ro ? raw(' disabled') : ''}></div>` : ''}</td>
      <td style="width:124px"><input class="input mono num" name="unit_price" value="${fmtMoney(l.unit_price || 0)}" inputmode="decimal" dir="ltr"${ro ? raw(' disabled') : ''} aria-label="${t('common.price')}"></td>
      <td style="width:78px"><input class="input mono num" name="disc" value="${l.disc_pct ? String(l.disc_pct / 100) : ''}" placeholder="0" inputmode="decimal" dir="ltr"${ro ? raw(' disabled') : ''} aria-label="${t('inv.disc_pct')}"></td>
      <td class="vatc">${comboField('vc_' + i, vc, { options: VAT_CATS.map(c => ({ value: c, label: `${c} · ${t('inv.vc_' + c)}` })), disabled: ro, clearable: false })}
        ${vc !== 'S' ? comboField('ex_' + i, l.exempt_code || '', { options: exOpts, placeholder: t('inv.exempt_reason'), disabled: ro, clearable: false }) : ''}</td>
      <td class="n mono" data-lnet>${fmtMoney(r.net)}</td><td class="n mono faint" data-lvat>${fmtMoney(r.vat)}</td>
      <td class="act">${ro ? '' : html`<button type="button" class="btn btn-icon btn-ghost btn-sm" data-rm title="${t('common.remove')}">${raw(ic('x', 'sm'))}</button>`}</td></tr>`;
  };
  const linesCard = () => html`<div class="card" data-lines-card><div class="card-h"><h3>${raw(ic('list', 'sm'))}${t('common.items')}</h3><span class="faint xs">${ro ? '' : t('inv.lines_hint')}</span></div>
    <div class="tbl-wrap lines-wrap" data-skip><table class="t lines inv-lines"><thead><tr><th></th><th>${t('inv.item')}</th><th>${t('common.unit')}</th><th class="n">${t('common.qty')}</th><th class="n">${t('common.price')}</th><th class="n">${t('inv.disc_pct')}</th><th>${t('inv.vat_cat')}</th><th class="n">${t('inv.net')}</th><th class="n" title="${t('common.vat')}">${t('inv.line_vat')}</th><th></th></tr></thead>
    <tbody data-lines>${st.lines.map(lineRow)}</tbody></table></div>
    ${ro ? '' : html`<div class="lines-adds"><button type="button" class="lines-add" data-add>${raw(ic('plus', 'sm'))}<span>${t('common.add_line')}</span></button>${can('products', 'create') && d.kind !== 'credit' ? html`<button type="button" class="lines-add" data-newitem>${raw(ic('product', 'sm'))}<span>${t('inv.new_item')}</span></button>` : ''}</div>`}
    <div class="row" style="align-items:flex-start;border-top:1px solid var(--border)"><div class="grow stack" style="padding:var(--s4) var(--s5)" data-foot>
      <div class="grid2">${field(t('inv.doc_discount'), moneyInput('doc_discount', d.doc_discount_pct ? null : d.doc_discount || null, { disabled: ro }))}${field(t('inv.doc_discount_pct'), html`<div class="ibox"><input name="doc_pct" class="mono num" dir="ltr" inputmode="decimal" value="${d.doc_discount_pct ? d.doc_discount_pct / 100 : ''}" placeholder="0"${ro ? raw(' disabled') : ''}><span class="adorn">%</span></div>`)}</div>
      ${field(t('common.notes'), textarea('notes', d.notes || '', { disabled: ro, rows: 2 }))}</div><div data-totals></div></div></div>`;

  const totalsHtml = x => html`<div class="totals2"><div class="r"><span class="muted">${t('inv.gross')}</span><b class="mono">${raw(nf(x.gross, `inv.${d.id || 'new'}.gross`))}</b></div>
    ${x.discount ? html`<div class="r"><span class="muted">${t('inv.discount')}</span><b class="mono">−${raw(nf(x.discount, `inv.${d.id || 'new'}.discount`))}</b></div>` : ''}
    <div class="r"><span class="muted">${t('inv.taxable')}</span><b class="mono">${raw(nf(x.taxable, `inv.${d.id || 'new'}.taxable`))}</b></div><div class="r"><span class="muted">${t('common.vat')} (${rate / 100}%)</span><b class="mono">${raw(nf(x.vat, `inv.${d.id || 'new'}.vat`))}</b></div>
    <div class="r g"><span>${t('common.grand_total')}</span><span class="mono">${raw(nf(x.total, `inv.${d.id || 'new'}.total`))} <span class="cur">${t('app.currency')}</span></span></div>
    ${d.status === 'posted' && d.kind !== 'credit' ? html`<div class="r"><span class="muted">${t('common.paid')}</span><b class="mono">${fmtMoney((d.paid || 0) + (d.credited || 0))}</b></div><div class="r"><span>${t('common.remaining')}</span><b class="mono">${fmtMoney(d.remaining || 0)}</b></div>` : ''}</div>`;

  const sideHtml = () => {
    const z = d.zatca; const msgs = z && z.response ? [].concat(z.response.validationResults?.errorMessages || [], z.response.validationResults?.warningMessages || []) : [];
    return html`${d.id ? html`<div class="card box-card"><div class="sec-t">${raw(ic('zatca', 'sm'))}${t('zt.title')}</div>
      ${z ? html`<div class="kvs"><div><span class="muted">${t('common.status')}</span><b>${zatcaChip(z.status)}</b></div><div><span class="muted">UUID</span><b class="mono xs ellipsis" dir="ltr" title="${z.uuid}">${z.uuid}</b></div><div><span class="muted">ICV</span><b class="mono">${z.icv}</b></div><div><span class="muted">${t('zt.hash')}</span><b class="mono xs ellipsis" dir="ltr" title="${z.hash}">${z.hash}</b></div></div>
        ${msgs.length ? html`<ul class="xs zmsgs">${msgs.slice(0, 5).map(m => html`<li><b class="mono">${m.code || ''}</b> ${m.message || ''}</li>`)}</ul>` : ''}`
      : html`<span class="hint">${t(d.status === 'draft' ? 'zt.after_post' : 'zt.none')}</span>`}</div>` : ''}
    ${(d.payments || []).length ? html`<div class="card box-card"><div class="sec-t">${raw(ic('receipt-in', 'sm'))}${t('inv.payments')}</div>${d.payments.map(p => html`<a class="bal" href="#/receipts/${p.id}"><span class="mono">${p.number}</span><span class="faint">${p.date}</span><b class="mono">${fmtMoney(p.amount)}</b></a>`)}</div>` : ''}
    ${(d.notes_list || []).length ? html`<div class="card box-card"><div class="sec-t">${raw(ic('credit-note', 'sm'))}${t('nav.notes')}</div>${d.notes_list.map(n => html`<a class="bal" href="#/notes/${n.id}"><span class="mono">${n.number || t('status.draft')}</span><span>${t('doctypes.' + n.kind)}</span><b class="mono">${fmtMoney(n.total)}</b></a>`)}</div>` : ''}
    ${journalCard(d.journal)}${auditCard(d.audit)}`;
  };

  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t(notes ? 'nav.notes' : 'nav.invoices'), href: listHref }, { label: d.number || t('common.new') }], title, no: d.number || '', status: html`${chip(d.status)}${d.zatca ? zatcaChip(d.zatca.status) : ''}${d.pay_status ? html` ${chip(d.pay_status, t('inv.pay_' + d.pay_status))}` : ''}`, actions: actions() })}
    <div class="col" style="gap:var(--s4)">${header()}${linesCard()}${d.id ? html`<div class="grid3 side-row" data-side>${sideHtml()}</div>` : ''}</div>`);

  const appt = appointmentSection({ entityType: 'invoice', entityId: d.id || null, kinds: ['payment', 'delivery', 'followup', 'general'], editable: can('invoices', 'edit') || editable });
  host.querySelector('.col').append(appt.el);
  let form = $('[data-form]', host); const card = $('[data-lines-card]', host), tbody = $('[data-lines]', host);
  const docDisc = () => { const pct = parseFloat(($('[name=doc_pct]', card)?.value || '').replace(',', '.')); const amt = parseMoney($('[name=doc_discount]', card)?.value || ''); return { doc_discount_pct: pct > 0 ? Math.round(pct * 100) : 0, doc_discount: pct > 0 ? 0 : (Number.isFinite(amt) && amt > 0 ? amt : 0) }; };
  const recalc = () => { const x = computeDoc(st.lines, docDisc(), rate); $('[data-totals]', card).innerHTML = String(totalsHtml(d.status === 'draft' ? x : { gross: d.gross ?? x.gross, discount: d.discount ?? x.discount, taxable: d.taxable ?? x.taxable, vat: d.vat ?? x.vat, total: d.total ?? x.total }));
    x.lines.forEach((r, i) => { const tr = tbody.children[i]; if (tr) { $('[data-lnet]', tr).textContent = fmtMoney(r.net); $('[data-lvat]', tr).textContent = fmtMoney(r.vat); } }); };
  const wireCombos = () => {
    if (ro) return;
    st.lines.forEach((l, i) => setCombo(tbody, 'p_' + i, { loader: async q => (await call('products.list', { q })).slice(0, 40).map(p => ({ value: p.id, label: getLang() === 'en' && p.name_en ? p.name_en : p.name_ar, sub: [p.sku, p.barcode].filter(Boolean).join(' · '), meta: p.sale_price != null ? fmtMoney(p.sale_price) : '', p })),
      onPick: o => { Object.assign(st.lines[i], { product_id: o.value ? +o.value : null, description: o.label, unit: o.p.unit, unit_price: o.p.sale_price || 0, vat_cat: o.p.vat_cat || 'S', exempt_code: o.p.exempt_code || null }); drawLines(); dirty(); } }));
  };
  const drawLines = () => { tbody.innerHTML = String(html`${st.lines.map(lineRow)}`); wireCombos(); recalc(); };
  const dirty = () => { st.dirty = true; };
  const readRow = tr => { const i = +tr.dataset.i; const l = st.lines[i]; const g = n => tr.querySelector(`[name="${n}"]`); if (!l) return;
    l.description = g('description').value; const q = parseQty(g('qty').value); l.qty = Number.isFinite(q) ? q : l.qty; const p = parseMoney(g('unit_price').value); l.unit_price = Number.isFinite(p) ? p : l.unit_price;
    const dp = parseFloat((g('disc').value || '').replace(',', '.')); l.disc_pct = dp > 0 ? Math.min(10000, Math.round(dp * 100)) : 0;
    if (g('width_cm')) { l.width_cm = parseInt(g('width_cm').value, 10) || null; l.height_cm = parseInt(g('height_cm').value, 10) || null; } };
  if (!ro) {
    const wireHeader = () => { if (!d.ref_invoice_id) wireCustomerCombo(form, customers, { onChange: () => dirty() }); wireForm(form, name => { dirty(); if (name === 'inv_type') { const v = readForm(form); Object.assign(d, { inv_type: v.inv_type, customer_id: +v.customer_id || null, date: v.date, due_date: v.due_date || null, supply_date: v.supply_date || null, payment_means: v.payment_means }); const nf = el(String(header())); form.replaceWith(nf); form = nf; wireHeader(); } }); };
    wireHeader();
    tbody.addEventListener('input', e => { const tr = e.target.closest('tr[data-i]'); if (tr && e.target.name) { readRow(tr); recalc(); dirty(); } });
    tbody.addEventListener('change', e => { const n = e.target.name || ''; const tr = e.target.closest('tr[data-i]'); if (!tr) return; const l = st.lines[+tr.dataset.i];
      if (n.startsWith('unit_')) { readRow(tr); l.unit = e.target.value || 'piece'; drawLines(); dirty(); }
      else if (n.startsWith('vc_')) { readRow(tr); l.vat_cat = e.target.value || 'S'; l.exempt_code = (CAT_CODES[l.vat_cat] || [])[0] || null; if (l.vat_cat === 'S') l.exempt_code = null; drawLines(); dirty(); }
      else if (n.startsWith('ex_')) { l.exempt_code = e.target.value || null; dirty(); }
      else if (n.startsWith('p_') && !e.target.value) { l.product_id = null; dirty(); } });
    card.addEventListener('input', e => { if (e.target.name === 'doc_discount' || e.target.name === 'doc_pct') { recalc(); dirty(); } });
    card.addEventListener('click', async e => {
      if (e.target.closest('[data-newitem]')) {
        // add an item without leaving the invoice: the item form opens in a drawer, the saved item lands on a new line
        const cats = await call('pcat.list', {}).catch(() => []);
        productDrawer(null, cats, async id => { const p = await call('products.get', { id }); $$('tr[data-i]', tbody).forEach(readRow);
          const empty = st.lines.findIndex(l => !l.product_id && !l.description); const l = { ...blank(), product_id: p.id, description: getLang() === 'en' && p.name_en ? p.name_en : p.name_ar, unit: p.unit, unit_price: p.sale_price || 0, vat_cat: p.vat_cat || 'S', exempt_code: p.exempt_code || null };
          if (empty >= 0) st.lines[empty] = l; else st.lines.push(l); drawLines(); dirty(); });
        return;
      }
      if (e.target.closest('[data-add]')) { $$('tr[data-i]', tbody).forEach(readRow); st.lines.push(blank()); drawLines(); dirty(); $(`tr[data-i="${st.lines.length - 1}"] [name=description]`, tbody)?.focus(); }
      const rm = e.target.closest('[data-rm]'); if (rm) { $$('tr[data-i]', tbody).forEach(readRow); st.lines.splice(+rm.closest('tr').dataset.i, 1); if (!st.lines.length) st.lines.push(blank()); drawLines(); dirty(); }
    });
    sortable([tbody], { item: 'tr', handle: '.grip', label: tr => `${t('inv.line')} ${+tr.dataset.i + 1}`,
      onDrop: ({ order }) => { $$('tr[data-i]', tbody).forEach(readRow); st.lines = order.map(tr => st.lines[+tr.dataset.i]); drawLines(); dirty(); } });
  }
  wireCombos(); recalc();

  const payload = () => {
    $$('tr[data-i]', tbody).forEach(readRow);
    const v = readForm(form);
    return { id: d.id, kind: d.kind, inv_type: d.kind === 'invoice' ? v.inv_type || d.inv_type : d.inv_type, customer_id: +v.customer_id || null, buyer_name: v.buyer_name || '', buyer_phone: v.buyer_phone || '', date: v.date, due_date: v.due_date || null, supply_date: v.supply_date || null,
      payment_means: v.payment_means || '10', warehouse_id: +v.warehouse_id || null, ref_invoice_id: d.ref_invoice_id || null, reason: v.reason || '', restock: d.kind === 'credit' ? !!v.restock : undefined,
      quotation_id: d.quotation_id || null, work_order_id: d.work_order_id || null, notes: $('[name=notes]', card).value, memo: d.memo || '', ...docDisc(),
      lines: st.lines.filter(l => l.description || l.product_id).map(l => ({ product_id: l.product_id || null, ref_line_id: l.ref_line_id || null, description: l.description, unit: l.unit || 'piece', width_cm: l.width_cm || null, height_cm: l.height_cm || null, qty: l.qty, unit_price: l.unit_price || 0, disc_pct: l.disc_pct || 0, vat_cat: l.vat_cat || 'S', exempt_code: l.vat_cat && l.vat_cat !== 'S' ? l.exempt_code : null })) };
  };
  const save = async (post, b) => {
    const data = payload();
    if (!data.lines.length) return toast('error', t('inv.no_lines'));
    await busy(b, async () => {
      try {
        if (post && !(await confirmDialog({ title: t('inv.post_title'), body: t('inv.post_body'), icon: 'zatca', ok: t('common.save_post') }))) return;
        const r = await call(post ? 'docs.saveAndPost' : 'docs.save', { type: 'invoice', data });
        const id = typeof r === 'object' && r ? r.id || r.doc_id || d.id : r;
        await appt.save(id || d.id);
        st.dirty = false; toast('success', t(post ? 'inv.posted' : 'common.saved')); ctx.go(listHref + '/' + (id || d.id));
      } catch (e) { const f = e.params && e.params.field; showError(f && ['lines', 'description', 'qty', 'unit_price', 'exempt_code', 'product_id', 'line_discount'].includes(f) ? card : form, e); }
    });
  };
  host.addEventListener('click', async e => {
    const a = e.target.closest('.page-h [data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'back') ctx.go(listHref);
    if (act === 'save') save(false, a);
    if (act === 'post') save(true, a);
    if (act === 'print') printDialog('invoice', { id: d.id, thermal: d.inv_type === 'simplified', title: `${title} ${d.number || ''}` });
    if (act === 'credit' || act === 'debit') ctx.go(`/notes/new?kind=${act}&ref=${d.id}`);
    if (act === 'pay') ctx.go(`/receipts/new?customer_id=${d.customer_id}&invoice_id=${d.id}&amount=${d.remaining}&back=${encodeURIComponent('/invoices/' + d.id)}`);
    if (act === 'del' && await confirmDialog({ title: t('common.delete'), body: t('confirm.delete_body'), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('docs.delete', { type: 'invoice', id: d.id }); ctx.go(listHref); } catch (err) { toast('error', errMsg(err)); } }
  });
  return { isDirty: () => st.dirty, onSave: () => editable && save(false, $('[data-act=save]', host)), onPrint: () => d.id && printDialog('invoice', { id: d.id, thermal: d.inv_type === 'simplified' }), onNew: () => ctx.go(listHref + '/new') };
}
function blank() { return { description: '', unit: 'piece', qty: 1000, unit_price: 0, disc_pct: 0, vat_cat: 'S', exempt_code: null }; }
