'use strict';
// IPC API: one allow-listed table of methods. Every call is authenticated, permission-checked, restricted per user and validated in main.
const C = require('../core');
const { AppError, fail } = C.errors;
const { V } = require('../core/validate');
const { requirePerm, can } = C.auth;
const R2 = require('../core/reports2');

const DOC_MODULE = { receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'bills', transfer: 'cashboxes', opening: 'cashboxes', advance: 'advances', payroll: 'payroll', invoice: 'invoices', stock: 'stock', journal: 'journals' };
const docType = x => V.oneOf(x, Object.keys(DOC_MODULE), 'type');
// v1 report names (kept for compatibility) → v1 functions
const REPORTS = { supplier_statement: 'supplierStatement', supplier_balances: 'supplierBalances', box_movements: 'boxMovements', expenses: 'expensesReport', payroll_sheet: 'payrollSheet', advance_statement: 'advanceStatement', work_orders: 'workOrdersReport', quotations: 'quotationsReport', journal: 'generalJournal', trial_balance: 'trialBalance' };
const REPORT_MODULE = { customers: 'reports', vat: 'reports' };

function publicSettings(core) {
  const s = core.settings();
  const keys = ['company', 'theme', 'lang', 'vat_rate', 'prefixes', 'number_pad', 'allow_negative_box', 'allow_negative_stock', 'default_box_id', 'quotation_validity_days', 'quotation_terms_ar', 'quotation_terms_en', 'invoice_terms_ar', 'invoice_terms_en', 'default_due_days', 'cost_centers_enabled', 'auto_lock_minutes', 'print', 'setup_done', 'zatca', 'dashboard', 'security'];
  return Object.fromEntries(keys.map(k => [k, s[k]]));
}

