'use strict';
/**
 * Main-device sync agent: the main device is the database source of truth.
 * It pushes the encrypted snapshot + change log to the cloud hub, pulls queued
 * client write envelopes, applies them in order through the same API table
 * (permissions/accounting enforced here), and posts encrypted results back.
 * If the main device is offline, writes stay queued on the hub — nothing is
 * applied anywhere else, so there is never divergence to reconcile.
 */
const { seal, sealJson, openJson, sign } = require('./sync-crypto');

function createMainAgent({ core, syncServer, cfg, httpJson }) {
  const hub = () => String(cfg.hubUrl || '').replace(/\/+$/, '');
  const post = (p, body, headers) => httpJson(hub() + p, { method: 'POST', body, headers });
  const get = p => httpJson(hub() + p, { method: 'GET' });
  let busy = false; let lastPushSeq = -1; let lastError = null; let lastSyncAt = null;

  async function pushState(force = false) {
    const seq = syncServer.seq();
    if (!force && seq === lastPushSeq) return { ok: true, skipped: true };
    const sessions = core.db.all("SELECT token_hash, user_id, expires_at FROM _sync_sessions WHERE expires_at > datetime('now')");
    const devices = [{ id: cfg.device, pub: cfg.devicePub, role: 'main' }, ...(cfg.pairedDevices || [])];
    const body = {
      device: cfg.device, seq,
      snapshot: seal(cfg.syncKey, core.db.exportBytes()),
      changes: sealJson(cfg.syncKey, syncServer.changes(0).changes),
      sessions, devices,
      sig: sign(cfg.devicePriv, `push:${cfg.device}:${seq}`),
    };
    const r = await post('/hub/main/push', body, cfg.pairingSecret ? { 'x-pairing-secret': cfg.pairingSecret } : undefined);
    if (r.ok) { lastPushSeq = seq; lastSyncAt = new Date().toISOString(); }
    return r;
  }

  async function applyQueue() {
    const sig = sign(cfg.devicePriv, `queue:${cfg.device}`);
    const q = await get(`/hub/main/queue?device=${encodeURIComponent(cfg.device)}&sig=${encodeURIComponent(sig)}`);
    if (!q.ok || !q.queue.length) return { ok: q.ok, applied: 0 };
    const results = [];
    for (const env of q.queue) { // strict order: numbering/conflicts decided here, once
      let res;
      try {
        const { method, arg, token } = openJson(cfg.syncKey, env.cipher);
        res = await syncServer.handleCall({ method, arg, idem: env.idem, baseSeq: env.baseSeq, token, device: env.device });
      } catch (e) { res = { ok: false, error: { code: 'BAD_ENVELOPE', params: {} } }; }
      results.push({ idem: env.idem, cipher: sealJson(cfg.syncKey, res) });
    }
    const sig2 = sign(cfg.devicePriv, `results:${cfg.device}:${results.map(r => r.idem).join(',')}`);
    const r = await post('/hub/main/results', { device: cfg.device, results, sig: sig2 });
    if (r.ok) await pushState(true);
    return { ok: r.ok, applied: results.length };
  }

  async function tick() {
    if (busy || !cfg.hubUrl || !cfg.syncKey) return;
    busy = true;
    try { await pushState(); await applyQueue(); lastError = null; }
    catch (e) { lastError = (e.cause && e.cause.code) || e.message; }
    finally { busy = false; }
  }
  return { tick, pushState, applyQueue, status: () => ({ lastPushSeq, lastSyncAt, lastError }) };
}
module.exports = { createMainAgent };
