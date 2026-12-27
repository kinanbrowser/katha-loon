'use strict';
/**
 * Cloud sync end-to-end (owner architecture 2026-12-27):
 * main local device = database source of truth; cloud hub = encrypted relay/cache/queue;
 * client devices push writes through the hub, main applies in order, clients pull mirror.
 */
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const { C, fresh, salesSetup, tmpdir } = require('./helpers');
const { build } = require('../src/main/api');
const { createHub } = require('../cloud/hub');
const { createSyncServer } = require('../src/main/sync-server');
const { createMainAgent } = require('../src/main/sync-main-agent');
const { createSyncClient } = require('../src/main/sync-client');
const { newSyncKey, sealJson, sign } = require('../src/main/sync-crypto');

const secrets = { encrypt: s => 'plain:' + Buffer.from(s).toString('base64'), decrypt: s => Buffer.from(s.replace(/^plain:/, ''), 'base64').toString() };
const envFor = core => ({ core, state: { locked: false }, version: 't', dataDir: '/tmp', dialogs: {}, backups: {}, print: {}, files: {} });

test('hub + main + two clients: numbering, conflict, permissions, idempotency, offline queue, encryption', async () => {
  // ---- main device (source of truth) with trial-style data
  const main = salesSetup(await fresh());
  C.masters.saveUser(main, { username: 'staff1', name: 'موظف', role: 'staff', password: 'abcdef' });
  C.docs.create(main, 'opening', { date: '2026-01-01', target: 'box', target_id: main.box1, amount: 1000000 });
  main.user = null;
  const mainApi = build(envFor(main));
  let queue = Promise.resolve();
  const enqueue = fn => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; };
  const syncServer = createSyncServer({ core: main, api: mainApi, state: { locked: false }, version: 't', enqueue });

  // ---- hub (ciphertext only)
  const hub = createHub({ pairingSecret: 'pair-secret-test' });
  const hubPort = await hub.listen(0);
  const hubUrl = `http://127.0.0.1:${hubPort}`;

  // ---- two client devices, each with its own mirror core
  async function makeClient(name) {
    const dir = tmpdir();
    const store = await C.db.Store.open(path.join(dir, 'mirror.db'));
    const core = new C.Core(store);
    const api = build(envFor(core));
    const client = createSyncClient({ dataDir: dir, secrets, getCore: () => core });
    client.configure({ role: 'client', hubUrl, device: name, writeWaitMs: 4000 });
    return { core, api, client, dir, local: (m, a) => api.call(m, a) };
  }
  const A = await makeClient('device-a'); const B = await makeClient('device-b');

  // ---- pairing: sync key generated on main, client public keys registered on main
  const syncKey = newSyncKey();
  for (const c of [A, B]) c.client.configure({ syncKey });
  const mainDir = tmpdir();
  const mainCfgClient = createSyncClient({ dataDir: mainDir, secrets, getCore: () => main });
  mainCfgClient.configure({ role: 'main', hubUrl, device: 'main-device', syncKey, pairingSecret: 'pair-secret-test',
    pairedDevices: [A, B].map(c => ({ id: c.client.status().device, pub: c.client.status().devicePub })) });
  const agent = createMainAgent({ core: main, syncServer, cfg: mainCfgClient.mainCfg(), httpJson: mainCfgClient.httpJson });
  let agentOn = true;
  const timer = setInterval(() => { if (agentOn) agent.tick(); }, 150);
  try {
    await agent.tick(); // first push registers devices + encrypted snapshot
    assert.ok(hub.store.snapshot && !hub.store.snapshot.includes('شركة الأفق'), 'hub snapshot is ciphertext, no plaintext data');

    // ---- login through hub (applied on main), mirror pulled
    const loginA = await A.client.call('app.login', { username: 'admin', password: 'secret123' }, A.local);
    assert.ok(loginA.ok, 'client A login via hub: ' + JSON.stringify(loginA));
    const loginB = await B.client.call('app.login', { username: 'admin', password: 'secret123' }, B.local);
    assert.ok(loginB.ok, 'client B login via hub');
    await A.client.pullFromHub(true);
    assert.ok(A.core.db.val('SELECT COUNT(*) FROM customers') >= 1, 'mirror has customers');

    // ---- concurrent invoices from both devices: unique sequential numbers
    const inv = amt => ({ type: 'invoice', data: { date: '2026-12-27', inv_type: 'simplified', customer_id: main.cust, lines: [{ description: 'طباعة', qty: 1000, unit_price: amt }] } });
    const [rA, rB] = await Promise.all([
      A.client.call('docs.saveAndPost', inv(10000), A.local),
      B.client.call('docs.saveAndPost', inv(20000), B.local),
    ]);
    assert.ok(rA.ok && rB.ok, JSON.stringify([rA, rB]));
    assert.notEqual(rA.data.number, rB.data.number, 'unique invoice numbers');
    assert.equal(main.db.val("SELECT COUNT(*) FROM sales_invoices WHERE status='posted'"), 2);

    // ---- conflict: both edit same customer from same base; second is refused
    await A.client.pullFromHub(true); await B.client.pullFromHub(true);
    const cust = { id: main.cust, name: 'شركة الأفق المعدلة', vat_no: '399999999800003', cr_no: '1010987654', building_no: '4521', street: 'شارع التحلية', district: 'السليمانية', city: 'الرياض', postal_code: '12245', additional_no: '1234' };
    const eA = await A.client.call('customers.save', cust, A.local);
    assert.ok(eA.ok, JSON.stringify(eA));
    const eB = await B.client.call('customers.save', { ...cust, name: 'تعديل متزامن' }, B.local);
    assert.equal(eB.ok, false); assert.equal(eB.error.code, 'CONFLICT');
    assert.equal(main.db.val('SELECT name FROM customers WHERE id=?', [main.cust]), 'شركة الأفق المعدلة');

    // ---- permissions enforced on main: staff cannot save settings
    const loginS = await B.client.call('app.login', { username: 'staff1', password: 'abcdef' }, B.local);
    assert.ok(loginS.ok);
    const forb = await B.client.call('settings.save', { vat_rate: 1500 }, B.local);
    assert.equal(forb.ok, false); assert.equal(forb.error.code, 'FORBIDDEN');
    await B.client.call('app.login', { username: 'admin', password: 'secret123' }, B.local);

    // ---- idempotent retry: same envelope twice -> one document
    const idem = 'test-idem-1';
    const cipher = sealJson(syncKey, { method: 'docs.saveAndPost', arg: inv(5000), token: null });
    // token null would fail auth; use A's real token via a fresh login envelope instead:
    const before = main.db.val("SELECT COUNT(*) FROM sales_invoices WHERE status='posted'");
    const tokA = JSON.parse(fs.readFileSync(path.join(A.dir, 'cloud.json'), 'utf8'));
    const cipher2 = sealJson(syncKey, { method: 'docs.saveAndPost', arg: inv(5000), token: secrets.decrypt(tokA.token) });
    const envBody = { device: 'device-a', idem, baseSeq: 0, cipher: cipher2, sig: sign(secrets.decrypt(JSON.parse(fs.readFileSync(path.join(A.dir, 'cloud.json'), 'utf8')).devicePriv), `write:device-a:${idem}:0`) };
    for (let i = 0; i < 2; i++) await fetch(hubUrl + '/hub/client/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envBody) });
    await agent.tick(); await agent.tick();
    assert.equal(main.db.val("SELECT COUNT(*) FROM sales_invoices WHERE status='posted'"), before + 1, 'retry created exactly one invoice');
    assert.ok(cipher.length > 10);

    // ---- main offline: write queues on hub, applies in order when main returns
    agentOn = false;
    A.client.configure({ writeWaitMs: 1200 });
    const queued = await A.client.call('docs.saveAndPost', inv(7000), A.local);
    assert.equal(queued.ok, false); assert.equal(queued.error.code, 'CLOUD_QUEUED');
    assert.equal(hub.store.queue.length, 1, 'write queued on hub while main offline');
    agentOn = true;
    await agent.tick();
    assert.equal(hub.store.queue.length, 0, 'queue drained when main returned');
    assert.ok(main.db.val("SELECT COUNT(*) FROM sales_invoices WHERE total=8050"), 'queued invoice applied (70.00 + 15% VAT)');

    // ---- calendar/tasks/appointments sync through the same API (cloud + Windows share code)
    const taskR = await A.client.call('tasks.save', { title: 'مهمة من جهاز فرعي', due_date: '2027-01-05', color: '#224466', notes: 'تزامن' }, A.local);
    assert.ok(taskR.ok, JSON.stringify(taskR));
    const apptR = await A.client.call('appointments.save', { entity_type: 'customer', entity_id: main.cust, items: [{ kind: 'payment', date: '2027-01-06', comment: 'موعد سداد' }] }, A.local);
    assert.ok(apptR.ok, JSON.stringify(apptR));
    assert.equal(main.db.val("SELECT COUNT(*) FROM tasks WHERE title='مهمة من جهاز فرعي'"), 1, 'task applied on main');
    assert.equal(main.db.val("SELECT COUNT(*) FROM appointments WHERE comment='موعد سداد'"), 1, 'appointment applied on main');
    await B.client.pullFromHub(true);
    assert.equal(B.core.db.val("SELECT COUNT(*) FROM tasks WHERE title='مهمة من جهاز فرعي'"), 1, 'task mirrored to other device');
    assert.equal(B.core.db.val("SELECT COUNT(*) FROM appointments WHERE comment='موعد سداد'"), 1, 'appointment mirrored');

    // ---- mirror trial balance matches main; integrity holds
    await A.client.pullFromHub(true);
    const tb = core => core.db.get('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM journal_lines');
    assert.deepEqual(tb(A.core), tb(main));
    assert.equal(tb(main).d, tb(main).c, 'journal balanced');
    assert.ok(C.integrity.integrity(main).ok);
    assert.ok(hub.store.audit.length >= 5, 'hub audit log recorded sync events');
  } finally { clearInterval(timer); await hub.close(); }
});
