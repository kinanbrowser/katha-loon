'use strict';
// Item 8: accounting linkage audit, one test per document type. For each: the journal entry hits the right accounts on the
// right sides with the right amounts (VAT, COGS included), the entry balances, cancelling reverses it to zero, and the
// integrity checks (statements ↔ ledger, allocations, stock, numbering) stay green. Plus: trial balance, VAT return ↔ ledger.
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh, salesSetup, bal } = require('./helpers');
const D = '2026-12-25';
const sys = (core, k) => C.ledger.systemAccount(core.db, k);
const acc = (core, table, id, col = 'account_id') => core.db.val(`SELECT ${col} FROM ${table} WHERE id=?`, [id]);
const catAcc = core => core.db.val('SELECT account_id FROM expense_categories WHERE id=?', [core.cat]);
/** net movement (debit − credit) per account of a document's entries */
function moves(core, type, id) {
  const m = {}; for (const e of C.lists.journalOf(core, type, id)) for (const l of e.lines) m[l.account_id] = (m[l.account_id] || 0) + l.debit - l.credit;
  return m;
}
function balanced(core, type, id) { for (const e of C.lists.journalOf(core, type, id)) { const d = e.lines.reduce((a, l) => a + l.debit, 0), c = e.lines.reduce((a, l) => a + l.credit, 0); assert.equal(d, c, `${type}#${id} entry ${e.id} unbalanced`); assert.ok(d > 0); } }
function cancelZero(core, type, id) {
  C.docs.cancel(core, type, id, 'audit test');
  for (const [a, v] of Object.entries(moves(core, type, id))) assert.equal(v, 0, `${type}#${id}: account ${a} not reversed (${v})`);
}
function integrityOk(core) { const r = C.integrity.integrity(core); const bad = r.checks.filter(c => !c.ok); assert.deepEqual(bad.map(c => `${c.name}: ${c.detail}`), []); }
async function setup() {
  const core = salesSetup(await fresh());
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 1000000, memo: 'float' }); // 10,000.00 in the main box
  return core;
}

test('tax invoice (goods + service): AR Dr total, sales goods/services Cr net, VAT out Cr, COGS Dr / inventory Cr at average cost; cancel reverses', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 2000, unit_price: 18000 }, { product_id: core.pDesign, qty: 1000, unit_price: 150000 }] });
  const m = moves(core, 'invoice', r.id); balanced(core, 'invoice', r.id);
  assert.equal(m[acc(core, 'customers', core.cust)], 36000 + 150000 + 5400 + 22500);
  assert.equal(m[sys(core, 'sales_goods')], -36000); assert.equal(m[sys(core, 'sales_services')], -150000);
  assert.equal(m[sys(core, 'vat_out')], -(5400 + 22500));
  assert.equal(m[sys(core, 'cogs')], 18000); assert.equal(m[sys(core, 'inventory')], -18000); // 2 × 90.00
  integrityOk(core);
  // an issued tax invoice is never voided: cancel is refused, a full credit note reverses every account to zero
  assert.throws(() => C.docs.cancel(core, 'invoice', r.id, 'x'), e => e.code === 'USE_CREDIT_NOTE');
  const cn = C.sales.creditFull(core, r.id, { reason: 'cancel', date: D });
  const net = moves(core, 'invoice', r.id), mc = moves(core, 'invoice', cn.id);
  // the credit note books revenue to the sales-returns contra account; every other account nets to zero, and net revenue is zero
  const rev = [sys(core, 'sales_goods'), sys(core, 'sales_services'), sys(core, 'sales_returns')].map(String);
  for (const a of new Set([...Object.keys(net), ...Object.keys(mc)])) if (!rev.includes(a)) assert.equal((net[a] || 0) + (mc[a] || 0), 0, `account ${a} not reversed by the credit note`);
  assert.equal(rev.reduce((t, a) => t + (net[a] || 0) + (mc[a] || 0), 0), 0, 'net revenue after full credit');
  assert.equal(mc[sys(core, 'sales_returns')], 186000);
  assert.equal(C.docs.invoiceRemaining(core.db, r.id).remaining, 0);
  integrityOk(core);
});

