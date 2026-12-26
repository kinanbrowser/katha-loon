'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh, bal, boxAcc } = require('./helpers');
const D = C.docs;
const sys = (core, k) => C.ledger.systemAccount(core.db, k);
const entryOf = (core, type, id) => { const d = D.get(core, type, id); return core.db.all('SELECT * FROM journal_lines WHERE entry_id=?', [d.entry_id]); };
const balanced = lines => lines.reduce((s, l) => s + l.debit, 0) === lines.reduce((s, l) => s + l.credit, 0);
const ok = core => { const r = C.integrity.integrity(core); assert.ok(r.ok, JSON.stringify(r.checks.filter(c => !c.ok))); };
const fund = (core, amt = 10000000) => D.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: amt });

test('every document type posts exactly one balanced entry', async () => {
  const core = await fresh();
  fund(core);
  const sAcc = core.db.val('SELECT account_id FROM suppliers WHERE id=?', [core.sup]);
  const eAcc = core.db.val('SELECT adv_account_id FROM employees WHERE id=?', [core.emp]);
  const wo = C.wo.saveWorkOrder(core, { date: '2026-12-01', customer_name: 'مؤسسة النخبة', title: 'لوحة واجهة', items: [{ description: 'لوحة', unit: 'piece', qty: 1000, unit_price: 2200000 }] });
  const cases = [
    ['receipt', { date: '2026-12-02', box_id: core.box1, amount: 1265000, received_from: 'النخبة', work_order_id: wo }],
    ['receipt', { date: '2026-12-02', box_id: core.box1, amount: 11500, received_from: 'عميل', vat_included: true, method: 'mada' }],
    ['receipt', { date: '2026-12-02', box_id: core.box2, amount: 50000, source: 'capital', received_from: 'المالك', method: 'transfer' }],
    ['payment', { date: '2026-12-03', box_id: core.box1, amount: 300000, purpose: 'supplier', supplier_id: core.sup, method: 'cheque', cheque_no: '1234', cheque_date: '2026-12-10' }],
    ['payment', { date: '2026-12-03', box_id: core.box1, amount: 11500, purpose: 'expense', category_id: core.cat, paid_to: 'محطة', vat_included: true }],
    ['payment', { date: '2026-12-03', box_id: core.box1, amount: 1000, purpose: 'capital', paid_to: 'المالك' }],
    ['expense', { date: '2026-12-04', category_id: core.cat, net: 10000, with_vat: true, pay_mode: 'box', box_id: core.box1, vendor: 'مكتبة' }],
    ['expense', { date: '2026-12-04', category_id: core.cat, net: 20000, pay_mode: 'supplier', supplier_id: core.sup }],
    ['bill', { date: '2026-12-05', supplier_id: core.sup, category_id: core.cat, net: 1000000, with_vat: true, memo: 'ألواح أكريليك' }],
    ['transfer', { date: '2026-12-06', from_box_id: core.box1, to_box_id: core.box2, amount: 100000 }],
    ['opening', { date: '2026-01-01', target: 'supplier', target_id: core.sup, amount: 1845000 }],
    ['opening', { date: '2026-01-01', target: 'employee', target_id: core.emp, amount: 10000 }],
    ['advance', { date: '2026-12-07', box_id: core.box1, amount: 150000, employee_id: core.emp, installments: 3, start_period: '2026-12' }],
  ];
  for (const [type, x] of cases) {
    const r = D.create(core, type, x);
    assert.match(r.number, /^[A-Z]+-2026-\d{4}$/);
    const lines = entryOf(core, type, r.id);
    assert.ok(lines.length >= 2 && balanced(lines), type + ' balanced');
    assert.equal(core.db.val('SELECT COUNT(*) FROM journal_entries WHERE doc_type=? AND doc_id=?', [type, r.id]), 1);
  }
  // spot-check account effects
  assert.equal(bal(core, sys(core, 'vat_out')), -1500);
  assert.equal(bal(core, sys(core, 'vat_in')), 1500 + 1500 + 150000);
  assert.equal(-bal(core, sAcc), 1845000 + 20000 + 1150000 - 300000);
  assert.equal(bal(core, eAcc), 160000);
  const pid = C.payroll.generate(core, { period: '2026-12' });
  const pr = D.post(core, 'payroll', pid);
  assert.ok(balanced(entryOf(core, 'payroll', pr.id)));
  ok(core);
});

