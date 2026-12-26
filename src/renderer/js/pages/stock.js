// Stock moves: every movement (sales, credit notes, bills, opening, adjustments, transfers) with filters,
// plus a drawer to post an opening / adjustment / transfer stock document (weighted average cost is applied by the core).
import { html, raw, el, $, $$, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { unitLabel } from '../lib/units.js';
import { call, errMsg } from '../lib/api.js';
import { can, S } from '../lib/state.js';
import { btn, toneChip, field, input, select, dateInput, seg, table, skeletonRows, emptyState, toast, sumbar, dateCell, overlay, busy, showError, readForm, wireForm, money } from '../lib/ui.js';
import { fmtMoney, fmtQty, parseQty, parseMoney, todayISO } from '../lib/fmt.js';
import { comboField, setCombo } from '../lib/kit.js';
import { pageHead, periodBar, readPeriod, defaultFrom, printDialog } from './common.js';
import { DOC_ROUTE } from '../nav.js';

const KINDS = ['sale', 'sale_return', 'sale_debit', 'purchase', 'opening', 'adjustment', 'transfer_in', 'transfer_out', 'reversal'];
const pname = p => (getLang() === 'en' && p.name_en ? p.name_en : p.name_ar);
const prodLoader = async q => (await call('products.list', { q, type: 'product' })).slice(0, 40).map(p => ({ value: p.id, label: pname(p), sub: [p.sku, `${fmtQty(p.stock_qty)} ${unitLabel(p.unit)}`].filter(Boolean).join(' · ') }));

function stockDocDrawer(whs, onDone) {
  const st = { kind: 'adjustment', lines: [{ qty: '', unit_cost: '' }] };
  const lineRow = (l, i) => html`<tr data-i="${i}"><td>${comboField('p_' + i, l.product_id || '', { label: l.label || '', placeholder: t('inv.pick_product') })}</td>
    <td style="width:120px"><input class="input mono num" name="qty" value="${l.qty}" dir="ltr" inputmode="decimal" placeholder="${st.kind === 'adjustment' ? '±0' : '0'}"></td>
    ${st.kind !== 'transfer' ? html`<td style="width:130px"><input class="input mono num" name="unit_cost" value="${l.unit_cost}" dir="ltr" inputmode="decimal" placeholder="${st.kind === 'opening' ? '0.00' : t('stk.avg')}"></td>` : ''}
    <td style="width:40px"><button type="button" class="btn btn-icon btn-ghost btn-sm" data-rm title="${t('common.remove')}">${raw(ic('x', 'sm'))}</button></td></tr>`;
  const body = el(html`<form class="stack" novalidate autocomplete="off"><div data-head></div><div class="tbl-wrap lines-wrap" data-skip><table class="t lines"><thead data-th></thead><tbody data-l></tbody></table><button type="button" class="lines-add" data-add>${raw(ic('plus', 'sm'))}<span>${t('common.add_line')}</span></button></div></form>`);
  const head = () => html`${field(t('stk.kind'), seg('kind', ['adjustment', 'transfer', 'opening'].map(k => ({ value: k, label: t('stk.k_' + k) })), st.kind, { lg: true }), { hint: t('stk.h_' + st.kind) })}
    <div class="grid2">${field(t('common.date'), dateInput('date', st.date || todayISO()), { req: true })}${field(t(st.kind === 'transfer' ? 'stk.from_wh' : 'nav.warehouses'), select('warehouse_id', whs.map(w => ({ value: w.id, label: w.name })), st.warehouse_id || whs[0]?.id, {}), { req: true })}
    ${st.kind === 'transfer' ? field(t('stk.to_wh'), select('to_warehouse_id', whs.map(w => ({ value: w.id, label: w.name })), st.to_warehouse_id || whs[1]?.id || '', {}), { req: true }) : ''}
    ${st.kind === 'adjustment' ? field(t('stk.reason'), input('reason', st.reason || '', { ph: t('stk.reason_ph') }), { req: true }) : ''}</div>`;
  const syncLines = () => $$('tr[data-i]', body).forEach(tr => { const l = st.lines[+tr.dataset.i]; l.qty = tr.querySelector('[name=qty]').value; const c = tr.querySelector('[name=unit_cost]'); if (c) l.unit_cost = c.value; });
  const draw = () => {
    $('[data-head]', body).innerHTML = String(head());
    $('[data-th]', body).innerHTML = String(html`<tr><th>${t('inv.item')}</th><th class="n">${t('common.qty')}</th>${st.kind !== 'transfer' ? html`<th class="n">${t('stk.unit_cost')}</th>` : ''}<th></th></tr>`);
    $('[data-l]', body).innerHTML = String(html`${st.lines.map(lineRow)}`);
    st.lines.forEach((l, i) => setCombo(body, 'p_' + i, { loader: prodLoader, onPick: o => { l.product_id = +o.value; l.label = o.label; } }));
  };
  draw(); wireForm(body, name => { const v = readForm(body); Object.assign(st, { date: v.date, warehouse_id: v.warehouse_id, to_warehouse_id: v.to_warehouse_id, reason: v.reason }); if (name === 'kind') { syncLines(); st.kind = v.kind; draw(); } });
  body.addEventListener('click', e => { if (e.target.closest('[data-add]')) { syncLines(); st.lines.push({ qty: '', unit_cost: '' }); draw(); } const rm = e.target.closest('[data-rm]'); if (rm) { syncLines(); st.lines.splice(+rm.closest('tr').dataset.i, 1); if (!st.lines.length) st.lines.push({ qty: '', unit_cost: '' }); draw(); } });
  const foot = el(html`<div style="display:contents"><button class="btn btn-ghost" data-x>${t('common.cancel')}</button><button class="btn btn-primary" data-ok>${raw(ic('check', 'sm'))}<span>${t('common.save_post')}</span></button></div>`);
  const o = overlay({ title: t('stk.new_doc'), icon: 'stock-move', body, foot, drawer: true, size: 'lg' });
  foot.addEventListener('click', async e => {
    if (e.target.closest('[data-x]')) return o.close();
    const b = e.target.closest('[data-ok]'); if (!b) return;
    syncLines(); const v = readForm(body);
    const lines = st.lines.filter(l => l.product_id).map(l => ({ product_id: l.product_id, qty: parseQty(String(l.qty || '0').replace(/^\+/, '')), ...(st.kind !== 'transfer' && l.unit_cost !== '' ? { unit_cost: parseMoney(l.unit_cost) } : {}) }));
    if (!lines.length) return toast('error', t('inv.no_lines'));
    await busy(b, async () => { try { await call('docs.saveAndPost', { type: 'stock', data: { kind: st.kind, date: v.date, warehouse_id: +v.warehouse_id, to_warehouse_id: +v.to_warehouse_id || null, reason: v.reason || '', lines } }); toast('success', t('common.saved')); o.close(); onDone(); } catch (err) { showError(body, err); } });
  });
}

export async function render(host, ctx) {
  const f = { warehouse_id: ctx.query.warehouse_id || '', kind: '', product_id: '', from: defaultFrom(), to: todayISO() };
  const whs = await call('warehouses.list', {}).catch(() => []);
  host.innerHTML = String(html`${pageHead({ title: t('nav.stock'), actions: can('stock', 'create') ? btn(t('stk.new_doc'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}
  <div class="card"><div class="toolbar wrap"><div style="min-width:240px">${comboField('product_id', '', { placeholder: t('stk.all_products') })}</div>
    ${select('warehouse_id', whs.map(w => ({ value: w.id, label: w.name })), f.warehouse_id, { empty: t('common.all') + ' — ' + t('nav.warehouses') })}
    ${select('kind', KINDS.map(k => ({ value: k, label: t('stk.m_' + k) })), '', { empty: t('common.all') + ' — ' + t('common.type') })}${periodBar(f.from, f.to)}</div>
  <div data-rows>${skeletonRows(8, 7)}</div><div data-sum></div></div>`);
  setCombo(host, 'product_id', { loader: prodLoader });
  const load = async () => {
    const rows = await call('stock.moves', Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')));
    const hide = S.user && S.user.hide_cost;
    $('[data-rows]', host).innerHTML = String(table([
      { label: t('common.date'), render: r => dateCell(r.date) },
      { label: t('common.reference'), render: r => html`<span class="mono">${r.number || '—'}</span>` },
      { label: t('common.type'), render: r => toneChip(r.qty > 0 ? 'success' : 'warning', t('stk.m_' + r.kind)) },
      { label: t('inv.item'), render: r => html`<b class="b">${pname(r)}</b>${r.sku ? html`<div class="faint xs mono">${r.sku}</div>` : ''}` },
      { label: t('nav.warehouses'), render: r => r.warehouse_name },
      { label: t('common.qty'), n: 1, render: r => html`<span class="mono ${r.qty < 0 ? 'neg' : ''}">${r.qty > 0 ? '+' : ''}${fmtQty(r.qty)}</span> <span class="faint xs">${unitLabel(r.unit)}</span>` },
      ...(hide ? [] : [{ label: t('stk.unit_cost'), n: 1, render: r => html`<span class="mono">${r.qty ? fmtMoney(Math.round(Math.abs(r.value) * 1000 / Math.abs(r.qty))) : '—'}</span>` }, { label: t('prd.value'), n: 1, render: r => html`<span class="mono ${r.value < 0 ? 'neg' : ''}">${fmtMoney(r.value)}</span>` }]),
    ], rows.map((r, i) => ({ ...r, id: r.id ?? 'm' + i })), { acts: { open: { fn: r => ctx.go(`${DOC_ROUTE[r.doc_type]}/${r.doc_id}`), when: r => DOC_ROUTE[r.doc_type] && r.doc_type !== 'stock' }, print: { fn: r => printDialog(r.doc_type === 'stock' ? 'stock' : r.doc_type, { id: r.doc_id, title: r.number || '' }), when: r => !!r.doc_id && ['stock', 'invoice', 'bill'].includes(r.doc_type) && can('stock', 'print') } }, rowAttrs: r => (DOC_ROUTE[r.doc_type] && r.doc_type !== 'stock' ? `class="click" data-href="${DOC_ROUTE[r.doc_type]}/${r.doc_id}"` : ''), empty: emptyState('stock-move', t('common.no_results'), t('common.empty_hint')) }));
    $('[data-sum]', host).innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('prd.in'), html`<span class="mono">${fmtQty(rows.filter(r => r.qty > 0).reduce((a, r) => a + r.qty, 0))}</span>`], [t('prd.out'), html`<span class="mono">${fmtQty(-rows.filter(r => r.qty < 0).reduce((a, r) => a + r.qty, 0))}</span>`], ...(hide ? [] : [[t('stk.net_value'), money(rows.reduce((a, r) => a + r.value, 0)), true]])]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('change', e => { if (readPeriod(e.target, f)) return reload(); if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  host.addEventListener('click', e => { const h = e.target.closest('[data-href]'); if (h) return ctx.go(h.dataset.href); if (e.target.closest('[data-act=new]')) stockDocDrawer(whs, load); });
  await load();
  return { onNew: () => can('stock', 'create') && stockDocDrawer(whs, load) };
}
