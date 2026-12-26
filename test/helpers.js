'use strict';
const os = require('os'); const fs = require('fs'); const path = require('path');
const C = require('../src/core');

async function fresh({ file = null, date = '2026-12-25T09:00:00' } = {}) {
  const store = await C.db.Store.open(file);
  let now = new Date(date);
  const core = new C.Core(store, { clock: () => now });
  core.setNow = d => { now = new Date(d); };
  C.masters.firstRun(core, { username: 'admin', name: 'سامي', password: 'secret123', company: { name_ar: 'مطبعة الرؤية', name_en: 'Al Ruya Press', vat_no: '310245678900003', cr: '1010123456', street: 'طريق الملك فهد', building_no: '2322', additional_no: '7788', district: 'العليا', city: 'الرياض', postal_code: '12211' }, box_name: 'الخزنة الرئيسية' });
  core.box1 = core.settings().default_box_id;
  core.box2 = C.masters.saveBox(core, { name: 'البنك الأهلي', kind: 'bank' });
  core.cat = C.masters.listCategories(core)[0].id;
  core.sup = C.masters.saveSupplier(core, { name: 'مصنع الخليج للأكريليك', vat_no: '300987654300003' });
  core.emp = C.masters.saveEmployee(core, { name: 'محمد عبدالله', basic: 500000, allowances: 100000 });
  return core;
}
/** v2 sales fixtures: customer (full national address), warehouse x2, products (stock + service), opening stock. */
function salesSetup(core) {
  const S = C.sales, I = C.inventory;
  core.cust = S.saveCustomer(core, { name: 'شركة الأفق التجارية', vat_no: '399999999800003', cr_no: '1010987654', building_no: '4521', street: 'شارع التحلية', district: 'السليمانية', city: 'الرياض', postal_code: '12245', additional_no: '1234', credit_limit: 5000000, payment_terms: 30 });
  core.wh1 = I.saveWarehouse(core, { name: 'المستودع الرئيسي' });
  core.wh2 = I.saveWarehouse(core, { name: 'مستودع الورشة' });
  core.pAcr = I.saveProduct(core, { name_ar: 'لوح أكريليك 3مم', name_en: 'Acrylic sheet 3mm', unit: 'sheet', sale_price: 18000, cost: 9000, min_stock: 5000 });
  core.pInk = I.saveProduct(core, { name_ar: 'حبر طباعة', unit: 'liter', sale_price: 12000, cost: 6000, units: [{ unit: 'carton', factor: 4000 }] });
  core.pDesign = I.saveProduct(core, { name_ar: 'تصميم هوية بصرية', type: 'service', unit: 'piece', sale_price: 150000 });
  C.docs.create(core, 'stock', { date: '2026-01-01', kind: 'opening', warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 100000, unit_cost: 9000 }, { product_id: core.pInk, qty: 20000, unit_cost: 6000 }] });
  return core;
}
function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-')); }
const bal = (core, accId) => C.ledger.balance(core.db, accId);
const boxAcc = (core, id) => core.db.val('SELECT account_id FROM cash_boxes WHERE id=?', [id]);
module.exports = { C, fresh, salesSetup, tmpdir, bal, boxAcc };
