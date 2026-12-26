'use strict';
// General ledger administration: chart of accounts (tree, editable), cost centers, fiscal years & periods (locking, year-end close),
// manual journal vouchers (balanced, attachments) and the opening-balances wizard.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');

// ---------- chart of accounts ----------
function tree(core, { to, from } = {}) {
  const db = core.db;
  const accs = db.all('SELECT * FROM accounts ORDER BY code');
  const bal = new Map(db.all(`SELECT l.account_id id, SUM(l.debit) d, SUM(l.credit) c, COUNT(*) n FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE 1=1 ${from ? 'AND e.date>=?' : ''} ${to ? 'AND e.date<=?' : ''} GROUP BY l.account_id`, [...(from ? [from] : []), ...(to ? [to] : [])]).map(r => [r.id, r]));
  const byId = new Map(accs.map(a => [a.id, { ...a, debit: 0, credit: 0, lines: 0, children: [] }]));
  for (const a of byId.values()) { const b = bal.get(a.id); if (b) { a.debit = b.d; a.credit = b.c; a.lines = b.n; } }
  const roots = [];
  for (const a of byId.values()) { if (a.parent_id && byId.has(a.parent_id)) byId.get(a.parent_id).children.push(a); else roots.push(a); }
  const roll = a => { for (const c of a.children) { roll(c); a.debit += c.debit; a.credit += c.credit; a.lines += c.lines; } a.balance = a.debit - a.credit; return a; };
  roots.forEach(roll);
  const flat = []; const walk = (a, depth) => { flat.push({ ...a, depth, children: undefined, has_children: a.children.length > 0 }); a.children.sort((x, y) => x.code.localeCompare(y.code)).forEach(c => walk(c, depth + 1)); };
  roots.sort((x, y) => x.code.localeCompare(y.code)).forEach(r => walk(r, 0));
  return flat;
}
/** Create/edit an account. New accounts are placed under a group; the code is generated from the parent's code. */
function saveAccount(core, x) {
  V.obj(x); const db = core.db;
  const d = { name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 120 }), name_en: V.str(x.name_en, 'name_en', { max: 120 }), notes: V.str(x.notes, 'notes', { max: 300 }) };
  d.name_en = d.name_en || d.name_ar;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) {
      const a = db.get('SELECT * FROM accounts WHERE id=?', [id]) || fail('NOT_FOUND');
      db.run('UPDATE accounts SET name_ar=?, name_en=?, notes=? WHERE id=?', [d.name_ar, d.name_en, d.notes, id]);
      if (x.code && x.code !== a.code) {
        const code = V.str(x.code, 'code', { req: true, max: 10 });
        if (a.system || a.ref_id || a.is_group) fail('ACCOUNT_LOCKED', { field: 'code' });
        if (db.val('SELECT COUNT(*) FROM journal_lines WHERE account_id=?', [id])) fail('ACCOUNT_LOCKED', { field: 'code' });
        const parent = db.get('SELECT code FROM accounts WHERE id=?', [a.parent_id]);
        if (!/^\d+$/.test(code) || !code.startsWith(parent.code) || code.length !== a.code.length) fail('BAD_ACCOUNT_CODE', { field: 'code' });
        if (db.get('SELECT id FROM accounts WHERE code=? AND id<>?', [code, id])) fail('DUPLICATE', { field: 'code' });
        db.run('UPDATE accounts SET code=? WHERE id=?', [code, id]);
      }
      core.audit('update', 'account', id, d);
      return id;
    }
    const parent = db.get('SELECT * FROM accounts WHERE id=?', [V.id(x.parent_id, 'parent_id')]) || fail('NOT_FOUND', { field: 'parent_id' });
    if (!parent.is_group) fail('PARENT_NOT_GROUP', { field: 'parent_id' });
    const isGroup = V.bool(x.is_group);
    if (isGroup && parent.code.length >= 4) fail('MAX_DEPTH', { field: 'is_group' });
    if (!isGroup && parent.code.length < 2) fail('PARENT_NOT_GROUP', { field: 'parent_id' });
    // leaves under 4-digit groups get 7-digit codes; under 2-digit groups a 4-digit leaf; groups get the next level
    const code = ledger.nextLeafCode(db, parent.code);
    id = db.insert('INSERT INTO accounts(code,name_ar,name_en,type,kind,parent_id,is_group,notes) VALUES (?,?,?,?,?,?,?,?)', [code, d.name_ar, d.name_en, ledger.typeOf(code), isGroup ? 'group' : 'manual', parent.id, isGroup, d.notes]);
    core.audit('create', 'account', id, { ...d, code });
    return id;
  });
}
function setAccountActive(core, id, active) {
  const db = core.db;
  return db.tx(() => {
    const a = db.get('SELECT * FROM accounts WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (!active && (a.system || a.ref_id)) fail('ACCOUNT_LOCKED');
    if (!active && ledger.balance(db, a.id) !== 0) fail('ACCOUNT_HAS_BALANCE');
    db.run('UPDATE accounts SET active=? WHERE id=?', [active ? 1 : 0, a.id]);
    core.audit(active ? 'activate' : 'deactivate', 'account', a.id);
  });
}
function deleteAccount(core, id) {
  const db = core.db;
  return db.tx(() => {
    const a = db.get('SELECT * FROM accounts WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (a.system || a.ref_id) fail('ACCOUNT_LOCKED');
    if (db.val('SELECT COUNT(*) FROM journal_lines WHERE account_id=?', [a.id]) || db.val('SELECT COUNT(*) FROM accounts WHERE parent_id=?', [a.id]) || db.val('SELECT COUNT(*) FROM journal_doc_lines WHERE account_id=?', [a.id])) fail('ACCOUNT_IN_USE');
    db.run('DELETE FROM accounts WHERE id=?', [a.id]);
    core.audit('delete', 'account', a.id, { code: a.code });
  });
}
const postable = core => core.db.all("SELECT id, code, name_ar, name_en, type, kind FROM accounts WHERE is_group=0 AND active=1 ORDER BY code");

// ---------- cost centers ----------
function saveCostCenter(core, x) {
  V.obj(x); const db = core.db;
  const d = { name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 80 }), name_en: V.str(x.name_en, 'name_en', { max: 80 }) }; d.name_en = d.name_en || d.name_ar;
  return db.tx(() => {
    const id = x.id ? V.id(x.id, 'id') : null;
    if (id) { db.get('SELECT id FROM cost_centers WHERE id=?', [id]) || fail('NOT_FOUND'); db.run('UPDATE cost_centers SET name_ar=?, name_en=? WHERE id=?', [d.name_ar, d.name_en, id]); core.audit('update', 'cost_center', id, d); return id; }
    const last = db.val("SELECT MAX(CAST(substr(code,4) AS INTEGER)) FROM cost_centers") || 0;
    const nid = db.insert('INSERT INTO cost_centers(code,name_ar,name_en) VALUES (?,?,?)', [`CC-${String(last + 1).padStart(2, '0')}`, d.name_ar, d.name_en]);
    core.audit('create', 'cost_center', nid, d); return nid;
  });
}
const listCostCenters = (core, { all = false } = {}) => core.db.all(`SELECT * FROM cost_centers ${all ? '' : 'WHERE active=1'} ORDER BY code`);

