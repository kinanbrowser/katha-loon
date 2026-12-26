'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const { C, fresh, tmpdir } = require('./helpers');
const { MIGRATIONS, LATEST } = require('../src/core/migrations');

test('migrations: applied once, versioned, re-open is idempotent', async () => {
  const dir = tmpdir(); const file = path.join(dir, 'db.adshop');
  const s1 = await C.db.Store.open(file);
  assert.equal(s1.val('SELECT MAX(version) FROM schema_version'), LATEST);
  assert.equal(s1.val('SELECT COUNT(*) FROM schema_version'), MIGRATIONS.length);
  s1.close();
  const s2 = await C.db.Store.open(file);
  assert.equal(s2.val('SELECT COUNT(*) FROM schema_version'), MIGRATIONS.length);
  s2.close();
  // upgrading a genuine v1 database applies the rest (with a pre-migration backup when the file exists)
  const SQL = await C.db.loadSQL(); const raw = new SQL.Database();
  raw.run('CREATE TABLE schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  raw.exec(MIGRATIONS[0].sql); raw.run("INSERT INTO schema_version VALUES (1,'initial','2026-01-01')");
  raw.run("INSERT INTO accounts(code,name_ar,name_en,type,kind,system) VALUES ('11.001','الخزنة','Cash','asset','cash',0),('41.000','إيرادات','Income','income','income',1),('21.001','مورد','Sup','liability','supplier',0)");
  raw.run("INSERT INTO cash_boxes(name,account_id,is_default,created_at) VALUES ('الخزنة',1,1,'2026-01-01')");
  raw.run("INSERT INTO journal_entries(date,doc_type,doc_id,memo,created_at) VALUES ('2026-01-02','receipt',1,'x','2026-01-02')");
  raw.run('INSERT INTO journal_lines(entry_id,account_id,debit,credit) VALUES (1,1,5000,0),(1,2,0,5000)');
  raw.run("INSERT INTO receipts(number,date,status,created_at,box_id,amount,received_from,entry_id) VALUES ('RV-2026-0001','2026-01-02','posted','2026-01-02',1,5000,'x',1)");
  const v1 = path.join(dir, 'v1.adshop'); fs.writeFileSync(v1, Buffer.from(raw.export())); raw.close();
  const s3 = await C.db.Store.open(v1, { backupDir: path.join(dir, 'pre') });
  assert.equal(s3.val('SELECT MAX(version) FROM schema_version'), LATEST);
  assert.ok(s3.get("SELECT name FROM sqlite_master WHERE name='ix_wo_status'"));
  assert.equal(s3.val("SELECT code FROM accounts WHERE id=1"), '1101001');
  assert.equal(s3.val("SELECT code FROM accounts WHERE id=2"), '4201001');
  assert.equal(s3.val("SELECT amount FROM receipts WHERE number='RV-2026-0001'"), 5000);
  assert.equal(fs.readdirSync(path.join(dir, 'pre')).filter(f => f.startsWith('pre-migration-')).length, 1);
  const core3 = new C.Core(s3); assert.ok(core3.db.get("SELECT id FROM accounts WHERE code='1101' AND is_group=1"));
  assert.equal(core3.db.val('SELECT parent_id FROM accounts WHERE id=1'), core3.db.val("SELECT id FROM accounts WHERE code='1101'"));
  assert.ok(C.integrity.integrity(core3).checks.find(c => c.name === 'trial_balance_zero').ok);
});

test('persistence is atomic and survives reopen', async () => {
  const dir = tmpdir(); const file = path.join(dir, 'db.adshop');
  const core = await fresh({ file });
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 12345 });
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.includes('.tmp-')), []);
  const s = await C.db.Store.open(file);
  assert.equal(s.val("SELECT COUNT(*) FROM openings WHERE status='posted'"), 1);
  assert.equal(s.val('SELECT SUM(debit) FROM journal_lines'), 12345);
  // a failed transaction leaves the file untouched
  const before = fs.readFileSync(file);
  assert.throws(() => C.docs.create(core, 'payment', { date: '2026-01-02', box_id: core.box1, amount: 99999999, purpose: 'capital', paid_to: 'x' }));
  assert.ok(before.equals(fs.readFileSync(file)));
});

