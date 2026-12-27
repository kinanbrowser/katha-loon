'use strict';
// Accounting documents: Draft -> Posted (one balanced journal entry) -> Cancelled (one reversal entry).
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const { nextNumber, peekNumber } = require('./numbering');
const { splitInclusive, vatOf } = require('./money');

const METHODS = ['cash', 'transfer', 'mada', 'cheque'];

function box(db, id) { const b = db.get('SELECT * FROM cash_boxes WHERE id=?', [id]); if (!b) fail('NOT_FOUND', { field: 'box_id' }); return b; }
function supplier(db, id) { const s = db.get('SELECT * FROM suppliers WHERE id=?', [id]); if (!s) fail('NOT_FOUND', { field: 'supplier_id' }); return s; }
function employee(db, id) { const e = db.get('SELECT * FROM employees WHERE id=?', [id]); if (!e) fail('NOT_FOUND', { field: 'employee_id' }); return e; }
function customer(db, id) { const c = db.get('SELECT * FROM customers WHERE id=?', [id]); if (!c) fail('NOT_FOUND', { field: 'customer_id' }); return c; }
function costCenter(db, id) { if (!id) return null; if (!db.get('SELECT id FROM cost_centers WHERE id=?', [id])) fail('NOT_FOUND', { field: 'cost_center_id' }); return id; }
function category(db, id) { const c = db.get('SELECT * FROM expense_categories WHERE id=?', [id]); if (!c) fail('NOT_FOUND', { field: 'category_id' }); return c; }

function payFields(core, x) {
  const method = V.oneOf(x.method, METHODS, 'method', 'cash');
  const f = { box_id: V.id(x.box_id, 'box_id'), amount: V.money(x.amount, 'amount'), method, cheque_no: null, cheque_date: null, bank_ref: V.str(x.bank_ref, 'bank_ref', { max: 60 }) || null };
  if (method === 'cheque') { f.cheque_no = V.str(x.cheque_no, 'cheque_no', { req: true, max: 30 }); f.cheque_date = V.date(x.cheque_date, 'cheque_date'); }
  const b = box(core.db, f.box_id); if (!b.active) fail('INACTIVE', { field: 'box_id' });
  return f;
}
const base = (core, x) => ({ date: V.date(x.date, 'date'), memo: V.text(x.memo, 'memo') });

/** Remaining amount on a payroll line = net - posted salary payments (optionally excluding one payment). */
function payrollLineRemaining(db, lineId, excludePaymentId = 0) {
  const l = db.get('SELECT pl.*, p.status FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id WHERE pl.id=?', [lineId]);
  if (!l) return null;
  const paid = db.val("SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=? AND status='posted' AND id<>?", [lineId, excludePaymentId]);
  return { line: l, paid, remaining: l.net - paid };
}
/** Remaining of an advance = amount - posted payroll deductions - posted repayment receipts. */
function advanceRemaining(db, advId, { excludeReceiptId = 0 } = {}) {
  const a = db.get('SELECT * FROM advances WHERE id=?', [advId]); if (!a) return null;
  const ded = db.val("SELECT COALESCE(SUM(x.amount),0) FROM payroll_advance_alloc x JOIN payroll_lines pl ON pl.id=x.payroll_line_id JOIN payrolls p ON p.id=pl.payroll_id WHERE x.advance_id=? AND p.status='posted'", [advId]);
  const rep = db.val("SELECT COALESCE(SUM(amount),0) FROM receipts WHERE advance_id=? AND status='posted' AND id<>?", [advId, excludeReceiptId]);
  return { advance: a, deducted: ded, repaid: rep, remaining: a.status === 'posted' ? a.amount - ded - rep : 0 };
}
/** Sales invoice / debit note remaining = total - posted receipt allocations - posted credit notes against it. */
function invoiceRemaining(db, invId, { excludeReceiptId = 0, excludeNoteId = 0 } = {}) {
  const inv = db.get('SELECT id, total, status, kind FROM sales_invoices WHERE id=?', [invId]); if (!inv) return null;
  const alloc = db.val("SELECT COALESCE(SUM(a.amount),0) FROM receipt_allocations a JOIN receipts r ON r.id=a.receipt_id WHERE a.invoice_id=? AND r.status='posted' AND r.id<>?", [invId, excludeReceiptId]);
  const credited = db.val("SELECT COALESCE(SUM(total),0) FROM sales_invoices WHERE ref_invoice_id=? AND kind='credit' AND status='posted' AND id<>?", [invId, excludeNoteId]);
  return { invoice: inv, paid: alloc, credited, remaining: inv.status === 'posted' ? inv.total - alloc - credited : 0 };
}
/** Supplier bill remaining = total - posted payment allocations. */
function billRemaining(db, billId, { excludePaymentId = 0 } = {}) {
  const b = db.get('SELECT id, total, status, supplier_id FROM supplier_bills WHERE id=?', [billId]); if (!b) return null;
  const paid = db.val("SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id WHERE a.bill_id=? AND p.status='posted' AND p.id<>?", [billId, excludePaymentId]);
  return { bill: b, paid, remaining: b.status === 'posted' ? b.total - paid : 0 };
}
function allocInput(x, key) {
  if (x === undefined || x === null) return [];
  return V.arr(x, 'allocations', { max: 300 }).map(a => { V.obj(a); return { id: V.id(a[key], key), amount: V.money(a.amount, 'allocations') }; }).filter(a => a.amount > 0);
}
/** Work order paid = posted receipts linked to it. */
function workOrderPaid(db, woId, excludeReceiptId = 0) {
  return db.val("SELECT COALESCE(SUM(amount),0) FROM receipts WHERE work_order_id=? AND status='posted' AND id<>?", [woId, excludeReceiptId]);
}

