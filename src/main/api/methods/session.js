'use strict';
// Session, app info, preferences, dashboard and global search.
const { publicSettings } = require('../settings');

module.exports = function session(c) {
  const { C, V, env, core, me, P, any, can, fail } = c;
  return {
    'app.info': { pub: true, fn: () => ({ version: env.version, needsSetup: C.masters.needsSetup(core()), settings: publicSettings(core()), dataDir: env.dataDir, user: me() ? C.masters.publicUser(core(), me().id) : null, locked: env.state.locked, platform: process.platform, encrypted: !!core().db.key }) },
    'app.firstRun': { pub: true, fn: x => { C.masters.firstRun(core(), x); return C.masters.publicUser(core(), me().id); } },
    'app.login': { pub: true, fn: x => { V.obj(x); const u = C.masters.login(core(), x.username, x.password); env.state.locked = false; return u; } },
    'app.logout': { pub: true, fn: () => { if (me()) core().db.tx(() => core().audit('logout', 'user', me().id)); core().user = null; env.state.locked = false; return true; } },
    'app.lock': { perm: any, fn: () => { env.state.locked = true; core().db.tx(() => core().audit('lock', 'user', me().id)); return true; } },
    'app.unlock': { pub: true, fn: x => { V.obj(x); C.masters.verifyUnlock(core(), x.password); env.state.locked = false; return true; } },
    'app.prefs': { perm: any, fn: x => { V.obj(x); core().db.tx(() => { if (x.theme) core().setSetting('theme', V.oneOf(x.theme, ['light', 'dark', 'system'], 'theme')); if (x.lang) core().setSetting('lang', V.oneOf(x.lang, ['ar', 'en'], 'lang')); if (x.palette) core().setSetting('palette', V.oneOf(x.palette, ['katha-loon', 'whatsapp', 'claude', 'vercel'], 'palette')); });
      const p = {}; if (x.theme) p.theme = x.theme; if (x.lang) p.lang = x.lang; if (x.palette) p.palette = x.palette; if (Object.keys(p).length) C.masters.savePrefs(core(), p); return publicSettings(core()); } },
    'app.userPrefs': { perm: any, fn: x => C.masters.savePrefs(core(), x) },
    'app.profile': { perm: any, fn: x => C.masters.updateProfile(core(), x) },
    'app.pickAvatar': { perm: any, fn: () => env.dialogs.pickImage(256) },

    // ---- dashboard & search
    'dash.get': { perm: P('dashboard', 'view'), fn: () => { const d = C.dash.dashboard(core()); if (c.hideCost()) delete d.gross_profit; return d; } },
    'search.query': { perm: any, fn: x => {
      const map = { task: 'tasks', work_order: 'work_orders', quotation: 'quotations', receipt: 'receipts', payment: 'payments', expense: 'expenses', supplier: 'suppliers', employee: 'employees', invoice: 'invoices', customer: 'customers', product: 'products' };
      return C.dash.search(core(), V.obj(x).q).filter(r => can(me(), map[r.type], 'view'));
    } },
  };
};
