'use strict';
// ZATCA e-invoicing orchestration.
//  Phase 1: every posted sales document gets a 5-tag QR (and an unsigned UBL copy) in the same posting transaction.
//  Phase 2 (EGS onboarded): UBL 2.1 XML + ICV + PIH chain + invoice hash + ECDSA/XAdES signature + 9-tag QR, created inside the posting
//  transaction; then standard documents are cleared and simplified ones reported by an offline-tolerant queue with retry/backoff.
const crypto = require('crypto');
const { fail } = require('../errors');
const { V } = require('../validate');
const ubl = require('./ubl');
const zc = require('./crypto');
const qr = require('./qr');
const gw = require('./api');
const { invoiceHash } = require('./c14n');

const ENVS = ['developer', 'simulation', 'production'];
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];

// secrets: main process installs core.secrets = { encrypt(str)->str, decrypt(str)->str } backed by Electron safeStorage
const enc = (core, s) => (core.secrets ? core.secrets.encrypt(s) : 'plain:' + Buffer.from(s).toString('base64'));
const dec = (core, s) => { if (!s) return null; if (s.startsWith('plain:')) return Buffer.from(s.slice(6), 'base64').toString(); if (!core.secrets) fail('ZATCA_KEY_LOCKED'); return core.secrets.decrypt(s); };

function settings(core) { return { phase: 1, env: 'developer', auto_submit: true, ...(core.settings().zatca || {}) }; }
const activeEgs = db => db.get("SELECT * FROM zatca_egs WHERE active=1 ORDER BY id DESC LIMIT 1");

function seller(core) {
  const c = core.settings().company || {};
  return { name: c.name_ar || c.name_en, vat_no: c.vat_no, crn: c.cr, street: c.street, building_no: c.building_no, additional_no: c.additional_no, district: c.district, city: c.city, postal_code: c.postal_code, country: 'SA' };
}
function sellerProblems(core) {
  const s = seller(core); const miss = [];
  if (!s.vat_no || !/^3\d{13}3$/.test(s.vat_no)) miss.push('vat_no');
  if (!s.crn) miss.push('cr');
  for (const f of ['street', 'building_no', 'district', 'city', 'postal_code']) if (!s[f]) miss.push(f);
  if (s.building_no && !/^\d{4}$/.test(s.building_no)) miss.push('building_no');
  if (s.postal_code && !/^\d{5}$/.test(s.postal_code)) miss.push('postal_code');
  return miss;
}

/** Map a posted sales document to the UBL builder input. */
function docFor(core, inv, { icv, pih, uuid }) {
  const db = core.db;
  const ref = inv.ref_invoice_id ? db.get('SELECT number FROM sales_invoices WHERE id=?', [inv.ref_invoice_id]) : null;
  const b = inv.buyer_json ? JSON.parse(inv.buyer_json) : {};
  const walkIn = db.val("SELECT code FROM customers WHERE id=?", [inv.customer_id]) === 'CUS-0000';
  const lines = db.all('SELECT * FROM sales_invoice_lines WHERE invoice_id=? ORDER BY pos', [inv.id]).map(l => ({
    name: l.description, unit: l.unit, qty: l.billable_qty, price: l.unit_price, discount: l.line_discount + l.doc_discount, net: l.net, vat: l.vat, total: l.total,
    cat: l.vat_cat, rate: l.vat_rate, exemptCode: l.exempt_code, exemptReason: l.exempt_reason }));
  return {
    number: inv.number, uuid, issueDate: inv.date, issueTime: inv.issue_time || '00:00:00', kind: inv.kind, simplified: inv.inv_type === 'simplified', icv, pih,
    billingRef: ref ? ref.number : null, instructionNote: inv.reason || inv.reason_code || 'Adjustment',
    seller: seller(core), buyer: walkIn && inv.inv_type === 'simplified' ? (inv.buyer_name && inv.buyer_name !== b.name ? { name: inv.buyer_name } : {}) : { ...b, name: inv.buyer_name || b.name },
    supplyDate: inv.supply_date || inv.date, supplyEndDate: inv.supply_end_date, paymentMeans: inv.payment_means, lines, taxable: inv.taxable, vat: inv.vat, total: inv.total,
  };
}

