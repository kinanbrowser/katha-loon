'use strict';
/** Unit label for print: the units master (ctx.units, incl. custom units) first, then the built-in translation. */
const uLabel = (ctx, t, u) => ((ctx.units || {})[u] || [])[ctx.lang === 'en' ? 1 : 0] || t('units.' + u);
// Print templates: pure functions (data -> HTML). Rendered in a hidden window, printed or saved as PDF.
// Rules: @page margin boxes give the running header + "Page X of Y" on EVERY page; thead repeats; rows never split;
// totals/closing balances and signatures appear once, after the table (never in tfoot).
const path = require('path');
const { fmtMoney, fmtQty } = require('./money');
const { amountToArabic, amountToEnglish } = require('./words');
const D = require('../shared/dates');
const I18N = { ar: require('../i18n/ar.json'), en: require('../i18n/en.json') };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssStr = s => '"' + String(s == null ? '' : s).replace(/["\\]/g, '\\$&').replace(/[\n\r]/g, ' ') + '"';

function tr(lang) {
  const dict = I18N[lang] || I18N.ar;
  return (key, params = {}) => {
    const v = key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), dict);
    if (typeof v !== 'string') return key;
    return v.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? params[k] : ''));
  };
}

const LOGO_DIR = path.join(__dirname, '../renderer/img/brand');
let lockupPng = null, markPng = null;
const pngData = f => { try { return 'data:image/png;base64,' + require('fs').readFileSync(path.join(LOGO_DIR, f)).toString('base64'); } catch (_) { return ''; } };
/** Full brand logo for every printout: the owner's uploaded logo, or the bundled full KTHA LOON lockup while the logo is still the default square mark. */
function printLogo(c) {
  const own = c && c.logo && /^data:image\/(png|jpeg|webp);base64,/.test(c.logo) ? c.logo : '';
  if (markPng === null) markPng = pngData('mark-512.png');
  if (own && own !== markPng) return own;
  if (lockupPng === null) lockupPng = pngData('lockup.png');
  return lockupPng || own;
}

const M = v => `<span class="num">${fmtMoney(v || 0)}</span>`;
const Mz = v => (v ? M(v) : '<span class="z">—</span>');


/** Print identity from the chosen theme's own primary (global settings).
 * Paper is always light, even in dark mode. A custom print-designer color
 * (print.accent, a pre-existing print feature) still wins when set. */
const PRINT_PALETTES = {
  'katha-loon': { radius: 10, accent: '#11100D', accentFg: '#FFFFFF', ink: '#11100D', muted: '#64767A', muted2: '#475A58', faint: '#9AAEAC', border: '#D6D6D2', border2: '#E4E8E7', soft: '#EFEFED', row: '#F7FAF9' },
  whatsapp: { radius: 10, accent: '#075E54', accentFg: '#FFFFFF', ink: '#111B21', muted: '#5B6B66', muted2: '#3D4F4A', faint: '#93A8A1', border: '#CFE3DC', border2: '#E2EFEA', soft: '#EAF4F1', row: '#F4FAF8' },
  claude: { radius: 5, accent: '#C96442', accentFg: '#FFFFFF', ink: '#3D3929', muted: '#7A6F5F', muted2: '#5C5245', faint: '#B3A58F', border: '#E3D9C8', border2: '#EFE7D8', soft: '#F3EDE3', row: '#FAF6EF' },
  vercel: { radius: 5, accent: '#000000', accentFg: '#FFFFFF', ink: '#0A0A0A', muted: '#666666', muted2: '#444444', faint: '#A3A3A3', border: '#E5E5E5', border2: '#EFEFEF', soft: '#F5F5F5', row: '#FAFAFA' },
};
function printTheme(settings) {
  const S = settings || {};
  const pal = PRINT_PALETTES[S.palette] || PRINT_PALETTES['katha-loon'];
  const legacy = (S.print || {}).accent;
  return /^#[0-9a-fA-F]{6}$/.test(legacy || '') ? { ...pal, accent: legacy, accentFg: '#FFFFFF' } : { ...pal };
}

