'use strict';
// Master data: cash boxes, suppliers, employees, expense categories, users, company setup.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const auth = require('./auth');
// Selectable color palettes (renderer: js/lib/palettes.js + css/palettes.css)
const PALETTES = ['katha-loon', 'whatsapp', 'claude', 'vercel'];

const DEFAULT_CATEGORIES = [
  ['المشتريات والخامات', 'Purchases & Materials'], ['الإيجار', 'Rent'], ['الكهرباء والمياه والاتصالات', 'Utilities & Telecom'],
  ['النقل والمحروقات', 'Transport & Fuel'], ['الصيانة', 'Maintenance'], ['التسويق والإعلان', 'Marketing'],
  ['رسوم حكومية', 'Government Fees'], ['مصروفات متنوعة', 'Miscellaneous'],
];

function nextCode(db, table, prefix) {
  const last = db.val(`SELECT MAX(CAST(substr(code, ${prefix.length + 2}) AS INTEGER)) FROM ${table}`) || 0;
  return `${prefix}-${String(last + 1).padStart(4, '0')}`;
}

// ---------- cash boxes ----------
function boxInput(x) {
  V.obj(x);
  return { name: V.str(x.name, 'name', { req: true, max: 80 }), kind: V.oneOf(x.kind, ['cash', 'bank'], 'kind', 'cash'), bank_name: V.str(x.bank_name, 'bank_name', { max: 80 }), iban: V.iban(x.iban) };
}
function saveBox(core, x) {
  const d = boxInput(x); const db = core.db;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) {
      const cur = db.get('SELECT * FROM cash_boxes WHERE id=?', [id]) || fail('NOT_FOUND');
      if (cur.kind !== d.kind && db.val('SELECT COUNT(*) FROM journal_lines WHERE account_id=?', [cur.account_id]) > 0) fail('BOX_KIND_LOCKED');
      db.run('UPDATE cash_boxes SET name=?, kind=?, bank_name=?, iban=? WHERE id=?', [d.name, d.kind, d.bank_name, d.iban, id]);
      db.run('UPDATE accounts SET name_ar=?, name_en=? WHERE id=?', [d.name, d.name, cur.account_id]);
      core.audit('update', 'cash_box', id, d);
    } else {
      const acc = ledger.createAccount(db, d.kind === 'bank' ? 'bank' : 'cash', null, d.name, d.name);
      const first = !db.val('SELECT COUNT(*) FROM cash_boxes');
      id = db.insert('INSERT INTO cash_boxes(name,kind,account_id,bank_name,iban,is_default,created_at) VALUES (?,?,?,?,?,?,?)', [d.name, d.kind, acc, d.bank_name, d.iban, first ? 1 : 0, core.nowISO()]);
      db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
      core.audit('create', 'cash_box', id, d);
    }
    if (x.is_default) { db.run('UPDATE cash_boxes SET is_default = (id = ?)', [id]); }
    return id;
  });
}
function listBoxes(core, { all = false } = {}) {
  return core.db.all(`SELECT b.*, (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=b.account_id) AS balance FROM cash_boxes b ${all ? '' : 'WHERE b.active=1'} ORDER BY b.is_default DESC, b.id`);
}
function setActive(core, table, entity, id, active) {
  return core.db.tx(() => {
    id = V.id(id, 'id');
    if (!core.db.get(`SELECT id FROM ${table} WHERE id=?`, [id])) fail('NOT_FOUND');
    core.db.run(`UPDATE ${table} SET active=? WHERE id=?`, [active ? 1 : 0, id]);
    core.audit(active ? 'activate' : 'deactivate', entity, id);
  });
}

