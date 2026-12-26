'use strict';
// Monthly payroll: basic + allowances + additions - deductions - advance installments = net.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const docs = require('./docs');

/** Posted advances of an employee still open for a period, FIFO, with remaining amounts. */
function openAdvances(db, employeeId, period) {
  return db.all("SELECT id FROM advances WHERE employee_id=? AND status='posted' AND start_period<=? ORDER BY date, id", [employeeId, period])
    .map(a => docs.advanceRemaining(db, a.id)).filter(r => r.remaining > 0)
    .map(r => ({ id: r.advance.id, number: r.advance.number, installment: r.advance.installment, remaining: r.remaining }));
}

function allocate(db, lineId, employeeId, period, amount) {
  db.run('DELETE FROM payroll_advance_alloc WHERE payroll_line_id=?', [lineId]);
  if (!amount) return;
  let left = amount;
  for (const a of openAdvances(db, employeeId, period)) {
    if (left <= 0) break;
    const take = Math.min(left, a.remaining);
    db.run('INSERT INTO payroll_advance_alloc(payroll_line_id,advance_id,amount) VALUES (?,?,?)', [lineId, a.id, take]);
    left -= take;
  }
  if (left > 0) fail('ADV_DEDUCTION_EXCEEDS', { remaining: amount - left });
}

function recalc(db, payrollId) {
  const t = db.get('SELECT COALESCE(SUM(basic+allowances+additions),0) g, COALESCE(SUM(deductions),0) d, COALESCE(SUM(advance_deduction),0) a, COALESCE(SUM(net),0) n FROM payroll_lines WHERE payroll_id=?', [payrollId]);
  db.run('UPDATE payrolls SET gross=?, deductions=?, advances=?, net=? WHERE id=?', [t.g, t.d, t.a, t.n, payrollId]);
}

function generate(core, x) {
  V.obj(x); const db = core.db;
  const period = V.period(x.period, 'period');
  const date = V.date(x.date || `${period}-${String(new Date(Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`, 'date');
  return db.tx(() => {
    if (db.get("SELECT id FROM payrolls WHERE period=? AND status IN ('draft','posted')", [period])) fail('PAYROLL_EXISTS', { period });
    const id = db.insert("INSERT INTO payrolls(date,status,memo,period,created_by,created_at) VALUES (?,?,?,?,?,?)", [date, 'draft', V.text(x.memo, 'memo'), period, core.userId(), core.nowISO()]);
    const emps = db.all('SELECT * FROM employees WHERE active=1 AND (basic+allowances)>0 ORDER BY code');
    if (!emps.length) fail('NO_EMPLOYEES');
    for (const e of emps) {
      const open = openAdvances(db, e.id, period);
      const gross = e.basic + e.allowances;
      let adv = open.reduce((s, a) => s + Math.min(a.installment, a.remaining), 0);
      adv = Math.min(adv, gross);
      const lid = db.insert('INSERT INTO payroll_lines(payroll_id,employee_id,basic,allowances,additions,deductions,advance_deduction,net) VALUES (?,?,?,?,0,0,?,?)', [id, e.id, e.basic, e.allowances, adv, gross - adv]);
      allocate(db, lid, e.id, period, adv);
    }
    recalc(db, id);
    core.audit('create', 'payroll', id, { period });
    return id;
  });
}

function updateLine(core, x) {
  V.obj(x); const db = core.db;
  return db.tx(() => {
    const l = db.get('SELECT pl.*, p.status, p.period FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id WHERE pl.id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND');
    if (l.status !== 'draft') fail('IMMUTABLE');
    const additions = V.money(x.additions, 'additions', { min: 0, req: false });
    const deductions = V.money(x.deductions, 'deductions', { min: 0, req: false });
    const adv = V.money(x.advance_deduction, 'advance_deduction', { min: 0, req: false });
    const note = V.str(x.note, 'note', { max: 200 });
    const net = l.basic + l.allowances + additions - deductions - adv;
    if (net < 0) fail('NEGATIVE_NET');
    db.run('UPDATE payroll_lines SET additions=?, deductions=?, advance_deduction=?, net=?, note=? WHERE id=?', [additions, deductions, adv, net, note, l.id]);
    allocate(db, l.id, l.employee_id, l.period, adv);
    recalc(db, l.payroll_id);
    core.audit('update_line', 'payroll', l.payroll_id, { line: l.id, additions, deductions, advance_deduction: adv });
  });
}

