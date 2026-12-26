'use strict';
// Reports — every figure is derived from the ledger or from posted documents.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const payroll = require('./payroll');

const DOC_TABLES = { receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'supplier_bills', transfer: 'transfers', opening: 'openings', advance: 'advances', payroll: 'payrolls', invoice: 'sales_invoices', stock: 'stock_docs', journal: 'journals' };
const docRef = (db, type, id) => { if (type === 'closing') return (db.get('SELECT name FROM fiscal_years WHERE id=?', [id]) || {}).name || ''; const t = DOC_TABLES[type]; return t ? ((db.get(`SELECT number FROM ${t} WHERE id=?`, [id]) || {}).number || '') : ''; };
const MOVABLE = ['receipt', 'payment', 'expense', 'bill', 'transfer', 'opening', 'advance', 'payroll', 'invoice', 'stock', 'journal'];

function range(x) { V.obj(x); const from = V.date(x.from, 'from', { req: false }); const to = V.date(x.to, 'to', { req: false }); if (from && to && from > to) fail('BAD_RANGE'); return { from, to }; }

/** Ledger lines of one account in a period with opening & running balance. sign=+1 debit-positive, -1 credit-positive. */
function accountLedger(db, accountId, { from, to }, sign) {
  const opening = from ? sign * ledger.balance(db, accountId, { before: from }) : 0;
  const p = [accountId]; let w = '';
  if (from) { w += ' AND e.date>=?'; p.push(from); }
  if (to) { w += ' AND e.date<=?'; p.push(to); }
  const rows = db.all(`SELECT e.id entry_id, e.date, e.doc_type, e.doc_id, e.is_reversal, e.memo emo, l.memo lmo, l.debit, l.credit
     FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? ${w} ORDER BY e.date, e.id, l.id`, p);
  let bal = opening, td = 0, tc = 0;
  for (const r of rows) {
    r.ref = docRef(db, r.doc_type, r.doc_id);
    r.description = r.is_reversal ? r.emo : (r.lmo || r.emo);
    bal += sign * (r.debit - r.credit); r.balance = bal; td += r.debit; tc += r.credit;
  }
  return { opening, rows, total_debit: td, total_credit: tc, closing: bal };
}

function supplierStatement(core, x) {
  const db = core.db; const r = range(x);
  const s = db.get('SELECT * FROM suppliers WHERE id=?', [V.id(x.supplier_id, 'supplier_id')]) || fail('NOT_FOUND');
  return { supplier: s, ...r, ...accountLedger(db, s.account_id, r, -1) };
}
function advanceStatement(core, x) {
  const db = core.db; const r = range(x);
  const e = db.get('SELECT * FROM employees WHERE id=?', [V.id(x.employee_id, 'employee_id')]) || fail('NOT_FOUND');
  const adv = db.all("SELECT id, number, date, amount, installments, installment, start_period, status FROM advances WHERE employee_id=? AND status<>'draft' ORDER BY date, id", [e.id]);
  const docs = require('./docs');
  for (const a of adv) Object.assign(a, (({ deducted, repaid, remaining }) => ({ deducted, repaid, remaining }))(docs.advanceRemaining(db, a.id)));
  return { employee: e, advances: adv, ...r, ...accountLedger(db, e.adv_account_id, r, 1) };
}
function boxMovements(core, x) {
  const db = core.db; const r = range(x);
  const b = db.get('SELECT * FROM cash_boxes WHERE id=?', [V.id(x.box_id, 'box_id')]) || fail('NOT_FOUND');
  return { box: b, ...r, ...accountLedger(db, b.account_id, r, 1) };
}

function supplierBalances(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const rows = db.all('SELECT * FROM suppliers ORDER BY code').map(s => {
    const opening = from ? -ledger.balance(db, s.account_id, { before: from }) : 0;
    const p = [s.account_id]; let w = '';
    if (from) { w += ' AND e.date>=?'; p.push(from); } if (to) { w += ' AND e.date<=?'; p.push(to); }
    const t = db.get(`SELECT COALESCE(SUM(l.credit),0) c, COALESCE(SUM(l.debit),0) d FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? ${w}`, p);
    return { id: s.id, code: s.code, name: s.name, phone: s.phone, active: s.active, opening, purchases: t.c, payments: t.d, balance: opening + t.c - t.d };
  }).filter(r => r.active || r.balance || r.purchases || r.payments);
  const tot = rows.reduce((a, r) => ({ opening: a.opening + r.opening, purchases: a.purchases + r.purchases, payments: a.payments + r.payments, balance: a.balance + r.balance }), { opening: 0, purchases: 0, payments: 0, balance: 0 });
  return { from, to, rows, totals: tot };
}

function expensesReport(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const catId = V.id(x.category_id, 'category_id', { req: false });
  const p = []; let w = '';
  if (from) { w += ' AND e.date>=?'; p.push(from); } if (to) { w += ' AND e.date<=?'; p.push(to); }
  if (catId) { w += ' AND c.id=?'; p.push(catId); }
  const rows = db.all(`SELECT e.date, e.doc_type, e.doc_id, e.is_reversal, e.memo emo, l.memo lmo, l.debit - l.credit AS amount, c.id category_id, c.name_ar, c.name_en
      FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN expense_categories c ON c.account_id=l.account_id WHERE 1=1 ${w} ORDER BY e.date, e.id`, p);
  for (const r of rows) { r.ref = docRef(db, r.doc_type, r.doc_id); r.description = r.is_reversal ? r.emo : (r.lmo || r.emo); }
  const byCat = {};
  for (const r of rows) { const k = r.category_id; byCat[k] = byCat[k] || { category_id: k, name_ar: r.name_ar, name_en: r.name_en, amount: 0, count: 0 }; byCat[k].amount += r.amount; byCat[k].count++; }
  const vatIn = ledger.systemAccount(db, 'vat_in');
  const pv = [vatIn]; let wv = '';
  if (from) { wv += ' AND e.date>=?'; pv.push(from); } if (to) { wv += ' AND e.date<=?'; pv.push(to); }
  const vat = db.val(`SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? ${wv}`, pv);
  const categories = Object.values(byCat).sort((a, b) => b.amount - a.amount);
  return { from, to, rows, categories, total: rows.reduce((s, r) => s + r.amount, 0), vat_input: catId ? null : vat };
}