// ---------- suppliers ----------
function supplierInput(x) {
  V.obj(x);
  return { name: V.str(x.name, 'name', { req: true, max: 120 }), vat_no: V.str(x.vat_no, 'vat_no', { max: 20 }), cr_no: V.crNo(x.cr_no), phone: V.str(x.phone, 'phone', { max: 30 }), email: V.str(x.email, 'email', { max: 120 }), address: V.str(x.address, 'address', { max: 300 }), contact: V.str(x.contact, 'contact', { max: 120 }), notes: V.text(x.notes, 'notes') };
}
function saveSupplier(core, x) {
  const d = supplierInput(x); const db = core.db;
  if (d.vat_no && !/^3\d{13}3$/.test(d.vat_no)) fail('BAD_VAT_NO', { field: 'vat_no' });
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) {
      const cur = db.get('SELECT * FROM suppliers WHERE id=?', [id]) || fail('NOT_FOUND');
      db.run('UPDATE suppliers SET name=?,vat_no=?,cr_no=?,phone=?,email=?,address=?,contact=?,notes=? WHERE id=?', [d.name, d.vat_no, d.cr_no, d.phone, d.email, d.address, d.contact, d.notes, id]);
      db.run('UPDATE accounts SET name_ar=?, name_en=? WHERE id=?', [d.name, d.name, cur.account_id]);
      core.audit('update', 'supplier', id, d);
    } else {
      const code = nextCode(db, 'suppliers', 'SUP');
      const acc = ledger.createAccount(db, 'supplier', null, d.name, d.name);
      id = db.insert('INSERT INTO suppliers(code,name,vat_no,cr_no,phone,email,address,contact,notes,account_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [code, d.name, d.vat_no, d.cr_no, d.phone, d.email, d.address, d.contact, d.notes, acc, core.nowISO()]);
      db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
      core.audit('create', 'supplier', id, d);
    }
    return id;
  });
}
function listSuppliers(core, { q = '', all = false } = {}) {
  // balance = amount owed TO the supplier (credit - debit)
  return core.db.all(`SELECT s.*, (SELECT COALESCE(SUM(credit-debit),0) FROM journal_lines WHERE account_id=s.account_id) AS balance
    FROM suppliers s WHERE (?1 = '' OR s.name LIKE '%'||?1||'%' OR s.code LIKE '%'||?1||'%' OR s.phone LIKE '%'||?1||'%') ${all ? '' : 'AND s.active=1'} ORDER BY s.name`, [String(q || '')]);
}

// ---------- employees ----------
function employeeInput(x) {
  V.obj(x);
  return { name: V.str(x.name, 'name', { req: true, max: 120 }), job: V.str(x.job, 'job', { max: 80 }), phone: V.str(x.phone, 'phone', { max: 30 }), national_id: V.str(x.national_id, 'national_id', { max: 20 }), hire_date: V.date(x.hire_date, 'hire_date', { req: false }), basic: V.money(x.basic, 'basic', { min: 0 }), allowances: V.money(x.allowances, 'allowances', { min: 0, req: false }), iban: V.iban(x.iban), notes: V.text(x.notes, 'notes') };
}
function saveEmployee(core, x) {
  const d = employeeInput(x); const db = core.db;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) {
      const cur = db.get('SELECT * FROM employees WHERE id=?', [id]) || fail('NOT_FOUND');
      db.run('UPDATE employees SET name=?,job=?,phone=?,national_id=?,hire_date=?,basic=?,allowances=?,iban=?,notes=? WHERE id=?', [d.name, d.job, d.phone, d.national_id, d.hire_date, d.basic, d.allowances, d.iban, d.notes, id]);
      db.run('UPDATE accounts SET name_ar=?, name_en=? WHERE id=?', ['سلف ' + d.name, 'Advances – ' + d.name, cur.account_id]);
      core.audit('update', 'employee', id, d);
    } else {
      const code = nextCode(db, 'employees', 'EMP');
      const acc = ledger.createAccount(db, 'employee_adv', null, 'سلف ' + d.name, 'Advances – ' + d.name);
      id = db.insert('INSERT INTO employees(code,name,job,phone,national_id,hire_date,basic,allowances,iban,notes,adv_account_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [code, d.name, d.job, d.phone, d.national_id, d.hire_date, d.basic, d.allowances, d.iban, d.notes, acc, core.nowISO()]);
      db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
      core.audit('create', 'employee', id, d);
    }
    return id;
  });
}
function listEmployees(core, { q = '', all = false } = {}) {
  return core.db.all(`SELECT e.*, (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=e.adv_account_id) AS adv_balance
    FROM employees e WHERE (?1='' OR e.name LIKE '%'||?1||'%' OR e.code LIKE '%'||?1||'%' OR e.phone LIKE '%'||?1||'%') ${all ? '' : 'AND e.active=1'} ORDER BY e.name`, [String(q || '')]);
}