test('credit note with restock: sales returns Dr, VAT out Dr, AR Cr; inventory Dr / COGS Cr; remaining of the invoice drops', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 2000, unit_price: 18000 }] });
  const refLine = core.db.val('SELECT id FROM sales_invoice_lines WHERE invoice_id=?', [r.id]);
  const cn = C.docs.create(core, 'invoice', { kind: 'credit', ref_invoice_id: r.id, customer_id: core.cust, warehouse_id: core.wh1, date: D, reason: 'return', reason_code: 'return', restock: 1, lines: [{ product_id: core.pAcr, ref_line_id: refLine, qty: 1000, unit_price: 18000 }] });
  const m = moves(core, 'invoice', cn.id); balanced(core, 'invoice', cn.id);
  assert.equal(m[acc(core, 'customers', core.cust)], -(18000 + 2700));
  assert.equal((m[sys(core, 'sales_returns')] || 0) + (m[sys(core, 'sales_goods')] || 0), 18000); assert.equal(m[sys(core, 'vat_out')], 2700);
  assert.equal(m[sys(core, 'inventory')], 9000); assert.equal(m[sys(core, 'cogs')], -9000);
  assert.equal(C.docs.invoiceRemaining(core.db, r.id).remaining, 41400 - 20700);
  integrityOk(core);
  // an issued credit note is final too (ZATCA): cancel refused
  assert.throws(() => C.docs.cancel(core, 'invoice', cn.id, 'x'), e => e.code === 'USE_CREDIT_NOTE');
  // over-crediting the same line is refused (only 1 of 2 units left)
  assert.throws(() => C.docs.create(core, 'invoice', { kind: 'credit', ref_invoice_id: r.id, customer_id: core.cust, warehouse_id: core.wh1, date: D, reason: 'return', reason_code: 'return', restock: 1, lines: [{ product_id: core.pAcr, ref_line_id: refLine, qty: 2000, unit_price: 18000 }] }));
  integrityOk(core);
});

test('receipt voucher allocated to invoices: box Dr, customer Cr; cancel frees the allocation', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ description: 'A', qty: 1000, unit_price: 10000 }] });
  const rv = C.docs.create(core, 'receipt', { date: D, box_id: core.box1, source: 'customer', customer_id: core.cust, amount: 11500, allocations: [{ invoice_id: r.id, amount: 11500 }] });
  const m = moves(core, 'receipt', rv.id); balanced(core, 'receipt', rv.id);
  assert.equal(m[acc(core, 'cash_boxes', core.box1)], 11500); assert.equal(m[acc(core, 'customers', core.cust)], -11500);
  assert.equal(C.docs.invoiceRemaining(core.db, r.id).remaining, 0);
  integrityOk(core); cancelZero(core, 'receipt', rv.id); assert.equal(C.docs.invoiceRemaining(core.db, r.id).remaining, 11500); integrityOk(core);
});

test('expense with VAT paid from a box: category Dr net, VAT in Dr, box Cr', async () => {
  const core = await setup();
  const ex = C.docs.create(core, 'expense', { date: D, category_id: core.cat, vendor: 'STC', net: 10000, with_vat: true, pay_mode: 'box', box_id: core.box1, method: 'cash', memo: 'x' });
  const m = moves(core, 'expense', ex.id); balanced(core, 'expense', ex.id);
  assert.equal(m[catAcc(core)], 10000); assert.equal(m[sys(core, 'vat_in')], 1500); assert.equal(m[acc(core, 'cash_boxes', core.box1)], -11500);
  integrityOk(core); cancelZero(core, 'expense', ex.id);
});

test('supplier bill + payment allocated: category & VAT in Dr / supplier Cr, then supplier Dr / box Cr', async () => {
  const core = await setup();
  const b = C.docs.create(core, 'bill', { date: D, supplier_id: core.sup, category_id: core.cat, ref_no: 'S-1', net: 20000, with_vat: true, memo: 'acrylic' });
  const mb = moves(core, 'bill', b.id); balanced(core, 'bill', b.id);
  assert.equal(mb[catAcc(core)], 20000); assert.equal(mb[sys(core, 'vat_in')], 3000); assert.equal(mb[acc(core, 'suppliers', core.sup)], -23000);
  const p = C.docs.create(core, 'payment', { date: D, purpose: 'supplier', supplier_id: core.sup, paid_to: 'x', amount: 23000, box_id: core.box1, method: 'cash', allocations: [{ bill_id: b.id, amount: 23000 }] });
  const mp = moves(core, 'payment', p.id); balanced(core, 'payment', p.id);
  assert.equal(mp[acc(core, 'suppliers', core.sup)], 23000); assert.equal(mp[acc(core, 'cash_boxes', core.box1)], -23000);
  assert.equal(C.docs.billRemaining(core.db, b.id).remaining, 0);
  integrityOk(core); cancelZero(core, 'payment', p.id); assert.equal(C.docs.billRemaining(core.db, b.id).remaining, 23000); cancelZero(core, 'bill', b.id); integrityOk(core);
});

