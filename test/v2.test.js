'use strict';
// v2 core: VAT & discounts, credit notes, receipt allocations, average cost & COGS, period lock, ZATCA hash/QR/signature, integrity output.
const test = require('node:test'); const assert = require('node:assert/strict'); const crypto = require('crypto');
const { C, fresh, salesSetup, bal } = require('./helpers');
const fx = require('./fixtures/zatca-dev-ccsid.json');

const sys = (core, k) => C.ledger.systemAccount(core.db, k);
const inv = (core, x) => C.docs.create(core, 'invoice', { date: '2026-12-25', customer_id: core.cust, ...x });
const row = (core, id) => core.db.get('SELECT * FROM sales_invoices WHERE id=?', [id]);
const lines = (core, id) => core.db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=? ORDER BY pos', [id]);
async function setup() { return salesSetup(await fresh()); }

test('VAT: per-line 15% half-up, zero-rated and exempt lines carry no VAT, totals = taxable + VAT', async () => {
  const core = await setup();
  const r = inv(core, { lines: [
    { description: 'A', qty: 3000, unit_price: 333 },          // 9.99 → VAT 1.4985 → 1.50
    { description: 'B', qty: 1000, unit_price: 10000, vat_cat: 'Z', exempt_code: 'VATEX-SA-32' },
    { description: 'C', qty: 1000, unit_price: 5000, vat_cat: 'E', exempt_code: 'VATEX-SA-29' },
  ] });
  const d = row(core, r.id); const L = lines(core, r.id);
  assert.deepEqual(L.map(l => l.vat), [150, 0, 0]);
  assert.equal(d.taxable, 999 + 10000 + 5000); assert.equal(d.vat, 150); assert.equal(d.total, d.taxable + d.vat);
  assert.equal(-bal(core, sys(core, 'vat_out')), 150);
});

test('discounts: line % + document amount allocated by largest remainder, never more than the base', async () => {
  const S = C.sales;
  const t = S.computeDoc([{ qty: 1000, unit_price: 10000, disc_pct: 1000 }, { qty: 1000, unit_price: 3333 }, { qty: 1000, unit_price: 3333 }], { doc_discount: 100 }, 1500);
  assert.equal(t.lines[0].line_discount, 1000);
  assert.equal(t.lines.reduce((a, l) => a + l.doc_discount, 0), 100);         // exact allocation
  assert.deepEqual(t.lines.map(l => l.doc_discount), [58, 21, 21]);            // 9000:3333:3333 shares
  assert.equal(t.taxable, 9000 + 3333 + 3333 - 100);
  assert.equal(t.vat, t.lines.reduce((a, l) => a + l.vat, 0));
  const pct = S.computeDoc([{ qty: 1000, unit_price: 10000 }], { doc_discount_pct: 2500 }, 1500);
  assert.equal(pct.doc_discount, 2500); assert.equal(pct.vat, 1125);
  assert.throws(() => S.computeDoc([{ qty: 1000, unit_price: 100 }], { doc_discount: 101 }, 1500), e => e.code === 'DISCOUNT_TOO_LARGE');
});

test('credit note: reduces remaining, reverses VAT and restocks at original cost; over-credit refused', async () => {
  const core = await setup();
  const r = inv(core, { warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 10000, unit_price: 18000 }] });
  const L = lines(core, r.id)[0];
  const vatBefore = -bal(core, sys(core, 'vat_out')); const stockBefore = C.inventory.stockOf(core.db, core.pAcr);
  const cn = C.docs.create(core, 'invoice', { kind: 'credit', ref_invoice_id: r.id, customer_id: core.cust, date: '2026-12-26', reason: 'return', reason_code: 'return', restock: 1,
    lines: [{ product_id: core.pAcr, ref_line_id: L.id, qty: 4000, unit_price: 18000 }] });
  const c = row(core, cn.id);
  assert.equal(c.total, 4 * 18000 * 1.15);
  assert.equal(-bal(core, sys(core, 'vat_out')), vatBefore - c.vat);
  assert.equal(C.docs.invoiceRemaining(core.db, r.id).remaining, row(core, r.id).total - c.total);
  const st = C.inventory.stockOf(core.db, core.pAcr);
  assert.equal(st.qty - stockBefore.qty, 4000); assert.equal(st.value - stockBefore.value, Math.round(L.cost * 4 / 10));
  assert.throws(() => C.docs.create(core, 'invoice', { kind: 'credit', ref_invoice_id: r.id, customer_id: core.cust, date: '2026-12-26', reason: 'x', restock: 0,
    lines: [{ description: 'too much', qty: 1000, unit_price: 200000 }] }));
});