const TYPES = {
  receipt: {
    table: 'receipts', code: 'RV', module: 'receipts',
    normalize(core, x) {
      const db = core.db; const rate = core.settings().vat_rate;
      const d = { ...base(core, x), ...payFields(core, x), source: V.oneOf(x.source, ['income', 'employee', 'capital', 'customer'], 'source', 'income'),
        customer_id: null, cost_center_id: costCenter(db, V.id(x.cost_center_id, 'cost_center_id', { req: false })),
        received_from: V.str(x.received_from, 'received_from', { max: 160 }), phone: V.str(x.phone, 'phone', { max: 30 }) || null,
        work_order_id: null, employee_id: null, advance_id: null, vat_included: 0, vat_rate: 0, vat: 0 };
      if (d.source === 'income') {
        d.work_order_id = V.id(x.work_order_id, 'work_order_id', { req: false });
        if (d.work_order_id) { const wo = db.get('SELECT * FROM work_orders WHERE id=?', [d.work_order_id]) || fail('NOT_FOUND', { field: 'work_order_id' }); if (!d.received_from) d.received_from = wo.customer_name; }
        d.vat_included = V.bool(x.vat_included);
        if (d.vat_included) { d.vat_rate = rate; d.vat = splitInclusive(d.amount, rate).vat; }
      } else if (d.source === 'customer') {
        d.customer_id = V.id(x.customer_id, 'customer_id'); const c = customer(db, d.customer_id);
        if (!d.received_from) d.received_from = c.name;
        const al = allocInput(x.allocations, 'invoice_id'); const sum = al.reduce((a, b) => a + b.amount, 0);
        if (sum > d.amount) fail('ALLOC_EXCEEDS', { field: 'allocations' });
        for (const a of al) { const inv = db.get('SELECT customer_id, kind FROM sales_invoices WHERE id=?', [a.id]); if (!inv || inv.customer_id !== d.customer_id || inv.kind === 'credit') fail('NOT_FOUND', { field: 'allocations' }); }
        d._alloc = al;
      } else if (d.source === 'employee') {
        d.employee_id = V.id(x.employee_id, 'employee_id'); const e = employee(db, d.employee_id);
        d.advance_id = V.id(x.advance_id, 'advance_id', { req: false });
        if (d.advance_id) { const a = db.get('SELECT * FROM advances WHERE id=? AND employee_id=?', [d.advance_id, d.employee_id]); if (!a) fail('NOT_FOUND', { field: 'advance_id' }); }
        if (!d.received_from) d.received_from = e.name;
      }
      return d; // 'received from' is optional free text
    },
    lines(core, d) {
      const db = core.db; const b = box(db, d.box_id);
      const L = [{ account_id: b.account_id, debit: d.amount, memo: d.memo }];
      if (d.source === 'customer') {
        for (const a of db.all('SELECT invoice_id, amount FROM receipt_allocations WHERE receipt_id=?', [d.id])) {
          const r = invoiceRemaining(db, a.invoice_id, { excludeReceiptId: d.id });
          if (r.invoice.status !== 'posted') fail('INVOICE_NOT_POSTED');
          if (a.amount > r.remaining) fail('ALLOC_OVER_REMAINING', { remaining: Math.max(0, r.remaining) });
        }
        L.push({ account_id: customer(db, d.customer_id).account_id, credit: d.amount, memo: d.memo, cost_center_id: d.cost_center_id });
        return L;
      }
      if (d.source === 'income') {
        if (d.work_order_id) {
          const wo = db.get('SELECT * FROM work_orders WHERE id=?', [d.work_order_id]);
          if (wo.status === 'cancelled') fail('WO_CANCELLED');
          if (workOrderPaid(db, wo.id, d.id) + d.amount > wo.total) fail('WO_OVERPAY', { remaining: wo.total - workOrderPaid(db, wo.id, d.id) });
        }
        const net = d.amount - d.vat;
        L.push({ account_id: ledger.systemAccount(db, 'income'), credit: net, memo: d.memo, cost_center_id: d.cost_center_id });
        if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_out'), credit: d.vat, memo: d.memo });
      } else if (d.source === 'employee') {
        const e = employee(db, d.employee_id);
        const bal = ledger.balance(db, e.adv_account_id);
        if (d.amount > bal) fail('ADV_OVERPAY', { remaining: bal });
        if (d.advance_id) { const r = advanceRemaining(db, d.advance_id, { excludeReceiptId: d.id }); if (r.advance.status !== 'posted' || d.amount > r.remaining) fail('ADV_OVERPAY', { remaining: Math.max(0, r.remaining) }); }
        L.push({ account_id: e.adv_account_id, credit: d.amount, memo: d.memo });
      } else {
        L.push({ account_id: ledger.systemAccount(db, 'capital'), credit: d.amount, memo: d.memo });
      }
      return L;
    },
    afterSave(core, id, x, d) {
      core.db.run('DELETE FROM receipt_allocations WHERE receipt_id=?', [id]);
      for (const a of (d && d._alloc) || []) core.db.run('INSERT INTO receipt_allocations(receipt_id,invoice_id,amount) VALUES (?,?,?)', [id, a.id, a.amount]);
    },
    beforeDelete(core, d) { core.db.run('DELETE FROM receipt_allocations WHERE receipt_id=?', [d.id]); },
    copyExtra(core, d, copy) { copy.allocations = core.db.all('SELECT invoice_id, amount FROM receipt_allocations WHERE receipt_id=?', [d.id]); },
  },

  payment: {
    table: 'payments', code: 'PV', module: 'payments',
    normalize(core, x) {
      const db = core.db; const rate = core.settings().vat_rate;
      const d = { ...base(core, x), ...payFields(core, x), purpose: V.oneOf(x.purpose, ['supplier', 'salary', 'expense', 'capital'], 'purpose'),
        paid_to: V.str(x.paid_to, 'paid_to', { max: 160 }), supplier_id: null, employee_id: null, payroll_line_id: null, category_id: null, vat_included: 0, vat_rate: 0, vat: 0 };
      if (d.purpose === 'supplier') {
        d.supplier_id = V.id(x.supplier_id, 'supplier_id'); const s = supplier(db, d.supplier_id); if (!d.paid_to) d.paid_to = s.name;
        const al = allocInput(x.allocations, 'bill_id'); if (al.reduce((a, b) => a + b.amount, 0) > d.amount) fail('ALLOC_EXCEEDS', { field: 'allocations' });
        for (const a of al) { const b = db.get('SELECT supplier_id FROM supplier_bills WHERE id=?', [a.id]); if (!b || b.supplier_id !== d.supplier_id) fail('NOT_FOUND', { field: 'allocations' }); }
        d._alloc = al;
      }
      else if (d.purpose === 'salary') {
        d.payroll_line_id = V.id(x.payroll_line_id, 'payroll_line_id');
        const r = payrollLineRemaining(db, d.payroll_line_id) || fail('NOT_FOUND', { field: 'payroll_line_id' });
        d.employee_id = r.line.employee_id; if (!d.paid_to) d.paid_to = employee(db, d.employee_id).name;
      } else if (d.purpose === 'expense') {
        d.category_id = V.id(x.category_id, 'category_id'); category(db, d.category_id);
        d.vat_included = V.bool(x.vat_included);
        if (d.vat_included) { d.vat_rate = rate; d.vat = splitInclusive(d.amount, rate).vat; }
      }
      if (!d.paid_to) fail('REQUIRED', { field: 'paid_to' });
      return d;
    },
    lines(core, d) {
      const db = core.db; const b = box(db, d.box_id); const L = [];
      if (d.purpose === 'supplier') {
        for (const a of db.all('SELECT bill_id, amount FROM payment_allocations WHERE payment_id=?', [d.id])) {
          const r = billRemaining(db, a.bill_id, { excludePaymentId: d.id });
          if (r.bill.status !== 'posted') fail('BILL_NOT_POSTED');
          if (a.amount > r.remaining) fail('ALLOC_OVER_REMAINING', { remaining: Math.max(0, r.remaining) });
        }
        L.push({ account_id: supplier(db, d.supplier_id).account_id, debit: d.amount, memo: d.memo });
      }
      else if (d.purpose === 'salary') {
        const r = payrollLineRemaining(db, d.payroll_line_id, d.id);
        if (r.line.status !== 'posted') fail('PAYROLL_NOT_POSTED');
        if (d.amount > r.remaining) fail('SALARY_OVERPAY', { remaining: r.remaining });
        L.push({ account_id: ledger.systemAccount(db, 'salaries_payable'), debit: d.amount, memo: d.memo });
      } else if (d.purpose === 'expense') {
        L.push({ account_id: category(db, d.category_id).account_id, debit: d.amount - d.vat, memo: d.memo });
        if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_in'), debit: d.vat, memo: d.memo });
      } else L.push({ account_id: ledger.systemAccount(db, 'capital'), debit: d.amount, memo: d.memo });
      L.push({ account_id: b.account_id, credit: d.amount, memo: d.memo });
      return L;
    },
    afterSave(core, id, x, d) {
      core.db.run('DELETE FROM payment_allocations WHERE payment_id=?', [id]);
      for (const a of (d && d._alloc) || []) core.db.run('INSERT INTO payment_allocations(payment_id,bill_id,amount) VALUES (?,?,?)', [id, a.id, a.amount]);
    },
    beforeDelete(core, d) { core.db.run('DELETE FROM payment_allocations WHERE payment_id=?', [d.id]); },
    copyExtra(core, d, copy) { copy.allocations = core.db.all('SELECT bill_id, amount FROM payment_allocations WHERE payment_id=?', [d.id]); },
  },

  expense: {
    table: 'expenses', code: 'EX', module: 'expenses',
    normalize(core, x) {
      const db = core.db; const rate = core.settings().vat_rate;
      const d = { ...base(core, x), category_id: V.id(x.category_id, 'category_id'), net: V.money(x.net, 'net'), pay_mode: V.oneOf(x.pay_mode, ['box', 'supplier'], 'pay_mode', 'box'),
        box_id: null, supplier_id: null, cost_center_id: costCenter(db, V.id(x.cost_center_id, 'cost_center_id', { req: false })), method: V.oneOf(x.method, METHODS, 'method', 'cash'), ref_no: V.str(x.ref_no, 'ref_no', { max: 40 }) || null, vendor: V.str(x.vendor, 'vendor', { max: 160 }) };
      category(db, d.category_id);
      const withVat = V.bool(x.with_vat);
      d.vat_rate = withVat ? rate : 0;
      d.vat = withVat ? (x.vat !== undefined && x.vat !== null && x.vat !== '' ? V.money(x.vat, 'vat', { min: 0 }) : vatOf(d.net, rate)) : 0;
      d.total = d.net + d.vat;
      if (d.pay_mode === 'box') { d.box_id = V.id(x.box_id, 'box_id'); box(db, d.box_id); } else { d.supplier_id = V.id(x.supplier_id, 'supplier_id'); const s = supplier(db, d.supplier_id); if (!d.vendor) d.vendor = s.name; }
      return d;
    },
    lines(core, d) {
      const db = core.db;
      const L = [{ account_id: category(db, d.category_id).account_id, debit: d.net, memo: d.memo, cost_center_id: d.cost_center_id }];
      if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_in'), debit: d.vat, memo: d.memo });
      L.push({ account_id: d.pay_mode === 'box' ? box(db, d.box_id).account_id : supplier(db, d.supplier_id).account_id, credit: d.total, memo: d.memo });
      return L;
    },
  },

  bill: {
    table: 'supplier_bills', code: 'PI', module: 'bills',
    normalize(core, x) {
      const db = core.db; const rate = core.settings().vat_rate;
      const d = { ...base(core, x), supplier_id: V.id(x.supplier_id, 'supplier_id'), ref_no: V.str(x.ref_no, 'ref_no', { max: 40 }) || null,
        supplier_inv_date: V.date(x.supplier_inv_date, 'supplier_inv_date', { req: false }), due_date: V.date(x.due_date, 'due_date', { req: false }), warehouse_id: null, has_lines: 0 };
      supplier(db, d.supplier_id);
      if (Array.isArray(x.lines) && x.lines.length) {
        const inv = require('./inventory');
        d.has_lines = 1; let net = 0, vat = 0;
        d._lines = V.arr(x.lines, 'lines', { max: 300 }).map((l, i) => {
          V.obj(l);
          const o = { pos: i + 1, product_id: V.id(l.product_id, 'product_id', { req: false }), category_id: V.id(l.category_id, 'category_id', { req: false }),
            description: V.str(l.description, 'description', { max: 300 }), unit: V.str(l.unit, 'unit', { max: 20 }) || 'piece', unit_factor: 1000,
            qty: V.int(l.qty, 'qty', { min: 1, max: 1e9 }), unit_price: V.money(l.unit_price, 'unit_price', { min: 0 }), line_discount: V.money(l.line_discount, 'line_discount', { min: 0, req: false }) };
          if (o.product_id) {
            const p = inv.product(db, o.product_id); if (!l.unit) o.unit = p.unit; o.unit_factor = inv.unitFactor(db, p, o.unit); if (!o.description) o.description = p.name_ar;
            if (p.type === 'service' && !o.category_id) fail('REQUIRED', { field: 'category_id' });
          } else { if (!o.category_id) fail('REQUIRED', { field: 'category_id' }); category(db, o.category_id); if (!o.description) fail('REQUIRED', { field: 'description' }); }
          const gross = require('./money').lineNet(o.qty, o.unit_price);
          if (o.line_discount > gross) fail('DISCOUNT_TOO_LARGE', { field: 'line_discount' });
          o.net = gross - o.line_discount; o.vat_rate = l.with_vat === false || l.with_vat === 0 ? 0 : rate; o.vat = vatOf(o.net, o.vat_rate); o.total = o.net + o.vat;
          net += o.net; vat += o.vat; return o;
        });
        if (d._lines.some(l => l.product_id && inv.product(db, l.product_id).type === 'product')) { d.warehouse_id = V.id(x.warehouse_id, 'warehouse_id'); inv.warehouse(db, d.warehouse_id); }
        if (net <= 0) fail('AMOUNT_POSITIVE', { field: 'lines' });
        d.net = net; d.vat = vat; d.vat_rate = vat ? rate : 0; d.total = net + vat;
        d.category_id = (d._lines.find(l => l.category_id) || {}).category_id || V.id(x.category_id, 'category_id', { req: false }) || db.val('SELECT id FROM expense_categories ORDER BY id LIMIT 1');
      } else {
        d.category_id = V.id(x.category_id, 'category_id'); category(db, d.category_id); d.net = V.money(x.net, 'net');
        const withVat = V.bool(x.with_vat);
        d.vat_rate = withVat ? rate : 0;
        d.vat = withVat ? (x.vat !== undefined && x.vat !== null && x.vat !== '' ? V.money(x.vat, 'vat', { min: 0 }) : vatOf(d.net, rate)) : 0;
        d.total = d.net + d.vat;
      }
      if (!d.memo) d.memo = d.ref_no ? `${d.ref_no}` : '';
      return d;
    },
    lines(core, d) {
      const db = core.db; const L = [];
      if (d.has_lines) {
        const inv = require('./inventory'); const invAcc = ledger.systemAccount(db, 'inventory'); const byAcc = new Map();
        const add = (acc, v) => byAcc.set(acc, (byAcc.get(acc) || 0) + v);
        for (const l of db.all('SELECT * FROM bill_lines WHERE bill_id=? ORDER BY pos', [d.id])) {
          const p = l.product_id ? inv.product(db, l.product_id) : null;
          if (p && p.type === 'product') add(invAcc, l.net); else add(category(db, l.category_id).account_id, l.net);
        }
        for (const [acc, v] of byAcc) L.push({ account_id: acc, debit: v, memo: d.memo });
      } else L.push({ account_id: category(db, d.category_id).account_id, debit: d.net, memo: d.memo });
      if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_in'), debit: d.vat, memo: d.memo });
      L.push({ account_id: supplier(db, d.supplier_id).account_id, credit: d.total, memo: d.memo });
      return L;
    },
    afterSave(core, id, x, d) {
      const db = core.db; db.run('DELETE FROM bill_lines WHERE bill_id=?', [id]);
      for (const l of (d && d._lines) || []) db.run('INSERT INTO bill_lines(bill_id,pos,product_id,category_id,description,unit,unit_factor,qty,unit_price,line_discount,net,vat_rate,vat,total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [id, l.pos, l.product_id, l.category_id, l.description, l.unit, l.unit_factor, l.qty, l.unit_price, l.line_discount, l.net, l.vat_rate, l.vat, l.total]);
    },
    afterPost(core, d) {
      if (!d.has_lines) return; const inv = require('./inventory'); const db = core.db;
      for (const l of db.all('SELECT * FROM bill_lines WHERE bill_id=? ORDER BY pos', [d.id])) {
        const p = l.product_id ? inv.product(db, l.product_id) : null;
        if (p && p.type === 'product') { inv.move(core, { date: d.date, product_id: p.id, warehouse_id: d.warehouse_id, qty: inv.baseQty(l.qty, l.unit_factor), value: l.net, kind: 'purchase', doc_type: 'bill', doc_id: d.id, line_id: l.id, entry_id: d.entry_id }); db.run('UPDATE products SET cost=? WHERE id=?', [require('./money').divRound(l.net * 1000, Math.max(1, inv.baseQty(l.qty, l.unit_factor))), p.id]); }
      }
    },
    canCancel(core, d) { if (core.db.val("SELECT COUNT(*) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id WHERE a.bill_id=? AND p.status='posted'", [d.id])) fail('BILL_HAS_PAYMENTS'); },
    afterCancel(core, d, date) { require('./inventory').reverseDocMoves(core, 'bill', d.id, date); },
    beforeDelete(core, d) { core.db.run('DELETE FROM bill_lines WHERE bill_id=?', [d.id]); },
    copyExtra(core, d, copy) { if (d.has_lines) { copy.lines = core.db.all('SELECT product_id, category_id, description, unit, qty, unit_price, line_discount, vat_rate FROM bill_lines WHERE bill_id=? ORDER BY pos', [d.id]).map(l => ({ ...l, with_vat: l.vat_rate > 0 })); delete copy.net; } },
  },

  transfer: {
    table: 'transfers', code: 'TR', module: 'cashboxes',
    normalize(core, x) {
      const d = { ...base(core, x), from_box_id: V.id(x.from_box_id, 'from_box_id'), to_box_id: V.id(x.to_box_id, 'to_box_id'), amount: V.money(x.amount, 'amount') };
      if (d.from_box_id === d.to_box_id) fail('SAME_BOX', { field: 'to_box_id' });
      box(core.db, d.from_box_id); box(core.db, d.to_box_id);
      return d;
    },
    lines(core, d) { return [{ account_id: box(core.db, d.to_box_id).account_id, debit: d.amount, memo: d.memo }, { account_id: box(core.db, d.from_box_id).account_id, credit: d.amount, memo: d.memo }]; },
  },

  opening: {
    table: 'openings', code: 'OB', module: 'cashboxes',
    normalize(core, x) {
      const d = { ...base(core, x), target: V.oneOf(x.target, ['box', 'supplier', 'employee'], 'target'), target_id: V.id(x.target_id, 'target_id'), amount: V.money(x.amount, 'amount') };
      ({ box, supplier, employee })[d.target](core.db, d.target_id);
      return d;
    },
    lines(core, d) {
      const db = core.db; const cap = ledger.systemAccount(db, 'opening_equity'); // all opening balances (boxes, suppliers, employees, stock, GL wizard) meet in one account
      if (d.target === 'box') return [{ account_id: box(db, d.target_id).account_id, debit: d.amount, memo: d.memo }, { account_id: cap, credit: d.amount, memo: d.memo }];
      if (d.target === 'supplier') return [{ account_id: cap, debit: d.amount, memo: d.memo }, { account_id: supplier(db, d.target_id).account_id, credit: d.amount, memo: d.memo }];
      return [{ account_id: employee(db, d.target_id).adv_account_id, debit: d.amount, memo: d.memo }, { account_id: cap, credit: d.amount, memo: d.memo }];
    },
  },

  advance: {
    table: 'advances', code: 'ADV', module: 'advances',
    normalize(core, x) {
      const d = { ...base(core, x), ...payFields(core, x), employee_id: V.id(x.employee_id, 'employee_id'), installments: V.int(x.installments, 'installments', { min: 1, max: 60 }), start_period: V.period(x.start_period, 'start_period') };
      employee(core.db, d.employee_id);
      d.installment = Math.ceil(d.amount / d.installments);
      return d;
    },
    lines(core, d) { return [{ account_id: employee(core.db, d.employee_id).adv_account_id, debit: d.amount, memo: d.memo }, { account_id: box(core.db, d.box_id).account_id, credit: d.amount, memo: d.memo }]; },
    canCancel(core, d) {
      const db = core.db;
      const used = db.val("SELECT COUNT(*) FROM payroll_advance_alloc x JOIN payroll_lines pl ON pl.id=x.payroll_line_id JOIN payrolls p ON p.id=pl.payroll_id WHERE x.advance_id=? AND p.status IN ('posted','draft')", [d.id])
        + db.val("SELECT COUNT(*) FROM receipts WHERE advance_id=? AND status='posted'", [d.id]);
      if (used) fail('ADVANCE_IN_USE');
    },
  },
  // payroll is registered by payroll.js (needs lines table)
};

function T(type) { return TYPES[type] || fail('BAD_TYPE'); }
function cols(d) { const o = {}; for (const [k, v] of Object.entries(d)) if (k !== 'id' && k[0] !== '_') o[k] = v; return o; }
const codeOf = (t, d) => (typeof t.code === 'function' ? t.code(d) : t.code);

function get(core, type, id) {
  const t = T(type); const d = core.db.get(`SELECT * FROM ${t.table} WHERE id=?`, [V.id(id, 'id')]);
  if (!d) fail('NOT_FOUND');
  return d;
}

/** Create or update a DRAFT. Posted/cancelled documents are immutable. */
function saveDraft(core, type, x) {
  const t = T(type); V.obj(x); const db = core.db;
  return db.tx(() => {
    const d = t.normalize(core, x);
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) {
      const cur = get(core, type, id);
      if (cur.status !== 'draft') fail('IMMUTABLE');
      const c = cols(d); const keys = Object.keys(c);
      db.run(`UPDATE ${t.table} SET ${keys.map(k => k + '=?').join(',')}, updated_at=? WHERE id=?`, [...keys.map(k => c[k]), core.nowISO(), id]);
      core.audit('update', type, id, c);
    } else {
      const c = { ...cols(d), status: 'draft', created_by: core.userId(), created_at: core.nowISO() };
      const keys = Object.keys(c);
      id = db.insert(`INSERT INTO ${t.table}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map(k => c[k]));
      core.audit('create', type, id, cols(d));
    }
    if (t.afterSave) t.afterSave(core, id, x, d);
    return id;
  });
}

function deleteDraft(core, type, id) {
  const t = T(type); const db = core.db;
  return db.tx(() => {
    const d = get(core, type, id);
    if (d.status !== 'draft') fail('IMMUTABLE');
    if (t.beforeDelete) t.beforeDelete(core, d);
    db.run(`DELETE FROM ${t.table} WHERE id=?`, [d.id]);
    try { db.run("UPDATE appointments SET status='cancelled',updated_at=? WHERE entity_type=? AND entity_id=? AND status='open'", [core.nowISO(), type, d.id]); } catch (_) { /* pre-v6 */ }
    core.audit('delete_draft', type, d.id);
  });
}

/** Post a draft: number + one balanced entry, all inside ONE transaction. */
function post(core, type, id) {
  const t = T(type); const db = core.db;
  return db.tx(() => {
    const d = get(core, type, id);
    if (d.status !== 'draft') fail('NOT_DRAFT');
    if (t.validatePost) t.validatePost(core, d);
    ledger.assertOpenDate(db, d.date);
    const number = nextNumber(core, codeOf(t, d), d.date);
    d.number = number;
    const lines = t.lines(core, d);
    const memo = `${number}${d.memo ? ' — ' + d.memo : ''}`;
    const eid = (t.noEntry && t.noEntry(d)) ? null : ledger.postEntry(core, { date: d.date, doc_type: type, doc_id: d.id, memo, lines });
    d.entry_id = eid;
    db.run(`UPDATE ${t.table} SET status='posted', number=?, entry_id=?, posted_by=?, posted_at=? WHERE id=? AND status='draft'`, [number, eid, core.userId(), core.nowISO(), d.id]);
    if (db.changes() !== 1) fail('CONCURRENT_CHANGE');
    if (t.afterPost) t.afterPost(core, d);
    core.audit('post', type, d.id, { number, entry_id: eid });
    return { id: d.id, number, entry_id: eid };
  });
}

function create(core, type, x, { post: doPost = true } = {}) {
  return core.db.tx(() => { const id = saveDraft(core, type, x); return doPost ? post(core, type, id) : { id }; });
}

/** Cancel a posted document with a reversal entry. */
function cancel(core, type, id, reason) {
  const t = T(type); const db = core.db;
  reason = V.str(reason, 'reason', { req: true, max: 300 });
  return db.tx(() => {
    const d = get(core, type, id);
    if (d.status !== 'posted') fail('NOT_POSTED');
    if (t.canCancel) t.canCancel(core, d);
    const date = core.today() > d.date ? core.today() : d.date;
    const rid = d.entry_id ? ledger.reverseEntry(core, d.entry_id, date, `إلغاء ${d.number} — ${reason}`) : null;
    db.run(`UPDATE ${t.table} SET status='cancelled', reversal_entry_id=?, cancelled_by=?, cancelled_at=?, cancel_reason=? WHERE id=? AND status='posted'`, [rid, core.userId(), core.nowISO(), reason, d.id]);
    if (db.changes() !== 1) fail('CONCURRENT_CHANGE');
    if (t.afterCancel) t.afterCancel(core, d, date);
    try { db.run("UPDATE appointments SET status='cancelled',updated_at=? WHERE entity_type=? AND entity_id=? AND status='open'", [core.nowISO(), type, d.id]); } catch (_) { /* pre-v6 */ }
    core.audit('cancel', type, d.id, { number: d.number, reason, reversal_entry_id: rid });
    return { id: d.id, reversal_entry_id: rid };
  });
}

/** Cancel + create a new draft copy for correction. */
function reissue(core, type, id, reason) {
  const t = T(type);
  return core.db.tx(() => {
    const d = get(core, type, id);
    cancel(core, type, id, reason);
    const copy = { ...d }; for (const k of ['id', 'number', 'status', 'entry_id', 'reversal_entry_id', 'created_by', 'created_at', 'updated_at', 'posted_by', 'posted_at', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'vat', 'total', 'installment', 'vat_rate']) delete copy[k];
    if (type === 'expense' || type === 'bill') { copy.with_vat = d.vat > 0; copy.vat = d.vat; }
    copy.date = d.date; delete copy.zatca_status; delete copy.uuid; delete copy.icv;
    if (t.copyExtra) t.copyExtra(core, d, copy);
    const nid = saveDraft(core, type, copy);
    core.audit('reissue', type, nid, { from: d.number });
    return { id: nid };
  });
}

function peek(core, type, date, x = {}) { return peekNumber(core, codeOf(T(type), x), date || core.today()); }

module.exports = { invoiceRemaining, billRemaining, customer, costCenter, TYPES, METHODS, get, saveDraft, deleteDraft, post, create, cancel, reissue, peek, payrollLineRemaining, advanceRemaining, workOrderPaid };
