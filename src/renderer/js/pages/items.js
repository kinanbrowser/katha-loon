// Line items editor shared by work orders and quotations (VAT rounded per line, same as core).
import { comboField } from '../lib/kit.js';
import { html, raw, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { S } from '../lib/state.js';
import { fmtMoney, fmtQty, parseMoney, parseQty, lineCalc } from '../lib/fmt.js';
import { nf } from '../lib/numflow.js';

import { unitOptions, unitLabel } from '../lib/units.js';
const WO_UNITS = ['piece', 'm2', 'meter', 'set', 'sheet', 'hour']; // built-ins offered on quotations/work orders (+ the shop's own units)
export function itemsEditor(items, { ro, vatOn, rate }) {
  if (ro) {
    return html`<div class="tbl-wrap"><table class="t"><thead><tr><th>#</th><th>${t('common.description')}</th><th>${t('common.unit')}</th><th>${t('common.size')}</th><th class="n">${t('common.qty')}</th><th class="n">${t('common.price')}</th><th class="n">${t('common.subtotal')}</th><th class="n">${t('common.vat')}</th><th class="n">${t('common.line_total')}</th></tr></thead><tbody>${items.map((it, i) => html`<tr><td class="faint mono">${i + 1}</td><td class="wrap-cell">${it.description}</td><td>${unitLabel(it.unit)}</td><td class="mono">${it.width_cm && it.height_cm ? `${it.width_cm}×${it.height_cm}` : '—'}</td><td class="n mono">${fmtQty(it.qty)}${it.billable_qty !== it.qty ? html`<div class="faint xs">${fmtQty(it.billable_qty)} ${t('units.m2')}</div>` : ''}</td><td class="n mono">${fmtMoney(it.unit_price)}</td><td class="n mono">${fmtMoney(it.line_net)}</td><td class="n mono">${fmtMoney(it.line_vat)}</td><td class="n mono b">${fmtMoney(it.line_total)}</td></tr>`)}</tbody></table></div>`;
  }
  const rows = items.length ? items : [{ description: '', unit: 'piece', qty: 1000, unit_price: 0 }];
  const row = (it, i) => {
    const c = lineCalc({ ...it, width_cm: +it.width_cm || 0, height_cm: +it.height_cm || 0 }, rate, vatOn);
    const dis = ro ? ' disabled' : '';
    return `<tr data-i="${i}"><td class="faint mono" style="width:28px">${i + 1}</td>
      <td style="min-width:220px"><input class="input" name="description" value="${esc(it.description || '')}"${dis} aria-label="${esc(t('common.description'))}"></td>
      <td style="width:110px">${comboField('unit', it.unit, { options: unitOptions(it.unit, WO_UNITS), disabled: ro, clearable: false })}</td>
      <td class="n" style="width:86px"><input class="input mono" name="width_cm" value="${it.width_cm || ''}" inputmode="numeric" dir="ltr" placeholder="—"${dis}${it.unit === 'm2' ? '' : ' disabled'} aria-label="${esc(t('common.width'))}"></td>
      <td class="n" style="width:86px"><input class="input mono" name="height_cm" value="${it.height_cm || ''}" inputmode="numeric" dir="ltr" placeholder="—"${dis}${it.unit === 'm2' ? '' : ' disabled'} aria-label="${esc(t('common.height'))}"></td>
      <td class="n" style="width:96px"><input class="input mono" name="qty" value="${fmtQty(it.qty)}" inputmode="decimal" dir="ltr"${dis} aria-label="${esc(t('common.qty'))}"></td>
      <td class="n" style="width:132px"><input class="input mono" name="unit_price" value="${fmtMoney(it.unit_price || 0)}" inputmode="decimal" dir="ltr"${dis} aria-label="${esc(t('common.price'))}"></td>
      <td class="n mono" style="width:110px" data-lt>${fmtMoney(c.line_net)}${c.billable_qty !== it.qty ? `<div class="faint xs">${fmtQty(c.billable_qty)} ${esc(t('units.m2'))}</div>` : ''}</td>
      <td style="width:44px">${ro ? '' : `<button type="button" class="btn btn-ghost btn-sm btn-icon del" data-del title="${esc(t('common.remove'))}" style="border:0">${ic('trash', 'sm')}</button>`}</td></tr>`;
  };
  return html`<div class="tbl-wrap"><table class="t items-tbl"><thead><tr><th>#</th><th>${t('common.description')}</th><th>${t('common.unit')}</th><th class="n">${t('common.width')}</th><th class="n">${t('common.height')}</th><th class="n">${t('common.qty')}</th><th class="n">${t('common.price')}</th><th class="n">${t('common.subtotal')}</th><th></th></tr></thead><tbody data-items>${raw(rows.map(row).join(''))}</tbody></table></div>
  ${ro ? '' : html`<div style="padding:var(--s25) var(--s4);border-top:1px solid var(--border)"><button type="button" class="lines-add" style="margin:0" data-add-line>${raw(ic('plus', 'sm'))}<span>${t('common.add_line')}</span></button></div>`}`;
}
/** Read items from the editor; returns {items, error}. */
export function readItems(root) {
  const items = []; let error = null;
  for (const tr of $$('tbody[data-items] tr', root)) {
    const g = n => $(`[name=${n}]`, tr).value;
    const qty = parseQty(g('qty')); const price = parseMoney(g('unit_price'));
    const it = { description: g('description').trim(), unit: g('unit'), width_cm: parseInt(g('width_cm'), 10) || null, height_cm: parseInt(g('height_cm'), 10) || null, qty, unit_price: price ?? 0 };
    if (!it.description && !price) continue;
    if (!Number.isFinite(qty) || qty <= 0) error = error || { code: 'INVALID_NUMBER', params: { field: 'qty' }, el: $('[name=qty]', tr) };
    if (!Number.isFinite(price)) error = error || { code: 'INVALID_AMOUNT', params: { field: 'unit_price' }, el: $('[name=unit_price]', tr) };
    if (!it.description) error = error || { code: 'REQUIRED', params: { field: 'description' }, el: $('[name=description]', tr) };
    items.push(it);
  }
  return { items, error };
}
export function totals(items, rate, vatOn) {
  let subtotal = 0, vat = 0;
  for (const it of items) { if (!Number.isFinite(it.qty) || !Number.isFinite(it.unit_price)) continue; const c = lineCalc(it, rate, vatOn); subtotal += c.line_net; vat += c.line_vat; }
  return { subtotal, vat, total: subtotal + vat };
}
/** Totals box; key = stable doc key (e.g. 'qt.12') so a live edit animates from the previous total. */
export function totalsBox(x, rate, key = 'items') {
  return html`<div class="totals-box"><div class="r"><span class="muted">${t('common.subtotal')}</span><b class="mono">${raw(nf(x.subtotal, key + '.subtotal'))}</b></div><div class="r"><span class="muted">${t('common.vat')} (${rate / 100}%)</span><b class="mono">${raw(nf(x.vat, key + '.vat'))}</b></div><div class="r g"><span>${t('common.grand_total')}</span><span class="mono">${raw(nf(x.total, key + '.total'))} <span class="cur">${t('app.currency')}</span></span></div></div>`;
}
/** Wire add/remove/recalc; onChange(totals) called after each edit. */
export function wireItems(root, { rate, vatOn, onChange }) {
  const body = $('tbody[data-items]', root);
  const recalc = () => {
    const { items } = readItems(root);
    $$('tr', body).forEach((tr, i) => {
      const g = n => $(`[name=${n}]`, tr).value; const unit = g('unit');
      $('[name=width_cm]', tr).disabled = unit !== 'm2'; $('[name=height_cm]', tr).disabled = unit !== 'm2';
      const it = { unit, width_cm: parseInt(g('width_cm'), 10) || 0, height_cm: parseInt(g('height_cm'), 10) || 0, qty: parseQty(g('qty')), unit_price: parseMoney(g('unit_price')) ?? 0 };
      const c = Number.isFinite(it.qty) && Number.isFinite(it.unit_price) ? lineCalc(it, rate, vatOn()) : null;
      $('[data-lt]', tr).innerHTML = c ? `${fmtMoney(c.line_net)}${c.billable_qty !== it.qty ? `<div class="faint xs">${fmtQty(c.billable_qty)} ${esc(t('units.m2'))}</div>` : ''}` : '—';
      tr.firstElementChild.textContent = i + 1;
    });
    onChange(totals(items, rate, vatOn()));
  };
  root.addEventListener('input', e => { if (e.target.closest('tbody[data-items]')) recalc(); });
  root.addEventListener('change', e => { if (e.target.closest('tbody[data-items]')) recalc(); });
  root.addEventListener('focusout', e => { const i = e.target; if (i.name === 'unit_price') { const v = parseMoney(i.value); if (Number.isFinite(v)) i.value = fmtMoney(v); } });
  root.addEventListener('click', e => {
    if (e.target.closest('[data-add-line]')) { const tmp = document.createElement('tbody'); tmp.innerHTML = String(itemsEditor([{ description: '', unit: 'piece', qty: 1000, unit_price: 0 }], { ro: false, vatOn: vatOn(), rate })).match(/<tbody data-items>([\s\S]*?)<\/tbody>/)[1]; const tr = tmp.firstElementChild; body.append(tr); $('[name=description]', tr).focus(); recalc(); }
    const d = e.target.closest('[data-del]'); if (d) { if ($$('tr', body).length > 1) d.closest('tr').remove(); else $$('input', d.closest('tr')).forEach(i => (i.value = i.name === 'qty' ? '1' : '')); recalc(); }
  });
  return recalc;
}
