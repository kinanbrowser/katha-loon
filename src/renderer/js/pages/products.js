// Inventory: products & services (list, drawer, stock card), warehouses, stock moves (+ opening / adjustment / transfer documents).
import { html, raw, el, $, $$, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, S } from '../lib/state.js';
import { btn, chip, toneChip, field, input, textarea, select, moneyInput, dateInput, seg, check, table, skeletonRows, emptyState, money, toast, sumbar, dateCell, overlay, busy, showError, readForm, wireForm } from '../lib/ui.js';
import { fmtMoney, fmtQty, parseQty, parseMoney, todayISO } from '../lib/fmt.js';
import { comboField, setCombo } from '../lib/kit.js';
import { EXEMPT_CODES, CAT_CODES, VAT_CATS } from '../lib/vatcodes.js';
import { pageHead, formDrawer, periodBar, readPeriod, defaultFrom, printDialog } from './common.js';

import { unitOptions, unitLabel } from '../lib/units.js';
const pname = p => (getLang() === 'en' && p.name_en ? p.name_en : p.name_ar);

const catLabel = c => (getLang() === 'en' ? c.path_en || c.name_en || c.name_ar : c.path_ar || c.name_ar);
/** One row of the extra-units table: 1 <unit> = <factor> <base unit>, own barcode and sale price. */
const unitRow = (u = {}, base) => html`<tr data-urow><td>${select('u.unit', unitOptions(u.unit), u.unit || '', { empty: '' })}</td>
  <td><div class="ibox"><input name="u.factor" data-type="qty" inputmode="decimal" dir="ltr" value="${u.factor ? fmtQty(u.factor) : ''}" placeholder="0"><span class="adorn" data-base>${unitLabel(base)}</span></div></td>
  <td><div class="ibox"><input name="u.barcode" dir="ltr" value="${u.barcode || ''}"></div></td><td>${moneyInput('u.sale_price', u.sale_price ?? null)}</td>
  <td class="c">${btn('', { icon: 'trash', kind: 'ghost', size: 'sm', act: 'urow-del', attrs: `aria-label="${t('common.delete')}"` })}</td></tr>`;

