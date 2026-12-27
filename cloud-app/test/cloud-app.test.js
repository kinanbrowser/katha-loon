'use strict';
/* Local stage tests: exact renderer served, original core/API over HTTP, per-session
   users/permissions, print preview PDF, exports as downloads, Supabase schema present.
   Uses a seeded throwaway DB (app/scripts/seed.js) in a temp dir. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, '..', 'app');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktha-cloud-test-'));
let server; let base;

function client() {
  let cookie = '';
  return async (method, arg) => {
    const r = await fetch(base + '/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ method, arg: arg ?? null }) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return r.json();
  };
}

before(async () => {
  cp.execFileSync(process.execPath, [path.join(APP, 'scripts/seed.js'), tmp], { stdio: 'pipe' });
  process.env.KTHA_DATA_DIR = tmp;
  process.env.KTHA_DB = path.join(tmp, 'adshop.db');
  const { createServer } = require('../server/server');
  server = await createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('serves exact renderer with web bridge', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /bridge\.js/);
  assert.match(html, /css\/palettes\.css/);
  const bridge = await (await fetch(base + '/bridge.js')).text();
  assert.match(bridge, /window\.adshop/);
  const cssRes = await fetch(base + '/css/app.css?v=20261228');
  const css = await cssRes.text();
  assert.strictEqual(css, fs.readFileSync(path.join(APP, 'src/renderer/css/app.css'), 'utf8'));
  // code assets revalidate (no hour-long stale CSS after deploy) and honour ETag
  assert.match(html, /css\/app\.css\?v=/);
  assert.strictEqual(cssRes.headers.get('cache-control'), 'no-cache');
  const etag = cssRes.headers.get('etag'); assert.ok(etag);
  const again = await fetch(base + '/css/app.css?v=20261228', { headers: { 'if-none-match': etag } });
  assert.strictEqual(again.status, 304);
  const font = await fetch(base + '/fonts/Cairo-Regular.woff2');
  assert.strictEqual(font.status, 200);
});

test('healthz reports supabase + hub config without secrets', async () => {
  const h = await (await fetch(base + '/healthz')).json();
  assert.strictEqual(h.ok, true);
  assert.strictEqual(h.supabase.url, 'https://edrlhoqwoxtzugglsxgp.supabase.co');
  assert.strictEqual(h.hub, 'https://ktha-loon-hub.kthaloooon.workers.dev');
  assert.ok(!JSON.stringify(h).match(/service_role|eyJ/));
});

test('admin login, dashboard, customers, invoice print preview PDF', async () => {
  const call = client();
  const info = await call('app.info');
  assert.strictEqual(info.ok, true);
  assert.strictEqual(info.data.needsSetup, false);
  const bad = await call('dash.get');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error.code, 'NOT_LOGGED_IN');
  const login = await call('app.login', { username: 'sami.admin', password: 'Admin@123' });
  assert.strictEqual(login.ok, true, JSON.stringify(login));
  const dash = await call('dash.get');
  assert.strictEqual(dash.ok, true, JSON.stringify(dash).slice(0, 300));
  const customers = await call('customers.list', {});
  assert.strictEqual(customers.ok, true);
  assert.ok((customers.data.rows || customers.data).length > 0);
  const invoices = await call('docs.list', { type: 'invoice' });
  assert.strictEqual(invoices.ok, true, JSON.stringify(invoices).slice(0, 300));
  const rows = invoices.data.rows || invoices.data;
  assert.ok(rows.length > 0, 'seeded invoices');
  const prev = await call('print.preview', { kind: 'invoice', id: rows[0].id, lang: 'ar' });
  assert.strictEqual(prev.ok, true, JSON.stringify(prev).slice(0, 300));
  const pdf = Buffer.from(prev.data.pdf, 'base64');
  assert.strictEqual(pdf.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.length > 5000);
});

test('sessions are isolated per user; staff permissions enforced', async () => {
  const a = client(); const b = client();
  assert.strictEqual((await a('app.login', { username: 'sami.admin', password: 'Admin@123' })).ok, true);
  assert.strictEqual((await b('app.login', { username: 'fahad.staff', password: 'Staff@123' })).ok, true);
  const infoA = await a('app.info'); const infoB = await b('app.info');
  assert.strictEqual(infoA.data.user.username, 'sami.admin');
  assert.strictEqual(infoB.data.user.username, 'fahad.staff');
  const rep = await b('reports.run', { name: 'trial_balance', params: {} });
  if (!rep.ok) assert.strictEqual(rep.error.code, 'FORBIDDEN');
  const cloud = await a('cloud.status');
  assert.strictEqual(cloud.ok, true);
  assert.strictEqual(cloud.data.hubUrl, 'https://ktha-loon-hub.kthaloooon.workers.dev');
});

test('export returns browser download; backup list works', async () => {
  const call = client();
  await call('app.login', { username: 'sami.admin', password: 'Admin@123' });
  const exp = await call('export.list', { module: 'customers', name: 'customers', format: 'csv', columns: [{ label: 'name', type: 'text' }], rows: [['x']] });
  assert.strictEqual(exp.ok, true, JSON.stringify(exp).slice(0, 300));
  assert.ok(exp.data.download.base64.length > 0);
  assert.match(exp.data.download.name, /\.csv$/);
  const bk = await call('backup.list');
  assert.strictEqual(bk.ok, true);
  assert.ok(Array.isArray(bk.data));
});

test('supabase schema generated from app migrations, RLS deny-all', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/schema.sql'), 'utf8');
  const tables = (sql.match(/CREATE TABLE IF NOT EXISTS/g) || []).length;
  assert.ok(tables >= 50, `tables=${tables}`);
  assert.strictEqual((sql.match(/enable row level security/g) || []).length, tables);
  assert.match(sql, /norm_ar/);
  assert.match(sql, /LEDGER_IMMUTABLE/);
  assert.ok(!/service_role|eyJ[A-Za-z0-9_-]{20,}/.test(sql));
});
