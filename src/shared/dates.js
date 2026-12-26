'use strict';
// Gregorian + Hijri (Umm al-Qura) formatting, shared by main (print) and tests. Renderer has its own ESM copy.
function parts(iso) { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); }
function greg(iso) { if (!iso) return ''; return String(iso).slice(0, 10).replace(/-/g, '/'); }
function hijri(iso, lang = 'ar') {
  if (!iso) return '';
  const loc = lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura-nu-latn';
  const s = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(parts(iso));
  return s.replace(/\s*(هـ|AH)$/, '') + (lang === 'ar' ? ' هـ' : ' AH');
}
function hijriShort(iso) {
  if (!iso) return '';
  const p = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).formatToParts(parts(iso));
  const g = t => (p.find(x => x.type === t) || {}).value;
  return `${g('year')}/${g('month')}/${g('day')}`;
}
function monthName(period, lang = 'ar') {
  const [y, m] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)));
}
module.exports = { greg, hijri, hijriShort, monthName };