test('unbalanced or malformed entries are rejected', async () => {
  const core = await fresh();
  const a = boxAcc(core, core.box1), cap = sys(core, 'capital');
  assert.throws(() => core.db.tx(() => C.ledger.postEntry(core, { date: '2026-12-01', doc_type: 'x', doc_id: 1, lines: [{ account_id: a, debit: 100 }, { account_id: cap, credit: 99 }] })), /UNBALANCED/);
  assert.throws(() => core.db.tx(() => C.ledger.postEntry(core, { date: '2026-12-01', doc_type: 'x', doc_id: 1, lines: [{ account_id: a, debit: 100, credit: 100 }, { account_id: cap, credit: 0 }] })), /UNBALANCED/);
  assert.throws(() => core.db.tx(() => C.ledger.postEntry(core, { date: '2026-12-01', doc_type: 'x', doc_id: 1, lines: [{ account_id: a, debit: 1.5 }, { account_id: cap, credit: 1.5 }] })), /UNBALANCED/);
  assert.throws(() => C.ledger.postEntry(core, { date: '2026-12-01', doc_type: 'x', doc_id: 1, lines: [] }), /transaction/);
  assert.equal(core.db.val('SELECT COUNT(*) FROM journal_entries'), 0);
  // ledger rows are append-only at the DB level
  fund(core, 1000);
  assert.throws(() => core.db.run('UPDATE journal_lines SET debit=5'), /LEDGER_IMMUTABLE/);
  assert.throws(() => core.db.run('DELETE FROM journal_entries'), /LEDGER_IMMUTABLE/);
});

test('cancel creates one reversal entry and restores balances; posted docs are immutable', async () => {
  const core = await fresh(); fund(core, 500000);
  const before = bal(core, boxAcc(core, core.box1));
  const r = D.create(core, 'payment', { date: '2026-12-10', box_id: core.box1, amount: 120000, purpose: 'supplier', supplier_id: core.sup });
  assert.equal(bal(core, boxAcc(core, core.box1)), before - 120000);
  assert.throws(() => D.saveDraft(core, 'payment', { id: r.id, date: '2026-12-10', box_id: core.box1, amount: 1, purpose: 'supplier', supplier_id: core.sup }), /IMMUTABLE/);
  assert.throws(() => D.deleteDraft(core, 'payment', r.id), /IMMUTABLE/);
  assert.throws(() => D.cancel(core, 'payment', r.id, ''), /REQUIRED/);
  D.cancel(core, 'payment', r.id, 'خطأ في المبلغ');
  const doc = D.get(core, 'payment', r.id);
  assert.equal(doc.status, 'cancelled');
  assert.equal(core.db.val('SELECT COUNT(*) FROM journal_entries WHERE doc_type=? AND doc_id=? AND is_reversal=1', ['payment', r.id]), 1);
  assert.equal(bal(core, boxAcc(core, core.box1)), before);
  assert.throws(() => D.cancel(core, 'payment', r.id, 'again'), /NOT_POSTED/);
  // reissue: cancel + new draft copy
  const r2 = D.create(core, 'payment', { date: '2026-12-10', box_id: core.box1, amount: 1000, purpose: 'supplier', supplier_id: core.sup });
  const { id: nid } = D.reissue(core, 'payment', r2.id, 'تصحيح');
  assert.equal(D.get(core, 'payment', nid).status, 'draft');
  assert.equal(D.get(core, 'payment', nid).amount, 1000);
  const audit = core.db.all("SELECT action FROM audit_log WHERE entity='payment' AND entity_id=?", [r.id]).map(a => a.action);
  assert.deepEqual(audit, ['create', 'post', 'cancel']);
  ok(core);
});