test('backups rotate (keep 10) and restore replaces the data', async () => {
  const dir = tmpdir(); const file = path.join(dir, 'db.adshop'); const bdir = path.join(dir, 'backups');
  const core = await fresh({ file });
  let first;
  for (let i = 0; i < 13; i++) { const f = core.db.backup(bdir, { keep: 10, now: new Date(Date.UTC(2026, 11, 1, 0, 0, i)) }); if (i === 0) first = f; }
  const files = fs.readdirSync(bdir).filter(f => f.startsWith('auto-'));
  assert.equal(files.length, 10);
  assert.ok(!fs.existsSync(first));
  const snap = core.db.backup(bdir, { prefix: 'manual', keep: 0 });
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 777 });
  assert.equal(core.db.val('SELECT COUNT(*) FROM openings'), 1);
  core.db.restore(snap, { safetyDir: bdir });
  assert.equal(core.db.val('SELECT COUNT(*) FROM openings'), 0);
  assert.ok(fs.readdirSync(bdir).some(f => f.startsWith('before-restore-')));
  const re = await C.db.Store.open(file);
  assert.equal(re.val('SELECT COUNT(*) FROM openings'), 0);
  // invalid file is rejected and current data kept
  const junk = path.join(dir, 'junk.adshop'); fs.writeFileSync(junk, 'not a db');
  assert.throws(() => core.db.restore(junk));
  assert.equal(core.db.val('SELECT COUNT(*) FROM users'), 1);
});

test('auth: scrypt hashes, login, roles & permission overrides', async () => {
  const core = await fresh();
  const h = core.db.val("SELECT pass_hash FROM users WHERE username='admin'");
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.throws(() => C.masters.login(core, 'admin', 'wrong'), e => e.code === 'BAD_LOGIN');
  const u = C.masters.login(core, 'ADMIN', 'secret123');
  assert.equal(u.username, 'admin'); assert.equal(u.pass_hash, undefined);
  const sid = C.masters.saveUser(core, { username: 'staff1', name: 'موظف', role: 'staff', password: 'abcdef' });
  const staff = core.db.get('SELECT * FROM users WHERE id=?', [sid]);
  assert.ok(C.auth.can(staff, 'work_orders', 'create'));
  assert.ok(!C.auth.can(staff, 'receipts', 'post'));
  assert.ok(!C.auth.can(staff, 'payroll', 'view'));
  C.masters.saveUser(core, { id: sid, username: 'staff1', name: 'موظف', role: 'staff', perms: { receipts: { view: true, create: true, post: true, cancel: false, print: true } } });
  assert.ok(C.auth.can(core.db.get('SELECT * FROM users WHERE id=?', [sid]), 'receipts', 'post'));
  const acc = { role: 'accountant' };
  assert.ok(C.auth.can(acc, 'payroll', 'post')); assert.ok(!C.auth.can(acc, 'users', 'view'));
  assert.throws(() => C.masters.saveUser(core, { id: u.id, username: 'admin', name: 'x', role: 'staff' }), e => e.code === 'LAST_ADMIN');
  assert.throws(() => C.masters.saveUser(core, { username: 'xx2', name: 'x', role: 'staff', password: '123' }), e => e.code === 'WEAK_PASSWORD');
  assert.throws(() => C.masters.updateProfile(core, { name: 'سامي', current_password: 'nope', new_password: 'newpass1' }), e => e.code === 'BAD_CURRENT_PASSWORD');
  C.masters.updateProfile(core, { name: 'سامي العتيبي', current_password: 'secret123', new_password: 'newpass1' });
  assert.equal(C.masters.login(core, 'admin', 'newpass1').name, 'سامي العتيبي');
});