test('employee advance: employee advances Dr / box Cr; box transfer: to-box Dr / from-box Cr; box opening: box Dr / opening equity Cr', async () => {
  const core = await setup();
  const a = C.docs.create(core, 'advance', { date: D, employee_id: core.emp, amount: 60000, box_id: core.box1, installments: 3, start_period: '2027-01', method: 'cash', memo: 'x' });
  const ma = moves(core, 'advance', a.id); balanced(core, 'advance', a.id);
  assert.equal(ma[acc(core, 'employees', core.emp, 'adv_account_id')], 60000); assert.equal(ma[acc(core, 'cash_boxes', core.box1)], -60000);
  const ob = C.docs.create(core, 'opening', { date: D, target: 'box', target_id: core.box2, amount: 100000, memo: 'x' });
  const mo = moves(core, 'opening', ob.id); balanced(core, 'opening', ob.id);
  assert.equal(mo[acc(core, 'cash_boxes', core.box2)], 100000); assert.equal(mo[sys(core, 'opening_equity')], -100000);
  const tr = C.docs.create(core, 'transfer', { date: D, from_box_id: core.box2, to_box_id: core.box1, amount: 40000, memo: 'x' });
  const mt = moves(core, 'transfer', tr.id); balanced(core, 'transfer', tr.id);
  assert.equal(mt[acc(core, 'cash_boxes', core.box1)], 40000); assert.equal(mt[acc(core, 'cash_boxes', core.box2)], -40000);
  integrityOk(core);
  for (const [t, d] of [['transfer', tr], ['advance', a]]) cancelZero(core, t, d.id);
  integrityOk(core);
});

test('period lock: posting in a locked month is refused; cancelling an old document reverses in the open current period, never inside the locked one', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'expense', { date: '2026-01-10', category_id: core.cat, vendor: 'v', net: 1000, with_vat: false, pay_mode: 'box', box_id: core.box1, method: 'cash', memo: 'x' });
  C.gl.ensureYear(core, '2026-12-01');
  const ps = core.db.all("SELECT p.* FROM fiscal_periods p JOIN fiscal_years y ON y.id=p.year_id WHERE y.name='2026' ORDER BY start_date");
  C.gl.setPeriodLock(core, ps[0].id, true);
  assert.throws(() => C.docs.create(core, 'expense', { date: '2026-01-11', category_id: core.cat, vendor: 'v', net: 1000, with_vat: false, pay_mode: 'box', box_id: core.box1, method: 'cash', memo: 'x' }), e => e.code === 'PERIOD_LOCKED');
  const c = C.docs.cancel(core, 'expense', r.id, 'x');
  const rev = core.db.get('SELECT date FROM journal_entries WHERE id=?', [c.reversal_entry_id]);
  assert.ok(rev.date > ps[0].end_date, 'reversal dated after the locked period');
  assert.equal(core.db.val('SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE e.date BETWEEN ? AND ? AND l.account_id=?', [ps[0].start_date, ps[0].end_date, catAcc(core)]), 1000, 'locked month unchanged');
  // when the current period is locked too, the cancel is refused
  const cur = ps.find(p => p.start_date <= core.today() && core.today() <= p.end_date);
  assert.ok(cur, 'test clock inside fiscal 2026');
  const r2 = C.docs.create(core, 'expense', { date: D, category_id: core.cat, vendor: 'v', net: 500, with_vat: false, pay_mode: 'box', box_id: core.box1, method: 'cash', memo: 'x' }).id;
  for (const p of core.db.all('SELECT * FROM fiscal_periods ORDER BY start_date')) if (!p.locked && p.start_date <= cur.start_date) C.gl.setPeriodLock(core, p.id, true);
  assert.throws(() => C.docs.cancel(core, 'expense', r2, 'x'), e => e.code === 'PERIOD_LOCKED');
  assert.equal(core.db.val('SELECT status FROM expenses WHERE id=?', [r2]), 'posted', 'refused cancel leaves the document posted');
});

test('trial balance balances and the VAT return ties to the VAT accounts', async () => {
  const core = await setup();
  C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 2000, unit_price: 18000 }] });
  C.docs.create(core, 'bill', { date: D, supplier_id: core.sup, category_id: core.cat, ref_no: 'S-1', net: 20000, with_vat: true, memo: 'x' });
  const tb = core.db.get('SELECT SUM(debit) d, SUM(credit) c FROM journal_lines'); assert.equal(tb.d, tb.c);
  const vr = require('../src/core/reports2').run(core, 'vat_return', { period: '2026-Q4' });
  const due = vr.summary.find(s => s.hl).v;
  assert.equal(due, -bal(core, sys(core, 'vat_out')) - bal(core, sys(core, 'vat_in')));
  if (vr.check) assert.equal(vr.check.ok, true);
});