test('gap-free numbering per type and year; drafts do not consume numbers', async () => {
  const core = await fresh(); fund(core);
  const mk = date => D.saveDraft(core, 'receipt', { date, box_id: core.box1, amount: 100, received_from: 'x' });
  const a = mk('2026-03-01'), b = mk('2026-03-02'), c = mk('2025-12-31');
  D.deleteDraft(core, 'receipt', a);
  assert.equal(D.post(core, 'receipt', b).number, 'RV-2026-0001');
  assert.equal(D.post(core, 'receipt', c).number, 'RV-2025-0001');
  const d = D.create(core, 'receipt', { date: '2026-04-01', box_id: core.box1, amount: 100, received_from: 'y' });
  assert.equal(d.number, 'RV-2026-0002');
  D.cancel(core, 'receipt', d.id, 'x');
  assert.equal(D.create(core, 'receipt', { date: '2026-04-01', box_id: core.box1, amount: 100, received_from: 'y' }).number, 'RV-2026-0003');
  // failed post rolls the sequence back (no gap)
  const big = D.saveDraft(core, 'payment', { date: '2026-04-02', box_id: core.box1, amount: 999999999, purpose: 'capital', paid_to: 'x' });
  assert.throws(() => D.post(core, 'payment', big), /NEGATIVE_BOX/);
  assert.equal(D.create(core, 'payment', { date: '2026-04-02', box_id: core.box1, amount: 1, purpose: 'capital', paid_to: 'x' }).number, 'PV-2026-0001');
  // custom prefix
  core.setSetting('prefixes', { ...core.settings().prefixes, RV: 'QB' });
  assert.equal(D.create(core, 'receipt', { date: '2026-04-03', box_id: core.box1, amount: 1, received_from: 'z' }).number, 'QB-2026-0004');
  ok(core);
});

test('cash box cannot go negative unless allowed (then warns)', async () => {
  const core = await fresh(); fund(core, 10000);
  assert.throws(() => D.create(core, 'payment', { date: '2026-12-01', box_id: core.box1, amount: 10001, purpose: 'capital', paid_to: 'x' }), e => e.code === 'NEGATIVE_BOX');
  assert.throws(() => D.create(core, 'transfer', { date: '2026-12-01', from_box_id: core.box2, to_box_id: core.box1, amount: 1 }), e => e.code === 'NEGATIVE_BOX');
  assert.equal(core.db.val("SELECT COUNT(*) FROM payments"), 0, 'whole transaction rolled back');
  D.create(core, 'payment', { date: '2026-12-01', box_id: core.box1, amount: 10000, purpose: 'capital', paid_to: 'x' });
  assert.equal(bal(core, boxAcc(core, core.box1)), 0);
  // cancelling a receipt that was already spent would make the box negative
  const r = D.create(core, 'receipt', { date: '2026-12-02', box_id: core.box1, amount: 500, received_from: 'x' });
  D.create(core, 'payment', { date: '2026-12-02', box_id: core.box1, amount: 500, purpose: 'capital', paid_to: 'x' });
  assert.throws(() => D.cancel(core, 'receipt', r.id, 'x'), e => e.code === 'NEGATIVE_BOX');
  core.setSetting('allow_negative_box', true); core.takeWarnings();
  D.create(core, 'payment', { date: '2026-12-03', box_id: core.box1, amount: 700, purpose: 'capital', paid_to: 'x' });
  assert.equal(core.takeWarnings()[0].code, 'NEGATIVE_BOX_WARN');
  assert.equal(bal(core, boxAcc(core, core.box1)), -700);
});

