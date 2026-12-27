'use strict';
/**
 * Client-device sync: this installation connects to the MAIN device (database home)
 * over LAN or internet (Cloudflare Tunnel / reverse proxy URL). All data calls go to
 * the main device; a local mirror database is kept for printing and offline reads.
 * Offline behaviour (owner rule): writes are BLOCKED with a clear message, reads and
 * printing continue from the mirror with a banner — never silent divergence.
 * Config lives in userData/cloud.json: { role: 'off'|'main'|'client', url, port, token, device, seq }
 * The token is stored via the OS keychain wrapper passed in (safeStorage on Windows).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { LOCAL_ONLY, READ } = require('./sync-server');
const { sealJson, open, openJson, sign, newSyncKey, newDeviceKeys } = require('./sync-crypto');

function createSyncClient({ dataDir, secrets, getCore, onMirror }) {
  const file = path.join(dataDir, 'cloud.json');
  let cfg = { role: 'off', url: '', hubUrl: '', port: 47821, token: null, seq: 0, device: '', syncKey: null, devicePub: null, devicePriv: null, pairingSecret: null, pairedDevices: [] };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (_) { /* first run */ }
  if (!cfg.device) cfg.device = 'device-' + crypto.randomBytes(3).toString('hex');
  if (!cfg.devicePub) { const k = newDeviceKeys(); cfg.devicePub = k.pub; cfg.devicePriv = secrets.encrypt(k.priv); }
  const syncKey = () => (cfg.syncKey ? secrets.decrypt(cfg.syncKey) : null);
  const devicePriv = () => secrets.decrypt(cfg.devicePriv);
  let online = null; let lastError = null; let pulling = false;
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 2), { mode: 0o600 }); };
  const token = () => (cfg.token ? secrets.decrypt(cfg.token) : null);
  const base = () => String(cfg.url || '').replace(/\/+$/, '');

  async function http(pathname, { method = 'GET', body, timeout = 15000 } = {}) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(base() + pathname, {
        method, signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'X-Device': cfg.device, ...(token() ? { Authorization: 'Bearer ' + token() } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => null);
      if (!j) throw new Error('BAD_RESPONSE');
      online = true; lastError = null;
      return j;
    } catch (e) { online = false; lastError = e.name === 'AbortError' ? 'TIMEOUT' : (e.cause && e.cause.code) || e.message; throw e; }
    finally { clearTimeout(t); }
  }

  /** Pull numbered changes; if the main DB moved, refresh the local mirror snapshot. */
  async function pullMirror(force = false) {
    if (cfg.role !== 'client' || !token() || pulling) return { ok: false };
    pulling = true;
    try {
      const ch = await http(`/sync/changes?since=${cfg.seq || 0}`);
      if (!ch.ok) return { ok: false, error: ch.error };
      if (!force && ch.seq === cfg.seq) return { ok: true, seq: ch.seq, changed: false };
      const snap = await http('/sync/snapshot', { timeout: 60000 });
      if (!snap.ok) return { ok: false, error: snap.error };
      const tmp = path.join(dataDir, 'mirror-download.db');
      fs.writeFileSync(tmp, Buffer.from(snap.db, 'base64'));
      const core = getCore(); const prevUser = core.user;
      core.db.restore(tmp, { safetyDir: path.join(dataDir, 'backups') });
      fs.unlinkSync(tmp);
      core._settings = null;
      if (prevUser) { const u = core.db.get('SELECT * FROM users WHERE id=?', [prevUser.id]); core.user = u ? require('../core').masters.withPerms(core, u) : null; }
      cfg.seq = snap.seq; save();
      if (onMirror) onMirror(snap.seq);
      return { ok: true, seq: snap.seq, changed: true, changes: ch.changes.length };
    } catch (e) { return { ok: false, error: { code: 'CLOUD_OFFLINE' } }; }
    finally { pulling = false; }
  }


  const hubBase = () => String(cfg.hubUrl || '').replace(/\/+$/, '');
  async function httpJson(url, { method = 'GET', body, headers, timeout = 20000 } = {}) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { method, signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => null); if (!j) throw new Error('BAD_RESPONSE');
      online = true; lastError = null; return j;
    } catch (e) { online = false; lastError = (e.cause && e.cause.code) || e.message; throw e; }
    finally { clearTimeout(t); }
  }
  /** Client: pull encrypted snapshot from hub cache, decrypt into the local mirror. */
  async function pullFromHub(force = false) {
    if (cfg.role !== 'client' || !cfg.hubUrl || !syncKey() || pulling) return { ok: false };
    pulling = true;
    try {
      const st = await httpJson(`${hubBase()}/hub/client/state?since=${cfg.seq || 0}`);
      if (!st.ok || !st.snapshot) return { ok: false, error: { code: 'CLOUD_EMPTY' } };
      if (!force && st.seq === cfg.seq) return { ok: true, seq: st.seq, changed: false, mainSeenAt: st.mainSeenAt };
      const tmp = path.join(dataDir, 'mirror-download.db');
      fs.writeFileSync(tmp, open(syncKey(), st.snapshot));
      const core = getCore(); const prevUser = core.user;
      core.db.restore(tmp, { safetyDir: path.join(dataDir, 'backups') });
      fs.unlinkSync(tmp); core._settings = null;
      if (prevUser) { const u = core.db.get('SELECT * FROM users WHERE id=?', [prevUser.id]); core.user = u ? require('../core').masters.withPerms(core, u) : null; }
      cfg.seq = st.seq; save(); if (onMirror) onMirror(st.seq);
      return { ok: true, seq: st.seq, changed: true, mainSeenAt: st.mainSeenAt };
    } catch (e) { return { ok: false, error: { code: 'CLOUD_OFFLINE' } }; }
    finally { pulling = false; }
  }
  /** Client write via hub queue: encrypted envelope, signed; waits for main to apply. */
  async function callViaHub(method, arg, localCall) {
    const isWrite = !READ.test(method) && !['app.info', 'app.login', 'app.logout'].includes(method);
    if (!isWrite && method !== 'app.login') { const p = await pullFromHub(); const r = await localCall(method, arg); return p.ok ? r : { ...r, offline: true }; }
    const idem = crypto.randomUUID();
    const envelope = { device: cfg.device, idem, baseSeq: cfg.seq || 0,
      cipher: sealJson(syncKey(), { method, arg, token: token() }),
      sig: sign(devicePriv(), `write:${cfg.device}:${idem}:${cfg.seq || 0}`) };
    let queued;
    try { queued = await httpJson(hubBase() + '/hub/client/write', { method: 'POST', body: envelope }); }
    catch (e) { return { ok: false, error: { code: 'CLOUD_OFFLINE', params: {} } }; }
    if (!queued.ok) return { ok: false, error: queued.error || { code: 'CLOUD_OFFLINE', params: {} } };
    const deadline = Date.now() + (cfg.writeWaitMs || 25000);
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 700));
      let r; try { r = await httpJson(`${hubBase()}/hub/client/result?idem=${idem}`); } catch (_) { continue; }
      if (r.ok && r.status === 'done') {
        const res = openJson(syncKey(), r.cipher);
        if (method === 'app.login' && res.ok && res.token) { cfg.token = secrets.encrypt(res.token); save(); await pullFromHub(true); }
        if (method === 'app.logout') { cfg.token = null; save(); }
        if (Number.isInteger(res.seq)) cfg.seq = res.seq;
        save(); if (isWrite && res.ok) pullFromHub();
        const { token: _t, ...clean } = res; return clean;
      }
    }
    // Main device offline: the write stays queued on the hub, applied in order later.
    return { ok: false, error: { code: 'CLOUD_QUEUED', params: { idem } } };
  }

  /** Route one renderer API call to the main device. Local-only methods stay local (mirror). */
  async function call(method, arg, localCall) {
    if (cfg.role !== 'client' || LOCAL_ONLY.test(method) || method.startsWith('cloud.')) return localCall(method, arg);
    if (cfg.hubUrl) return callViaHub(method, arg, localCall);
    const isWrite = !READ.test(method) && !['app.info', 'app.login', 'app.logout'].includes(method);
    try {
      const res = await http('/api', { method: 'POST', body: { method, arg, baseSeq: cfg.seq || 0, idem: isWrite ? crypto.randomUUID() : undefined } });
      if (method === 'app.login' && res.ok && res.token) { cfg.token = secrets.encrypt(res.token); cfg.seq = res.seq || 0; save(); pullMirror(true); }
      if (method === 'app.logout') { cfg.token = null; save(); }
      if (res.ok && Number.isInteger(res.seq) && res.seq !== cfg.seq) { cfg.seq = res.seq; save(); if (isWrite) pullMirror(); }
      if (!res.ok && res.error && res.error.code === 'CONFLICT') pullMirror(true);
      const { token: _t, ...clean } = res;
      return clean;
    } catch (e) {
      // Offline: reads/print fall back to the mirror; writes are blocked, never queued silently.
      if (!isWrite && method !== 'app.login') { const r = await localCall(method, arg); return { ...r, offline: true }; }
      return { ok: false, error: { code: 'CLOUD_OFFLINE', params: {} } };
    }
  }

  return {
    get cfg() { return { role: cfg.role, url: cfg.url, port: cfg.port, device: cfg.device, seq: cfg.seq, hasToken: !!cfg.token }; },
    status: () => ({ role: cfg.role, url: cfg.url, hubUrl: cfg.hubUrl, port: cfg.port, device: cfg.device, devicePub: cfg.devicePub, seq: cfg.seq, online, lastError, hasToken: !!cfg.token, hasSyncKey: !!cfg.syncKey, pairedDevices: cfg.pairedDevices }),
    configure(patch) {
      if (patch.role && ['off', 'main', 'client'].includes(patch.role)) cfg.role = patch.role;
      if (patch.url !== undefined) cfg.url = String(patch.url || '').trim();
      if (patch.hubUrl !== undefined) cfg.hubUrl = String(patch.hubUrl || '').trim();
      if (patch.syncKey) cfg.syncKey = secrets.encrypt(String(patch.syncKey).trim());
      if (patch.pairingSecret) cfg.pairingSecret = secrets.encrypt(String(patch.pairingSecret));
      if (Array.isArray(patch.pairedDevices)) cfg.pairedDevices = patch.pairedDevices.filter(d => d && d.id && d.pub).map(d => ({ id: String(d.id).slice(0,80), pub: String(d.pub), role: 'client' }));
      if (patch.port) cfg.port = Math.min(65535, Math.max(1024, Number(patch.port) || 47821));
      if (patch.device) cfg.device = String(patch.device).slice(0, 80);
      if (patch.writeWaitMs) cfg.writeWaitMs = Number(patch.writeWaitMs);
      save(); return this.status();
    },
    async test(url) {
      const prev = cfg.url; if (url) cfg.url = String(url).trim();
      try { const h = await http('/health', { timeout: 8000 }); return { ok: !!h.ok, ...h }; }
      catch (e) { return { ok: false, error: { code: 'CLOUD_OFFLINE' } }; }
      finally { cfg.url = prev; }
    },
    call, pullMirror, pullFromHub, httpJson,
    mainCfg: () => ({ hubUrl: cfg.hubUrl, device: cfg.device, devicePub: cfg.devicePub, devicePriv: devicePriv(), syncKey: syncKey(), pairingSecret: cfg.pairingSecret ? secrets.decrypt(cfg.pairingSecret) : null, pairedDevices: cfg.pairedDevices }),
    ensureSyncKey() { if (!cfg.syncKey) { cfg.syncKey = secrets.encrypt(newSyncKey()); save(); } return syncKey(); },
  };
}
module.exports = { createSyncClient };