function workOrdersReport(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const status = x.status ? V.oneOf(x.status, ['new', 'design', 'printing', 'installation', 'delivered', 'cancelled', 'open'], 'status') : null;
  const p = []; let w = '';
  if (from) { w += ' AND w.date>=?'; p.push(from); } if (to) { w += ' AND w.date<=?'; p.push(to); }
  if (status === 'open') w += " AND w.status NOT IN ('delivered','cancelled')"; else if (status) { w += ' AND w.status=?'; p.push(status); }
  const rows = db.all(`SELECT w.id, w.number, w.date, w.due_date, w.customer_name, w.title, w.status, w.total, e.name employee_name,
     (SELECT COALESCE(SUM(amount),0) FROM receipts r WHERE r.work_order_id=w.id AND r.status='posted') paid
     FROM work_orders w LEFT JOIN employees e ON e.id=w.employee_id WHERE 1=1 ${w} ORDER BY w.date, w.id`, p);
  for (const r of rows) r.remaining = r.total - r.paid;
  const totals = rows.reduce((a, r) => ({ total: a.total + (r.status === 'cancelled' ? 0 : r.total), paid: a.paid + r.paid, remaining: a.remaining + (r.status === 'cancelled' ? 0 : r.remaining) }), { total: 0, paid: 0, remaining: 0 });
  return { from, to, status, rows, totals };
}
function quotationsReport(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const p = []; let w = '';
  if (from) { w += ' AND q.date>=?'; p.push(from); } if (to) { w += ' AND q.date<=?'; p.push(to); }
  if (x.status) { w += ' AND q.status=?'; p.push(V.oneOf(x.status, ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted', 'cancelled'], 'status')); }
  const rows = db.all(`SELECT q.id, q.number, q.date, q.valid_until, q.customer_name, q.title, q.status, q.subtotal, q.vat, q.total, w.number wo_number FROM quotations q LEFT JOIN work_orders w ON w.id=q.work_order_id WHERE 1=1 ${w} ORDER BY q.date, q.id`, p);
  const totals = rows.reduce((a, r) => ({ subtotal: a.subtotal + r.subtotal, vat: a.vat + r.vat, total: a.total + r.total }), { subtotal: 0, vat: 0, total: 0 });
  const converted = rows.filter(r => r.status === 'converted').length;
  return { from, to, rows, totals, conversion: rows.length ? Math.round(converted * 1000 / rows.length) / 10 : 0 };
}

function generalJournal(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const p = []; let w = '';
  if (from) { w += ' AND date>=?'; p.push(from); } if (to) { w += ' AND date<=?'; p.push(to); }
  const entries = db.all(`SELECT * FROM journal_entries WHERE 1=1 ${w} ORDER BY date, id`, p);
  let td = 0, tc = 0;
  for (const e of entries) {
    e.ref = docRef(db, e.doc_type, e.doc_id);
    e.lines = db.all('SELECT l.debit, l.credit, l.memo, a.code, a.name_ar, a.name_en FROM journal_lines l JOIN accounts a ON a.id=l.account_id WHERE l.entry_id=? ORDER BY l.id', [e.id]);
    for (const l of e.lines) { td += l.debit; tc += l.credit; }
  }
  return { from, to, entries, total_debit: td, total_credit: tc };
}

function trialBalance(core, x = {}) {
  const db = core.db; const to = V.date(x.to, 'to', { req: false });
  const p = []; let w = ''; if (to) { w = ' AND e.date<=?'; p.push(to); }
  const rows = db.all(`SELECT a.id, a.code, a.name_ar, a.name_en, a.type, a.kind,
      COALESCE((SELECT SUM(l.debit) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=a.id ${w}),0) debit,
      COALESCE((SELECT SUM(l.credit) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=a.id ${w}),0) credit
    FROM accounts a WHERE a.is_group=0 ORDER BY a.code`, [...p, ...p]).filter(r => r.debit || r.credit);
  let bd = 0, bc = 0, td = 0, tc = 0;
  for (const r of rows) { const b = r.debit - r.credit; r.bal_debit = b > 0 ? b : 0; r.bal_credit = b < 0 ? -b : 0; bd += r.bal_debit; bc += r.bal_credit; td += r.debit; tc += r.credit; }
  return { to, rows, total_debit: td, total_credit: tc, bal_debit: bd, bal_credit: bc, balanced: td === tc && bd === bc };
}

function payrollSheet(core, x) { return payroll.getPayroll(core, V.id(x.payroll_id, 'payroll_id')); }

module.exports = { docRef, range, accountLedger, DOC_TABLES, MOVABLE, supplierStatement, advanceStatement, boxMovements, supplierBalances, expensesReport, workOrdersReport, quotationsReport, generalJournal, trialBalance, payrollSheet };
