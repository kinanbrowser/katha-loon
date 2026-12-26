'use strict';
// Inventory: products & services, units, categories, warehouses, append-only stock moves with weighted average cost,
// stock documents (opening stock, adjustments, transfers between warehouses).
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const { divRound } = require('./money');

const UNITS = ['piece', 'm2', 'meter', 'set', 'sheet', 'hour', 'box', 'roll', 'pack', 'kg', 'liter', 'carton'];
const VAT_CATS = ['S', 'Z', 'E', 'O'];
// ZATCA VAT exemption / zero-rating reason codes (BR-KSA-CL-04)
const EXEMPT_CODES = {
  'VATEX-SA-29': ['الخدمات المالية', 'Financial services mentioned in Article 29 of the VAT Regulations'],
  'VATEX-SA-29-7': ['عقد تأمين على الحياة', 'Life insurance services mentioned in Article 29 of the VAT Regulations'],
  'VATEX-SA-30': ['التوريدات العقارية المعفاة', 'Real estate transactions mentioned in Article 30 of the VAT Regulations'],
  'VATEX-SA-32': ['صادرات السلع من المملكة', 'Export of goods'],
  'VATEX-SA-33': ['صادرات الخدمات من المملكة', 'Export of services'],
  'VATEX-SA-34-1': ['النقل الدولي للسلع', 'The international transport of Goods'],
  'VATEX-SA-34-2': ['النقل الدولي للركاب', 'International transport of passengers'],
  'VATEX-SA-34-3': ['الخدمات المرتبطة بالنقل الدولي للركاب', 'Services directly connected and incidental to a Supply of international passenger transport'],
  'VATEX-SA-34-4': ['توريد وسائل النقل المؤهلة', 'Supply of a qualifying means of transport'],
  'VATEX-SA-34-5': ['الخدمات المتعلقة بالسلع أو الركاب المنقولين', 'Any services relating to Goods or passenger transportation, as defined in article twenty five of these Regulations'],
  'VATEX-SA-35': ['الأدوية والمعدات الطبية', 'Medicines and medical equipment'],
  'VATEX-SA-36': ['المعادن المؤهلة', 'Qualifying metals'],
  'VATEX-SA-EDU': ['الخدمات التعليمية الخاصة للمواطن', 'Private education to citizen'],
  'VATEX-SA-HEA': ['الخدمات الصحية الخاصة للمواطن', 'Private healthcare to citizen'],
  'VATEX-SA-MLTRY': ['توريد السلع العسكرية المؤهلة', 'Supply of qualified military goods'],
  'VATEX-SA-OOS': ['خارج نطاق الضريبة', 'Out of scope of VAT'],
};
const CAT_CODES = { Z: ['VATEX-SA-32', 'VATEX-SA-33', 'VATEX-SA-34-1', 'VATEX-SA-34-2', 'VATEX-SA-34-3', 'VATEX-SA-34-4', 'VATEX-SA-34-5', 'VATEX-SA-35', 'VATEX-SA-36', 'VATEX-SA-EDU', 'VATEX-SA-HEA', 'VATEX-SA-MLTRY'], E: ['VATEX-SA-29', 'VATEX-SA-29-7', 'VATEX-SA-30'], O: ['VATEX-SA-OOS'] };
const catRate = (cat, std) => (cat === 'S' ? std : 0);

function product(db, id) { const p = db.get('SELECT * FROM products WHERE id=?', [id]); if (!p) fail('NOT_FOUND', { field: 'product_id' }); return p; }
function warehouse(db, id) { const w = db.get('SELECT * FROM warehouses WHERE id=?', [id]); if (!w) fail('NOT_FOUND', { field: 'warehouse_id' }); if (!w.active) fail('INACTIVE', { field: 'warehouse_id' }); return w; }
/** base-unit thousandths per one `unit` of the product (1000 for the base unit). */
function unitFactor(db, p, unit) {
  if (!unit || unit === p.unit) return 1000;
  const u = db.get('SELECT factor FROM product_units WHERE product_id=? AND unit=?', [p.id, unit]);
  if (!u) fail('BAD_UNIT', { field: 'unit' });
  return u.factor;
}
const baseQty = (qty, factor) => divRound(qty * factor, 1000);

