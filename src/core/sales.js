'use strict';
// Customers and sales documents: standard tax invoices (B2B), simplified tax invoices (B2C), credit notes and debit notes.
// Every posted document = one balanced entry (+ COGS/inventory), stock moves at weighted average cost, ZATCA stamp — one transaction.
const { V } = require('./validate');
const { fail } = require('./errors');
const ledger = require('./ledger');
const inv = require('./inventory');
const { divRound, lineNet, vatOf, billableQty } = require('./money');

const PAYMENT_MEANS = ['10', '30', '42', '48', '1'];   // UNTDID 4461: cash, credit transfer, bank account, bank card, not defined
const NOTE_REASONS = ['return', 'price_adjust', 'discount', 'cancel', 'error', 'extra_charge', 'other'];
const VAT_ID = /^3\d{13}3$/;

// ---------- customers ----------
function nextCode(db) { const last = db.val("SELECT MAX(CAST(substr(code,5) AS INTEGER)) FROM customers WHERE code LIKE 'CUS-%'") || 0; return `CUS-${String(last + 1).padStart(4, '0')}`; }
function customerInput(x) {
  V.obj(x);
  const d = {
    name: V.str(x.name, 'name', { req: true, max: 160 }), name_en: V.str(x.name_en, 'name_en', { max: 160 }), kind: V.oneOf(x.kind, ['business', 'individual'], 'kind', 'business'),
    vat_no: V.str(x.vat_no, 'vat_no', { max: 15 }) || null, cr_no: V.str(x.cr_no, 'cr_no', { max: 20 }) || null,
    id_type: V.oneOf(x.id_type, ['', 'CRN', 'MOM', 'MLS', '700', 'SAG', 'NAT', 'GCC', 'IQA', 'PAS', 'OTH'], 'id_type', '') || null, id_no: V.str(x.id_no, 'id_no', { max: 30 }) || null,
    building_no: V.str(x.building_no, 'building_no', { max: 10 }) || null, street: V.str(x.street, 'street', { max: 120 }) || null, district: V.str(x.district, 'district', { max: 120 }) || null,
    city: V.str(x.city, 'city', { max: 80 }) || null, postal_code: V.str(x.postal_code, 'postal_code', { max: 10 }) || null, additional_no: V.str(x.additional_no, 'additional_no', { max: 10 }) || null,
    country: (V.str(x.country, 'country', { max: 2 }) || 'SA').toUpperCase(),
    phone: V.str(x.phone, 'phone', { max: 30 }) || null, email: V.str(x.email, 'email', { max: 120 }) || null, contact: V.str(x.contact, 'contact', { max: 120 }) || null,
    credit_limit: V.money(x.credit_limit, 'credit_limit', { min: 0, req: false }), payment_terms: V.int(x.payment_terms ?? 0, 'payment_terms', { min: 0, max: 365 }), notes: V.text(x.notes, 'notes'),
  };
  if (d.vat_no && !VAT_ID.test(d.vat_no)) fail('BAD_VAT_NO', { field: 'vat_no' });
  if (d.cr_no && !/^\d{10}$/.test(d.cr_no)) fail('BAD_CR_NO', { field: 'cr_no' });
  if (d.building_no && !/^\d{4}$/.test(d.building_no)) fail('BAD_BUILDING_NO', { field: 'building_no' });
  if (d.postal_code && d.country === 'SA' && !/^\d{5}$/.test(d.postal_code)) fail('BAD_POSTAL_CODE', { field: 'postal_code' });
  if (d.additional_no && !/^\d{4}$/.test(d.additional_no)) fail('BAD_ADDITIONAL_NO', { field: 'additional_no' });
  if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) fail('BAD_EMAIL', { field: 'email' });
  if (!/^[A-Z]{2}$/.test(d.country)) fail('INVALID_CHOICE', { field: 'country' });
  return d;
}
function saveCustomer(core, x) {
  const d = customerInput(x); const db = core.db;
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    if (d.vat_no) { const dup = db.get('SELECT id FROM customers WHERE vat_no=?', [d.vat_no]); if (dup && dup.id !== id) fail('DUPLICATE', { field: 'vat_no' }); }
    const keys = Object.keys(d);
    if (id) {
      const cur = db.get('SELECT * FROM customers WHERE id=?', [id]) || fail('NOT_FOUND');
      db.run(`UPDATE customers SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, [...keys.map(k => d[k]), id]);
      db.run('UPDATE accounts SET name_ar=?, name_en=? WHERE id=?', [d.name, d.name_en || d.name, cur.account_id]);
      core.audit('update', 'customer', id, d);
    } else {
      const acc = ledger.createAccount(db, 'customer', null, d.name, d.name_en || d.name);
      id = db.insert(`INSERT INTO customers(code,${keys.join(',')},account_id,created_at) VALUES (?,${keys.map(() => '?').join(',')},?,?)`, [nextCode(db), ...keys.map(k => d[k]), acc, core.nowISO()]);
      db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
      core.audit('create', 'customer', id, d);
    }
    return id;
  });
}
/** The walk-in ("cash customer") record used by simplified invoices without a named buyer. */
function walkIn(core) {
  const db = core.db; const r = db.get("SELECT id FROM customers WHERE code='CUS-0000'");
  if (r) return r.id;
  return db.tx(() => {
    const acc = ledger.createAccount(db, 'customer', null, 'عميل نقدي', 'Cash Customer');
    const id = db.insert("INSERT INTO customers(code,name,name_en,kind,account_id,created_at) VALUES ('CUS-0000','عميل نقدي','Cash Customer','individual',?,?)", [acc, core.nowISO()]);
    db.run('UPDATE accounts SET ref_id=? WHERE id=?', [id, acc]);
    return id;
  });
}
function listCustomers(core, { q = '', all = false } = {}) {
  return core.db.all(`SELECT c.*, (SELECT COALESCE(SUM(debit-credit),0) FROM journal_lines WHERE account_id=c.account_id) AS balance,
      (SELECT MAX(date) FROM sales_invoices WHERE customer_id=c.id AND status='posted') AS last_invoice
    FROM customers c WHERE (?1='' OR c.name LIKE '%'||?1||'%' OR c.name_en LIKE '%'||?1||'%' OR c.code LIKE '%'||?1||'%' OR c.phone LIKE '%'||?1||'%' OR c.vat_no LIKE '%'||?1||'%')
    ${all ? '' : 'AND c.active=1'} ORDER BY c.code='CUS-0000' DESC, c.name`, [String(q || '')]);
}
function customer(db, id) { const c = db.get('SELECT * FROM customers WHERE id=?', [id]); if (!c) fail('NOT_FOUND', { field: 'customer_id' }); return c; }
function customerProfile(core, id) {
  const db = core.db; const c = customer(db, V.id(id, 'id'));
  c.balance = ledger.balance(db, c.account_id);
  c.open_invoices = openInvoices(core, c.id);
  c.overdue = c.open_invoices.filter(i => i.due_date && i.due_date < core.today()).reduce((a, i) => a + i.remaining, 0);
  c.sales_ytd = db.val("SELECT COALESCE(SUM(CASE kind WHEN 'credit' THEN -taxable ELSE taxable END),0) FROM sales_invoices WHERE customer_id=? AND status='posted' AND date>=?", [c.id, core.today().slice(0, 4) + '-01-01']);
  c.unallocated = unallocatedCredit(db, c.id);
  c.recent = db.all("SELECT id, number, date, kind, inv_type, total, status FROM sales_invoices WHERE customer_id=? AND status<>'draft' ORDER BY date DESC, id DESC LIMIT 12", [c.id]);
  return c;
}
/** Receipts not allocated to any invoice (customer credit / advance). */
function unallocatedCredit(db, customerId) {
  return db.val("SELECT COALESCE(SUM(r.amount - COALESCE((SELECT SUM(amount) FROM receipt_allocations a WHERE a.receipt_id=r.id),0)),0) FROM receipts r WHERE r.customer_id=? AND r.source='customer' AND r.status='posted'", [customerId]);
}
function openInvoices(core, customerId, { excludeReceiptId = 0 } = {}) {
  const db = core.db; const docs = require('./docs');
  return db.all("SELECT id, number, date, due_date, kind, inv_type, total FROM sales_invoices WHERE customer_id=? AND status='posted' AND kind<>'credit' ORDER BY date, id", [customerId])
    .map(i => ({ ...i, ...(({ paid, credited, remaining }) => ({ paid, credited, remaining }))(docs.invoiceRemaining(db, i.id, { excludeReceiptId })) }))
    .filter(i => i.remaining > 0);
}

// ---------- line arithmetic (shared by invoices, quotations, work orders) ----------
/**
 * Lines: [{product_id?, description, unit, width_cm, height_cm, qty(milli), unit_price, disc_pct (basis points) | line_discount, vat_cat, exempt_code}]
 * Discount: per line (percent or amount) then a document discount (amount or percent) allocated to lines proportionally
 * (largest remainder) so every halala is assigned. VAT is computed and rounded PER LINE on the net after both discounts.
 */
function computeDoc(lines, { doc_discount = 0, doc_discount_pct = 0 } = {}, stdRate, vatEnabled = true) {
  const out = lines.map(l => {
    const bq = billableQty(l); const gross = lineNet(bq, l.unit_price);
    const ld = l.disc_pct ? divRound(gross * l.disc_pct, 10000) : (l.line_discount || 0);
    if (ld > gross || ld < 0) fail('DISCOUNT_TOO_LARGE', { field: 'line_discount' });
    return { ...l, billable_qty: bq, gross, line_discount: ld, base: gross - ld };
  });
  const sumBase = out.reduce((a, l) => a + l.base, 0);
  const D = doc_discount_pct ? divRound(sumBase * doc_discount_pct, 10000) : doc_discount;
  if (D < 0 || D > sumBase) fail('DISCOUNT_TOO_LARGE', { field: 'doc_discount' });
  // largest remainder allocation
  let given = 0; const rem = [];
  out.forEach((l, i) => { const exact = sumBase ? D * l.base : 0; const q = sumBase ? Math.floor(exact / sumBase) : 0; l.doc_discount = q; given += q; rem.push([sumBase ? exact - q * sumBase : 0, i]); });
  rem.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < D - given; k++) out[rem[k % rem.length][1]].doc_discount += 1;
  let gross = 0, discount = 0, taxable = 0, vat = 0;
  for (const l of out) {
    l.net = l.base - l.doc_discount;
    l.vat_rate = vatEnabled ? inv.catRate(l.vat_cat || 'S', stdRate) : 0;
    l.vat = vatOf(l.net, l.vat_rate); l.total = l.net + l.vat;
    gross += l.gross; discount += l.line_discount + l.doc_discount; taxable += l.net; vat += l.vat;
    delete l.base;
  }
  return { lines: out, gross, discount, doc_discount: D, taxable, vat, total: taxable + vat };
}
/** Validate raw line input. */
function lineInput(core, arr, { allowNoProduct = true } = {}) {
  const db = core.db;
  return V.arr(arr, 'lines', { max: 500 }).map((l, i) => {
    V.obj(l);
    const o = { pos: i + 1, product_id: V.id(l.product_id, 'product_id', { req: false }), ref_line_id: V.id(l.ref_line_id, 'ref_line_id', { req: false }),
      description: V.str(l.description, 'description', { max: 300 }), unit: inv.unitCode(core.db, l.unit, 'unit', 'piece'), unit_factor: 1000,
      width_cm: V.int(l.width_cm, 'width_cm', { min: 0, max: 100000, req: false }) || null, height_cm: V.int(l.height_cm, 'height_cm', { min: 0, max: 100000, req: false }) || null,
      qty: V.int(l.qty, 'qty', { min: 1, max: 1e9 }), unit_price: V.money(l.unit_price, 'unit_price', { min: 0 }),
      disc_pct: V.int(l.disc_pct ?? 0, 'disc_pct', { min: 0, max: 10000 }), line_discount: V.money(l.line_discount, 'line_discount', { min: 0, req: false }),
      vat_cat: V.oneOf(l.vat_cat, inv.VAT_CATS, 'vat_cat', 'S'), exempt_code: null, exempt_reason: null };
    if (o.product_id) {
      const p = inv.product(db, o.product_id);
      if (!o.description) o.description = p.name_ar;
      if (!l.unit) o.unit = p.unit;
      o.unit_factor = inv.unitFactor(db, p, o.unit);
      if (l.vat_cat === undefined || l.vat_cat === null || l.vat_cat === '') o.vat_cat = p.vat_cat;
    } else if (!allowNoProduct) fail('REQUIRED', { field: 'product_id' });
    if (!o.description) fail('REQUIRED', { field: 'description' });
    o.exempt_code = inv.checkExempt(o.vat_cat, l.exempt_code || (o.product_id ? db.val('SELECT exempt_code FROM products WHERE id=?', [o.product_id]) : null));
    if (o.exempt_code) o.exempt_reason = V.str(l.exempt_reason, 'exempt_reason', { max: 200 }) || inv.EXEMPT_CODES[o.exempt_code][1];
    return o;
  });
}

// ---------- the sales document type ----------
const codeFor = d => (d.kind === 'credit' ? 'CRN' : d.kind === 'debit' ? 'DBN' : d.inv_type === 'simplified' ? 'SIM' : 'INV');

function register(docs) {
  docs.TYPES.invoice = {
    table: 'sales_invoices', module: 'invoices', code: codeFor,
    normalize(core, x) {
      const db = core.db; const s = core.settings();
      const d = { date: V.date(x.date, 'date'), memo: V.text(x.memo, 'memo'),
        kind: V.oneOf(x.kind, ['invoice', 'credit', 'debit'], 'kind', 'invoice'), inv_type: V.oneOf(x.inv_type, ['standard', 'simplified'], 'inv_type', 'standard'),
        customer_id: V.id(x.customer_id, 'customer_id', { req: false }), buyer_name: V.str(x.buyer_name, 'buyer_name', { max: 160 }), buyer_vat: null, buyer_json: null,
        warehouse_id: V.id(x.warehouse_id, 'warehouse_id', { req: false }), cost_center_id: docs.costCenter(db, V.id(x.cost_center_id, 'cost_center_id', { req: false })),
        supply_date: V.date(x.supply_date, 'supply_date', { req: false }), supply_end_date: V.date(x.supply_end_date, 'supply_end_date', { req: false }), due_date: V.date(x.due_date, 'due_date', { req: false }),
        ref_invoice_id: V.id(x.ref_invoice_id, 'ref_invoice_id', { req: false }), reason_code: null, reason: V.str(x.reason, 'reason', { max: 300 }),
        payment_means: V.oneOf(String(x.payment_means || ''), PAYMENT_MEANS, 'payment_means', '10'),
        doc_discount: V.money(x.doc_discount, 'doc_discount', { min: 0, req: false }), doc_discount_pct: V.int(x.doc_discount_pct ?? 0, 'doc_discount_pct', { min: 0, max: 10000 }),
        quotation_id: V.id(x.quotation_id, 'quotation_id', { req: false }), work_order_id: V.id(x.work_order_id, 'work_order_id', { req: false }),
        terms: V.text(x.terms, 'terms'), notes: V.text(x.notes, 'notes'), restock: x.restock === undefined ? 1 : V.bool(x.restock) };
      if (d.due_date && d.due_date < d.date) fail('DUE_BEFORE_DATE', { field: 'due_date' });
      if (d.supply_end_date && d.supply_date && d.supply_end_date < d.supply_date) fail('BAD_DATE', { field: 'supply_end_date' });
      if (!d.customer_id) { if (d.inv_type === 'standard') fail('REQUIRED', { field: 'customer_id' }); d.customer_id = walkIn(core); }
      const c = customer(db, d.customer_id);
      if (!d.buyer_name) d.buyer_name = c.name;
      d.buyer_vat = c.vat_no || null;
      d.buyer_json = JSON.stringify({ name: d.buyer_name, name_en: c.name_en, vat_no: c.vat_no, cr_no: c.cr_no, id_type: c.id_type, id_no: c.id_no, building_no: c.building_no, street: c.street, district: c.district, city: c.city, postal_code: c.postal_code, additional_no: c.additional_no, country: c.country, phone: V.str(x.buyer_phone, 'buyer_phone', { max: 30 }) || c.phone, email: c.email });
      if (!d.due_date && d.kind !== 'credit') { const days = c.payment_terms || 0; if (days) { const dt = new Date(d.date + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() + days); d.due_date = dt.toISOString().slice(0, 10); } }
      let lines = lineInput(core, x.lines);
      if (!lines.length) fail('NO_ITEMS', { field: 'lines' });
      let ref = null;
      if (d.kind !== 'invoice') {
        d.ref_invoice_id = V.id(x.ref_invoice_id, 'ref_invoice_id');
        ref = db.get('SELECT * FROM sales_invoices WHERE id=?', [d.ref_invoice_id]) || fail('NOT_FOUND', { field: 'ref_invoice_id' });
        if (ref.kind !== 'invoice') fail('BAD_REFERENCE', { field: 'ref_invoice_id' });
        if (ref.customer_id !== d.customer_id) fail('BAD_REFERENCE', { field: 'customer_id' });
        d.inv_type = ref.inv_type; d.reason_code = V.oneOf(x.reason_code, NOTE_REASONS, 'reason_code', 'other');
        if (!d.reason) fail('REQUIRED', { field: 'reason' });
        if (!d.warehouse_id) d.warehouse_id = ref.warehouse_id;
        if (d.kind === 'credit') {
          const refLines = db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=?', [ref.id]);
          for (const l of lines) {
            if (l.ref_line_id) { const rl = refLines.find(r => r.id === l.ref_line_id) || fail('BAD_REFERENCE', { field: 'ref_line_id' }); l.vat_cat = rl.vat_cat; l.exempt_code = rl.exempt_code; l.exempt_reason = rl.exempt_reason; if (rl.product_id && l.product_id !== rl.product_id) fail('BAD_REFERENCE', { field: 'product_id' }); }
            else if (l.product_id && d.restock) fail('REQUIRED', { field: 'ref_line_id' });
          }
        }
      }
      const t = computeDoc(lines, d, s.vat_rate);
      Object.assign(d, { gross: t.gross, discount: t.discount, doc_discount: d.doc_discount_pct ? t.doc_discount : d.doc_discount, taxable: t.taxable, vat: t.vat, total: t.total });
      if (d.total <= 0) fail('AMOUNT_POSITIVE', { field: 'lines' });
      if (lines.some(l => l.product_id && inv.product(db, l.product_id).type === 'product') && (d.kind !== 'credit' || d.restock)) { if (!d.warehouse_id) d.warehouse_id = inv.defaultWarehouse(db); inv.warehouse(db, V.id(d.warehouse_id, 'warehouse_id')); }
      d._lines = t.lines;
      return d;
    },
    validatePost(core, d) {
      const db = core.db;
      const lines = db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=? ORDER BY pos', [d.id]);
      if (d.inv_type === 'standard' && d.kind === 'invoice') {
        const c = customer(db, d.customer_id);
        if (!c.vat_no && !(c.id_type && c.id_no)) fail('BUYER_INCOMPLETE', { field: 'vat_no' });
        if (c.country === 'SA') for (const f of ['street', 'building_no', 'district', 'city', 'postal_code']) if (!c[f]) fail('BUYER_INCOMPLETE', { field: f });
      }
      if (d.kind !== 'invoice') {
        const ref = db.get('SELECT * FROM sales_invoices WHERE id=?', [d.ref_invoice_id]);
        if (!ref || ref.status !== 'posted') fail('BAD_REFERENCE', { field: 'ref_invoice_id' });
        if (d.kind === 'credit') {
          const already = db.val("SELECT COALESCE(SUM(total),0) FROM sales_invoices WHERE ref_invoice_id=? AND kind='credit' AND status='posted' AND id<>?", [ref.id, d.id]);
          const debits = db.val("SELECT COALESCE(SUM(total),0) FROM sales_invoices WHERE ref_invoice_id=? AND kind='debit' AND status='posted'", [ref.id]);
          if (d.total > ref.total + debits - already) fail('CREDIT_EXCEEDS', { remaining: ref.total + debits - already });
          for (const l of lines.filter(x => x.ref_line_id)) {
            const rl = db.get('SELECT * FROM sales_invoice_lines WHERE id=?', [l.ref_line_id]);
            const credited = db.val("SELECT COALESCE(SUM(l.billable_qty),0) FROM sales_invoice_lines l JOIN sales_invoices s ON s.id=l.invoice_id WHERE l.ref_line_id=? AND s.kind='credit' AND s.status='posted' AND s.id<>?", [rl.id, d.id]);
            if (rl.product_id && l.billable_qty > rl.billable_qty - credited) fail('CREDIT_QTY_EXCEEDS', { field: 'qty', remaining: rl.billable_qty - credited });
          }
        }
      }
    },
    lines(core, d) {
      const db = core.db; const c = customer(db, d.customer_id);
      const rows = db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=? ORDER BY pos', [d.id]);
      let goods = 0, services = 0, cogs = 0; d._moves = [];
      for (const l of rows) {
        const p = l.product_id ? inv.product(db, l.product_id) : null;
        const stock = p && p.type === 'product';
        if (stock) goods += l.net; else services += l.net;
        if (!stock) continue;
        const q = inv.baseQty(l.billable_qty, l.unit_factor);
        if (d.kind === 'credit') {
          if (!d.restock || !l.ref_line_id) continue;
          const rl = db.get('SELECT * FROM sales_invoice_lines WHERE id=?', [l.ref_line_id]);
          const rq = inv.baseQty(rl.billable_qty, rl.unit_factor);
          const val = rq ? divRound(rl.cost * q, rq) : 0;
          d._moves.push({ l, qty: q, value: val, kind: 'sale_return' }); cogs += val;
        } else {
          const val = -inv.move(core, { date: d.date, product_id: p.id, warehouse_id: d.warehouse_id, qty: -q, value: null, kind: d.kind === 'debit' ? 'sale_debit' : 'sale', doc_type: 'invoice', doc_id: d.id, line_id: l.id });
          db.run('UPDATE sales_invoice_lines SET cost=? WHERE id=?', [val, l.id]); cogs += val;
        }
      }
      db.run('UPDATE sales_invoices SET cogs=? WHERE id=?', [cogs, d.id]);
      const cc = d.cost_center_id || null; const L = [];
      if (d.kind === 'credit') {
        L.push({ account_id: ledger.systemAccount(db, 'sales_returns'), debit: d.taxable, memo: d.memo, cost_center_id: cc });
        if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_out'), debit: d.vat, memo: d.memo });
        L.push({ account_id: c.account_id, credit: d.total, memo: d.memo });
        if (cogs) L.push({ account_id: ledger.systemAccount(db, 'inventory'), debit: cogs, memo: d.memo }, { account_id: ledger.systemAccount(db, 'cogs'), credit: cogs, memo: d.memo, cost_center_id: cc });
      } else {
        L.push({ account_id: c.account_id, debit: d.total, memo: d.memo });
        if (goods) L.push({ account_id: ledger.systemAccount(db, 'sales_goods'), credit: goods, memo: d.memo, cost_center_id: cc });
        if (services) L.push({ account_id: ledger.systemAccount(db, 'sales_services'), credit: services, memo: d.memo, cost_center_id: cc });
        if (d.vat) L.push({ account_id: ledger.systemAccount(db, 'vat_out'), credit: d.vat, memo: d.memo });
        if (cogs) L.push({ account_id: ledger.systemAccount(db, 'cogs'), debit: cogs, memo: d.memo, cost_center_id: cc }, { account_id: ledger.systemAccount(db, 'inventory'), credit: cogs, memo: d.memo });
      }
      return L;
    },
    afterPost(core, d) {
      const db = core.db;
      for (const m of d._moves || []) inv.move(core, { date: d.date, product_id: m.l.product_id, warehouse_id: d.warehouse_id, qty: m.qty, value: m.value, kind: m.kind, doc_type: 'invoice', doc_id: d.id, line_id: m.l.id });
      db.run('UPDATE sales_invoices SET issue_time=? WHERE id=?', [localTime(core.now()), d.id]);
      if (d.quotation_id) db.run("UPDATE quotations SET status='converted', invoice_id=COALESCE(invoice_id, ?) WHERE id=? AND status<>'cancelled'", [d.id, d.quotation_id]);
      if (d.work_order_id) db.run('UPDATE work_orders SET invoice_id=COALESCE(invoice_id, ?) WHERE id=?', [d.id, d.work_order_id]);
      const c = customer(db, d.customer_id);
      if (c.credit_limit > 0 && d.kind !== 'credit') { const bal = ledger.balance(db, c.account_id); if (bal > c.credit_limit) core.warn('CREDIT_LIMIT', { customer: c.name, limit: c.credit_limit, balance: bal }); }
      require('./zatca').onPosted(core, d.id);
    },
    canCancel() { fail('USE_CREDIT_NOTE'); },
    afterSave(core, id, x, d) {
      const db = core.db; db.run('DELETE FROM sales_invoice_lines WHERE invoice_id=?', [id]);
      for (const l of d._lines) db.run(`INSERT INTO sales_invoice_lines(invoice_id,pos,product_id,ref_line_id,description,unit,unit_factor,width_cm,height_cm,qty,billable_qty,unit_price,disc_pct,line_discount,doc_discount,gross,net,vat_cat,vat_rate,exempt_code,exempt_reason,vat,total)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, l.pos, l.product_id, l.ref_line_id, l.description, l.unit, l.unit_factor, l.width_cm, l.height_cm, l.qty, l.billable_qty, l.unit_price, l.disc_pct, l.line_discount, l.doc_discount, l.gross, l.net, l.vat_cat, l.vat_rate, l.exempt_code, l.exempt_reason, l.vat, l.total]);
    },
    beforeDelete(core, d) { core.db.run('DELETE FROM sales_invoice_lines WHERE invoice_id=?', [d.id]); },
  };
}
function localTime(dt) { return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`; }

/** Load a sales document with lines, payments, notes and ZATCA state. */
function getInvoice(core, id) {
  const db = core.db; const docs = require('./docs');
  const d = db.get(`SELECT s.*, c.code customer_code, c.name customer_name, c.name_en customer_name_en, w.name warehouse_name, r.number ref_number, r.date ref_date, q.number qt_number, wo.number wo_number
    FROM sales_invoices s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN warehouses w ON w.id=s.warehouse_id LEFT JOIN sales_invoices r ON r.id=s.ref_invoice_id
    LEFT JOIN quotations q ON q.id=s.quotation_id LEFT JOIN work_orders wo ON wo.id=s.work_order_id WHERE s.id=?`, [V.id(id, 'id')]) || fail('NOT_FOUND');
  d.buyer = d.buyer_json ? JSON.parse(d.buyer_json) : {};
  d.lines = db.all('SELECT l.*, p.sku, p.barcode, p.name_en product_name_en, p.type product_type FROM sales_invoice_lines l LEFT JOIN products p ON p.id=l.product_id WHERE invoice_id=? ORDER BY pos', [d.id]);
  if (d.status === 'posted' && d.kind !== 'credit') Object.assign(d, (({ paid, credited, remaining }) => ({ paid, credited, remaining }))(docs.invoiceRemaining(db, d.id)));
  d.payments = db.all("SELECT r.id, r.number, r.date, a.amount, r.method FROM receipt_allocations a JOIN receipts r ON r.id=a.receipt_id WHERE a.invoice_id=? AND r.status='posted' ORDER BY r.date", [d.id]);
  d.notes_list = db.all("SELECT id, number, date, kind, total, status, reason FROM sales_invoices WHERE ref_invoice_id=? AND status<>'draft' ORDER BY id", [d.id]);
  d.zatca = db.get('SELECT id, uuid, icv, pih, hash, qr, status, attempts, last_attempt, response, done_at FROM zatca_docs WHERE invoice_id=?', [d.id]) || null;
  if (d.zatca && d.zatca.response) { try { d.zatca.response = JSON.parse(d.zatca.response); } catch (_) { /* keep text */ } }
  d.pay_status = d.status !== 'posted' || d.kind === 'credit' ? null : d.remaining <= 0 ? 'paid' : d.paid + d.credited > 0 ? 'partial' : (d.due_date && d.due_date < core.today() ? 'overdue' : 'unpaid');
  return d;
}
function listInvoices(core, x = {}) {
  V.obj(x); const db = core.db; const docs = require('./docs'); const w = []; const p = [];
  if (x.kind) { w.push('s.kind=?'); p.push(V.oneOf(x.kind, ['invoice', 'credit', 'debit'], 'kind')); }
  if (x.kinds) { const ks = V.arr(x.kinds, 'kinds', { max: 3 }).map(k => V.oneOf(k, ['invoice', 'credit', 'debit'], 'kind')); w.push(`s.kind IN (${ks.map(() => '?').join(',')})`); p.push(...ks); }
  if (x.inv_type) { w.push('s.inv_type=?'); p.push(V.oneOf(x.inv_type, ['standard', 'simplified'], 'inv_type')); }
  if (x.status) { w.push('s.status=?'); p.push(V.oneOf(x.status, ['draft', 'posted', 'cancelled'], 'status')); }
  if (x.customer_id) { w.push('s.customer_id=?'); p.push(V.id(x.customer_id, 'customer_id')); }
  if (x.from) { w.push('s.date>=?'); p.push(V.date(x.from, 'from')); }
  if (x.to) { w.push('s.date<=?'); p.push(V.date(x.to, 'to')); }
  if (x.zatca) { w.push('z.status=?'); p.push(String(x.zatca)); }
  if (x.q) { const l = '%' + V.str(x.q, 'q', { max: 60 }) + '%'; w.push('(s.number LIKE ? OR s.buyer_name LIKE ? OR c.name LIKE ? OR s.memo LIKE ?)'); p.push(l, l, l, l); }
  const rows = db.all(`SELECT s.*, c.name customer_name, c.code customer_code, r.number ref_number, z.status zstatus FROM sales_invoices s LEFT JOIN customers c ON c.id=s.customer_id
    LEFT JOIN sales_invoices r ON r.id=s.ref_invoice_id LEFT JOIN zatca_docs z ON z.invoice_id=s.id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY s.date DESC, s.id DESC LIMIT 2000`, p);
  for (const r of rows) if (r.status === 'posted' && r.kind !== 'credit') { const rr = docs.invoiceRemaining(db, r.id); r.paid = rr.paid; r.credited = rr.credited; r.remaining = rr.remaining; r.pay_status = rr.remaining <= 0 ? 'paid' : rr.paid + rr.credited > 0 ? 'partial' : (r.due_date && r.due_date < core.today() ? 'overdue' : 'unpaid'); }
  if (x.pay_status) return rows.filter(r => r.pay_status === x.pay_status);
  return rows;
}
/** Build (and optionally post) a full credit note reversing an invoice (Saudi practice: an issued tax invoice is cancelled by a credit note). */
function creditFull(core, invoiceId, { reason, reason_code = 'cancel', date, post = true } = {}) {
  const docs = require('./docs'); const db = core.db;
  return db.tx(() => {
    const d = getInvoice(core, invoiceId);
    if (d.kind !== 'invoice' || d.status !== 'posted') fail('BAD_REFERENCE');
    if (db.val("SELECT COUNT(*) FROM sales_invoices WHERE ref_invoice_id=? AND kind='credit' AND status='posted'", [d.id])) fail('ALREADY_CREDITED');
    const x = { kind: 'credit', ref_invoice_id: d.id, customer_id: d.customer_id, buyer_name: d.buyer_name, date: date || core.today(), reason: V.str(reason, 'reason', { req: true, max: 300 }), reason_code,
      warehouse_id: d.warehouse_id, restock: 1, payment_means: d.payment_means, doc_discount: d.doc_discount_pct ? 0 : d.doc_discount, doc_discount_pct: d.doc_discount_pct, cost_center_id: d.cost_center_id,
      lines: d.lines.map(l => ({ product_id: l.product_id, ref_line_id: l.id, description: l.description, unit: l.unit, width_cm: l.width_cm, height_cm: l.height_cm, qty: l.qty, unit_price: l.unit_price, disc_pct: l.disc_pct, line_discount: l.disc_pct ? 0 : l.line_discount, vat_cat: l.vat_cat, exempt_code: l.exempt_code })) };
    const id = docs.saveDraft(core, 'invoice', x);
    return post ? docs.post(core, 'invoice', id) : { id };
  });
}

module.exports = { PAYMENT_MEANS, NOTE_REASONS, VAT_ID, saveCustomer, walkIn, listCustomers, customer, customerProfile, openInvoices, unallocatedCredit, computeDoc, lineInput, register, getInvoice, listInvoices, creditFull, codeFor };