/** Called inside the posting transaction of every sales document. */
function onPosted(core, invoiceId) {
  const db = core.db; const z = settings(core);
  const inv = db.get('SELECT * FROM sales_invoices WHERE id=?', [invoiceId]);
  const uuid = crypto.randomUUID();
  const egs = z.phase >= 2 ? activeEgs(db) : null;
  if (z.phase >= 2) {
    if (!egs || !['active', 'compliance_passed'].includes(egs.status)) fail('ZATCA_NOT_ONBOARDED');
    const miss = sellerProblems(core); if (miss.length) fail('ZATCA_SELLER_INCOMPLETE', { field: miss[0] });
    const icv = egs.icv + 1; const pih = egs.pih;
    const doc = docFor(core, inv, { icv, pih, uuid });
    const certB64 = zc.tokenToCert(egs.pcsid_token || egs.ccsid_token);
    const r = ubl.sign(ubl.build(doc), { certB64, privateKeyPem: dec(core, egs.private_key_enc), doc, signingTime: core.now().toISOString().slice(0, 19) });
    db.run('UPDATE zatca_egs SET icv=?, pih=?, updated_at=? WHERE id=?', [icv, r.hash, core.nowISO(), egs.id]);
    const status = egs.pcsid_token && z.auto_submit !== false ? 'pending' : 'local';
    db.run('INSERT INTO zatca_docs(invoice_id,egs_id,uuid,icv,pih,hash,qr,xml,status,next_attempt,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [inv.id, egs.id, uuid, icv, pih, r.hash, r.qr, r.xml, status, core.nowISO(), core.nowISO()]);
    db.run('UPDATE sales_invoices SET uuid=?, icv=?, zatca_status=? WHERE id=?', [uuid, icv, status, inv.id]);
    return;
  }
  // Phase 1: local chain + 5-tag QR + unsigned UBL copy (kept for export / later migration)
  const last = db.get('SELECT icv, hash FROM zatca_docs WHERE egs_id IS NULL ORDER BY icv DESC LIMIT 1');
  const icv = last ? last.icv + 1 : 1; const pih = last ? last.hash : ubl.FIRST_PIH;
  const doc = docFor(core, inv, { icv, pih, uuid });
  const xml = ubl.build(doc).replace('__UBL_EXTENSIONS__', '');
  const q = ubl.phase1Qr(doc);
  const hash = invoiceHash(xml.replace('__QR__', q));
  db.run('INSERT INTO zatca_docs(invoice_id,egs_id,uuid,icv,pih,hash,qr,xml,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [inv.id, null, uuid, icv, pih, hash, q, xml.replace('__QR__', q), 'local', core.nowISO()]);
  db.run("UPDATE sales_invoices SET uuid=?, icv=?, zatca_status='local' WHERE id=?", [uuid, icv, inv.id]);
}

// ---------- onboarding (async: network outside transactions) ----------
function egsPublic(e) { if (!e) return null; const { private_key_enc, ccsid_secret_enc, pcsid_secret_enc, ...rest } = e; rest.compliance = e.compliance_json ? JSON.parse(e.compliance_json) : null; delete rest.compliance_json; rest.has_key = !!private_key_enc; rest.has_ccsid = !!e.ccsid_token; rest.has_pcsid = !!e.pcsid_token; return rest; }
function status(core) {
  const db = core.db; const z = settings(core);
  const counts = Object.fromEntries(db.all('SELECT status, COUNT(*) n FROM zatca_docs GROUP BY status').map(r => [r.status, r.n]));
  const overdue = db.val("SELECT COUNT(*) FROM zatca_docs d JOIN sales_invoices s ON s.id=d.invoice_id WHERE d.status='pending' AND s.inv_type='simplified' AND d.created_at < ?", [new Date(core.now().getTime() - 20 * 3600e3).toISOString()]);
  return { settings: z, egs: egsPublic(activeEgs(db)), history: db.all('SELECT id, env, name, serial, status, created_at, pcsid_expires, active FROM zatca_egs ORDER BY id DESC LIMIT 10'), counts, overdue, seller_missing: sellerProblems(core) };
}
function csrConfig(core, x, env) {
  const c = core.settings().company || {};
  const serial = V.str(x.serial, 'serial', { max: 100 }) || `1-AdShop|2-${x.version || '2.0.0'}|3-${crypto.randomUUID()}`;
  if (!/^1-[^|]+\|2-[^|]+\|3-[^|]+$/.test(serial)) fail('INVALID_CHOICE', { field: 'serial' });
  return { env, commonName: V.str(x.name, 'name', { max: 64 }) || `TST-${(c.vat_no || '').slice(0, 10)}-${c.vat_no}`, serialNumber: serial, vatNumber: c.vat_no,
    orgUnit: V.str(x.org_unit, 'org_unit', { max: 64 }) || (c.vat_no && c.vat_no[10] === '1' ? c.vat_no.slice(0, 10) : (c.city || 'Main Branch')), orgName: c.name_ar || c.name_en,
    country: 'SA', invoiceType: '1100', location: V.str(x.location, 'location', { max: 120 }) || [c.building_no, c.street, c.city].filter(Boolean).join(' '), industry: V.str(x.industry, 'industry', { max: 64 }) || 'Advertising & Printing' };
}
/** Step 1: keys + CSR + compliance CSID with the OTP from the Fatoora portal. */
async function onboard(core, x, deps = {}) {
  V.obj(x); const db = core.db;
  const env = V.oneOf(x.env, ENVS, 'env'); const otp = V.str(x.otp, 'otp', { req: true, max: 10 });
  if (!/^\d{6}$/.test(otp)) fail('BAD_OTP', { field: 'otp' });
  const miss = sellerProblems(core); if (miss.length) fail('ZATCA_SELLER_INCOMPLETE', { field: miss[0] });
  const cfg = csrConfig(core, x, env);
  const keys = zc.generateKeyPair();
  const csr = zc.buildCsr(cfg, keys.privateKeyPem);
  const r = await gw.complianceCsid(env, csr.base64, otp, deps);
  if (!r.ok || !r.data || !r.data.binarySecurityToken) {
    db.tx(() => core.audit('zatca_onboard_failed', 'zatca', null, { env, status: r.status, data: r.data }));
    fail('ZATCA_GATEWAY', { status: r.status, message: JSON.stringify(r.data || {}).slice(0, 300) });
  }
  return db.tx(() => {
    db.run('UPDATE zatca_egs SET active=0');
    const id = db.insert(`INSERT INTO zatca_egs(env,name,serial,csr,private_key_enc,public_key,ccsid_token,ccsid_secret_enc,ccsid_request_id,status,icv,pih,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [env, cfg.commonName, cfg.serialNumber, csr.pem, enc(core, keys.privateKeyPem), keys.publicKeyDer.toString('base64'), r.data.binarySecurityToken,
      enc(core, r.data.secret), String(r.data.requestID), 'compliance', 0, ubl.FIRST_PIH, core.nowISO()]);
    const z = settings(core); core.setSetting('zatca', { ...z, env });
    core.audit('zatca_onboard', 'zatca', id, { env, serial: cfg.serialNumber, request_id: r.data.requestID });
    return egsPublic(db.get('SELECT * FROM zatca_egs WHERE id=?', [id]));
  });
}
// Each EGS unit keeps its own ICV counter and PIH chain (first document: base64(hex(sha256('0')))).
/** Step 2: the six compliance documents required for invoice type 1100 (standard & simplified: invoice, credit, debit). */
async function complianceChecks(core, deps = {}) {
  const db = core.db; const egs = activeEgs(db) || fail('ZATCA_NOT_ONBOARDED');
  if (!egs.ccsid_token) fail('ZATCA_NOT_ONBOARDED');
  const auth = { token: egs.ccsid_token, secret: dec(core, egs.ccsid_secret_enc) };
  const certB64 = zc.tokenToCert(egs.ccsid_token); const key = dec(core, egs.private_key_enc);
  const s = seller(core); const today = core.today(); const time = '10:00:00';
  // BR-CUSTOM-VALIDATION-01: the test buyer's VAT must differ from the seller's
  const buyerVat = s.vat_no === '399999999800003' ? '399999999900003' : '399999999800003';
  const buyer = { name: 'شركة عميل اختبار الامتثال', vat_no: buyerVat, street: 'طريق الملك فهد', building_no: '1234', additional_no: '5678', district: 'العليا', city: 'الرياض', postal_code: '12211', country: 'SA' };
  const lines = [{ name: 'طباعة بنر فلكس', unit: 'm2', qty: 6000, price: 4500, discount: 2700, net: 24300, vat: 3645, total: 27945, cat: 'S', rate: 1500 }, { name: 'تصميم هوية', unit: 'piece', qty: 1000, price: 100000, discount: 0, net: 100000, vat: 15000, total: 115000, cat: 'S', rate: 1500 }];
  const results = []; let pih = ubl.FIRST_PIH; let icv = 0;
  for (const simplified of [false, true]) for (const kind of ['invoice', 'credit', 'debit']) {
    icv++;
    const doc = { number: `CMP-${simplified ? 'S' : 'B'}-${kind}`, uuid: crypto.randomUUID(), issueDate: today, issueTime: time, kind, simplified, icv, pih, billingRef: `CMP-${simplified ? 'S' : 'B'}-invoice`,
      instructionNote: 'Compliance test', seller: s, buyer: simplified ? { name: 'عميل نقدي' } : buyer, supplyDate: today, paymentMeans: '10', lines, taxable: 124300, vat: 18645, total: 142945 };
    const r = ubl.sign(ubl.build(doc), { certB64, privateKeyPem: key, doc, signingTime: core.now().toISOString().slice(0, 19) });
    const res = await gw.complianceCheck(egs.env, auth, { hash: r.hash, uuid: doc.uuid, xml: r.xml }, deps);
    const o = gw.outcome(res);
    results.push({ type: `${simplified ? 'simplified' : 'standard'}_${kind}`, http: res.status, state: o.state, status: o.status, warnings: o.warnings, errors: o.errors });
    pih = r.hash;
  }
  const passed = results.every(r => ['passed', 'cleared', 'reported', 'warning'].includes(r.state) && !r.errors.length);
  db.tx(() => {
    db.run('UPDATE zatca_egs SET compliance_json=?, status=?, updated_at=? WHERE id=?', [JSON.stringify({ at: core.nowISO(), results }), passed ? 'compliance_passed' : 'compliance', core.nowISO(), egs.id]);
    core.audit('zatca_compliance', 'zatca', egs.id, { passed, results: results.map(r => `${r.type}:${r.state}`) });
  });
  return { passed, results };
}
/** Step 3: production CSID (after the compliance checks passed). */
async function production(core, deps = {}) {
  const db = core.db; const egs = activeEgs(db) || fail('ZATCA_NOT_ONBOARDED');
  if (egs.status !== 'compliance_passed' && egs.status !== 'active') fail('ZATCA_COMPLIANCE_PENDING');
  const r = await gw.productionCsid(egs.env, { token: egs.ccsid_token, secret: dec(core, egs.ccsid_secret_enc) }, egs.ccsid_request_id, deps);
  if (!r.ok || !r.data || !r.data.binarySecurityToken) fail('ZATCA_GATEWAY', { status: r.status, message: JSON.stringify(r.data || {}).slice(0, 300) });
  let expires = null; try { expires = new Date(zc.certInfo(zc.tokenToCert(r.data.binarySecurityToken)).notAfter).toISOString(); } catch (_) { /* */ }
  return db.tx(() => {
    db.run("UPDATE zatca_egs SET pcsid_token=?, pcsid_secret_enc=?, pcsid_expires=?, status='active', updated_at=? WHERE id=?", [r.data.binarySecurityToken, enc(core, r.data.secret), expires, core.nowISO(), egs.id]);
    core.audit('zatca_production_csid', 'zatca', egs.id, { request_id: r.data.requestID, expires });
    return egsPublic(db.get('SELECT * FROM zatca_egs WHERE id=?', [egs.id]));
  });
}
/** Renewal of the production CSID (new CSR with the same key, OTP from the portal). */
async function renew(core, x, deps = {}) {
  V.obj(x); const db = core.db; const egs = activeEgs(db) || fail('ZATCA_NOT_ONBOARDED');
  if (!egs.pcsid_token) fail('ZATCA_NOT_ONBOARDED');
  const otp = V.str(x.otp, 'otp', { req: true, max: 10 }); if (!/^\d{6}$/.test(otp)) fail('BAD_OTP', { field: 'otp' });
  const cfg = csrConfig(core, { serial: egs.serial, name: egs.name, ...x }, egs.env);
  const csr = zc.buildCsr(cfg, dec(core, egs.private_key_enc));
  const r = await gw.renewCsid(egs.env, { token: egs.pcsid_token, secret: dec(core, egs.pcsid_secret_enc) }, csr.base64, otp, deps);
  if (!r.ok || !r.data || !r.data.binarySecurityToken) fail('ZATCA_GATEWAY', { status: r.status, message: JSON.stringify(r.data || {}).slice(0, 300) });
  return db.tx(() => {
    db.run('UPDATE zatca_egs SET pcsid_token=?, pcsid_secret_enc=?, csr=?, updated_at=? WHERE id=?', [r.data.binarySecurityToken, enc(core, r.data.secret), csr.pem, core.nowISO(), egs.id]);
    core.audit('zatca_renew', 'zatca', egs.id, {});
    return egsPublic(db.get('SELECT * FROM zatca_egs WHERE id=?', [egs.id]));
  });
}

// ---------- clearance / reporting queue ----------
/** Send due documents. Standard -> clearance (ZATCA returns the stamped XML), simplified -> reporting. Never throws on network errors. */
async function processQueue(core, { limit = 20, ids, deps = {} } = {}) {
  const db = core.db; const now = core.nowISO();
  const due = ids && ids.length
    ? db.all(`SELECT d.*, s.inv_type, s.number FROM zatca_docs d JOIN sales_invoices s ON s.id=d.invoice_id WHERE d.id IN (${ids.map(() => '?').join(',')}) AND d.status IN ('pending','rejected','local') AND d.egs_id IS NOT NULL`, ids)
    : db.all("SELECT d.*, s.inv_type, s.number FROM zatca_docs d JOIN sales_invoices s ON s.id=d.invoice_id WHERE d.status='pending' AND (d.next_attempt IS NULL OR d.next_attempt<=?) ORDER BY d.icv LIMIT ?", [now, limit]);
  const out = [];
  for (const d of due) {
    const egs = db.get('SELECT * FROM zatca_egs WHERE id=?', [d.egs_id]);
    if (!egs || !egs.pcsid_token) { out.push({ id: d.id, state: 'no_csid' }); continue; }
    const auth = { token: egs.pcsid_token, secret: dec(core, egs.pcsid_secret_enc) };
    const r = d.inv_type === 'standard' ? await gw.clearance(egs.env, auth, { hash: d.hash, uuid: d.uuid, xml: d.xml }, deps) : await gw.reporting(egs.env, auth, { hash: d.hash, uuid: d.uuid, xml: d.xml }, deps);
    const o = gw.outcome(r);
    db.tx(() => {
      const attempts = d.attempts + 1; const resp = JSON.stringify({ http: o.httpStatus, status: o.status, warnings: o.warnings, errors: o.errors, at: core.nowISO() });
      if (o.state === 'offline' || o.state === 'retry') {
        const next = new Date(core.now().getTime() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60000).toISOString();
        db.run('UPDATE zatca_docs SET attempts=?, last_attempt=?, next_attempt=?, response=? WHERE id=?', [attempts, core.nowISO(), next, resp, d.id]);
      } else {
        const st = o.state === 'warning' ? 'warning' : o.state === 'cleared' ? 'cleared' : o.state === 'reported' ? 'reported' : 'rejected';
        let qrNew = d.qr;
        if (o.cleared_xml) { const m = o.cleared_xml.match(/<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)</); if (m) qrNew = m[1]; }
        db.run('UPDATE zatca_docs SET status=?, attempts=?, last_attempt=?, next_attempt=NULL, response=?, cleared_xml=?, qr=?, done_at=? WHERE id=?', [st, attempts, core.nowISO(), resp, o.cleared_xml, qrNew, st === 'rejected' ? null : core.nowISO(), d.id]);
        db.run('UPDATE sales_invoices SET zatca_status=? WHERE id=?', [st, d.invoice_id]);
        core.audit('zatca_' + (d.inv_type === 'standard' ? 'clearance' : 'reporting'), 'invoice', d.invoice_id, { status: st, warnings: o.warnings.length, errors: o.errors.length });
      }
    });
    out.push({ id: d.id, invoice_id: d.invoice_id, number: d.number, state: o.state, warnings: o.warnings, errors: o.errors });
  }
  return out;
}
function docInfo(core, invoiceId) {
  const d = core.db.get('SELECT * FROM zatca_docs WHERE invoice_id=?', [V.id(invoiceId, 'id')]) || fail('NOT_FOUND');
  return { ...d, response: d.response ? JSON.parse(d.response) : null, qr_fields: (() => { try { const f = qr.decode(d.qr); return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Buffer.isBuffer(v) ? v.toString('base64') : v])); } catch (_) { return null; } })() };
}
function setSettings(core, x) {
  V.obj(x); const z = settings(core);
  const n = { ...z, phase: V.int(x.phase ?? z.phase, 'phase', { min: 1, max: 2 }), auto_submit: x.auto_submit === undefined ? z.auto_submit : !!x.auto_submit, env: x.env ? V.oneOf(x.env, ENVS, 'env') : z.env, qr_position: V.oneOf(x.qr_position ?? z.qr_position, ['top', 'bottom'], 'qr_position', 'top') };
  if (n.phase === 2) { const e = activeEgs(core.db); if (!e || !['active', 'compliance_passed'].includes(e.status)) fail('ZATCA_NOT_ONBOARDED'); }
  core.db.tx(() => { core.setSetting('zatca', n); core.audit('zatca_settings', 'settings', null, n); });
  return n;
}

module.exports = { ENVS, onPosted, status, onboard, complianceChecks, production, renew, processQueue, docInfo, setSettings, sellerProblems, docFor, seller };
