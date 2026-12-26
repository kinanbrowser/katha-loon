'use strict';
// ZATCA Fatoora gateway client (compliance CSID, compliance checks, production CSID & renewal, clearance, reporting).
const BASE = {
  developer: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core',
};
const TIMEOUT = 30000;

async function request(env, method, path, { body, otp, auth, headers = {}, fetchImpl } = {}) {
  const url = (BASE[env] || BASE.developer) + path;
  const h = { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': 'V2', 'Accept-Language': 'en', ...headers };
  if (otp) h.OTP = otp;
  if (auth) h.Authorization = 'Basic ' + Buffer.from(`${auth.token}:${auth.secret}`).toString('base64');
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await (fetchImpl || fetch)(url, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const text = await res.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch (_) { json = { raw: text.slice(0, 2000) }; }
    return { status: res.status, ok: res.status >= 200 && res.status < 300, data: json };
  } catch (e) {
    return { status: 0, ok: false, offline: true, data: { error: String(e && (e.cause && e.cause.code || e.name || e.message)) } };
  } finally { clearTimeout(timer); }
}

const api = {
  complianceCsid: (env, csrB64, otp, o = {}) => request(env, 'POST', '/compliance', { body: { csr: csrB64 }, otp, ...o }),
  complianceCheck: (env, auth, { hash, uuid, xml }, o = {}) => request(env, 'POST', '/compliance/invoices', { auth, body: { invoiceHash: hash, uuid, invoice: Buffer.from(xml, 'utf8').toString('base64') }, ...o }),
  productionCsid: (env, auth, requestId, o = {}) => request(env, 'POST', '/production/csids', { auth, body: { compliance_request_id: String(requestId) }, ...o }),
  renewCsid: (env, auth, csrB64, otp, o = {}) => request(env, 'PATCH', '/production/csids', { auth, otp, body: { csr: csrB64 }, ...o }),
  clearance: (env, auth, { hash, uuid, xml }, o = {}) => request(env, 'POST', '/invoices/clearance/single', { auth, headers: { 'Clearance-Status': '1' }, body: { invoiceHash: hash, uuid, invoice: Buffer.from(xml, 'utf8').toString('base64') }, ...o }),
  reporting: (env, auth, { hash, uuid, xml }, o = {}) => request(env, 'POST', '/invoices/reporting/single', { auth, headers: { 'Clearance-Status': '0' }, body: { invoiceHash: hash, uuid, invoice: Buffer.from(xml, 'utf8').toString('base64') }, ...o }),
};
/** Normalise a gateway answer into {state, warnings[], errors[], cleared_xml} */
function outcome(r) {
  const v = (r.data && r.data.validationResults) || {};
  const warnings = (v.warningMessages || []).map(m => `${m.code}: ${m.message}`);
  const errors = (v.errorMessages || []).map(m => `${m.code}: ${m.message}`);
  if (r.data && r.data.errors && Array.isArray(r.data.errors)) errors.push(...r.data.errors.map(e => (typeof e === 'string' ? e : `${e.code || ''} ${e.message || JSON.stringify(e)}`)));
  if (r.data && r.data.message && !r.ok && !errors.length) errors.push(String(r.data.message));
  const status = r.data && (r.data.clearanceStatus || r.data.reportingStatus);
  let state;
  if (r.offline) state = 'offline';
  else if (r.status === 429 || r.status >= 500 || r.status === 0) state = 'retry';
  else if (status === 'CLEARED') state = warnings.length ? 'warning' : 'cleared';
  else if (status === 'REPORTED') state = warnings.length ? 'warning' : 'reported';
  else if (r.ok && (v.status === 'PASS' || v.status === 'WARNING')) state = v.status === 'WARNING' ? 'warning' : 'passed';
  else state = 'rejected';
  return { state, status, httpStatus: r.status, warnings, errors, cleared_xml: r.data && r.data.clearedInvoice ? Buffer.from(r.data.clearedInvoice, 'base64').toString('utf8') : null };
}
module.exports = { BASE, request, ...api, outcome };
