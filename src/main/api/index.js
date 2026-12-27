'use strict';
// IPC API entry: one allow-listed table of methods. Every call is authenticated, permission-checked,
// restricted per user and validated in main. Method tables live in ./methods/*.
const C = require('../../core');
const { AppError, fail } = C.errors;
const { create, DOC_MODULE } = require('./context');
const session = require('./methods/session');
const catalog = require('./methods/catalog');
const documents = require('./methods/documents');
const finance = require('./methods/finance');
const calendar = require('./methods/calendar');

function build(env) {
  const c = create(env);
  const api = { ...session(c), ...catalog(c), ...documents(c), ...finance(c), ...calendar(c) };

  async function call(method, arg) {
    const m = Object.prototype.hasOwnProperty.call(api, method) ? api[method] : null;
    try {
      if (!m) fail('BAD_METHOD');
      if (arg !== undefined && arg !== null && (typeof arg !== 'object' || Array.isArray(arg))) fail('BAD_INPUT');
      if (arg && JSON.stringify(arg).length > 2_000_000) fail('BAD_INPUT');
      const x = arg || {};
      if (!m.pub) {
        if (!c.me()) fail('NOT_LOGGED_IN');
        if (env.state.locked) fail('LOCKED');
        if (m.perm) m.perm(x);
      }
      c.core().takeWarnings();
      const data = await m.fn(x);
      return { ok: true, data, warnings: c.core().takeWarnings() };
    } catch (e) {
      if (e instanceof AppError) return { ok: false, error: { code: e.code, params: e.params } };
      if (e && /^(DB_|BACKUP_|BAD_BACKUP|WEAK_PASSWORD|INVALID_BACKUP)/.test(e.code || e.message)) return { ok: false, error: { code: e.code || e.message, params: {} } };
      console.error('[api]', method, e);
      return { ok: false, error: { code: 'UNKNOWN', params: { message: String(e && e.message || e).slice(0, 200) } } };
    }
  }
  return { call, methods: Object.keys(api), publicSettings: require('./settings').publicSettings };
}

module.exports = { build, DOC_MODULE, REPORTS: require('./methods/finance').REPORTS };
