// Cloud sync hub on Cloudflare Workers + Durable Object (SQLite).
// Relay/cache/queue ONLY: the main local device is the database source of truth.
// The hub stores AES-256-GCM ciphertext (snapshot, change log, write envelopes,
// results) — it cannot read business data. Identical protocol to cloud/hub.js.
// Deploy: see cloud/README.ar.md. Secret: wrangler secret put HUB_PAIRING_SECRET
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function verify(pubB64, msg, sigB64) {
  try {
    const key = await crypto.subtle.importKey('spki', b64(pubB64), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, b64(sigB64), new TextEncoder().encode(msg));
  } catch (_) { return false; }
}
const json = (code, obj) => new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export class Hub {
  constructor(ctx, env) {
    this.env = env; this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, pub TEXT, role TEXT);
      CREATE TABLE IF NOT EXISTS queue (idem TEXT PRIMARY KEY, device TEXT, base_seq INTEGER, cipher TEXT, ts TEXT);
      CREATE TABLE IF NOT EXISTS results (idem TEXT PRIMARY KEY, cipher TEXT, ts TEXT);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, device TEXT, action TEXT, detail TEXT)`);
  }
  get(k) { const r = [...this.sql.exec('SELECT v FROM kv WHERE k=?', k)]; return r.length ? r[0].v : null; }
  set(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv(k,v) VALUES (?,?)', k, v); }
  audit(device, action, detail) { this.sql.exec('INSERT INTO audit(ts,device,action,detail) VALUES (?,?,?,?)', new Date().toISOString(), device, action, detail ? JSON.stringify(detail) : null); }
  device(id) { const r = [...this.sql.exec('SELECT * FROM devices WHERE id=?', id)]; return r[0] || null; }
  async checkSig(id, msg, sig) { const d = this.device(id); return !!(d && sig && await verify(d.pub, msg, sig)); }

  async fetch(req) {
    const u = new URL(req.url); const p = u.pathname;
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const seq = Number(this.get('seq') || 0);
    if (p === '/health') return json(200, { ok: true, hub: 'ktha-loon', seq, queued: [...this.sql.exec('SELECT COUNT(*) c FROM queue')][0].c, mainSeenAt: this.get('mainSeenAt') });
    if (p === '/hub/main/push') {
      const { device, seq: s, snapshot, changes, sessions, devices, sig } = body;
      if (!this.get('mainDevice')) {
        if (!this.env.HUB_PAIRING_SECRET || req.headers.get('x-pairing-secret') !== this.env.HUB_PAIRING_SECRET) return json(401, { ok: false, error: { code: 'BAD_PAIRING' } });
        if (!(devices || []).some(d => d.id === device && d.role === 'main')) return json(400, { ok: false, error: { code: 'NO_MAIN_DEVICE' } });
        this.set('mainDevice', device);
      }
      for (const d of devices || []) this.sql.exec('INSERT OR REPLACE INTO devices(id,pub,role) VALUES (?,?,?)', d.id, d.pub, d.role);
      if (device !== this.get('mainDevice') || !await this.checkSig(device, `push:${device}:${s}`, sig)) return json(401, { ok: false, error: { code: 'BAD_SIGNATURE' } });
      if (s >= seq) { this.set('seq', String(s)); this.set('snapshot', snapshot); this.set('changes', changes); }
      this.set('sessions', JSON.stringify(sessions || [])); this.set('mainSeenAt', new Date().toISOString());
      this.audit(device, 'main.push', { seq: s });
      return json(200, { ok: true, seq: Number(this.get('seq')), queued: [...this.sql.exec('SELECT COUNT(*) c FROM queue')][0].c });
    }
    if (p === '/hub/main/queue') {
      const device = u.searchParams.get('device');
      if (device !== this.get('mainDevice') || !await this.checkSig(device, `queue:${device}`, u.searchParams.get('sig'))) return json(401, { ok: false, error: { code: 'BAD_SIGNATURE' } });
      this.set('mainSeenAt', new Date().toISOString());
      return json(200, { ok: true, queue: [...this.sql.exec('SELECT idem,device,base_seq AS baseSeq,cipher,ts FROM queue ORDER BY rowid')] });
    }
    if (p === '/hub/main/results') {
      const { device, results, sig } = body;
      if (device !== this.get('mainDevice') || !await this.checkSig(device, `results:${device}:${(results || []).map(r => r.idem).join(',')}`, sig)) return json(401, { ok: false, error: { code: 'BAD_SIGNATURE' } });
      for (const r of results || []) {
        this.sql.exec('INSERT OR REPLACE INTO results(idem,cipher,ts) VALUES (?,?,?)', r.idem, r.cipher, new Date().toISOString());
        this.sql.exec('DELETE FROM queue WHERE idem=?', r.idem);
        this.audit(device, 'main.result', { idem: r.idem });
      }
      this.set('mainSeenAt', new Date().toISOString());
      return json(200, { ok: true });
    }
    if (p === '/hub/client/write') {
      const { device, idem, baseSeq, cipher, sig } = body;
      const d = this.device(device);
      if (!d || d.role !== 'client') return json(403, { ok: false, error: { code: 'UNPAIRED_DEVICE' } });
      if (!await this.checkSig(device, `write:${device}:${idem}:${baseSeq}`, sig)) return json(401, { ok: false, error: { code: 'BAD_SIGNATURE' } });
      if ([...this.sql.exec('SELECT idem FROM results WHERE idem=?', idem)].length) return json(200, { ok: true, status: 'done' });
      this.sql.exec('INSERT OR IGNORE INTO queue(idem,device,base_seq,cipher,ts) VALUES (?,?,?,?,?)', idem, device, baseSeq, cipher, new Date().toISOString());
      this.audit(device, 'client.write.queued', { idem });
      return json(200, { ok: true, status: 'queued' });
    }
    if (p === '/hub/client/state') return json(200, { ok: true, seq, snapshot: this.get('snapshot'), changes: this.get('changes'), mainSeenAt: this.get('mainSeenAt') });
    if (p === '/hub/client/result') {
      const idem = u.searchParams.get('idem');
      const r = [...this.sql.exec('SELECT cipher FROM results WHERE idem=?', idem)][0];
      if (r) return json(200, { ok: true, status: 'done', cipher: r.cipher });
      if ([...this.sql.exec('SELECT idem FROM queue WHERE idem=?', idem)].length) return json(200, { ok: true, status: 'queued' });
      return json(404, { ok: false, error: { code: 'UNKNOWN_IDEM' } });
    }
    return json(404, { ok: false, error: { code: 'NOT_FOUND' } });
  }
}
export default {
  fetch(req, env) {
    const id = env.HUB.idFromName('main');
    return env.HUB.get(id).fetch(req);
  },
};
