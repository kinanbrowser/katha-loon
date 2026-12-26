'use strict';
// Shared helpers for the API method tables: permissions, per-user restrictions, cost hiding.
const C = require('../../core');
const { V } = require('../../core/validate');
const { fail } = C.errors;
const { requirePerm, can } = C.auth;

const DOC_MODULE = { receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'bills', transfer: 'cashboxes', opening: 'cashboxes', advance: 'advances', payroll: 'payroll', invoice: 'invoices', stock: 'stock', journal: 'journals' };

function create(env) {
  const core = () => env.core;
  const me = () => core().user;
  const P = (mod, act) => () => requirePerm(me(), mod, act);
  const any = () => {};
  const docType = x => V.oneOf(x, Object.keys(DOC_MODULE), 'type');
  const docPerm = (act, extra) => x => { requirePerm(me(), DOC_MODULE[docType(x.type)], act); if (extra) requirePerm(me(), DOC_MODULE[x.type], extra); };
  // Read-only reference data (pick lists): allowed when the user can view at least one module that uses it.
  const anyView = mods => () => { const u = me(); if (!mods.some(m => can(u, m, 'view'))) fail('FORBIDDEN', { module: mods[0], action: 'view' }); };
  // per-user restrictions: cash boxes & warehouses
  const allowedBoxes = () => (me() && me().role !== 'admin' && me().boxes ? JSON.parse(me().boxes) : null);
  const allowedWh = () => (me() && me().role !== 'admin' && me().warehouses ? JSON.parse(me().warehouses) : null);
  function restrict(type, data) {
    const b = allowedBoxes(); const w = allowedWh(); if (!data) return;
    for (const k of ['box_id', 'from_box_id', 'to_box_id']) if (b && data[k] && !b.includes(Number(data[k]))) fail('FORBIDDEN_BOX', { field: k });
    for (const k of ['warehouse_id', 'to_warehouse_id']) if (w && data[k] && !w.includes(Number(data[k]))) fail('FORBIDDEN_WAREHOUSE', { field: k });
    if (type === 'opening' && b && data.target === 'box' && !b.includes(Number(data.target_id))) fail('FORBIDDEN_BOX', { field: 'target_id' });
  }
  const restrictDoc = (type, id) => { const t = C.docs.TYPES[type]; const d = core().db.get(`SELECT * FROM ${t.table} WHERE id=?`, [V.id(id, 'id')]); restrict(type, d); };
  const hideCost = () => !!(me() && me().role !== 'admin' && me().hide_cost);
  const stripCost = rows => (hideCost() ? rows.map(r => { const o = { ...r }; for (const k of ['cost', 'avg_cost', 'stock_value', 'cogs']) delete o[k]; return o; }) : rows);
  const kick = () => { if (env.zatcaKick) setTimeout(env.zatcaKick, 50); };

  function payNow(invoiceId, pay) {
    V.obj(pay); const inv = C.sales.getInvoice(core(), invoiceId);
    if (inv.kind === 'credit') fail('BAD_TYPE');
    const amount = pay.amount ? V.money(pay.amount, 'amount') : inv.remaining;
    if (amount <= 0) fail('ALREADY_PAID');
    restrict('receipt', { box_id: pay.box_id });
    return C.docs.create(core(), 'receipt', { date: pay.date || inv.date, box_id: pay.box_id, amount, method: pay.method || 'cash', source: 'customer', customer_id: inv.customer_id, received_from: inv.buyer_name, memo: inv.number, bank_ref: pay.bank_ref, allocations: [{ invoice_id: inv.id, amount }] });
  }

  return { env, C, V, R2: require('../../core/reports2'), DOC_MODULE, fail, requirePerm, can, core, me, P, any, anyView, docType, docPerm, allowedBoxes, allowedWh, restrict, restrictDoc, hideCost, stripCost, kick, payNow };
}

module.exports = { DOC_MODULE, create };
