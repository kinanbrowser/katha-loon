// Formatting helpers (ESM mirror of core/money.js rules: integer halalas, half-up).
import { t } from './i18n.js';
export function fmtMoney(h, { sign = false } = {}) {
  if (!Number.isSafeInteger(h)) h = 0;
  const neg = h < 0; const a = Math.abs(h);
  const i = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : (sign && h > 0 ? '+' : '')) + i + '.' + String(a % 100).padStart(2, '0');
}
export function parseMoney(input) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0)).replace(/[\u066C,\s]/g, '').replace(/\u066B/g, '.');
  if (s === '') return null;
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return NaN;
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  const [i, f = ''] = s.split('.');
  const v = Number(i) * 100 + Number((f + '00').slice(0, 2));
  return neg ? -v : v;
}
export function parseQty(input) {
  const s = String(input ?? '').trim().replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\u066B/g, '.').replace(/,/g, '');
  if (!/^\d+(\.\d{0,3})?$/.test(s)) return NaN;
  const [i, f = ''] = s.split('.'); return Number(i) * 1000 + Number((f + '000').slice(0, 3));
}
export const fmtQty = m => { if (!Number.isSafeInteger(m)) return '0'; const i = Math.floor(m / 1000), f = m % 1000; return f ? i + '.' + String(f).padStart(3, '0').replace(/0+$/, '') : String(i); };
export const moneyInput = h => (h == null || h === '' ? '' : fmtMoney(h));
// identical rounding to the core (per line)
export function divRound(a, b) { const neg = a < 0; const x = Math.abs(a); const q = Math.floor(x / b); const r = x - q * b; const v = r * 2 >= b ? q + 1 : q; return neg ? -v : v; }
export function lineCalc(it, rate, vatOn) {
  const bq = it.unit === 'm2' && it.width_cm > 0 && it.height_cm > 0 ? divRound(it.width_cm * it.height_cm * it.qty, 10000) : it.qty;
  const net = divRound(bq * it.unit_price, 1000); const vat = vatOn ? divRound(net * rate, 10000) : 0;
  return { billable_qty: bq, line_net: net, line_vat: vat, line_total: net + vat };
}
export function splitInclusive(g, rate) { const net = divRound(g * 10000, 10000 + rate); return { net, vat: g - net }; }

// ---- dates (Gregorian + Hijri Umm al-Qura) ----
const pd = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const greg = iso => (iso ? String(iso).slice(0, 10).replace(/-/g, '/') : '—');
export function hijri(iso, lang = 'ar') {
  if (!iso) return '';
  const s = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(pd(iso));
  return s.replace(/\s*(هـ|AH)$/, '') + ' ' + t('common.hijri_suffix');
}
export function longDate(iso, lang = 'ar') { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(pd(iso)); }
export function monthName(period, lang = 'ar', short = false) { const [y, m] = period.split('-').map(Number); return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', short ? { month: 'short', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15))); }
/** Compact local date + time for history rows: 2026/12/25 10:02 م (no comma, kept on one line by .nw). */
export function dateTimeShort(isoTs, lang = 'ar') { if (!isoTs) return '—'; const d = new Date(isoTs); const p = n => String(n).padStart(2, '0'); const tm = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: lang === 'ar' }).format(d); return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${tm}`; }
export function dateTime(isoTs, lang = 'ar') { if (!isoTs) return '—'; const d = new Date(isoTs); return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d); }
export const addDays = (iso, n) => { const d = pd(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const monthStart = iso => String(iso).slice(0, 7) + '-01';
export const curPeriod = () => todayISO().slice(0, 7);
