'use strict';
// Calendar + tasks: every dated entity in the program surfaces as a linked
// calendar event; tasks are the only new stored entity (migration v6).
// Events are derived live from source records — no duplicated dates to drift.
const { V } = require('./validate');
const { fail } = require('./errors');
const docs = require('./docs');
const { nextNumber } = require('./numbering');

const TASK_STATUS = ['backlog', 'todo', 'in_progress', 'done', 'canceled'];
const TASK_PRIORITY = ['low', 'medium', 'high'];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
// event type -> permission module that gates visibility
const EVENT_MODULE = {
  task: 'tasks', invoice_due: 'invoices', invoice_issue: 'invoices', invoice_supply: 'invoices',
  quotation: 'quotations', quotation_expiry: 'quotations', work_order: 'work_orders', work_order_due: 'work_orders',
  receipt: 'receipts', customer_payment: 'receipts', receipt_cheque: 'receipts',
  payment: 'payments', supplier_payment: 'payments', salary_payment: 'payments', payment_cheque: 'payments',
  bill: 'bills', bill_due: 'bills', supplier_inv: 'bills', expense: 'expenses',
  advance: 'advances', advance_installment: 'advances', payroll: 'payroll', salary_due: 'payroll',
  journal: 'journals', transfer: 'cashboxes', opening: 'cashboxes', stock_doc: 'stock',
  appointment: 'calendar', vat_return: 'reports', holiday: 'calendar', employee_hire: 'employees', fiscal_period: 'accounts', fiscal_year: 'accounts', zatca_expiry: 'zatca',
};
// Sami rule: calendar/dashboard show ONLY what he explicitly scheduled
// (appointments + tasks) plus the automatic VAT return and Saudi holidays.
// Derived document dates (due/delivery/validity/salary/issue…) exist in the
// feed but stay behind an off-by-default UI toggle.
const ACTIONABLE = new Set(['task', 'appointment', 'vat_return', 'holiday']);
const OWN = ACTIONABLE;
const ROUTE = {
  task: '/tasks', invoice_due: '/invoices', invoice_issue: '/invoices', invoice_supply: '/invoices',
  quotation: '/quotations', quotation_expiry: '/quotations', work_order: '/work-orders', work_order_due: '/work-orders',
  receipt: '/receipts', customer_payment: '/receipts', receipt_cheque: '/receipts',
  payment: '/payments', supplier_payment: '/payments', salary_payment: '/payments', payment_cheque: '/payments',
  bill: '/bills', bill_due: '/bills', supplier_inv: '/bills', expense: '/expenses',
  advance: '/advances', advance_installment: '/advances', payroll: '/payroll', salary_due: '/payroll',
  journal: '/journals', transfer: '/transfers', opening: '/openings', stock_doc: '/stock',
  appointment: '/calendar', vat_return: '/reports/vat_return', employee_hire: '/employees', fiscal_period: '/fiscal', fiscal_year: '/fiscal', zatca_expiry: '/settings/zatca',
};
// date fields that may be moved by dragging (everything issued/posted stays put)
const RESCHEDULABLE = {
  task: { table: 'tasks', col: 'due_date', mod: 'tasks' },
  work_order_due: { table: 'work_orders', col: 'due_date', mod: 'work_orders', guard: r => !['delivered', 'cancelled'].includes(r.status) && r.due_date >= r.date },
  quotation_expiry: { table: 'quotations', col: 'valid_until', mod: 'quotations', guard: r => ['draft', 'sent'].includes(r.status) && r.valid_until >= r.date },
  invoice_due: { table: 'sales_invoices', col: 'due_date', mod: 'invoices', guard: r => r.status !== 'cancelled' && r.kind !== 'credit' && r.due_date >= r.date },
  bill_due: { table: 'supplier_bills', col: 'due_date', mod: 'bills', guard: r => r.status !== 'cancelled' && r.due_date >= r.date },
  appointment: { table: 'appointments', col: 'date', mod: 'calendar', guard: r => r.status === 'open' },
  payroll: { table: 'payrolls', col: 'date', mod: 'payroll', guard: r => r.status === 'draft' },
};

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const addMonths = (period, n) => { const [y, m] = period.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const periodEnd = period => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const color = (x, field = 'color') => { if (!x) return null; const s = V.str(x, field, { max: 7 }); if (!COLOR_RE.test(s)) fail('INVALID_CHOICE', { field }); return s.toLowerCase(); };

function taskRow(r) { return r ? { ...r, labels: r.labels ? JSON.parse(r.labels) : [] } : r; }
function listTasks(core, x = {}) {
  const db = core.db; const w = [], p = [];
  if (x.q) { w.push('(norm_ar(t.title) LIKE ? OR norm_ar(t.number) LIKE ? OR norm_ar(t.notes) LIKE ?)'); const like = require('../shared/arabic').fuzzyLike(String(x.q).slice(0, 60)); p.push(like, like, like); }
  if (x.status) { const s = Array.isArray(x.status) ? x.status : [x.status]; for (const v of s) V.oneOf(v, TASK_STATUS, 'status'); w.push(`t.status IN (${s.map(() => '?').join(',')})`); p.push(...s); }
  if (x.priority) { const s = Array.isArray(x.priority) ? x.priority : [x.priority]; for (const v of s) V.oneOf(v, TASK_PRIORITY, 'priority'); w.push(`t.priority IN (${s.map(() => '?').join(',')})`); p.push(...s); }
  if (x.assignee_id) { w.push('t.assignee_id=?'); p.push(V.id(x.assignee_id, 'assignee_id')); }
  if (x.from) { w.push('t.due_date>=?'); p.push(V.date(x.from, 'from')); }
  if (x.to) { w.push('t.due_date<=?'); p.push(V.date(x.to, 'to')); }
  const rows = db.all(`SELECT t.*, u.name assignee_name, c.name creator_name FROM tasks t
    LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN users c ON c.id=t.created_by
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY t.due_date IS NULL, t.due_date, t.id DESC LIMIT 1000`, p);
  return rows.map(taskRow);
}
function getTask(core, id) {
  const r = core.db.get(`SELECT t.*, u.name assignee_name, c.name creator_name FROM tasks t
    LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN users c ON c.id=t.created_by WHERE t.id=?`, [V.id(id, 'id')]) || fail('NOT_FOUND');
  return taskRow(r);
}
function saveTask(core, x) {
  V.obj(x); const db = core.db;
  const labels = x.labels === undefined ? [] : V.arr(x.labels, 'labels', { max: 12 }).map(s => V.str(s, 'labels', { req: true, max: 40 }));
  const d = {
    title: V.str(x.title, 'title', { req: true, max: 200 }), notes: V.text(x.notes, 'notes'),
    status: V.oneOf(x.status, TASK_STATUS, 'status', 'todo'), priority: V.oneOf(x.priority, TASK_PRIORITY, 'priority', 'medium'),
    labels: JSON.stringify([...new Set(labels)]),
    assignee_id: x.assignee_id ? V.id(x.assignee_id, 'assignee_id') : null,
    due_date: V.date(x.due_date, 'due_date', { req: false }),
    due_time: x.due_time ? V.str(x.due_time, 'due_time', { max: 5 }) : null,
    remind_days: x.remind_days === undefined || x.remind_days === null || x.remind_days === '' ? 1 : V.int(x.remind_days, 'remind_days', { min: 0, max: 60 }),
    color: color(x.color), linked_type: x.linked_type ? V.str(x.linked_type, 'linked_type', { max: 40 }) : null,
    linked_id: x.linked_id ? V.id(x.linked_id, 'linked_id') : null,
  };
  if (d.due_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.due_time)) fail('BAD_DATE', { field: 'due_time' });
  if (d.assignee_id && !db.get('SELECT id FROM users WHERE id=? AND active=1', [d.assignee_id])) fail('NOT_FOUND', { field: 'assignee_id' });
  return db.tx(() => {
    if (x.id) {
      const cur = getTask(core, x.id);
      const doneAt = d.status === 'done' ? (cur.completed_at || core.nowISO()) : null;
      db.run(`UPDATE tasks SET title=?,notes=?,status=?,priority=?,labels=?,assignee_id=?,due_date=?,due_time=?,remind_days=?,color=?,linked_type=?,linked_id=?,completed_at=?,updated_at=? WHERE id=?`,
        [d.title, d.notes, d.status, d.priority, d.labels, d.assignee_id, d.due_date, d.due_time, d.remind_days, d.color, d.linked_type, d.linked_id, doneAt, core.nowISO(), cur.id]);
      core.audit('update', 'task', cur.id, { title: d.title, status: d.status, due_date: d.due_date });
      return cur.id;
    }
    const number = nextNumber(core, 'TASK', d.due_date || core.today());
    const id = db.insert(`INSERT INTO tasks(number,title,notes,status,priority,labels,assignee_id,due_date,due_time,remind_days,color,linked_type,linked_id,completed_at,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [number, d.title, d.notes, d.status, d.priority, d.labels, d.assignee_id, d.due_date, d.due_time, d.remind_days, d.color, d.linked_type, d.linked_id,
       d.status === 'done' ? core.nowISO() : null, core.userId(), core.nowISO(), core.nowISO()]);
    core.audit('create', 'task', id, { number, title: d.title, due_date: d.due_date });
    return id;
  });
}
function deleteTask(core, id) {
  return core.db.tx(() => { const t = getTask(core, id); core.db.run('DELETE FROM tasks WHERE id=?', [t.id]); core.audit('delete', 'task', t.id, { number: t.number, title: t.title }); return true; });
}
function duplicateTask(core, id) {
  const t = getTask(core, id);
  return saveTask(core, { ...t, id: null, title: t.title, status: 'todo' });
}

/** Per-type color overrides chosen by the user (settings.calendar_colors). */
function typeColors(core) { const v = core.settings().calendar_colors; return v && typeof v === 'object' ? v : {}; }
function saveTypeColors(core, x) {
  V.obj(x); const out = {};
  for (const [k, v] of Object.entries(x.colors || {})) { if (EVENT_MODULE[k] && v) out[k] = color(v); }
  return core.db.tx(() => { core.setSetting('calendar_colors', out); core.audit('update', 'calendar_colors', null, out); return out; });
}

/** All calendar events in [from,to]; caller filters by module permission. */
// Official Saudi public holidays only (Founding Day, National Day, Eid al-Fitr,
// Eid al-Adha incl. Day of Arafah). Islamic New Year / Mawlid are NOT official
// Saudi public holidays, so they are not marked. Hijri dates via the offline
// Umm al-Qura calendar; moon sighting may shift Eid dates by one day.
const HIJRI = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
function holidays(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const md = d.slice(5);
    if (md === '02-22') out.push({ date: d, key: 'founding_day' });
    if (md === '09-23') out.push({ date: d, key: 'national_day' });
    const parts = {}; for (const p of HIJRI.formatToParts(new Date(d + 'T00:00:00Z'))) parts[p.type] = Number(p.value);
    if (parts.month === 10 && parts.day >= 1 && parts.day <= 3) out.push({ date: d, key: 'eid_fitr' });
    if (parts.month === 12 && parts.day === 9) out.push({ date: d, key: 'arafah' });
    if (parts.month === 12 && parts.day >= 10 && parts.day <= 12) out.push({ date: d, key: 'eid_adha' });
  }
  return out;
}
function events(core, x = {}) {
  const db = core.db;
  const from = V.date(x.from, 'from'), to = V.date(x.to, 'to');
  if (to < from) fail('BAD_DATE', { field: 'to' });
  const out = [];
  const add = (type, r, date, extra = {}) => { if (date && date >= from && date <= to) out.push({ key: `${type}:${r.id}:${date}`, type, module: EVENT_MODULE[type], id: r.id, date, number: r.number || null, title: r.title || '', party: r.party || '', amount: r.amount ?? null, remaining: r.remaining ?? null, status: r.status || null, note: r.note || '', color: r.color || null, route: ROUTE[type] + (type === 'fiscal_period' || type === 'fiscal_year' || type === 'zatca_expiry' ? '' : '/' + r.id), movable: !!RESCHEDULABLE[type], actionable: ACTIONABLE.has(type), ...extra }); };
  const q = (sql, p = [from, to]) => db.all(sql, p);

  for (const r of q(`SELECT t.*, u.name party FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.due_date BETWEEN ? AND ?`))
    add('task', { ...r, amount: null, note: r.notes }, r.due_date, { time: r.due_time, priority: r.priority, labels: r.labels ? JSON.parse(r.labels) : [], assignee_id: r.assignee_id });
  for (const r of q(`SELECT * FROM sales_invoices WHERE status<>'cancelled' AND (date BETWEEN ? AND ? OR due_date BETWEEN ? AND ? OR supply_date BETWEEN ? AND ?)`, [from, to, from, to, from, to])) {
    const rem = r.status === 'posted' && r.kind !== 'credit' ? Math.max(0, docs.invoiceRemaining(db, r.id).remaining) : r.total;
    const base = { ...r, party: r.buyer_name, amount: r.total, remaining: rem, note: r.memo || r.notes };
    add('invoice_issue', base, r.date); add('invoice_supply', base, r.supply_date);
    if (r.kind !== 'credit' && rem > 0) add('invoice_due', base, r.due_date || r.date);
  }
  for (const r of q(`SELECT * FROM quotations WHERE status<>'cancelled' AND (date BETWEEN ? AND ? OR valid_until BETWEEN ? AND ?)`, [from, to, from, to])) {
    const base = { ...r, party: r.customer_name, amount: r.total, note: r.notes || r.terms };
    add('quotation', { ...base, title: r.title }, r.date); add('quotation_expiry', { ...base, title: r.title }, r.valid_until);
  }
  for (const r of q(`SELECT * FROM work_orders WHERE status<>'cancelled' AND (date BETWEEN ? AND ? OR due_date BETWEEN ? AND ?)`, [from, to, from, to])) {
    const base = { ...r, party: r.customer_name, amount: r.total, note: r.notes };
    add('work_order', base, r.date); if (!['delivered'].includes(r.status)) add('work_order_due', base, r.due_date);
  }
  for (const r of q(`SELECT * FROM receipts WHERE status<>'cancelled' AND (date BETWEEN ? AND ? OR cheque_date BETWEEN ? AND ?)`, [from, to, from, to])) {
    const base = { ...r, party: r.received_from, note: r.memo };
    add(r.source === 'customer' ? 'customer_payment' : 'receipt', base, r.date); add('receipt_cheque', base, r.cheque_date);
  }
  for (const r of q(`SELECT p.*, s.name sup_name, e.name emp_name FROM payments p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN employees e ON e.id=p.employee_id
      WHERE p.status<>'cancelled' AND (p.date BETWEEN ? AND ? OR p.cheque_date BETWEEN ? AND ?)`, [from, to, from, to])) {
    const base = { ...r, party: r.sup_name || r.emp_name || r.paid_to, note: r.memo };
    add(r.purpose === 'supplier' ? 'supplier_payment' : r.purpose === 'salary' ? 'salary_payment' : 'payment', base, r.date);
    add('payment_cheque', base, r.cheque_date);
  }
  for (const r of q(`SELECT b.*, s.name party FROM supplier_bills b JOIN suppliers s ON s.id=b.supplier_id
      WHERE b.status<>'cancelled' AND (b.date BETWEEN ? AND ? OR b.due_date BETWEEN ? AND ? OR b.supplier_inv_date BETWEEN ? AND ?)`, [from, to, from, to, from, to])) {
    const rem = r.status === 'posted' ? Math.max(0, docs.billRemaining(db, r.id).remaining) : r.total;
    const base = { ...r, amount: r.total, remaining: rem, note: r.memo };
    add('bill', base, r.date); add('supplier_inv', base, r.supplier_inv_date);
    if (rem > 0) add('bill_due', base, r.due_date || r.date);
  }
  for (const r of q(`SELECT * FROM expenses WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('expense', { ...r, party: r.vendor, amount: r.total, note: r.memo }, r.date);
  for (const r of q(`SELECT a.*, e.name party FROM advances a JOIN employees e ON e.id=a.employee_id WHERE a.status<>'cancelled'`, [])) {
    add('advance', { ...r, note: r.memo }, r.date);
    if (r.status === 'posted') { // monthly installment deductions, from start_period
      let left = r.amount;
      for (let i = 0; i < r.installments && left > 0; i++) {
        const amt = Math.min(r.installment, left); left -= amt;
        add('advance_installment', { ...r, amount: amt, note: r.memo }, periodEnd(addMonths(r.start_period, i)));
      }
    }
  }
  for (const r of q(`SELECT * FROM payrolls WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('payroll', { ...r, amount: r.net, note: r.memo }, r.date);
  for (const r of q(`SELECT pl.id, pl.net, p.id payroll_id, p.number, p.date, p.period, p.status, e.name party,
        pl.net - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE payroll_line_id=pl.id AND status='posted') remaining
      FROM payroll_lines pl JOIN payrolls p ON p.id=pl.payroll_id JOIN employees e ON e.id=pl.employee_id
      WHERE p.status='posted' AND p.date BETWEEN ? AND ?`))
    if (r.remaining > 0) add('salary_due', { ...r, id: r.payroll_id, amount: r.net, note: r.period }, r.date);
  for (const r of q(`SELECT * FROM journals WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('journal', { ...r, amount: r.total, note: r.memo }, r.date);
  for (const r of q(`SELECT * FROM transfers WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('transfer', { ...r, note: r.memo }, r.date);
  for (const r of q(`SELECT * FROM openings WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('opening', { ...r, note: r.memo }, r.date);
  for (const r of q(`SELECT * FROM stock_docs WHERE status<>'cancelled' AND date BETWEEN ? AND ?`))
    add('stock_doc', { ...r, amount: r.total, note: r.reason || r.memo }, r.date);
  for (const r of q(`SELECT * FROM employees WHERE active=1 AND hire_date BETWEEN ? AND ?`))
    add('employee_hire', { ...r, number: r.code, party: r.name, title: r.job || '', note: r.notes }, r.hire_date);
  for (const r of q(`SELECT * FROM fiscal_periods WHERE end_date BETWEEN ? AND ?`))
    add('fiscal_period', { ...r, title: r.name }, r.end_date);
  for (const r of q(`SELECT * FROM fiscal_years WHERE end_date BETWEEN ? AND ?`))
    add('fiscal_year', { ...r, title: r.name }, r.end_date);
  for (const r of db.all(`SELECT * FROM zatca_egs WHERE active=1 AND pcsid_expires IS NOT NULL`))
    add('zatca_expiry', { ...r, title: r.name }, String(r.pcsid_expires).slice(0, 10));

  const ENTITY_ROUTE = { invoice: '/invoices', quotation: '/quotations', work_order: '/work-orders', receipt: '/receipts', payment: '/payments', bill: '/bills', expense: '/expenses', advance: '/advances', payroll: '/payroll', journal: '/journals', transfer: '/transfers', opening: '/openings', stock: '/stock', customer: '/customers', supplier: '/suppliers', employee: '/employees' };
  const ENTITY_MODULE = { invoice: 'invoices', quotation: 'quotations', work_order: 'work_orders', receipt: 'receipts', payment: 'payments', bill: 'bills', expense: 'expenses', advance: 'advances', payroll: 'payroll', journal: 'journals', transfer: 'cashboxes', opening: 'cashboxes', stock: 'stock', customer: 'customers', supplier: 'suppliers', employee: 'employees' };
  for (const r of q(`SELECT * FROM appointments WHERE status='open' AND date BETWEEN ? AND ?`))
    add('appointment', { ...r, title: r.kind, note: r.comment }, r.date,
      { time: r.time, kind: r.kind, entity_type: r.entity_type, entity_id: r.entity_id,
        module: ENTITY_MODULE[r.entity_type] || 'calendar',
        route: (ENTITY_ROUTE[r.entity_type] || '/calendar') + '/' + r.entity_id });
  // VAT return filing deadline: quarterly by default (dashboard/report logic),
  // monthly when settings.vat_filing='monthly'; due end of month after period.
  {
    const monthly = core.settings().vat_filing === 'monthly';
    const filed = new Set(core.settings().vat_filed || []);
    const step = monthly ? 1 : 3;
    let period = from.slice(0, 7);
    if (!monthly) period = addMonths(period, -(Number(period.slice(5, 7)) - 1) % 3);
    period = addMonths(period, -step); // previous period may fall due inside the window
    for (let i = 0; i < 24; i++) {
      const end = periodEnd(addMonths(period, step - 1));
      const due = periodEnd(addMonths(period, step));
      if (due > to && end > to) break;
      const label = monthly ? period : `${period.slice(0, 4)}-Q${Math.floor((Number(period.slice(5, 7)) - 1) / 3) + 1}`;
      let amount = null;
      try { amount = require('./reports2').vatData(core, { from: period + '-01', to: end }).net_due; } catch (_) { /* */ }
      add('vat_return', { id: label, number: label, title: label, amount, status: filed.has(label) ? 'filed' : 'open' }, due,
        { period: label, route: '/reports/vat_return?period=' + label, remind_days: 7 });
      period = addMonths(period, step);
      if (period + '-01' > to && due > to) break;
    }
  }
  for (const h of holidays(from, to)) add('holiday', { id: h.key + '-' + h.date, number: h.key, title: h.key, status: 'holiday' }, h.date, { holiday: h.key, route: '/calendar?date=' + h.date });
  const colors = typeColors(core);
  for (const e of out) e.color = e.color || colors[e.type] || null;
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')) || a.key.localeCompare(b.key));
}

/** Drag-reschedule a safe date field, with audit. Issued dates refuse. */
function reschedule(core, x) {
  V.obj(x); const type = V.oneOf(x.type, Object.keys(EVENT_MODULE), 'type');
  const spec = RESCHEDULABLE[type]; if (!spec) fail('IMMUTABLE');
  const id = V.id(x.id, 'id'), date = V.date(x.date, 'date');
  return core.db.tx(() => {
    const r = core.db.get(`SELECT * FROM ${spec.table} WHERE id=?`, [id]) || fail('NOT_FOUND');
    const next = { ...r, [spec.col]: date, due_date: spec.col === 'due_date' ? date : r.due_date, valid_until: spec.col === 'valid_until' ? date : r.valid_until };
    if (spec.guard && !spec.guard(next)) fail('IMMUTABLE');
    core.db.run(`UPDATE ${spec.table} SET ${spec.col}=?${spec.table === 'tasks' || 'updated_at' in r ? ',updated_at=?' : ''} WHERE id=?`,
      spec.table === 'tasks' || 'updated_at' in r ? [date, core.nowISO(), id] : [date, id]);
    core.audit('reschedule', type, id, { from: r[spec.col], to: date });
    return { type, id, date };
  });
}

/** Upcoming/overdue alerts for the notifications bell (filtered by caller perms). */
function alerts(core) {
  const today = core.today();
  const soon = new Date(new Date(today + 'T12:00:00Z').getTime() + 7 * 864e5).toISOString().slice(0, 10);
  const past = new Date(new Date(today + 'T12:00:00Z').getTime() - 90 * 864e5).toISOString().slice(0, 10);
  const keep = new Set(['holiday', 'vat_return', 'appointment', 'task', 'invoice_due', 'bill_due', 'salary_due', 'payroll', 'advance_installment', 'quotation_expiry', 'work_order_due', 'receipt_cheque', 'payment_cheque']);
  return events(core, { from: past, to: soon }).filter(e => keep.has(e.type)
    && !(e.type === 'task' && ['done', 'canceled'].includes(e.status)) && !(e.type === 'vat_return' && e.status === 'filed') && e.type !== 'holiday'
    && (e.date < today || e.date <= new Date(new Date(today + 'T12:00:00Z').getTime() + 2 * 864e5).toISOString().slice(0, 10)
        || ((e.type === 'task' || e.type === 'vat_return') && e.date <= soon)));
}

const APPT_KIND = ['payment', 'delivery', 'followup', 'salary', 'general'];
const APPT_ENTITY = ['invoice', 'quotation', 'work_order', 'receipt', 'payment', 'bill', 'expense', 'advance', 'payroll', 'journal', 'transfer', 'opening', 'stock', 'customer', 'supplier', 'employee'];
function listAppointments(core, x = {}) {
  const type = V.oneOf(x.entity_type, APPT_ENTITY, 'entity_type');
  return core.db.all('SELECT * FROM appointments WHERE entity_type=? AND entity_id=? ORDER BY date, id', [type, V.id(x.entity_id, 'entity_id')]);
}
/** Replace the open appointments of one record (form save). Done/cancelled history is kept. */
function saveAppointments(core, x) {
  V.obj(x); const type = V.oneOf(x.entity_type, APPT_ENTITY, 'entity_type');
  const entityId = V.id(x.entity_id, 'entity_id');
  const items = V.arr(x.items || [], 'items', { max: 20 }).map(it => ({
    kind: V.oneOf(it.kind, APPT_KIND, 'kind', 'general'), date: V.date(it.date, 'date'),
    time: it.time ? V.str(it.time, 'time', { max: 5 }) : null, color: color(it.color),
    comment: V.text(it.comment, 'comment'), remind_days: it.remind_days === undefined || it.remind_days === null || it.remind_days === '' ? 1 : V.int(it.remind_days, 'remind_days', { min: 0, max: 60 }),
  }));
  for (const it of items) if (it.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(it.time)) fail('BAD_DATE', { field: 'time' });
  return core.db.tx(() => {
    core.db.run("DELETE FROM appointments WHERE entity_type=? AND entity_id=? AND status='open'", [type, entityId]);
    for (const it of items) core.db.insert(`INSERT INTO appointments(entity_type,entity_id,kind,date,time,color,comment,remind_days,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [type, entityId, it.kind, it.date, it.time, it.color, it.comment, it.remind_days, core.userId(), core.nowISO(), core.nowISO()]);
    core.audit('appointments', type, entityId, { count: items.length });
    const rows = listAppointments(core, { entity_type: type, entity_id: entityId });
    const warnings = rows.filter(r => r.status === 'open' && holidays(r.date, r.date).length)
      .map(r => ({ date: r.date, holiday: holidays(r.date, r.date)[0].key }));
    return { rows, warnings };
  });
}
function setAppointmentStatus(core, x) {
  const status = V.oneOf(x.status, ['open', 'done', 'cancelled'], 'status');
  return core.db.tx(() => {
    const r = core.db.get('SELECT * FROM appointments WHERE id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND');
    core.db.run('UPDATE appointments SET status=?,updated_at=? WHERE id=?', [status, core.nowISO(), r.id]);
    core.audit('appointment_' + status, r.entity_type, r.entity_id, { appointment: r.id });
    return true;
  });
}
/** Record deleted/cancelled -> its open appointments close with it. */
function closeAppointments(core, entityType, entityId) {
  core.db.run("UPDATE appointments SET status='cancelled',updated_at=? WHERE entity_type=? AND entity_id=? AND status='open'", [core.nowISO(), entityType, entityId]);
}

function setVatFiled(core, x) {
  const period = V.str(x.period, 'period', { req: true, max: 10 });
  if (!/^\d{4}(-Q[1-4]|-\d{2})$/.test(period)) fail('BAD_PERIOD', { field: 'period' });
  return core.db.tx(() => {
    const filed = new Set(core.settings().vat_filed || []);
    if (x.filed === false) filed.delete(period); else filed.add(period);
    core.setSetting('vat_filed', [...filed].sort());
    core.audit(x.filed === false ? 'vat_unfiled' : 'vat_filed', 'vat_return', null, { period });
    return { period, filed: filed.has(period) };
  });
}
module.exports = { ACTIONABLE, OWN, holidays, setVatFiled, APPT_KIND, APPT_ENTITY, listAppointments, saveAppointments, setAppointmentStatus, closeAppointments, TASK_STATUS, TASK_PRIORITY, EVENT_MODULE, RESCHEDULABLE, listTasks, getTask, saveTask, deleteTask, duplicateTask, events, reschedule, alerts, typeColors, saveTypeColors };
