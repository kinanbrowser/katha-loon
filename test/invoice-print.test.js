'use strict';
// Item 11: invoice prints carry every field ZATCA asks for. Standard (B2B): seller + buyer name/VAT/CR/national address, number,
// issue date+time, supply date, lines (qty, unit, price, taxable, VAT rate, VAT, total), totals, currency, QR.
// Simplified: buyer printed when a customer is chosen, or a walk-in has a typed name/phone; never the placeholder "cash customer".
const test = require('node:test'); const assert = require('node:assert/strict'); const path = require('path');
const { C, fresh, salesSetup } = require('./helpers');
const P2 = require('../src/core/print2'); const qr = require('../src/core/zatca/qr');
const ctxOf = (core, x = {}) => ({ lang: 'ar', settings: core.settings(), fontDir: path.join(__dirname, '..', 'src', 'renderer', 'fonts'), today: core.today(), time: '10:30', userName: 'admin', paper: null, format: 'a4', ...x });
const text = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const inv = (core, x) => C.docs.create(core, 'invoice', { date: '2026-12-25', lines: [{ description: 'لوحة إعلانية', qty: 2000, unit_price: 10000 }], ...x });

test('standard invoice A4: all mandatory seller/buyer/doc/line/total fields + QR (5 tags decode to the totals)', async () => {
  const core = salesSetup(await fresh());
  const r = inv(core, { customer_id: core.cust, supply_date: '2026-12-24' }); const d = C.sales.getInvoice(core, r.id);
  const h = P2.invoice(ctxOf(core), d); const s = text(h);
  for (const v of ['فاتورة ضريبية', 'مطبعة الرؤية', '310245678900003', '1010123456', '2322', 'طريق الملك فهد', 'العليا', 'الرياض', '12211', '7788',
    'شركة الأفق التجارية', '399999999800003', '1010987654', '4521', 'شارع التحلية', 'السليمانية', '12245', '1234', d.number, '2026/12/25', '2026/12/24',
    'لوحة إعلانية', '200.00', '230.00', '30.00', '15', 'ر.س']) assert.ok(s.includes(v), `standard print lacks "${v}"`);
  assert.ok(d.issue_time && s.includes(d.issue_time), 'issue time printed');
  assert.match(h, /<svg[^>]*>/, 'QR printed');
  const q = qr.decode(d.zatca.qr);
  assert.equal(q[1], core.settings().company.name_ar); assert.equal(q[2], '310245678900003'); assert.equal(q[4], '230.00'); assert.equal(q[5], '30.00');
});

test('simplified invoice: chosen customer prints buyer name (+VAT); A4, 80 mm and 58 mm', async () => {
  const core = salesSetup(await fresh());
  const r = inv(core, { inv_type: 'simplified', customer_id: core.cust }); const d = C.sales.getInvoice(core, r.id);
  for (const ctx of [ctxOf(core), ctxOf(core, { format: 'thermal', width: 80 }), ctxOf(core, { format: 'thermal', width: 58 })]) {
    const s = text(ctx.format === 'thermal' ? P2.thermal(ctx, d) : P2.invoice(ctx, d));
    assert.ok(s.includes('فاتورة ضريبية مبسطة'), 'simplified title'); assert.ok(s.includes('شركة الأفق التجارية'), `buyer name on ${ctx.format}${ctx.width || ''}`);
    assert.ok(s.includes('399999999800003'), `buyer VAT on ${ctx.format}${ctx.width || ''}`);
  }
});

test('simplified walk-in: typed buyer name + phone print; plain walk-in prints no buyer block', async () => {
  const core = salesSetup(await fresh());
  const a = C.sales.getInvoice(core, inv(core, { inv_type: 'simplified', customer_id: null, buyer_name: 'أبو خالد', buyer_phone: '0551234567' }).id);
  for (const s of [text(P2.invoice(ctxOf(core), a)), text(P2.thermal(ctxOf(core, { format: 'thermal', width: 80 }), a))]) { assert.ok(s.includes('أبو خالد')); assert.ok(s.includes('0551234567')); }
  const b = C.sales.getInvoice(core, inv(core, { inv_type: 'simplified', customer_id: null }).id);
  assert.ok(!text(P2.invoice(ctxOf(core), b)).includes('المشتري'), 'no buyer card for an anonymous walk-in');
  assert.ok(!text(P2.thermal(ctxOf(core, { format: 'thermal', width: 80 }), b)).includes('عميل نقدي'), 'placeholder name not printed');
});

test('credit note prints the original invoice reference and the reason', async () => {
  const core = salesSetup(await fresh());
  const r = inv(core, { customer_id: core.cust });
  const cn = C.docs.create(core, 'invoice', { kind: 'credit', ref_invoice_id: r.id, customer_id: core.cust, date: '2026-12-26', reason: 'مرتجع جزئي', reason_code: 'return', restock: 0, lines: [{ description: 'لوحة إعلانية', qty: 1000, unit_price: 10000 }] });
  const d = C.sales.getInvoice(core, cn.id); const s = text(P2.invoice(ctxOf(core), d));
  assert.ok(s.includes('إشعار دائن')); assert.ok(s.includes(C.sales.getInvoice(core, r.id).number)); assert.ok(s.includes('مرتجع جزئي'));
});
