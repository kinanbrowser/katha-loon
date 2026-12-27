'use strict';
/**
 * Embedded sync server — runs ONLY on the main local device (owner decision 2026-12-27:
 * «الجهاز المحلي الاساسي هو الاساس لقاعدة البيانات»). The main device's database is the
 * single source of truth; other installed devices connect to it over LAN or the internet
 * (Cloudflare Tunnel / reverse proxy from the main device — transport only, no open ports,
 * the database never leaves the main device).
 *
 * Every remote call goes through the same allow-listed API table as the local UI, so
 * authentication, per-role permissions, per-user box/warehouse restrictions and all
 * accounting rules are enforced here, server-side, exactly once. Requests are serialized
 * through one queue (single writer): document numbering can never collide.
 *
 * Sync protocol:
 *   POST /api            { method, arg, idem?, baseSeq? }   Authorization: Bearer <token>
 *   GET  /sync/changes?since=<seq>                            numbered change log
 *   GET  /sync/snapshot                                       full DB bytes (base64) for the client mirror
 *   GET  /health
 * Login is app.login over /api; the response carries a session token (stored hashed,
 * 30-day expiry, revocable by logout). Writes accept an idempotency key: a retried
 * request returns the stored result instead of creating a duplicate document.
 * Writes may carry baseSeq (the client's last seen change-log seq): if the same entity
 * was changed after baseSeq, the write is refused with CONFLICT so the client refreshes
 * instead of silently overwriting another device's edit.
 */
const http = require('http');
const crypto = require('crypto');
const C = require('../core');

