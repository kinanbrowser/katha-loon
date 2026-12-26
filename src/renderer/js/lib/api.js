import { t, has } from './i18n.js';
import { fmtMoney } from './fmt.js';
export class ApiError extends Error { constructor(code, params = {}) { super(code); this.code = code; this.params = params || {}; } }
let onWarn = () => {}; let onAuthLost = () => {};
export function setHandlers(h) { onWarn = h.onWarn || onWarn; onAuthLost = h.onAuthLost || onAuthLost; }
export async function call(method, arg) {
  const r = await window.adshop.call(method, arg);
  if (!r || !r.ok) {
    const e = new ApiError(r?.error?.code || 'UNKNOWN', r?.error?.params);
    if (e.code === 'NOT_LOGGED_IN' || e.code === 'LOCKED') onAuthLost(e.code);
    throw e;
  }
  for (const w of r.warnings || []) onWarn(w);
  return r.data;
}
export function errMsg(e) {
  const code = e && e.code ? e.code : 'UNKNOWN'; const p = { ...(e && e.params) };
  for (const k of ['balance', 'remaining', 'paid']) if (Number.isInteger(p[k])) p[k] = fmtMoney(p[k]);
  let msg = has('errors.' + code) ? t('errors.' + code, p) : t('errors.UNKNOWN');
  if ((code === 'REQUIRED' || code === 'BAD_DATE' || code === 'INVALID_AMOUNT' || code === 'AMOUNT_POSITIVE' || code === 'TOO_LONG') && p.field && has('fields.' + p.field)) msg = `${t('fields.' + p.field)}: ${msg}`;
  return msg;
}
