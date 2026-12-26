'use strict';
const settingsMod = require('./settings');
const ledger = require('./ledger');

/** Application core: DB + clock + current user + settings cache + audit. No Electron dependency. */
class Core {
  constructor(store, { clock } = {}) {
    this.db = store;
    this.clock = clock || (() => new Date());
    this.user = null;
    this._settings = null;
    this.warnings = [];
    store.tx(() => ledger.ensureSystemAccounts(store));
  }
  now() { return this.clock(); }
  nowISO() { return this.now().toISOString(); }
  today() { const d = this.now(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  userId() { return this.user ? this.user.id : null; }
  settings() { if (!this._settings) this._settings = settingsMod.getAll(this.db); return this._settings; }
  setSetting(k, v) { settingsMod.set(this.db, k, v); this._settings = null; }
  warn(code, params) { this.warnings.push({ code, params }); }
  takeWarnings() { const w = this.warnings; this.warnings = []; return w; }
  audit(action, entity, entity_id, details) {
    this.db.run('INSERT INTO audit_log(ts,user_id,action,entity,entity_id,details) VALUES (?,?,?,?,?,?)',
      [this.nowISO(), this.userId(), action, entity || null, entity_id || null, details ? JSON.stringify(details) : null]);
  }
}
module.exports = { Core };
