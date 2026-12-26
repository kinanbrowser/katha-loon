'use strict';
// SQLite (sql.js / WASM) store with atomic persistence, encryption at rest (AES-256-GCM), integrity verification on load,
// rotating (encrypted) backups, password-protected portable backups and a safety backup before every schema migration.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { migrate, LATEST } = require('./migrations');
const { normAr } = require('../shared/arabic');
// SQL functions available on every connection: norm_ar(x) = Arabic-normalised text for search (shared/arabic.js)
const fns = db => { db.create_function('norm_ar', x => (x == null ? null : normAr(x))); };

const MAGIC_KEY = Buffer.from('ADSHOPX1');  // encrypted with the installation key (protected by OS safeStorage)
const MAGIC_PWD = Buffer.from('ADSHOPP1');  // encrypted with a user password (scrypt)
const SQLITE = Buffer.from('SQLite format 3\0');

let SQLPromise = null;
function loadSQL() {
  if (!SQLPromise) {
    const initSqlJs = require('sql.js');
    const wasmDir = path.dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
    SQLPromise = initSqlJs({ locateFile: f => path.join(wasmDir, f) });
  }
  return SQLPromise;
}

// ---------- envelope: magic | metaLen(u32) | meta JSON (AAD) | iv(12) | tag(16) | ciphertext ----------
function seal(magic, key, plain, meta) {
  const m = Buffer.from(JSON.stringify(meta || {}), 'utf8');
  const head = Buffer.concat([magic, Buffer.alloc(4), m]); head.writeUInt32BE(m.length, magic.length);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(head);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([head, iv, c.getAuthTag(), ct]);
}
function readHead(buf) {
  const magic = buf.subarray(0, 8);
  if (!magic.equals(MAGIC_KEY) && !magic.equals(MAGIC_PWD)) return null;
  const ml = buf.readUInt32BE(8); const meta = JSON.parse(buf.subarray(12, 12 + ml).toString('utf8'));
  return { kind: magic.equals(MAGIC_KEY) ? 'key' : 'password', meta, headLen: 12 + ml };
}
function open_(buf, key) {
  const h = readHead(buf); const off = h.headLen;
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(off, off + 12)); d.setAAD(buf.subarray(0, off)); d.setAuthTag(buf.subarray(off + 12, off + 28));
  try { return Buffer.concat([d.update(buf.subarray(off + 28)), d.final()]); } catch (_) { const e = new Error('DB_AUTH_FAILED'); e.code = 'DB_AUTH_FAILED'; throw e; }
}
const pwdKey = (password, salt) => crypto.scryptSync(String(password), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
function sealPassword(plain, password, meta) { const salt = crypto.randomBytes(16); return seal(MAGIC_PWD, pwdKey(password, salt), plain, { ...meta, salt: salt.toString('base64'), kdf: 'scrypt-N32768' }); }
function openPassword(buf, password) { const h = readHead(buf); return open_(buf, pwdKey(password, Buffer.from(h.meta.salt, 'base64'))); }

class Store {
  constructor(SQL, db, file, opts = {}) { this.SQL = SQL; this.db = db; fns(db); this.file = file; this.depth = 0; this.dirty = false; this.onCommit = null; this.key = opts.key || null; this.meta = opts.meta || {}; this._pragmas(); }

  /**
   * open(file, { key (32-byte Buffer → encrypt at rest), backupDir (pre-migration safety copies), now })
   * Integrity: encrypted files are authenticated (GCM); every file must pass PRAGMA quick_check before use.
   */
  static async open(file, opts = {}) {
    const SQL = await loadSQL();
    let db; let raw = null; let wasEncrypted = false;
    if (file && fs.existsSync(file)) {
      raw = fs.readFileSync(file);
      let plain = raw;
      const h = readHead(raw);
      if (h) {
        if (h.kind !== 'key') { const e = new Error('DB_NEEDS_PASSWORD'); e.code = 'DB_NEEDS_PASSWORD'; throw e; }
        if (!opts.key) { const e = new Error('DB_KEY_MISSING'); e.code = 'DB_KEY_MISSING'; throw e; }
        plain = open_(raw, opts.key); wasEncrypted = true;
      } else if (raw.length && !raw.subarray(0, 16).equals(SQLITE)) { const e = new Error('DB_CORRUPT'); e.code = 'DB_CORRUPT'; throw e; }
      db = new SQL.Database(plain);
      const qc = db.exec('PRAGMA quick_check');
      if (!qc.length || qc[0].values[0][0] !== 'ok') { db.close(); const e = new Error('DB_CORRUPT'); e.code = 'DB_CORRUPT'; throw e; }
    } else db = new SQL.Database();
    const s = new Store(SQL, db, file || null, opts);
    const cur = (() => { try { return s.val('SELECT COALESCE(MAX(version),0) FROM schema_version') || 0; } catch (_) { return 0; } })();
    if (raw && cur < LATEST && opts.backupDir) {
      fs.mkdirSync(opts.backupDir, { recursive: true });
      atomicWrite(path.join(opts.backupDir, `pre-migration-${stamp(new Date())}-v${cur}.adshop`), raw);
    }
    migrate(s, opts.now);
    if (s.file && (!fs.existsSync(s.file) || (s.key && !wasEncrypted) || cur < LATEST)) s.persist();
    return s;
  }

  _pragmas() { this.db.run('PRAGMA foreign_keys = ON;'); this.db.run('PRAGMA recursive_triggers = OFF;'); }

  run(sql, params = []) { this.db.run(sql, params); this.dirty = true; return this; }
  exec(sql) { this.db.exec(sql); this.dirty = true; }
  lastId() { return this.get('SELECT last_insert_rowid() AS id').id; }
  changes() { return this.db.getRowsModified(); }
  insert(sql, params = []) { this.run(sql, params); return this.lastId(); }

  all(sql, params = []) {
    const st = this.db.prepare(sql);
    try { st.bind(params); const out = []; while (st.step()) out.push(st.getAsObject()); return out; }
    finally { st.free(); }
  }
  get(sql, params = []) { const r = this.all(sql, params); return r.length ? r[0] : undefined; }
  val(sql, params = []) { const r = this.get(sql, params); return r ? Object.values(r)[0] : undefined; }

  /** Run fn inside one transaction (nested calls use savepoints). Persists once on outermost commit. */
  tx(fn) {
    const outer = this.depth === 0;
    const sp = 'sp' + this.depth;
    this.db.run(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.depth++;
    try {
      const res = fn();
      this.depth--;
      this.db.run(outer ? 'COMMIT' : `RELEASE ${sp}`);
      if (outer) { this.dirty = true; this.persist(); if (this.onCommit) this.onCommit(); }
      return res;
    } catch (e) {
      this.depth--;
      try { this.db.run(outer ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch (_) { /* ignore */ }
      throw e;
    }
  }

  exportBytes() { const b = this.db.export(); this._pragmas(); fns(this.db); return Buffer.from(b); } // sql.js export() reopens the connection: re-register SQL functions
  info() { return { schema_version: this.val('SELECT MAX(version) FROM schema_version'), created_at: new Date().toISOString(), app: this.meta.app || 'AdShop', app_version: this.meta.version || '' }; }
  /** Bytes as stored on disk: encrypted with the installation key when one is configured. */
  sealedBytes() { const plain = this.exportBytes(); return this.key ? seal(MAGIC_KEY, this.key, plain, { ...this.info(), size: plain.length, sha256: sha(plain) }) : plain; }

  /** Atomic write: temp file + fsync + rename. */
  persist() {
    if (!this.file || this.depth > 0) return;
    atomicWrite(this.file, this.sealedBytes());
    this.dirty = false;
  }

  /** Copy current DB into dir with timestamp; keep the newest `keep` files with the prefix. */
  backup(dir, { keep = 10, prefix = 'auto', now = new Date() } = {}) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${prefix}-${stamp(now)}.adshop`);
    atomicWrite(file, this.sealedBytes());
    if (keep > 0) {
      const files = fs.readdirSync(dir).filter(f => f.startsWith(prefix + '-') && f.endsWith('.adshop')).sort();
      while (files.length > keep) fs.unlinkSync(path.join(dir, files.shift()));
    }
    return file;
  }
  /** Portable backup encrypted with a user password (restorable on another machine). */
  exportProtected(file, password) {
    if (typeof password !== 'string' || password.length < 8) { const e = new Error('WEAK_PASSWORD'); e.code = 'WEAK_PASSWORD'; throw e; }
    const plain = this.exportBytes();
    atomicWrite(file, sealPassword(plain, password, { ...this.info(), size: plain.length, sha256: sha(plain) }));
    return file;
  }
  /** Decode any supported backup file to plain SQLite bytes. */
  decodeBackup(bytes, { password } = {}) {
    const h = readHead(bytes);
    if (!h) return bytes;
    if (h.kind === 'key') { if (!this.key) { const e = new Error('DB_KEY_MISSING'); e.code = 'DB_KEY_MISSING'; throw e; } return open_(bytes, this.key); }
    if (!password) { const e = new Error('BACKUP_NEEDS_PASSWORD'); e.code = 'BACKUP_NEEDS_PASSWORD'; throw e; }
    try { return openPassword(bytes, password); } catch (_) { const e = new Error('BAD_BACKUP_PASSWORD'); e.code = 'BAD_BACKUP_PASSWORD'; throw e; }
  }
  /** Preview a backup: format, size, schema version, created at, (with access) record counts. */
  inspect(file, { password } = {}) {
    const bytes = fs.readFileSync(file); const h = readHead(bytes); const st = fs.statSync(file);
    const out = { file: path.basename(file), size: st.size, mtime: st.mtime.toISOString(), format: h ? (h.kind === 'key' ? 'encrypted' : 'password') : 'plain', meta: h ? { ...h.meta, salt: undefined } : null, needs_password: !!(h && h.kind === 'password') };
    let plain = null;
    try { plain = this.decodeBackup(bytes, { password }); } catch (e) { out.error = e.code || 'INVALID_BACKUP'; return out; }
    const t = new this.SQL.Database(plain);
    try {
      const q = s => { const r = t.exec(s); return r.length ? r[0].values[0][0] : null; };
      out.schema_version = q('SELECT MAX(version) FROM schema_version');
      out.counts = { entries: q('SELECT COUNT(*) FROM journal_entries'), invoices: q("SELECT COUNT(*) FROM sqlite_master WHERE name='sales_invoices'") ? q('SELECT COUNT(*) FROM sales_invoices') : 0, customers: q("SELECT COUNT(*) FROM sqlite_master WHERE name='customers'") ? q('SELECT COUNT(*) FROM customers') : 0 };
      out.last_entry = q('SELECT MAX(date) FROM journal_entries');
      out.valid = q('PRAGMA quick_check') === 'ok';
    } catch (_) { out.valid = false; } finally { t.close(); }
    return out;
  }

  /** Validate a backup file and replace current DB with it (keeps a safety copy first). */
  restore(srcFile, { safetyDir, password } = {}) {
    const bytes = this.decodeBackup(fs.readFileSync(srcFile), { password });
    const test = new this.SQL.Database(bytes);
    try {
      const ok = test.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('schema_version','journal_entries','settings')");
      if (!ok.length || ok[0].values.length < 3) throw new Error('INVALID_BACKUP');
      const ic = test.exec('PRAGMA integrity_check');
      if (ic[0].values[0][0] !== 'ok') throw new Error('INVALID_BACKUP');
    } finally { test.close(); }
    if (safetyDir) this.backup(safetyDir, { prefix: 'before-restore', keep: 5 });
    this.db.close();
    this.db = new this.SQL.Database(bytes); fns(this.db);
    this._pragmas();
    migrate(this);
    this.persist();
  }

  close() { try { this.db.close(); } catch (_) { /* */ } }
}

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const stamp = now => now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
function atomicWrite(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

module.exports = { Store, loadSQL, atomicWrite, seal, readHead, MAGIC_KEY, MAGIC_PWD };