function checkExempt(cat, code) {
  if (cat === 'S') return null;
  if (!code) fail('EXEMPT_REASON_REQUIRED', { field: 'exempt_code' });
  if (!CAT_CODES[cat].includes(code)) fail('INVALID_CHOICE', { field: 'exempt_code' });
  return code;
}

// ---------- units master (2.1.1) ----------
/** A unit code that exists in the units master (inactive units stay valid on old documents and products). */
function unitCode(db, v, field = 'unit', def) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const c = V.str(v, field, { req: true, max: 20 });
  if (!db.get('SELECT id FROM units WHERE code=?', [c])) fail('INVALID_CHOICE', { field });
  return c;
}
const listUnits = (core, { all = false } = {}) => core.db.all(`SELECT u.*, (SELECT COUNT(*) FROM products WHERE unit=u.code) + (SELECT COUNT(*) FROM product_units WHERE unit=u.code) AS used FROM units u ${all ? '' : 'WHERE active=1'} ORDER BY system DESC, id`);
/** code → [label ar, label en] for print (symbol when set, else the name) */
const unitMap = db => Object.fromEntries(db.all('SELECT * FROM units').map(u => [u.code, [u.sym_ar || u.name_ar, u.sym_en || u.name_en]]));
function saveUnit(core, x) {
  V.obj(x); const db = core.db;
  const d = { name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 40 }), name_en: V.str(x.name_en, 'name_en', { max: 40 }), sym_ar: V.str(x.sym_ar, 'sym_ar', { max: 12 }), sym_en: V.str(x.sym_en, 'sym_en', { max: 12 }) };
  d.name_en = d.name_en || d.name_ar;
  return db.tx(() => {
    const dup = db.get('SELECT id FROM units WHERE (name_ar=? OR name_en=? COLLATE NOCASE) AND id<>?', [d.name_ar, d.name_en, x.id || 0]); if (dup) fail('DUPLICATE', { field: 'name_ar' });
    if (x.id) { const id = V.id(x.id, 'id'); db.get('SELECT id FROM units WHERE id=?', [id]) || fail('NOT_FOUND'); db.run('UPDATE units SET name_ar=?, name_en=?, sym_ar=?, sym_en=? WHERE id=?', [d.name_ar, d.name_en, d.sym_ar, d.sym_en, id]); core.audit('update', 'unit', id, d); return id; }
    const id = db.insert('INSERT INTO units(code,name_ar,name_en,sym_ar,sym_en) VALUES (?,?,?,?,?)', ['tmp-' + Date.now(), d.name_ar, d.name_en, d.sym_ar, d.sym_en]);
    db.run('UPDATE units SET code=? WHERE id=?', ['u' + id, id]); core.audit('create', 'unit', id, d); return id;
  });
}
function setUnitActive(core, id, active) {
  const db = core.db;
  return db.tx(() => {
    const u = db.get('SELECT * FROM units WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (!active && u.code === 'piece') fail('IN_USE', { field: 'unit' }); // the default unit of every line
    db.run('UPDATE units SET active=? WHERE id=?', [active ? 1 : 0, u.id]); core.audit(active ? 'activate' : 'deactivate', 'unit', u.id, { code: u.code });
  });
}

// ---------- categories ----------
function saveCategory(core, x) {
  V.obj(x); const db = core.db;
  const d = { name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 80 }), name_en: V.str(x.name_en, 'name_en', { max: 80 }), parent_id: V.id(x.parent_id, 'parent_id', { req: false }) }; d.name_en = d.name_en || d.name_ar;
  return db.tx(() => {
    const id = x.id ? V.id(x.id, 'id') : null;
    checkParent(db, 'product_categories', id, d.parent_id);
    if (id) { db.get('SELECT id FROM product_categories WHERE id=?', [id]) || fail('NOT_FOUND'); db.run('UPDATE product_categories SET name_ar=?, name_en=?, parent_id=? WHERE id=?', [d.name_ar, d.name_en, d.parent_id, id]); core.audit('update', 'product_category', id, d); return id; }
    const nid = db.insert('INSERT INTO product_categories(name_ar,name_en,parent_id) VALUES (?,?,?)', [d.name_ar, d.name_en, d.parent_id]); core.audit('create', 'product_category', nid, d); return nid;
  });
}
/** Tree rules shared by item and expense categories: the parent exists, is active, is not the node itself or one of its descendants; max 4 levels. */
function checkParent(db, table, id, parentId) {
  if (!parentId) return;
  let p = db.get(`SELECT id, parent_id, active FROM ${table} WHERE id=?`, [parentId]) || fail('NOT_FOUND', { field: 'parent_id' });
  if (!p.active) fail('INACTIVE', { field: 'parent_id' });
  let depth = 1;
  while (p) { if (id && p.id === id) fail('BAD_PARENT', { field: 'parent_id' }); depth++; p = p.parent_id ? db.get(`SELECT id, parent_id FROM ${table} WHERE id=?`, [p.parent_id]) : null; }
  if (depth > 4) fail('TOO_DEEP', { field: 'parent_id' });
}
/** Depth-first order with depth + full path ("Parent › Child"), so pickers and lists show the tree. */
function treeOrder(rows) {
  const by = new Map(rows.map(r => [r.id, { ...r, children: [] }])); const roots = [];
  for (const r of by.values()) (r.parent_id && by.has(r.parent_id) ? by.get(r.parent_id).children : roots).push(r);
  const out = []; const walk = (n, depth, pa, pe) => { const path_ar = pa ? pa + ' › ' + n.name_ar : n.name_ar, path_en = pe ? pe + ' › ' + n.name_en : n.name_en; const { children, ...o } = n; out.push({ ...o, depth, path_ar, path_en }); n.children.sort((a, b) => a.name_ar.localeCompare(b.name_ar, 'ar')).forEach(c => walk(c, depth + 1, path_ar, path_en)); };
  roots.sort((a, b) => a.name_ar.localeCompare(b.name_ar, 'ar')).forEach(r => walk(r, 0, '', ''));
  return out;
}
const listCategories = (core, { all = false } = {}) => treeOrder(core.db.all(`SELECT c.*, (SELECT COUNT(*) FROM products WHERE category_id=c.id) AS used FROM product_categories c ${all ? '' : 'WHERE active=1'}`));
function setCategoryActive(core, id, active) {
  const db = core.db;
  return db.tx(() => {
    const c = db.get('SELECT * FROM product_categories WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (!active && db.get('SELECT id FROM product_categories WHERE parent_id=? AND active=1', [c.id])) fail('HAS_CHILDREN');
    db.run('UPDATE product_categories SET active=? WHERE id=?', [active ? 1 : 0, c.id]); core.audit(active ? 'activate' : 'deactivate', 'product_category', c.id, {});
  });
}

// ---------- products ----------
function saveProduct(core, x) {
  V.obj(x); const db = core.db;
  const d = {
    sku: V.str(x.sku, 'sku', { max: 40 }), barcode: V.str(x.barcode, 'barcode', { max: 40 }) || null,
    name_ar: V.str(x.name_ar, 'name_ar', { req: true, max: 160 }), name_en: V.str(x.name_en, 'name_en', { max: 160 }),
    type: V.oneOf(x.type, ['product', 'service'], 'type', 'product'), unit: unitCode(db, x.unit, 'unit', 'piece'),
    category_id: V.id(x.category_id, 'category_id', { req: false }), sale_price: V.money(x.sale_price, 'sale_price', { min: 0, req: false }),
    cost: V.money(x.cost, 'cost', { min: 0, req: false }), vat_cat: V.oneOf(x.vat_cat, VAT_CATS, 'vat_cat', 'S'),
    min_stock: V.int(x.min_stock ?? 0, 'min_stock', { min: 0, max: 1e12 }), notes: V.text(x.notes, 'notes'),
    image: x.image ? V.str(x.image, 'image', { max: 400000 }) : null,
  };
  if (d.barcode && !/^[0-9A-Za-z-]{4,40}$/.test(d.barcode)) fail('BAD_BARCODE', { field: 'barcode' });
  if (d.image && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.image)) fail('BAD_IMAGE');
  d.exempt_code = checkExempt(d.vat_cat, x.exempt_code);
  if (d.category_id && !db.get('SELECT id FROM product_categories WHERE id=?', [d.category_id])) fail('NOT_FOUND', { field: 'category_id' });
  const units = x.units === undefined ? null : V.arr(x.units, 'units', { max: 10 }).map(u => { V.obj(u); const o = { unit: unitCode(db, u.unit, 'unit'), factor: V.int(u.factor, 'factor', { min: 1, max: 1e9 }), barcode: V.str(u.barcode, 'barcode', { max: 40 }) || null, sale_price: u.sale_price == null || u.sale_price === '' ? null : V.money(u.sale_price, 'sale_price', { min: 0 }) }; if (o.unit === d.unit) fail('BAD_UNIT', { field: 'units' }); return o; });
  const opening = !x.id && d.type === 'product' && Array.isArray(x.opening) ? V.arr(x.opening, 'opening', { max: 50 }).map(o => { V.obj(o); return { warehouse_id: V.id(o.warehouse_id, 'warehouse_id'), qty: V.int(o.qty, 'qty', { min: 0, max: 1e12 }), unit_cost: V.money(o.unit_cost ?? d.cost ?? 0, 'unit_cost', { min: 0 }) }; }).filter(o => o.qty > 0) : null;
  if (opening && new Set(opening.map(o => o.warehouse_id)).size !== opening.length) fail('DUPLICATE', { field: 'warehouse_id' });
  const openDate = opening && opening.length ? (x.opening_date ? V.date(x.opening_date, 'opening_date') : core.today()) : null;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (!d.sku) d.sku = nextSku(db, d.type);
    const dup = db.get('SELECT id FROM products WHERE sku=? COLLATE NOCASE', [d.sku]); if (dup && dup.id !== id) fail('DUPLICATE', { field: 'sku' });
    if (d.barcode) { const db2 = db.get('SELECT id FROM products WHERE barcode=?', [d.barcode]); if (db2 && db2.id !== id) fail('DUPLICATE', { field: 'barcode' }); }
    if (id) {
      const cur = product(db, id);
      const moved = db.val('SELECT COUNT(*) FROM stock_moves WHERE product_id=?', [id]);
      if (moved && (cur.unit !== d.unit || cur.type !== d.type)) fail('PRODUCT_LOCKED', { field: 'unit' });
      const keys = Object.keys(d);
      db.run(`UPDATE products SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, [...keys.map(k => d[k]), id]);
      core.audit('update', 'product', id, { ...d, image: d.image ? '[image]' : null });
    } else {
      const keys = Object.keys(d);
      id = db.insert(`INSERT INTO products(${keys.join(',')},created_at) VALUES (${keys.map(() => '?').join(',')},?)`, [...keys.map(k => d[k]), core.nowISO()]);
      core.audit('create', 'product', id, { ...d, image: d.image ? '[image]' : null });
    }
    if (opening) {
      // opening stock per warehouse (new stock items only): one posted opening stock document per warehouse → Dr inventory / Cr opening balance equity
      for (const o of opening) require('./docs').create(core, 'stock', { date: openDate, kind: 'opening', warehouse_id: o.warehouse_id, memo: d.name_ar, lines: [{ product_id: id, qty: o.qty, unit_cost: o.unit_cost }] });
    }
    if (units) { db.run('DELETE FROM product_units WHERE product_id=?', [id]); for (const u of units) db.run('INSERT INTO product_units(product_id,unit,factor,barcode,sale_price) VALUES (?,?,?,?,?)', [id, u.unit, u.factor, u.barcode, u.sale_price]); }
    return id;
  });
}
function nextSku(db, type) {
  const pfx = type === 'service' ? 'SRV' : 'PRD';
  const last = db.val('SELECT MAX(CAST(substr(sku,5) AS INTEGER)) FROM products WHERE sku LIKE ?', [pfx + '-%']) || 0;
  return `${pfx}-${String(last + 1).padStart(4, '0')}`;
}
/** Stock per product (and per warehouse when given), with value & average cost. */
function stockOf(db, productId, warehouseId) {
  const r = warehouseId
    ? db.get('SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(value),0) v FROM stock_moves WHERE product_id=? AND warehouse_id=?', [productId, warehouseId])
    : db.get('SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(value),0) v FROM stock_moves WHERE product_id=?', [productId]);
  return { qty: r.q, value: r.v };
}
function listProducts(core, { q = '', all = false, type, category_id, low = false, warehouse_id } = {}) {
  const db = core.db; const w = []; const p = [];
  if (!all) w.push('p.active=1');
  if (q) { w.push('(p.name_ar LIKE ? OR p.name_en LIKE ? OR p.sku LIKE ? OR p.barcode=? OR EXISTS (SELECT 1 FROM product_units u WHERE u.product_id=p.id AND u.barcode=?))'); const l = '%' + q + '%'; p.push(l, l, l, q, q); }
  if (type) { w.push('p.type=?'); p.push(V.oneOf(type, ['product', 'service'], 'type')); }
  if (category_id) { w.push('p.category_id=?'); p.push(V.id(category_id, 'category_id')); }
  const wh = warehouse_id ? V.id(warehouse_id, 'warehouse_id') : null;
  const rows = db.all(`SELECT p.*, c.name_ar cat_ar, c.name_en cat_en,
      (SELECT COALESCE(SUM(qty),0) FROM stock_moves m WHERE m.product_id=p.id ${wh ? 'AND m.warehouse_id=' + wh : ''}) stock_qty,
      (SELECT COALESCE(SUM(qty),0) FROM stock_moves m WHERE m.product_id=p.id) total_qty,
      (SELECT COALESCE(SUM(value),0) FROM stock_moves m WHERE m.product_id=p.id) stock_value
    FROM products p LEFT JOIN product_categories c ON c.id=p.category_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.name_ar LIMIT 2000`, p);
  for (const r of rows) { r.avg_cost = r.total_qty > 0 ? divRound(r.stock_value * 1000, r.total_qty) : r.cost; r.low = r.type === 'product' && r.min_stock > 0 && r.stock_qty <= r.min_stock; }
  return low ? rows.filter(r => r.low) : rows;
}
function getProduct(core, id) {
  const db = core.db; const p = product(db, V.id(id, 'id'));
  p.units = db.all('SELECT * FROM product_units WHERE product_id=? ORDER BY factor', [p.id]);
  p.stock = db.all('SELECT w.id warehouse_id, w.name, COALESCE(SUM(m.qty),0) qty, COALESCE(SUM(m.value),0) value FROM warehouses w LEFT JOIN stock_moves m ON m.warehouse_id=w.id AND m.product_id=? GROUP BY w.id ORDER BY w.is_default DESC, w.id', [p.id]);
  const t = stockOf(db, p.id); p.total_qty = t.qty; p.stock_value = t.value; p.avg_cost = t.qty > 0 ? divRound(t.value * 1000, t.qty) : p.cost;
  return p;
}

// ---------- warehouses ----------
function saveWarehouse(core, x) {
  V.obj(x); const db = core.db;
  const d = { name: V.str(x.name, 'name', { req: true, max: 80 }), address: V.str(x.address, 'address', { max: 200 }) };
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (id) { db.get('SELECT id FROM warehouses WHERE id=?', [id]) || fail('NOT_FOUND'); db.run('UPDATE warehouses SET name=?, address=? WHERE id=?', [d.name, d.address, id]); core.audit('update', 'warehouse', id, d); }
    else {
      const last = db.val("SELECT MAX(CAST(substr(code,4) AS INTEGER)) FROM warehouses") || 0;
      const first = !db.val('SELECT COUNT(*) FROM warehouses');
      id = db.insert('INSERT INTO warehouses(code,name,address,is_default,created_at) VALUES (?,?,?,?,?)', [`WH-${String(last + 1).padStart(2, '0')}`, d.name, d.address, first ? 1 : 0, core.nowISO()]);
      core.audit('create', 'warehouse', id, d);
    }
    if (x.is_default) db.run('UPDATE warehouses SET is_default=(id=?)', [id]);
    return id;
  });
}
function listWarehouses(core, { all = false } = {}) {
  return core.db.all(`SELECT w.*, (SELECT COALESCE(SUM(value),0) FROM stock_moves WHERE warehouse_id=w.id) value,
    (SELECT COUNT(DISTINCT product_id) FROM stock_moves WHERE warehouse_id=w.id GROUP BY warehouse_id HAVING SUM(qty)<>0) items
    FROM warehouses w ${all ? '' : 'WHERE w.active=1'} ORDER BY w.is_default DESC, w.id`);
}
function defaultWarehouse(db) { const w = db.get('SELECT id FROM warehouses WHERE active=1 ORDER BY is_default DESC, id LIMIT 1'); return w ? w.id : null; }

// ---------- stock moves (weighted average cost, company-wide per product) ----------
/**
 * Record one stock move. qty: signed base thousandths. For outgoing moves pass value=null to cost at the current average
 * (exactly proportional: when the last unit leaves, its remaining value leaves with it). Returns the value moved (signed).
 */
function move(core, { date, product_id, warehouse_id, qty, value = null, kind, doc_type, doc_id, line_id = null, entry_id = null, reverses_id = null, allowNegative }) {
  const db = core.db; if (db.depth < 1) throw new Error('move requires a transaction');
  if (!Number.isSafeInteger(qty) || qty === 0) fail('INVALID_NUMBER', { field: 'qty' });
  const p = product(db, product_id); if (p.type !== 'product') return 0;
  if (qty < 0) {
    const here = stockOf(db, product_id, warehouse_id).qty;
    const neg = allowNegative !== undefined ? allowNegative : core.settings().allow_negative_stock;
    if (here + qty < 0 && !neg) fail('INSUFFICIENT_STOCK', { product: p.name_ar, available: here, field: 'qty' });
    if (value === null) {
      const all = stockOf(db, product_id);
      value = all.qty > 0 ? -Math.min(all.value, divRound(-qty * all.value, all.qty)) : -divRound(-qty * p.cost, 1000);
      if (all.qty > 0 && -qty >= all.qty) value = -all.value;
    }
  } else if (value === null) {
    const all = stockOf(db, product_id); value = all.qty > 0 ? divRound(qty * all.value, all.qty) : divRound(qty * p.cost, 1000);
  }
  db.run('INSERT INTO stock_moves(date,product_id,warehouse_id,qty,value,kind,doc_type,doc_id,line_id,entry_id,reverses_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [date, product_id, warehouse_id, qty, value, kind, doc_type, doc_id, line_id, entry_id, reverses_id, core.nowISO()]);
  return value;
}
/** Reverse every move of a document (exact negation) — used when a document is cancelled. */
function reverseDocMoves(core, doc_type, doc_id, date) {
  const db = core.db;
  for (const m of db.all("SELECT * FROM stock_moves WHERE doc_type=? AND doc_id=? AND kind<>'reversal' AND id NOT IN (SELECT reverses_id FROM stock_moves WHERE reverses_id IS NOT NULL)", [doc_type, doc_id])) {
    if (m.qty > 0 && stockOf(db, m.product_id, m.warehouse_id).qty - m.qty < 0 && !core.settings().allow_negative_stock) fail('INSUFFICIENT_STOCK', { product: product(db, m.product_id).name_ar, field: 'qty' });
    db.run('INSERT INTO stock_moves(date,product_id,warehouse_id,qty,value,kind,doc_type,doc_id,line_id,entry_id,reverses_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [date, m.product_id, m.warehouse_id, -m.qty, -m.value, 'reversal', doc_type, doc_id, m.line_id, null, m.id, core.nowISO()]);
  }
}
function stockCard(core, x) {
  V.obj(x); const db = core.db; const pid = V.id(x.product_id, 'product_id'); const wh = V.id(x.warehouse_id, 'warehouse_id', { req: false });
  const from = V.date(x.from, 'from', { req: false }); const to = V.date(x.to, 'to', { req: false });
  const p = product(db, pid);
  const cond = ['m.product_id=?']; const params = [pid]; if (wh) { cond.push('m.warehouse_id=?'); params.push(wh); }
  const open = from ? db.get(`SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(value),0) v FROM stock_moves m WHERE ${cond.join(' AND ')} AND m.date<?`, [...params, from]) : { q: 0, v: 0 };
  const rows = db.all(`SELECT m.*, w.name warehouse_name FROM stock_moves m JOIN warehouses w ON w.id=m.warehouse_id WHERE ${cond.join(' AND ')} ${from ? 'AND m.date>=?' : ''} ${to ? 'AND m.date<=?' : ''} ORDER BY m.date, m.id`, [...params, ...(from ? [from] : []), ...(to ? [to] : [])]);
  let q = open.q, v = open.v;
  for (const r of rows) { q += r.qty; v += r.value; r.bal_qty = q; r.bal_value = v; r.number = docNumber(db, r.doc_type, r.doc_id); }
  return { product: p, from, to, opening: { qty: open.q, value: open.v }, rows, closing: { qty: q, value: v } };
}
function docNumber(db, type, id) {
  const t = { invoice: 'sales_invoices', bill: 'supplier_bills', stock: 'stock_docs' }[type];
  return t ? db.val(`SELECT number FROM ${t} WHERE id=?`, [id]) : null;
}
function listMoves(core, x = {}) {
  V.obj(x); const db = core.db; const w = []; const p = [];
  if (x.product_id) { w.push('m.product_id=?'); p.push(V.id(x.product_id, 'product_id')); }
  if (x.warehouse_id) { w.push('m.warehouse_id=?'); p.push(V.id(x.warehouse_id, 'warehouse_id')); }
  if (x.kind) { w.push('m.kind=?'); p.push(String(x.kind)); }
  if (x.from) { w.push('m.date>=?'); p.push(V.date(x.from, 'from')); }
  if (x.to) { w.push('m.date<=?'); p.push(V.date(x.to, 'to')); }
  const rows = db.all(`SELECT m.*, p.name_ar, p.name_en, p.sku, p.unit, w.name warehouse_name FROM stock_moves m JOIN products p ON p.id=m.product_id JOIN warehouses w ON w.id=m.warehouse_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.date DESC, m.id DESC LIMIT 2000`, p);
  for (const r of rows) r.number = docNumber(db, r.doc_type, r.doc_id);
  return rows;
}
function stockBalance(core, x = {}) {
  V.obj(x); const db = core.db; const wh = V.id(x.warehouse_id, 'warehouse_id', { req: false }); const to = V.date(x.to, 'to', { req: false });
  const rows = db.all(`SELECT p.id, p.sku, p.name_ar, p.name_en, p.unit, p.min_stock, w.id warehouse_id, w.name warehouse_name, SUM(m.qty) qty, SUM(m.value) value
    FROM stock_moves m JOIN products p ON p.id=m.product_id JOIN warehouses w ON w.id=m.warehouse_id
    WHERE 1=1 ${wh ? 'AND m.warehouse_id=' + wh : ''} ${to ? 'AND m.date<=?' : ''} GROUP BY p.id, w.id HAVING SUM(qty)<>0 OR SUM(value)<>0 ORDER BY p.name_ar, w.id`, to ? [to] : []);
  return { warehouse_id: wh, to, rows, total_value: rows.reduce((a, r) => a + r.value, 0) };
}

// ---------- stock documents ----------
function registerStockDoc(docs) {
  docs.TYPES.stock = {
    table: 'stock_docs', module: 'stock',
    code: d => ({ opening: 'OS', adjustment: 'ADJ', transfer: 'TRF' }[d.kind] || 'ADJ'),
    normalize(core, x) {
      const db = core.db;
      const d = { date: V.date(x.date, 'date'), memo: V.text(x.memo, 'memo'), kind: V.oneOf(x.kind, ['opening', 'adjustment', 'transfer'], 'kind'),
        warehouse_id: V.id(x.warehouse_id, 'warehouse_id'), to_warehouse_id: null, reason: V.str(x.reason, 'reason', { max: 200 }) };
      warehouse(db, d.warehouse_id);
      if (d.kind === 'transfer') { d.to_warehouse_id = V.id(x.to_warehouse_id, 'to_warehouse_id'); warehouse(db, d.to_warehouse_id); if (d.to_warehouse_id === d.warehouse_id) fail('SAME_WAREHOUSE', { field: 'to_warehouse_id' }); }
      if (d.kind === 'adjustment' && !d.reason) fail('REQUIRED', { field: 'reason' });
      let total = 0;
      d._lines = V.arr(x.lines, 'lines', { max: 500 }).map((l, i) => {
        V.obj(l); const p = product(db, V.id(l.product_id, 'product_id'));
        if (p.type !== 'product') fail('NOT_STOCKABLE', { field: 'product_id' });
        const qty = V.int(l.qty, 'qty', { min: d.kind === 'adjustment' ? -1e12 : 1, max: 1e12 }); if (!qty) fail('INVALID_NUMBER', { field: 'qty' });
        const unit_cost = (d.kind === 'opening' || (d.kind === 'adjustment' && qty > 0 && l.unit_cost !== undefined && l.unit_cost !== null && l.unit_cost !== '')) ? V.money(l.unit_cost, 'unit_cost', { min: 0 }) : 0;
        const value = d.kind === 'opening' ? divRound(qty * unit_cost, 1000) : 0; total += value;
        return { pos: i + 1, product_id: p.id, qty, unit_cost, value, note: V.str(l.note, 'note', { max: 200 }) };
      });
      if (!d._lines.length) fail('NO_ITEMS', { field: 'lines' });
      d.total = total;
      return d;
    },
    noEntry: d => d.kind === 'transfer',
    lines(core, d) {
      // costs are computed here (inside the posting transaction) and the moves are written in afterPost with the same values
      const db = core.db; const inv = ledger.systemAccount(db, 'inventory'); let net = 0; d._moves = [];
      for (const l of db.all('SELECT * FROM stock_doc_lines WHERE doc_id=? ORDER BY pos', [d.id])) {
        if (d.kind === 'opening') { d._moves.push({ l, qty: l.qty, value: l.value, kind: 'opening', wh: d.warehouse_id }); net += l.value; continue; }
        if (d.kind === 'transfer') { d._moves.push({ l, qty: -l.qty, value: null, kind: 'transfer_out', wh: d.warehouse_id }, { l, qty: l.qty, value: 'pair', kind: 'transfer_in', wh: d.to_warehouse_id }); continue; }
        if (l.qty > 0) { const val = l.unit_cost ? divRound(l.qty * l.unit_cost, 1000) : null; d._moves.push({ l, qty: l.qty, value: val, kind: 'adjustment', wh: d.warehouse_id }); }
        else d._moves.push({ l, qty: l.qty, value: null, kind: 'adjustment', wh: d.warehouse_id });
      }
      if (d.kind === 'opening') return [{ account_id: inv, debit: net, memo: d.memo }, { account_id: ledger.systemAccount(db, 'opening_equity'), credit: net, memo: d.memo }];
      if (d.kind === 'transfer') { this._apply(core, d); return []; }
      this._apply(core, d); // values needed for the entry
      const delta = d._applied.reduce((a, m) => a + m, 0);
      if (delta === 0) fail('ZERO_ADJUSTMENT');
      const adj = ledger.systemAccount(db, 'stock_adjust');
      return delta > 0 ? [{ account_id: inv, debit: delta, memo: d.memo }, { account_id: adj, credit: delta, memo: d.memo }] : [{ account_id: adj, debit: -delta, memo: d.memo }, { account_id: inv, credit: -delta, memo: d.memo }];
    },
    _apply(core, d) {
      d._applied = []; let last = 0;
      for (const m of d._moves) {
        const v = move(core, { date: d.date, product_id: m.l.product_id, warehouse_id: m.wh, qty: m.qty, value: m.value === 'pair' ? -last : m.value, kind: m.kind, doc_type: 'stock', doc_id: d.id, line_id: m.l.id });
        last = v; d._applied.push(v);
        if (m.kind === 'adjustment' || m.kind === 'transfer_out') core.db.run('UPDATE stock_doc_lines SET value=? WHERE id=?', [m.kind === 'transfer_out' ? -v : v, m.l.id]);
      }
      d._done = true;
    },
    afterPost(core, d) {
      const db = core.db;
      if (!d._done) this._apply(core, d);
      db.run('UPDATE stock_docs SET total=(SELECT COALESCE(SUM(ABS(value)),0) FROM stock_doc_lines WHERE doc_id=?) WHERE id=?', [d.id, d.id]);
    },
    afterCancel(core, d, date) { reverseDocMoves(core, 'stock', d.id, date); },
    afterSave(core, id, x, d) {
      const db = core.db; db.run('DELETE FROM stock_doc_lines WHERE doc_id=?', [id]);
      for (const l of d._lines) db.run('INSERT INTO stock_doc_lines(doc_id,pos,product_id,qty,unit_cost,value,note) VALUES (?,?,?,?,?,?,?)', [id, l.pos, l.product_id, l.qty, l.unit_cost, l.value, l.note]);
    },
    beforeDelete(core, d) { core.db.run('DELETE FROM stock_doc_lines WHERE doc_id=?', [d.id]); },
    copyExtra(core, d, copy) { copy.lines = core.db.all('SELECT product_id, qty, unit_cost, note FROM stock_doc_lines WHERE doc_id=? ORDER BY pos', [d.id]); },
  };
}

module.exports = { unitCode, listUnits, unitMap, saveUnit, setUnitActive, checkParent, treeOrder, setCategoryActive, UNITS, VAT_CATS, EXEMPT_CODES, CAT_CODES, catRate, product, warehouse, unitFactor, baseQty, checkExempt, saveCategory, listCategories, saveProduct, listProducts, getProduct, stockOf,
  saveWarehouse, listWarehouses, defaultWarehouse, move, reverseDocMoves, stockCard, listMoves, stockBalance, registerStockDoc };