function shell(ctx, { title, number, body, paper, landscape, stamp, lh }) {
  const { lang, settings: S } = ctx; const t = tr(lang); const rtl = lang === 'ar';
  const P = S.print || {}; const m = P.margins || { top: 20, right: 14, bottom: 18, left: 14 };
  const size = (paper || P.paper || 'A4') + (landscape ? ' landscape' : '');
  const small = paper === 'A5';
  const fontDir = ctx.fontDir;
  const font = w => `url("file://${path.join(fontDir, `IBMPlexSansArabic-${w}.woff2`).replace(/\\/g, '/')}")`;
  const printed = `${t('common.printed_at', { date: D.greg(ctx.today) + ' ' + ctx.time })} · ${t('common.printed_by', { name: ctx.userName || '' })}`;
  const pageOf = t('common.page_of', { x: '\u0001', y: '\u0002' }).split(/\u0001|\u0002/);
  const pageContent = `${cssStr(pageOf[0])} counter(page) ${cssStr(pageOf[1])} counter(pages) ${cssStr(pageOf[2] || '')}`;
  const [startSide, endSide] = rtl ? ['right', 'left'] : ['left', 'right'];
  const TH = printTheme(S);
  const mb = `font-family:"P";font-size:9pt;color:${TH.muted2};`;
  const hdr = `${mb}vertical-align:bottom;padding-bottom:2.5mm;border-bottom:.6pt solid ${TH.border};`;
  const footerText = P.footer_text ? ` · ${P.footer_text}` : '';
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src file:; img-src data: file:">
<style>
:root{--p-accent:${TH.accent};--p-accent-fg:${TH.accentFg};--p-ink:${TH.ink};--p-muted:${TH.muted};--p-muted2:${TH.muted2};--p-faint:${TH.faint};--p-border:${TH.border};--p-border2:${TH.border2};--p-soft:${TH.soft};--p-row:${TH.row};--p-radius:${TH.radius}px;--p-radius-lg:${TH.radius + 2}px;--p-radius-sm:${Math.max(2, TH.radius / 2)}px}
@font-face{font-family:"P";src:${font('Regular')};font-weight:400}
@font-face{font-family:"P";src:${font('Medium')};font-weight:500}
@font-face{font-family:"P";src:${font('SemiBold')};font-weight:600}
@font-face{font-family:"P";src:${font('Bold')};font-weight:700}
@page{size:${size};margin:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;
  @top-${startSide}{content:${cssStr(title + (number ? ' · ' + number : ''))};${hdr}text-align:${startSide}}
  @bottom-${startSide}{content:${pageContent};${mb}text-align:${startSide};vertical-align:top;padding-top:2mm}
  @bottom-${endSide}{content:${cssStr(printed + footerText)};${mb}text-align:${endSide};vertical-align:top;padding-top:2mm}
}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:#111}
body{font-family:"P",sans-serif;font-size:${small ? 10 : 10.5}pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.num{font-variant-numeric:tabular-nums;font-feature-settings:"tnum";direction:ltr;unicode-bidi:isolate;white-space:nowrap}
.z{color:var(--p-faint)}
.lh,.lh2{display:flex;direction:ltr;align-items:center;justify-content:space-between;gap:18px;padding-bottom:10px;border-bottom:2px solid var(--p-accent)}
.lh.only,.lh2.only{padding-bottom:8px}
.lhlogo{height:${small ? 60 : 84}px;width:auto;max-width:${small ? 280 : 380}px;object-fit:contain;display:block;flex:none}
.lhinfo{min-width:0;max-width:62%;border-left:2px solid var(--p-border2);padding-left:14px}
table.cob{border-collapse:collapse;font-size:${small ? 7.8 : 8.6}pt;line-height:1.45;color:var(--p-ink)}
table.cob th{font-weight:500;color:var(--p-faint);white-space:nowrap;text-align:start;vertical-align:top;padding:1.2px 0;padding-inline-end:12px}
table.cob th small{display:block;font-size:6.6pt;color:var(--p-faint);font-weight:400;line-height:1.1}
table.cob td{font-weight:600;text-align:start;vertical-align:top;padding:1.2px 0}
.extra{font-size:9pt;color:var(--p-muted2);margin-top:4px}
.title{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin:${small ? 10 : 14}px 0 10px}
.title h2{font-size:${small ? 13 : 15}pt;font-weight:700}
.title .meta{font-size:9pt;color:var(--p-muted2);text-align:end;line-height:1.7}
.title .meta b{color:#111}
.info{display:grid;grid-template-columns:repeat(var(--cols,4),1fr);border:1px solid var(--p-border);border-radius:var(--p-radius);margin-bottom:12px;overflow:hidden;break-inside:avoid}
.info div{padding:6px 10px;border-inline-start:1px solid var(--p-border);border-top:1px solid var(--p-border);min-width:0}
.info div:nth-child(-n+4){border-top:0}
.info div:nth-child(4n+1){border-inline-start:0}
.info span{display:block;font-size:9pt;color:var(--p-muted)}.info b{font-size:10pt;font-weight:600;overflow-wrap:anywhere}
table.t{width:100%;border-collapse:collapse;font-size:${small ? 9 : 9.5}pt}
.t thead{display:table-header-group}
.t th{background:var(--p-soft);color:var(--p-ink);font-weight:700;padding:6px 7px;border:1px solid var(--p-border);text-align:start;white-space:nowrap}
.t td{padding:4.5px 7px;border:1px solid var(--p-border2);vertical-align:top}
.t tr{break-inside:avoid;page-break-inside:avoid}
.t tbody tr:nth-child(even) td{background:var(--p-row)}
.t .n{text-align:end;white-space:nowrap}.t .c{text-align:center;color:var(--p-muted);white-space:nowrap}
.t .b{font-weight:600}.t .w{white-space:nowrap}
.t tr.ob td{background:#FBF6E6!important;font-weight:600}
.t tr.cx td{color:var(--p-faint);text-decoration:line-through}
.t tr.grp td{background:var(--p-soft)!important;font-weight:700}
.sum{margin-top:12px;display:grid;grid-template-columns:repeat(var(--cols,4),1fr);border:1.5px solid var(--p-accent);border-radius:var(--p-radius);overflow:hidden;break-inside:avoid}
.sum div{padding:8px 10px;border-inline-start:1px solid var(--p-border)}
.sum div:first-child{border-inline-start:0}
.sum span{display:block;font-size:9pt;color:var(--p-muted2)}.sum b{font-size:11.5pt}
.sum .cl{background:var(--p-accent);color:var(--p-accent-fg)}.sum .cl span{color:var(--p-accent-fg);opacity:.85}
.totals{margin-top:10px;margin-inline-start:auto;width:${small ? '60%' : '45%'};border:1px solid var(--p-border);border-radius:var(--p-radius);overflow:hidden;break-inside:avoid}
.totals div{display:flex;justify-content:space-between;padding:6px 10px;border-top:1px solid var(--p-border2)}
.totals div:first-child{border-top:0}.totals .g{background:var(--p-accent);color:var(--p-accent-fg);font-weight:700}
.words{margin-top:10px;padding:8px 12px;border-radius:var(--p-radius);background:var(--p-soft);color:var(--p-ink);font-weight:600;break-inside:avoid}
.words small{display:block;font-weight:500;color:var(--p-muted2);font-size:9pt}
.amount-box{display:flex;align-items:center;justify-content:space-between;gap:16px;border:1.5px solid var(--p-accent);border-radius:var(--p-radius-lg);padding:10px 14px;margin-bottom:10px;break-inside:avoid}
.amount-box b{font-size:${small ? 16 : 18}pt;color:var(--p-ink)}
.rows{border:1px solid var(--p-border);border-radius:var(--p-radius);overflow:hidden;break-inside:avoid}
.rows div{display:grid;grid-template-columns:${small ? '30%' : '26%'} 1fr;border-top:1px solid var(--p-border2)}
.rows div:first-child{border-top:0}
.rows span{padding:6px 10px;background:var(--p-row);color:var(--p-muted2);font-size:9pt}.rows b{padding:6px 10px;font-weight:600}
.terms{margin-top:8px;font-size:9pt;color:#334;white-space:pre-line;break-inside:avoid;border-top:1px dashed var(--p-border);padding-top:8px}
.terms h4{font-size:9.5pt;margin-bottom:2px;color:var(--p-ink)}
.note{font-size:9pt;color:var(--p-muted2);margin-top:6px}
.sign{display:flex;justify-content:space-between;gap:24px;margin-top:${small ? 26 : 40}px;break-inside:avoid;font-size:9pt;color:var(--p-muted2)}
.sign div{flex:1;border-top:1px solid var(--p-faint);padding-top:5px;text-align:center}
.stamp{position:fixed;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:64pt;font-weight:700;color:rgba(180,35,24,.12);border:6px solid rgba(180,35,24,.12);padding:0 24px;border-radius:calc(var(--p-radius) * 1.6);white-space:nowrap;z-index:-1}
.stamp.d{color:rgba(100,118,122,.12);border-color:rgba(100,118,122,.12)}
.ok{color:#15803D;font-weight:700}.bad{color:#B42318;font-weight:700}
</style></head><body>
${stamp ? `<div class="stamp ${stamp === 'draft' ? 'd' : ''}">${esc(t(stamp === 'draft' ? 'print.draft_stamp' : 'print.cancelled_stamp'))}</div>` : ''}
${lh !== undefined ? lh : letterhead(ctx)}
${body}
</body></html>`;
}

const CO_LBL = { address: ['العنوان', 'Address'], vat_no: ['الرقم الضريبي', 'VAT No.'], cr: ['السجل التجاري', 'CR No.'], phone: ['الهاتف', 'Phone'], email: ['البريد', 'Email'] };
/** Company address in national-address order (building, street, district / city postal), else the free-text address. */
function companyAddress(c, lang) {
  const en = lang === 'en';
  const l1 = [c.building_no ? `${en ? 'Bldg' : 'مبنى'} ${c.building_no}` : '', c.street, c.district ? `${en ? '' : 'حي '}${c.district}` : ''].filter(Boolean).join('، ');
  const l2 = [[c.city, c.postal_code].filter(Boolean).join(' '), c.additional_no ? `${en ? 'Add. No.' : 'الرقم الإضافي'} ${c.additional_no}` : ''].filter(Boolean).join('، ');
  if (l1 || l2) return [l1, l2].filter(Boolean);
  const free = en ? c.address_en || c.address_ar : c.address_ar || c.address_en;
  return free ? [free] : [];
}
/** Professional company block for vouchers and reports: address, VAT, CR, phone, email (the logo carries the name). */
function companyBlock(ctx, { bi = false } = {}) {
  const c = (ctx.settings || {}).company || {}; const L = ctx.lang === 'en' ? 1 : 0;
  const k = key => `${esc(CO_LBL[key][L])}${bi ? `<small>${esc(CO_LBL[key][1 - L])}</small>` : ''}`;
  const addr = companyAddress(c, ctx.lang);
  const row = (key, v) => (v ? `<tr><th>${k(key)}</th><td>${v}</td></tr>` : '');
  const num = v => `<span class="num">${esc(v)}</span>`;
  return `<table class="cob">${row('address', addr.map(esc).join('<br>'))}${row('vat_no', c.vat_no && num(c.vat_no))}${row('cr', c.cr && num(c.cr))}${row('phone', c.phone && num(c.phone))}${row('email', c.email && num(c.email))}</table>`;
}
/** Letterhead: logo on the left, company block on the right (physical sides in both languages). logoOnly: just the logo. */
function letterheadHtml(ctx, { logoOnly = false, bi = false, cls = 'lh' } = {}) {
  const S = ctx.settings || {}; const c = S.company || {}; const P = S.print || {};
  const logoData = P.show_logo !== false ? printLogo(c) : ''; const logo = logoData ? `<img class="lhlogo" src="${logoData}" alt="">` : '<span></span>';
  const info = logoOnly ? '' : `<div class="lhinfo" dir="${ctx.lang === 'en' ? 'ltr' : 'rtl'}">${companyBlock(ctx, { bi })}</div>`;
  return `<div class="${cls}${logoOnly ? ' only' : ''}">${logo}${info}</div>${P.header_text ? `<div class="extra">${esc(P.header_text)}</div>` : ''}`;
}
function letterhead(ctx) { return letterheadHtml(ctx); }

const dateCell = (iso, lang) => `<span class="num">${D.greg(iso)}</span>`;
const dateBoth = (iso, lang) => `<span class="num">${D.greg(iso)}</span> <span style="color:var(--p-muted);font-size:9pt">(${esc(D.hijri(iso, lang))})</span>`;
function info(items, cols = 4) { return `<div class="info" style="--cols:${cols}">${items.map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join('')}</div>`; }
function sumBlock(items, cols) { return `<div class="sum" style="--cols:${cols || items.length}">${items.map(([k, v, cl]) => `<div class="${cl ? 'cl' : ''}"><span>${esc(k)}</span><b>${v}</b></div>`).join('')}</div>`; }
function signs(ctx, override) {
  const P = ctx.settings.print || {};
  const list = override || String((ctx.lang === 'en' ? P.signatures_en : P.signatures_ar) || '').split('|').map(s => s.trim()).filter(Boolean);
  return list.length ? `<div class="sign">${list.map(s => `<div>${esc(s)}</div>`).join('')}</div>` : '';
}
function table(cols, rowsHtml) {
  return `<table class="t"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}${c.c ? 'c' : ''}"${c.w ? ` style="width:${c.w}"` : ''}>${esc(c.l)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
}
function titleBlock(h, metaHtml) { return `<div class="title"><h2>${esc(h)}</h2><div class="meta">${metaHtml || ''}</div></div>`; }
const period = (ctx, from, to) => { const t = tr(ctx.lang); return `${esc(t('common.period'))}: ${esc(t('common.from'))} <b class="num">${from ? D.greg(from) : '—'}</b> ${esc(t('common.to'))} <b class="num">${to ? D.greg(to) : D.greg(ctx.today)}</b>`; };
const words = (amt, lang) => (lang === 'en' ? amountToEnglish(amt) : amountToArabic(amt));

// ---------------------------------------------------------------- vouchers
function voucher(ctx, type, d) {
  const t = tr(ctx.lang); const L = ctx.lang;
  const paper = ctx.paper || (ctx.settings.print || {}).voucher_paper || 'A5';
  const titles = { receipt: t('rv.doc'), payment: t('pv.doc'), expense: t('ex.doc'), bill: t('sup.bill'), advance: t('adv.doc'), transfer: t('cb.transfer'), opening: t('cb.opening') };
  const title = titles[type];
  const amount = d.amount != null ? d.amount : d.total;
  const rows = [];
  const party = { receipt: [t('rv.received_from'), d.customer_code ? `${d.customer_code} — ${d.received_from}` : d.received_from], payment: [t('pv.paid_to'), d.paid_to], expense: [t('ex.vendor'), d.vendor || d.supplier_name], bill: [t('common.supplier'), d.supplier_name], advance: [t('common.employee'), d.employee_name], transfer: [t('cb.from_box'), d.from_name], opening: [t('cb.target'), d.target_name] }[type];
  if (party && party[1]) rows.push(party);
  if (type === 'transfer') rows.push([t('cb.to_box'), d.to_name]);
  if (d.box_name) rows.push([t('common.box'), d.box_name]);
  if (type === 'expense' && d.supplier_name && d.pay_mode === 'supplier') rows.push([t('ex.pay_mode'), t('ex.pm_supplier') + ' — ' + d.supplier_name]);
  if (d.method && type !== 'expense' && type !== 'bill') {
    let m = t('methods.' + d.method);
    if (d.method === 'cheque') m += ` — ${t('common.cheque_no')}: ${d.cheque_no} · ${D.greg(d.cheque_date)}`;
    if (d.bank_ref) m += ` — ${d.bank_ref}`;
    rows.push([t('common.method'), m]);
  }
  if (d.cat_ar) rows.push([t('common.category'), L === 'en' ? d.cat_en : d.cat_ar]);
  if (d.wo_number) rows.push([t('common.work_order'), `${d.wo_number} — ${d.wo_title || ''}`]);
  if (d.payroll_period) rows.push([t('pv.payroll_line'), D.monthName(d.payroll_period, L)]);
  if (d.advance_number) rows.push([t('rv.advance'), d.advance_number]);
  if (type === 'advance') { rows.push([t('adv.installments'), `${d.installments} × ${fmtMoney(d.installment)}`]); rows.push([t('adv.start'), D.monthName(d.start_period, L)]); }
  if (d.ref_no) rows.push([t('ex.ref_no'), d.ref_no]);
  rows.push([t('common.memo'), d.memo || '—']);
  let money = '';
  if (d.net !== undefined && (type === 'expense' || type === 'bill')) money = `<div class="totals"><div><span>${esc(t('common.subtotal'))}</span>${M(d.net)}</div><div><span>${esc(t('common.vat'))}</span>${Mz(d.vat)}</div><div class="g"><span>${esc(t('common.total'))}</span>${M(d.total)}</div></div>`;
  else if (d.vat) money = `<div class="note">${esc(t('common.vat_included'))}: ${esc(t('common.vat'))} ${M(d.vat)} — ${esc(t('common.subtotal'))} ${M(amount - d.vat)}</div>`;
  const sig = { receipt: [t('print.accountant'), t('print.receiver')], payment: [t('print.accountant'), t('print.manager'), t('print.receiver')], advance: [t('print.accountant'), t('print.manager'), t('print.employee_sign')] }[type];
  const body = `${titleBlock(title, `${esc(t('print.voucher_no'))}: <b class="num">${esc(d.number || t('common.expected_no'))}</b><br>${esc(t('common.date'))}: ${dateBoth(d.date, L)}`)}
<div class="amount-box"><span>${esc(t('common.amount'))}</span><b>${M(amount)} <span style="font-size:10pt">${esc(t('app.currency'))}</span></b></div>
<div class="rows">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
${d.lines && type === 'bill' && d.lines.length ? `<div style="margin-top:10px">${table([{ l: '#', c: 1, w: '24px' }, { l: t('common.description') }, { l: t('common.qty'), n: 1, w: '60px' }, { l: t('common.price'), n: 1, w: '74px' }, { l: t('common.subtotal'), n: 1, w: '80px' }, { l: t('common.vat'), n: 1, w: '66px' }, { l: t('common.line_total'), n: 1, w: '84px' }], d.lines.map((l, i) => `<tr><td class="c">${i + 1}</td><td>${esc(l.description)}</td><td class="n num">${fmtQty(l.qty)}</td><td class="n">${M(l.unit_price)}</td><td class="n">${M(l.net)}</td><td class="n">${Mz(l.vat)}</td><td class="n b">${M(l.total)}</td></tr>`).join(''))}</div>` : ''}
${d.allocations && d.allocations.length ? `<div style="margin-top:10px">${table([{ l: t(type === 'payment' ? 'pv.alloc_bill' : 'rv.alloc_invoice') }, { l: t('common.date'), w: '90px' }, { l: t('common.total'), n: 1, w: '96px' }, { l: t('rv.allocated'), n: 1, w: '96px' }], d.allocations.map(a => `<tr><td class="num">${esc(a.number)}${a.ref_no ? ' · ' + esc(a.ref_no) : ''}</td><td class="num">${D.greg(a.date)}</td><td class="n">${M(a.total)}</td><td class="n b">${M(a.amount)}</td></tr>`).join(''))}</div>` : ''}
${money}
<div class="words"><small>${esc(t('common.words'))}</small>${esc(words(amount, L))}<small style="margin-top:3px" dir="${L === 'ar' ? 'ltr' : 'rtl'}">${esc(words(amount, L === 'ar' ? 'en' : 'ar'))}</small></div>
${d.status === 'cancelled' ? `<div class="note bad">${esc(t('status.cancelled'))}: ${esc(d.cancel_reason || '')}</div>` : ''}
${signs(ctx, sig)}`;
  return shell(ctx, { title, number: d.number, body, paper, stamp: d.status === 'draft' ? 'draft' : d.status === 'cancelled' ? 'cancelled' : null });
}

// ---------------------------------------------------------------- quotation / work order
function itemsTable(ctx, items) {
  const t = tr(ctx.lang);
  const rows = items.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.description)}${it.width_cm && it.height_cm ? `<br><span style="color:var(--p-muted);font-size:9pt" class="num">${it.width_cm}×${it.height_cm} ${ctx.lang === 'en' ? 'cm' : 'سم'}</span>` : ''}</td><td class="w">${esc(uLabel(ctx, t, it.unit))}</td><td class="n num">${fmtQty(it.qty)}${it.billable_qty !== it.qty ? `<br><span style="color:var(--p-muted);font-size:9pt">= ${fmtQty(it.billable_qty)} ${esc(uLabel(ctx, t, it.unit))}</span>` : ''}</td><td class="n">${M(it.unit_price)}</td><td class="n">${M(it.line_net)}</td><td class="n">${Mz(it.line_vat)}</td><td class="n b">${M(it.line_total)}</td></tr>`).join('');
  return table([{ l: '#', c: 1, w: '26px' }, { l: t('common.description') }, { l: t('common.unit'), w: '52px' }, { l: t('common.qty'), n: 1, w: '62px' }, { l: t('common.price'), n: 1, w: '76px' }, { l: t('common.subtotal'), n: 1, w: '84px' }, { l: t('common.vat'), n: 1, w: '70px' }, { l: t('common.line_total'), n: 1, w: '88px' }], rows);
}
function totalsBox(ctx, d) {
  const t = tr(ctx.lang);
  return `<div class="totals"><div><span>${esc(t('common.subtotal'))}</span>${M(d.subtotal)}</div><div><span>${esc(t('common.vat'))} (${(d.vat_rate / 100).toFixed(d.vat_rate % 100 ? 2 : 0)}%)</span>${Mz(d.vat)}</div><div class="g"><span>${esc(t('common.grand_total'))}</span>${M(d.total)}</div></div>
<div class="words"><small>${esc(t('common.words'))}</small>${esc(words(d.total, ctx.lang))}</div>`;
}
function quotation(ctx, q) {
  const t = tr(ctx.lang); const L = ctx.lang;
  const body = `${titleBlock(t('doctypes.quotation'), `${esc(t('common.number'))}: <b class="num">${esc(q.number)}</b><br>${esc(t('common.date'))}: ${dateBoth(q.date, L)}`)}
${info([[t('common.customer'), esc(q.customer_name)], [t('common.phone'), `<span class="num">${esc(q.customer_phone || '—')}</span>`], [t('qt.customer_vat'), `<span class="num">${esc(q.customer_vat || '—')}</span>`], [t('qt.valid_until'), q.valid_until ? dateCell(q.valid_until) : '—']])}
${q.title ? `<div style="margin-bottom:8px;font-weight:600">${esc(q.title)}</div>` : ''}
${itemsTable(ctx, q.items)}
${totalsBox(ctx, q)}
${q.terms ? `<div class="terms"><h4>${esc(t('qt.terms'))}</h4>${esc(q.terms)}</div>` : ''}
${signs(ctx, [t('print.manager'), t('common.stamp'), t('common.customer')])}`;
  return shell(ctx, { title: t('doctypes.quotation'), number: q.number, body, stamp: q.status === 'cancelled' ? 'cancelled' : null });
}
function workOrder(ctx, w) {
  const t = tr(ctx.lang); const L = ctx.lang;
  const body = `${titleBlock(t('doctypes.work_order'), `${esc(t('common.number'))}: <b class="num">${esc(w.number)}</b><br>${esc(t('common.date'))}: ${dateBoth(w.date, L)}`)}
${info([[t('common.customer'), esc(w.customer_name)], [t('common.phone'), `<span class="num">${esc(w.customer_phone || '—')}</span>`], [t('common.due_date'), w.due_date ? dateCell(w.due_date) : '—'], [t('common.status'), esc(t('status.' + w.status))], [t('common.title'), esc(w.title)], [t('wo.assigned'), esc(w.employee_name || '—')], [t('priority.label'), esc(t('priority.' + w.priority))], [t('qt.title'), esc(w.qt_number || '—')]])}
${itemsTable(ctx, w.items)}
${totalsBox(ctx, w)}
${sumBlock([[t('common.grand_total'), M(w.total)], [t('common.paid'), M(w.paid)], [t('common.remaining'), M(w.remaining), true]], 3)}
${w.notes ? `<div class="terms"><h4>${esc(t('common.notes'))}</h4>${esc(w.notes)}</div>` : ''}
${signs(ctx, [t('wo.assigned'), t('print.manager'), t('common.customer')])}`;
  return shell(ctx, { title: t('doctypes.work_order'), number: w.number, body, stamp: w.status === 'cancelled' ? 'cancelled' : null });
}

// ---------------------------------------------------------------- payroll
function payrollSheet(ctx, p) {
  const t = tr(ctx.lang); const L = ctx.lang;
  let tb = 0, ta = 0, tad = 0, td = 0, tadv = 0, tn = 0;
  const rows = p.lines.map((l, i) => { tb += l.basic; ta += l.allowances; tad += l.additions; td += l.deductions; tadv += l.advance_deduction; tn += l.net;
    return `<tr><td class="c">${i + 1}</td><td class="w num">${esc(l.code)}</td><td>${esc(l.name)}${l.job ? `<br><span style="color:var(--p-muted);font-size:9pt">${esc(l.job)}</span>` : ''}</td><td class="n">${M(l.basic)}</td><td class="n">${Mz(l.allowances)}</td><td class="n">${Mz(l.additions)}</td><td class="n">${Mz(l.deductions)}</td><td class="n">${Mz(l.advance_deduction)}</td><td class="n b">${M(l.net)}</td><td style="width:70px"></td></tr>`; }).join('');
  const body = `${titleBlock(`${t('pr.sheet')} — ${D.monthName(p.period, L)}`, `${esc(t('common.number'))}: <b class="num">${esc(p.number || t('common.expected_no'))}</b><br>${esc(t('common.date'))}: ${dateBoth(p.date, L)}`)}
${table([{ l: '#', c: 1, w: '24px' }, { l: t('common.code'), w: '64px' }, { l: t('common.employee') }, { l: t('pr.basic'), n: 1 }, { l: t('pr.allowances'), n: 1 }, { l: t('pr.additions'), n: 1 }, { l: t('pr.deductions'), n: 1 }, { l: t('pr.advance'), n: 1 }, { l: t('pr.net'), n: 1 }, { l: t('common.signature'), w: '70px' }], rows)}
${sumBlock([[t('pr.basic'), M(tb)], [t('pr.allowances'), M(ta)], [t('pr.additions'), M(tad)], [t('pr.deductions'), M(td)], [t('pr.advance'), M(tadv)], [t('pr.net'), M(tn), true]], 6)}
<div class="words"><small>${esc(t('common.words'))} — ${esc(t('pr.net'))}</small>${esc(words(tn, L))}</div>
${signs(ctx)}`;
  return shell(ctx, { title: t('pr.sheet'), number: p.number, body, landscape: true, stamp: p.status === 'draft' ? 'draft' : p.status === 'cancelled' ? 'cancelled' : null });
}

// ---------------------------------------------------------------- reports
function ledgerReport(ctx, { title, number, infoItems, r, cols, sumItems }) {
  const t = tr(ctx.lang);
  const rows = `<tr class="ob"><td class="c">—</td><td class="num">${r.from ? D.greg(r.from) : '—'}</td><td>—</td><td>${esc(t('common.opening_balance'))}</td><td class="n">—</td><td class="n">—</td><td class="n">${M(r.opening)}</td></tr>` +
    r.rows.map((x, i) => `<tr><td class="c num">${i + 1}</td><td class="num">${D.greg(x.date)}</td><td class="num w">${esc(x.ref || '')}</td><td>${esc(x.description)}</td><td class="n">${Mz(cols.a(x))}</td><td class="n">${Mz(cols.b(x))}</td><td class="n b">${M(x.balance)}</td></tr>`).join('');
  const body = `${titleBlock(title, period(ctx, r.from, r.to))}
${info(infoItems)}
${table([{ l: '#', c: 1, w: '30px' }, { l: t('common.date'), w: '70px' }, { l: t('common.doc'), w: '96px' }, { l: t('common.memo') }, { l: cols.al, n: 1, w: '86px' }, { l: cols.bl, n: 1, w: '86px' }, { l: t('common.balance'), n: 1, w: '92px' }], rows)}
${sumBlock(sumItems)}
${signs(ctx)}`;
  return shell(ctx, { title, number, body });
}

const REPORTS = {
  supplier_statement(ctx, r) {
    const t = tr(ctx.lang); const s = r.supplier;
    return ledgerReport(ctx, { title: t('rep.supplier_statement'), number: s.name, r,
      infoItems: [[t('common.supplier'), esc(s.name)], [t('common.code'), `<span class="num">${esc(s.code)}</span>`], [t('sup.vat_no'), `<span class="num">${esc(s.vat_no || '—')}</span>`], [t('common.phone'), `<span class="num">${esc(s.phone || '—')}</span>`]],
      cols: { al: t('rep.purchases_cr'), bl: t('rep.payments_dr'), a: x => x.credit, b: x => x.debit },
      sumItems: [[t('rep.opening'), M(r.opening)], [t('rep.total_purchases'), M(r.total_credit)], [t('rep.total_payments'), M(r.total_debit)], [t('rep.closing_due'), M(r.closing) + ' ' + esc(t('app.currency')), true]] });
  },
  advance_statement(ctx, r) {
    const t = tr(ctx.lang); const e = r.employee;
    return ledgerReport(ctx, { title: t('rep.advance_statement'), number: e.name, r,
      infoItems: [[t('common.employee'), esc(e.name)], [t('common.code'), `<span class="num">${esc(e.code)}</span>`], [t('emp.job'), esc(e.job || '—')], [t('emp.basic'), M(e.basic)]],
      cols: { al: t('rep.given'), bl: t('rep.recovered'), a: x => x.debit, b: x => x.credit },
      sumItems: [[t('rep.opening'), M(r.opening)], [t('rep.given'), M(r.total_debit)], [t('rep.recovered'), M(r.total_credit)], [t('common.closing_balance'), M(r.closing) + ' ' + esc(t('app.currency')), true]] });
  },
  box_movements(ctx, r) {
    const t = tr(ctx.lang); const b = r.box;
    return ledgerReport(ctx, { title: t('rep.box_movements'), number: b.name, r,
      infoItems: [[t('common.box'), esc(b.name)], [t('cb.kind'), esc(t(b.kind === 'bank' ? 'cb.k_bank' : 'cb.k_cash'))], [t('cb.bank_name'), esc(b.bank_name || '—')], [t('cb.iban'), `<span class="num">${esc(b.iban || '—')}</span>`]],
      cols: { al: t('rep.in'), bl: t('rep.out'), a: x => x.debit, b: x => x.credit },
      sumItems: [[t('rep.opening'), M(r.opening)], [t('rep.in'), M(r.total_debit)], [t('rep.out'), M(r.total_credit)], [t('common.closing_balance'), M(r.closing) + ' ' + esc(t('app.currency')), true]] });
  },
  supplier_balances(ctx, r) {
    const t = tr(ctx.lang);
    const rows = r.rows.map((x, i) => `<tr><td class="c num">${i + 1}</td><td class="num w">${esc(x.code)}</td><td>${esc(x.name)}</td><td class="n">${M(x.opening)}</td><td class="n">${Mz(x.purchases)}</td><td class="n">${Mz(x.payments)}</td><td class="n b">${M(x.balance)}</td></tr>`).join('');
    const body = `${titleBlock(t('rep.supplier_balances'), period(ctx, r.from, r.to))}
${table([{ l: '#', c: 1, w: '30px' }, { l: t('common.code'), w: '72px' }, { l: t('common.supplier') }, { l: t('rep.opening'), n: 1 }, { l: t('sup.purchases'), n: 1 }, { l: t('sup.payments'), n: 1 }, { l: t('common.balance'), n: 1 }], rows)}
${sumBlock([[t('rep.opening'), M(r.totals.opening)], [t('rep.total_purchases'), M(r.totals.purchases)], [t('rep.total_payments'), M(r.totals.payments)], [t('common.closing_balance'), M(r.totals.balance), true]])}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.supplier_balances'), body });
  },
  expenses(ctx, r) {
    const t = tr(ctx.lang); const L = ctx.lang;
    const cats = r.categories.map(c => `<tr><td>${esc(L === 'en' ? c.name_en : c.name_ar)}</td><td class="n num">${c.count}</td><td class="n b">${M(c.amount)}</td><td class="n num">${r.total ? (c.amount * 100 / r.total).toFixed(1) : '0.0'}%</td></tr>`).join('');
    const det = r.rows.map((x, i) => `<tr><td class="c num">${i + 1}</td><td class="num">${D.greg(x.date)}</td><td class="num w">${esc(x.ref || '')}</td><td>${esc(L === 'en' ? x.name_en : x.name_ar)}</td><td>${esc(x.description)}</td><td class="n b">${M(x.amount)}</td></tr>`).join('');
    const body = `${titleBlock(t('rep.expenses'), period(ctx, r.from, r.to))}
${table([{ l: t('common.category') }, { l: t('common.count'), n: 1, w: '60px' }, { l: t('common.amount'), n: 1, w: '110px' }, { l: '%', n: 1, w: '60px' }], cats)}
<div style="height:12px"></div>
${table([{ l: '#', c: 1, w: '30px' }, { l: t('common.date'), w: '70px' }, { l: t('common.doc'), w: '96px' }, { l: t('common.category'), w: '120px' }, { l: t('common.memo') }, { l: t('common.amount'), n: 1, w: '92px' }], det)}
${sumBlock([[t('common.count'), `<span class="num">${r.rows.length}</span>`], [t('rep.vat_input'), r.vat_input == null ? '—' : M(r.vat_input)], [t('common.total'), M(r.total) + ' ' + esc(t('app.currency')), true]], 3)}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.expenses'), body });
  },
  work_orders(ctx, r) {
    const t = tr(ctx.lang);
    const rows = r.rows.map((x, i) => `<tr class="${x.status === 'cancelled' ? 'cx' : ''}"><td class="c num">${i + 1}</td><td class="num w">${esc(x.number)}</td><td class="num">${D.greg(x.date)}</td><td>${esc(x.customer_name)}<br><span style="color:var(--p-muted);font-size:9pt">${esc(x.title)}</span></td><td class="w">${esc(t('status.' + x.status))}</td><td class="num">${x.due_date ? D.greg(x.due_date) : '—'}</td><td class="n">${M(x.total)}</td><td class="n">${Mz(x.paid)}</td><td class="n b">${M(x.remaining)}</td></tr>`).join('');
    const body = `${titleBlock(t('rep.work_orders'), period(ctx, r.from, r.to) + (r.status ? `<br>${esc(t('common.status'))}: <b>${esc(t('status.' + r.status))}</b>` : ''))}
${table([{ l: '#', c: 1, w: '28px' }, { l: t('common.number'), w: '92px' }, { l: t('common.date'), w: '68px' }, { l: t('common.customer') }, { l: t('common.status'), w: '74px' }, { l: t('common.due_date'), w: '68px' }, { l: t('common.total'), n: 1, w: '80px' }, { l: t('common.paid'), n: 1, w: '80px' }, { l: t('common.remaining'), n: 1, w: '80px' }], rows)}
${sumBlock([[t('common.count'), `<span class="num">${r.rows.length}</span>`], [t('common.total'), M(r.totals.total)], [t('common.paid'), M(r.totals.paid)], [t('common.remaining'), M(r.totals.remaining), true]])}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.work_orders'), body, landscape: false });
  },
  quotations(ctx, r) {
    const t = tr(ctx.lang);
    const rows = r.rows.map((x, i) => `<tr class="${x.status === 'cancelled' ? 'cx' : ''}"><td class="c num">${i + 1}</td><td class="num w">${esc(x.number)}</td><td class="num">${D.greg(x.date)}</td><td>${esc(x.customer_name)}<br><span style="color:var(--p-muted);font-size:9pt">${esc(x.title || '')}</span></td><td class="w">${esc(t('status.' + x.status))}${x.wo_number ? `<br><span class="num" style="font-size:9pt">${esc(x.wo_number)}</span>` : ''}</td><td class="n">${M(x.subtotal)}</td><td class="n">${Mz(x.vat)}</td><td class="n b">${M(x.total)}</td></tr>`).join('');
    const body = `${titleBlock(t('rep.quotations'), period(ctx, r.from, r.to))}
${table([{ l: '#', c: 1, w: '28px' }, { l: t('common.number'), w: '92px' }, { l: t('common.date'), w: '68px' }, { l: t('common.customer') }, { l: t('common.status'), w: '90px' }, { l: t('common.subtotal'), n: 1, w: '86px' }, { l: t('common.vat'), n: 1, w: '74px' }, { l: t('common.total'), n: 1, w: '86px' }], rows)}
${sumBlock([[t('common.count'), `<span class="num">${r.rows.length}</span>`], [t('rep.conversion'), `<span class="num">${r.conversion}%</span>`], [t('common.vat'), M(r.totals.vat)], [t('common.total'), M(r.totals.total), true]])}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.quotations'), body });
  },
  journal(ctx, r) {
    const t = tr(ctx.lang); const L = ctx.lang;
    // each entry is its own tbody so an entry never splits across pages; thead repeats
    const groups = r.entries.map(e => `<tbody style="break-inside:avoid"><tr class="grp"><td class="num w">${esc(e.ref || '#' + e.id)}</td><td class="num">${D.greg(e.date)}</td><td colspan="3">${esc(e.memo)}${e.is_reversal ? ' ↺' : ''}</td></tr>` +
      e.lines.map(l => `<tr><td></td><td class="num">${esc(l.code)}</td><td>${esc(L === 'en' ? l.name_en : l.name_ar)}</td><td class="n">${Mz(l.debit)}</td><td class="n">${Mz(l.credit)}</td></tr>`).join('') + '</tbody>').join('');
    const cols = [{ l: t('rep.entry'), w: '96px' }, { l: t('rep.account_code'), w: '70px' }, { l: t('common.account') }, { l: t('common.debit'), n: 1, w: '96px' }, { l: t('common.credit'), n: 1, w: '96px' }];
    const body = `${titleBlock(t('rep.journal'), period(ctx, r.from, r.to))}
<table class="t"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}" style="${c.w ? 'width:' + c.w : ''}">${esc(c.l)}</th>`).join('')}</tr></thead>${groups || '<tbody></tbody>'}</table>
${sumBlock([[t('common.count'), `<span class="num">${r.entries.length}</span>`], [t('common.debit'), M(r.total_debit)], [t('common.credit'), M(r.total_credit), true]], 3)}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.journal'), body });
  },
  trial_balance(ctx, r) {
    const t = tr(ctx.lang); const L = ctx.lang;
    const rows = r.rows.map(x => `<tr><td class="num w">${esc(x.code)}</td><td>${esc(L === 'en' ? x.name_en : x.name_ar)}</td><td class="n">${M(x.debit)}</td><td class="n">${M(x.credit)}</td><td class="n b">${Mz(x.bal_debit)}</td><td class="n b">${Mz(x.bal_credit)}</td></tr>`).join('');
    const body = `${titleBlock(t('rep.trial_balance'), `${esc(t('rep.as_of'))}: <b class="num">${D.greg(r.to || ctx.today)}</b>`)}
${table([{ l: t('rep.account_code'), w: '70px' }, { l: t('common.account') }, { l: t('common.debit'), n: 1 }, { l: t('common.credit'), n: 1 }, { l: t('rep.bal_debit'), n: 1 }, { l: t('rep.bal_credit'), n: 1 }], rows)}
${sumBlock([[t('common.debit'), M(r.total_debit)], [t('common.credit'), M(r.total_credit)], [t('rep.bal_debit'), M(r.bal_debit)], [t('rep.bal_credit'), M(r.bal_credit)], [r.balanced ? t('rep.balanced') : t('rep.unbalanced'), r.balanced ? '✓' : '✗', true]], 5)}${signs(ctx)}`;
    return shell(ctx, { title: t('rep.trial_balance'), body });
  },
  payroll_sheet: payrollSheet,
};

function render(kind, data, ctx) {
  if (['receipt', 'payment', 'expense', 'bill', 'advance', 'transfer', 'opening'].includes(kind)) return voucher(ctx, kind, data);
  if (kind === 'quotation') return quotation(ctx, data);
  if (kind === 'work_order') return workOrder(ctx, data);
  if (kind === 'payroll') return payrollSheet(ctx, data);
  if (REPORTS[kind]) return REPORTS[kind](ctx, data);
  throw new Error('BAD_TYPE');
}

module.exports = { render, printTheme, esc, tr, shell, letterhead, letterheadHtml, companyBlock, companyAddress, printLogo, M, Mz, info, sumBlock, signs, table, titleBlock, period, words, dateBoth, dateCell, voucher, cssStr };
