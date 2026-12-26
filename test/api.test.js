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
