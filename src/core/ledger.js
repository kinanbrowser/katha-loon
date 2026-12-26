'use strict';
// Double-entry ledger. Balances are ALWAYS derived from journal_lines.
// Chart of accounts is a tree (Saudi-style numeric codes): 1-digit roots, 2-digit groups, 4-digit sub-groups, 7-digit postable leaves.
const { fail } = require('./errors');

const ROOT_TYPES = { 1: 'asset', 2: 'liability', 3: 'equity', 4: 'income', 5: 'expense' };
// [code, name_ar, name_en]
const GROUPS = [
  ['1', 'الأصول', 'Assets'], ['11', 'الأصول المتداولة', 'Current Assets'],
  ['1101', 'النقدية والصناديق', 'Cash on Hand'], ['1102', 'البنوك', 'Banks'], ['1103', 'العملاء (الذمم المدينة)', 'Accounts Receivable'],
  ['1104', 'المخزون', 'Inventory'], ['1105', 'ضريبة القيمة المضافة - مدخلات', 'Input VAT'], ['1106', 'سلف الموظفين', 'Employee Advances'],
  ['1107', 'مصروفات مدفوعة مقدماً', 'Prepaid Expenses'],
  ['12', 'الأصول غير المتداولة', 'Non-current Assets'], ['1201', 'الأثاث والمعدات وآلات الطباعة', 'Furniture, Equipment & Printers'], ['1202', 'مجمع الإهلاك', 'Accumulated Depreciation'],
  ['2', 'الخصوم', 'Liabilities'], ['21', 'الخصوم المتداولة', 'Current Liabilities'],
  ['2101', 'الموردون (الذمم الدائنة)', 'Accounts Payable'], ['2102', 'ضريبة القيمة المضافة - مخرجات', 'Output VAT'],
  ['2103', 'الرواتب المستحقة', 'Salaries Payable'], ['2104', 'مصروفات مستحقة', 'Accrued Expenses'],
  ['3', 'حقوق الملكية', 'Equity'], ['31', 'رأس المال والاحتياطيات', 'Capital & Reserves'],
  ['3101', 'رأس المال', 'Capital'], ['3102', 'الأرصدة الافتتاحية', 'Opening Balance Equity'], ['3103', 'الأرباح المبقاة', 'Retained Earnings'],
  ['4', 'الإيرادات', 'Revenue'], ['41', 'إيرادات النشاط', 'Operating Revenue'],
  ['4101', 'مبيعات المنتجات', 'Product Sales'], ['4102', 'إيرادات الخدمات (تصميم وطباعة وتركيب)', 'Service Revenue'], ['4103', 'مردودات ومسموحات المبيعات', 'Sales Returns & Allowances'],
  ['42', 'إيرادات أخرى', 'Other Income'], ['4201', 'إيرادات متنوعة', 'Miscellaneous Income'],
  ['5', 'المصروفات', 'Expenses'], ['51', 'تكلفة المبيعات', 'Cost of Sales'], ['5101', 'تكلفة البضاعة المباعة', 'Cost of Goods Sold'],
  ['52', 'المصروفات التشغيلية', 'Operating Expenses'], ['5201', 'الرواتب والأجور', 'Salaries & Wages'], ['5202', 'المصروفات العمومية والإدارية', 'General & Administrative'],
  ['53', 'تسويات المخزون', 'Inventory Adjustments'], ['5301', 'فروقات الجرد والتسويات', 'Stock Count Differences'],
];
// postable system leaves (one per kind, ref_id NULL)
const SYSTEM_ACCOUNTS = [
  { code: '1104001', kind: 'inventory', name_ar: 'مخزون البضائع والخامات', name_en: 'Merchandise & Materials Inventory' },
  { code: '1105001', kind: 'vat_in', name_ar: 'ضريبة القيمة المضافة - مدخلات', name_en: 'VAT Input' },
  { code: '2102001', kind: 'vat_out', name_ar: 'ضريبة القيمة المضافة - مخرجات', name_en: 'VAT Output' },
  { code: '2103001', kind: 'salaries_payable', name_ar: 'رواتب مستحقة', name_en: 'Salaries Payable' },
  { code: '3101001', kind: 'capital', name_ar: 'رأس المال', name_en: 'Owner Capital' },
  { code: '3102001', kind: 'opening_equity', name_ar: 'أرصدة افتتاحية', name_en: 'Opening Balance Equity' },
  { code: '3103001', kind: 'retained', name_ar: 'الأرباح المبقاة', name_en: 'Retained Earnings' },
  { code: '4101001', kind: 'sales_goods', name_ar: 'مبيعات المنتجات', name_en: 'Product Sales' },
  { code: '4102001', kind: 'sales_services', name_ar: 'إيرادات الخدمات', name_en: 'Service Revenue' },
  { code: '4103001', kind: 'sales_returns', name_ar: 'مردودات ومسموحات المبيعات', name_en: 'Sales Returns & Allowances' },
  { code: '4201001', kind: 'income', name_ar: 'إيرادات أخرى (مقبوضات)', name_en: 'Other Income (Receipts)' },
  { code: '5101001', kind: 'cogs', name_ar: 'تكلفة البضاعة المباعة', name_en: 'Cost of Goods Sold' },
  { code: '5201001', kind: 'salaries_expense', name_ar: 'مصروف الرواتب والأجور', name_en: 'Salaries & Wages Expense' },
  { code: '5301001', kind: 'stock_adjust', name_ar: 'فروقات الجرد والتسويات', name_en: 'Stock Count Differences' },
];
// sub-ledger kinds: group code under which per-entity accounts are created
const KIND_GROUP = { cash: '1101', bank: '1102', customer: '1103', employee_adv: '1106', supplier: '2101', expense: '5202' };

