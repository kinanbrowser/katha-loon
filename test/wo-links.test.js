'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh, salesSetup } = require('./helpers');
const item = [{ description: 'لوحة', unit: 'piece', qty: 1000, unit_price: 100000 }];

test('work order links to existing quotation and invoice, conflicts rejected, unlink clears both sides', async () => {
  const core = salesSetup(await fresh());
  const q = C.wo.saveQuotation(core, { date: '2026-12-01', customer_id: core.cust, title: 'لوحة', items: item });
  const inv = C.docs.saveDraft(core, 'invoice', { date: '2026-12-02', customer_id: core.cust, inv_type: 'simplified', lines: item });
  const wo = C.wo.saveWorkOrder(core, { date: '2026-12-03', customer_id: core.cust, title: 'لوحة', items: item, quotation_id: q, invoice_id: inv });
  const w = C.wo.getWorkOrder(core, wo);
  assert.equal(w.quotation_id, q); assert.equal(w.invoice_id, inv);
  assert.equal(C.wo.getQuotation(core, q).work_order_id, wo);
  assert.equal(C.wo.getQuotation(core, q).invoice_id, inv);
  assert.equal(C.sales.getInvoice(core, inv).work_order_id, wo);
  assert.equal(C.sales.getInvoice(core, inv).quotation_id, q);
  // duplicate link to another work order rejected
  assert.throws(() => C.wo.saveWorkOrder(core, { date: '2026-12-04', customer_id: core.cust, title: 'x', items: item, quotation_id: q }), e => e.code === 'LINK_TAKEN');
  assert.throws(() => C.wo.saveWorkOrder(core, { date: '2026-12-04', customer_id: core.cust, title: 'x', items: item, invoice_id: inv }), e => e.code === 'LINK_TAKEN');
  // customer mismatch rejected
  const cust2 = C.sales.saveCustomer(core, { name: 'عميل آخر' });
  const q2 = C.wo.saveQuotation(core, { date: '2026-12-01', customer_id: cust2, title: 'y', items: item });
  assert.throws(() => C.wo.saveWorkOrder(core, { id: wo, date: '2026-12-03', customer_id: core.cust, title: 'لوحة', items: item, quotation_id: q2, invoice_id: inv }), e => e.code === 'LINK_CUSTOMER_MISMATCH');
  // unlink both
  C.wo.saveWorkOrder(core, { id: wo, date: '2026-12-03', customer_id: core.cust, title: 'لوحة', items: item, quotation_id: null, invoice_id: null });
  assert.equal(C.wo.getWorkOrder(core, wo).quotation_id, null);
  assert.equal(C.wo.getQuotation(core, q).work_order_id, null);
  assert.equal(C.sales.getInvoice(core, inv).work_order_id, null);
  // omitted links keep current (relink then plain save)
  C.wo.saveWorkOrder(core, { id: wo, date: '2026-12-03', customer_id: core.cust, title: 'لوحة', items: item, quotation_id: q });
  C.wo.saveWorkOrder(core, { id: wo, date: '2026-12-03', customer_id: core.cust, title: 'لوحة 2', items: item });
  assert.equal(C.wo.getWorkOrder(core, wo).quotation_id, q);
});