test('payroll with advances, salary payment limits, double payroll prevention', async () => {
  const core = await fresh(); fund(core, 5000000);
  const emp2 = C.masters.saveEmployee(core, { name: 'أحمد', basic: 400000, allowances: 0 });
  const adv = D.create(core, 'advance', { date: '2026-10-05', box_id: core.box1, amount: 100000, employee_id: core.emp, installments: 3, start_period: '2026-11' });
  assert.equal(D.get(core, 'advance', adv.id).installment, 33334);
  // October: advance not yet due
  const oct = C.payroll.getPayroll(core, C.payroll.generate(core, { period: '2026-10' }));
  assert.equal(oct.lines.find(l => l.employee_id === core.emp).advance_deduction, 0);
  D.post(core, 'payroll', oct.id);
  assert.throws(() => C.payroll.generate(core, { period: '2026-10' }), e => e.code === 'PAYROLL_EXISTS');
  // three months of deductions: 33334 + 33334 + 33332
  const deds = [];
  for (const m of ['2026-11', '2026-12', '2027-01']) {
    const p = C.payroll.getPayroll(core, C.payroll.generate(core, { period: m }));
    const l = p.lines.find(x => x.employee_id === core.emp);
    deds.push(l.advance_deduction);
    assert.equal(l.net, 600000 - l.advance_deduction);
    D.post(core, 'payroll', p.id);
  }
  assert.deepEqual(deds, [33334, 33334, 33332]);
  assert.equal(D.advanceRemaining(core.db, adv.id).remaining, 0);
  assert.equal(bal(core, core.db.val('SELECT adv_account_id FROM employees WHERE id=?', [core.emp])), 0);
  // salary payable = sum of nets (4 months x 2 employees - deductions)
  assert.equal(-bal(core, sys(core, 'salaries_payable')), 4 * (600000 + 400000) - 100000);
  // pay salary: cannot exceed remaining
  const line = C.payroll.unpaidLines(core, { employee_id: emp2 })[0];
  assert.throws(() => D.create(core, 'payment', { date: '2026-10-31', box_id: core.box1, amount: line.remaining + 1, purpose: 'salary', payroll_line_id: line.id }), e => e.code === 'SALARY_OVERPAY');
  D.create(core, 'payment', { date: '2026-10-31', box_id: core.box1, amount: 250000, purpose: 'salary', payroll_line_id: line.id });
  D.create(core, 'payment', { date: '2026-10-31', box_id: core.box1, amount: 150000, purpose: 'salary', payroll_line_id: line.id });
  assert.throws(() => D.create(core, 'payment', { date: '2026-10-31', box_id: core.box1, amount: 1, purpose: 'salary', payroll_line_id: line.id }), e => e.code === 'SALARY_OVERPAY');
  // cannot cancel a payroll with posted payments, nor an advance already deducted
  assert.throws(() => D.cancel(core, 'payroll', oct.id, 'x'), e => e.code === 'PAYROLL_HAS_PAYMENTS');
  assert.throws(() => D.cancel(core, 'advance', adv.id, 'x'), e => e.code === 'ADVANCE_IN_USE');
  // after cancelling a payroll, the month can be generated again
  const jan = core.db.val("SELECT id FROM payrolls WHERE period='2027-01'");
  D.cancel(core, 'payroll', jan, 'إعادة احتساب');
  assert.equal(D.advanceRemaining(core.db, adv.id).remaining, 33332);
  const jan2 = C.payroll.getPayroll(core, C.payroll.generate(core, { period: '2027-01' }));
  assert.equal(jan2.lines.find(l => l.employee_id === core.emp).advance_deduction, 33332);
  // manual line edit: deduction cannot exceed advance remaining or produce negative net
  const l1 = jan2.lines.find(l => l.employee_id === core.emp);
  assert.throws(() => C.payroll.updateLine(core, { id: l1.id, advance_deduction: 40000 }), e => e.code === 'ADV_DEDUCTION_EXCEEDS');
  assert.throws(() => C.payroll.updateLine(core, { id: l1.id, deductions: 700000 }), e => e.code === 'NEGATIVE_NET');
  C.payroll.updateLine(core, { id: l1.id, additions: 20000, deductions: 5000, advance_deduction: 10000, note: 'إضافي' });
  const after = C.payroll.getPayroll(core, jan2.id).lines.find(l => l.employee_id === core.emp);
  assert.equal(after.net, 600000 + 20000 - 5000 - 10000);
  D.post(core, 'payroll', jan2.id);
  ok(core);
});

