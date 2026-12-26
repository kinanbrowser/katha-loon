'use strict';
// Accounting documents, sales invoices, ZATCA, payroll, work orders, quotations and attachments.
module.exports = function documents(c) {
  const { C, V, env, core, me, P, any, anyView, DOC_MODULE, docType, docPerm, requirePerm, restrict, restrictDoc, hideCost, kick, payNow } = c;

  function attModule(entity) { const m = { work_order: 'work_orders', quotation: 'quotations', receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'bills', journal: 'journals', invoice: 'invoices', customer: 'customers', product: 'products' }[entity]; return m || c.fail('INVALID_CHOICE', { field: 'entity' }); }

  return {
    // ---- accounting documents (generic, permission by document module)
    'docs.list': { perm: docPerm('view'), fn: x => (x.type === 'invoice' ? C.sales.listInvoices(core(), x.filters || {}) : C.lists.listDocs(core(), x.type, x.filters || {})) },
    'docs.get': { perm: docPerm('view'), fn: x => (x.type === 'payroll' ? { ...C.lists.getDoc(core(), 'payroll', x.id), ...C.payroll.getPayroll(core(), x.id) } : x.type === 'invoice' ? { ...C.sales.getInvoice(core(), x.id), journal: C.lists.journalOf(core(), 'invoice', x.id), audit: C.lists.auditOf(core(), 'invoice', x.id) } : C.lists.getDoc(core(), x.type, x.id)) },
    'docs.peek': { perm: docPerm('view'), fn: x => C.docs.peek(core(), x.type, x.date, x.data || {}) },
    'docs.save': { perm: x => requirePerm(me(), DOC_MODULE[docType(x.type)], x.data && x.data.id ? 'edit' : 'create'), fn: x => { restrict(x.type, V.obj(x.data)); return C.docs.saveDraft(core(), x.type, x.data); } },
    'docs.saveAndPost': { perm: x => { docPerm('create', 'post')(x); if (x.type === 'invoice' && x.pay) { requirePerm(me(), 'receipts', 'create'); requirePerm(me(), 'receipts', 'post'); } }, fn: x => { restrict(x.type, V.obj(x.data)); const r = core().db.tx(() => { const id = C.docs.saveDraft(core(), x.type, x.data); const res = C.docs.post(core(), x.type, id); if (x.type === 'invoice' && x.pay) res.receipt = payNow(res.id, x.pay); return res; }); if (x.type === 'invoice') kick(); return r; } },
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
    'att.remove': { perm: x => { const a = core().db.get('SELECT entity FROM attachments WHERE id=?', [V.id(x.id, 'id')]) || c.fail('NOT_FOUND'); requirePerm(me(), attModule(a.entity), 'edit'); }, fn: x => C.wo.removeAttachment(core(), x.id) },
    'att.open': { perm: x => { const a = core().db.get('SELECT entity FROM attachments WHERE id=?', [V.id(x.id, 'id')]) || c.fail('NOT_FOUND'); requirePerm(me(), attModule(a.entity), 'view'); }, fn: x => env.dialogs.openAttachment(core().db.get('SELECT * FROM attachments WHERE id=?', [V.id(x.id, 'id')])) },
    'qt.list': { perm: P('quotations', 'view'), fn: (x = {}) => C.lists.listDocs(core(), 'quotation', x).map(q => ({ ...q, display_status: C.wo.displayStatus(core(), q) })) },
    'qt.get': { perm: P('quotations', 'view'), fn: x => C.wo.getQuotation(core(), x.id) },
    'qt.save': { perm: x => requirePerm(me(), 'quotations', x && x.id ? 'edit' : 'create'), fn: x => C.wo.saveQuotation(core(), x) },
    'qt.setStatus': { perm: x => requirePerm(me(), 'quotations', x && x.status === 'cancelled' ? 'cancel' : x && x.status === 'accepted' ? 'post' : 'edit'), fn: x => C.wo.setQuotationStatus(core(), x.id, x.status) },
    'qt.convert': { perm: x => { requirePerm(me(), 'quotations', 'edit'); if (!x || x.to !== 'invoice') requirePerm(me(), 'work_orders', 'create'); if (x && x.to !== 'work_order') requirePerm(me(), 'invoices', 'create'); }, fn: x => C.wo.convertQuotation(core(), x.id, x) },
  };
};
