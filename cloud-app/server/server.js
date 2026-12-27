#!/usr/bin/env node
'use strict';
/* KTHA LOON cloud app (local stage): serves the EXACT renderer (public/, copied verbatim)
   and runs the EXACT core + API (../app/src) server-side. One Core per browser session
   (own user/permissions/lock state) over one shared store; all API calls serialized
   (single writer, like the main-device sync server). No secrets in files: keys via env only. */
const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const APP_DIR = process.env.KTHA_APP_DIR || path.join(ROOT, '..', 'app');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.KTHA_DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = process.env.KTHA_DB || path.join(DATA_DIR, 'adshop.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const HUB_URL = process.env.HUB_URL || 'https://ktha-loon-hub.kthaloooon.workers.dev';
const VERSION = require(path.join(APP_DIR, 'package.json')).version;
const supabase = require('./supabase');

const C = require(path.join(APP_DIR, 'src/core'));
const { build } = require(path.join(APP_DIR, 'src/main/api'));
const webServices = require('./web-services');
const printWeb = require('./print-web');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function createServer() {
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(BACKUP_DIR, { recursive: true });
  let store = await C.db.Store.open(DB_FILE, { backupDir: BACKUP_DIR });
  // Durable persistence on ephemeral disks (Render free): the Supabase snapshot is the
  // source of truth across restarts. Restore it when this disk has no account yet
  // (fresh boot), and upload a new snapshot after every committed change (below).
  let snapshotDirty = false; let snapshotUploading = null;
  async function flushSnapshot() {
    if (!snapshotDirty || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
    if (snapshotUploading) return snapshotUploading;
    snapshotUploading = (async () => {
      try {
        await supabase.uploadSnapshot(store.sealedBytes(), supabase.SNAPSHOT_NAME);
        snapshotDirty = false;
      } catch (e) { console.error('snapshot upload failed:', e.code || e.message); }
      finally { snapshotUploading = null; }
    })();
    return snapshotUploading;
  }
  function armSnapshot() { store.onCommit = () => { snapshotDirty = true; }; }
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && !store.val('SELECT COUNT(*) FROM users')) {
    try {
      const bytes = await supabase.downloadSnapshot();
      if (bytes && bytes.length) {
        try { store.db.close(); } catch (_) {}
        fs.writeFileSync(DB_FILE, bytes);
        store = await C.db.Store.open(DB_FILE, { backupDir: BACKUP_DIR });
        console.log('restored DB snapshot from Supabase, bytes=' + bytes.length);
      }
    } catch (e) { console.error('snapshot restore failed:', e.code || e.message); }
  }
  armSnapshot();
  const snapshotTimer = setInterval(() => { flushSnapshot(); }, 30000);
  if (snapshotTimer.unref) snapshotTimer.unref();
  const sessions = new Map(); const printServices = new Set();
  let queue = Promise.resolve();
  const enqueue = fn => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; };

  function newSession() {
    const core = new C.Core(store);
    const state = { locked: false };
    const session = { core, state, pendingFile: null, lastSeen: Date.now(), api: null };
    const svc = webServices.create({ appDir: APP_DIR, getCore: () => core, session, backupDir: BACKUP_DIR, localDay });
    const print = printWeb.create({ appDir: APP_DIR, getCore: () => core });
    session.print = print; printServices.add(print);
    const printEnv = { run: x => print.run(x, session.printOrigin), preview: x => print.preview(x, session.printOrigin), html: x => print.html(x) };
    session.api = build({ get core() { return core; }, state, version: VERSION, dataDir: 'cloud', dialogs: svc.dialogs, backups: svc.backups, print: printEnv, files: svc.files, zatcaKick: null });
    return session;
  }
  function sessionOf(req, res) {
    const m = /(?:^|;\s*)ktha_session=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    let s = m && sessions.get(m[1]);
    if (s && Date.now() - s.lastSeen > 12 * 3600 * 1000) { sessions.delete(m[1]); s = null; }
    if (!s) {
      const token = crypto.randomBytes(32).toString('hex');
      s = newSession(); sessions.set(token, s);
      res.setHeader('set-cookie', `ktha_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 3600}`);
    }
    s.lastSeen = Date.now();
    return s;
  }

  async function hubHealth() {
    try {
      const r = await fetch(HUB_URL + '/health', { signal: AbortSignal.timeout(5000) });
      return await r.json().catch(() => null);
    } catch (_) { return null; }
  }
  const cloudMethods = {
    'cloud.status': async () => { const h = await hubHealth(); return { ok: true, data: { role: 'client', device: 'cloud-web', hubUrl: HUB_URL, online: !!(h && h.ok), seq: (h && h.seq) || 0, hasSyncKey: false, pairedDevices: [], supabase: supabase.status() } }; },
    'cloud.configure': async () => ({ ok: false, error: { code: 'FORBIDDEN', params: { module: 'cloud', action: 'configure' } } }),
    'cloud.test': async () => { const h = await hubHealth(); return { ok: true, data: { ok: !!(h && h.ok), hub: h } }; },
    'cloud.syncNow': async () => { const h = await hubHealth(); return { ok: true, data: { online: !!(h && h.ok), seq: (h && h.seq) || 0 } }; },
    'cloud.pairing': async () => ({ ok: true, data: { device: 'cloud-web', devicePub: '', syncKey: null } }),
  };

  function sendJson(res, code, obj) {
    const b = Buffer.from(JSON.stringify(obj));
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': b.length, 'cache-control': 'no-store' });
    res.end(b);
  }
  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', c => { n += c.length; if (n > max) { reject(new Error('TOO_LARGE')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://localhost');
      const origin = `http://${req.headers.host || 'localhost'}`;
      if (u.pathname === '/healthz') return sendJson(res, 200, { ok: true, app: 'katha-loon-cloud', version: VERSION, supabase: supabase.status(), hub: HUB_URL });
      if (req.method === 'POST' && u.pathname === '/api/pending-file') {
        const s = sessionOf(req, res);
        const body = JSON.parse((await readBody(req, 300 * 1024 * 1024)).toString('utf8'));
        if (!body.name || !body.base64) return sendJson(res, 200, { ok: false, error: { code: 'BAD_INPUT' } });
        s.pendingFile = { name: String(body.name).slice(0, 200), mime: String(body.mime || ''), buf: Buffer.from(body.base64, 'base64') };
        return sendJson(res, 200, { ok: true, data: { name: s.pendingFile.name, size: s.pendingFile.buf.length } });
      }
      if (req.method === 'POST' && u.pathname === '/api') {
        const s = sessionOf(req, res);
        const body = JSON.parse((await readBody(req, 8 * 1024 * 1024)).toString('utf8'));
        const method = body.method; const arg = body.arg === null ? undefined : body.arg;
        const result = await enqueue(async () => {
          if (cloudMethods[method]) {
            if (!s.core.user) return { ok: false, error: { code: 'NOT_LOGGED_IN' } };
            return cloudMethods[method](arg);
          }
          s.printOrigin = origin;
          return s.api.call(method, arg);
        });
        await flushSnapshot(); // setup/mutations are durable before we answer
        return sendJson(res, 200, result);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: { code: 'BAD_METHOD' } });
      // static: exact renderer
      let rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
      const file = path.normalize(path.join(PUBLIC_DIR, rel));
      if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        // SPA fallback for app routes
        const idx = path.join(PUBLIC_DIR, 'index.html');
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(idx));
      }
      const ext = path.extname(file).toLowerCase();
      const body = fs.readFileSync(file);
      // Code assets must revalidate on every load: with max-age and no version in the URL,
      // browsers kept serving the pre-fix CSS for up to an hour after a deploy (login field
      // outline, 2026-12-28). ETag makes revalidation a cheap 304 when unchanged.
      const etag = '"' + crypto.createHash('sha1').update(body).digest('hex') + '"';
      const cache = ['.html', '.css', '.js', '.mjs', '.webmanifest'].includes(ext) ? 'no-cache' : 'public, max-age=3600';
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag, 'cache-control': cache }); return res.end(); }
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': cache, etag });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: { code: 'UNKNOWN', params: { message: String(e && e.message || e).slice(0, 200) } } });
    }
  });
  server.ktha = { store, sessions, dbFile: DB_FILE };
  server.on('close', () => { clearInterval(snapshotTimer); for (const p of printServices) p.close(); });
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 47822);
  const host = process.env.HOST || '127.0.0.1';
  createServer().then(s => s.listen(port, host, () => console.log(`KTHA LOON cloud (local stage) http://${host}:${port}  db=${DB_FILE}`)))
    .catch(e => { console.error(e); process.exit(1); });
}
module.exports = { createServer };
