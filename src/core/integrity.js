'use strict';
// Full ledger integrity check. Returns {ok, checks:[{name, ok, detail}]}.
const { DOC_TABLES } = require('./reports');
const docs = require('./docs');

function integrity(core) {
  const db = core.db; const checks = [];
  const add = (name, ok, detail = '', info = {}) => checks.push({ name, ok: !!ok, detail, v: info.v || {}, items: (info.items || []).slice(0, 20), count: info.items ? info.items.length : (info.count || 0) });

  const tb = db.get('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM journal_lines');
  add('trial_balance_zero', tb.d === tb.c, `debit=${tb.d} credit=${tb.c} diff=${tb.d - tb.c}`, { v: { debit: tb.d, credit: tb.c, diff: tb.d - tb.c } });

  const unbalanced = db.all('SELECT entry_id, SUM(debit) d, SUM(credit) c FROM journal_lines GROUP BY entry_id HAVING d<>c OR d=0');
  add('every_entry_balanced', !unbalanced.length, `${unbalanced.length} unbalanced`, { items: unbalanced.map(u => db.val('SELECT ref FROM journal_entries WHERE id=?', [u.entry_id]) || '#' + u.entry_id) });
  const empty = db.val('SELECT COUNT(*) FROM journal_entries e WHERE (SELECT COUNT(*) FROM journal_lines WHERE entry_id=e.id) < 2');
  add('every_entry_has_lines', !empty, `${empty} entries with <2 lines`, { count: empty });

  let bad = [];
  for (const [type, table] of Object.entries(DOC_TABLES)) {
    for (const d of db.all(`SELECT id, number, status, entry_id, reversal_entry_id FROM ${table}`)) {
      const orig = db.all('SELECT id FROM journal_entries WHERE doc_type=? AND doc_id=? AND is_reversal=0', [type, d.id]);
      const rev = db.all('SELECT id, reverses_id FROM journal_entries WHERE doc_type=? AND doc_id=? AND is_reversal=1', [type, d.id]);
      const noEntry = type === 'stock' && db.val('SELECT kind FROM stock_docs WHERE id=?', [d.id]) === 'transfer';
      if (noEntry) { if (orig.length || rev.length || (d.status !== 'draft' && !d.number)) bad.push(`${type}#${d.id}`); continue; }
      const ok = d.status === 'draft' ? (!orig.length && !rev.length && !d.number)
        : d.status === 'posted' ? (orig.length === 1 && !rev.length && orig[0].id === d.entry_id && !!d.number)
        : (orig.length === 1 && rev.length === 1 && rev[0].reverses_id === d.entry_id && rev[0].id === d.reversal_entry_id);
      if (!ok) bad.push(`${type}#${d.id}(${d.status})`);
    }
  }
  add('posted_docs_have_exactly_one_entry', !bad.length, bad.slice(0, 10).join(', ') || 'all documents linked', { items: bad });
  const orphan = db.all('SELECT id, doc_type, doc_id FROM journal_entries').filter(e => { if (e.doc_type === 'closing') return !db.get("SELECT id FROM fiscal_years WHERE id=? AND status='closed'", [e.doc_id]); const t = DOC_TABLES[e.doc_type]; return !t || !db.get(`SELECT id FROM ${t} WHERE id=? AND status<>'draft'`, [e.doc_id]); });
  add('no_orphan_entries', !orphan.length, `${orphan.length} orphan entries`, { count: orphan.length });

  // numbering: gap-free per type & year
  const gaps = [];
  for (const [type, table] of Object.entries(DOC_TABLES)) {
    const disc = table === 'sales_invoices' ? ", kind, inv_type" : table === 'stock_docs' ? ', kind' : '';
    const rows = db.all(`SELECT number${disc} FROM ${table} WHERE number IS NOT NULL`);
    const byYear = {};
    for (const r of rows) { const m = r.number.match(/-(\d{4})-(\d+)$/); if (!m) continue; const sub = table === 'sales_invoices' ? require('./sales').codeFor(r) : table === 'stock_docs' ? r.kind : ''; const k = `${sub} ${m[1]}`.trim(); (byYear[k] = byYear[k] || []).push(+m[2]); }
    for (const [y, arr] of Object.entries(byYear)) { arr.sort((a, b) => a - b); arr.forEach((v, i) => { if (v !== i + 1) gaps.push(`${type} ${y}`); }); }
  }
  for (const table of ['work_orders', 'quotations']) {
    const byYear = {};
    for (const n of db.all(`SELECT number FROM ${table}`).map(r => r.number)) { const m = n.match(/-(\d{4})-(\d+)$/); if (m) (byYear[m[1]] = byYear[m[1]] || []).push(+m[2]); }
    for (const [y, arr] of Object.entries(byYear)) { arr.sort((a, b) => a - b); arr.forEach((v, i) => { if (v !== i + 1) gaps.push(`${table} ${y}`); }); }
  }
  add('numbering_gap_free', !gaps.length, [...new Set(gaps)].join(', ') || 'no gaps', { items: [...new Set(gaps)] });

  // derived balances equal sum of ledger
  const sumAcc = id => db.val('SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=?', [id]);
  const journalOn = acc => db.val("SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_doc_lines l JOIN journals j ON j.id=l.journal_id WHERE j.status='posted' AND l.account_id=?", [acc]);
  const boxMis = []; let boxTotal = 0;
  for (const b of db.all('SELECT * FROM cash_boxes')) {
    const led = sumAcc(b.account_id); boxTotal += led;
    // independent recomputation from documents
    const fromDocs = db.val(`SELECT
      COALESCE((SELECT SUM(amount) FROM receipts WHERE box_id=?1 AND status='posted'),0)
      - COALESCE((SELECT SUM(amount) FROM payments WHERE box_id=?1 AND status='posted'),0)
      - COALESCE((SELECT SUM(total) FROM expenses WHERE box_id=?1 AND pay_mode='box' AND status='posted'),0)
      - COALESCE((SELECT SUM(amount) FROM advances WHERE box_id=?1 AND status='posted'),0)
      + COALESCE((SELECT SUM(amount) FROM transfers WHERE to_box_id=?1 AND status='posted'),0)
      - COALESCE((SELECT SUM(amount) FROM transfers WHERE from_box_id=?1 AND status='posted'),0)
      + COALESCE((SELECT SUM(amount) FROM openings WHERE target='box' AND target_id=?1 AND status='posted'),0)`, [b.id]) + journalOn(b.account_id);
    if (led !== fromDocs) boxMis.push(`${b.name}: ledger ${led} vs docs ${fromDocs}`);
    if (led < 0 && !core.settings().allow_negative_box) boxMis.push(`${b.name} negative`);
  }
  add('box_balances_match_ledger', !boxMis.length, boxMis.join('; ') || `boxes total ${boxTotal}`, { v: { total: boxTotal, n: db.val('SELECT COUNT(*) FROM cash_boxes') }, items: boxMis });

  const supMis = [];
  for (const s of db.all('SELECT * FROM suppliers')) {
    const led = -sumAcc(s.account_id);
    const fromDocs = db.val(`SELECT
      COALESCE((SELECT SUM(total) FROM supplier_bills WHERE supplier_id=?1 AND status='posted'),0)
      + COALESCE((SELECT SUM(total) FROM expenses WHERE supplier_id=?1 AND pay_mode='supplier' AND status='posted'),0)
      + COALESCE((SELECT SUM(amount) FROM openings WHERE target='supplier' AND target_id=?1 AND status='posted'),0)
      - COALESCE((SELECT SUM(amount) FROM payments WHERE supplier_id=?1 AND purpose='supplier' AND status='posted'),0)`, [s.id]) - journalOn(s.account_id);
    if (led !== fromDocs) supMis.push(`${s.name}: ledger ${led} vs docs ${fromDocs}`);
  }
  add('supplier_balances_match_ledger', !supMis.length, supMis.join('; ') || `${db.val('SELECT COUNT(*) FROM suppliers')} suppliers ok`, { v: { n: db.val('SELECT COUNT(*) FROM suppliers') }, items: supMis });

  const empMis = [];
  for (const e of db.all('SELECT * FROM employees')) {
    const led = sumAcc(e.adv_account_id);
    const advs = db.all("SELECT id FROM advances WHERE employee_id=? AND status='posted'", [e.id]).reduce((s, a) => s + docs.advanceRemaining(db, a.id).remaining, 0);
    const opening = db.val("SELECT COALESCE(SUM(amount),0) FROM openings WHERE target='employee' AND target_id=? AND status='posted'", [e.id]) + journalOn(e.adv_account_id);
    const unlinked = db.val("SELECT COALESCE(SUM(amount),0) FROM receipts WHERE employee_id=? AND source='employee' AND advance_id IS NULL AND status='posted'", [e.id]);
    if (led !== advs + opening - unlinked) empMis.push(`${e.name}: ledger ${led} vs advances ${advs + opening - unlinked}`);
    if (led < 0) empMis.push(`${e.name}: negative advance balance`);
  }
  add('employee_advances_match_ledger', !empMis.length, empMis.join('; ') || `${db.val('SELECT COUNT(*) FROM employees')} employees ok`, { v: { n: db.val('SELECT COUNT(*) FROM employees') }, items: empMis });

  const payMis = [];
  const payable = -sumAcc(db.val("SELECT id FROM accounts WHERE kind='salaries_payable'"));
  const owed = db.val(`SELECT COALESCE(SUM(pl.net),0) FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id WHERE p.status='posted'`)
    - db.val("SELECT COALESCE(SUM(amount),0) FROM payments WHERE purpose='salary' AND status='posted'");
  if (payable !== owed) payMis.push(`payable ${payable} vs payroll-unpaid ${owed}`);
  const over = db.all(`SELECT pl.id FROM payroll_lines pl WHERE pl.net < (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted')`);
  if (over.length) payMis.push(`${over.length} overpaid payroll lines`);
  const dup = db.all("SELECT period, COUNT(*) n FROM payrolls WHERE status IN ('draft','posted') GROUP BY period HAVING n>1");
  if (dup.length) payMis.push('duplicate payroll periods ' + dup.map(d => d.period).join(','));
  add('salaries_payable_match_payroll', !payMis.length, payMis.join('; ') || `unpaid salaries ${payable}`, { v: { amount: payable }, items: payMis });

  const woMis = db.all("SELECT w.number FROM work_orders w WHERE (SELECT COALESCE(SUM(amount),0) FROM receipts WHERE work_order_id=w.id AND status='posted') > w.total");
  add('work_orders_not_overpaid', !woMis.length, woMis.map(w => w.number).join(', ') || 'ok', { items: woMis.map(w => w.number) });

  v2checks(core, add, sumAcc, journalOn);
  return { ok: checks.every(c => c.ok), checks, at: core.nowISO() };
}

