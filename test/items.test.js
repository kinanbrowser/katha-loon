'use strict';
// 2.1.1 item C: units master, item & expense category trees, opening stock per warehouse from the item form.
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh, salesSetup, bal } = require('./helpers');
const I = C.inventory;

test('units master: 12 built-ins, custom unit usable as base/extra unit and on invoices, unknown unit refused, print label from the master', async () => {
  const core = salesSetup(await fresh());
  assert.equal(I.listUnits(core).filter(u => u.system).length, 12);
  const id = I.saveUnit(core, { name_ar: 'بكرة', name_en: 'Spool', sym_ar: 'بكرة', sym_en: 'spl' });
  const code = core.db.val('SELECT code FROM units WHERE id=?', [id]); assert.equal(code, 'u' + id);
  assert.throws(() => I.saveUnit(core, { name_ar: 'بكرة' }), e => e.code === 'DUPLICATE');
  const p = I.saveProduct(core, { name_ar: 'خيط خياطة', unit: code, sale_price: 1000, cost: 500, units: [{ unit: 'carton', factor: 24000 }] });
  assert.equal(I.getProduct(core, p).unit, code);
  assert.throws(() => I.saveProduct(core, { name_ar: 'x', unit: 'nope' }), e => e.code === 'INVALID_CHOICE');
  const inv = C.docs.create(core, 'invoice', { date: '2026-12-25', customer_id: core.cust, warehouse_id: core.wh1, lines: [{ description: 'خدمة', unit: code, qty: 2000, unit_price: 1000 }] });
  assert.equal(core.db.val('SELECT unit FROM sales_invoice_lines WHERE invoice_id=?', [inv.id]), code);
  assert.deepEqual(I.unitMap(core.db)[code], ['بكرة', 'spl']); assert.deepEqual(I.unitMap(core.db).piece, ['قطعة', 'pc']);
  // deactivated: hidden from pickers, old documents and products keep it
  I.setUnitActive(core, id, false);
  assert.ok(!I.listUnits(core).some(u => u.id === id)); assert.ok(I.listUnits(core, { all: true }).some(u => u.id === id && u.used === 1));
  assert.throws(() => I.setUnitActive(core, core.db.val("SELECT id FROM units WHERE code='piece'"), false), e => e.code === 'IN_USE');
});

test('category trees (items and expenses): parent › child path, cycles and >4 levels refused, parent with active children cannot be deactivated', async () => {
  const core = salesSetup(await fresh());
  const a = I.saveCategory(core, { name_ar: 'خامات', name_en: 'Materials' });
  const b = I.saveCategory(core, { name_ar: 'أكريليك', name_en: 'Acrylic', parent_id: a });
  const c = I.saveCategory(core, { name_ar: 'شفاف', parent_id: b });
  const row = I.listCategories(core).find(r => r.id === c); assert.equal(row.depth, 2); assert.equal(row.path_ar, 'خامات › أكريليك › شفاف');
  assert.throws(() => I.saveCategory(core, { id: a, name_ar: 'خامات', parent_id: c }), e => e.code === 'BAD_PARENT');
  const d = I.saveCategory(core, { name_ar: 'سميك', parent_id: c });
  assert.throws(() => I.saveCategory(core, { name_ar: 'خامس', parent_id: d }), e => e.code === 'TOO_DEEP');
  assert.throws(() => I.setCategoryActive(core, a, false), e => e.code === 'HAS_CHILDREN');
  const ex = C.masters.saveCategory(core, { name_ar: 'مصاريف تشغيل', name_en: 'Operating' });
  const ex2 = C.masters.saveCategory(core, { name_ar: 'كهرباء', name_en: 'Electricity', parent_id: ex });
  const r2 = C.masters.listCategories(core).find(r => r.id === ex2); assert.equal(r2.path_en, 'Operating › Electricity');
  assert.throws(() => C.masters.saveCategory(core, { id: ex, name_ar: 'مصاريف تشغيل', parent_id: ex2 }), e => e.code === 'BAD_PARENT');
  // every expense category keeps its own expense account (posting to a child hits the child's account)
  C.docs.create(core, 'opening', { date: '2026-01-01', target: 'box', target_id: core.box1, amount: 100000, memo: 'float' });
  const e = C.docs.create(core, 'expense', { date: '2026-12-25', category_id: ex2, vendor: 'SEC', net: 10000, with_vat: false, pay_mode: 'box', box_id: core.box1, method: 'cash', memo: 'x' });
  assert.equal(bal(core, core.db.val('SELECT account_id FROM expense_categories WHERE id=?', [ex2])), 10000); assert.ok(e.number);
});

test('opening stock per warehouse from the item form: one posted opening document per warehouse, Dr inventory / Cr opening balance equity, stock by warehouse', async () => {
  const core = salesSetup(await fresh());
  const inv0 = bal(core, C.ledger.systemAccount(core.db, 'inventory')), oe0 = bal(core, C.ledger.systemAccount(core.db, 'opening_equity'));
  const p = I.saveProduct(core, { name_ar: 'لوح فوم 5 مم', unit: 'sheet', sale_price: 6000, cost: 2500, opening_date: '2026-01-01',
    opening: [{ warehouse_id: core.wh1, qty: 10000 }, { warehouse_id: core.wh2, qty: 4000, unit_cost: 2600 }, { warehouse_id: core.wh2 + 99, qty: 0 }] });
  assert.equal(core.db.val("SELECT COUNT(*) FROM stock_docs d JOIN stock_doc_lines l ON l.doc_id=d.id WHERE l.product_id=? AND d.kind='opening' AND d.status='posted'", [p]), 2);
  const sq = w => core.db.val('SELECT COALESCE(SUM(qty),0) FROM stock_moves WHERE product_id=? AND warehouse_id=?', [p, w]);
  assert.equal(sq(core.wh1), 10000); assert.equal(sq(core.wh2), 4000);
  const value = 10 * 2500 + 4 * 2600;
  assert.equal(bal(core, C.ledger.systemAccount(core.db, 'inventory')) - inv0, value);
  assert.equal(bal(core, C.ledger.systemAccount(core.db, 'opening_equity')) - oe0, -value);
  assert.throws(() => I.saveProduct(core, { name_ar: 'مكرر', opening: [{ warehouse_id: core.wh1, qty: 1000 }, { warehouse_id: core.wh1, qty: 1000 }] }), e => e.code === 'DUPLICATE');
  // a service never gets opening stock; editing an item ignores `opening`
  const s = I.saveProduct(core, { name_ar: 'تركيب', type: 'service', opening: [{ warehouse_id: core.wh1, qty: 1000 }] });
  assert.equal(core.db.val('SELECT COUNT(*) FROM stock_moves WHERE product_id=?', [s]), 0);
  I.saveProduct(core, { id: p, name_ar: 'لوح فوم 5 مم', unit: 'sheet', sale_price: 6500, cost: 2500, opening: [{ warehouse_id: core.wh1, qty: 1000 }] });
  assert.equal(sq(core.wh1), 10000);
  const r = C.integrity.integrity(core); assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.name), []);
});