test('receipt allocations: partial + full allocation, over-allocation refused, customer account credited', async () => {
  const core = await setup();
  const a = inv(core, { lines: [{ description: 'A', qty: 1000, unit_price: 10000 }] }); // 115.00
  const b = inv(core, { lines: [{ description: 'B', qty: 1000, unit_price: 20000 }] }); // 230.00
  const acc = core.db.val('SELECT account_id FROM customers WHERE id=?', [core.cust]);
  const before = bal(core, acc);
  C.docs.create(core, 'receipt', { date: '2026-12-25', box_id: core.box1, source: 'customer', customer_id: core.cust, amount: 20000, allocations: [{ invoice_id: a.id, amount: 11500 }, { invoice_id: b.id, amount: 8500 }] });
  assert.equal(C.docs.invoiceRemaining(core.db, a.id).remaining, 0);
  assert.equal(C.docs.invoiceRemaining(core.db, b.id).remaining, 23000 - 8500);
  assert.equal(before - bal(core, acc), 20000);
  assert.throws(() => C.docs.create(core, 'receipt', { date: '2026-12-25', box_id: core.box1, source: 'customer', customer_id: core.cust, amount: 1000, allocations: [{ invoice_id: b.id, amount: 1001 }] }), e => e.code === 'ALLOC_EXCEEDS');
});

test('average cost & COGS: weighted average across receipts, COGS = qty × avg, inventory account = stock value', async () => {
  const core = await setup(); // opening: 100 sheets @ 90.00
  C.docs.create(core, 'stock', { date: '2026-02-01', kind: 'opening', warehouse_id: core.wh2, lines: [{ product_id: core.pAcr, qty: 50000, unit_cost: 12000 }] }); // 50 @ 120.00
  const s0 = C.inventory.stockOf(core.db, core.pAcr);
  assert.equal(s0.qty, 150000); assert.equal(s0.value, 900000 + 600000);              // avg 100.00
  const r = inv(core, { warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 30000, unit_price: 18000 }] });
  const d = row(core, r.id);
  assert.equal(d.cogs, 300000);                                                         // 30 × 100.00
  assert.equal(bal(core, sys(core, 'cogs')), 300000);
  assert.equal(bal(core, sys(core, 'inventory')), C.inventory.stockOf(core.db, core.pAcr).value + C.inventory.stockOf(core.db, core.pInk).value);
  assert.throws(() => inv(core, { warehouse_id: core.wh2, lines: [{ product_id: core.pAcr, qty: 60000, unit_price: 18000 }] }), e => e.code === 'INSUFFICIENT_STOCK');
});

test('period lock: posting into a locked month fails, lock order enforced, unlock re-allows', async () => {
  const core = await setup();
  C.gl.ensureYear(core, '2026-12-01');
  const ps = core.db.all("SELECT p.* FROM fiscal_periods p JOIN fiscal_years y ON y.id=p.year_id WHERE y.name='2026' ORDER BY start_date");
  assert.throws(() => C.gl.setPeriodLock(core, ps[1].id, true), e => e.code === 'LOCK_ORDER');
  for (const p of ps.slice(0, 11)) C.gl.setPeriodLock(core, p.id, true);              // Jan..Nov locked
  assert.throws(() => inv(core, { date: '2026-11-30', lines: [{ description: 'x', qty: 1000, unit_price: 100 }] }), e => e.code === 'PERIOD_LOCKED');
  assert.ok(inv(core, { date: '2026-12-01', lines: [{ description: 'x', qty: 1000, unit_price: 100 }] }).id);
  assert.throws(() => C.gl.setPeriodLock(core, ps[9].id, false), e => e.code === 'UNLOCK_ORDER');
  C.gl.setPeriodLock(core, ps[10].id, false);
  assert.ok(inv(core, { date: '2026-11-30', lines: [{ description: 'x', qty: 1000, unit_price: 100 }] }).id);
});