const typeOf = code => ROOT_TYPES[String(code)[0]] || fail('BAD_ACCOUNT_CODE');
const parentCode = code => (code.length === 7 ? code.slice(0, 4) : code.length === 4 ? code.slice(0, 2) : code.length === 2 ? code.slice(0, 1) : null);

function ensureSystemAccounts(db) {
  for (const [code, ar, en] of GROUPS) {
    const ex = db.get('SELECT id, is_group FROM accounts WHERE code=?', [code]);
    if (!ex) db.run('INSERT INTO accounts(code,name_ar,name_en,type,kind,system,is_group) VALUES (?,?,?,?,?,1,1)', [code, ar, en, typeOf(code), 'group']);
  }
  for (const a of SYSTEM_ACCOUNTS) {
    if (!db.get('SELECT id FROM accounts WHERE kind=? AND ref_id IS NULL', [a.kind])) {
      let code = a.code;
      if (db.get('SELECT id FROM accounts WHERE code=?', [code])) code = nextLeafCode(db, code.slice(0, 4));
      db.run('INSERT INTO accounts(code,name_ar,name_en,type,kind,system) VALUES (?,?,?,?,?,1)', [code, a.name_ar, a.name_en, typeOf(code), a.kind]);
    }
  }
  // link every account without a parent to the group its code belongs to
  for (const a of db.all('SELECT id, code FROM accounts WHERE parent_id IS NULL AND length(code) > 1')) {
    const p = db.get('SELECT id FROM accounts WHERE code=? AND is_group=1', [parentCode(a.code)]);
    if (p) db.run('UPDATE accounts SET parent_id=? WHERE id=?', [p.id, a.id]);
  }
}
function nextLeafCode(db, groupCode) {
  const width = groupCode.length === 4 ? 3 : groupCode.length === 2 ? 2 : 1;
  const last = db.val('SELECT MAX(CAST(substr(code, ?) AS INTEGER)) FROM accounts WHERE code LIKE ? AND length(code)=?', [groupCode.length + 1, groupCode + '%', groupCode.length + width]) || 0;
  if (last + 1 >= 10 ** width) fail('ACCOUNT_CODES_FULL');
  return groupCode + String(last + 1).padStart(width, '0');
}
function systemAccount(db, kind) {
  const r = db.get('SELECT id FROM accounts WHERE kind=? AND ref_id IS NULL AND is_group=0', [kind]);
  if (!r) fail('ACCOUNT_MISSING', { kind });
  return r.id;
}
function groupId(db, code) { const g = db.get('SELECT id FROM accounts WHERE code=? AND is_group=1', [code]); if (!g) fail('ACCOUNT_MISSING', { kind: code }); return g.id; }
/** Create a sub-ledger leaf account (cash box, bank, customer, supplier, employee advance, expense category). */
function createAccount(db, kind, ref_id, name_ar, name_en) {
  const g = KIND_GROUP[kind] || fail('BAD_ACCOUNT_KIND');
  const code = nextLeafCode(db, g);
  return db.insert('INSERT INTO accounts(code,name_ar,name_en,type,kind,ref_id,parent_id) VALUES (?,?,?,?,?,?,?)', [code, name_ar, name_en || name_ar, typeOf(code), kind, ref_id, groupId(db, g)]);
}

/** Debit-positive balance of an account (optionally up to a date, inclusive, or before a date). */
function balance(db, accountId, { to, before } = {}) {
  let sql = 'SELECT COALESCE(SUM(l.debit - l.credit),0) AS b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=?';
  const p = [accountId];
  if (to) { sql += ' AND e.date<=?'; p.push(to); }
  if (before) { sql += ' AND e.date<?'; p.push(before); }
  return db.val(sql, p);
}
/** Debit-positive balance of a group (all descendants). */
function groupBalance(db, code, { to } = {}) {
  return db.val(`SELECT COALESCE(SUM(l.debit-l.credit),0) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id WHERE a.code LIKE ? ${to ? 'AND e.date<=?' : ''}`, to ? [code + '%', to] : [code + '%']);
}