test('work order receipts: paid/remaining and overpayment guard; quotation convert', async () => {
  const core = await fresh();
  const q = C.wo.saveQuotation(core, { date: '2026-12-01', valid_until: '2026-12-31', customer_name: 'شركة دار الضيافة', title: 'بروشورات', items: [{ description: 'بروشور A4', unit: 'piece', qty: 5000000, unit_price: 69 }] });
  const qq = C.wo.getQuotation(core, q);
  assert.equal(qq.number, 'QT-2026-0001'); assert.equal(qq.subtotal, 345000); assert.equal(qq.vat, 51750); assert.equal(qq.total, 396750);
  assert.throws(() => C.wo.convertQuotation(core, q), e => e.code === 'QUOTATION_NOT_APPROVED');
  C.wo.setQuotationStatus(core, q, 'sent'); C.wo.setQuotationStatus(core, q, 'accepted');
  assert.equal(C.wo.getQuotation(core, q).approved_by, core.userId());
  const woId = C.wo.convertQuotation(core, q, { date: '2026-12-01', due_date: '2026-12-20' }).work_order_id;
  assert.equal(C.wo.getQuotation(core, q).status, 'converted');
  assert.throws(() => C.wo.convertQuotation(core, q), e => e.code === 'ALREADY_CONVERTED');
  const w = C.wo.getWorkOrder(core, woId);
  assert.equal(w.total, 396750); assert.equal(w.qt_number, 'QT-2026-0001');
  D.create(core, 'receipt', { date: '2026-12-02', box_id: core.box1, amount: 200000, work_order_id: woId });
  assert.throws(() => D.create(core, 'receipt', { date: '2026-12-02', box_id: core.box1, amount: 196751, work_order_id: woId }), e => e.code === 'WO_OVERPAY');
  D.create(core, 'receipt', { date: '2026-12-02', box_id: core.box1, amount: 196750, work_order_id: woId });
  const w2 = C.wo.getWorkOrder(core, woId);
  assert.equal(w2.paid, 396750); assert.equal(w2.remaining, 0); assert.equal(w2.receipts.length, 2);
  assert.throws(() => C.wo.saveWorkOrder(core, { id: woId, date: '2026-12-01', customer_name: 'x', title: 'x', items: [{ description: 'a', qty: 1000, unit_price: 100 }] }), e => e.code === 'WO_TOTAL_BELOW_PAID');
  C.wo.setWorkOrderStatus(core, woId, 'design'); C.wo.setWorkOrderStatus(core, woId, 'delivered');
  assert.equal(C.wo.getWorkOrder(core, woId).log.length, 3);
  ok(core);
});

test('employee repayment receipts reduce advance; cannot over-repay', async () => {
  const core = await fresh(); fund(core);
  const adv = D.create(core, 'advance', { date: '2026-12-01', box_id: core.box1, amount: 50000, employee_id: core.emp, installments: 2, start_period: '2027-01' });
  assert.throws(() => D.create(core, 'receipt', { date: '2026-12-05', box_id: core.box1, amount: 50001, source: 'employee', employee_id: core.emp, advance_id: adv.id }), e => e.code === 'ADV_OVERPAY');
  D.create(core, 'receipt', { date: '2026-12-05', box_id: core.box1, amount: 20000, source: 'employee', employee_id: core.emp, advance_id: adv.id });
  assert.equal(D.advanceRemaining(core.db, adv.id).remaining, 30000);
  ok(core);
});

test('reports: trial balance balances, statements reconcile', async () => {
  const core = await fresh(); fund(core);
  D.create(core, 'opening', { date: '2026-01-01', target: 'supplier', target_id: core.sup, amount: 100000 });
  D.create(core, 'bill', { date: '2026-06-01', supplier_id: core.sup, category_id: core.cat, net: 200000, with_vat: true, memo: 'خامات' });
  D.create(core, 'payment', { date: '2026-07-01', box_id: core.box1, amount: 50000, purpose: 'supplier', supplier_id: core.sup });
  const st = C.reports.supplierStatement(core, { supplier_id: core.sup, from: '2026-05-01', to: '2026-12-31' });
  assert.equal(st.opening, 100000); assert.equal(st.rows.length, 2); assert.equal(st.closing, 100000 + 230000 - 50000);
  assert.equal(st.rows[1].ref, 'PV-2026-0001');
  const tb = C.reports.trialBalance(core, {});
  assert.ok(tb.balanced); assert.equal(tb.total_debit, tb.total_credit);
  const sb = C.reports.supplierBalances(core, {});
  assert.equal(sb.totals.balance, 280000);
  const ex = C.reports.expensesReport(core, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(ex.total, 200000); assert.equal(ex.vat_input, 30000);
  const gj = C.reports.generalJournal(core, {});
  assert.equal(gj.total_debit, gj.total_credit);
});
