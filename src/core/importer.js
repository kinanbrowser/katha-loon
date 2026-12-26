'use strict';
// Spreadsheet import with column mapping and a validation preview (dry run inside a rolled-back transaction).
const { V } = require('./validate');
const { fail, AppError } = require('./errors');
const { parseMoney, parseQty } = require('./money');

// field: [type, required]
const ENTITIES = {
  customers: { name: ['text', true], name_en: ['text'], kind: ['text'], vat_no: ['text'], cr_no: ['text'], building_no: ['text'], street: ['text'], district: ['text'], city: ['text'], postal_code: ['text'], additional_no: ['text'], country: ['text'], phone: ['text'], email: ['text'], contact: ['text'], credit_limit: ['money'], payment_terms: ['int'], notes: ['text'] },
  suppliers: { name: ['text', true], vat_no: ['text'], cr_no: ['text'], phone: ['text'], email: ['text'], address: ['text'], contact: ['text'], notes: ['text'] },
  products: { name_ar: ['text', true], name_en: ['text'], sku: ['text'], barcode: ['text'], type: ['text'], unit: ['text'], category: ['text'], sale_price: ['money'], cost: ['money'], vat_cat: ['text'], exempt_code: ['text'], min_stock: ['qty'], notes: ['text'] },
  accounts: { parent_code: ['text', true], name_ar: ['text', true], name_en: ['text'], is_group: ['bool'], notes: ['text'] },
  opening: { kind: ['text', true], code: ['text', true], debit: ['money'], credit: ['money'] },
};
// header guesses (Arabic & English) for automatic mapping
const GUESS = {
  name: ['name', 'الاسم', 'اسم العميل', 'اسم المورد', 'customer', 'supplier'], name_en: ['name_en', 'english name', 'الاسم بالإنجليزية'], name_ar: ['name_ar', 'name', 'الاسم', 'اسم الصنف', 'product'],
  vat_no: ['vat', 'vat_no', 'vat number', 'الرقم الضريبي'], cr_no: ['cr', 'cr_no', 'السجل التجاري'], building_no: ['building', 'building_no', 'رقم المبنى'], street: ['street', 'الشارع'], district: ['district', 'الحي'],
  city: ['city', 'المدينة'], postal_code: ['postal', 'postal_code', 'zip', 'الرمز البريدي'], additional_no: ['additional', 'additional_no', 'الرقم الإضافي'], phone: ['phone', 'mobile', 'الجوال', 'الهاتف'],
  email: ['email', 'البريد'], credit_limit: ['credit_limit', 'حد الائتمان'], sku: ['sku', 'code', 'الرمز', 'كود'], barcode: ['barcode', 'الباركود'], sale_price: ['price', 'sale_price', 'سعر البيع'], cost: ['cost', 'التكلفة'],
  unit: ['unit', 'الوحدة'], category: ['category', 'التصنيف'], min_stock: ['min', 'min_stock', 'الحد الأدنى'], parent_code: ['parent', 'parent_code', 'الحساب الأب'], code: ['code', 'الرمز', 'رقم الحساب'], debit: ['debit', 'مدين'], credit: ['credit', 'دائن'], kind: ['kind', 'type', 'النوع'],
};
function guessMapping(entity, headers) {
  const f = ENTITIES[entity] || fail('INVALID_CHOICE', { field: 'entity' }); const map = {};
  for (const field of Object.keys(f)) {
    const keys = (GUESS[field] || [field]).map(k => k.toLowerCase());
    const i = headers.findIndex(h => { const x = String(h || '').trim().toLowerCase(); return keys.includes(x) || x === field; });
    if (i >= 0 && !Object.values(map).includes(i)) map[field] = i;
  }
  return map;
}
function coerce(type, v) {
  if (v === undefined || v === null || v === '') return null;
  if (type === 'money') { const m = typeof v === 'number' ? Math.round(v * 100) : parseMoney(String(v)); if (m === null) throw new AppError('INVALID_AMOUNT'); return m; }
  if (type === 'qty') { const q = typeof v === 'number' ? Math.round(v * 1000) : parseQty(String(v)); if (q === null) throw new AppError('INVALID_NUMBER'); return q; }
  if (type === 'int') { const n = Number(v); if (!Number.isInteger(n)) throw new AppError('INVALID_NUMBER'); return n; }
  if (type === 'bool') return ['1', 'true', 'yes', 'نعم', 'y', 'group', 'مجموعة'].includes(String(v).trim().toLowerCase());
  return String(v).trim();
}
function rowObject(entity, mapping, row) {
  const f = ENTITIES[entity]; const o = {};
  for (const [field, [type, req]] of Object.entries(f)) {
    const idx = mapping[field]; const raw = idx === undefined || idx === null || idx === '' ? null : row[Number(idx)];
    try { o[field] = coerce(type, raw); } catch (e) { throw new AppError(e.code, { field }); }
    if (req && (o[field] === null || o[field] === '')) throw new AppError('REQUIRED', { field });
  }
  return o;
}
function apply(core, entity, o, ctx) {
  const C = require('./index');
  const clean = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
  if (entity === 'customers') return C.sales.saveCustomer(core, clean);
  if (entity === 'suppliers') return C.masters.saveSupplier(core, clean);
  if (entity === 'products') {
    if (clean.category) { const c = core.db.get('SELECT id FROM product_categories WHERE name_ar=? OR name_en=?', [clean.category, clean.category]); clean.category_id = c ? c.id : C.inventory.saveCategory(core, { name_ar: clean.category }); delete clean.category; }
    if (clean.type) clean.type = /خدم|serv/i.test(clean.type) ? 'service' : 'product';
    if (clean.vat_cat) clean.vat_cat = clean.vat_cat.toUpperCase().slice(0, 1);
    const ex = clean.sku ? core.db.get('SELECT id FROM products WHERE sku=? COLLATE NOCASE', [clean.sku]) : null; if (ex) clean.id = ex.id;
    return C.inventory.saveProduct(core, clean);
  }
  if (entity === 'accounts') {
    const parent = core.db.get('SELECT id FROM accounts WHERE code=?', [clean.parent_code]) || fail('NOT_FOUND', { field: 'parent_code' });
    return C.gl.saveAccount(core, { parent_id: parent.id, name_ar: clean.name_ar, name_en: clean.name_en, is_group: clean.is_group, notes: clean.notes });
  }
  if (entity === 'opening') {
    const amt = (clean.debit || 0) - (clean.credit || 0);
    const k = String(clean.kind).toLowerCase();
    if (/account|حساب/.test(k)) { const a = core.db.get('SELECT id FROM accounts WHERE code=? AND is_group=0', [clean.code]) || fail('NOT_FOUND', { field: 'code' }); ctx.accounts.push({ account_id: a.id, debit: clean.debit || 0, credit: clean.credit || 0 }); }
    else if (/cust|عميل/.test(k)) { const c = core.db.get('SELECT id FROM customers WHERE code=? OR name=?', [clean.code, clean.code]) || fail('NOT_FOUND', { field: 'code' }); ctx.customers.push({ customer_id: c.id, amount: amt }); }
    else if (/supp|مورد/.test(k)) { const s = core.db.get('SELECT id FROM suppliers WHERE code=? OR name=?', [clean.code, clean.code]) || fail('NOT_FOUND', { field: 'code' }); ctx.suppliers.push({ supplier_id: s.id, amount: -amt }); }
    else if (/box|صندوق|خزن|bank|بنك/.test(k)) { const b = core.db.get('SELECT id FROM cash_boxes WHERE name=?', [clean.code]) || fail('NOT_FOUND', { field: 'code' }); ctx.boxes.push({ box_id: b.id, amount: amt }); }
    else fail('INVALID_CHOICE', { field: 'kind' });
    return null;
  }
  return fail('INVALID_CHOICE');
}
/** x: { entity, rows: [[...]], header_row: true, mapping: {field: colIndex}, date (opening) } */
function run(core, x, commit) {
  V.obj(x); const entity = V.oneOf(x.entity, Object.keys(ENTITIES), 'entity');
  const all = V.arr(x.rows, 'rows', { max: 20000 });
  const headers = x.header_row === false ? [] : (all[0] || []).map(String);
  const data = x.header_row === false ? all : all.slice(1);
  const mapping = x.mapping && Object.keys(x.mapping).length ? x.mapping : guessMapping(entity, headers);
  const results = []; const ctx = { accounts: [], customers: [], suppliers: [], boxes: [] };
  const SENTINEL = new Error('DRY_RUN');
  const db = core.db;
  try {
    db.tx(() => {
      data.forEach((row, i) => {
        try { db.tx(() => { const o = rowObject(entity, mapping, row); const id = apply(core, entity, o, ctx); results.push({ row: i + 2, ok: true, id, data: o }); }); }
        catch (e) { results.push({ row: i + 2, ok: false, error: { code: e.code || 'UNKNOWN', params: e.params || { message: String(e.message || e) } } }); }
      });
      if (entity === 'opening' && results.every(r => r.ok) && data.length) {
        try { require('./gl').openingWizard(core, { date: V.date(x.date, 'date'), ...ctx }); } catch (e) { results.push({ row: 0, ok: false, error: { code: e.code || 'UNKNOWN', params: e.params || {} } }); }
      }
      const bad = results.filter(r => !r.ok).length;
      if (!commit || (bad && !x.skip_invalid) || (entity === 'opening' && bad)) throw SENTINEL;
      core.audit('import', entity, null, { rows: data.length, ok: results.filter(r => r.ok).length, skipped: bad });
    });
  } catch (e) { if (e !== SENTINEL) throw e; if (commit) return { committed: false, mapping, headers, fields: ENTITIES[entity], results: results.slice(0, 500), ok: results.filter(r => r.ok).length, errors: results.filter(r => !r.ok).length }; }
  return { committed: !!commit, mapping, headers, fields: ENTITIES[entity], results: results.slice(0, 500), ok: results.filter(r => r.ok).length, errors: results.filter(r => !r.ok).length, total: data.length };
}
const preview = (core, x) => run(core, x, false);
const commit = (core, x) => run(core, x, true);
module.exports = { ENTITIES, guessMapping, preview, commit };
