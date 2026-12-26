'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh } = require('./helpers');
const { build } = require('../src/main/api');

test('IPC API: auth gate, lock, permissions per role, allow-list, settings validation', async () => {
  const core = await fresh();
  C.masters.saveUser(core, { username: 'staff1', name: 'موظف', role: 'staff', password: 'abcdef' });
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 100000 });
  core.user = null;
  const state = { locked: false };
  const api = build({ core, state, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {} });
  assert.equal((await api.call('dash.get')).error.code, 'NOT_LOGGED_IN');
  assert.equal((await api.call('nope.method')).error.code, 'BAD_METHOD');
  assert.equal((await api.call('app.login', { username: 'staff1', password: 'x' })).error.code, 'BAD_LOGIN');
  assert.ok((await api.call('app.login', { username: 'staff1', password: 'abcdef' })).ok);
  const rv = { date: '2026-12-01', box_id: core.box1, amount: 5000, received_from: 'عميل', method: 'cash' };
  assert.ok((await api.call('docs.save', { type: 'receipt', data: rv })).ok, 'staff may create a draft receipt');
  assert.equal((await api.call('docs.saveAndPost', { type: 'receipt', data: rv })).error.code, 'FORBIDDEN');
  assert.equal((await api.call('docs.list', { type: 'payroll', filters: {} })).error.code, 'FORBIDDEN');
  assert.equal((await api.call('settings.save', { vat_rate: 1500 })).error.code, 'FORBIDDEN');
  assert.equal((await api.call('users.list')).error.code, 'FORBIDDEN');
  // search only returns modules the user can view
  const hits = (await api.call('search.query', { q: 'مصنع' })).data;
  assert.ok(hits.every(h => ['work_order', 'quotation', 'receipt'].includes(h.type)));
  // lock
  await api.call('app.lock'); assert.equal((await api.call('wo.list')).error.code, 'LOCKED');
  assert.equal((await api.call('app.unlock', { password: 'bad' })).error.code, 'BAD_LOGIN');
  assert.ok((await api.call('app.unlock', { password: 'abcdef' })).ok);
  // admin: settings validation
  await api.call('app.logout'); assert.ok((await api.call('app.login', { username: 'admin', password: 'secret123' })).ok);
  assert.equal((await api.call('settings.save', { hacked: 1 })).error.code, 'UNKNOWN_SETTING');
  assert.equal((await api.call('settings.save', { vat_rate: -5 })).error.code, 'OUT_OF_RANGE');
  assert.equal((await api.call('settings.save', { prefixes: { ...core.settings().prefixes, RV: 'R V!' } })).error.code, 'INVALID_CHOICE');
  assert.ok((await api.call('settings.save', { vat_rate: 1500, allow_negative_box: false })).ok);
  assert.equal((await api.call('docs.list', 'not-an-object')).error.code, 'BAD_INPUT');
  // a posted receipt returns warnings array & entry
  const r = await api.call('docs.saveAndPost', { type: 'receipt', data: rv });
  assert.ok(r.ok && /^RV-2026-\d{4}$/.test(r.data.number) && Array.isArray(r.warnings));
  assert.ok(C.integrity.integrity(core).ok);
});

test('IPC API: invoice + immediate payment requires receipts permission', async () => {
  const core = await fresh();
  C.masters.saveUser(core, { username: 'sales.only', name: 'بيع', role: 'staff', password: 'abcdef', perms: { invoices: { view: true, create: true, edit: true, post: true, print: true }, receipts: { view: false, create: false, edit: false, post: false, print: false } } });
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 100000 });
  core.user = null;
  const api = build({ core, state: { locked: false }, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {} });
  assert.ok((await api.call('app.login', { username: 'sales.only', password: 'abcdef' })).ok);
  const data = { date: '2026-12-01', inv_type: 'simplified', lines: [{ description: 'تصميم', qty: 1000, unit_price: 10000 }] };
  const paid = await api.call('docs.saveAndPost', { type: 'invoice', data, pay: { box_id: core.box1 } });
  assert.equal(paid.error.code, 'FORBIDDEN');
  const unpaid = await api.call('docs.saveAndPost', { type: 'invoice', data });
  assert.ok(unpaid.ok, 'invoice without payment needs only invoice permissions');
  assert.equal(core.db.val("SELECT COUNT(*) FROM receipts"), 0);
});