function getPayroll(core, id) {
  const db = core.db;
  const p = docs.get(core, 'payroll', id);
  p.lines = db.all(`SELECT pl.*, e.code, e.name, e.job, e.iban,
     (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted') AS paid
     FROM payroll_lines pl JOIN employees e ON e.id=pl.employee_id WHERE pl.payroll_id=? ORDER BY e.code`, [p.id]);
  for (const l of p.lines) l.allocations = db.all('SELECT x.amount, a.number, a.id AS advance_id FROM payroll_advance_alloc x JOIN advances a ON a.id=x.advance_id WHERE x.payroll_line_id=?', [l.id]);
  return p;
}

docs.TYPES.payroll = {
  table: 'payrolls', code: 'PR', module: 'payroll',
  normalize(core, x) { // only the header (date/memo) is editable on a draft
    if (!x.id) fail('USE_GENERATE');
    const cur = core.db.get('SELECT * FROM payrolls WHERE id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND');
    return { date: V.date(x.date, 'date'), memo: V.text(x.memo, 'memo'), period: cur.period };
  },
  validatePost(core, d) {
    const db = core.db;
    const lines = db.all('SELECT * FROM payroll_lines WHERE payroll_id=?', [d.id]);
    if (!lines.length) fail('NO_EMPLOYEES');
    // re-check every allocation against advances' remaining at this moment
    const need = {};
    for (const l of lines) {
      if (l.basic + l.allowances + l.additions - l.deductions - l.advance_deduction !== l.net || l.net < 0) fail('NEGATIVE_NET');
      const alloc = db.val('SELECT COALESCE(SUM(amount),0) FROM payroll_advance_alloc WHERE payroll_line_id=?', [l.id]);
      if (alloc !== l.advance_deduction) fail('ADV_DEDUCTION_EXCEEDS', { remaining: alloc });
      for (const a of db.all('SELECT advance_id, amount FROM payroll_advance_alloc WHERE payroll_line_id=?', [l.id])) need[a.advance_id] = (need[a.advance_id] || 0) + a.amount;
    }
    for (const [aid, amt] of Object.entries(need)) { const r = docs.advanceRemaining(db, +aid); if (amt > r.remaining) fail('ADV_DEDUCTION_EXCEEDS', { remaining: r.remaining }); }
    recalc(db, d.id);
  },
  lines(core, d) {
    const db = core.db;
    const t = db.get('SELECT COALESCE(SUM(basic+allowances+additions-deductions),0) cost, COALESCE(SUM(net),0) net FROM payroll_lines WHERE payroll_id=?', [d.id]);
    const memo = `رواتب ${d.period}`;
    const L = [{ account_id: ledger.systemAccount(db, 'salaries_expense'), debit: t.cost, memo }];
    for (const r of db.all('SELECT e.adv_account_id acc, SUM(pl.advance_deduction) amt FROM payroll_lines pl JOIN employees e ON e.id=pl.employee_id WHERE pl.payroll_id=? GROUP BY e.adv_account_id HAVING amt>0', [d.id]))
      L.push({ account_id: r.acc, credit: r.amt, memo: memo + ' — خصم سلفة' });
    if (t.net > 0) L.push({ account_id: ledger.systemAccount(db, 'salaries_payable'), credit: t.net, memo });
    return L;
  },
  canCancel(core, d) {
    if (core.db.val("SELECT COUNT(*) FROM payments p JOIN payroll_lines pl ON pl.id=p.payroll_line_id WHERE pl.payroll_id=? AND p.status='posted'", [d.id])) fail('PAYROLL_HAS_PAYMENTS');
  },
};

/** Lines of posted payrolls with remaining unpaid salary (for salary payment vouchers). */
function unpaidLines(core, { employee_id } = {}) {
  return core.db.all(`SELECT pl.id, pl.net, p.period, p.number, e.id employee_id, e.name,
      pl.net - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted') AS remaining
    FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id JOIN employees e ON e.id=pl.employee_id
    WHERE p.status='posted' AND (?1 IS NULL OR e.id=?1) AND pl.net > (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted')
    ORDER BY p.period, e.name`, [employee_id || null]);
}

module.exports = { generate, updateLine, getPayroll, openAdvances, unpaidLines };