const SESSION_DAYS = 30;
const MAX_BODY = 8 * 1024 * 1024;
// Methods that touch local files/dialogs/printers on the main device: never remote.
// (Printing happens on the client from its mirror; backups are taken on the main device.)
const LOCAL_ONLY = /^(backup\.|print\.|export\.|import\.pick|att\.add|att\.open|app\.pickAvatar|products\.pickImage|settings\.pickLogo|zatca\.exportXml)/;
// Read-only methods: no change-log entry, no idempotency needed.
const READ = /\.(list|get|peek|open|tree|card|moves|catalog|run|status|doc|unpaid)$|^(app\.info|dash\.get|search\.query|settings\.get|integrity\.run|accounts\.postable|advances\.open|payroll\.unpaid)$/;
const PUBLIC = new Set(['app.info', 'app.login']);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS _sync_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
      user_id INTEGER, device TEXT, method TEXT NOT NULL, entity TEXT, entity_id INTEGER);
    CREATE TABLE IF NOT EXISTS _sync_idem (key TEXT PRIMARY KEY, user_id INTEGER, method TEXT NOT NULL,
      result TEXT NOT NULL, seq INTEGER, ts TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS _sync_sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
      device TEXT, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen TEXT);`);
}
/** Entity key for conflict detection, from the call argument / result. */
function entityOf(method, arg, data) {
  const a = arg || {};
  if (method.startsWith('docs.') || method.startsWith('invoices.')) {
    const id = a.id || (a.data && a.data.id) || a.invoice_id || (data && data.id);
    return { entity: 'doc:' + (a.type || 'invoice'), id: id ? Number(id) : null };
  }
  const mod = method.split('.')[0];
  const id = a.id || (data && typeof data === 'object' && data.id) || (Number.isInteger(data) ? data : null);
  return { entity: mod, id: id ? Number(id) : null };
}

function createSyncServer({ core, api, state, version, enqueue }) {
  ensureTables(core.db);
  const run = enqueue || (fn => fn()); // main process passes its single queue (local UI + remote)
  const seq = () => core.db.val('SELECT COALESCE(MAX(seq),0) FROM _sync_log') || 0;

  function sessionUser(token) {
    if (!token) return null;
    const s = core.db.get('SELECT * FROM _sync_sessions WHERE token_hash=?', [sha(token)]);
    if (!s || s.expires_at < new Date().toISOString()) return null;
    const u = core.db.get('SELECT * FROM users WHERE id=? AND active=1', [s.user_id]);
    if (!u) return null;
    core.db.run('UPDATE _sync_sessions SET last_seen=? WHERE token_hash=?', [new Date().toISOString(), sha(token)]);
    return C.masters.withPerms(core, u);
  }
  function issueToken(userId, device) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = new Date(); const exp = new Date(now.getTime() + SESSION_DAYS * 864e5);
    core.db.tx(() => core.db.run('INSERT INTO _sync_sessions(token_hash,user_id,device,created_at,expires_at,last_seen) VALUES (?,?,?,?,?,?)',
      [sha(token), userId, String(device || '').slice(0, 80), now.toISOString(), exp.toISOString(), now.toISOString()]));
    return token;
  }

  /** One remote API call, serialized with the local UI through the shared queue. */
  async function handleCall({ method, arg, idem, baseSeq, token, device }) {
    return run(async () => {
      if (typeof method !== 'string' || LOCAL_ONLY.test(method)) return { ok: false, error: { code: 'LOCAL_ONLY', params: {} } };
      if (method === 'app.firstRun') return { ok: false, error: { code: 'SETUP_ON_MAIN', params: {} } };
      const prevUser = core.user; const prevLocked = state.locked;
      try {
        let user = null;
        if (!PUBLIC.has(method)) {
          user = sessionUser(token);
          if (!user) return { ok: false, error: { code: 'NOT_LOGGED_IN', params: {} } };
          core.user = user; state.locked = false;
        } else { core.user = null; state.locked = false; }
        const isWrite = !READ.test(method) && !PUBLIC.has(method) && method !== 'app.logout';
        // Idempotent retry: return the stored result, never re-execute.
        if (isWrite && idem) {
          const hit = core.db.get('SELECT result, seq FROM _sync_idem WHERE key=? AND user_id=?', [String(idem).slice(0, 120), user.id]);
          if (hit) return { ...JSON.parse(hit.result), seq: hit.seq, idempotent: true };
        }
        // Optimistic concurrency: refuse to overwrite an entity changed since the client's base.
        if (isWrite && Number.isInteger(baseSeq) && baseSeq < seq()) {
          const e = entityOf(method, arg, null);
          if (e.id) {
            const clash = core.db.get('SELECT seq, method FROM _sync_log WHERE seq>? AND entity=? AND entity_id=? ORDER BY seq DESC LIMIT 1', [baseSeq, e.entity, e.id]);
            if (clash) return { ok: false, error: { code: 'CONFLICT', params: { seq: clash.seq, method: clash.method } }, seq: seq() };
          }
        }
        const res = await api.call(method, arg);
        if (method === 'app.login' && res.ok) {
          const token2 = issueToken(core.user.id, device);
          return { ...res, token: token2, seq: seq() };
        }
        if (method === 'app.logout' && token) core.db.tx(() => core.db.run('DELETE FROM _sync_sessions WHERE token_hash=?', [sha(token)]));
        if (isWrite && res.ok) {
          const e = entityOf(method, arg, res.data);
          let newSeq;
          core.db.tx(() => {
            newSeq = core.db.insert('INSERT INTO _sync_log(ts,user_id,device,method,entity,entity_id) VALUES (?,?,?,?,?,?)',
              [new Date().toISOString(), user.id, String(device || '').slice(0, 80), method, e.entity, e.id]);
            if (idem) core.db.run('INSERT OR REPLACE INTO _sync_idem(key,user_id,method,result,seq,ts) VALUES (?,?,?,?,?,?)',
              [String(idem).slice(0, 120), user.id, method, JSON.stringify(res), newSeq, new Date().toISOString()]);
          });
          return { ...res, seq: newSeq };
        }
        return { ...res, seq: seq() };
      } finally { core.user = prevUser; state.locked = prevLocked; }
    });
  }

  function changes(since) {
    const rows = core.db.all('SELECT seq,ts,user_id,device,method,entity,entity_id FROM _sync_log WHERE seq>? ORDER BY seq LIMIT 500', [Number(since) || 0]);
    return { seq: seq(), changes: rows };
  }
  function snapshot() {
    // Plain SQLite bytes for the client mirror (transport is TLS via tunnel/proxy; token required).
    return { seq: seq(), db: core.db.exportBytes().toString('base64') };
  }

  let server = null;
  function listen(port) {
    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        const send = (code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(b); };
        try {
          const u = new URL(req.url, 'http://x');
          const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || null;
          const device = req.headers['x-device'] || '';
          if (u.pathname === '/health') return send(200, { ok: true, app: 'ktha-loon', version, seq: seq(), needsSetup: C.masters.needsSetup(core) });
          if (u.pathname === '/sync/changes' || u.pathname === '/sync/snapshot') {
            const out = await run(async () => {
              if (!sessionUser(token)) return null;
              return u.pathname.endsWith('changes') ? changes(u.searchParams.get('since')) : snapshot();
            });
            return out ? send(200, { ok: true, ...out }) : send(401, { ok: false, error: { code: 'NOT_LOGGED_IN' } });
          }
          if (u.pathname !== '/api' || req.method !== 'POST') return send(404, { ok: false, error: { code: 'NOT_FOUND' } });
          let body = ''; let size = 0;
          for await (const ch of req) { size += ch.length; if (size > MAX_BODY) return send(413, { ok: false, error: { code: 'TOO_LARGE' } }); body += ch; }
          const { method, arg, idem, baseSeq } = JSON.parse(body || '{}');
          return send(200, await handleCall({ method, arg, idem, baseSeq, token, device }));
        } catch (e) { return send(500, { ok: false, error: { code: 'UNKNOWN', params: { message: String(e && e.message).slice(0, 200) } } }); }
      });
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => resolve(server.address().port));
    });
  }
  const close = () => new Promise(r => (server ? server.close(r) : r()));
  function recordLocal(method, arg, res) {
    if (!res || !res.ok || READ.test(method) || PUBLIC.has(method) || method === 'app.logout') return;
    const e = entityOf(method, arg, res.data);
    core.db.tx(() => core.db.run('INSERT INTO _sync_log(ts,user_id,device,method,entity,entity_id) VALUES (?,?,?,?,?,?)',
      [new Date().toISOString(), core.user ? core.user.id : null, 'main-local', method, e.entity, e.id]));
  }
  return { listen, close, handleCall, changes, snapshot, seq, ensureTables, recordLocal };
}
module.exports = { createSyncServer, LOCAL_ONLY, READ };