// ---------- expense categories ----------
function saveCategory(core, x) {
  V.obj(x); const db = core.db;
  const d = { name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 80 }), name_en: V.str(x.name_en, 'name_en', { max: 80 }), parent_id: V.id(x.parent_id, 'parent_id', { req: false }) };
  d.name_en = d.name_en || d.name_ar;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    require('./inventory').checkParent(db, 'expense_categories', id, d.parent_id);
    if (id) {
      const cur = db.get('SELECT * FROM expense_categories WHERE id=?', [id]) || fail('NOT_FOUND');
      db.run('UPDATE expense_categories SET name_ar=?, name_en=?, parent_id=? WHERE id=?', [d.name_ar, d.name_en, d.parent_id, id]);
      db.run('UPDATE accounts SET name_ar=?, name_en=? WHERE id=?', [d.name_ar, d.name_en, cur.account_id]);
      core.audit('update', 'category', id, d);
    } else {
      const acc = ledger.createAccount(db, 'expense', null, d.name_ar, d.name_en);
      id = db.insert('INSERT INTO expense_categories(name_ar,name_en,account_id,parent_id) VALUES (?,?,?,?)', [d.name_ar, d.name_en, acc, d.parent_id]);
      db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
      core.audit('create', 'category', id, d);
    }
    return id;
  });
}
/** Expense categories as a tree (depth-first, with depth and 'Parent › Child' path). Each category keeps its own expense account; a parent's total = its own + its children's. */
function listCategories(core, { all = false } = {}) { return require('./inventory').treeOrder(core.db.all(`SELECT * FROM expense_categories ${all ? '' : 'WHERE active=1'}`)); }