test('ZATCA phase 1: hash = c14n hash of stored XML, PIH chain, 5-tag QR TLV round trip', async () => {
  const core = await setup();
  const a = inv(core, { lines: [{ description: 'A', qty: 1000, unit_price: 10000 }] });
  const b = inv(core, { inv_type: 'simplified', customer_id: null, lines: [{ description: 'B', qty: 2000, unit_price: 2500 }] });
  const [da, db] = [a.id, b.id].map(id => core.db.get('SELECT * FROM zatca_docs WHERE invoice_id=?', [id]));
  assert.equal(require('../src/core/zatca/c14n').invoiceHash(da.xml), da.hash);
  assert.equal(da.pih, require('../src/core/zatca/ubl').FIRST_PIH); assert.equal(db.pih, da.hash); assert.equal(db.icv, da.icv + 1);
  const q = require('../src/core/zatca/qr').decode(da.qr);
  const s = row(core, a.id);
  assert.deepEqual(Object.keys(q).map(Number), [1, 2, 3, 4, 5]);
  assert.equal(q[2], '310245678900003'); assert.equal(q[4], (s.total / 100).toFixed(2)); assert.equal(q[5], (s.vat / 100).toFixed(2));
  assert.match(q[3], /^2026-12-25T\d\d:\d\d:\d\d$/);
  const qr = require('../src/core/zatca/qr');
  assert.deepEqual(qr.decode(qr.encode(['مطبعة', '3', 'x', '1.00', '0.15'])), { 1: 'مطبعة', 2: '3', 3: 'x', 4: '1.00', 5: '0.15' });
  assert.throws(() => qr.encode(['x'.repeat(256)]));
});

test('ZATCA phase 2 signing (sandbox CSID fixture): stable hash, ECDSA verifies with the certificate, 9-tag QR for simplified', async () => {
  const ubl = require('../src/core/zatca/ubl'); const zc = require('../src/core/zatca/crypto'); const qr = require('../src/core/zatca/qr'); const { invoiceHash } = require('../src/core/zatca/c14n');
  const core = await setup();
  const certB64 = zc.tokenToCert(fx.token); const ci = zc.certInfo(certB64);
  for (const simplified of [false, true]) {
    const doc = { number: 'T-1', uuid: crypto.randomUUID(), issueDate: '2026-12-25', issueTime: '10:00:00', kind: 'invoice', simplified, icv: 1, pih: ubl.FIRST_PIH,
      seller: C.zatca.seller(core), buyer: simplified ? {} : { name: 'B', vat_no: '399999999800003', street: 'S', building_no: '1234', district: 'D', city: 'R', postal_code: '12345', country: 'SA' },
      supplyDate: '2026-12-25', paymentMeans: '10', lines: [{ name: 'L', unit: 'piece', qty: 1000, price: 10000, discount: 0, net: 10000, vat: 1500, total: 11500, cat: 'S', rate: 1500 }], taxable: 10000, vat: 1500, total: 11500 };
    const r = ubl.sign(ubl.build(doc), { certB64, privateKeyPem: fx.privateKeyPem, doc, signingTime: '2026-12-25T10:00:00' });
    assert.equal(invoiceHash(r.xml), r.hash);
    assert.ok(zc.verifyHash(r.hash, r.signature, certB64), 'signature verifies with certificate public key');
    const q = qr.decode(r.qr);
    assert.equal(Object.keys(q).length, simplified ? 9 : 8);
    assert.equal(q[6], r.hash); assert.equal(q[7], r.signature);
    assert.ok(Buffer.from(q[8]).equals(ci.publicKeyDer));
    if (simplified) assert.ok(Buffer.from(q[9]).equals(ci.signature));
    assert.ok(r.xml.includes(`<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${r.qr}</cbc:EmbeddedDocumentBinaryObject>`));
  }
});

test('integrity: structured output (ok, checks[name, ok, detail, v, items, count], at) and detects a tampered balance', async () => {
  const core = await setup();
  inv(core, { warehouse_id: core.wh1, lines: [{ product_id: core.pAcr, qty: 1000, unit_price: 18000 }] });
  const r = C.integrity.integrity(core);
  assert.equal(r.ok, true, JSON.stringify(r.checks.filter(c => !c.ok)));
  assert.ok(r.checks.length >= 15); assert.ok(r.at);
  for (const c of r.checks) { assert.equal(typeof c.name, 'string'); assert.equal(typeof c.ok, 'boolean'); assert.ok(Array.isArray(c.items)); assert.equal(typeof c.count, 'number'); assert.equal(typeof c.v, 'object'); }
  assert.deepEqual(Object.keys(r.checks.find(c => c.name === 'trial_balance_zero').v).sort(), ['credit', 'debit', 'diff']);
  core.db.run("INSERT INTO stock_moves(date,product_id,warehouse_id,qty,value,kind,doc_type,doc_id,created_at) VALUES ('2026-12-25',?,?,1000,9000,'adjustment','stock',999,'2026-12-25')", [core.pAcr, core.wh1]); // stock without a ledger entry
  const bad = C.integrity.integrity(core);
  assert.equal(bad.ok, false); const f = bad.checks.filter(c => !c.ok); assert.ok(f.length && f.every(c => c.detail));
});