// ---------- fiscal years & periods ----------
function createYear(core, x) {
  V.obj(x); const db = core.db;
  const start = V.date(x.start_date, 'start_date'); const end = V.date(x.end_date, 'end_date');
  if (end <= start) fail('BAD_DATE', { field: 'end_date' });
  const name = V.str(x.name, 'name', { max: 20 }) || start.slice(0, 4);
  return db.tx(() => {
    if (db.get('SELECT id FROM fiscal_years WHERE NOT (end_date < ? OR start_date > ?)', [start, end])) fail('YEAR_OVERLAP', { field: 'start_date' });
    const id = db.insert('INSERT INTO fiscal_years(name,start_date,end_date) VALUES (?,?,?)', [name, start, end]);
    // monthly periods
    let cur = new Date(start + 'T00:00:00Z'); let n = 1;
    while (cur.toISOString().slice(0, 10) <= end) {
      const ps = cur.toISOString().slice(0, 10);
      const next = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
      let pe = new Date(next.getTime() - 86400000).toISOString().slice(0, 10); if (pe > end) pe = end;
      db.run('INSERT INTO fiscal_periods(year_id,name,start_date,end_date) VALUES (?,?,?,?)', [id, `${name}-${String(n).padStart(2, '0')}`, ps, pe]);
      cur = next; n++;
    }
    core.audit('create', 'fiscal_year', id, { name, start, end });
    return id;
  });
}
function ensureYear(core, date) {
  const db = core.db; const y = date.slice(0, 4);
  if (!db.get('SELECT id FROM fiscal_years WHERE ? BETWEEN start_date AND end_date', [date])) return createYear(core, { name: y, start_date: `${y}-01-01`, end_date: `${y}-12-31` });
  return null;
}
function listYears(core) {
  const db = core.db;
  return db.all('SELECT * FROM fiscal_years ORDER BY start_date DESC').map(y => ({ ...y, periods: db.all('SELECT p.*, (SELECT COUNT(*) FROM journal_entries e WHERE e.date BETWEEN p.start_date AND p.end_date) entries FROM fiscal_periods p WHERE year_id=? ORDER BY start_date', [y.id]) }));
}
function setPeriodLock(core, id, locked) {
  const db = core.db;
  return db.tx(() => {
    const p = db.get('SELECT p.*, y.status ystatus FROM fiscal_periods p JOIN fiscal_years y ON y.id=p.year_id WHERE p.id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (p.ystatus === 'closed') fail('YEAR_CLOSED');
    if (!locked) { const later = db.get('SELECT name FROM fiscal_periods WHERE year_id=? AND locked=1 AND start_date>?', [p.year_id, p.start_date]); if (later) fail('UNLOCK_ORDER', { period: later.name }); }
    else { const earlier = db.get('SELECT name FROM fiscal_periods WHERE locked=0 AND end_date<? AND year_id=?', [p.start_date, p.year_id]); if (earlier) fail('LOCK_ORDER', { period: earlier.name }); }
    db.run('UPDATE fiscal_periods SET locked=?, locked_by=?, locked_at=? WHERE id=?', [locked ? 1 : 0, core.userId(), core.nowISO(), p.id]);
    core.audit(locked ? 'lock_period' : 'unlock_period', 'fiscal_period', p.id, { name: p.name });
  });
}
/** Year-end close: transfers every income/expense balance of the year to retained earnings, then locks the year. */
function closeYear(core, id) {
  const db = core.db;
  return db.tx(() => {
    const y = db.get('SELECT * FROM fiscal_years WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (y.status === 'closed') fail('YEAR_CLOSED');
    if (db.get("SELECT id FROM fiscal_years WHERE status='open' AND end_date<?", [y.start_date])) fail('CLOSE_ORDER');
    const drafts = ['receipts', 'payments', 'expenses', 'supplier_bills', 'sales_invoices', 'journals', 'stock_docs'].reduce((a, t) => a + db.val(`SELECT COUNT(*) FROM ${t} WHERE status='draft' AND date BETWEEN ? AND ?`, [y.start_date, y.end_date]), 0);
    if (drafts) fail('YEAR_HAS_DRAFTS', { count: drafts });
    const rows = db.all(`SELECT a.id, a.type, SUM(l.debit-l.credit) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id
      WHERE a.type IN ('income','expense') AND e.date BETWEEN ? AND ? GROUP BY a.id HAVING b<>0`, [y.start_date, y.end_date]);
    let eid = null;
    if (rows.length) {
      const L = rows.map(r => (r.b > 0 ? { account_id: r.id, credit: r.b } : { account_id: r.id, debit: -r.b }));
      const net = rows.reduce((a, r) => a + r.b, 0); // debit-positive: >0 = loss
      const re = ledger.systemAccount(db, 'retained');
      if (net > 0) L.push({ account_id: re, debit: net }); else if (net < 0) L.push({ account_id: re, credit: -net });
      eid = ledger.postEntry(core, { date: y.end_date, doc_type: 'closing', doc_id: y.id, memo: `إقفال السنة المالية ${y.name} — Year-end close`, lines: L });
    }
    db.run("UPDATE fiscal_years SET status='closed', closing_entry_id=?, closed_by=?, closed_at=? WHERE id=?", [eid, core.userId(), core.nowISO(), y.id]);
    db.run('UPDATE fiscal_periods SET locked=1, locked_by=?, locked_at=? WHERE year_id=?', [core.userId(), core.nowISO(), y.id]);
    core.audit('close_year', 'fiscal_year', y.id, { entry_id: eid });
    return { entry_id: eid };
  });
}

// ---------- manual journal vouchers ----------
function registerJournal(docs) {
  docs.TYPES.journal = {
    table: 'journals', code: 'JV', module: 'journals',
    normalize(core, x) {
      const db = core.db;
      const d = { date: V.date(x.date, 'date'), memo: V.text(x.memo, 'memo'), ref: V.str(x.ref, 'ref', { max: 60 }), is_opening: V.bool(x.is_opening) };
      if (!d.memo) fail('REQUIRED', { field: 'memo' });
      let dr = 0, cr = 0;
      d._lines = V.arr(x.lines, 'lines', { max: 500 }).map((l, i) => {
        V.obj(l);
        const o = { pos: i + 1, account_id: V.id(l.account_id, 'account_id'), debit: V.money(l.debit, 'debit', { min: 0, req: false }), credit: V.money(l.credit, 'credit', { min: 0, req: false }),
          memo: V.str(l.memo, 'memo', { max: 200 }), cost_center_id: docs.costCenter(db, V.id(l.cost_center_id, 'cost_center_id', { req: false })) };
        const a = db.get('SELECT is_group, active FROM accounts WHERE id=?', [o.account_id]) || fail('NOT_FOUND', { field: 'account_id' });
        if (a.is_group) fail('GROUP_ACCOUNT_POSTING', { field: 'account_id' });
        if ((o.debit > 0) === (o.credit > 0)) fail('LINE_ONE_SIDE', { field: 'lines', line: i + 1 });
        dr += o.debit; cr += o.credit; return o;
      });
      if (d._lines.length < 2) fail('UNBALANCED_ENTRY', { field: 'lines' });
      if (dr !== cr) fail('UNBALANCED_ENTRY', { field: 'lines', debit: dr, credit: cr });
      d.total = dr;
      return d;
    },
    lines(core, d) { return core.db.all('SELECT account_id, debit, credit, memo, cost_center_id FROM journal_doc_lines WHERE journal_id=? ORDER BY pos', [d.id]).map(l => ({ ...l, memo: l.memo || d.memo })); },
    afterSave(core, id, x, d) {
      const db = core.db; db.run('DELETE FROM journal_doc_lines WHERE journal_id=?', [id]);
      for (const l of d._lines) db.run('INSERT INTO journal_doc_lines(journal_id,pos,account_id,debit,credit,memo,cost_center_id) VALUES (?,?,?,?,?,?,?)', [id, l.pos, l.account_id, l.debit, l.credit, l.memo, l.cost_center_id]);
    },
    beforeDelete(core, d) { core.db.run('DELETE FROM journal_doc_lines WHERE journal_id=?', [d.id]); },
    copyExtra(core, d, copy) { copy.lines = core.db.all('SELECT account_id, debit, credit, memo, cost_center_id FROM journal_doc_lines WHERE journal_id=? ORDER BY pos', [d.id]); },
  };
}

/**
 * Opening balances wizard: one balanced opening journal (accounts, customers, suppliers, boxes) + an opening stock document.
 * x: { date, accounts:[{account_id, debit, credit}], customers:[{customer_id, amount}], suppliers:[{supplier_id, amount}], boxes:[{box_id, amount}], stock:{warehouse_id, lines:[{product_id, qty, unit_cost}]} }
 * The difference is balanced against "Opening Balance Equity".
 */
function openingWizard(core, x) {
  V.obj(x); const docs = require('./docs'); const db = core.db;
  const date = V.date(x.date, 'date');
  return db.tx(() => {
    const L = [];
    for (const a of V.arr(x.accounts || [], 'accounts')) { V.obj(a); const dr = V.money(a.debit, 'debit', { min: 0, req: false }), cr = V.money(a.credit, 'credit', { min: 0, req: false }); if (dr || cr) L.push({ account_id: V.id(a.account_id, 'account_id'), debit: dr, credit: cr }); }
    for (const c of V.arr(x.customers || [], 'customers')) { V.obj(c); const amt = V.int(c.amount, 'amount'); if (amt) L.push({ account_id: docs.customer(db, V.id(c.customer_id, 'customer_id')).account_id, debit: amt > 0 ? amt : 0, credit: amt < 0 ? -amt : 0, memo: 'رصيد افتتاحي' }); }
    for (const s of V.arr(x.suppliers || [], 'suppliers')) { V.obj(s); const amt = V.int(s.amount, 'amount'); const acc = db.val('SELECT account_id FROM suppliers WHERE id=?', [V.id(s.supplier_id, 'supplier_id')]) || fail('NOT_FOUND', { field: 'supplier_id' }); if (amt) L.push({ account_id: acc, credit: amt > 0 ? amt : 0, debit: amt < 0 ? -amt : 0, memo: 'رصيد افتتاحي' }); }
    for (const b of V.arr(x.boxes || [], 'boxes')) { V.obj(b); const amt = V.money(b.amount, 'amount', { min: 0, req: false }); const acc = db.val('SELECT account_id FROM cash_boxes WHERE id=?', [V.id(b.box_id, 'box_id')]) || fail('NOT_FOUND', { field: 'box_id' }); if (amt) L.push({ account_id: acc, debit: amt, credit: 0, memo: 'رصيد افتتاحي' }); }
    const res = {};
    if (L.length) {
      const dr = L.reduce((a, l) => a + l.debit, 0), cr = L.reduce((a, l) => a + l.credit, 0);
      if (dr !== cr) { const oe = ledger.systemAccount(db, 'opening_equity'); L.push(dr > cr ? { account_id: oe, debit: 0, credit: dr - cr, memo: 'فرق الأرصدة الافتتاحية' } : { account_id: oe, debit: cr - dr, credit: 0, memo: 'فرق الأرصدة الافتتاحية' }); }
      res.journal = docs.create(core, 'journal', { date, memo: V.str(x.memo, 'memo', { max: 200 }) || 'قيد الأرصدة الافتتاحية — Opening balances', is_opening: 1, lines: L });
    }
    if (x.stock && x.stock.lines && x.stock.lines.length) res.stock = docs.create(core, 'stock', { date, kind: 'opening', warehouse_id: x.stock.warehouse_id, memo: 'مخزون أول المدة — Opening stock', lines: x.stock.lines });
    if (!res.journal && !res.stock) fail('NO_ITEMS');
    core.audit('opening_wizard', 'journal', res.journal ? res.journal.id : null, { stock: res.stock ? res.stock.id : null });
    return res;
  });
}

module.exports = { tree, saveAccount, setAccountActive, deleteAccount, postable, saveCostCenter, listCostCenters, createYear, ensureYear, listYears, setPeriodLock, closeYear, registerJournal, openingWizard };
