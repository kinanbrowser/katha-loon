'use strict';
// General ledger, reports, printing/export/import, settings, backup and admin (users, roles, audit).
const { WRITABLE_KEYS, publicSettings, sanitizeSetting } = require('../settings');

const REPORTS = { supplier_statement: 'supplierStatement', supplier_balances: 'supplierBalances', box_movements: 'boxMovements', expenses: 'expensesReport', payroll_sheet: 'payrollSheet', advance_statement: 'advanceStatement', work_orders: 'workOrdersReport', quotations: 'quotationsReport', journal: 'generalJournal', trial_balance: 'trialBalance' };

module.exports = function finance(c) {
  const { C, V, R2, env, core, me, P, any, anyView, requirePerm, allowedBoxes, hideCost, fail } = c;

  function runReport(x) {
    V.obj(x); const name = V.str(x.name, 'name', { req: true, max: 40 });
    const params = { ...V.obj(x.params || {}) };
    if (R2.REG[name]) {
      if (hideCost()) { if (R2.REG[name].cost && ['income_statement', 'stock_valuation', 'stock_balance', 'stock_card', 'stock_movements'].includes(name)) fail('FORBIDDEN', { module: 'reports', action: 'cost' }); params.hide_cost = true; }
      if (name === 'box_movements' && allowedBoxes() && !allowedBoxes().includes(Number(params.box_id))) fail('FORBIDDEN_BOX');
      return R2.run(core(), name, params);
    }
    const fn = REPORTS[V.oneOf(name, Object.keys(REPORTS), 'name')]; return C.reports[fn](core(), params);
  }
  function printModule(x) {
    V.obj(x); const k = x.kind;
    if (c.DOC_MODULE[k]) return c.DOC_MODULE[k];
    if (k === 'quotation') return 'quotations';
    if (k === 'work_order') return 'work_orders';
    if (k === 'report' || REPORTS[k] || R2.REG[k]) return 'reports';
    return fail('BAD_TYPE');
  }
  function importModule(x) { V.obj(x); return { customers: 'customers', suppliers: 'suppliers', products: 'products', accounts: 'accounts', opening: 'journals' }[x.entity] || fail('INVALID_CHOICE', { field: 'entity' }); }

  return {
    // ---- general ledger
    'accounts.tree': { perm: P('accounts', 'view'), fn: (x = {}) => C.gl.tree(core(), { to: x.to ? V.date(x.to, 'to') : null }) },
    'accounts.postable': { perm: anyView(['journals', 'accounts', 'receipts', 'payments', 'expenses']), fn: () => C.gl.postable(core()) },
    'accounts.save': { perm: x => requirePerm(me(), 'accounts', x && x.id ? 'edit' : 'create'), fn: x => C.gl.saveAccount(core(), x) },
    'accounts.setActive': { perm: P('accounts', 'cancel'), fn: x => C.gl.setAccountActive(core(), x.id, x.active) },
    'accounts.delete': { perm: P('accounts', 'cancel'), fn: x => C.gl.deleteAccount(core(), x.id) },
    'cc.save': { perm: P('accounts', 'create'), fn: x => C.gl.saveCostCenter(core(), x) },
    'cc.setActive': { perm: P('accounts', 'cancel'), fn: x => C.masters.setActive(core(), 'cost_centers', 'cost_center', x.id, x.active) },
    'fiscal.list': { perm: P('accounts', 'view'), fn: () => C.gl.listYears(core()) },
    'fiscal.createYear': { perm: P('settings', 'edit'), fn: x => C.gl.createYear(core(), x) },
    'fiscal.lock': { perm: P('settings', 'edit'), fn: x => C.gl.setPeriodLock(core(), x.id, !!x.locked) },
    'fiscal.closeYear': { perm: P('settings', 'edit'), fn: x => C.gl.closeYear(core(), x.id) },
    'opening.wizard': { perm: () => { requirePerm(me(), 'journals', 'create'); requirePerm(me(), 'journals', 'post'); }, fn: x => C.gl.openingWizard(core(), x) },

    // ---- reports
    'reports.catalog': { perm: P('reports', 'view'), fn: () => R2.catalog() },
    'reports.run': { perm: P('reports', 'view'), fn: x => runReport(x) },
    'reports.export': { perm: P('reports', 'export'), fn: async x => { V.obj(x); const spec = runReport(x); const fmt = V.oneOf(x.format, ['xlsx', 'csv'], 'format'); return env.files.saveReport(spec, fmt, x.lang || core().settings().lang); } },

    // ---- printing & export
    'print.run': { perm: x => requirePerm(me(), printModule(x), 'print'), fn: x => env.print.run({ ...x, hideCost: hideCost() }) },
    'print.preview': { perm: x => requirePerm(me(), printModule(x), 'print'), fn: x => env.print.preview({ ...x, hideCost: hideCost() }) },
    'export.list': { perm: x => requirePerm(me(), V.oneOf(V.obj(x).module, C.auth.MODULES, 'module'), 'export'), fn: x => env.files.saveTable(x) },
    'export.full': { perm: P('settings', 'export'), fn: () => env.files.fullExport() },
    'import.pick': { perm: x => requirePerm(me(), importModule(x), 'create'), fn: x => env.files.pickImport(x) },
    'import.preview': { perm: x => requirePerm(me(), importModule(x), 'create'), fn: x => require('../../../core/importer').preview(core(), x) },
    'import.commit': { perm: x => requirePerm(me(), importModule(x), 'create'), fn: x => require('../../../core/importer').commit(core(), x) },

    // ---- settings & admin
    'settings.get': { perm: P('settings', 'view'), fn: () => publicSettings(core()) },
    'settings.save': { perm: P('settings', 'edit'), fn: x => { V.obj(x);
      core().db.tx(() => { for (const [k, v] of Object.entries(x)) { if (!WRITABLE_KEYS.includes(k)) fail('UNKNOWN_SETTING'); core().setSetting(k, sanitizeSetting(core(), k, v)); } core().audit('settings', 'settings', null, Object.keys(x)); });
      if (env.onSettings) env.onSettings(); return publicSettings(core()); } },
    'settings.pickLogo': { perm: P('settings', 'edit'), fn: () => env.dialogs.pickImage(100 * 1024) },
    'backup.list': { perm: P('settings', 'view'), fn: () => env.backups.list() },
    'backup.inspect': { perm: P('settings', 'view'), fn: x => env.backups.inspect(V.obj(x)) },
    'backup.now': { perm: P('settings', 'edit'), fn: () => env.backups.now() },
    'backup.exportProtected': { perm: P('settings', 'export'), fn: x => env.backups.exportProtected(V.obj(x).password) },
    'backup.restore': { perm: P('settings', 'edit'), fn: x => env.backups.restore(V.obj(x)) },
    'backup.openFolder': { perm: P('settings', 'view'), fn: () => env.backups.openFolder() },
    'integrity.run': { perm: P('reports', 'view'), fn: () => C.integrity.integrity(core()) },
    'users.list': { perm: P('users', 'view'), fn: () => C.masters.listUsers(core()).map(u => ({ ...u, permissions: C.auth.effectivePerms(u, u.role_id ? core().db.get('SELECT * FROM roles WHERE id=?', [u.role_id]) : null) })) },
    'users.save': { perm: x => requirePerm(me(), 'users', x && x.id ? 'edit' : 'create'), fn: x => C.masters.saveUser(core(), x) },
    'users.setActive': { perm: P('users', 'cancel'), fn: x => C.masters.setUserActive(core(), x.id, x.active) },
    'users.unlock': { perm: P('users', 'edit'), fn: x => C.masters.unlockUser(core(), x.id) },
    'roles.list': { perm: P('users', 'view'), fn: () => C.masters.listRoles(core()) },
    'roles.save': { perm: P('users', 'edit'), fn: x => C.masters.saveRole(core(), x) },
    'roles.delete': { perm: P('users', 'cancel'), fn: x => C.masters.deleteRole(core(), x.id) },
    'audit.list': { perm: P('users', 'view'), fn: (x = {}) => C.lists.auditList(core(), x) },
  };
};

module.exports.REPORTS = REPORTS;