function build(env) {
  // env: { core, state:{locked}, version, dataDir, dialogs, backups, print, zatcaKick, files }
  const core = () => env.core;
  const me = () => core().user;
  const P = (mod, act) => () => requirePerm(me(), mod, act);
  const any = () => {};
  const docPerm = (act, extra) => x => { requirePerm(me(), DOC_MODULE[docType(x.type)], act); if (extra) requirePerm(me(), DOC_MODULE[x.type], extra); };
  // per-user restrictions: cash boxes & warehouses
  const allowedBoxes = () => (me() && me().role !== 'admin' && me().boxes ? JSON.parse(me().boxes) : null);
  const allowedWh = () => (me() && me().role !== 'admin' && me().warehouses ? JSON.parse(me().warehouses) : null);
  function restrict(type, data) {
    const b = allowedBoxes(); const w = allowedWh(); if (!data) return;
    for (const k of ['box_id', 'from_box_id', 'to_box_id']) if (b && data[k] && !b.includes(Number(data[k]))) fail('FORBIDDEN_BOX', { field: k });
    for (const k of ['warehouse_id', 'to_warehouse_id']) if (w && data[k] && !w.includes(Number(data[k]))) fail('FORBIDDEN_WAREHOUSE', { field: k });
    if (type === 'opening' && b && data.target === 'box' && !b.includes(Number(data.target_id))) fail('FORBIDDEN_BOX', { field: 'target_id' });
  }
  const restrictDoc = (type, id) => { const t = C.docs.TYPES[type]; const d = core().db.get(`SELECT * FROM ${t.table} WHERE id=?`, [V.id(id, 'id')]); restrict(type, d); };
  const hideCost = () => !!(me() && me().role !== 'admin' && me().hide_cost);
  const stripCost = rows => (hideCost() ? rows.map(r => { const o = { ...r }; for (const k of ['cost', 'avg_cost', 'stock_value', 'cogs']) delete o[k]; return o; }) : rows);
  const kick = () => { if (env.zatcaKick) setTimeout(env.zatcaKick, 50); };

  const api = {
    // ---- session / app
    'app.info': { pub: true, fn: () => ({ version: env.version, needsSetup: C.masters.needsSetup(core()), settings: publicSettings(core()), dataDir: env.dataDir, user: me() ? C.masters.publicUser(core(), me().id) : null, locked: env.state.locked, platform: process.platform, encrypted: !!core().db.key }) },
    'app.firstRun': { pub: true, fn: x => { C.masters.firstRun(core(), x); return C.masters.publicUser(core(), me().id); } },
    'app.login': { pub: true, fn: x => { V.obj(x); const u = C.masters.login(core(), x.username, x.password); env.state.locked = false; return u; } },
    'app.logout': { pub: true, fn: () => { if (me()) core().db.tx(() => core().audit('logout', 'user', me().id)); core().user = null; env.state.locked = false; return true; } },
    'app.lock': { perm: any, fn: () => { env.state.locked = true; core().db.tx(() => core().audit('lock', 'user', me().id)); return true; } },
    'app.unlock': { pub: true, fn: x => { V.obj(x); if (!me()) fail('NOT_LOGGED_IN'); if (!C.auth.verifyPassword(String(x.password || ''), core().db.val('SELECT pass_hash FROM users WHERE id=?', [me().id]))) { core().db.tx(() => core().audit('unlock_failed', 'user', me().id)); fail('BAD_LOGIN'); } env.state.locked = false; return true; } },
    'app.prefs': { perm: any, fn: x => { V.obj(x); core().db.tx(() => { if (x.theme) core().setSetting('theme', V.oneOf(x.theme, ['light', 'dark', 'system'], 'theme')); if (x.lang) core().setSetting('lang', V.oneOf(x.lang, ['ar', 'en'], 'lang')); });
      const p = {}; if (x.theme) p.theme = x.theme; if (x.lang) p.lang = x.lang; if (Object.keys(p).length) C.masters.savePrefs(core(), p); return publicSettings(core()); } },
    'app.userPrefs': { perm: any, fn: x => C.masters.savePrefs(core(), x) },
    'app.profile': { perm: any, fn: x => C.masters.updateProfile(core(), x) },
    'app.pickAvatar': { perm: any, fn: () => env.dialogs.pickImage(256) },

    // ---- dashboard & search
    'dash.get': { perm: P('dashboard', 'view'), fn: () => { const d = C.dash.dashboard(core()); if (hideCost()) delete d.gross_profit; return d; } },
    'search.query': { perm: any, fn: x => {
      const map = { work_order: 'work_orders', quotation: 'quotations', receipt: 'receipts', payment: 'payments', expense: 'expenses', supplier: 'suppliers', employee: 'employees', invoice: 'invoices', customer: 'customers', product: 'products' };
      return C.dash.search(core(), V.obj(x).q).filter(r => can(me(), map[r.type], 'view'));
    } },

    // ---- customers
    'customers.list': { perm: any, fn: (x = {}) => C.sales.listCustomers(core(), { q: x.q, all: !!x.all }) },
    'customers.get': { perm: P('customers', 'view'), fn: x => C.sales.customerProfile(core(), x.id) },
    'customers.save': { perm: x => requirePerm(me(), 'customers', x && x.id ? 'edit' : 'create'), fn: x => C.sales.saveCustomer(core(), x) },
    'customers.setActive': { perm: P('customers', 'cancel'), fn: x => C.masters.setActive(core(), 'customers', 'customer', x.id, x.active) },
    'customers.open': { perm: P('receipts', 'view'), fn: x => C.sales.openInvoices(core(), V.id(x.customer_id, 'customer_id'), { excludeReceiptId: x.exclude_receipt_id ? V.id(x.exclude_receipt_id, 'id') : 0 }) },

    // ---- products, warehouses, stock
    'products.list': { perm: any, fn: (x = {}) => stripCost(C.inventory.listProducts(core(), x)) },
    'products.get': { perm: P('products', 'view'), fn: x => { const p = C.inventory.getProduct(core(), x.id); return hideCost() ? stripCost([p])[0] : p; } },
    'products.save': { perm: x => requirePerm(me(), 'products', x && x.id ? 'edit' : 'create'), fn: x => C.inventory.saveProduct(core(), x) },
    'products.setActive': { perm: P('products', 'cancel'), fn: x => C.masters.setActive(core(), 'products', 'product', x.id, x.active) },
    'products.pickImage': { perm: P('products', 'edit'), fn: () => env.dialogs.pickImage(300) },
    'pcat.list': { perm: any, fn: () => C.inventory.listCategories(core()) },
    'pcat.save': { perm: P('products', 'create'), fn: x => C.inventory.saveCategory(core(), x) },
    'pcat.listAll': { perm: P('products', 'view'), fn: () => C.inventory.listCategories(core(), { all: true }) },
    'pcat.setActive': { perm: P('products', 'cancel'), fn: x => C.inventory.setCategoryActive(core(), x.id, !!x.active) },
    'units.list': { perm: any, fn: (x = {}) => C.inventory.listUnits(core(), { all: !!x.all }) },
    'units.save': { perm: P('settings', 'edit'), fn: x => C.inventory.saveUnit(core(), x) },
    'units.setActive': { perm: P('settings', 'edit'), fn: x => C.inventory.setUnitActive(core(), x.id, !!x.active) },
    'warehouses.list': { perm: any, fn: (x = {}) => { const w = allowedWh(); const rows = C.inventory.listWarehouses(core(), x); return w ? rows.filter(r => w.includes(r.id)) : rows; } },
    'warehouses.save': { perm: x => requirePerm(me(), 'warehouses', x && x.id ? 'edit' : 'create'), fn: x => C.inventory.saveWarehouse(core(), x) },
    'warehouses.setActive': { perm: P('warehouses', 'cancel'), fn: x => C.masters.setActive(core(), 'warehouses', 'warehouse', x.id, x.active) },
    'stock.moves': { perm: P('stock', 'view'), fn: (x = {}) => stripCost(C.inventory.listMoves(core(), x)) },
    'stock.card': { perm: P('stock', 'view'), fn: x => C.inventory.stockCard(core(), x) },

    // ---- master data (v1)
    'boxes.list': { perm: any, fn: (x = {}) => { const b = allowedBoxes(); const rows = C.masters.listBoxes(core(), { all: !!x.all }); return b ? rows.filter(r => b.includes(r.id)) : rows; } },
    'boxes.save': { perm: P('cashboxes', 'create'), fn: x => C.masters.saveBox(core(), x) },
    'boxes.setActive': { perm: P('cashboxes', 'cancel'), fn: x => C.masters.setActive(core(), 'cash_boxes', 'cash_box', x.id, x.active) },
    'suppliers.list': { perm: any, fn: (x = {}) => C.masters.listSuppliers(core(), { q: x.q, all: !!x.all }) },
    'suppliers.get': { perm: P('suppliers', 'view'), fn: x => C.lists.supplierProfile(core(), x.id) },
    'suppliers.save': { perm: x => requirePerm(me(), 'suppliers', x && x.id ? 'edit' : 'create'), fn: x => C.masters.saveSupplier(core(), x) },
    'suppliers.setActive': { perm: P('suppliers', 'cancel'), fn: x => C.masters.setActive(core(), 'suppliers', 'supplier', x.id, x.active) },
    'suppliers.open': { perm: P('payments', 'view'), fn: x => C.lists.openBills(core(), V.id(x.supplier_id, 'supplier_id'), x.exclude_payment_id) },
    'employees.list': { perm: any, fn: (x = {}) => C.masters.listEmployees(core(), { q: x.q, all: !!x.all }) },
    'employees.get': { perm: P('employees', 'view'), fn: x => C.lists.employeeProfile(core(), x.id) },
    'employees.save': { perm: x => requirePerm(me(), 'employees', x && x.id ? 'edit' : 'create'), fn: x => C.masters.saveEmployee(core(), x) },
    'employees.setActive': { perm: P('employees', 'cancel'), fn: x => C.masters.setActive(core(), 'employees', 'employee', x.id, x.active) },
    'categories.list': { perm: any, fn: (x = {}) => C.masters.listCategories(core(), { all: !!x.all }) },
    'categories.save': { perm: P('expenses', 'create'), fn: x => C.masters.saveCategory(core(), x) },
    'categories.setActive': { perm: P('expenses', 'cancel'), fn: x => C.masters.setActive(core(), 'expense_categories', 'category', x.id, x.active) },

    // ---- accounting documents (generic, permission by document module)
    'docs.list': { perm: docPerm('view'), fn: x => (x.type === 'invoice' ? C.sales.listInvoices(core(), x.filters || {}) : C.lists.listDocs(core(), x.type, x.filters || {})) },
    'docs.get': { perm: docPerm('view'), fn: x => (x.type === 'payroll' ? { ...C.lists.getDoc(core(), 'payroll', x.id), ...C.payroll.getPayroll(core(), x.id) } : x.type === 'invoice' ? { ...C.sales.getInvoice(core(), x.id), journal: C.lists.journalOf(core(), 'invoice', x.id), audit: C.lists.auditOf(core(), 'invoice', x.id) } : C.lists.getDoc(core(), x.type, x.id)) },
    'docs.peek': { perm: docPerm('view'), fn: x => C.docs.peek(core(), x.type, x.date, x.data || {}) },
    'docs.save': { perm: x => requirePerm(me(), DOC_MODULE[docType(x.type)], x.data && x.data.id ? 'edit' : 'create'), fn: x => { restrict(x.type, V.obj(x.data)); return C.docs.saveDraft(core(), x.type, x.data); } },
    'docs.saveAndPost': { perm: docPerm('create', 'post'), fn: x => { restrict(x.type, V.obj(x.data)); const r = core().db.tx(() => { const id = C.docs.saveDraft(core(), x.type, x.data); const res = C.docs.post(core(), x.type, id); if (x.type === 'invoice' && x.pay) res.receipt = payNow(res.id, x.pay); return res; }); if (x.type === 'invoice') kick(); return r; } },
    'docs.post': { perm: docPerm('post'), fn: x => { restrictDoc(x.type, x.id); const r = C.docs.post(core(), x.type, x.id); if (x.type === 'invoice') kick(); return r; } },
    'docs.delete': { perm: docPerm('edit'), fn: x => { restrictDoc(x.type, x.id); return C.docs.deleteDraft(core(), x.type, x.id); } },
    'docs.cancel': { perm: docPerm('cancel'), fn: x => { restrictDoc(x.type, x.id); return C.docs.cancel(core(), x.type, x.id, x.reason); } },
    'docs.reissue': { perm: docPerm('cancel', 'create'), fn: x => { restrictDoc(x.type, x.id); return C.docs.reissue(core(), x.type, x.id, x.reason); } },
    'invoices.creditFull': { perm: () => { requirePerm(me(), 'invoices', 'create'); requirePerm(me(), 'invoices', 'post'); }, fn: x => { const r = C.sales.creditFull(core(), x.id, x); kick(); return r; } },
    'invoices.pay': { perm: () => { requirePerm(me(), 'receipts', 'create'); requirePerm(me(), 'receipts', 'post'); }, fn: x => core().db.tx(() => payNow(V.id(x.id, 'id'), x)) },

    // ---- ZATCA
    'zatca.status': { perm: P('zatca', 'view'), fn: () => C.zatca.status(core()) },
    'zatca.settings': { perm: P('zatca', 'edit'), fn: x => C.zatca.setSettings(core(), x) },
    'zatca.onboard': { perm: P('zatca', 'edit'), fn: x => C.zatca.onboard(core(), { ...x, version: env.version }) },
    'zatca.compliance': { perm: P('zatca', 'edit'), fn: () => C.zatca.complianceChecks(core()) },
    'zatca.production': { perm: P('zatca', 'edit'), fn: () => C.zatca.production(core()) },
    'zatca.renew': { perm: P('zatca', 'edit'), fn: x => C.zatca.renew(core(), x) },
    'zatca.process': { perm: P('invoices', 'post'), fn: (x = {}) => C.zatca.processQueue(core(), { ids: x.ids ? V.arr(x.ids, 'ids', { max: 200 }).map(i => V.id(i, 'ids')) : undefined }) },
    'zatca.doc': { perm: P('invoices', 'view'), fn: x => C.zatca.docInfo(core(), x.invoice_id) },
    'zatca.exportXml': { perm: P('invoices', 'export'), fn: x => { const d = C.zatca.docInfo(core(), x.invoice_id); return env.files.saveText(`${d.uuid}.xml`, d.cleared_xml || d.xml, [{ name: 'XML', extensions: ['xml'] }]); } },

    // ---- payroll
    'payroll.generate': { perm: P('payroll', 'create'), fn: x => C.payroll.generate(core(), x) },
    'payroll.updateLine': { perm: P('payroll', 'edit'), fn: x => C.payroll.updateLine(core(), x) },
    'payroll.unpaid': { perm: P('payments', 'view'), fn: (x = {}) => C.payroll.unpaidLines(core(), { employee_id: x.employee_id ? V.id(x.employee_id, 'employee_id') : null }) },
    'advances.open': { perm: P('advances', 'view'), fn: x => C.payroll.openAdvances(core().db, V.id(x.employee_id, 'employee_id'), '9999-12') },

    // ---- work orders & quotations
    'wo.list': { perm: P('work_orders', 'view'), fn: (x = {}) => C.lists.listDocs(core(), 'work_order', x) },
    'wo.get': { perm: P('work_orders', 'view'), fn: x => C.wo.getWorkOrder(core(), x.id) },
    'wo.save': { perm: x => requirePerm(me(), 'work_orders', x && x.id ? 'edit' : 'create'), fn: x => C.wo.saveWorkOrder(core(), x) },
    'wo.setStatus': { perm: x => requirePerm(me(), 'work_orders', x && x.status === 'cancelled' ? 'cancel' : 'edit'), fn: x => C.wo.setWorkOrderStatus(core(), x.id, x.status, x.note) },
    'wo.move': { perm: x => requirePerm(me(), 'work_orders', x && x.status === 'cancelled' ? 'cancel' : 'edit'), fn: x => C.wo.moveOnBoard(core(), x) },
    'wo.task': { perm: P('work_orders', 'edit'), fn: x => C.wo.toggleTask(core(), x.id, !!x.done) },
    'wo.toInvoice': { perm: () => { requirePerm(me(), 'work_orders', 'view'); requirePerm(me(), 'invoices', 'create'); }, fn: x => C.wo.invoiceFromWorkOrder(core(), x.id, x) },
    'att.list': { perm: x => requirePerm(me(), attModule(x.entity), 'view'), fn: x => core().db.all('SELECT id, filename, mime, size, created_at FROM attachments WHERE entity=? AND entity_id=? ORDER BY id', [x.entity, V.id(x.id, 'id')]) },
    'att.add': { perm: x => requirePerm(me(), attModule(x.entity), 'edit'), fn: async x => { const f = await env.dialogs.pickAttachment(); if (!f) return null; return C.wo.addAttachment(core(), x.entity, x.id, f); } },
    'att.remove': { perm: x => { const a = core().db.get('SELECT entity FROM attachments WHERE id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND'); requirePerm(me(), attModule(a.entity), 'edit'); }, fn: x => C.wo.removeAttachment(core(), x.id) },
    'att.open': { perm: x => { const a = core().db.get('SELECT entity FROM attachments WHERE id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND'); requirePerm(me(), attModule(a.entity), 'view'); }, fn: x => env.dialogs.openAttachment(core().db.get('SELECT * FROM attachments WHERE id=?', [V.id(x.id, 'id')])) },
    'qt.list': { perm: P('quotations', 'view'), fn: (x = {}) => C.lists.listDocs(core(), 'quotation', x).map(q => ({ ...q, display_status: C.wo.displayStatus(core(), q) })) },
    'qt.get': { perm: P('quotations', 'view'), fn: x => C.wo.getQuotation(core(), x.id) },
    'qt.save': { perm: x => requirePerm(me(), 'quotations', x && x.id ? 'edit' : 'create'), fn: x => C.wo.saveQuotation(core(), x) },
    'qt.setStatus': { perm: x => requirePerm(me(), 'quotations', x && x.status === 'cancelled' ? 'cancel' : x && x.status === 'accepted' ? 'post' : 'edit'), fn: x => C.wo.setQuotationStatus(core(), x.id, x.status) },
    'qt.convert': { perm: x => { requirePerm(me(), 'quotations', 'edit'); if (!x || x.to !== 'invoice') requirePerm(me(), 'work_orders', 'create'); if (x && x.to !== 'work_order') requirePerm(me(), 'invoices', 'create'); }, fn: x => C.wo.convertQuotation(core(), x.id, x) },

    // ---- general ledger
    'accounts.tree': { perm: P('accounts', 'view'), fn: (x = {}) => C.gl.tree(core(), { to: x.to ? V.date(x.to, 'to') : null }) },
    'accounts.postable': { perm: any, fn: () => C.gl.postable(core()) },
    'accounts.save': { perm: x => requirePerm(me(), 'accounts', x && x.id ? 'edit' : 'create'), fn: x => C.gl.saveAccount(core(), x) },
    'accounts.setActive': { perm: P('accounts', 'cancel'), fn: x => C.gl.setAccountActive(core(), x.id, x.active) },
    'accounts.delete': { perm: P('accounts', 'cancel'), fn: x => C.gl.deleteAccount(core(), x.id) },
    'cc.list': { perm: any, fn: (x = {}) => C.gl.listCostCenters(core(), x) },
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
    'import.preview': { perm: x => requirePerm(me(), importModule(x), 'create'), fn: x => require('../core/importer').preview(core(), x) },
    'import.commit': { perm: x => requirePerm(me(), importModule(x), 'create'), fn: x => require('../core/importer').commit(core(), x) },

    // ---- settings & admin
    'settings.get': { perm: P('settings', 'view'), fn: () => publicSettings(core()) },
    'settings.save': { perm: P('settings', 'edit'), fn: x => { V.obj(x); const allowed = ['company', 'theme', 'lang', 'vat_rate', 'prefixes', 'number_pad', 'allow_negative_box', 'allow_negative_stock', 'default_box_id', 'quotation_validity_days', 'quotation_terms_ar', 'quotation_terms_en', 'invoice_terms_ar', 'invoice_terms_en', 'default_due_days', 'cost_centers_enabled', 'auto_lock_minutes', 'print', 'dashboard', 'security'];
      core().db.tx(() => { for (const [k, v] of Object.entries(x)) { if (!allowed.includes(k)) fail('UNKNOWN_SETTING'); core().setSetting(k, sanitizeSetting(core(), k, v)); } core().audit('settings', 'settings', null, Object.keys(x)); });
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

  function payNow(invoiceId, pay) {
    V.obj(pay); const inv = C.sales.getInvoice(core(), invoiceId);
    if (inv.kind === 'credit') fail('BAD_TYPE');
    const amount = pay.amount ? V.money(pay.amount, 'amount') : inv.remaining;
    if (amount <= 0) fail('ALREADY_PAID');
    restrict('receipt', { box_id: pay.box_id });
    return C.docs.create(core(), 'receipt', { date: pay.date || inv.date, box_id: pay.box_id, amount, method: pay.method || 'cash', source: 'customer', customer_id: inv.customer_id, received_from: inv.buyer_name, memo: inv.number, bank_ref: pay.bank_ref, allocations: [{ invoice_id: inv.id, amount }] });
  }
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
  function attModule(entity) { const m = { work_order: 'work_orders', quotation: 'quotations', receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'bills', journal: 'journals', invoice: 'invoices', customer: 'customers', product: 'products' }[entity]; return m || fail('INVALID_CHOICE', { field: 'entity' }); }
  function printModule(x) {
    V.obj(x); const k = x.kind;
    if (DOC_MODULE[k]) return DOC_MODULE[k];
    if (k === 'quotation') return 'quotations';
    if (k === 'work_order') return 'work_orders';
    if (k === 'report' || REPORTS[k] || R2.REG[k]) return 'reports';
    return fail('BAD_TYPE');
  }
  function importModule(x) { V.obj(x); return { customers: 'customers', suppliers: 'suppliers', products: 'products', accounts: 'accounts', opening: 'journals' }[x.entity] || fail('INVALID_CHOICE', { field: 'entity' }); }

  async function call(method, arg) {
    const m = Object.prototype.hasOwnProperty.call(api, method) ? api[method] : null;
    try {
      if (!m) fail('BAD_METHOD');
      if (arg !== undefined && arg !== null && (typeof arg !== 'object' || Array.isArray(arg))) fail('BAD_INPUT');
      if (arg && JSON.stringify(arg).length > 2_000_000) fail('BAD_INPUT');
      const x = arg || {};
      if (!m.pub) {
        if (!me()) fail('NOT_LOGGED_IN');
        if (env.state.locked) fail('LOCKED');
        if (m.perm) m.perm(x);
      }
      core().takeWarnings();
      const data = await m.fn(x);
      return { ok: true, data, warnings: core().takeWarnings() };
    } catch (e) {
      if (e instanceof AppError) return { ok: false, error: { code: e.code, params: e.params } };
      if (e && /^(DB_|BACKUP_|BAD_BACKUP|WEAK_PASSWORD|INVALID_BACKUP)/.test(e.code || e.message)) return { ok: false, error: { code: e.code || e.message, params: {} } };
      console.error('[api]', method, e);
      return { ok: false, error: { code: 'UNKNOWN', params: { message: String(e && e.message || e).slice(0, 200) } } };
    }
  }
  return { call, methods: Object.keys(api), publicSettings };
}

function sanitizeSetting(core, k, v) {
  const S = (x, f, o) => V.str(x, f, o);
  switch (k) {
    case 'company': { V.obj(v); const o = {}; for (const f of ['name_ar', 'name_en', 'tagline_ar', 'tagline_en', 'cr', 'vat_no', 'address_ar', 'address_en', 'phone', 'email', 'street', 'building_no', 'additional_no', 'district', 'city', 'postal_code', 'website']) o[f] = S(v[f], f, { max: 300 });
      if (!o.name_ar) fail('REQUIRED', { field: 'name_ar' });
      if (o.vat_no && !/^3\d{13}3$/.test(o.vat_no)) fail('BAD_VAT_NO', { field: 'vat_no' });
      if (o.cr && !/^\d{10}$/.test(o.cr)) fail('BAD_CR_NO', { field: 'cr' });
      if (o.building_no && !/^\d{4}$/.test(o.building_no)) fail('BAD_BUILDING_NO', { field: 'building_no' });
      if (o.postal_code && !/^\d{5}$/.test(o.postal_code)) fail('BAD_POSTAL_CODE', { field: 'postal_code' });
      if (o.additional_no && !/^\d{4}$/.test(o.additional_no)) fail('BAD_ADDITIONAL_NO', { field: 'additional_no' });
      o.logo = v.logo ? S(v.logo, 'logo', { max: 700000 }) : ''; if (o.logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.logo)) fail('BAD_IMAGE');
      o.stamp = v.stamp ? S(v.stamp, 'stamp', { max: 500000 }) : ''; if (o.stamp && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.stamp)) fail('BAD_IMAGE'); return o; }
    case 'theme': return V.oneOf(v, ['light', 'dark', 'system'], 'theme');
    case 'lang': return V.oneOf(v, ['ar', 'en'], 'lang');
    case 'vat_rate': return V.int(v, 'vat_rate', { min: 0, max: 10000 });
    case 'prefixes': { V.obj(v); const o = {}; for (const key of Object.keys(core.settings().prefixes)) { o[key] = S(v[key] || core.settings().prefixes[key], 'prefix_' + key, { req: true, max: 8 }).toUpperCase(); if (!/^[A-Z0-9]{1,8}$/.test(o[key])) fail('INVALID_CHOICE', { field: 'prefix_' + key }); } return o; }
    case 'number_pad': return V.int(v, 'number_pad', { min: 3, max: 8 });
    case 'allow_negative_box': case 'allow_negative_stock': case 'cost_centers_enabled': return !!v;
    case 'default_box_id': return V.id(v, 'default_box_id', { req: false });
    case 'quotation_validity_days': return V.int(v, 'quotation_validity_days', { min: 1, max: 365 });
    case 'default_due_days': return V.int(v, 'default_due_days', { min: 0, max: 365 });
    case 'quotation_terms_ar': case 'quotation_terms_en': case 'invoice_terms_ar': case 'invoice_terms_en': return V.text(v, k);
    case 'auto_lock_minutes': return V.int(v, 'auto_lock_minutes', { min: 0, max: 240 });
    case 'dashboard': { V.obj(v); const s = JSON.stringify(v); if (s.length > 10000) fail('TOO_LONG'); return v; }
    case 'security': { V.obj(v); return { max_attempts: V.int(v.max_attempts ?? 5, 'max_attempts', { min: 0, max: 20 }), lockout_minutes: V.int(v.lockout_minutes ?? 15, 'lockout_minutes', { min: 1, max: 1440 }), encrypt_db: v.encrypt_db !== false, backup_keep: V.int(v.backup_keep ?? 15, 'backup_keep', { min: 3, max: 100 }), backup_every_hours: V.int(v.backup_every_hours ?? 6, 'backup_every_hours', { min: 1, max: 168 }) }; }
    case 'print': { V.obj(v); const m = V.obj(v.margins || {}); const b = (f, d = true) => (v[f] === undefined ? d : !!v[f]); return {
      paper: V.oneOf(v.paper, ['A4', 'A5'], 'paper', 'A4'), voucher_paper: V.oneOf(v.voucher_paper, ['A4', 'A5'], 'voucher_paper', 'A5'),
      margins: { top: V.int(m.top, 'm_top', { min: 5, max: 40 }), right: V.int(m.right, 'm_side', { min: 5, max: 40 }), bottom: V.int(m.bottom, 'm_bottom', { min: 5, max: 40 }), left: V.int(m.left, 'm_side', { min: 5, max: 40 }) },
      show_logo: b('show_logo'), header_text: S(v.header_text, 'header_text', { max: 200 }), footer_text: S(v.footer_text, 'footer_text', { max: 200 }),
      signatures_ar: S(v.signatures_ar, 'signatures', { max: 200 }), signatures_en: S(v.signatures_en, 'signatures', { max: 200 }),
      logo_position: V.oneOf(v.logo_position, ['start', 'center', 'end'], 'logo_position', 'start'), qr_position: V.oneOf(v.qr_position, ['top', 'bottom'], 'qr_position', 'top'),
      show_bank: b('show_bank'), show_terms: b('show_terms'), show_signatures: b('show_signatures'), show_stamp: b('show_stamp'), show_hijri: b('show_hijri'), show_seller_address: b('show_seller_address'), show_buyer_address: b('show_buyer_address'), bilingual: b('bilingual'),
      thermal_width: V.oneOf(Number(v.thermal_width || 80), [58, 80], 'thermal_width', 80), accent: /^#[0-9a-fA-F]{6}$/.test(v.accent || '') ? v.accent : '#11100D',
      bank_name: S(v.bank_name, 'bank_name', { max: 80 }), bank_iban: S(v.bank_iban, 'bank_iban', { max: 34 }).replace(/\s+/g, '').toUpperCase(), bank_account_name: S(v.bank_account_name, 'bank_account_name', { max: 120 }) }; }
    default: return fail('UNKNOWN_SETTING');
  }
}

module.exports = { build, DOC_MODULE, REPORTS };