test('debit note: AR Dr, sales Cr, VAT out Cr, raises what the customer owes; simplified invoice posts like a standard one', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ description: 'لوحة', qty: 1000, unit_price: 100000 }] });
  const dn = C.docs.create(core, 'invoice', { kind: 'debit', ref_invoice_id: r.id, customer_id: core.cust, date: D, reason: 'price change', reason_code: 'price_adjust', lines: [{ description: 'فرق سعر', qty: 1000, unit_price: 20000 }] });
  const m = moves(core, 'invoice', dn.id); balanced(core, 'invoice', dn.id);
  assert.equal(m[acc(core, 'customers', core.cust)], 23000); assert.equal(m[sys(core, 'vat_out')], -3000);
  assert.equal(Object.entries(m).filter(([a]) => ![acc(core, 'customers', core.cust), sys(core, 'vat_out')].includes(+a)).reduce((t, [, v]) => t + v, 0), -20000);
  assert.throws(() => C.docs.cancel(core, 'invoice', dn.id, 'x'), e => e.code === 'USE_CREDIT_NOTE');
  const s = C.docs.create(core, 'invoice', { inv_type: 'simplified', date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 1000, unit_price: 18000 }] });
  const ms = moves(core, 'invoice', s.id); balanced(core, 'invoice', s.id);
  assert.equal(ms[sys(core, 'vat_out')], -2700); assert.equal(ms[sys(core, 'cogs')], 9000);
  assert.match(core.db.val('SELECT number FROM sales_invoices WHERE id=?', [s.id]), /SIM/);
  integrityOk(core);
});

test('work order → invoice and quotation → work order: linked, same totals, posts the standard entry', async () => {
  const core = await setup();
  const wo = C.wo.saveWorkOrder(core, { date: D, customer_id: core.cust, title: 'لوحة واجهة', items: [{ description: 'لوحة', unit: 'piece', qty: 2000, unit_price: 50000 }] });
  const { invoice_id } = C.wo.invoiceFromWorkOrder(core, wo, { date: D });
  assert.throws(() => C.wo.invoiceFromWorkOrder(core, wo, { date: D }), e => e.code === 'ALREADY_CONVERTED');
  C.docs.post(core, 'invoice', invoice_id);
  const inv = core.db.get('SELECT * FROM sales_invoices WHERE id=?', [invoice_id]);
  assert.equal(inv.work_order_id, wo); assert.equal(inv.total, 115000);
  assert.equal(moves(core, 'invoice', invoice_id)[acc(core, 'customers', core.cust)], 115000); balanced(core, 'invoice', invoice_id);
  integrityOk(core);
});

test('stock transfer: no journal entry, quantity moves between warehouses at cost, total stock value unchanged', async () => {
  const core = await setup();
  const v0 = bal(core, sys(core, 'inventory'));
  const t = C.docs.create(core, 'stock', { date: D, kind: 'transfer', warehouse_id: core.wh1, to_warehouse_id: core.wh2, lines: [{ product_id: core.pAcr, qty: 10000 }] });
  assert.equal(C.lists.journalOf(core, 'stock', t.id).length, 0);
  assert.equal(C.inventory.stockOf(core.db, core.pAcr, core.wh2).qty ?? C.inventory.stockOf(core.db, core.pAcr, core.wh2), 10000);
  assert.equal(bal(core, sys(core, 'inventory')), v0);
  integrityOk(core);
});

test('customer statement closing = ledger = aging total; supplier aging reconciles', async () => {
  const core = await setup();
  const r = C.docs.create(core, 'invoice', { date: '2026-10-01', customer_id: core.cust, warehouse_id: core.wh1, lines: [{ description: 'A', qty: 1000, unit_price: 100000 }] });
  C.docs.create(core, 'invoice', { date: D, customer_id: core.cust, warehouse_id: core.wh1, lines: [{ description: 'B', qty: 1000, unit_price: 40000 }] });
  C.docs.create(core, 'receipt', { date: D, box_id: core.box1, source: 'customer', customer_id: core.cust, amount: 50000, allocations: [{ invoice_id: r.id, amount: 50000 }] });
  C.docs.create(core, 'bill', { date: '2026-09-01', supplier_id: core.sup, category_id: core.cat, ref_no: 'S-9', net: 20000, with_vat: true, memo: 'x' });
  const R = require('../src/core/reports2');
  const led = bal(core, acc(core, 'customers', core.cust));
  assert.equal(led, 115000 + 46000 - 50000);
  const st = R.run(core, 'customer_statement', { customer_id: core.cust, from: '2026-01-01', to: '2026-12-31' });
  assert.equal(st.sections[0].total.balance, led);
  const ag = R.run(core, 'customer_aging', { to: D });
  assert.equal(ag.reconciles, true); assert.equal(ag.sections[0].total.total, led);
  const sa = R.run(core, 'supplier_aging', { to: D });
  assert.equal(sa.reconciles, true); assert.equal(sa.sections[0].total.total, 23000);
});
