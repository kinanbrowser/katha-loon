'use strict';
/**
 * Cloud sync hub — relay/cache/queue ONLY. The main local device is the database
 * source of truth («الجهاز المحلي الاساسي هو الاساس لقاعدة البيانات»); the hub pulls
 * the encrypted snapshot + change log from the main device, serves them to clients,
 * and queues clients' encrypted write envelopes until the main device applies them
 * in order. The hub stores ciphertext only (AES-256-GCM, key held by devices) and
 * an audit log of sync events without payloads.
 *
 * This Node version is for local testing / a small VPS. cloud/worker.js implements
 * the identical protocol on Cloudflare Workers + Durable Object SQLite.
 *
 * Protocol (all bodies JSON; signatures are Ed25519 over the canonical string):
 *   POST /hub/main/push    {device, seq, snapshot, changes, sessions, devices, sig}
 *   GET  /hub/main/queue?device=&sig=           pending write envelopes (oldest first)
 *   POST /hub/main/results {device, results:[{idem, cipher}], sig}
 *   POST /hub/client/write {device, idem, baseSeq, cipher, sig}   -> {queued:true}
 *   GET  /hub/client/state?since=               {seq, snapshot, changes, mainSeenAt}
 *   GET  /hub/client/result?idem=               {status:'queued'|'done', cipher?}
 *   GET  /health
 * Bootstrap: the first main push must carry header x-pairing-secret = HUB_PAIRING_SECRET
 * (set as a Worker secret / env var; never committed). After that, device signatures rule.
 */
const http = require('http');
const crypto = require('crypto');
const { verify } = require('../src/main/sync-crypto');

function createHub({ pairingSecret = process.env.HUB_PAIRING_SECRET || '', store } = {}) {
  const S = store || { seq: 0, snapshot: null, changes: null, sessions: [], devices: new Map(), queue: [], results: new Map(), audit: [], mainSeenAt: null, mainDevice: null };
  const audit = (device, action, detail) => S.audit.push({ ts: new Date().toISOString(), device, action, detail: detail || null });
  const deviceOf = id => S.devices.get(id);
  function checkSig(deviceId, msg, sig) { const d = deviceOf(deviceId); return !!(d && sig && verify(d.pub, msg, sig)); }

  async function handle(req, u, body) {
    const p = u.pathname;
    if (p === '/health') return [200, { ok: true, hub: 'ktha-loon', seq: S.seq, queued: S.queue.length, mainSeenAt: S.mainSeenAt }];
    if (p === '/hub/main/push' && req.method === 'POST') {
      const { device, seq, snapshot, changes, sessions, devices, sig } = body;
      const first = !S.mainDevice;
      if (first) {
        if (!pairingSecret || req.headers['x-pairing-secret'] !== pairingSecret) return [401, { ok: false, error: { code: 'BAD_PAIRING' } }];
        const main = (devices || []).find(d => d.id === device && d.role === 'main');
        if (!main) return [400, { ok: false, error: { code: 'NO_MAIN_DEVICE' } }];
        S.mainDevice = device;
      }
      // register/refresh device registry from the main device (it is the authority)
      for (const d of devices || []) S.devices.set(d.id, { id: d.id, pub: d.pub, role: d.role });
      if (!checkSig(device, `push:${device}:${seq}`, sig)) return [401, { ok: false, error: { code: 'BAD_SIGNATURE' } }];
      if (device !== S.mainDevice) return [403, { ok: false, error: { code: 'NOT_MAIN' } }];
      if (seq >= S.seq) { S.seq = seq; S.snapshot = snapshot; S.changes = changes; }
      S.sessions = sessions || [];
      S.mainSeenAt = new Date().toISOString();
      audit(device, 'main.push', { seq });
      return [200, { ok: true, seq: S.seq, queued: S.queue.length }];
    }
    if (p === '/hub/main/queue' && req.method === 'GET') {
      const device = u.searchParams.get('device');
      if (device !== S.mainDevice || !checkSig(device, `queue:${device}`, u.searchParams.get('sig'))) return [401, { ok: false, error: { code: 'BAD_SIGNATURE' } }];
      S.mainSeenAt = new Date().toISOString();
      return [200, { ok: true, queue: S.queue }];
    }
    if (p === '/hub/main/results' && req.method === 'POST') {
      const { device, results, sig } = body;
      if (device !== S.mainDevice || !checkSig(device, `results:${device}:${(results || []).map(r => r.idem).join(',')}`, sig)) return [401, { ok: false, error: { code: 'BAD_SIGNATURE' } }];
      for (const r of results || []) {
        S.results.set(r.idem, { cipher: r.cipher, ts: new Date().toISOString() });
        S.queue = S.queue.filter(q => q.idem !== r.idem);
        audit(device, 'main.result', { idem: r.idem });
      }
      S.mainSeenAt = new Date().toISOString();
      return [200, { ok: true, queued: S.queue.length }];
    }
    if (p === '/hub/client/write' && req.method === 'POST') {
      const { device, idem, baseSeq, cipher, sig } = body;
      const d = deviceOf(device);
      if (!d || d.role !== 'client') return [403, { ok: false, error: { code: 'UNPAIRED_DEVICE' } }];
      if (!checkSig(device, `write:${device}:${idem}:${baseSeq}`, sig)) return [401, { ok: false, error: { code: 'BAD_SIGNATURE' } }];
      if (S.results.has(idem)) return [200, { ok: true, status: 'done' }];
      if (!S.queue.some(q => q.idem === idem)) { S.queue.push({ idem, device, baseSeq, cipher, ts: new Date().toISOString() }); audit(device, 'client.write.queued', { idem }); }
      return [200, { ok: true, status: 'queued', position: S.queue.findIndex(q => q.idem === idem) + 1 }];
    }
    if (p === '/hub/client/state' && req.method === 'GET') {
      return [200, { ok: true, seq: S.seq, snapshot: S.snapshot, changes: S.changes, mainSeenAt: S.mainSeenAt }];
    }
    if (p === '/hub/client/result' && req.method === 'GET') {
      const idem = u.searchParams.get('idem');
      const r = S.results.get(idem);
      if (r) return [200, { ok: true, status: 'done', cipher: r.cipher }];
      if (S.queue.some(q => q.idem === idem)) return [200, { ok: true, status: 'queued' }];
      return [404, { ok: false, error: { code: 'UNKNOWN_IDEM' } }];
    }
    return [404, { ok: false, error: { code: 'NOT_FOUND' } }];
  }

  let server = null;
  function listen(port = 0) {
    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
        try {
          let body = ''; let size = 0;
          for await (const ch of req) { size += ch.length; if (size > 32 * 1024 * 1024) return send(413, { ok: false }); body += ch; }
          const [code, obj] = await handle(req, new URL(req.url, 'http://x'), body ? JSON.parse(body) : {});
          send(code, obj);
        } catch (e) { send(500, { ok: false, error: { code: 'UNKNOWN' } }); }
      });
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolve(server.address().port));
    });
  }
  return { listen, close: () => new Promise(r => (server ? server.close(r) : r())), store: S };
}
if (require.main === module) {
  const port = Number(process.env.PORT || 47822);
  createHub().listen(port).then(p => console.log('ktha-loon hub on', p));
}
module.exports = { createHub };
