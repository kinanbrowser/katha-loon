'use strict';
const { fail } = require('./errors');
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

const V = {
  str(x, field, { max = 300, req = false } = {}) {
    if (x === undefined || x === null) x = '';
    if (typeof x !== 'string') x = String(x);
    x = x.trim();
    if (req && !x) fail('REQUIRED', { field });
    if (x.length > max) fail('TOO_LONG', { field, max });
    return x;
  },
  text(x, field, opts = {}) { return V.str(x, field, { max: 4000, ...opts }); },
  int(x, field, { min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, req = true } = {}) {
    if ((x === undefined || x === null || x === '') && !req) return null;
    const n = typeof x === 'string' ? Number(x) : x;
    if (!Number.isSafeInteger(n)) fail('INVALID_NUMBER', { field });
    if (n < min || n > max) fail('OUT_OF_RANGE', { field, min, max });
    return n;
  },
  money(x, field, { min = 1, req = true } = {}) {
    if (x === undefined || x === null || x === '') { if (!req) return 0; fail('REQUIRED', { field }); }
    if (!Number.isSafeInteger(x)) fail('INVALID_AMOUNT', { field });
    if (x < min) fail(min > 0 ? 'AMOUNT_POSITIVE' : 'INVALID_AMOUNT', { field });
    if (x > 100000000000) fail('INVALID_AMOUNT', { field });
    return x;
  },
  id(x, field, { req = true } = {}) {
    if (x === undefined || x === null || x === '' || x === 0) { if (req) fail('REQUIRED', { field }); return null; }
    return V.int(x, field, { min: 1 });
  },
  date(x, field, { req = true } = {}) {
    if (!x) { if (req) fail('REQUIRED', { field }); return null; }
    if (!isDate(x)) fail('BAD_DATE', { field });
    return x;
  },
  period(x, field) { if (typeof x !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(x)) fail('BAD_PERIOD', { field }); return x; },
  oneOf(x, list, field, def) { if ((x === undefined || x === null || x === '') && def !== undefined) return def; if (!list.includes(x)) fail('INVALID_CHOICE', { field }); return x; },
  /** Saudi IBAN: SA + 22 digits, ISO 13616 mod-97 check; spaces removed, upper-cased. Empty → ''. */
  iban(x, field = 'iban') {
    const s = V.str(x, field, { max: 40 }).replace(/\s+/g, '').toUpperCase(); if (!s) return '';
    if (!/^SA\d{22}$/.test(s)) fail('BAD_IBAN', { field });
    const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
    let m = 0; for (const d of r) m = (m * 10 + Number(d)) % 97; if (m !== 1) fail('BAD_IBAN', { field });
    return s;
  },
  /** Commercial registration: 10 digits. Empty → ''. */
  crNo(x, field = 'cr_no') { const s = V.str(x, field, { max: 20 }); if (s && !/^\d{10}$/.test(s)) fail('BAD_CR_NO', { field }); return s; },
  bool(x) { return x === true || x === 1 || x === '1' || x === 'true' ? 1 : 0; },
  obj(x) { if (!x || typeof x !== 'object' || Array.isArray(x)) fail('BAD_INPUT'); return x; },
  arr(x, field, { max = 500 } = {}) { if (!Array.isArray(x)) fail('BAD_INPUT', { field }); if (x.length > max) fail('TOO_LONG', { field }); return x; },
};
module.exports = { V, isDate };
