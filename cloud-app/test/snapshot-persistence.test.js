'use strict';
/* Regression: setup/account must survive a server restart on an ephemeral disk.
   Fake Supabase Storage (local HTTP) + real cloud server, twice, with the local
   DB deleted between runs (Render free disk loss). */
const test = require('node:test'); const assert = require('node:assert');
const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');

const objects = new Map();
let fake; let server1; let server2; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktha-snap-'));

function client(base) {
  let cookie = '';
  return async (method, arg) => {
    const r = await fetch(base + '/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ method, arg: arg ?? null }) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return r.json();
  };
}
async function boot() {
  delete require.cache[require.resolve('../server/server')];
  const { createServer } = require('../server/server');
  const s = await createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { s, base: `http://127.0.0.1:${s.address().port}` };
}

test('setup survives restart with local DB deleted (snapshot restore)', async () => {
  fake = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const key = decodeURIComponent(req.url);
      if (req.method === 'POST') { objects.set(key, Buffer.concat(chunks)); res.writeHead(200); return res.end('{}'); }
      const b = objects.get(key);
      if (!b) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(b);
    });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  process.env.SUPABASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.KTHA_DATA_DIR = tmp;
  process.env.KTHA_DB = path.join(tmp, 'adshop.db');

  const one = await boot(); server1 = one.s;
  const call1 = client(one.base);
  assert.strictEqual((await call1('app.info')).data.needsSetup, true);
  const setup = await call1('app.firstRun', { company: { name_ar: 'كذا لون' }, username: 'admin', name: 'سامي', password: 'test-password-1' });
  assert.strictEqual(setup.ok, true, JSON.stringify(setup));
  assert.ok(objects.size >= 1, 'snapshot uploaded after setup');
  server1.closeAllConnections(); await new Promise(r => server1.close(r));

  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); // ephemeral disk loss

  const two = await boot(); server2 = two.s;
  const call2 = client(two.base);
  const info = await call2('app.info');
  assert.strictEqual(info.data.needsSetup, false, 'account restored, no setup screen');
  const login = await call2('app.login', { username: 'admin', password: 'test-password-1' });
  assert.strictEqual(login.ok, true, JSON.stringify(login));
  server2.closeAllConnections(); await new Promise(r => server2.close(r));
  fake.close(); fs.rmSync(tmp, { recursive: true, force: true });
});
