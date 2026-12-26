'use strict';
// Customers, products, warehouses, stock and master data (boxes, suppliers, employees, categories).
module.exports = function catalog(c) {
  const { C, V, me, P, any, anyView, requirePerm, core, stripCost, hideCost, allowedBoxes, allowedWh } = c;
  return {
    // ---- customers
    'customers.list': { perm: anyView(['customers', 'receipts', 'payments', 'expenses', 'advances', 'bills', 'invoices', 'quotations', 'reports']), fn: (x = {}) => C.sales.listCustomers(core(), { q: x.q, all: !!x.all }) },
    'customers.get': { perm: P('customers', 'view'), fn: x => C.sales.customerProfile(core(), x.id) },
    'customers.save': { perm: x => requirePerm(me(), 'customers', x && x.id ? 'edit' : 'create'), fn: x => C.sales.saveCustomer(core(), x) },
    'customers.setActive': { perm: P('customers', 'cancel'), fn: x => C.masters.setActive(core(), 'customers', 'customer', x.id, x.active) },
    'customers.open': { perm: P('receipts', 'view'), fn: x => C.sales.openInvoices(core(), V.id(x.customer_id, 'customer_id'), { excludeReceiptId: x.exclude_receipt_id ? V.id(x.exclude_receipt_id, 'id') : 0 }) },

    // ---- products, warehouses, stock
    'products.list': { perm: anyView(['products', 'invoices', 'quotations', 'work_orders', 'stock', 'reports']), fn: (x = {}) => stripCost(C.inventory.listProducts(core(), x)) },
    'products.get': { perm: P('products', 'view'), fn: x => { const p = C.inventory.getProduct(core(), x.id); return hideCost() ? stripCost([p])[0] : p; } },
    'products.save': { perm: x => requirePerm(me(), 'products', x && x.id ? 'edit' : 'create'), fn: x => C.inventory.saveProduct(core(), x) },
    'products.setActive': { perm: P('products', 'cancel'), fn: x => C.masters.setActive(core(), 'products', 'product', x.id, x.active) },
    'products.pickImage': { perm: P('products', 'edit'), fn: () => c.env.dialogs.pickImage(300) },
    'pcat.list': { perm: anyView(['products', 'invoices', 'quotations', 'reports']), fn: () => C.inventory.listCategories(core()) },
    'pcat.save': { perm: P('products', 'create'), fn: x => C.inventory.saveCategory(core(), x) },
    'pcat.listAll': { perm: P('products', 'view'), fn: () => C.inventory.listCategories(core(), { all: true }) },
    'pcat.setActive': { perm: P('products', 'cancel'), fn: x => C.inventory.setCategoryActive(core(), x.id, !!x.active) },
    'units.list': { perm: anyView(['products', 'invoices', 'quotations', 'work_orders', 'settings', 'reports']), fn: (x = {}) => C.inventory.listUnits(core(), { all: !!x.all }) },
    'units.save': { perm: P('settings', 'edit'), fn: x => C.inventory.saveUnit(core(), x) },
    'units.setActive': { perm: P('settings', 'edit'), fn: x => C.inventory.setUnitActive(core(), x.id, !!x.active) },
    'warehouses.list': { perm: anyView(['warehouses', 'products', 'stock', 'invoices', 'quotations', 'reports']), fn: (x = {}) => { const w = allowedWh(); const rows = C.inventory.listWarehouses(core(), x); return w ? rows.filter(r => w.includes(r.id)) : rows; } },
    'warehouses.save': { perm: x => requirePerm(me(), 'warehouses', x && x.id ? 'edit' : 'create'), fn: x => C.inventory.saveWarehouse(core(), x) },
    'warehouses.setActive': { perm: P('warehouses', 'cancel'), fn: x => C.masters.setActive(core(), 'warehouses', 'warehouse', x.id, x.active) },
    'stock.moves': { perm: P('stock', 'view'), fn: (x = {}) => stripCost(C.inventory.listMoves(core(), x)) },
    'stock.card': { perm: P('stock', 'view'), fn: x => C.inventory.stockCard(core(), x) },

    // ---- master data
    'boxes.list': { perm: anyView(['cashboxes', 'receipts', 'payments', 'expenses', 'advances', 'payroll', 'bills', 'reports', 'settings']), fn: (x = {}) => { const b = allowedBoxes(); const rows = C.masters.listBoxes(core(), { all: !!x.all }); return b ? rows.filter(r => b.includes(r.id)) : rows; } },
    'boxes.save': { perm: P('cashboxes', 'create'), fn: x => C.masters.saveBox(core(), x) },
    'boxes.setActive': { perm: P('cashboxes', 'cancel'), fn: x => C.masters.setActive(core(), 'cash_boxes', 'cash_box', x.id, x.active) },
    'suppliers.list': { perm: anyView(['suppliers', 'bills', 'payments', 'expenses', 'cashboxes', 'reports']), fn: (x = {}) => C.masters.listSuppliers(core(), { q: x.q, all: !!x.all }) },
    'suppliers.get': { perm: P('suppliers', 'view'), fn: x => C.lists.supplierProfile(core(), x.id) },
    'suppliers.save': { perm: x => requirePerm(me(), 'suppliers', x && x.id ? 'edit' : 'create'), fn: x => C.masters.saveSupplier(core(), x) },
    'suppliers.setActive': { perm: P('suppliers', 'cancel'), fn: x => C.masters.setActive(core(), 'suppliers', 'supplier', x.id, x.active) },
    'suppliers.open': { perm: P('payments', 'view'), fn: x => C.lists.openBills(core(), V.id(x.supplier_id, 'supplier_id'), x.exclude_payment_id) },
    'employees.list': { perm: anyView(['employees', 'payroll', 'advances', 'work_orders', 'quotations', 'receipts', 'cashboxes', 'reports']), fn: (x = {}) => C.masters.listEmployees(core(), { q: x.q, all: !!x.all }) },
    'employees.get': { perm: P('employees', 'view'), fn: x => C.lists.employeeProfile(core(), x.id) },
    'employees.save': { perm: x => requirePerm(me(), 'employees', x && x.id ? 'edit' : 'create'), fn: x => C.masters.saveEmployee(core(), x) },
    'employees.setActive': { perm: P('employees', 'cancel'), fn: x => C.masters.setActive(core(), 'employees', 'employee', x.id, x.active) },
    'categories.list': { perm: anyView(['expenses', 'payments', 'bills', 'reports', 'settings']), fn: (x = {}) => C.masters.listCategories(core(), { all: !!x.all }) },
    'categories.save': { perm: P('expenses', 'create'), fn: x => C.masters.saveCategory(core(), x) },
    'categories.setActive': { perm: P('expenses', 'cancel'), fn: x => C.masters.setActive(core(), 'expense_categories', 'category', x.id, x.active) },
    'cc.list': { perm: anyView(['accounts', 'journals', 'reports', 'settings', 'receipts', 'payments', 'expenses', 'invoices', 'quotations', 'work_orders']), fn: (x = {}) => C.gl.listCostCenters(core(), x) },
  };
};
