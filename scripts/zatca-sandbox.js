#!/usr/bin/env node
// ZATCA developer-portal (sandbox) end-to-end run against a seeded temporary DB.
//   node scripts/zatca-sandbox.js [out.json]
// Steps: compliance CSID (OTP 123345) → 6 compliance checks (standard/simplified × invoice/credit/debit) → production CSID →
// phase 2 on → post a standard invoice (clearance) and a simplified invoice (reporting) through the real queue.
// The sandbox is a test gateway: passing here is NOT a certification.
'use strict';
const fs = require('fs'); const path = require('path');
const { C, fresh, salesSetup } = require('../test/helpers');

const SANDBOX_VAT = '399999999900003';
const OTP = process.env.ZATCA_OTP || '123345';
const out = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'out', 'v2', 'zatca-sandbox.json'));
const log = []; const step = (name, x) => { const r = { step: name, at: new Date().toISOString(), ...x }; log.push(r); console.log(JSON.stringify(r, null, 1)); return r; };

(async () => {
  const core = salesSetup(await fresh({ date: new Date().toISOString().slice(0, 19) }));
  // The developer portal always issues the same sample production CSID (seller VAT 399999999900003), and clearance/reporting
  // only accept invoices whose seller VAT matches the certificate — so the sandbox run uses that VAT for the seller.
  core.setSetting('company', { ...core.settings().company, vat_no: SANDBOX_VAT });
  const Z = C.zatca; let ok = true;
  try {
    const egs = await Z.onboard(core, { env: 'developer', otp: OTP });
    step('compliance_csid', { http: 200, ok: true, request_id: egs.ccsid_request_id, status: egs.status });
  } catch (e) { step('compliance_csid', { ok: false, error: e.code || String(e), params: e.params }); ok = false; }
  if (ok) {
    const c = await Z.complianceChecks(core);
    for (const r of c.results) step('compliance_' + r.type, { http: r.http, state: r.state, status: r.status, warnings: r.warnings, errors: r.errors });
    ok = c.passed;
  }
  if (ok) {
    try { const e = await Z.production(core); step('production_csid', { http: 200, ok: true, status: e.status, expires: e.pcsid_expires }); } catch (e) { step('production_csid', { ok: false, error: e.code, params: e.params }); ok = false; }
  }
  if (ok) {
    Z.setSettings(core, { phase: 2, auto_submit: true });
    const std = C.docs.create(core, 'invoice', { date: core.today(), inv_type: 'standard', customer_id: core.cust, payment_means: '30', supply_date: core.today(),
      lines: [{ product_id: core.pDesign, qty: 1000, unit_price: 150000 }, { description: 'طباعة بنر فلكس', unit: 'm2', qty: 6000, unit_price: 4500 }] });
    const simp = C.docs.create(core, 'invoice', { date: core.today(), inv_type: 'simplified', payment_means: '10', lines: [{ description: 'كروت شخصية', unit: 'piece', qty: 500000, unit_price: 25 }] });
    const ids = core.db.all('SELECT id FROM zatca_docs WHERE invoice_id IN (?,?) ORDER BY icv', [std.id, simp.id]).map(r => r.id);
    for (const r of await Z.processQueue(core, { ids })) step(r.invoice_id === std.id ? 'clearance_standard' : 'reporting_simplified', { number: r.number, state: r.state, warnings: r.warnings, errors: r.errors,
      http: JSON.parse(core.db.val('SELECT response FROM zatca_docs WHERE id=?', [r.id]) || '{}').http });
  }
  const pass = log.length >= 10 && log.every(r => r.ok !== false && !['rejected', 'retry', 'offline'].includes(r.state) && !(r.errors || []).length);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ env: 'developer-portal', url: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal', seller_vat: SANDBOX_VAT, otp: OTP, ran_at: new Date().toISOString(), pass, steps: log }, null, 2));
  console.log(pass ? 'SANDBOX: ALL STEPS PASSED' : 'SANDBOX: FAILURES', '→', out);
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
