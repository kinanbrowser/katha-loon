'use strict';
// List queries for the UI (filters + display joins). Read-only.
const { V } = require('./validate');
const { fail } = require('./errors');
const docs = require('./docs');

function filt(x, alias, { dateCol = 'date' } = {}) {
  const w = []; const p = [];
  if (x.status) { w.push(`${alias}.status=?`); p.push(V.oneOf(x.status, ['draft', 'posted', 'cancelled', 'new', 'design', 'printing', 'installation', 'delivered', 'sent', 'accepted', 'rejected', 'expired', 'converted'], 'status')); }
  if (x.from) { w.push(`${alias}.${dateCol}>=?`); p.push(V.date(x.from, 'from')); }
  if (x.to) { w.push(`${alias}.${dateCol}<=?`); p.push(V.date(x.to, 'to')); }
  return { w, p };
}
const LIMIT = 'LIMIT 1000';

function listDocs(core, type, x = {}) {
  V.obj(x); const db = core.db; const q = V.str(x.q, 'q', { max: 60 }); const like = '%' + q + '%';
  const { w, p } = filt(x, 'd');
  const add = (cond, ...vals) => { w.push(cond); p.push(...vals); };
  if (x.box_id) add('(d.box_id=? )', V.id(x.box_id, 'box_id'));
  if (x.supplier_id) add('d.supplier_id=?', V.id(x.supplier_id, 'supplier_id'));
  if (x.employee_id) add('d.employee_id=?', V.id(x.employee_id, 'employee_id'));
  if (x.category_id) add('d.category_id=?', V.id(x.category_id, 'category_id'));
  if (x.work_order_id) add('d.work_order_id=?', V.id(x.work_order_id, 'work_order_id'));
  if (x.method) add('d.method=?', V.oneOf(x.method, docs.METHODS, 'method'));
  const where = () => (w.length ? ' AND ' + w.join(' AND ') : '');
  switch (type) {
    case 'receipt':
      if (q) add("(d.number LIKE ? OR d.received_from LIKE ? OR d.memo LIKE ? OR wo.number LIKE ?)", like, like, like, like);
      if (x.customer_id) add('d.customer_id=?', V.id(x.customer_id, 'customer_id'));
      if (x.source) add('d.source=?', V.oneOf(x.source, ['income', 'employee', 'capital', 'customer'], 'source'));
      return db.all(`SELECT d.*, b.name box_name, wo.number wo_number, (SELECT name FROM customers WHERE id=d.customer_id) customer_name FROM receipts d JOIN cash_boxes b ON b.id=d.box_id LEFT JOIN work_orders wo ON wo.id=d.work_order_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'payment':
      if (q) add("(d.number LIKE ? OR d.paid_to LIKE ? OR d.memo LIKE ?)", like, like, like);
      if (x.purpose) add('d.purpose=?', V.oneOf(x.purpose, ['supplier', 'salary', 'expense', 'capital'], 'purpose'));
      return db.all(`SELECT d.*, b.name box_name, s.name supplier_name, c.name_ar cat_ar, c.name_en cat_en FROM payments d JOIN cash_boxes b ON b.id=d.box_id LEFT JOIN suppliers s ON s.id=d.supplier_id LEFT JOIN expense_categories c ON c.id=d.category_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'expense':
      if (q) add("(d.number LIKE ? OR d.vendor LIKE ? OR d.memo LIKE ? OR d.ref_no LIKE ?)", like, like, like, like);
      return db.all(`SELECT d.*, b.name box_name, s.name supplier_name, c.name_ar cat_ar, c.name_en cat_en FROM expenses d JOIN expense_categories c ON c.id=d.category_id LEFT JOIN cash_boxes b ON b.id=d.box_id LEFT JOIN suppliers s ON s.id=d.supplier_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'bill':
      if (q) add("(d.number LIKE ? OR d.ref_no LIKE ? OR d.memo LIKE ? OR s.name LIKE ?)", like, like, like, like);
      return db.all(`SELECT d.*, s.name supplier_name, c.name_ar cat_ar, c.name_en cat_en FROM supplier_bills d JOIN suppliers s ON s.id=d.supplier_id LEFT JOIN expense_categories c ON c.id=d.category_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'transfer':
      return db.all(`SELECT d.*, f.name from_name, t.name to_name FROM transfers d JOIN cash_boxes f ON f.id=d.from_box_id JOIN cash_boxes t ON t.id=d.to_box_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'opening':
      return db.all(`SELECT d.*, CASE d.target WHEN 'box' THEN (SELECT name FROM cash_boxes WHERE id=d.target_id) WHEN 'supplier' THEN (SELECT name FROM suppliers WHERE id=d.target_id) ELSE (SELECT name FROM employees WHERE id=d.target_id) END target_name FROM openings d WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'advance':
      if (q) add("(d.number LIKE ? OR e.name LIKE ? OR d.memo LIKE ?)", like, like, like);
      return db.all(`SELECT d.*, e.name employee_name, e.code employee_code, b.name box_name FROM advances d JOIN employees e ON e.id=d.employee_id JOIN cash_boxes b ON b.id=d.box_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p)
        .map(a => ({ ...a, remaining: docs.advanceRemaining(db, a.id).remaining }));
    case 'payroll':
      return db.all(`SELECT d.*, (SELECT COUNT(*) FROM payroll_lines WHERE payroll_id=d.id) employees,
        (SELECT COALESCE(SUM(amount),0) FROM payments pm JOIN payroll_lines pl ON pl.id=pm.payroll_line_id WHERE pl.payroll_id=d.id AND pm.status='posted') paid
        FROM payrolls d WHERE 1=1 ${where()} ORDER BY d.period DESC ${LIMIT}`, p);
    case 'work_order': {
      const f = filt(x, 'd'); const w2 = f.w, p2 = f.p;
      if (x.open) w2.push("d.status NOT IN ('delivered','cancelled')");
      if (x.employee_id) { w2.push('d.employee_id=?'); p2.push(V.id(x.employee_id, 'employee_id')); }
      if (q) { w2.push('(d.number LIKE ? OR d.customer_name LIKE ? OR d.title LIKE ? OR d.customer_phone LIKE ?)'); p2.push(like, like, like, like); }
      return db.all(`SELECT d.*, e.name employee_name, (SELECT COALESCE(SUM(amount),0) FROM receipts r WHERE r.work_order_id=d.id AND r.status='posted') paid, (SELECT COUNT(*) FROM work_order_tasks k WHERE k.work_order_id=d.id) tasks_total, (SELECT COUNT(*) FROM work_order_tasks k WHERE k.work_order_id=d.id AND k.done=1) tasks_done FROM work_orders d LEFT JOIN employees e ON e.id=d.employee_id WHERE 1=1 ${w2.length ? ' AND ' + w2.join(' AND ') : ''} ORDER BY d.id DESC ${LIMIT}`, p2)
        .map(r => ({ ...r, remaining: r.total - r.paid }));
    }
    case 'quotation': {
      const f = filt(x, 'd'); const w2 = f.w, p2 = f.p;
      if (q) { w2.push('(d.number LIKE ? OR d.customer_name LIKE ? OR d.title LIKE ?)'); p2.push(like, like, like); }
      return db.all(`SELECT d.*, w.number wo_number FROM quotations d LEFT JOIN work_orders w ON w.id=d.work_order_id WHERE 1=1 ${w2.length ? ' AND ' + w2.join(' AND ') : ''} ORDER BY d.id DESC ${LIMIT}`, p2);
    }
    case 'journal':
      if (q) add('(d.number LIKE ? OR d.memo LIKE ? OR d.ref LIKE ?)', like, like, like);
      return db.all(`SELECT d.*, (SELECT COUNT(*) FROM journal_doc_lines WHERE journal_id=d.id) lines FROM journals d WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    case 'stock':
      if (x.kind) add('d.kind=?', V.oneOf(x.kind, ['opening', 'adjustment', 'transfer'], 'kind'));
      if (q) add('(d.number LIKE ? OR d.memo LIKE ? OR d.reason LIKE ?)', like, like, like);
      return db.all(`SELECT d.*, w.name warehouse_name, t.name to_warehouse_name, (SELECT COUNT(*) FROM stock_doc_lines WHERE doc_id=d.id) lines FROM stock_docs d JOIN warehouses w ON w.id=d.warehouse_id LEFT JOIN warehouses t ON t.id=d.to_warehouse_id WHERE 1=1 ${where()} ORDER BY d.date DESC, d.id DESC ${LIMIT}`, p);
    default: fail('BAD_TYPE');
  }
}

/** One accounting document with display joins, its journal lines and audit trail. */
function getDoc(core, type, id) {
  const db = core.db; const d = docs.get(core, type, id);
  const name = (t, i, col = 'name') => (i ? (db.get(`SELECT ${col} AS n FROM ${t} WHERE id=?`, [i]) || {}).n : null);
  if (d.box_id) d.box_name = name('cash_boxes', d.box_id);
  if (d.supplier_id) d.supplier_name = name('suppliers', d.supplier_id);
  if (d.employee_id) d.employee_name = name('employees', d.employee_id);
  if (d.category_id) { const c = db.get('SELECT name_ar, name_en FROM expense_categories WHERE id=?', [d.category_id]); d.cat_ar = c.name_ar; d.cat_en = c.name_en; }
  if (d.work_order_id) { const w = db.get('SELECT number, title, total FROM work_orders WHERE id=?', [d.work_order_id]); d.wo_number = w.number; d.wo_title = w.title; d.wo_total = w.total; d.wo_paid = docs.workOrderPaid(db, d.work_order_id, d.status === 'posted' ? 0 : -1); }
  if (d.advance_id) d.advance_number = name('advances', d.advance_id, 'number');
  if (d.payroll_line_id) { const r = docs.payrollLineRemaining(db, d.payroll_line_id); d.payroll_period = db.val('SELECT period FROM payrolls WHERE id=?', [r.line.payroll_id]); d.payroll_net = r.line.net; d.payroll_paid = r.paid; }
  if (type === 'transfer') { d.from_name = name('cash_boxes', d.from_box_id); d.to_name = name('cash_boxes', d.to_box_id); }
  if (type === 'opening') d.target_name = name({ box: 'cash_boxes', supplier: 'suppliers', employee: 'employees' }[d.target], d.target_id);
  if (type === 'advance') Object.assign(d, (({ deducted, repaid, remaining }) => ({ deducted, repaid, remaining }))(docs.advanceRemaining(db, d.id)));
  if (d.customer_id && type === 'receipt') { const c = db.get('SELECT code, name FROM customers WHERE id=?', [d.customer_id]); d.customer_name = c.name; d.customer_code = c.code; d.allocations = db.all('SELECT a.invoice_id, a.amount, s.number, s.date, s.total FROM receipt_allocations a JOIN sales_invoices s ON s.id=a.invoice_id WHERE a.receipt_id=? ORDER BY s.date', [d.id]); }
  if (type === 'payment' && d.purpose === 'supplier') d.allocations = db.all('SELECT a.bill_id, a.amount, b.number, b.ref_no, b.date, b.total FROM payment_allocations a JOIN supplier_bills b ON b.id=a.bill_id WHERE a.payment_id=? ORDER BY b.date', [d.id]);
  if (type === 'bill') { d.lines = db.all('SELECT l.*, p.sku, p.name_ar product_name, c.name_ar cat_ar, c.name_en cat_en FROM bill_lines l LEFT JOIN products p ON p.id=l.product_id LEFT JOIN expense_categories c ON c.id=l.category_id WHERE bill_id=? ORDER BY pos', [d.id]); if (d.warehouse_id) d.warehouse_name = name('warehouses', d.warehouse_id); if (d.status === 'posted') Object.assign(d, (({ paid, remaining }) => ({ paid, remaining }))(docs.billRemaining(db, d.id))); }
  if (type === 'journal') d.lines = db.all('SELECT l.*, a.code, a.name_ar, a.name_en, c.code cc_code, c.name_ar cc_ar, c.name_en cc_en FROM journal_doc_lines l JOIN accounts a ON a.id=l.account_id LEFT JOIN cost_centers c ON c.id=l.cost_center_id WHERE journal_id=? ORDER BY pos', [d.id]);
  if (type === 'stock') { d.lines = db.all('SELECT l.*, p.sku, p.name_ar, p.name_en, p.unit FROM stock_doc_lines l JOIN products p ON p.id=l.product_id WHERE doc_id=? ORDER BY pos', [d.id]); d.warehouse_name = name('warehouses', d.warehouse_id); if (d.to_warehouse_id) d.to_warehouse_name = name('warehouses', d.to_warehouse_id); }
  if (d.cost_center_id) d.cost_center_name = name('cost_centers', d.cost_center_id, 'name_ar');
  d.attachments = db.all('SELECT id, filename, mime, size, created_at FROM attachments WHERE entity=? AND entity_id=? ORDER BY id', [type, d.id]);
  d.entries = db.all('SELECT * FROM journal_entries WHERE doc_type=? AND doc_id=? ORDER BY id', [type, d.id]).map(e => ({ ...e, lines: db.all('SELECT l.*, a.code, a.name_ar, a.name_en FROM journal_lines l JOIN accounts a ON a.id=l.account_id WHERE entry_id=? ORDER BY l.id', [e.id]) }));
  d.audit = db.all('SELECT a.ts, a.action, a.details, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity=? AND a.entity_id=? ORDER BY a.id', [type, d.id]);
  d.created_by_name = name('users', d.created_by); d.posted_by_name = name('users', d.posted_by); d.cancelled_by_name = name('users', d.cancelled_by);
  return d;
}

function supplierProfile(core, id) {
  const db = core.db; const s = db.get('SELECT * FROM suppliers WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
  s.balance = -db.val('SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=?', [s.account_id]);
  s.bills = db.all("SELECT id, number, date, ref_no, memo, total, status FROM supplier_bills WHERE supplier_id=? ORDER BY date DESC, id DESC LIMIT 50", [s.id]);
  s.payments = db.all("SELECT id, number, date, amount, method, memo, status FROM payments WHERE supplier_id=? ORDER BY date DESC, id DESC LIMIT 50", [s.id]);
  s.totals = db.get("SELECT COALESCE(SUM(l.credit),0) purchases, COALESCE(SUM(l.debit),0) payments FROM journal_lines l WHERE l.account_id=?", [s.account_id]);
  return s;
}
function employeeProfile(core, id) {
  const db = core.db; const e = db.get('SELECT * FROM employees WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
  e.adv_balance = db.val('SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=?', [e.adv_account_id]);
  e.advances = listDocs(core, 'advance', { employee_id: e.id }).filter(a => a.status !== 'draft' || true);
  e.payroll = db.all(`SELECT p.id payroll_id, p.period, p.status, pl.*, (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted') paid FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id WHERE pl.employee_id=? AND p.status<>'cancelled' ORDER BY p.period DESC LIMIT 24`, [e.id]);
  e.work_orders = db.all("SELECT id, number, title, status, due_date FROM work_orders WHERE employee_id=? AND status NOT IN ('delivered','cancelled') ORDER BY due_date", [e.id]);
  return e;
}

function journalOf(core, type, id) {
  const db = core.db;
  return db.all('SELECT * FROM journal_entries WHERE doc_type=? AND doc_id=? ORDER BY id', [type, id]).map(e => ({ ...e, lines: db.all('SELECT l.*, a.code, a.name_ar, a.name_en FROM journal_lines l JOIN accounts a ON a.id=l.account_id WHERE entry_id=? ORDER BY l.id', [e.id]) }));
}
function auditOf(core, type, id) { return core.db.all('SELECT a.ts, a.action, a.details, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity=? AND a.entity_id=? ORDER BY a.id', [type, id]); }
/** Audit log viewer with filters (user, action, entity, date range, free text). */
function auditList(core, x = {}) {
  V.obj(x); const w = []; const p = [];
  if (x.user_id) { w.push('a.user_id=?'); p.push(V.id(x.user_id, 'user_id')); }
  if (x.action) { w.push('a.action=?'); p.push(V.str(x.action, 'action', { max: 40 })); }
  if (x.entity) { w.push('a.entity=?'); p.push(V.str(x.entity, 'entity', { max: 40 })); }
  if (x.from) { w.push('a.ts>=?'); p.push(V.date(x.from, 'from')); }
  if (x.to) { w.push('a.ts<?'); const d = new Date(V.date(x.to, 'to') + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); p.push(d.toISOString().slice(0, 10)); }
  if (x.q) { w.push('(a.details LIKE ? OR a.action LIKE ? OR u.name LIKE ?)'); const l = '%' + V.str(x.q, 'q', { max: 60 }) + '%'; p.push(l, l, l); }
  const limit = Math.min(2000, Number(x.limit) || 300);
  const rows = core.db.all(`SELECT a.*, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${limit}`, p);
  return { rows, actions: core.db.all('SELECT DISTINCT action FROM audit_log ORDER BY action').map(r => r.action), entities: core.db.all('SELECT DISTINCT entity FROM audit_log WHERE entity IS NOT NULL ORDER BY entity').map(r => r.entity) };
}
/** Open (unpaid) supplier bills for payment allocation. */
function openBills(core, supplierId, excludePaymentId) {
  const db = core.db;
  return db.all("SELECT id, number, ref_no, date, due_date, total FROM supplier_bills WHERE supplier_id=? AND status='posted' ORDER BY date, id", [supplierId])
    .map(b => ({ ...b, ...(({ paid, remaining }) => ({ paid, remaining }))(docs.billRemaining(db, b.id, { excludePaymentId: Number(excludePaymentId) || 0 })) })).filter(b => b.remaining > 0);
}
module.exports = { listDocs, getDoc, supplierProfile, employeeProfile, journalOf, auditOf, auditList, openBills };