// ---------- users ----------
const PUBLIC_USER = 'id, username, name, first_name, last_name, email, phone, role, role_id, perms, avatar, active, created_at, last_login, warehouses, boxes, hide_cost, locked_until, failed_attempts, prefs';
// Contact fields for future login methods (owner 2026-12-27); stored only, auth unchanged.
function contact(x) {
  const email = V.str(x.email, 'email', { max: 120 }).trim().toLowerCase();
  const phone = V.str(x.phone, 'phone', { max: 24 }).trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('BAD_EMAIL', { field: 'email' });
  if (phone && !/^\+?[0-9\s-]{7,20}$/.test(phone)) fail('BAD_PHONE', { field: 'phone' });
  return { email: email || null, phone: phone || null };
}
function listUsers(core) { return core.db.all(`SELECT ${PUBLIC_USER} FROM users ORDER BY id`).map(u => ({ ...u, role_name: u.role_id ? core.db.val('SELECT name FROM roles WHERE id=?', [u.role_id]) : null })); }
const jsonIds = (x, field) => (x === undefined || x === null || (Array.isArray(x) && !x.length) ? null : JSON.stringify(V.arr(x, field, { max: 100 }).map(v => V.id(v, field))));
// ---------- custom roles ----------
function permsInput(x) { if (!x) return null; V.obj(x); const perms = {}; for (const m of auth.MODULES) if (x[m]) { perms[m] = {}; for (const a of auth.ACTIONS) perms[m][a] = !!x[m][a]; } return perms; }
function saveRole(core, x) {
  V.obj(x); const db = core.db;
  const d = { name: V.str(x.name, 'name', { req: true, max: 60 }), base: V.oneOf(x.base, ['admin', 'accountant', 'staff'], 'base', 'staff'), perms: JSON.stringify(permsInput(x.perms) || {}) };
  return db.tx(() => {
    const id = x.id ? V.id(x.id, 'id') : null;
    const dup = db.get('SELECT id FROM roles WHERE name=?', [d.name]); if (dup && dup.id !== id) fail('DUPLICATE', { field: 'name' });
    if (id) { db.get('SELECT id FROM roles WHERE id=?', [id]) || fail('NOT_FOUND'); db.run('UPDATE roles SET name=?, base=?, perms=? WHERE id=?', [d.name, d.base, d.perms, id]); db.run('UPDATE users SET role=? WHERE role_id=?', [d.base, id]); core.audit('update', 'role', id, d); return id; }
    const nid = db.insert('INSERT INTO roles(name,base,perms,created_at) VALUES (?,?,?,?)', [d.name, d.base, d.perms, core.nowISO()]); core.audit('create', 'role', nid, d); return nid;
  });
}
function deleteRole(core, id) {
  const db = core.db;
  return db.tx(() => { const r = db.get('SELECT * FROM roles WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND'); if (db.val('SELECT COUNT(*) FROM users WHERE role_id=?', [r.id])) fail('ROLE_IN_USE'); db.run('DELETE FROM roles WHERE id=?', [r.id]); core.audit('delete', 'role', r.id, { name: r.name }); });
}
const listRoles = core => core.db.all('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id=r.id) users FROM roles r ORDER BY r.name').map(r => ({ ...r, perms: JSON.parse(r.perms) }));
function saveUser(core, x) {
  V.obj(x); const db = core.db;
  const d = { username: V.str(x.username, 'username', { req: true, max: 40 }).toLowerCase(), name: V.str(x.name, 'name', { req: true, max: 80 }), role: V.oneOf(x.role, ['admin', 'accountant', 'staff'], 'role'),
    role_id: V.id(x.role_id, 'role_id', { req: false }), ...contact(x), warehouses: jsonIds(x.warehouses, 'warehouses'), boxes: jsonIds(x.boxes, 'boxes'), hide_cost: V.bool(x.hide_cost) };
  if (d.role_id) { const r = db.get('SELECT * FROM roles WHERE id=?', [d.role_id]) || fail('NOT_FOUND', { field: 'role_id' }); if (d.role === 'admin') d.role_id = null; else d.role = r.base; }
  if (!/^[a-z0-9._-]{3,40}$/.test(d.username)) fail('BAD_USERNAME', { field: 'username' });
  let perms = null;
  perms = permsInput(x.perms);
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    const dup = db.get('SELECT id FROM users WHERE username=?', [d.username]);
    if (dup && dup.id !== id) fail('USERNAME_TAKEN', { field: 'username' });
    if (id) {
      const cur = db.get('SELECT * FROM users WHERE id=?', [id]) || fail('NOT_FOUND');
      if (cur.role === 'admin' && d.role !== 'admin' && db.val("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1") <= 1) fail('LAST_ADMIN');
      db.run('UPDATE users SET username=?, name=?, email=?, phone=?, role=?, role_id=?, perms=?, warehouses=?, boxes=?, hide_cost=? WHERE id=?', [d.username, d.name, d.email, d.phone, d.role, d.role_id, perms ? JSON.stringify(perms) : null, d.warehouses, d.boxes, d.hide_cost, id]);
      if (x.password) db.run('UPDATE users SET pass_hash=? WHERE id=?', [auth.hashPassword(x.password), id]);
      core.audit('update', 'user', id, { ...d, password_changed: !!x.password });
    } else {
      id = db.insert('INSERT INTO users(username,name,email,phone,role,role_id,perms,warehouses,boxes,hide_cost,pass_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [d.username, d.name, d.email, d.phone, d.role, d.role_id, perms ? JSON.stringify(perms) : null, d.warehouses, d.boxes, d.hide_cost, auth.hashPassword(x.password), core.nowISO()]);
      core.audit('create', 'user', id, d);
    }
    return id;
  });
}
function setUserActive(core, id, active) {
  const db = core.db;
  return db.tx(() => {
    const u = db.get('SELECT * FROM users WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (!active && u.id === core.userId()) fail('CANNOT_DISABLE_SELF');
    if (!active && u.role === 'admin' && db.val("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1") <= 1) fail('LAST_ADMIN');
    db.run('UPDATE users SET active=? WHERE id=?', [active ? 1 : 0, u.id]);
    core.audit(active ? 'activate' : 'deactivate', 'user', u.id);
  });
}
/** Login with attempt lockout: after N failures the account is locked for M minutes (settings.security). */
function login(core, username, password) {
  const db = core.db; const sec = { max_attempts: 5, lockout_minutes: 15, ...(core.settings().security || {}) };
  const u = db.get('SELECT * FROM users WHERE username=? COLLATE NOCASE', [String(username || '').trim()]);
  if (u && u.locked_until && u.locked_until > core.nowISO()) {
    db.tx(() => core.audit('login_locked', 'user', u.id, {}));
    fail('ACCOUNT_LOCKED', { minutes: Math.max(1, Math.ceil((Date.parse(u.locked_until) - core.now().getTime()) / 60000)) });
  }
  if (!u || !u.active || !auth.verifyPassword(String(password || ''), u.pass_hash)) {
    db.tx(() => {
      core.audit('login_failed', 'user', u ? u.id : null, { username: String(username || '').slice(0, 40) });
      if (u) {
        const n = (u.failed_attempts || 0) + 1;
        const lock = sec.max_attempts > 0 && n >= sec.max_attempts ? new Date(core.now().getTime() + sec.lockout_minutes * 60000).toISOString() : null;
        db.run('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?', [lock ? 0 : n, lock, u.id]);
        if (lock) core.audit('account_locked', 'user', u.id, { minutes: sec.lockout_minutes });
      }
    });
    fail('BAD_LOGIN', u && sec.max_attempts > 0 ? { left: Math.max(0, sec.max_attempts - ((u.failed_attempts || 0) + 1)) } : {});
  }
  core.user = withPerms(core, u);
  db.tx(() => { db.run('UPDATE users SET last_login=?, failed_attempts=0, locked_until=NULL WHERE id=?', [core.nowISO(), u.id]); core.audit('login', 'user', u.id); });
  return publicUser(core, u.id);
}
/** Unlock the lock screen with the same failed-attempt lockout as login. */
function verifyUnlock(core, password) {
  const db = core.db; const sec = { max_attempts: 5, lockout_minutes: 15, ...(core.settings().security || {}) };
  const me = core.user || fail('NOT_LOGGED_IN');
  const u = db.get('SELECT * FROM users WHERE id=?', [me.id]) || fail('NOT_LOGGED_IN');
  if (u.locked_until && u.locked_until > core.nowISO()) {
    db.tx(() => core.audit('unlock_locked', 'user', u.id, {}));
    fail('ACCOUNT_LOCKED', { minutes: Math.max(1, Math.ceil((Date.parse(u.locked_until) - core.now().getTime()) / 60000)) });
  }
  if (!auth.verifyPassword(String(password || ''), u.pass_hash)) {
    db.tx(() => {
      core.audit('unlock_failed', 'user', u.id, {});
      const n = (u.failed_attempts || 0) + 1;
      const lock = sec.max_attempts > 0 && n >= sec.max_attempts ? new Date(core.now().getTime() + sec.lockout_minutes * 60000).toISOString() : null;
      db.run('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?', [lock ? 0 : n, lock, u.id]);
      if (lock) core.audit('account_locked', 'user', u.id, { minutes: sec.lockout_minutes });
    });
    fail('BAD_LOGIN', sec.max_attempts > 0 ? { left: Math.max(0, sec.max_attempts - ((u.failed_attempts || 0) + 1)) } : {});
  }
  db.tx(() => { db.run('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?', [u.id]); core.audit('unlock', 'user', u.id); });
  return true;
}
function withPerms(core, u) { const role = u.role_id ? core.db.get('SELECT * FROM roles WHERE id=?', [u.role_id]) : null; u._role = role; u._perms = auth.effectivePerms(u, role); return u; }
function unlockUser(core, id) { return core.db.tx(() => { core.db.run('UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?', [V.id(id, 'id')]); core.audit('unlock', 'user', id); }); }
/** Per-user preferences (dashboard layout, theme, language, table settings). */
function savePrefs(core, x) {
  V.obj(x); const me = core.user || fail('FORBIDDEN'); const cur = JSON.parse(core.db.val('SELECT prefs FROM users WHERE id=?', [me.id]) || '{}');
  const next = { ...cur };
  for (const [k, raw] of Object.entries(x)) { if (!['dashboard', 'theme', 'lang', 'board', 'tables', 'motion', 'density', 'palette'].includes(k)) fail('UNKNOWN_SETTING');
    next[k] = k === 'palette' ? V.oneOf(raw, PALETTES, 'palette') : raw; }
  const s = JSON.stringify(next); if (s.length > 20000) fail('TOO_LONG');
  core.db.tx(() => core.db.run('UPDATE users SET prefs=? WHERE id=?', [s, me.id]));
  return next;
}
function publicUser(core, id) {
  const u = core.db.get(`SELECT ${PUBLIC_USER} FROM users WHERE id=?`, [id]);
  if (!u) return null;
  u.permissions = auth.effectivePerms(u, u.role_id ? core.db.get('SELECT * FROM roles WHERE id=?', [u.role_id]) : null);
  u.prefs = u.prefs ? JSON.parse(u.prefs) : {};
  u.warehouses = u.warehouses ? JSON.parse(u.warehouses) : null; u.boxes = u.boxes ? JSON.parse(u.boxes) : null;
  u.role_name = u.role_id ? core.db.val('SELECT name FROM roles WHERE id=?', [u.role_id]) : null;
  return u;
}
function updateProfile(core, x) {
  V.obj(x); const db = core.db; const me = core.user || fail('FORBIDDEN');
  const first = V.str(x.first_name, 'first_name', { max: 40 }).trim(), last = V.str(x.last_name, 'last_name', { max: 40 }).trim();
  const name = (first || last) ? [first, last].filter(Boolean).join(' ') : V.str(x.name, 'name', { req: true, max: 80 });
  const c = contact(x);
  let avatar = x.avatar === undefined ? undefined : V.str(x.avatar, 'avatar', { max: 400000 });
  if (avatar && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)) fail('BAD_IMAGE');
  return db.tx(() => {
    db.run('UPDATE users SET name=?, first_name=?, last_name=?, email=?, phone=? WHERE id=?', [name, first || null, last || null, c.email, c.phone, me.id]);
    if (avatar !== undefined) db.run('UPDATE users SET avatar=? WHERE id=?', [avatar || null, me.id]);
    if (x.new_password) {
      const cur = db.get('SELECT pass_hash FROM users WHERE id=?', [me.id]);
      if (!auth.verifyPassword(String(x.current_password || ''), cur.pass_hash)) fail('BAD_CURRENT_PASSWORD', { field: 'current_password' });
      db.run('UPDATE users SET pass_hash=? WHERE id=?', [auth.hashPassword(String(x.new_password)), me.id]);
    }
    core.audit('update_profile', 'user', me.id, { name, password_changed: !!x.new_password });
    core.user = withPerms(core, db.get('SELECT * FROM users WHERE id=?', [me.id]));
    return publicUser(core, me.id);
  });
}

