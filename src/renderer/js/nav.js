// Navigation model v2: sidebar groups (collapsible, permission-filtered), routes, per-module "new" targets.
// An item is shown only when the user can view its module AND its route resolves to a page (see ROUTES).
export const NAV = [
  { group: null, items: [{ id: 'dashboard', icon: 'home', route: '/dashboard', mod: 'dashboard' }] },
  { group: 'g_sales', icon: 'bag', items: [
    { id: 'quotations', icon: 'quote', route: '/quotations', mod: 'quotations', badge: 'quotations', newRoute: '/quotations/new' },
    { id: 'invoices', icon: 'invoice', route: '/invoices', mod: 'invoices', newRoute: '/invoices/new' },
    { id: 'notes', icon: 'credit-note', route: '/notes', mod: 'invoices', newRoute: '/notes/new' },
    { id: 'customers', icon: 'customer', route: '/customers', mod: 'customers', newRoute: '/customers?new=1' },
    { id: 'receipts', icon: 'receipt-in', route: '/receipts', mod: 'receipts', newRoute: '/receipts/new' }] },
  { group: 'g_ops', icon: 'board', items: [
    { id: 'calendar', icon: 'calendar', route: '/calendar', mod: 'calendar' },
    { id: 'tasks', icon: 'check-circle', route: '/tasks', mod: 'tasks', newRoute: '/tasks?new=1' },
    { id: 'work_orders', icon: 'orders', route: '/work-orders', mod: 'work_orders', badge: 'work_orders', newRoute: '/work-orders/new' }] },
  { group: 'g_purchases', icon: 'cart', items: [
    { id: 'suppliers', icon: 'truck', route: '/suppliers', mod: 'suppliers', newRoute: '/suppliers?new=1' },
    { id: 'bills', icon: 'bill', route: '/bills', mod: 'bills', newRoute: '/bills/new' },
    { id: 'payments', icon: 'receipt-out', route: '/payments', mod: 'payments', newRoute: '/payments/new' }] },
  { group: 'g_inventory', icon: 'database', items: [
    { id: 'products', icon: 'product', route: '/products', mod: 'products', newRoute: '/products?new=1' },
    { id: 'warehouses', icon: 'warehouse', route: '/warehouses', mod: 'warehouses' },
    { id: 'stock', icon: 'stock-move', route: '/stock', mod: 'stock' }] },
  { group: 'g_fin', icon: 'coins', items: [
    { id: 'cashboxes', icon: 'vault', route: '/cashboxes', mod: 'cashboxes', newRoute: '/transfers/new' },
    { id: 'expenses', icon: 'expense', route: '/expenses', mod: 'expenses', newRoute: '/expenses/new' },
    { id: 'journals', icon: 'journal', route: '/journals', mod: 'journals', newRoute: '/journals/new' },
    { id: 'accounts', icon: 'tree', route: '/accounts', mod: 'accounts' },
    { id: 'fiscal', icon: 'calendar-lock', route: '/fiscal', mod: 'accounts' }] },
  { group: 'g_hr', icon: 'shield-user', items: [
    { id: 'employees', icon: 'users', route: '/employees', mod: 'employees', newRoute: '/employees?new=1' },
    { id: 'advances', icon: 'advance', route: '/advances', mod: 'advances', badge: 'advances', newRoute: '/advances/new' },
    { id: 'payroll', icon: 'salary', route: '/payroll', mod: 'payroll', newRoute: '/payroll?new=1' }] },
  { group: null, items: [{ id: 'reports', icon: 'chart', route: '/reports', mod: 'reports' }] },
  { group: null, items: [{ id: 'settings', icon: 'settings', route: '/settings/company', mod: 'settings' }] },
];
// route table: pattern -> page module + nav id. Pages not built yet are simply absent (their nav items hide).
export const ROUTES = [
  [/^\/dashboard$/, 'dashboard', 'dashboard'],
  [/^\/calendar$/, 'calendar', 'calendar'],
  [/^\/tasks$/, 'tasks', 'tasks'],
  [/^\/work-orders$/, 'workorders', 'work_orders'], [/^\/work-orders\/(new|\d+)$/, 'workorder', 'work_orders'],
  [/^\/quotations$/, 'quotations', 'quotations'], [/^\/quotations\/(new|\d+)$/, 'quotation', 'quotations'],
  [/^\/customers$/, 'customers', 'customers'], [/^\/customers\/(\d+)$/, 'customer', 'customers'],
  [/^\/invoices$/, 'invoices', 'invoices'], [/^\/invoices\/(new|\d+)$/, 'invoice', 'invoices'],
  [/^\/notes$/, 'invoices', 'notes'], [/^\/notes\/(new|\d+)$/, 'invoice', 'notes'],
  [/^\/products$/, 'products', 'products'], [/^\/warehouses$/, 'warehouses', 'warehouses'], [/^\/stock$/, 'stock', 'stock'],
  [/^\/journals$/, 'journals', 'journals'], [/^\/journals\/(new|\d+)$/, 'journal', 'journals'], [/^\/accounts$/, 'accounts', 'accounts'], [/^\/fiscal$/, 'fiscal', 'fiscal'],
  [/^\/receipts$/, 'doclist:receipt', 'receipts'], [/^\/receipts\/(new|\d+)$/, 'doc:receipt', 'receipts'],
  [/^\/payments$/, 'doclist:payment', 'payments'], [/^\/payments\/(new|\d+)$/, 'doc:payment', 'payments'],
  [/^\/expenses$/, 'doclist:expense', 'expenses'], [/^\/expenses\/(new|\d+)$/, 'doc:expense', 'expenses'],
  [/^\/advances$/, 'doclist:advance', 'advances'], [/^\/advances\/(new|\d+)$/, 'doc:advance', 'advances'],
  [/^\/transfers\/(new|\d+)$/, 'doc:transfer', 'cashboxes'], [/^\/openings\/(new|\d+)$/, 'doc:opening', 'cashboxes'],
  [/^\/bills$/, 'doclist:bill', 'bills'], [/^\/bills\/(new|\d+)$/, 'doc:bill', 'bills'],
  [/^\/cashboxes$/, 'cashboxes', 'cashboxes'],
  [/^\/suppliers$/, 'suppliers', 'suppliers'], [/^\/suppliers\/(\d+)$/, 'supplier', 'suppliers'],
  [/^\/employees$/, 'employees', 'employees'], [/^\/employees\/(\d+)$/, 'employee', 'employees'],
  [/^\/payroll$/, 'payrolls', 'payroll'], [/^\/payroll\/(\d+)$/, 'payroll', 'payroll'],
  [/^\/reports$/, 'reports', 'reports'], [/^\/reports\/([a-z0-9_]+)$/, 'report', 'reports'],
  [/^\/settings\/([a-z_]+)$/, 'settings', 'settings'],
  [/^\/profile$/, 'profile', 'profile'],
];
export const ALL_ITEMS = NAV.flatMap(g => g.items).filter(i => ROUTES.some(([re]) => re.test(i.route.split('?')[0])));
export const DOC_ROUTE = { receipt: '/receipts', payment: '/payments', expense: '/expenses', advance: '/advances', transfer: '/transfers', opening: '/openings', bill: '/bills', payroll: '/payroll', work_order: '/work-orders', quotation: '/quotations', supplier: '/suppliers', employee: '/employees', invoice: '/invoices', credit: '/notes', debit: '/notes', customer: '/customers', product: '/products', journal: '/journals', task: '/tasks' };
