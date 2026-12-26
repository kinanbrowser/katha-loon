'use strict';
// Reports hub (v2). Every report returns one generic, printable/exportable spec:
// { name, category, params, subtitle, sections:[{title, columns:[{k,l,t}], rows, total}], summary:[{l,v,t,hl}] }
// Column types: text | date | money | qty | int | pct | code. Labels are i18n keys (rc.*). All figures derive from the ledger / posted documents.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const R1 = require('./reports');
const { divRound } = require('./money');

const range = x => R1.range(x || {});
const col = (k, t = 'text', l) => ({ k, t, l: l || 'rc.' + k });
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
const within = (w, p, alias, { from, to }, dateCol = 'date') => { if (from) { w.push(`${alias}.${dateCol}>=?`); p.push(from); } if (to) { w.push(`${alias}.${dateCol}<=?`); p.push(to); } };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const sign = k => (k === 'credit' ? -1 : 1);

// ======================= VAT =======================
// KSA VAT return boxes: 1 standard-rated sales, 2 sales to citizens (private health/education), 3 zero-rated domestic, 4 exports, 5 exempt,
// 6 total sales; 7 standard-rated domestic purchases, 8 imports (customs), 9 imports (reverse charge), 10 zero-rated purchases, 11 exempt purchases,
// 12 total purchases; 13 net VAT due for the period; 14 corrections from previous periods; 15 VAT credit carried forward.
function salesBox(cat, code) {
  if (cat === 'S') return 1;
  if (cat === 'Z') { if (code === 'VATEX-SA-EDU' || code === 'VATEX-SA-HEA') return 2; if (/^VATEX-SA-(32|33|34)/.test(code || '')) return 4; return 3; }
  return 5;
}
function vatData(core, x) {
  const db = core.db; const { from, to } = range(x);
  const box = n => ({ box: n, amount: 0, adjust: 0, vat: 0 });
  const boxes = Object.fromEntries([1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map(n => [n, box(n)]));
  const w = ["s.status IN ('posted','cancelled')"]; const p = []; within(w, p, 's', { from, to });
  const detail = [];
  for (const s of db.all(`SELECT s.id, s.number, s.date, s.kind, s.inv_type, s.buyer_name, s.buyer_vat, s.status FROM sales_invoices s WHERE ${w.join(' AND ')} AND s.status='posted' ORDER BY s.date, s.id`, p)) {
    const lines = db.all('SELECT vat_cat, exempt_code, SUM(net) net, SUM(vat) vat FROM sales_invoice_lines WHERE invoice_id=? GROUP BY vat_cat, exempt_code', [s.id]);
    let net = 0, vat = 0;
    for (const l of lines) {
      const b = boxes[salesBox(l.vat_cat, l.exempt_code)];
      if (s.kind === 'credit') { b.adjust -= l.net; b.vat -= l.vat; } else { b.amount += l.net; b.vat += l.vat; }
      net += sign(s.kind) * l.net; vat += sign(s.kind) * l.vat;
    }
    detail.push({ side: 'sales', ref: s.number, date: s.date, type: s.kind === 'invoice' ? s.inv_type : s.kind, party: s.buyer_name, vat_no: s.buyer_vat || '', net, vat, total: net + vat });
  }
  // legacy VAT-inclusive income receipts (v1)
  const rw = ["r.status='posted'", 'r.vat>0']; const rp = []; within(rw, rp, 'r', { from, to });
  for (const r of db.all(`SELECT r.number, r.date, r.amount, r.vat, r.received_from FROM receipts r WHERE ${rw.join(' AND ')}`, rp)) { boxes[1].amount += r.amount - r.vat; boxes[1].vat += r.vat; detail.push({ side: 'sales', ref: r.number, date: r.date, type: 'receipt', party: r.received_from, vat_no: '', net: r.amount - r.vat, vat: r.vat, total: r.amount }); }
  // purchases: bills (lines or header), expenses, VAT-inclusive payments
  const bw = ["b.status='posted'"]; const bp = []; within(bw, bp, 'b', { from, to });
  for (const b of db.all(`SELECT b.*, s.name sname, s.vat_no svat FROM supplier_bills b JOIN suppliers s ON s.id=b.supplier_id WHERE ${bw.join(' AND ')} ORDER BY b.date, b.id`, bp)) {
    if (b.has_lines) for (const l of db.all('SELECT net, vat FROM bill_lines WHERE bill_id=?', [b.id])) { const bx = boxes[l.vat ? 7 : 11]; bx.amount += l.net; bx.vat += l.vat; }
    else { const bx = boxes[b.vat ? 7 : 11]; bx.amount += b.net; bx.vat += b.vat; }
    detail.push({ side: 'purchases', ref: b.number, date: b.date, type: 'bill', party: b.sname, vat_no: b.svat || '', net: b.net, vat: b.vat, total: b.total });
  }
  const ew = ["e.status='posted'"]; const ep = []; within(ew, ep, 'e', { from, to });
  for (const e of db.all(`SELECT e.number, e.date, e.net, e.vat, e.total, e.vendor FROM expenses e WHERE ${ew.join(' AND ')}`, ep)) { const bx = boxes[e.vat ? 7 : 11]; bx.amount += e.net; bx.vat += e.vat; detail.push({ side: 'purchases', ref: e.number, date: e.date, type: 'expense', party: e.vendor, vat_no: '', net: e.net, vat: e.vat, total: e.total }); }
  const pw = ["p.status='posted'", 'p.vat>0']; const pp = []; within(pw, pp, 'p', { from, to });
  for (const r of db.all(`SELECT p.number, p.date, p.amount, p.vat, p.paid_to FROM payments p WHERE ${pw.join(' AND ')}`, pp)) { boxes[7].amount += r.amount - r.vat; boxes[7].vat += r.vat; detail.push({ side: 'purchases', ref: r.number, date: r.date, type: 'payment', party: r.paid_to, vat_no: '', net: r.amount - r.vat, vat: r.vat, total: r.amount }); }
  // manual journal VAT postings are reported as corrections (box 14)
  const jw = []; const jp = []; within(jw, jp, 'e', { from, to });
  const manualVat = db.val(`SELECT COALESCE(SUM(l.credit-l.debit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE e.doc_type='journal' AND a.kind IN ('vat_out','vat_in') ${jw.length ? 'AND ' + jw.join(' AND ') : ''}`, jp);
  const salesVat = [1, 2, 3, 4, 5].reduce((a, n) => a + boxes[n].vat, 0);
  const purVat = [7, 8, 9, 10, 11].reduce((a, n) => a + boxes[n].vat, 0);
  const due = salesVat - purVat;
  // ledger cross-check
  const lw = []; const lp = []; within(lw, lp, 'e', { from, to });
  const ledgerVat = kind => db.val(`SELECT COALESCE(SUM(l.credit-l.debit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.kind=? AND e.doc_type<>'journal' ${lw.length ? 'AND ' + lw.join(' AND ') : ''}`, [kind, ...lp]);
  return { from, to, boxes, salesVat, purVat, due, corrections: manualVat, net_due: due + manualVat, detail, ledger: { vat_out: ledgerVat('vat_out'), vat_in: -ledgerVat('vat_in') } };
}
function presetRange(x) {
  // period: month (YYYY-MM) | quarter (YYYY-Qn) | year (YYYY) | custom from/to
  if (x.period && /^\d{4}-Q[1-4]$/.test(x.period)) { const y = +x.period.slice(0, 4), q = +x.period[6]; const m1 = (q - 1) * 3 + 1; return { from: `${y}-${String(m1).padStart(2, '0')}-01`, to: new Date(Date.UTC(y, m1 + 2, 0)).toISOString().slice(0, 10) }; }
  if (x.period && /^\d{4}-\d{2}$/.test(x.period)) { const [y, m] = x.period.split('-').map(Number); return { from: `${x.period}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }; }
  if (x.period && /^\d{4}$/.test(x.period)) return { from: `${x.period}-01-01`, to: `${x.period}-12-31` };
  return range(x);
}
function vatReturn(core, x = {}) {
  const r = presetRange(x); const d = vatData(core, r); const b = d.boxes;
  const row = (n, l, o = {}) => ({ box: String(n), label: l, amount: o.amount ?? b[n].amount, adjust: o.adjust ?? b[n].adjust, vat: o.vat ?? b[n].vat, _bold: !!o.bold });
  const sales = [row(1, 'vat.b1'), row(2, 'vat.b2'), row(3, 'vat.b3'), row(4, 'vat.b4'), row(5, 'vat.b5')];
  const tS = { amount: sum(sales, 'amount'), adjust: sum(sales, 'adjust'), vat: sum(sales, 'vat') };
  sales.push(row(6, 'vat.b6', { ...tS, bold: true }));
  const pur = [row(7, 'vat.b7'), row(8, 'vat.b8'), row(9, 'vat.b9'), row(10, 'vat.b10'), row(11, 'vat.b11')];
  const tP = { amount: sum(pur, 'amount'), adjust: sum(pur, 'adjust'), vat: sum(pur, 'vat') };
  pur.push(row(12, 'vat.b12', { ...tP, bold: true }));
  const cols = [col('box', 'code'), col('label', 'label'), col('amount', 'money'), col('adjust', 'money'), col('vat', 'money')];
  return { name: 'vat_return', category: 'vat', params: { ...r, period: x.period || null }, sections: [{ title: 'vat.sales', columns: cols, rows: sales }, { title: 'vat.purchases', columns: cols, rows: pur }],
    summary: [{ l: 'vat.b13', v: d.due, t: 'money' }, { l: 'vat.b14', v: d.corrections, t: 'money' }, { l: 'vat.net_due', v: d.net_due, t: 'money', hl: true }],
    check: { vat_out_ledger: d.ledger.vat_out, vat_out_report: d.salesVat, vat_in_ledger: d.ledger.vat_in, vat_in_report: d.purVat, ok: d.ledger.vat_out === d.salesVat && d.ledger.vat_in === d.purVat } };
}
function vatDetail(core, x = {}) {
  const r = presetRange(x); const d = vatData(core, r);
  const cols = [col('date', 'date'), col('ref', 'code'), col('type', 'chip'), col('party'), col('vat_no', 'code'), col('net', 'money'), col('vat', 'money'), col('total', 'money')];
  const S = d.detail.filter(z => z.side === 'sales'), P = d.detail.filter(z => z.side === 'purchases');
  const tot = rows => ({ net: sum(rows, 'net'), vat: sum(rows, 'vat'), total: sum(rows, 'total') });
  return { name: 'vat_detail', category: 'vat', params: r, sections: [{ title: 'vat.sales', columns: cols, rows: S, total: tot(S) }, { title: 'vat.purchases', columns: cols, rows: P, total: tot(P) }], summary: [{ l: 'vat.output', v: tot(S).vat, t: 'money' }, { l: 'vat.input', v: tot(P).vat, t: 'money' }, { l: 'vat.net_due', v: tot(S).vat - tot(P).vat, t: 'money', hl: true }] };
}

// ======================= customers =======================
function customerOf(db, id) { return db.get('SELECT * FROM customers WHERE id=?', [V.id(id, 'customer_id')]) || fail('NOT_FOUND', { field: 'customer_id' }); }
function customerStatement(core, x = {}) {
  const db = core.db; const r = range(x); const c = customerOf(db, x.customer_id);
  const L = R1.accountLedger(db, c.account_id, r, 1);
  const rows = L.rows.map(z => ({ date: z.date, ref: z.ref, description: z.description, debit: z.debit, credit: z.credit, balance: z.balance }));
  return { name: 'customer_statement', category: 'customers', params: r, subtitle: `${c.code} — ${c.name}${c.vat_no ? ' — ' + c.vat_no : ''}`, party: c,
    sections: [{ columns: [col('date', 'date'), col('ref', 'code'), col('description'), col('debit', 'money'), col('credit', 'money'), col('balance', 'money')], opening: L.opening, rows, total: { debit: L.total_debit, credit: L.total_credit, balance: L.closing } }],
    summary: [{ l: 'rc.opening', v: L.opening, t: 'money' }, { l: 'rc.debit', v: L.total_debit, t: 'money' }, { l: 'rc.credit', v: L.total_credit, t: 'money' }, { l: 'rc.closing', v: L.closing, t: 'money', hl: true }] };
}
/** Open items of a sub-ledger account as of a date: explicit allocations first, then unallocated credits FIFO against the oldest items. */
function openItems(core, kind, partyId, asOf) {
  const db = core.db; const items = []; let pool = 0;
  if (kind === 'customer') {
    const c = db.get('SELECT * FROM customers WHERE id=?', [partyId]);
    const accounted = new Set();
    for (const i of db.all("SELECT id, number, date, due_date, kind, total, entry_id FROM sales_invoices WHERE customer_id=? AND status='posted' AND date<=? ORDER BY date, id", [partyId, asOf])) {
      accounted.add(i.entry_id);
      if (i.kind === 'credit') continue;
      const paid = db.val("SELECT COALESCE(SUM(a.amount),0) FROM receipt_allocations a JOIN receipts r ON r.id=a.receipt_id WHERE a.invoice_id=? AND r.status='posted' AND r.date<=?", [i.id, asOf]);
      const cred = db.val("SELECT COALESCE(SUM(total),0) FROM sales_invoices WHERE ref_invoice_id=? AND kind='credit' AND status='posted' AND date<=?", [i.id, asOf]);
      const rem = i.total - paid - cred;
      if (rem > 0) items.push({ ref: i.number, date: i.date, due: i.due_date || i.date, amount: rem }); else if (rem < 0) pool += -rem;
    }
    for (const r of db.all("SELECT id, amount, entry_id FROM receipts WHERE customer_id=? AND source='customer' AND status='posted' AND date<=?", [partyId, asOf])) {
      accounted.add(r.entry_id);
      const alloc = db.val("SELECT COALESCE(SUM(a.amount),0) FROM receipt_allocations a JOIN sales_invoices s ON s.id=a.invoice_id WHERE a.receipt_id=? AND s.date<=?", [r.id, asOf]);
      pool += r.amount - alloc;
    }
    // any other postings (opening journals, manual entries, reversals) on the account
    for (const l of db.all('SELECT e.id, e.date, e.doc_type, e.doc_id, l.debit, l.credit FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? AND e.date<=? ORDER BY e.date, e.id', [c.account_id, asOf])) {
      if (accounted.has(l.id)) continue;
      if (l.debit) items.push({ ref: R1.docRef(db, l.doc_type, l.doc_id) || 'JV', date: l.date, due: l.date, amount: l.debit }); else pool += l.credit;
    }
  } else {
    const s = db.get('SELECT * FROM suppliers WHERE id=?', [partyId]);
    const accounted = new Set();
    for (const b of db.all("SELECT id, number, ref_no, date, due_date, total, entry_id FROM supplier_bills WHERE supplier_id=? AND status='posted' AND date<=? ORDER BY date, id", [partyId, asOf])) {
      accounted.add(b.entry_id);
      const paid = db.val("SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id WHERE a.bill_id=? AND p.status='posted' AND p.date<=?", [b.id, asOf]);
      if (b.total - paid > 0) items.push({ ref: b.number + (b.ref_no ? ` (${b.ref_no})` : ''), date: b.date, due: b.due_date || b.date, amount: b.total - paid });
    }
    for (const p of db.all("SELECT id, amount, entry_id FROM payments WHERE supplier_id=? AND purpose='supplier' AND status='posted' AND date<=?", [partyId, asOf])) {
      accounted.add(p.entry_id);
      const alloc = db.val('SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN supplier_bills b ON b.id=a.bill_id WHERE a.payment_id=? AND b.date<=?', [p.id, asOf]);
      pool += p.amount - alloc;
    }
    for (const l of db.all('SELECT e.id, e.date, e.doc_type, e.doc_id, l.debit, l.credit FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? AND e.date<=? ORDER BY e.date, e.id', [s.account_id, asOf])) {
      if (accounted.has(l.id)) continue;
      if (l.credit) items.push({ ref: R1.docRef(db, l.doc_type, l.doc_id) || 'JV', date: l.date, due: l.date, amount: l.credit }); else pool += l.debit;
    }
  }
  items.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  for (const it of items) { const take = Math.min(pool, it.amount); it.amount -= take; pool -= take; }
  return { items: items.filter(i => i.amount > 0), credit: pool };
}
const BUCKETS = ['current', 'd30', 'd60', 'd90', 'd120', 'over120'];
function bucketOf(due, asOf) { const d = daysBetween(due, asOf); return d <= 0 ? 'current' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : d <= 120 ? 'd120' : 'over120'; }
function aging(core, x, kind) {
  const db = core.db; const asOf = V.date(x.to, 'to', { req: false }) || core.today();
  const parties = kind === 'customer' ? db.all('SELECT id, code, name, account_id FROM customers ORDER BY name') : db.all('SELECT id, code, name, account_id FROM suppliers ORDER BY name');
  const rows = [];
  for (const p of parties) {
    if (x.party_id && p.id !== Number(x.party_id)) continue;
    const o = openItems(core, kind, p.id, asOf);
    const r = { code: p.code, name: p.name, current: 0, d30: 0, d60: 0, d90: 0, d120: 0, over120: 0 };
    for (const it of o.items) r[bucketOf(it.due, asOf)] += it.amount;
    r.credit = o.credit ? -o.credit : 0;
    r.total = BUCKETS.reduce((a, b) => a + r[b], 0) + r.credit;
    const led = kind === 'customer' ? ledger.balance(db, p.account_id, { to: asOf }) : -ledger.balance(db, p.account_id, { to: asOf });
    r._mismatch = led !== r.total;
    if (r.total || BUCKETS.some(b => r[b])) rows.push(r);
  }
  const cols = [col('code', 'code'), col('name'), ...BUCKETS.map(b => col(b, 'money', 'aging.' + b)), col('credit', 'money', 'aging.credit'), col('total', 'money')];
  const total = Object.fromEntries(['current', 'd30', 'd60', 'd90', 'd120', 'over120', 'credit', 'total'].map(k => [k, sum(rows, k)]));
  return { name: kind === 'customer' ? 'customer_aging' : 'supplier_aging', category: kind === 'customer' ? 'customers' : 'suppliers', params: { to: asOf }, sections: [{ columns: cols, rows, total }],
    summary: [{ l: 'aging.overdue', v: total.total - total.current - total.credit, t: 'money' }, { l: 'rc.total', v: total.total, t: 'money', hl: true }], reconciles: rows.every(r => !r._mismatch) };
}
function customerBalances(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const rows = db.all('SELECT * FROM customers ORDER BY name').map(c => {
    const opening = from ? ledger.balance(db, c.account_id, { before: from }) : 0;
    const w = []; const p = [c.account_id]; within(w, p, 'e', { from, to });
    const t = db.get(`SELECT COALESCE(SUM(l.debit),0) d, COALESCE(SUM(l.credit),0) c FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=? ${w.length ? 'AND ' + w.join(' AND ') : ''}`, p);
    return { code: c.code, name: c.name, vat_no: c.vat_no || '', credit_limit: c.credit_limit, opening, debit: t.d, credit: t.c, balance: opening + t.d - t.c, _active: c.active };
  }).filter(r => r._active || r.balance || r.debit || r.credit);
  return { name: 'customer_balances', category: 'customers', params: { from, to }, sections: [{ columns: [col('code', 'code'), col('name'), col('vat_no', 'code'), col('opening', 'money'), col('debit', 'money'), col('credit', 'money'), col('balance', 'money'), col('credit_limit', 'money')], rows, total: { opening: sum(rows, 'opening'), debit: sum(rows, 'debit'), credit: sum(rows, 'credit'), balance: sum(rows, 'balance') } }],
    summary: [{ l: 'rc.receivables', v: sum(rows, 'balance'), t: 'money', hl: true }] };
}
function salesBy(core, x = {}, by) {
  const db = core.db; const { from, to } = range(x);
  const w = ["s.status='posted'"]; const p = []; within(w, p, 's', { from, to });
  if (x.customer_id) { w.push('s.customer_id=?'); p.push(V.id(x.customer_id, 'customer_id')); }
  const sgn = "CASE s.kind WHEN 'credit' THEN -1 ELSE 1 END";
  let rows, cols;
  if (by === 'customer') {
    rows = db.all(`SELECT c.code, c.name, COUNT(DISTINCT CASE WHEN s.kind<>'credit' THEN s.id END) docs, SUM(${sgn}*s.taxable) net, SUM(${sgn}*s.vat) vat, SUM(${sgn}*s.total) total, SUM(${sgn}*s.cogs) cogs
      FROM sales_invoices s JOIN customers c ON c.id=s.customer_id WHERE ${w.join(' AND ')} GROUP BY c.id ORDER BY net DESC`, p);
    cols = [col('code', 'code'), col('name'), col('docs', 'int'), col('net', 'money'), col('vat', 'money'), col('total', 'money'), col('cogs', 'money'), col('profit', 'money'), col('margin', 'pct')];
  } else if (by === 'product') {
    rows = db.all(`SELECT COALESCE(p.sku,'—') code, COALESCE(p.name_ar, l.description) name, SUM(${sgn}*l.billable_qty) qty, SUM(${sgn}*l.net) net, SUM(${sgn}*l.vat) vat, SUM(${sgn}*l.total) total, SUM(${sgn}*l.cost) cogs
      FROM sales_invoice_lines l JOIN sales_invoices s ON s.id=l.invoice_id LEFT JOIN products p ON p.id=l.product_id WHERE ${w.join(' AND ')} GROUP BY COALESCE(l.product_id, l.description) ORDER BY net DESC`, p);
    cols = [col('code', 'code'), col('name'), col('qty', 'qty'), col('net', 'money'), col('vat', 'money'), col('total', 'money'), col('cogs', 'money'), col('profit', 'money'), col('margin', 'pct')];
  } else {
    rows = db.all(`SELECT substr(s.date,1,7) period, COUNT(DISTINCT CASE WHEN s.kind<>'credit' THEN s.id END) docs, SUM(CASE WHEN s.kind='credit' THEN s.taxable ELSE 0 END) returns, SUM(${sgn}*s.taxable) net, SUM(${sgn}*s.vat) vat, SUM(${sgn}*s.total) total, SUM(${sgn}*s.cogs) cogs
      FROM sales_invoices s WHERE ${w.join(' AND ')} GROUP BY substr(s.date,1,7) ORDER BY period`, p);
    cols = [col('period', 'code'), col('docs', 'int'), col('returns', 'money'), col('net', 'money'), col('vat', 'money'), col('total', 'money'), col('cogs', 'money'), col('profit', 'money'), col('margin', 'pct')];
  }
  for (const r of rows) { r.profit = r.net - r.cogs; r.margin = r.net ? divRound(r.profit * 10000, r.net) : 0; }
  if (x.hide_cost) { cols = cols.filter(c => !['cogs', 'profit', 'margin'].includes(c.k)); }
  const total = Object.fromEntries(['docs', 'qty', 'returns', 'net', 'vat', 'total', 'cogs', 'profit'].map(k => [k, sum(rows, k)]));
  total.margin = total.net ? divRound(total.profit * 10000, total.net) : 0;
  return { name: 'sales_by_' + by, category: 'customers', params: { from, to }, sections: [{ columns: cols, rows, total }], summary: [{ l: 'rc.net', v: total.net, t: 'money' }, { l: 'rc.vat', v: total.vat, t: 'money' }, { l: 'rc.total', v: total.total, t: 'money', hl: true }] };
}

// ======================= suppliers =======================
function supplierStatement(core, x = {}) {
  const d = R1.supplierStatement(core, x);
  return { name: 'supplier_statement', category: 'suppliers', params: { from: d.from, to: d.to }, subtitle: `${d.supplier.code} — ${d.supplier.name}`, party: d.supplier,
    sections: [{ columns: [col('date', 'date'), col('ref', 'code'), col('description'), col('debit', 'money'), col('credit', 'money'), col('balance', 'money')], opening: d.opening, rows: d.rows.map(z => ({ date: z.date, ref: z.ref, description: z.description, debit: z.debit, credit: z.credit, balance: z.balance })), total: { debit: d.total_debit, credit: d.total_credit, balance: d.closing } }],
    summary: [{ l: 'rc.opening', v: d.opening, t: 'money' }, { l: 'rc.closing', v: d.closing, t: 'money', hl: true }] };
}
function supplierBalances(core, x = {}) {
  const d = R1.supplierBalances(core, x);
  return { name: 'supplier_balances', category: 'suppliers', params: { from: d.from, to: d.to }, sections: [{ columns: [col('code', 'code'), col('name'), col('opening', 'money'), col('purchases', 'money'), col('payments', 'money'), col('balance', 'money')], rows: d.rows, total: d.totals }], summary: [{ l: 'rc.payables', v: d.totals.balance, t: 'money', hl: true }] };
}
function purchases(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const w = ["b.status='posted'"]; const p = []; within(w, p, 'b', { from, to });
  if (x.supplier_id) { w.push('b.supplier_id=?'); p.push(V.id(x.supplier_id, 'supplier_id')); }
  const rows = db.all(`SELECT b.date, b.number ref, b.ref_no, s.name supplier, b.net, b.vat, b.total, (SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN payments pm ON pm.id=a.payment_id WHERE a.bill_id=b.id AND pm.status='posted') paid
    FROM supplier_bills b JOIN suppliers s ON s.id=b.supplier_id WHERE ${w.join(' AND ')} ORDER BY b.date, b.id`, p);
  for (const r of rows) r.remaining = r.total - r.paid;
  const bySup = {}; for (const r of rows) { const k = r.supplier; bySup[k] = bySup[k] || { supplier: k, docs: 0, net: 0, vat: 0, total: 0 }; bySup[k].docs++; bySup[k].net += r.net; bySup[k].vat += r.vat; bySup[k].total += r.total; }
  const s2 = Object.values(bySup).sort((a, b) => b.total - a.total);
  return { name: 'purchases', category: 'suppliers', params: { from, to }, sections: [
    { title: 'rc.by_supplier', columns: [col('supplier'), col('docs', 'int'), col('net', 'money'), col('vat', 'money'), col('total', 'money')], rows: s2, total: { docs: sum(s2, 'docs'), net: sum(s2, 'net'), vat: sum(s2, 'vat'), total: sum(s2, 'total') } },
    { title: 'rc.bills', columns: [col('date', 'date'), col('ref', 'code'), col('ref_no', 'code'), col('supplier'), col('net', 'money'), col('vat', 'money'), col('total', 'money'), col('paid', 'money'), col('remaining', 'money')], rows, total: { net: sum(rows, 'net'), vat: sum(rows, 'vat'), total: sum(rows, 'total'), paid: sum(rows, 'paid'), remaining: sum(rows, 'remaining') } }],
    summary: [{ l: 'rc.total', v: sum(rows, 'total'), t: 'money', hl: true }] };
}

// ======================= expenses =======================
function expenses(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const w = ["a.kind='expense'"]; const p = []; within(w, p, 'e', { from, to });
  if (x.category_id) { w.push('c.id=?'); p.push(V.id(x.category_id, 'category_id')); }
  if (x.cost_center_id) { w.push('l.cost_center_id=?'); p.push(V.id(x.cost_center_id, 'cost_center_id')); }
  const rows = db.all(`SELECT e.date, e.doc_type, e.doc_id, e.memo emo, l.memo lmo, l.debit-l.credit amount, c.name_ar cat_ar, c.name_en cat_en, cc.name_ar cc_ar, cc.name_en cc_en, substr(e.date,1,7) period
    FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id JOIN expense_categories c ON c.account_id=a.id LEFT JOIN cost_centers cc ON cc.id=l.cost_center_id
    WHERE ${w.join(' AND ')} ORDER BY e.date, e.id`, p);
  for (const r of rows) { r.ref = R1.docRef(db, r.doc_type, r.doc_id); r.description = r.lmo || r.emo; r.category = { ar: r.cat_ar, en: r.cat_en }; r.cost_center = r.cc_ar ? { ar: r.cc_ar, en: r.cc_en } : ''; }
  const group = (key, fmt) => { const m = new Map(); for (const r of rows) { const k = fmt(r); const g = m.get(k.id) || { ...k.row, amount: 0, count: 0 }; g.amount += r.amount; g.count++; m.set(k.id, g); } return [...m.values()].sort((a, b) => b.amount - a.amount); };
  const byCat = group('cat', r => ({ id: r.cat_ar, row: { category: r.category } }));
  const byPer = group('per', r => ({ id: r.period, row: { period: r.period } })).sort((a, b) => (a.period < b.period ? -1 : 1));
  const byCc = group('cc', r => ({ id: r.cc_ar || '-', row: { cost_center: r.cost_center || { ar: 'بدون مركز تكلفة', en: 'No cost center' } } }));
  const total = sum(rows, 'amount');
  return { name: 'expenses', category: 'expenses', params: { from, to }, sections: [
    { title: 'rc.by_category', columns: [col('category', 'label'), col('count', 'int'), col('amount', 'money'), col('share', 'pct')], rows: byCat.map(r => ({ ...r, share: total ? divRound(r.amount * 10000, total) : 0 })), total: { count: rows.length, amount: total } },
    { title: 'rc.by_period', columns: [col('period', 'code'), col('count', 'int'), col('amount', 'money')], rows: byPer, total: { count: rows.length, amount: total } },
    { title: 'rc.by_cost_center', columns: [col('cost_center', 'label'), col('count', 'int'), col('amount', 'money')], rows: byCc, total: { count: rows.length, amount: total } },
    { title: 'rc.details', columns: [col('date', 'date'), col('ref', 'code'), col('category', 'label'), col('cost_center', 'label'), col('description'), col('amount', 'money')], rows, total: { amount: total } }],
    summary: [{ l: 'rc.total', v: total, t: 'money', hl: true }] };
}

// ======================= inventory =======================
function stockBalanceR(core, x = {}) {
  const inv = require('./inventory'); const d = inv.stockBalance(core, x);
  const rows = d.rows.map(r => ({ sku: r.sku, name: { ar: r.name_ar, en: r.name_en || r.name_ar }, warehouse: r.warehouse_name, unit: r.unit, qty: r.qty, avg: r.qty > 0 ? divRound(r.value * 1000, r.qty) : 0, value: r.value }));
  return { name: 'stock_balance', category: 'inventory', params: { to: d.to, warehouse_id: d.warehouse_id }, sections: [{ columns: [col('sku', 'code'), col('name', 'label'), col('warehouse'), col('unit', 'unit'), col('qty', 'qty'), col('avg', 'money'), col('value', 'money')], rows, total: { value: d.total_value } }],
    summary: [{ l: 'rc.stock_value', v: d.total_value, t: 'money', hl: true }, { l: 'rc.ledger_inventory', v: ledger.groupBalance(core.db, '1104', { to: d.to }), t: 'money' }] };
}
function valuation(core, x = {}) {
  const db = core.db; const to = V.date(x.to, 'to', { req: false });
  const rows = db.all(`SELECT p.sku, p.name_ar, p.name_en, p.unit, p.sale_price, SUM(m.qty) qty, SUM(m.value) value FROM stock_moves m JOIN products p ON p.id=m.product_id ${to ? 'WHERE m.date<=?' : ''} GROUP BY p.id HAVING SUM(m.qty)<>0 OR SUM(m.value)<>0 ORDER BY value DESC`, to ? [to] : [])
    .map(r => ({ sku: r.sku, name: { ar: r.name_ar, en: r.name_en || r.name_ar }, unit: r.unit, qty: r.qty, avg: r.qty > 0 ? divRound(r.value * 1000, r.qty) : 0, value: r.value, sale_value: divRound(r.qty * r.sale_price, 1000) }));
  for (const r of rows) r.margin = r.sale_value - r.value;
  return { name: 'stock_valuation', category: 'inventory', params: { to }, sections: [{ columns: [col('sku', 'code'), col('name', 'label'), col('unit', 'unit'), col('qty', 'qty'), col('avg', 'money'), col('value', 'money'), col('sale_value', 'money'), col('margin', 'money')], rows, total: { value: sum(rows, 'value'), sale_value: sum(rows, 'sale_value'), margin: sum(rows, 'margin') } }],
    summary: [{ l: 'rc.stock_value', v: sum(rows, 'value'), t: 'money', hl: true }] };
}
function lowStock(core, x = {}) {
  const inv = require('./inventory'); const rows = inv.listProducts(core, { low: true, warehouse_id: x.warehouse_id }).map(p => ({ sku: p.sku, name: { ar: p.name_ar, en: p.name_en || p.name_ar }, unit: p.unit, qty: p.stock_qty, min: p.min_stock, short: p.min_stock - p.stock_qty }));
  return { name: 'low_stock', category: 'inventory', params: { warehouse_id: x.warehouse_id || null }, sections: [{ columns: [col('sku', 'code'), col('name', 'label'), col('unit', 'unit'), col('qty', 'qty'), col('min', 'qty'), col('short', 'qty')], rows }], summary: [{ l: 'rc.items', v: rows.length, t: 'int', hl: true }] };
}
function stockCardR(core, x = {}) {
  const inv = require('./inventory'); const d = inv.stockCard(core, x);
  const rows = d.rows.map(r => ({ date: r.date, ref: r.number || r.doc_type, kind: 'mv.' + r.kind, warehouse: r.warehouse_name, in: r.qty > 0 ? r.qty : 0, out: r.qty < 0 ? -r.qty : 0, value: r.value, bal_qty: r.bal_qty, bal_value: r.bal_value }));
  return { name: 'stock_card', category: 'inventory', params: { from: d.from, to: d.to, product_id: d.product.id }, subtitle: `${d.product.sku} — ${d.product.name_ar}`,
    sections: [{ columns: [col('date', 'date'), col('ref', 'code'), col('kind', 'chip'), col('warehouse'), col('in', 'qty'), col('out', 'qty'), col('value', 'money'), col('bal_qty', 'qty'), col('bal_value', 'money')], opening: d.opening.qty, rows, total: { in: sum(rows, 'in'), out: sum(rows, 'out'), bal_qty: d.closing.qty, bal_value: d.closing.value } }],
    summary: [{ l: 'rc.opening_qty', v: d.opening.qty, t: 'qty' }, { l: 'rc.closing_qty', v: d.closing.qty, t: 'qty' }, { l: 'rc.closing_value', v: d.closing.value, t: 'money', hl: true }] };
}
function movements(core, x = {}) {
  const inv = require('./inventory'); const r = range(x);
  const rows = inv.listMoves(core, { ...x, ...r }).map(m => ({ date: m.date, ref: m.number || m.doc_type, kind: 'mv.' + m.kind, sku: m.sku, name: { ar: m.name_ar, en: m.name_en || m.name_ar }, warehouse: m.warehouse_name, qty: m.qty, value: m.value })).reverse();
  return { name: 'stock_movements', category: 'inventory', params: r, sections: [{ columns: [col('date', 'date'), col('ref', 'code'), col('kind', 'chip'), col('sku', 'code'), col('name', 'label'), col('warehouse'), col('qty', 'qty'), col('value', 'money')], rows, total: { value: sum(rows, 'value') } }], summary: [{ l: 'rc.count', v: rows.length, t: 'int' }] };
}

// ======================= financial statements =======================
function trialBalance(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const accs = db.all('SELECT id, code, name_ar, name_en, type, is_group, parent_id FROM accounts ORDER BY code');
  const agg = (cond, p) => new Map(db.all(`SELECT l.account_id id, SUM(l.debit) d, SUM(l.credit) c FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE ${cond} GROUP BY l.account_id`, p).map(r => [r.id, r]));
  const open = from ? agg('e.date<?', [from]) : new Map();
  const per = agg(`1=1 ${from ? 'AND e.date>=?' : ''} ${to ? 'AND e.date<=?' : ''}`, [...(from ? [from] : []), ...(to ? [to] : [])]);
  const level = V.int(x.level ?? 4, 'level', { min: 1, max: 4 });
  const byId = new Map(accs.map(a => [a.id, { ...a, od: 0, pd: 0, pc: 0 }]));
  for (const a of byId.values()) { const o = open.get(a.id); if (o) a.od = o.d - o.c; const p = per.get(a.id); if (p) { a.pd = p.d; a.pc = p.c; } }
  // roll up to groups
  const kids = new Map(); for (const a of byId.values()) if (a.parent_id) (kids.get(a.parent_id) || kids.set(a.parent_id, []).get(a.parent_id)).push(a);
  const roll = a => { for (const k of kids.get(a.id) || []) { roll(k); a.od += k.od; a.pd += k.pd; a.pc += k.pc; } };
  const roots = [...byId.values()].filter(a => !a.parent_id); roots.forEach(roll);
  const depth = c => (c.length === 1 ? 1 : c.length === 2 ? 2 : c.length === 4 ? 3 : 4);
  const rows = [];
  for (const a of byId.values()) {
    const dpt = depth(a.code);
    if (!a.od && !a.pd && !a.pc) continue;
    const counted = level >= 4 ? !a.is_group : (dpt === level || (!a.is_group && dpt < level));
    if (level < 4 && !counted) continue;
    const cl = a.od + a.pd - a.pc;
    rows.push({ code: a.code, name: { ar: a.name_ar, en: a.name_en }, _level: level >= 4 ? dpt - 1 : 0, _bold: level >= 4 && !!a.is_group, _counted: counted, open_dr: a.od > 0 ? a.od : 0, open_cr: a.od < 0 ? -a.od : 0, debit: a.pd, credit: a.pc, close_dr: cl > 0 ? cl : 0, close_cr: cl < 0 ? -cl : 0 });
  }
  const leaves = rows.filter(r => r._counted);
  const total = Object.fromEntries(['open_dr', 'open_cr', 'debit', 'credit', 'close_dr', 'close_cr'].map(k => [k, sum(leaves, k)]));
  return { name: 'trial_balance', category: 'financial', params: { from, to, level }, sections: [{ columns: [col('code', 'code'), col('name', 'label'), col('open_dr', 'money'), col('open_cr', 'money'), col('debit', 'money'), col('credit', 'money'), col('close_dr', 'money'), col('close_cr', 'money')], rows, total }],
    summary: [{ l: 'rc.difference', v: total.close_dr - total.close_cr, t: 'money', hl: true }], balanced: total.debit === total.credit && total.close_dr === total.close_cr };
}
function plData(core, { from, to }) {
  const db = core.db; const w = ["e.doc_type<>'closing'"]; const p = []; within(w, p, 'e', { from, to });
  const rows = db.all(`SELECT a.id, a.code, a.name_ar, a.name_en, a.type, SUM(l.credit-l.debit) amt FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.type IN ('income','expense') AND ${w.join(' AND ')} GROUP BY a.id ORDER BY a.code`, p);
  const pick = pre => rows.filter(r => r.code.startsWith(pre));
  const amt = list => sum(list, 'amt');
  const rev = pick('41'), other = pick('42'), cos = pick('51'), opex = pick('52'), adj = pick('53');
  const revenue = amt(rev), cogs = -amt(cos), gross = revenue - cogs, operating = -amt(opex), adjust = -amt(adj), otherInc = amt(other);
  const net = gross - operating - adjust + otherInc;
  return { rev, other, cos, opex, adj, revenue, cogs, gross, operating, adjust, otherInc, net };
}
function incomeStatement(core, x = {}) {
  const r = range(x); const d = plData(core, r);
  const line = (a, neg) => ({ code: a.code, name: { ar: a.name_ar, en: a.name_en }, amount: neg ? -a.amt : a.amt, _level: 1 });
  const hdr = (l, v, bold = true) => ({ code: '', name: l, amount: v, _bold: bold, _level: 0, _hl: bold });
  const rows = [hdr('pl.revenue', null), ...d.rev.map(a => line(a)), hdr('pl.total_revenue', d.revenue),
    hdr('pl.cost_of_sales', null), ...d.cos.map(a => line(a, true)), hdr('pl.total_cogs', d.cogs), hdr('pl.gross_profit', d.gross),
    hdr('pl.operating_expenses', null), ...d.opex.map(a => line(a, true)), ...d.adj.map(a => line(a, true)), hdr('pl.total_opex', d.operating + d.adjust),
    hdr('pl.other_income', null), ...d.other.map(a => line(a)), hdr('pl.total_other', d.otherInc), hdr('pl.net_profit', d.net)];
  for (const r2 of rows) if (typeof r2.name === 'string') r2.name = { key: r2.name };
  return { name: 'income_statement', category: 'financial', params: r, sections: [{ columns: [col('code', 'code'), col('name', 'label'), col('amount', 'money')], rows }],
    summary: [{ l: 'pl.total_revenue', v: d.revenue, t: 'money' }, { l: 'pl.gross_profit', v: d.gross, t: 'money' }, { l: 'pl.margin', v: d.revenue ? divRound(d.net * 10000, d.revenue) : 0, t: 'pct' }, { l: 'pl.net_profit', v: d.net, t: 'money', hl: true }] };
}
function balanceSheet(core, x = {}) {
  const db = core.db; const to = V.date(x.to, 'to', { req: false }) || core.today();
  const bal = db.all(`SELECT a.code, a.name_ar, a.name_en, a.type, SUM(l.debit-l.credit) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE e.date<=? GROUP BY a.id HAVING b<>0 ORDER BY a.code`, [to]);
  const grp = (pre, sgn) => { const m = new Map(); for (const a of bal.filter(r => r.code.startsWith(pre))) { const g = a.code.slice(0, 4); const ga = db.get('SELECT code, name_ar, name_en FROM accounts WHERE code=?', [g]) || { code: g, name_ar: g, name_en: g }; const e = m.get(g) || { code: g, name: { ar: ga.name_ar, en: ga.name_en }, amount: 0, _level: 1 }; e.amount += sgn * a.b; m.set(g, e); } return [...m.values()]; };
  const assets = grp('1', 1), liab = grp('2', -1), equity = grp('3', -1);
  const pl = -bal.filter(r => r.type === 'income' || r.type === 'expense').reduce((a, r) => a + r.b, 0);
  const tA = sum(assets, 'amount'), tL = sum(liab, 'amount'), tE = sum(equity, 'amount') + pl;
  const H = (k, v) => ({ code: '', name: { key: k }, amount: v, _bold: true, _hl: v !== null });
  const rows = [H('bs.assets', null), ...assets, H('bs.total_assets', tA), H('bs.liabilities', null), ...liab, H('bs.total_liabilities', tL), H('bs.equity', null), ...equity, { code: '', name: { key: 'bs.current_profit' }, amount: pl, _level: 1 }, H('bs.total_equity', tE), H('bs.total_le', tL + tE)];
  return { name: 'balance_sheet', category: 'financial', params: { to }, sections: [{ columns: [col('code', 'code'), col('name', 'label'), col('amount', 'money')], rows }],
    summary: [{ l: 'bs.total_assets', v: tA, t: 'money' }, { l: 'bs.total_le', v: tL + tE, t: 'money' }, { l: 'rc.difference', v: tA - tL - tE, t: 'money', hl: true }], balanced: tA === tL + tE };
}
/** Simple direct-method cash flow: movements of cash & bank accounts classified by the counterpart account. */
function cashFlow(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const cash = db.all("SELECT id FROM accounts WHERE kind IN ('cash','bank')").map(r => r.id); if (!cash.length) fail('NO_DATA');
  const inC = cash.join(',');
  const opening = from ? db.val(`SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id IN (${inC}) AND e.date<?`, [from]) : 0;
  const w = []; const p = []; within(w, p, 'e', { from, to });
  const entries = db.all(`SELECT e.id, SUM(l.debit-l.credit) net FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id IN (${inC}) ${w.length ? 'AND ' + w.join(' AND ') : ''} GROUP BY e.id HAVING net<>0`, p);
  const cls = { customers: 0, other_income: 0, suppliers: 0, salaries: 0, expenses: 0, vat: 0, advances: 0, capital: 0, other: 0 };
  for (const e of entries) {
    const cp = db.all(`SELECT a.code, a.kind, l.debit-l.credit amt FROM journal_lines l JOIN accounts a ON a.id=l.account_id WHERE l.entry_id=? AND l.account_id NOT IN (${inC})`, [e.id]);
    const tot = cp.reduce((a, c) => a + Math.abs(c.amt), 0);
    if (!tot) continue; // transfer between boxes
    let given = 0;
    cp.forEach((c, i) => {
      const share = i === cp.length - 1 ? e.net - given : divRound(e.net * Math.abs(c.amt), tot); given += share;
      const k = c.code.startsWith('1103') || c.code.startsWith('41') ? 'customers' : c.code.startsWith('42') ? 'other_income' : c.code.startsWith('2101') ? 'suppliers' : (c.code.startsWith('2103') || c.code.startsWith('5201')) ? 'salaries'
        : (c.code.startsWith('52') || c.code.startsWith('53') || c.code.startsWith('1104')) ? 'expenses' : (c.kind === 'vat_in' || c.kind === 'vat_out') ? 'vat' : c.code.startsWith('1106') ? 'advances' : c.code.startsWith('3') ? 'capital' : 'other';
      cls[k] += share;
    });
  }
  const op = ['customers', 'other_income', 'suppliers', 'salaries', 'expenses', 'vat', 'advances'];
  const rows = [{ code: '', name: { key: 'cf.operating' }, amount: null, _bold: true }, ...op.map(k => ({ code: '', name: { key: 'cf.' + k }, amount: cls[k], _level: 1 })), { code: '', name: { key: 'cf.net_operating' }, amount: op.reduce((a, k) => a + cls[k], 0), _bold: true, _hl: true },
    { code: '', name: { key: 'cf.financing' }, amount: null, _bold: true }, { code: '', name: { key: 'cf.capital' }, amount: cls.capital, _level: 1 }, { code: '', name: { key: 'cf.other' }, amount: cls.other, _level: 1 },
    { code: '', name: { key: 'cf.net_change' }, amount: Object.values(cls).reduce((a, b) => a + b, 0), _bold: true, _hl: true }, { code: '', name: { key: 'cf.opening' }, amount: opening }, { code: '', name: { key: 'cf.closing' }, amount: opening + Object.values(cls).reduce((a, b) => a + b, 0), _bold: true, _hl: true }];
  return { name: 'cash_flow', category: 'financial', params: { from, to }, sections: [{ columns: [col('name', 'label'), col('amount', 'money')], rows }], summary: [{ l: 'cf.closing', v: opening + Object.values(cls).reduce((a, b) => a + b, 0), t: 'money', hl: true }] };
}
function generalLedger(core, x = {}) {
  const db = core.db; const r = range(x);
  const accIds = x.account_id ? [V.id(x.account_id, 'account_id')] : db.all(`SELECT DISTINCT l.account_id id FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id ${r.from || r.to ? 'WHERE ' + [r.from ? 'e.date>=?' : '', r.to ? 'e.date<=?' : ''].filter(Boolean).join(' AND ') : ''}`, [...(r.from ? [r.from] : []), ...(r.to ? [r.to] : [])]).map(z => z.id);
  const sections = [];
  for (const id of accIds) {
    const a = db.get('SELECT * FROM accounts WHERE id=?', [id]); if (!a) continue;
    const L = R1.accountLedger(db, id, r, 1);
    sections.push({ title: { raw: `${a.code} — ${a.name_ar}`, raw_en: `${a.code} — ${a.name_en}` }, columns: [col('date', 'date'), col('ref', 'code'), col('description'), col('debit', 'money'), col('credit', 'money'), col('balance', 'money')], opening: L.opening,
      rows: L.rows.map(z => ({ date: z.date, ref: z.ref, description: z.description, debit: z.debit, credit: z.credit, balance: z.balance })), total: { debit: L.total_debit, credit: L.total_credit, balance: L.closing } });
  }
  sections.sort((s1, s2) => (s1.title.raw < s2.title.raw ? -1 : 1));
  return { name: 'general_ledger', category: 'financial', params: r, sections, summary: [{ l: 'rc.accounts', v: sections.length, t: 'int' }] };
}
function journalR(core, x = {}) {
  const d = R1.generalJournal(core, x);
  const sections = [{ columns: [col('date', 'date'), col('ref', 'code'), col('code', 'code'), col('name', 'label'), col('description'), col('debit', 'money'), col('credit', 'money')], grouped: true,
    rows: d.entries.flatMap(e => e.lines.map((l, i) => ({ _entry: e.id, _first: i === 0, date: i === 0 ? e.date : '', ref: i === 0 ? e.ref : '', code: l.code, name: { ar: l.name_ar, en: l.name_en }, description: i === 0 ? e.memo : (l.memo || ''), debit: l.debit, credit: l.credit }))), total: { debit: d.total_debit, credit: d.total_credit } }];
  return { name: 'general_journal', category: 'financial', params: { from: d.from, to: d.to }, sections, summary: [{ l: 'rc.entries', v: d.entries.length, t: 'int' }, { l: 'rc.debit', v: d.total_debit, t: 'money' }, { l: 'rc.credit', v: d.total_credit, t: 'money' }] };
}
function boxMovementsR(core, x = {}) {
  const d = R1.boxMovements(core, x);
  return { name: 'box_movements', category: 'financial', params: { from: d.from, to: d.to }, subtitle: d.box.name, sections: [{ columns: [col('date', 'date'), col('ref', 'code'), col('description'), col('in', 'money'), col('out', 'money'), col('balance', 'money')], opening: d.opening, rows: d.rows.map(z => ({ date: z.date, ref: z.ref, description: z.description, in: z.debit, out: z.credit, balance: z.balance })), total: { in: d.total_debit, out: d.total_credit, balance: d.closing } }],
    summary: [{ l: 'rc.opening', v: d.opening, t: 'money' }, { l: 'rc.in', v: d.total_debit, t: 'money' }, { l: 'rc.out', v: d.total_credit, t: 'money' }, { l: 'rc.closing', v: d.closing, t: 'money', hl: true }] };
}

// ======================= payroll & work orders =======================
function payrollSummary(core, x = {}) {
  const db = core.db; const { from, to } = range(x);
  const w = ["p.status='posted'"]; const p = []; if (from) { w.push('p.period>=?'); p.push(from.slice(0, 7)); } if (to) { w.push('p.period<=?'); p.push(to.slice(0, 7)); }
  const rows = db.all(`SELECT p.period, p.number ref, (SELECT COUNT(*) FROM payroll_lines WHERE payroll_id=p.id) employees, p.gross, p.deductions, p.advances, p.net,
    (SELECT COALESCE(SUM(pm.amount),0) FROM payments pm JOIN payroll_lines pl ON pl.id=pm.payroll_line_id WHERE pl.payroll_id=p.id AND pm.status='posted') paid FROM payrolls p WHERE ${w.join(' AND ')} ORDER BY p.period`, p);
  for (const r of rows) r.unpaid = r.net - r.paid;
  const adv = db.all(`SELECT e.code, e.name, (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=e.adv_account_id) balance FROM employees e ORDER BY e.name`).filter(r => r.balance);
  const T = k => sum(rows, k);
  return { name: 'payroll_summary', category: 'payroll', params: { from, to }, sections: [
    { title: 'rc.payrolls', columns: [col('period', 'code'), col('ref', 'code'), col('employees', 'int'), col('gross', 'money'), col('deductions', 'money'), col('advances', 'money'), col('net', 'money'), col('paid', 'money'), col('unpaid', 'money')], rows, total: { gross: T('gross'), deductions: T('deductions'), advances: T('advances'), net: T('net'), paid: T('paid'), unpaid: T('unpaid') } },
    { title: 'rc.advance_balances', columns: [col('code', 'code'), col('name'), col('balance', 'money')], rows: adv, total: { balance: sum(adv, 'balance') } }],
    summary: [{ l: 'rc.net', v: T('net'), t: 'money' }, { l: 'rc.unpaid', v: T('unpaid'), t: 'money', hl: true }] };
}
function workOrdersR(core, x = {}) {
  const db = core.db; const { from, to } = range(x); const today = core.today();
  const w = []; const p = []; within(w, p, 'w', { from, to });
  if (x.status === 'open') w.push("w.status NOT IN ('delivered','cancelled')"); else if (x.status === 'overdue') { w.push("w.status NOT IN ('delivered','cancelled') AND w.due_date < ?"); p.push(today); } else if (x.status) { w.push('w.status=?'); p.push(V.oneOf(x.status, ['new', 'design', 'printing', 'installation', 'delivered', 'cancelled'], 'status')); }
  if (x.employee_id) { w.push('w.employee_id=?'); p.push(V.id(x.employee_id, 'employee_id')); }
  const rows = db.all(`SELECT w.number ref, w.date, w.due_date, w.customer_name customer, w.title, w.status, w.priority, w.total, e.name employee,
    (SELECT COUNT(*) FROM work_order_tasks t WHERE t.work_order_id=w.id) tasks, (SELECT COUNT(*) FROM work_order_tasks t WHERE t.work_order_id=w.id AND t.done=1) done
    FROM work_orders w LEFT JOIN employees e ON e.id=w.employee_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY w.due_date IS NULL, w.due_date, w.id`, p);
  const STEP = { new: 0, design: 25, printing: 50, installation: 75, delivered: 100, cancelled: 0 };
  for (const r of rows) { r.progress = r.tasks ? divRound(r.done * 10000, r.tasks) : STEP[r.status] * 100; r.late = r.due_date && r.due_date < today && !['delivered', 'cancelled'].includes(r.status) ? daysBetween(r.due_date, today) : 0; r.status = 'wo.' + r.status; r.priority = 'prio.' + r.priority; r.employee = r.employee || '—'; }
  const byStatus = {}; for (const r of rows) { byStatus[r.status] = byStatus[r.status] || { status: r.status, count: 0, total: 0 }; byStatus[r.status].count++; byStatus[r.status].total += r.total; }
  const byEmp = {}; for (const r of rows) { byEmp[r.employee] = byEmp[r.employee] || { employee: r.employee, count: 0, late: 0, total: 0 }; byEmp[r.employee].count++; byEmp[r.employee].total += r.total; if (r.late) byEmp[r.employee].late++; }
  return { name: 'work_orders', category: 'operations', params: { from, to, status: x.status || null }, sections: [
    { title: 'rc.by_status', columns: [col('status', 'chip'), col('count', 'int'), col('total', 'money')], rows: Object.values(byStatus), total: { count: rows.length, total: sum(rows, 'total') } },
    { title: 'rc.by_employee', columns: [col('employee'), col('count', 'int'), col('late', 'int'), col('total', 'money')], rows: Object.values(byEmp), total: { count: rows.length, total: sum(rows, 'total') } },
    { title: 'rc.details', columns: [col('ref', 'code'), col('date', 'date'), col('due_date', 'date'), col('customer'), col('title'), col('employee'), col('status', 'chip'), col('priority', 'chip'), col('progress', 'pct'), col('late', 'int'), col('total', 'money')], rows, total: { total: sum(rows, 'total') } }],
    summary: [{ l: 'rc.count', v: rows.length, t: 'int' }, { l: 'rc.overdue', v: rows.filter(r => r.late).length, t: 'int', hl: true }] };
}
function quotationsR(core, x = {}) {
  const d = R1.quotationsReport(core, x);
  const rows = d.rows.map(r => ({ ref: r.number, date: r.date, valid_until: r.valid_until, customer: r.customer_name, title: r.title, status: 'status.' + r.status, net: r.subtotal, vat: r.vat, total: r.total }));
  return { name: 'quotations', category: 'operations', params: { from: d.from, to: d.to }, sections: [{ columns: [col('ref', 'code'), col('date', 'date'), col('valid_until', 'date'), col('customer'), col('title'), col('status', 'chip'), col('net', 'money'), col('vat', 'money'), col('total', 'money')], rows, total: { net: d.totals.subtotal, vat: d.totals.vat, total: d.totals.total } }],
    summary: [{ l: 'rc.conversion', v: Math.round(d.conversion * 100), t: 'pct' }, { l: 'rc.total', v: d.totals.total, t: 'money', hl: true }] };
}

// ======================= registry =======================
// params: which filters the hub shows for each report
const REG = {
  vat_return: { cat: 'vat', fn: vatReturn, params: ['vat_period'] },
  vat_detail: { cat: 'vat', fn: vatDetail, params: ['vat_period'] },
  customer_statement: { cat: 'customers', fn: customerStatement, params: ['customer', 'range'] },
  customer_aging: { cat: 'customers', fn: (c, x) => aging(c, x, 'customer'), params: ['asof'] },
  customer_balances: { cat: 'customers', fn: customerBalances, params: ['range'] },
  sales_by_customer: { cat: 'customers', fn: (c, x) => salesBy(c, x, 'customer'), params: ['range'], cost: true },
  sales_by_product: { cat: 'customers', fn: (c, x) => salesBy(c, x, 'product'), params: ['range', 'customer?'], cost: true },
  sales_by_period: { cat: 'customers', fn: (c, x) => salesBy(c, x, 'period'), params: ['range'], cost: true },
  supplier_statement: { cat: 'suppliers', fn: supplierStatement, params: ['supplier', 'range'] },
  supplier_aging: { cat: 'suppliers', fn: (c, x) => aging(c, x, 'supplier'), params: ['asof'] },
  supplier_balances: { cat: 'suppliers', fn: supplierBalances, params: ['range'] },
  purchases: { cat: 'suppliers', fn: purchases, params: ['range', 'supplier?'] },
  expenses: { cat: 'expenses', fn: expenses, params: ['range', 'category?', 'cost_center?'] },
  stock_balance: { cat: 'inventory', fn: stockBalanceR, params: ['asof', 'warehouse?'], cost: true },
  stock_card: { cat: 'inventory', fn: stockCardR, params: ['product', 'range', 'warehouse?'], cost: true },
  stock_valuation: { cat: 'inventory', fn: valuation, params: ['asof'], cost: true },
  low_stock: { cat: 'inventory', fn: lowStock, params: ['warehouse?'] },
  stock_movements: { cat: 'inventory', fn: movements, params: ['range', 'warehouse?', 'product?'], cost: true },
  general_journal: { cat: 'financial', fn: journalR, params: ['range'] },
  general_ledger: { cat: 'financial', fn: generalLedger, params: ['range', 'account?'] },
  trial_balance: { cat: 'financial', fn: trialBalance, params: ['range', 'level'] },
  income_statement: { cat: 'financial', fn: incomeStatement, params: ['range'], cost: true },
  balance_sheet: { cat: 'financial', fn: balanceSheet, params: ['asof'] },
  cash_flow: { cat: 'financial', fn: cashFlow, params: ['range'] },
  box_movements: { cat: 'financial', fn: boxMovementsR, params: ['box', 'range'] },
  payroll_summary: { cat: 'payroll', fn: payrollSummary, params: ['range'] },
  work_orders: { cat: 'operations', fn: workOrdersR, params: ['range', 'wo_status?', 'employee?'] },
  quotations: { cat: 'operations', fn: quotationsR, params: ['range'] },
};
function run(core, name, x = {}) {
  const r = REG[V.oneOf(name, Object.keys(REG), 'name')];
  const out = r.fn(core, V.obj(x));
  out.generated_at = core.nowISO(); out.cost = !!r.cost;
  return out;
}
const catalog = () => Object.entries(REG).map(([k, v]) => ({ name: k, category: v.cat, params: v.params, cost: !!v.cost }));

module.exports = { REG, run, catalog, vatData, vatReturn, openItems, aging, plData, presetRange };