/** v2: sub-ledgers vs control accounts, inventory, VAT, documents arithmetic, allocations, ZATCA chain, period locks. */
function v2checks(core, add, sumAcc, journalOn) {
  const db = core.db; const ledger = require('./ledger'); const { vatOf } = require('./money');
  // AR: each customer from documents == ledger; sum == control group 1103
  const arMis = []; let arDocs = 0;
  for (const c of db.all('SELECT * FROM customers')) {
    const led = sumAcc(c.account_id);
    const docsBal = db.val(`SELECT COALESCE((SELECT SUM(CASE kind WHEN 'credit' THEN -total ELSE total END) FROM sales_invoices WHERE customer_id=?1 AND status='posted'),0)
      - COALESCE((SELECT SUM(amount) FROM receipts WHERE customer_id=?1 AND source='customer' AND status='posted'),0)`, [c.id]) + journalOn(c.account_id);
    arDocs += docsBal;
    if (led !== docsBal) arMis.push(`${c.code}: ledger ${led} vs docs ${docsBal}`);
  }
  const arCtl = ledger.groupBalance(db, '1103');
  add('ar_subledger_equals_control', !arMis.length && arDocs === arCtl, arMis.slice(0, 5).join('; ') || `AR control ${arCtl} = customers ${arDocs}`, { v: { a: arCtl, b: arDocs }, items: arMis });
  // AP: sum of supplier sub-ledgers (documents) == control group 2101
  const apDocs = db.all('SELECT id, account_id FROM suppliers').reduce((a, s) => a + sumAcc(s.account_id), 0);
  const apCtl = ledger.groupBalance(db, '2101');
  add('ap_subledger_equals_control', apDocs === apCtl, `AP control ${-apCtl} = suppliers ${-apDocs}`, { v: { a: -apCtl, b: -apDocs } });
  // Inventory: stock movement value == inventory control; per-document moves match lines; no negative stock
  const mv = db.val('SELECT COALESCE(SUM(value),0) FROM stock_moves');
  const invCtl = ledger.groupBalance(db, '1104');
  add('inventory_value_equals_ledger', mv === invCtl, `moves ${mv} vs ledger ${invCtl}`, { v: { a: mv, b: invCtl } });
  const negs = core.settings().allow_negative_stock ? [] : db.all('SELECT product_id, warehouse_id, SUM(qty) q FROM stock_moves GROUP BY product_id, warehouse_id HAVING q<0');
  const qtyMis = [];
  for (const d of db.all("SELECT id, number, kind, status FROM stock_docs WHERE status<>'draft'")) {
    const lines = db.val('SELECT COALESCE(SUM(ABS(qty)),0) FROM stock_doc_lines WHERE doc_id=?', [d.id]);
    const moved = db.val("SELECT COALESCE(SUM(CASE WHEN kind='transfer_in' THEN 0 ELSE ABS(qty) END),0) FROM stock_moves WHERE doc_type='stock' AND doc_id=? AND kind<>'reversal'", [d.id]);
    const net = db.val("SELECT COALESCE(SUM(qty),0) FROM stock_moves WHERE doc_type='stock' AND doc_id=?", [d.id]);
    if (lines !== moved || (d.status === 'cancelled' && net !== 0) || (d.kind === 'transfer' && net !== 0)) qtyMis.push(d.number);
  }
  for (const i of db.all("SELECT id, number, status, kind, restock, warehouse_id FROM sales_invoices WHERE status='posted'")) {
    const want = db.val("SELECT COALESCE(SUM(l.billable_qty * l.unit_factor / 1000),0) FROM sales_invoice_lines l JOIN products p ON p.id=l.product_id WHERE l.invoice_id=? AND p.type='product' " + (i.kind === 'credit' ? 'AND l.ref_line_id IS NOT NULL' : ''), [i.id]);
    const got = db.val("SELECT COALESCE(SUM(ABS(qty)),0) FROM stock_moves WHERE doc_type='invoice' AND doc_id=?", [i.id]);
    if ((i.kind === 'credit' && !i.restock ? 0 : want) !== got && Math.abs(want - got) > db.val("SELECT COUNT(*) FROM sales_invoice_lines WHERE invoice_id=?", [i.id])) qtyMis.push(i.number);
  }
  add('stock_qty_matches_documents', !qtyMis.length && !negs.length, qtyMis.slice(0, 8).join(', ') + (negs.length ? ` negative stock: ${negs.length}` : '') || `${db.val('SELECT COUNT(*) FROM stock_moves')} moves ok`, { v: { n: db.val('SELECT COUNT(*) FROM stock_moves'), neg: negs.length }, items: qtyMis });
  // Sales documents arithmetic: lines sum to header; VAT per line = round(net * rate); credit notes never exceed the invoice
  const arith = [];
  for (const s of db.all("SELECT * FROM sales_invoices WHERE status<>'draft'")) {
    const L = db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=?', [s.id]);
    const net = L.reduce((a, l) => a + l.net, 0), vat = L.reduce((a, l) => a + l.vat, 0);
    if (net !== s.taxable || vat !== s.vat || s.total !== net + vat) arith.push(s.number + ' totals');
    for (const l of L) if (l.vat !== vatOf(l.net, l.vat_rate) || l.net !== l.gross - l.line_discount - l.doc_discount || l.total !== l.net + l.vat) { arith.push(s.number + ' line ' + l.pos); break; }
    if (s.kind === 'credit' && s.status === 'posted') { const ref = db.get('SELECT total FROM sales_invoices WHERE id=?', [s.ref_invoice_id]); const all = db.val("SELECT SUM(total) FROM sales_invoices WHERE ref_invoice_id=? AND kind='credit' AND status='posted'", [s.ref_invoice_id]); const deb = db.val("SELECT COALESCE(SUM(total),0) FROM sales_invoices WHERE ref_invoice_id=? AND kind='debit' AND status='posted'", [s.ref_invoice_id]); if (all > ref.total + deb) arith.push(s.number + ' over-credit'); }
  }
  add('sales_documents_arithmetic', !arith.length, arith.slice(0, 8).join(', ') || `${db.val("SELECT COUNT(*) FROM sales_invoices WHERE status<>'draft'")} documents ok`, { v: { n: db.val("SELECT COUNT(*) FROM sales_invoices WHERE status<>'draft'") }, items: arith });
  // Allocations: never above the receipt / payment, never above the invoice / bill
  const al = [];
  al.push(...db.all("SELECT r.number FROM receipts r WHERE r.status='posted' AND (SELECT COALESCE(SUM(amount),0) FROM receipt_allocations WHERE receipt_id=r.id) > r.amount").map(r => r.number));
  al.push(...db.all("SELECT s.number FROM sales_invoices s WHERE s.status='posted' AND (SELECT COALESCE(SUM(a.amount),0) FROM receipt_allocations a JOIN receipts r ON r.id=a.receipt_id WHERE a.invoice_id=s.id AND r.status='posted') > s.total").map(r => r.number));
  al.push(...db.all("SELECT p.number FROM payments p WHERE p.status='posted' AND (SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE payment_id=p.id) > p.amount").map(r => r.number));
  al.push(...db.all("SELECT b.number FROM supplier_bills b WHERE b.status='posted' AND (SELECT COALESCE(SUM(a.amount),0) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id WHERE a.bill_id=b.id AND p.status='posted') > b.total").map(r => r.number));
  add('allocations_within_limits', !al.length, al.join(', ') || 'ok', { items: al });
  // VAT report == VAT accounts
  const vr = require('./reports2').vatData(core, {});
  add('vat_report_equals_vat_accounts', vr.salesVat === vr.ledger.vat_out && vr.purVat === vr.ledger.vat_in, `output report ${vr.salesVat} / ledger ${vr.ledger.vat_out}; input report ${vr.purVat} / ledger ${vr.ledger.vat_in}`, { v: { out: vr.salesVat, out_l: vr.ledger.vat_out, in: vr.purVat, in_l: vr.ledger.vat_in } });
  // ZATCA: ICV consecutive per chain, PIH = previous hash, stored hash = recomputed hash
  const zc = require('./zatca/c14n'); const zbad = [];
  for (const chain of db.all('SELECT DISTINCT egs_id FROM zatca_docs')) {
    const docs = db.all(`SELECT * FROM zatca_docs WHERE egs_id ${chain.egs_id ? '=' + chain.egs_id : 'IS NULL'} ORDER BY icv`);
    let prev = null;
    for (const d of docs) {
      if (prev && (d.icv !== prev.icv + 1 || d.pih !== prev.hash)) zbad.push(`icv ${d.icv} chain`);
      if (!prev && d.pih !== require('./zatca/ubl').FIRST_PIH) zbad.push(`icv ${d.icv} first PIH`);
      if (zc.invoiceHash(d.xml) !== d.hash) zbad.push(`icv ${d.icv} hash`);
      prev = d;
    }
  }
  const missing = db.val("SELECT COUNT(*) FROM sales_invoices s WHERE s.status='posted' AND NOT EXISTS (SELECT 1 FROM zatca_docs z WHERE z.invoice_id=s.id)");
  add('zatca_chain_and_hashes', !zbad.length && !missing, zbad.slice(0, 6).join(', ') + (missing ? ` ${missing} posted without QR/XML` : '') || `${db.val('SELECT COUNT(*) FROM zatca_docs')} documents chained`, { v: { n: db.val('SELECT COUNT(*) FROM zatca_docs'), missing }, items: zbad });
  // Locked periods: no entry created after the lock inside the locked period
  const late = db.val('SELECT COUNT(*) FROM journal_entries e JOIN fiscal_periods p ON e.date BETWEEN p.start_date AND p.end_date WHERE p.locked=1 AND e.created_at > p.locked_at AND e.doc_type<>\'closing\'');
  add('locked_periods_untouched', !late, late ? `${late} entries after lock` : 'ok', { count: late });
  // no postings to group accounts
  const grp = db.val('SELECT COUNT(*) FROM journal_lines l JOIN accounts a ON a.id=l.account_id WHERE a.is_group=1');
  add('no_postings_on_group_accounts', !grp, grp ? `${grp} lines` : 'ok', { count: grp });
}
module.exports = { integrity };