export function productDrawer(p, cats, onSaved) {
  p = p || { type: 'product', unit: 'piece', vat_cat: 'S' };
  const isNew = !p.id;
  const exOpts = c => (CAT_CODES[c] || []).map(k => ({ value: k, label: `${k} — ${getLang() === 'en' ? EXEMPT_CODES[k][1] : EXEMPT_CODES[k][0]}` }));
  const o = formDrawer({ title: p.id ? t('prd.edit') : t('prd.new'), icon: 'product', size: 'lg', body: html`
    ${field(t('prd.type'), seg('type', [{ value: 'product', label: t('prd.t_product') }, { value: 'service', label: t('prd.t_service') }], p.type, { lg: true }))}
    <div class="grid2">${field(t('cus.name_ar'), input('name_ar', p.name_ar), { req: true })}${field(t('cus.name_en'), input('name_en', p.name_en, { attrs: 'dir="ltr"' }))}
    ${field(t('prd.sku'), input('sku', p.sku, { attrs: 'dir="ltr"', ph: t('prd.auto') }))}${field(t('prd.barcode'), html`<div class="ibox"><span class="adorn">${raw(ic('barcode', 'sm'))}</span><input name="barcode" value="${p.barcode || ''}" dir="ltr"></div>`)}
    ${field(t('prd.base_unit'), select('unit', unitOptions(p.unit), p.unit, { disabled: !!(p.id && p.total_qty) }), { hint: t('prd.base_unit_hint') })}${field(t('common.category'), select('category_id', cats.map(c => ({ value: c.id, label: catLabel(c) })), p.category_id || '', { empty: '' }))}
    ${field(t('prd.sale_price'), moneyInput('sale_price', p.sale_price ?? null))}${S.user && S.user.hide_cost ? '' : field(t('prd.cost'), moneyInput('cost', p.cost ?? null))}
    ${field(t('inv.vat_cat'), select('vat_cat', VAT_CATS.map(c => ({ value: c, label: `${c} · ${t('inv.vc_' + c)}` })), p.vat_cat || 'S'))}<div data-ex>${p.vat_cat && p.vat_cat !== 'S' ? field(t('inv.exempt_reason'), select('exempt_code', exOpts(p.vat_cat), p.exempt_code || '')) : ''}</div>
    ${field(t('prd.min_stock'), input('min_stock', p.min_stock ? fmtQty(p.min_stock) : '', { attrs: 'dir="ltr" inputmode="decimal" data-type="qty"', ph: '0' }), { hint: t('prd.min_hint') })}</div>
    <section class="prd-sec"><div class="prd-sh"><h4>${t('prd.units_title')}</h4>${btn(t('prd.add_unit'), { icon: 'plus', kind: 'ghost', size: 'sm', act: 'urow-add' })}</div><p class="hint">${t('prd.units_hint')}</p>
      <div class="tbl-wrap"><table class="t prd-units"><thead><tr><th>${t('common.unit')}</th><th>${t('prd.factor')}</th><th>${t('prd.barcode')}</th><th>${t('prd.sale_price')}</th><th></th></tr></thead><tbody data-units>${(p.units || []).map(u => unitRow(u, p.unit))}</tbody></table></div></section>
    ${isNew ? html`<section class="prd-sec" data-opening><div class="prd-sh"><h4>${t('prd.opening_title')}</h4></div><p class="hint">${t('prd.opening_hint')}</p><div data-op></div></section>` : ''}
    ${field(t('common.notes'), textarea('notes', p.notes))}`,
    onSubmit: async (v, f) => {
      const frm = f || form;
      const units = [...frm.querySelectorAll('[data-urow]')].map(tr => ({ unit: tr.querySelector('[name="u.unit"]').value, factor: parseQty(tr.querySelector('[name="u.factor"]').value), barcode: tr.querySelector('[name="u.barcode"]').value.trim(), sale_price: parseMoney(tr.querySelector('[name="u.sale_price"]').value) }))
        .filter(u => u.unit || u.factor);
      const opening = isNew && v.type === 'product' ? [...frm.querySelectorAll('[data-orow]')].map(tr => ({ warehouse_id: Number(tr.dataset.orow), qty: parseQty(tr.querySelector('[name="o.qty"]').value) || 0, unit_cost: parseMoney(tr.querySelector('[name="o.cost"]').value) ?? v.cost ?? 0 })).filter(o => o.qty > 0) : undefined;
      for (const k of Object.keys(v)) if (/^[uo]\./.test(k)) delete v[k];
      const id = await call('products.save', { ...v, id: p.id, min_stock: v.min_stock || 0, exempt_code: v.vat_cat === 'S' ? null : v.exempt_code || null, units: v.type === 'product' || units.length ? units.map(u => ({ ...u, sale_price: u.sale_price ?? null })) : [], opening, opening_date: opening && opening.length ? v.opening_date : undefined });
      toast('success', t('common.saved')); onSaved(id);
    } });
  const form = o.el ? o.el.querySelector('form') : document.querySelector('.drawer form');
  if (form) {
    form.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (!a) return;
      if (a.dataset.act === 'urow-add') { e.preventDefault(); form.querySelector('[data-units]').insertAdjacentHTML('beforeend', String(unitRow({}, form.querySelector('[name=unit]').value))); }
      if (a.dataset.act === 'urow-del') { e.preventDefault(); a.closest('tr').remove(); } });
    form.addEventListener('change', e => {
      if (e.target.name === 'unit') for (const s of form.querySelectorAll('[data-base]')) s.textContent = unitLabel(e.target.value);
      if (e.target.name === 'type') { const op = form.querySelector('[data-opening]'); if (op) op.hidden = e.target.value !== 'product'; } });
    const op = form.querySelector('[data-op]');
    if (op) call('warehouses.list', {}).then(whs => {
      op.innerHTML = String(html`<div class="grid2">${field(t('prd.opening_date'), dateInput('opening_date', todayISO()))}</div><div class="tbl-wrap"><table class="t"><thead><tr><th>${t('nav.warehouses')}</th><th class="n">${t('common.qty')}</th>${S.user && S.user.hide_cost ? '' : html`<th class="n">${t('prd.unit_cost')}</th>`}</tr></thead><tbody>
        ${whs.map(w => html`<tr data-orow="${w.id}"><td>${w.name}</td><td><div class="ibox"><input name="o.qty" data-type="qty" inputmode="decimal" dir="ltr" placeholder="0"></div></td>${S.user && S.user.hide_cost ? '' : html`<td>${moneyInput('o.cost', null, { ph: t('prd.cost_default') })}</td>`}</tr>`)}</tbody></table></div>`);
      }).catch(() => {});
  }
  form && form.addEventListener('change', e => { if (e.target.name === 'vat_cat') { const c = e.target.value; const box = form.querySelector('[data-ex]'); box.innerHTML = c && c !== 'S' ? String(field(t('inv.exempt_reason'), select('exempt_code', exOpts(c), (CAT_CODES[c] || [])[0]))) : ''; } });
  return o;
}

async function stockCardDialog(p) {
  const body = el(html`<div class="stack"><div class="toolbar" style="padding:0;border:0">${periodBar(defaultFrom(), todayISO())}</div><div data-c>${skeletonRows(5, 6)}</div></div>`);
  const per = { from: defaultFrom(), to: todayISO() };
  const draw = async () => {
    const r = await call('stock.card', { product_id: p.id, ...per });
    $('[data-c]', body).innerHTML = String(html`<div class="tbl-wrap"><table class="t"><thead><tr><th>${t('common.date')}</th><th>${t('common.reference')}</th><th>${t('nav.warehouses')}</th><th class="n">${t('prd.in')}</th><th class="n">${t('prd.out')}</th><th class="n">${t('prd.bal_qty')}</th><th class="n">${t('prd.bal_value')}</th></tr></thead><tbody>
      <tr class="sub"><td colspan="5"><b>${t('cus.opening')}</b></td><td class="n mono">${fmtQty(r.opening.qty)}</td><td class="n mono">${fmtMoney(r.opening.value)}</td></tr>
      ${r.rows.map(m => html`<tr><td>${dateCell(m.date)}</td><td class="mono">${m.number || t('doctypes.' + m.doc_type)}</td><td>${m.warehouse_name}</td><td class="n mono">${m.qty > 0 ? fmtQty(m.qty) : ''}</td><td class="n mono">${m.qty < 0 ? fmtQty(-m.qty) : ''}</td><td class="n mono">${fmtQty(m.bal_qty)}</td><td class="n mono">${fmtMoney(m.bal_value)}</td></tr>`)}</tbody></table></div>`);
  };
  body.addEventListener('change', e => { if (readPeriod(e.target, per)) draw().catch(err => toast('error', errMsg(err))); });
  overlay({ title: `${t('prd.stock_card')} · ${pname(p)}`, icon: 'stock-move', body, size: 'xl' });
  await draw().catch(err => toast('error', errMsg(err)));
}

