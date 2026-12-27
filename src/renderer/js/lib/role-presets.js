// Form presets mirroring src/core/auth.js ROLE_DEFAULTS. UI-only: choosing a
// base role pre-checks its default matrix; enforcement stays in core/auth.js.
export const PERM_MODULES_ALL = ['dashboard', 'calendar', 'tasks', 'customers', 'quotations', 'invoices', 'receipts', 'work_orders', 'suppliers', 'bills', 'payments', 'products', 'warehouses', 'stock', 'cashboxes', 'expenses', 'journals', 'accounts', 'employees', 'advances', 'payroll', 'reports', 'zatca', 'settings', 'users'];
export const PERM_ACTIONS_ALL = ['view', 'create', 'edit', 'post', 'cancel', 'print', 'export'];
const matrix = fn => Object.fromEntries(PERM_MODULES_ALL.map(mod => [mod, Object.fromEntries(PERM_ACTIONS_ALL.map(a => [a, !!fn(mod, a)]))]));
export function rolePreset(role) {
  if (role === 'admin') return matrix(() => true);
  if (role === 'accountant') return matrix(mod => !['users', 'settings', 'zatca'].includes(mod));
  return matrix((mod, a) => {
    if (mod === 'dashboard' || mod === 'calendar' || mod === 'products') return a === 'view';
    if (mod === 'tasks') return ['view', 'create', 'edit', 'print'].includes(a);
    if (mod === 'work_orders' || mod === 'quotations') return !['post', 'export'].includes(a);
    if (['customers', 'invoices', 'receipts'].includes(mod)) return ['view', 'create', 'edit', 'print'].includes(a);
    return false;
  });
}
/** Check/uncheck every p_<module>_<action> box under root from a role preset. */
export function applyRolePreset(root, role) {
  const preset = rolePreset(role);
  root.querySelectorAll('input[type=checkbox][name^="p_"]').forEach(box => {
    const m = /^p_(.+)_(view|create|edit|post|cancel|print|export)$/.exec(box.name);
    if (m) box.checked = !!(preset[m[1]] && preset[m[1]][m[2]]);
  });
}