test('IPC API: unlock screen has the same attempt lockout as login', async () => {
  const core = await fresh();
  core.db.tx(() => core.setSetting('security', { ...core.settings().security, max_attempts: 3, lockout_minutes: 15 }));
  C.masters.saveUser(core, { username: 'staff1', name: 'موظف', role: 'staff', password: 'abcdef' });
  core.user = null;
  const api = build({ core, state: { locked: false }, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {} });
  assert.ok((await api.call('app.login', { username: 'staff1', password: 'abcdef' })).ok);
  await api.call('app.lock');
  for (let i = 0; i < 3; i++) assert.equal((await api.call('app.unlock', { password: 'bad' })).error.code, 'BAD_LOGIN');
  assert.equal((await api.call('app.unlock', { password: 'abcdef' })).error.code, 'ACCOUNT_LOCKED');
  const uid = core.db.val("SELECT id FROM users WHERE username='staff1'");
  C.masters.unlockUser(core, uid);
  assert.ok((await api.call('app.unlock', { password: 'abcdef' })).ok);
});

test('IPC API: reference lists obey related-module view permissions', async () => {
  const core = await fresh();
  C.masters.saveUser(core, { username: 'none.only', name: 'بلا صلاحيات', role: 'staff', password: 'abcdef', perms: { work_orders: { view: false, create: false, edit: false, cancel: false, print: false }, customers: { view: false, create: false, edit: false, print: false }, invoices: { view: false, create: false, edit: false, print: false }, receipts: { view: false, create: false, edit: false, print: false }, quotations: { view: false }, products: { view: false } } });
  C.masters.saveUser(core, { username: 'ops.only', name: 'تشغيل', role: 'staff', password: 'abcdef' });
  core.user = null;
  const api = build({ core, state: { locked: false }, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {} });
  assert.ok((await api.call('app.login', { username: 'none.only', password: 'abcdef' })).ok);
  assert.equal((await api.call('customers.list')).error.code, 'FORBIDDEN');
  assert.equal((await api.call('products.list')).error.code, 'FORBIDDEN');
  assert.equal((await api.call('employees.list')).error.code, 'FORBIDDEN');
  await api.call('app.logout');
  assert.ok((await api.call('app.login', { username: 'ops.only', password: 'abcdef' })).ok);
  assert.ok((await api.call('employees.list')).ok, 'work orders still need the employee picker');
  assert.ok((await api.call('products.list')).ok, 'work orders still need the product picker');
  assert.ok((await api.call('customers.list')).ok, 'staff can view customers');
});

test('IPC API: document forms can load the reference lists they need', async () => {
  const core = await fresh();
  const MODS = ['dashboard', 'customers', 'quotations', 'invoices', 'receipts', 'work_orders', 'suppliers', 'bills', 'payments', 'products', 'warehouses', 'stock', 'cashboxes', 'expenses', 'journals', 'accounts', 'employees', 'advances', 'payroll', 'reports', 'zatca', 'settings', 'users'];
  const only = mod => Object.fromEntries(MODS.map(m => [m, { view: m === mod, create: m === mod, edit: false, post: false, cancel: false, print: false, export: false }]));
  const cases = { receipts: ['boxes.list', 'employees.list'], payments: ['boxes.list', 'suppliers.list', 'categories.list'], bills: ['suppliers.list', 'categories.list'], cashboxes: ['boxes.list', 'suppliers.list', 'employees.list'] };
  for (const mod of Object.keys(cases)) C.masters.saveUser(core, { username: `only.${mod}`, name: mod, role: 'staff', password: 'abcdef', perms: only(mod) });
  core.user = null;
  const api = build({ core, state: { locked: false }, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {} });
  for (const [mod, lists] of Object.entries(cases)) {
    assert.ok((await api.call('app.login', { username: `only.${mod}`, password: 'abcdef' })).ok);
    for (const m of lists) { const r = await api.call(m, {}); assert.ok(r.ok, `${mod} form needs ${m}: ${JSON.stringify(r.error)}`); }
    await api.call('app.logout');
  }
});