export async function render(host, ctx) {
  const f = { q: '', type: '', low: false, warehouse_id: '' };
  const [cats, whs] = await Promise.all([call('pcat.list', {}).catch(() => []), call('warehouses.list', {}).catch(() => [])]);
  host.innerHTML = String(html`${pageHead({ title: t('nav.products'), actions: can('products', 'create') ? btn(t('prd.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card"><div class="toolbar wrap"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('prd.search')}"></div>
    ${select('type', ['product', 'service'].map(v => ({ value: v, label: t('prd.t_' + v) })), '', { empty: t('common.all') + ' — ' + t('prd.type') })}
    ${whs.length > 1 ? select('warehouse_id', whs.map(w => ({ value: w.id, label: w.name })), '', { empty: t('common.all') + ' — ' + t('nav.warehouses') }) : ''}${check('low', false, t('prd.low_only'))}</div>
  <div data-rows>${skeletonRows(8, 7)}</div><div data-sum></div></div>`);
  let rows = [];
  const load = async () => {
    rows = await call('products.list', Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== false)));
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('prd.sku'), render: r => html`<span class="mono faint">${r.sku || '—'}</span>` },
      { label: t('common.name'), render: r => html`<b class="b">${pname(r)}</b>${r.barcode ? html`<div class="faint xs mono">${raw(ic('barcode', 'sm'))} ${r.barcode}</div>` : ''}` },
      { label: t('prd.type'), render: r => toneChip(r.type === 'service' ? 'info' : 'neutral', t('prd.t_' + r.type)) },
      { label: t('inv.vat_cat'), render: r => html`<span class="mono">${r.vat_cat}</span>` },
      { label: t('prd.sale_price'), n: 1, render: r => money(r.sale_price || 0) },
      { label: t('prd.stock'), n: 1, render: r => (r.type === 'product' ? html`<span class="mono ${r.low ? 'late-chip' : ''}">${fmtQty(r.stock_qty)}</span> <span class="faint xs">${unitLabel(r.unit)}</span>${r.low ? html` ${toneChip('danger', t('prd.low'))}` : ''}` : html`<span class="faint">—</span>`) },
      { label: t('prd.avg_cost'), n: 1, render: r => (r.avg_cost != null && r.type === 'product' ? money(r.avg_cost, { cur: false }) : html`<span class="faint">—</span>`) },
      { label: t('prd.value'), n: 1, render: r => (r.type === 'product' && r.stock_value != null ? money(r.stock_value) : html`<span class="faint">—</span>`) },
      { label: '', render: r => (r.type === 'product' && can('stock', 'view') ? html`<button class="btn btn-icon btn-ghost btn-sm" data-card="${r.id}" title="${t('prd.stock_card')}">${raw(ic('stock-move', 'sm'))}</button>` : '') },
    ], rows, { rowAttrs: r => `class="click ${r.low ? 'late' : ''}" data-id="${r.id}" tabindex="0"`, empty: emptyState('product', t('common.no_results'), t('common.empty_hint')) }));
    const prods = rows.filter(r => r.type === 'product');
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('prd.low_count'), html`<span class="mono">${prods.filter(r => r.low).length}</span>`], [t('prd.value'), money(prods.reduce((a, r) => a + (r.stock_value || 0), 0)), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; reload(); } });
  host.addEventListener('change', e => { const n = e.target.name; if (n === 'low') f.low = e.target.checked; else if (n in f) f[n] = e.target.value; else return; reload(); });
  const open = async id => { const p = id ? await call('products.get', { id }) : null; if (p ? can('products', 'edit') : can('products', 'create')) productDrawer(p, cats, () => load()); };
  host.addEventListener('click', e => { const c = e.target.closest('[data-card]'); if (c) { e.stopPropagation(); return stockCardDialog(rows.find(r => r.id === +c.dataset.card)); } const r = e.target.closest('[data-id]'); if (r) return open(+r.dataset.id).catch(err => toast('error', errMsg(err))); if (e.target.closest('[data-act=new]')) open(null); });
  await load();
  if (ctx.query.new) open(null);
  return { onNew: () => can('products', 'create') && open(null) };
}
