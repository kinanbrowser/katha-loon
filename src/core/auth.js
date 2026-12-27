'use strict';
const crypto = require('crypto');
const { fail } = require('./errors');

// Modules follow the sidebar groups; actions are the same for every module.
const MODULES = ['dashboard', 'calendar', 'tasks', 'customers', 'quotations', 'invoices', 'receipts', 'work_orders', 'suppliers', 'bills', 'payments',
  'products', 'warehouses', 'stock', 'cashboxes', 'expenses', 'journals', 'accounts', 'employees', 'advances', 'payroll', 'reports', 'zatca', 'settings', 'users'];
const ACTIONS = ['view', 'create', 'edit', 'post', 'cancel', 'print', 'export'];
const SALES = ['customers', 'quotations', 'invoices', 'receipts'];

function matrix(fn) { const m = {}; for (const mod of MODULES) { m[mod] = {}; for (const a of ACTIONS) m[mod][a] = !!fn(mod, a); } return m; }

const ROLE_DEFAULTS = {
  admin: () => matrix(() => true),
  accountant: () => matrix(mod => !['users', 'settings', 'zatca'].includes(mod)),
  staff: () => matrix((mod, a) => {
    if (mod === 'dashboard' || mod === 'calendar') return a === 'view';
    if (mod === 'tasks') return ['view', 'create', 'edit', 'print'].includes(a);
    if (mod === 'work_orders' || mod === 'quotations') return !['post', 'export'].includes(a);
    if (mod === 'customers') return ['view', 'create', 'edit', 'print'].includes(a);
    if (mod === 'invoices') return ['view', 'create', 'edit', 'print'].includes(a);
    if (mod === 'receipts') return ['view', 'create', 'edit', 'print'].includes(a);
    if (mod === 'products') return a === 'view';
    return false;
  }),
};
// v1 → v2 permission names (stored overrides keep working)
const LEGACY = { suppliers: ['bills'] };

function parse(p) { if (!p) return null; try { return typeof p === 'string' ? JSON.parse(p) : p; } catch (_) { return null; } }
/** Effective matrix: role defaults, then custom role, then per-user overrides. Admins always keep full access. */
function effectivePerms(user, role) {
  const base = ROLE_DEFAULTS[user.role] ? ROLE_DEFAULTS[user.role]() : matrix(() => false);
  if (user.role === 'admin') return base;
  const apply = o => { if (!o) return; for (const mod of MODULES) for (const a of ACTIONS) { if (o[mod] && typeof o[mod][a] === 'boolean') base[mod][a] = o[mod][a]; }
    for (const [old, nw] of Object.entries(LEGACY)) if (o[old]) for (const m of nw) for (const a of ACTIONS) if (typeof o[old][a] === 'boolean' && !(o[m] && typeof o[m][a] === 'boolean')) base[m][a] = o[old][a];
    for (const mod of MODULES) if (o[mod] && typeof o[mod].create === 'boolean' && typeof o[mod].edit !== 'boolean') base[mod].edit = o[mod].create; };
  if (role) apply(parse(role.perms));
  apply(parse(user.perms));
  return base;
}
function can(user, mod, action) { if (!user) return false; return !!(user._perms || effectivePerms(user, user._role))[mod]?.[action]; }
function requirePerm(user, mod, action) { if (!can(user, mod, action)) fail('FORBIDDEN', { module: mod, action }); }

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
function hashPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 6) fail('WEAK_PASSWORD');
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, N, r, p, salt, key] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const k = Buffer.from(key, 'base64');
    const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), k.length, { N: +N, r: +r, p: +p });
    return crypto.timingSafeEqual(got, k);
  } catch (_) { return false; }
}

module.exports = { MODULES, ACTIONS, SALES, ROLE_DEFAULTS, effectivePerms, can, requirePerm, hashPassword, verifyPassword };