/** Posting is rejected in locked periods and closed fiscal years. */
function assertOpenDate(db, date) {
  const p = db.get('SELECT name FROM fiscal_periods WHERE locked=1 AND ? BETWEEN start_date AND end_date', [date]);
  if (p) fail('PERIOD_LOCKED', { period: p.name, date });
  const y = db.get("SELECT name FROM fiscal_years WHERE status='closed' AND ? BETWEEN start_date AND end_date", [date]);
  if (y) fail('PERIOD_LOCKED', { period: y.name, date });
}

/**
 * Post a balanced journal entry. MUST be called inside db.tx(). Throws on any imbalance.
 * lines: [{account_id, debit, credit, memo, cost_center_id}]
 */
function postEntry(core, { date, doc_type, doc_id, memo = '', lines, is_reversal = 0, reverses_id = null, allowClosed = false }) {
  const db = core.db;
  if (db.depth < 1) throw new Error('postEntry requires a transaction');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('BAD_DATE');
  if (!allowClosed) assertOpenDate(db, date);
  const clean = lines.filter(l => (l.debit || 0) > 0 || (l.credit || 0) > 0);
  if (clean.length < 2) fail('UNBALANCED_ENTRY');
  let dr = 0, cr = 0;
  for (const l of clean) {
    const d = l.debit || 0, c = l.credit || 0;
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0 || (d > 0 && c > 0)) fail('UNBALANCED_ENTRY');
    const acc = db.get('SELECT id, is_group FROM accounts WHERE id=?', [l.account_id]);
    if (!acc) fail('ACCOUNT_MISSING');
    if (acc.is_group) fail('GROUP_ACCOUNT_POSTING');
    if (l.cost_center_id && !db.get('SELECT id FROM cost_centers WHERE id=?', [l.cost_center_id])) fail('NOT_FOUND', { field: 'cost_center_id' });
    dr += d; cr += c;
  }
  if (dr !== cr || dr <= 0) fail('UNBALANCED_ENTRY', { debit: dr, credit: cr });
  const eid = db.insert('INSERT INTO journal_entries(date,doc_type,doc_id,memo,is_reversal,reverses_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)',
    [date, doc_type, doc_id, memo, is_reversal, reverses_id, core.userId(), core.nowISO()]);
  for (const l of clean) db.run('INSERT INTO journal_lines(entry_id,account_id,debit,credit,memo,cost_center_id) VALUES (?,?,?,?,?,?)', [eid, l.account_id, l.debit || 0, l.credit || 0, l.memo || '', l.cost_center_id || null]);
  const chk = db.get('SELECT SUM(debit) d, SUM(credit) c FROM journal_lines WHERE entry_id=?', [eid]);
  if (chk.d !== chk.c) fail('UNBALANCED_ENTRY');
  checkBoxes(core, clean);
  return eid;
}

/** Cash boxes may not go negative unless allowed in settings (then a warning is collected). */
function checkBoxes(core, lines) {
  const db = core.db;
  const credited = [...new Set(lines.filter(l => (l.credit || 0) > 0).map(l => l.account_id))];
  for (const acc of credited) {
    const box = db.get('SELECT id, name FROM cash_boxes WHERE account_id=?', [acc]);
    if (!box) continue;
    const bal = balance(db, acc);
    if (bal < 0) {
      if (core.settings().allow_negative_box) core.warn('NEGATIVE_BOX_WARN', { box: box.name, balance: bal });
      else fail('NEGATIVE_BOX', { box: box.name, balance: bal });
    }
  }
}

function reverseEntry(core, entryId, date, memo) {
  const db = core.db;
  const e = db.get('SELECT * FROM journal_entries WHERE id=?', [entryId]);
  if (!e) fail('NOT_FOUND');
  if (db.get('SELECT id FROM journal_entries WHERE reverses_id=?', [entryId])) fail('ALREADY_REVERSED');
  const lines = db.all('SELECT account_id, debit, credit, memo, cost_center_id FROM journal_lines WHERE entry_id=?', [entryId])
    .map(l => ({ account_id: l.account_id, debit: l.credit, credit: l.debit, memo: l.memo, cost_center_id: l.cost_center_id }));
  return postEntry(core, { date: date < e.date ? e.date : date, doc_type: e.doc_type, doc_id: e.doc_id, memo: memo || e.memo, lines, is_reversal: 1, reverses_id: entryId });
}

module.exports = { ROOT_TYPES, GROUPS, SYSTEM_ACCOUNTS, KIND_GROUP, typeOf, parentCode, ensureSystemAccounts, nextLeafCode, systemAccount, groupId, createAccount, balance, groupBalance, assertOpenDate, postEntry, reverseEntry };
