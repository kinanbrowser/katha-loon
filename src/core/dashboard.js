'use strict';
const ledger = require('./ledger');
const { fuzzyLike } = require('../shared/arabic');

function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

function dashboard(core) {
  const db = core.db; const today = core.today(); const month = today.slice(0, 7);
  const boxes = db.all('SELECT b.id, b.name, b.kind, (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=b.account_id) bal FROM cash_boxes b WHERE b.active=1 ORDER BY b.is_default DESC, b.id');
  const cash = boxes.reduce((s, b) => s + b.bal, 0);
  const yest = (() => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
  const cashYesterday = db.val("SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.kind IN ('cash','bank') AND e.date<=?", [yest]);
  const rcToday = db.get("SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM receipts WHERE status='posted' AND date=?", [today]);
  const expMonth = (m) => db.val("SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.type='expense' AND substr(e.date,1,7)=?", [m]);
  const prevMonth = (() => { const d = new Date(month + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  const openWo = db.get("SELECT COUNT(*) n, SUM(CASE WHEN due_date IS NOT NULL AND due_date<? THEN 1 ELSE 0 END) late FROM work_orders WHERE status NOT IN ('delivered','cancelled')", [today]);
  const sup = db.get("SELECT COALESCE(SUM(b),0) s, COUNT(*) n FROM (SELECT (SELECT COALESCE(SUM(credit-debit),0) FROM journal_lines WHERE account_id=s.account_id) b FROM suppliers s) WHERE b>0");
  const pr = db.get("SELECT id, status, gross, net, (SELECT COUNT(*) FROM payroll_lines WHERE payroll_id=payrolls.id) n FROM payrolls WHERE period=? AND status IN ('draft','posted')", [month]);
  const emps = db.val('SELECT COUNT(*) FROM employees WHERE active=1');
  const estSalaries = db.val('SELECT COALESCE(SUM(basic+allowances),0) FROM employees WHERE active=1');

  const months = [];
  const base = new Date(month + '-15T00:00:00Z');
  for (let i = 5; i >= 0; i--) { const d = new Date(base); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
  const chart = months.map(m => ({
    month: m,
    receipts: db.val("SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.kind IN ('cash','bank') AND e.doc_type='receipt' AND substr(e.date,1,7)=?", [m]),
    expenses: expMonth(m),
  }));
  const st = {}; for (const r of db.all('SELECT status, COUNT(*) n FROM work_orders GROUP BY status')) st[r.status] = r.n;
  st.delivered_month = db.val("SELECT COUNT(*) FROM work_orders WHERE status='delivered' AND substr(COALESCE(delivered_at, updated_at, date),1,7)=?", [month]);
  const recent = db.all(`SELECT * FROM (
      SELECT 'receipt' type, id, number, date, received_from party, memo, amount, status, created_at FROM receipts
      UNION ALL SELECT 'payment', id, number, date, paid_to, memo, amount, status, created_at FROM payments
      UNION ALL SELECT 'expense', id, number, date, vendor, memo, total, status, created_at FROM expenses
      UNION ALL SELECT 'bill', b.id, b.number, b.date, s.name, b.memo, b.total, b.status, b.created_at FROM supplier_bills b JOIN suppliers s ON s.id=b.supplier_id
      UNION ALL SELECT 'invoice', s.id, s.number, s.date, s.buyer_name, s.memo, s.total, s.status, s.created_at FROM sales_invoices s
      UNION ALL SELECT 'advance', a.id, a.number, a.date, e.name, a.memo, a.amount, a.status, a.created_at FROM advances a JOIN employees e ON e.id=a.employee_id
    ) ORDER BY created_at DESC, id DESC LIMIT 8`);
  const advOpen = db.val("SELECT COUNT(*) FROM employees e WHERE (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=e.adv_account_id) > 0");
  // ---- v2 widgets
  const q = Math.floor((+month.slice(5, 7) - 1) / 3) + 1; const qPeriod = `${month.slice(0, 4)}-Q${q}`;
  const R2 = require('./reports2');
  const vq = R2.vatData(core, R2.presetRange({ period: qPeriod }));
  const salesM = m => db.val("SELECT COALESCE(SUM(CASE kind WHEN 'credit' THEN -taxable ELSE taxable END),0) FROM sales_invoices WHERE status='posted' AND substr(date,1,7)=?", [m]);
  const cogsM = m => db.val("SELECT COALESCE(SUM(CASE kind WHEN 'credit' THEN -cogs ELSE cogs END),0) FROM sales_invoices WHERE status='posted' AND substr(date,1,7)=?", [m]);
  const ar = ledger.groupBalance(db, '1103'); const ap = -ledger.groupBalance(db, '2101');
  const overdueAr = db.all("SELECT id FROM sales_invoices WHERE status='posted' AND kind<>'credit' AND due_date IS NOT NULL AND due_date<?", [today]).reduce((a, r) => a + Math.max(0, require('./docs').invoiceRemaining(db, r.id).remaining), 0);
  const low = require('./inventory').listProducts(core, { low: true }).slice(0, 6).map(p => ({ id: p.id, sku: p.sku, name_ar: p.name_ar, name_en: p.name_en, qty: p.stock_qty, min: p.min_stock, unit: p.unit }));
  const lowCount = require('./inventory').listProducts(core, { low: true }).length;
  const lateWo = db.all("SELECT id, number, title, customer_name, due_date, status, priority FROM work_orders WHERE status NOT IN ('delivered','cancelled') AND due_date IS NOT NULL AND due_date<? ORDER BY due_date LIMIT 6", [today]);
  const zatca = Object.fromEntries(db.all('SELECT status, COUNT(*) n FROM zatca_docs GROUP BY status').map(r => [r.status, r.n]));
  const salesChart = months.map(m => ({ month: m, sales: salesM(m), expenses: expMonth(m) }));
  const v2 = {
    sales_month: salesM(month), sales_prev: salesM(prevMonth), gross_profit: salesM(month) - cogsM(month),
    receivables: ar, receivables_overdue: overdueAr, payables: ap,
    vat_quarter: { period: qPeriod, output: vq.salesVat, input: vq.purVat, due: vq.due, from: R2.presetRange({ period: qPeriod }).from, to: R2.presetRange({ period: qPeriod }).to },
    low_stock: low, low_stock_count: lowCount, late_wo: lateWo, zatca, sales_chart: salesChart,
    invoices_month: db.val("SELECT COUNT(*) FROM sales_invoices WHERE status='posted' AND kind='invoice' AND substr(date,1,7)=?", [month]),
  };
  return {
    today, month, boxes, v2,
    kpi: {
      cash, cash_delta: cash - cashYesterday,
      receipts_today: rcToday.s, receipts_today_count: rcToday.n,
      expenses_month: expMonth(month), expenses_prev: expMonth(prevMonth),
      open_wo: openWo.n || 0, late_wo: openWo.late || 0,
      supplier_dues: sup.s, supplier_dues_count: sup.n,
      salaries_month: pr ? pr.gross : estSalaries, salaries_status: pr ? pr.status : 'none', employees: emps,
    },
    chart, wo_status: st, recent,
    badges: { invoices: db.val("SELECT COUNT(*) FROM sales_invoices WHERE status='draft'") + (zatca.rejected || 0), work_orders: openWo.n || 0, quotations: db.val("SELECT COUNT(*) FROM quotations WHERE status IN ('draft','sent')"), advances: advOpen },
  };
}

// Global search (Ctrl+K). Matching runs on Arabic-normalised text (norm_ar SQL function) and accepts the query's characters
// in order with gaps (fuzzy, like the palette's scorer); the renderer ranks and highlights. Each group returns its newest rows.
function search(core, q) {
  q = String(q || '').trim().slice(0, 60); if (q.length < 1) return [];
  const db = core.db; const like = fuzzyLike(q); const out = [];
  const N = cols => '(' + cols.map(c => `norm_ar(${c}) LIKE ?1 ESCAPE '\\'`).join(' OR ') + ')';
  const add = (type, rows) => { for (const r of rows) out.push({ type, ...r }); };
  add('work_order', db.all(`SELECT id, number, customer_name AS title, title AS sub, status FROM work_orders WHERE ${N(['number', 'customer_name', 'title', 'customer_phone'])} ORDER BY id DESC LIMIT 12`, [like]));
  add('quotation', db.all(`SELECT id, number, customer_name AS title, title AS sub, status FROM quotations WHERE ${N(['number', 'customer_name', 'title'])} ORDER BY id DESC LIMIT 10`, [like]));
  add('receipt', db.all(`SELECT id, number, received_from AS title, memo AS sub, status, amount FROM receipts WHERE ${N(['number', 'received_from', 'memo'])} ORDER BY id DESC LIMIT 10`, [like]));
  add('payment', db.all(`SELECT id, number, paid_to AS title, memo AS sub, status, amount FROM payments WHERE ${N(['number', 'paid_to', 'memo'])} ORDER BY id DESC LIMIT 10`, [like]));
  add('expense', db.all(`SELECT id, number, vendor AS title, memo AS sub, status, total AS amount FROM expenses WHERE ${N(['number', 'vendor', 'memo'])} ORDER BY id DESC LIMIT 8`, [like]));
  add('supplier', db.all(`SELECT id, code AS number, name AS title, phone AS sub FROM suppliers WHERE ${N(['name', 'code', 'phone', 'vat_no'])} LIMIT 10`, [like]));
  add('invoice', db.all(`SELECT s.id, s.number, s.buyer_name AS title, s.kind AS sub, s.status, s.total AS amount FROM sales_invoices s WHERE ${N(['s.number', 's.buyer_name', 's.memo'])} OR s.uuid=?2 ORDER BY id DESC LIMIT 12`, [like, q]));
  add('customer', db.all(`SELECT id, code AS number, name AS title, COALESCE(phone, vat_no) AS sub FROM customers WHERE ${N(['name', 'name_en', 'code', 'phone', 'vat_no'])} LIMIT 10`, [like]));
  add('product', db.all(`SELECT id, sku AS number, name_ar AS title, barcode AS sub FROM products WHERE ${N(['name_ar', 'name_en', 'sku'])} OR barcode=?2 LIMIT 10`, [like, q]));
  try { add('task', db.all(`SELECT id, number, title, status FROM tasks WHERE ${N(['number', 'title', 'notes'])} ORDER BY id DESC LIMIT 10`, [like])); } catch (_) { /* pre-v6 */ }
  add('employee', db.all(`SELECT id, code AS number, name AS title, job AS sub FROM employees WHERE ${N(['name', 'code', 'phone'])} LIMIT 10`, [like]));
  return out.slice(0, 100);
}

module.exports = { dashboard, search, monthKey };