// ---------- first-run setup ----------
function needsSetup(core) { return !core.db.val('SELECT COUNT(*) FROM users'); }
/** Default company logo = the bundled Ktha Loon square mark (PNG data URL, shows on letterheads until the owner uploads another). */
function brandLogo() {
  try { return 'data:image/png;base64,' + require('fs').readFileSync(require('path').join(__dirname, '../renderer/img/brand/mark-512.png')).toString('base64'); } catch (_) { return ''; }
}
function firstRun(core, x) {
  V.obj(x);
  if (!needsSetup(core)) fail('ALREADY_SETUP');
  const company = V.obj(x.company || {});
  const c = { name_ar: V.str(company.name_ar, 'name_ar', { req: true, max: 120 }), name_en: V.str(company.name_en, 'name_en', { max: 120 }), tagline_ar: V.str(company.tagline_ar, 'tagline_ar', { max: 120 }), tagline_en: V.str(company.tagline_en, 'tagline_en', { max: 120 }), cr: V.str(company.cr, 'cr', { max: 20 }), vat_no: V.str(company.vat_no, 'vat_no', { max: 20 }), address_ar: V.str(company.address_ar, 'address_ar', { max: 300 }), address_en: V.str(company.address_en, 'address_en', { max: 300 }), phone: V.str(company.phone, 'phone', { max: 30 }), email: V.str(company.email, 'email', { max: 120 }), logo: brandLogo(), street: V.str(company.street, 'street', { max: 120 }), building_no: V.str(company.building_no, 'building_no', { max: 10 }), additional_no: V.str(company.additional_no, 'additional_no', { max: 10 }), district: V.str(company.district, 'district', { max: 120 }), city: V.str(company.city, 'city', { max: 80 }), postal_code: V.str(company.postal_code, 'postal_code', { max: 10 }) };
  if (c.vat_no && !/^3\d{13}3$/.test(c.vat_no)) fail('BAD_VAT_NO', { field: 'vat_no' });
  const db = core.db;
  return db.tx(() => {
    const uid = saveUser(core, { username: x.username, name: x.name, role: 'admin', password: x.password });
    core.user = withPerms(core, db.get('SELECT * FROM users WHERE id=?', [uid]));
    core.setSetting('company', c);
    if (x.lang) core.setSetting('lang', V.oneOf(x.lang, ['ar', 'en'], 'lang'));
    for (const [ar, en] of DEFAULT_CATEGORIES) saveCategory(core, { name_ar: ar, name_en: en });
    const boxId = saveBox(core, { name: V.str(x.box_name, 'box_name', { max: 80 }) || 'الخزنة الرئيسية', kind: 'cash', is_default: true });
    core.setSetting('default_box_id', boxId);
    require('./inventory').saveWarehouse(core, { name: 'المستودع الرئيسي', is_default: true });
    require('./gl').ensureYear(core, core.today());
    core.setSetting('setup_done', true);
    core.audit('first_run', 'settings', null, { company: c.name_ar });
    return uid;
  });
}

module.exports = { saveRole, deleteRole, listRoles, unlockUser, verifyUnlock, savePrefs, withPerms, DEFAULT_CATEGORIES, saveBox, listBoxes, setActive, saveSupplier, listSuppliers, saveEmployee, listEmployees, saveCategory, listCategories, listUsers, saveUser, setUserActive, login, publicUser, updateProfile, needsSetup, firstRun };
