'use strict';
/** Unit label for print: the units master (ctx.units, incl. custom units) first, then the built-in translation. */
const uLabel = (ctx, t, u) => ((ctx.units || {})[u] || [])[ctx.lang === 'en' ? 1 : 0] || t('units.' + u);
// v2 print templates: bilingual ZATCA tax invoices (standard / simplified / credit / debit) A4 + thermal 80/58mm, quotations,
// work-order job sheets, journal vouchers, stock documents and every report spec of the Reports hub.
// Rules: thead repeats on every page, rows never split, totals/words/bank/signatures come AFTER the table (last page only),
// "صفحة X من Y" via CSS page-margin boxes, numbers tabular & LTR-isolated, fixed column widths.
const P1 = require('./print');
const { fmtMoney, fmtQty } = require('./money');
const { amountToArabic, amountToEnglish } = require('./words');
const D = require('../shared/dates');
const qrlib = require('./vendor/qrcode');
const { esc, tr, M, Mz } = P1;

const BI = { // bilingual labels [ar, en]
  tax_invoice: ['فاتورة ضريبية', 'Tax Invoice'], simplified: ['فاتورة ضريبية مبسطة', 'Simplified Tax Invoice'], credit: ['إشعار دائن', 'Credit Note'], debit: ['إشعار مدين', 'Debit Note'],
  quotation: ['عرض سعر', 'Quotation'], number: ['رقم الفاتورة', 'Invoice No.'], note_no: ['رقم الإشعار', 'Note No.'], qt_no: ['رقم العرض', 'Quotation No.'], issue_date: ['تاريخ الإصدار', 'Issue Date'], issue_time: ['وقت الإصدار', 'Issue Time'],
  supply_date: ['تاريخ التوريد', 'Supply Date'], due_date: ['تاريخ الاستحقاق', 'Due Date'], valid_until: ['صالح حتى', 'Valid Until'], ref_invoice: ['الفاتورة الأصلية', 'Original Invoice'], reason: ['سبب الإصدار', 'Reason'],
  seller: ['البائع', 'Seller'], buyer: ['المشتري', 'Buyer'], customer: ['العميل', 'Customer'], name: ['الاسم', 'Name'], vat_no: ['الرقم الضريبي', 'VAT No.'], cr: ['السجل التجاري', 'CR No.'], other_id: ['رقم هوية آخر', 'Other ID'],
  address: ['العنوان الوطني', 'National Address'], phone: ['الهاتف', 'Phone'], payment: ['طريقة الدفع', 'Payment Means'],
  idx: ['م', '#'], desc: ['البيان', 'Description'], qty: ['الكمية', 'Qty'], unit: ['الوحدة', 'Unit'], price: ['سعر الوحدة', 'Unit Price'], discount: ['الخصم', 'Discount'], taxable: ['المبلغ الخاضع', 'Taxable Amt'],
  vat_rate: ['نسبة الضريبة', 'VAT %'], vat: ['ضريبة القيمة المضافة', 'VAT Amount'], line_total: ['المجموع شامل الضريبة', 'Total incl. VAT'],
  subtotal: ['الإجمالي غير شامل الضريبة', 'Total (Excl. VAT)'], total_discount: ['إجمالي الخصم', 'Total Discount'], total_taxable: ['الإجمالي الخاضع للضريبة', 'Total Taxable Amount'],
  total_vat: ['مجموع ضريبة القيمة المضافة', 'Total VAT'], grand_total: ['إجمالي المبلغ المستحق', 'Total Amount Due'], paid: ['المدفوع', 'Paid'], remaining: ['المتبقي', 'Balance Due'],
  words: ['المبلغ كتابةً', 'Amount in Words'], vat_breakdown: ['تفصيل ضريبة القيمة المضافة', 'VAT Breakdown'], category: ['الفئة', 'Category'], exemption: ['سبب الإعفاء', 'Exemption Reason'],
  bank: ['البيانات البنكية', 'Bank Details'], bank_name: ['البنك', 'Bank'], iban: ['الآيبان', 'IBAN'], account_name: ['اسم الحساب', 'Account Name'], terms: ['الشروط والأحكام', 'Terms & Conditions'], notes: ['ملاحظات', 'Notes'],
  receiver_sign: ['توقيع المستلم', 'Receiver Signature'], seller_sign: ['توقيع البائع', 'Authorized Signature'], stamp: ['الختم', 'Stamp'], approval: ['اعتماد العميل', 'Customer Approval'],
  th_vat: ['الضريبة', 'VAT'], th_total: ['الإجمالي', 'Total'], th_taxable: ['الخاضع للضريبة', 'Taxable'], th_price: ['السعر', 'Unit Price'],
  icv: ['عداد الفاتورة', 'ICV'], uuid: ['المعرّف الفريد', 'UUID'], zatca: ['حالة فاتورة', 'ZATCA'], thanks: ['شكراً لتعاملكم معنا', 'Thank you for your business'],
  cash: ['نقداً', 'Cash'], credit_tx: ['تحويل بنكي', 'Bank transfer'], bank_acc: ['حساب بنكي', 'Bank account'], card: ['بطاقة مدى/ائتمان', 'Card'], na: ['غير محدد', 'Not defined'],
};
const PAY = { 10: 'cash', 30: 'credit_tx', 42: 'bank_acc', 48: 'card', 1: 'na' };
const CAT = { S: ['خاضع للنسبة الأساسية', 'Standard rated'], Z: ['خاضع لنسبة الصفر', 'Zero rated'], E: ['معفى', 'Exempt'], O: ['خارج نطاق الضريبة', 'Out of scope'] };
const UNIT = { piece: ['قطعة', 'pc'], m2: ['م²', 'm²'], meter: ['م', 'm'], set: ['طقم', 'set'], sheet: ['لوح', 'sheet'], hour: ['ساعة', 'hr'], box: ['علبة', 'box'], roll: ['رول', 'roll'], pack: ['حزمة', 'pack'], kg: ['كجم', 'kg'], liter: ['لتر', 'L'], carton: ['كرتون', 'ctn'] };

function lbl(ctx, k, { stack = true, cls = '' } = {}) {
  const [ar, en] = BI[k] || [k, k];
  if (!ctx.bi) return esc(ctx.lang === 'en' ? en : ar);
  const first = ctx.lang === 'en' ? en : ar, second = ctx.lang === 'en' ? ar : en;
  return stack ? `<span class="bi ${cls}"><span>${esc(first)}</span><small dir="${ctx.lang === 'en' ? 'rtl' : 'ltr'}">${esc(second)}</small></span>` : `${esc(first)} <small class="sec">${esc(second)}</small>`;
}
const one = (ctx, k) => esc((BI[k] || [k, k])[ctx.lang === 'en' ? 1 : 0]);
const N = v => `<span class="num">${esc(v)}</span>`;
const pct = bp => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;
const greg = iso => (iso ? N(D.greg(iso)) : '—');
const hij = (ctx, iso) => (iso && ctx.showHijri ? `<small class="hj">${esc(D.hijri(iso, ctx.lang))}</small>` : '');

/** QR as crisp inline SVG (vector in PDF). */
function qrSvg(text, mm) {
  const q = qrlib(0, 'M'); q.addData(text, 'Byte'); q.make();
  const n = q.getModuleCount(); const quiet = 2; const size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${mm}mm" height="${mm}mm" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

function addressLines(a, ctx) {
  if (!a) return '';
  const parts = [[a.building_no, ctx.lang === 'en' ? 'Bldg' : 'مبنى'], [a.street], [a.district, ctx.lang === 'en' ? 'Dist.' : 'حي'], [a.city], [a.postal_code, ctx.lang === 'en' ? 'Postal' : 'الرمز البريدي'], [a.additional_no, ctx.lang === 'en' ? 'Add. No.' : 'الرقم الإضافي']];
  const s = parts.filter(([v]) => v).map(([v, p]) => (p ? `${p} ${v}` : v)).join('، ');
  return s + (a.country && a.country !== 'SA' ? ` — ${a.country}` : (s ? (ctx.lang === 'en' ? ' — Saudi Arabia' : ' — المملكة العربية السعودية') : ''));
}

// ---------- page shell for v2 documents ----------
function css(ctx, { small = false, thermal = false } = {}) {
  const A = (ctx.settings.print || {}).accent || '#11100D';
  return `
.bi{display:inline-flex;flex-direction:column;line-height:1.2}.bi small{font-size:7.2pt;font-weight:500;opacity:.78;margin-top:1px}
small.sec{font-size:7.5pt;font-weight:500;color:#64767A}
.hj{display:block;color:#64767A;font-size:7.6pt;line-height:1.2}
.qr{display:block}
.band{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:stretch;margin:${small ? 6 : 8}px 0 8px}
.band .ttl{border-inline-start:4px solid ${A};padding:4px 12px;display:flex;flex-direction:column;justify-content:center;background:#F4FAF9;border-radius:0 6px 6px 0}
[dir=ltr] .band .ttl{border-radius:0 6px 6px 0}[dir=rtl] .band .ttl{border-radius:6px 0 0 6px}
.band h2{font-size:${small ? 14 : 17}pt;font-weight:700;color:${A};line-height:1.25}
.band .h2en{font-size:${small ? 9.5 : 11}pt;font-weight:600;color:#475A58;letter-spacing:.2px}
.band .qrbox{border:1px solid #D5DEDD;border-radius:6px;padding:4px;display:flex;align-items:center;justify-content:center;background:#fff}
.meta{display:grid;grid-template-columns:repeat(var(--c,4),1fr);border:1px solid #D5DEDD;border-radius:6px;overflow:hidden;margin-bottom:8px;break-inside:avoid}
.meta>div{padding:5px 9px;border-inline-start:1px solid #E1E7E6;min-width:0}.meta>div:first-child{border-inline-start:0}
.meta .k{display:block;font-size:7.8pt;color:#64767A;margin-bottom:1px}.meta .k .bi small{font-size:6.8pt}.meta .v{font-size:9.6pt;font-weight:600;overflow-wrap:anywhere}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px;break-inside:avoid}
.party{border:1px solid #D5DEDD;border-radius:6px;overflow:hidden}
.party h3{background:${A};color:#fff;font-size:9.5pt;font-weight:700;padding:4px 10px;display:flex;justify-content:space-between;gap:8px}
.party h3 small{color:#DDF1EE;font-weight:500}
.party table{width:100%;border-collapse:collapse;font-size:8.8pt;table-layout:fixed}
.party td{padding:3px 10px;border-top:1px solid #EEF2F1;vertical-align:top}
.party td.k{width:34%;color:#64767A;font-size:8pt}
table.li{width:100%;border-collapse:collapse;table-layout:fixed;font-size:${small ? 8.4 : 8.8}pt}
.li thead{display:table-header-group}
.li th{background:${A};color:#fff;font-weight:600;padding:5px 5px;border:1px solid ${A};text-align:center;vertical-align:middle;font-size:8.2pt}
.li th .bi small{color:#DDF1EE;opacity:1}
.li td{padding:4px 5px;border:1px solid #E1E7E6;vertical-align:top}
.li tr{break-inside:avoid;page-break-inside:avoid}
.li tbody tr:nth-child(even) td{background:#F7FAF9}
.li .n{text-align:end;white-space:nowrap}.li .c{text-align:center}.li .d small{display:block;color:#64767A;font-size:7.6pt}
.foot{display:grid;grid-template-columns:1fr 46%;gap:12px;margin-top:10px;align-items:start;break-inside:avoid}
.endblk{break-inside:avoid;page-break-inside:avoid}.foot .wds{margin-top:0}
.foot .terms{margin-top:0;border:1px solid #D5DEDD;border-radius:6px;padding:6px 10px;font-size:8.4pt}.foot .terms h4{font-size:8.8pt;color:${A};margin-bottom:3px}
.tot{border:1px solid #D5DEDD;border-radius:6px;overflow:hidden}
.tot div{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 10px;border-top:1px solid #E9EEED;font-size:9pt}
.tot div:first-child{border-top:0}.tot .g{background:${A};color:#fff;font-weight:700;font-size:10.5pt;padding:7px 10px}.tot .g small.sec{color:#DDF1EE}
.tot .num{font-weight:600}
.box{border:1px solid #D5DEDD;border-radius:6px;padding:6px 10px;font-size:8.6pt;break-inside:avoid}
.box h4{font-size:8.8pt;color:${A};margin-bottom:3px}
.vb{width:100%;border-collapse:collapse;font-size:8.2pt}.vb td,.vb th{padding:2px 4px;border-bottom:1px solid #EEF2F1;text-align:start}.vb .n{text-align:end}
.wds{margin-top:8px;padding:7px 12px;border-radius:6px;background:#EFEFED;color:#2C2B28;font-weight:600;font-size:9pt;break-inside:avoid}
.wds .en{display:block;font-weight:500;color:#334;font-size:8.6pt;margin-top:2px}
.sg{display:grid;grid-template-columns:repeat(var(--n,3),1fr);gap:16px;margin-top:${small ? 30 : 44}px;break-inside:avoid}
.sg div{border-top:1px solid #9AAEAC;padding-top:4px;text-align:center;font-size:8.4pt;color:#475A58;min-height:0;position:relative}
.sg img{max-height:54px;max-width:110px;position:absolute;inset-inline-start:50%;top:-58px;transform:translateX(-50%);opacity:.9}
[dir=rtl] .sg img{transform:translateX(50%)}
.small-meta{font-size:7.4pt;color:#8A9D9A;margin-top:8px;direction:ltr;text-align:start;word-break:break-all}
.chk{display:inline-block;width:10px;height:10px;border:1px solid #475A58;border-radius:2px;vertical-align:-1px;margin-inline-end:6px}
.chk.on{background:${A};border-color:${A}}
${thermal ? '' : ''}`;
}
function docShell(ctx, { title, number, body, stamp, paper, landscape, thermal }) {
  // reuse v1 shell (letterhead, @page margin boxes with page X of Y, fonts, stamps) and add v2 css
  const html = P1.shell(ctx, { title, number, body, paper, landscape, stamp, lh: ctx.noLetterhead ? '' : letterhead2(ctx) });
  return html.replace('</style>', css(ctx, { small: paper === 'A5' }) + '</style>');
}
function letterhead2(ctx) {
  const S = ctx.settings; const c = S.company || {}; const P = S.print || {}; const pos = P.logo_position || 'start';
  const logo = P.show_logo !== false && c.logo && /^data:image\/(png|jpeg|webp);base64,/.test(c.logo) ? `<img class="logo" src="${c.logo}" alt="">` : '';
  const nameA = c.name_ar || c.name_en, nameE = c.name_en || '';
  const tagA = c.tagline_ar || '', tagE = c.tagline_en || '';
  const idRow = (k, v) => `<tr><td class="lk">${esc(BI[k][0])}${ctx.bi ? ` <small>${esc(BI[k][1])}</small>` : ''}</td><td>${N(v)}</td></tr>`;
  const ids = `<table class="ids">${c.vat_no ? idRow('vat_no', c.vat_no) : ''}${c.cr ? idRow('cr', c.cr) : ''}${c.phone ? idRow('phone', c.phone) : ''}${c.email ? `<tr><td colspan="2">${N(c.email)}</td></tr>` : ''}</table>`;
  const A = P.accent || '#11100D';
  const center = pos === 'center';
  return `<div class="lh2" style="display:grid;grid-template-columns:${center ? '1fr auto 1fr' : 'auto 1fr auto'};align-items:center;gap:14px;padding-bottom:9px;border-bottom:2px solid ${A}">
  ${center ? `<div style="font-size:8.6pt;color:#475A58;line-height:1.6">${ids}</div>${logo ? `<div style="text-align:center">${logo}<div style="font-weight:700;color:${A};font-size:13pt">${esc(nameA)}</div></div>` : `<div style="text-align:center;font-weight:700;color:${A};font-size:15pt">${esc(nameA)}</div>`}<div style="text-align:end;font-size:9pt;color:#475A58" dir="ltr">${esc(nameE)}<br>${esc(tagE)}</div>`
  : `${pos === 'start' ? logo || '<span></span>' : '<span></span>'}<div style="min-width:0"><div style="font-size:15.5pt;font-weight:700;color:${A};line-height:1.25">${esc(nameA)}</div>${ctx.bi && nameE ? `<div style="font-size:10pt;font-weight:600;color:#475A58" dir="ltr">${esc(nameE)}</div>` : ''}<div style="font-size:8.4pt;color:#64767A">${esc(ctx.lang === 'en' ? tagE || tagA : tagA)}</div></div><div style="font-size:8.6pt;color:#475A58;line-height:1.5">${pos === 'end' && logo ? logo : ''}${ids}</div>`}
</div><style>.lh2 img.logo{width:58px;height:58px;object-fit:contain;display:block}.lh2 table.ids{border-collapse:collapse;font-size:8.4pt;color:#475A58;margin-inline-start:auto}.lh2 table.ids td{padding:1px 0 1px 8px;text-align:start;white-space:nowrap}[dir=rtl] .lh2 table.ids td{padding:1px 8px 1px 0}.lh2 table.ids td.lk{color:#64767A}.lh2 table.ids td.lk small{font-size:7pt;color:#8A9D9A}${center ? '.lh2 img.logo{margin:0 auto}' : ''}</style>${P.header_text ? `<div class="extra">${esc(P.header_text)}</div>` : ''}`;
}

function sellerOf(ctx) { const c = ctx.settings.company || {}; return { name: c.name_ar, name_en: c.name_en, vat_no: c.vat_no, cr: c.cr, building_no: c.building_no, street: c.street, district: c.district, city: c.city, postal_code: c.postal_code, additional_no: c.additional_no, country: 'SA', phone: c.phone }; }
function partyCard(ctx, key, p, { showAddr = true } = {}) {
  const row = (k, v) => (v ? `<tr><td class="k">${lbl(ctx, k, { stack: false })}</td><td>${v}</td></tr>` : '');
  const addr = showAddr ? addressLines(p, ctx) : '';
  return `<div class="party"><h3><span>${one(ctx, key)}</span>${ctx.bi ? `<small>${esc(BI[key][ctx.lang === 'en' ? 0 : 1])}</small>` : ''}</h3><table>
${row('name', `<b>${esc(p.name || '—')}</b>${ctx.bi && p.name_en && p.name_en !== p.name ? `<br><span dir="ltr" style="color:#475A58">${esc(p.name_en)}</span>` : ''}`)}
${row('vat_no', p.vat_no ? N(p.vat_no) : '')}${row('cr', p.cr || p.cr_no ? N(p.cr || p.cr_no) : '')}${!p.vat_no && p.id_no ? row('other_id', `${esc(p.id_type || '')} ${N(p.id_no)}`) : ''}
${row('address', addr ? esc(addr) : '')}${row('phone', p.phone ? N(p.phone) : '')}</table></div>`;
}

// ---------- tax invoices & notes (A4/A5) ----------
function invoice(ctx, inv) {
  const P = ctx.settings.print || {}; ctx.bi = P.bilingual !== false; ctx.showHijri = P.show_hijri !== false;
  const kind = inv.kind === 'credit' ? 'credit' : inv.kind === 'debit' ? 'debit' : inv.inv_type === 'simplified' ? 'simplified' : 'tax_invoice';
  const [tAr, tEn] = BI[kind];
  const qr = inv.zatca && inv.zatca.qr ? inv.zatca.qr : null;
  const qrPos = P.qr_position || (ctx.settings.zatca || {}).qr_position || 'top';
  const metaCells = [
    [inv.kind === 'invoice' ? 'number' : 'note_no', N(inv.number || '—')],
    ['issue_date', `${greg(inv.date)}${hij(ctx, inv.date)}`],
    ['issue_time', inv.issue_time ? N(inv.issue_time) : '—'],
    ['supply_date', `${greg(inv.supply_date || inv.date)}${inv.supply_end_date ? ' – ' + greg(inv.supply_end_date) : ''}`],
  ];
  if (inv.kind === 'invoice' && inv.due_date) metaCells.push(['due_date', greg(inv.due_date)]);
  if (inv.kind !== 'invoice') metaCells.push(['ref_invoice', `${N(inv.ref_number || '—')}${inv.ref_date ? `<small class="hj">${esc(D.greg(inv.ref_date))}</small>` : ''}`]);
  metaCells.push(['payment', one(ctx, PAY[inv.payment_means] || 'na')]);
  const metaHtml = `<div class="meta" style="--c:${metaCells.length}">${metaCells.map(([k, v]) => `<div><span class="k">${lbl(ctx, k)}</span><span class="v">${v}</span></div>`).join('')}</div>`;
  const band = `<div class="band"${qr && qrPos === 'top' ? '' : ' style="grid-template-columns:1fr"'}><div class="ttl"><h2>${esc(ctx.lang === 'en' ? tEn : tAr)}</h2>${ctx.bi ? `<div class="h2en"><span dir="${ctx.lang === 'en' ? 'rtl' : 'ltr'}">${esc(ctx.lang === 'en' ? tAr : tEn)}</span></div>` : ''}</div>${qr && qrPos === 'top' ? `<div class="qrbox">${qrSvg(qr, 27)}</div>` : ''}</div>`;
  const buyer = { ...(inv.buyer || {}), name: inv.buyer_name || (inv.buyer || {}).name };
  // simplified: the buyer card prints whenever there is a real buyer — a chosen customer, or a walk-in with a typed name/phone
  const walkIn = inv.customer_code === 'CUS-0000';
  const showBuyer = inv.inv_type === 'standard' || !!(buyer.vat_no || buyer.street) || (!!inv.customer_code && !walkIn) || (walkIn && ((buyer.name && buyer.name !== inv.customer_name) || buyer.phone));
  const parties = `<div class="parties"${showBuyer ? '' : ' style="grid-template-columns:1fr"'}>${partyCard(ctx, 'seller', sellerOf(ctx), { showAddr: P.show_seller_address !== false })}${showBuyer ? partyCard(ctx, 'buyer', buyer, { showAddr: P.show_buyer_address !== false }) : ''}</div>`;
  // lines
  const hasDisc = inv.lines.some(l => l.line_discount + l.doc_discount > 0);
  const cols = [['idx', '5%', 'c'], ['desc', hasDisc ? '27%' : '33%', ''], ['qty', '8%', 'n'], ['unit', '6%', 'c'], ['th_price', '10%', 'n'], ...(hasDisc ? [['discount', '8%', 'n']] : []), ['th_taxable', '11%', 'n'], ['vat_rate', '6%', 'c'], ['th_vat', '9%', 'n'], ['th_total', '11%', 'n']];
  const unitOf = u => esc(((ctx.units || UNIT)[u] || UNIT[u] || [u, u])[ctx.lang === 'en' ? 1 : 0]);
  const rows = inv.lines.map((l, i) => `<tr><td class="c">${N(i + 1)}</td><td class="d">${esc(l.description)}${ctx.bi && l.product_name_en && l.product_name_en !== l.description ? `<small dir="ltr">${esc(l.product_name_en)}</small>` : ''}${l.sku ? `<small>${N(l.sku)}</small>` : ''}${l.width_cm && l.height_cm ? `<small>${N(`${l.width_cm}×${l.height_cm} cm × ${fmtQty(l.qty)}`)}</small>` : ''}${l.exempt_code ? `<small>${esc(l.exempt_code)}</small>` : ''}</td>
<td class="n">${N(fmtQty(l.billable_qty))}</td><td class="c">${unitOf(l.unit)}</td><td class="n">${M(l.unit_price)}</td>${hasDisc ? `<td class="n">${Mz(l.line_discount + l.doc_discount)}</td>` : ''}<td class="n">${M(l.net)}</td><td class="c">${N(pct(l.vat_rate))}</td><td class="n">${Mz(l.vat)}</td><td class="n"><b>${M(l.total)}</b></td></tr>`).join('');
  const table = `<table class="li"><colgroup>${cols.map(c => `<col style="width:${c[1]}">`).join('')}</colgroup><thead><tr>${cols.map(c => `<th>${lbl(ctx, c[0])}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  // totals (after the table => last page only)
  const cats = new Map(); for (const l of inv.lines) { const k = `${l.vat_cat}|${l.vat_rate}|${l.exempt_code || ''}`; const g = cats.get(k) || { cat: l.vat_cat, rate: l.vat_rate, code: l.exempt_code, reason: l.exempt_reason, taxable: 0, vat: 0 }; g.taxable += l.net; g.vat += l.vat; cats.set(k, g); }
  const tline = (k, v, cls = '') => `<div class="${cls}"><span>${lbl(ctx, k, { stack: false })}</span>${v}</div>`;
  const totals = `<div class="tot">${tline('subtotal', M(inv.gross))}${inv.discount ? tline('total_discount', M(-inv.discount)) : ''}${tline('total_taxable', M(inv.taxable))}${tline('total_vat', `${M(inv.vat)}`)}${tline('grand_total', `<span>${M(inv.total)} <small>${esc(ctx.lang === 'en' ? 'SAR' : 'ر.س')}</small></span>`, 'g')}${inv.status === 'posted' && inv.kind !== 'credit' && inv.paid + inv.credited > 0 ? tline('paid', M(inv.paid + inv.credited)) + tline('remaining', M(Math.max(0, inv.remaining))) : ''}</div>`;
  const breakdown = cats.size > 1 || [...cats.values()].some(g => g.cat !== 'S') ? `<div class="box"><h4>${lbl(ctx, 'vat_breakdown', { stack: false })}</h4><table class="vb"><tr><th>${one(ctx, 'category')}</th><th class="n">${one(ctx, 'taxable')}</th><th class="n">${one(ctx, 'vat_rate')}</th><th class="n">${one(ctx, 'vat')}</th></tr>${[...cats.values()].map(g => `<tr><td>${esc(CAT[g.cat][ctx.lang === 'en' ? 1 : 0])}${g.code ? `<br><small>${esc(g.code)} — ${esc(g.reason || '')}</small>` : ''}</td><td class="n">${M(g.taxable)}</td><td class="n">${N(pct(g.rate))}</td><td class="n">${M(g.vat)}</td></tr>`).join('')}</table></div>` : '';
  const bank = P.show_bank !== false && (P.bank_iban || P.bank_name) ? `<div class="box"><h4>${lbl(ctx, 'bank', { stack: false })}</h4>${P.bank_name ? `${one(ctx, 'bank_name')}: <b>${esc(P.bank_name)}</b><br>` : ''}${P.bank_account_name ? `${one(ctx, 'account_name')}: <b>${esc(P.bank_account_name)}</b><br>` : ''}${P.bank_iban ? `${one(ctx, 'iban')}: ${N(P.bank_iban.replace(/(.{4})/g, '$1 ').trim())}` : ''}</div>` : '';
  const terms = P.show_terms !== false && (inv.terms || '') ? `<div class="terms"><h4>${lbl(ctx, 'terms', { stack: false })}</h4>${esc(inv.terms)}</div>` : '';
  const notes = inv.notes ? `<div class="terms"><h4>${lbl(ctx, 'notes', { stack: false })}</h4>${esc(inv.notes)}</div>` : '';
  const wordsHtml = `<div class="wds">${lbl(ctx, 'words', { stack: false })}: ${esc(amountToArabic(inv.total))}${ctx.bi ? `<span class="en" dir="ltr">${esc(amountToEnglish(inv.total))}</span>` : ''}</div>`;
  const left = [inv.kind !== 'invoice' ? `<div class="box"><h4>${lbl(ctx, 'reason', { stack: false })}</h4>${esc(inv.reason || '')}</div>` : '', wordsHtml, breakdown, bank, notes, terms, qr && qrPos === 'bottom' ? `<div class="box" style="display:flex;align-items:center;gap:10px">${qrSvg(qr, 27)}<div style="font-size:7.6pt;color:#64767A">${esc(ctx.lang === 'en' ? 'Scan to verify with ZATCA (Fatoora)' : 'امسح الرمز للتحقق عبر تطبيق فاتورة')}</div></div>` : ''].filter(Boolean).join('<div style="height:8px"></div>');
  const stampImg = P.show_stamp !== false && (ctx.settings.company || {}).stamp ? `<img src="${ctx.settings.company.stamp}" alt="">` : '';
  const sign = P.show_signatures !== false ? `<div class="sg" style="--n:3"><div>${lbl(ctx, 'seller_sign', { stack: false })}</div><div>${stampImg}${lbl(ctx, 'stamp', { stack: false })}</div><div>${lbl(ctx, 'receiver_sign', { stack: false })}</div></div>` : '';
  const zu = inv.uuid || (inv.zatca && inv.zatca.uuid); const zi = inv.icv || (inv.zatca && inv.zatca.icv) || '';
  const zmeta = zu ? `<div class="small-meta">UUID ${esc(zu)} · ICV ${esc(zi)}${inv.zatca && inv.zatca.pih ? ' · PIH ' + esc(inv.zatca.pih) : ''}${inv.zatca && inv.zatca.status ? ' · ZATCA ' + esc(inv.zatca.status) : ''}</div>` : '';
  const body = `${band}${metaHtml}${parties}${table}<div class="endblk"><div class="foot"><div>${left}</div>${totals}</div>${sign}</div>${zmeta}`;
  const title = ctx.lang === 'en' ? tEn : tAr;
  return docShell(ctx, { title, number: inv.number, body, paper: P.paper === 'A5' ? 'A5' : 'A4', stamp: inv.status === 'draft' ? 'draft' : inv.status === 'cancelled' ? 'cancelled' : null });
}

// ---------- thermal receipt (80mm / 58mm) ----------
function thermal(ctx, inv) {
  const P = ctx.settings.print || {}; const w = Number(ctx.width || P.thermal_width || 80); const c = ctx.settings.company || {};
  const L = ctx.lang; const en = L === 'en'; const fs = w === 58 ? 7.4 : 8.6;
  const kind = inv.kind === 'credit' ? 'credit' : inv.kind === 'debit' ? 'debit' : inv.inv_type === 'simplified' ? 'simplified' : 'tax_invoice';
  const font = wt => `url("file://${require('path').join(ctx.fontDir, `IBMPlexSansArabic-${wt}.woff2`).replace(/\\/g, '/')}")`;
  const lines = inv.lines.map(l => `<div class="it"><div class="nm">${esc(l.description)}</div><div class="row"><span class="num">${esc(fmtQty(l.billable_qty))} × ${fmtMoney(l.unit_price)}${l.line_discount + l.doc_discount ? ` − ${fmtMoney(l.line_discount + l.doc_discount)}` : ''}</span><b class="num">${fmtMoney(l.total)}</b></div></div>`).join('');
  const qr = inv.zatca && inv.zatca.qr ? qrSvg(inv.zatca.qr, w === 58 ? 34 : 42) : '';
  const height = Math.max(150, 112 + inv.lines.length * 9 + (qr ? 48 : 0) + (inv.kind !== 'invoice' ? 10 : 0));
  const row = (k, v, b) => `<div class="row${b ? ' b' : ''}"><span>${k}</span><span class="num">${v}</span></div>`;
  return `<!doctype html><html lang="${L}" dir="${en ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src file:; img-src data: file:">
<style>@font-face{font-family:"P";src:${font('Regular')};font-weight:400}@font-face{font-family:"P";src:${font('SemiBold')};font-weight:600}@font-face{font-family:"P";src:${font('Bold')};font-weight:700}
@page{size:${w}mm ${height}mm;margin:3mm 3mm 4mm}*{box-sizing:border-box;margin:0;padding:0}body{font-family:"P";font-size:${fs}pt;color:#000;line-height:1.45}
.c{text-align:center}.num{font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate;white-space:nowrap}
h1{font-size:${fs + 2.6}pt;font-weight:700;line-height:1.25}h2{font-size:${fs + 1.2}pt;font-weight:700;margin:2mm 0 0}.sub{font-size:${fs - 1}pt}
hr{border:0;border-top:1px dashed #000;margin:2mm 0}.row{display:flex;justify-content:space-between;gap:2mm}.row.b{font-weight:700;font-size:${fs + 1.4}pt}
.it{padding:.6mm 0;border-bottom:1px dotted #999;break-inside:avoid}.it .nm{font-weight:600}.qr{margin:2mm auto 0}img.lg{max-width:22mm;max-height:16mm;display:block;margin:0 auto 1mm}
</style></head><body>
${c.logo && P.show_logo !== false ? `<img class="lg" src="${c.logo}" alt="">` : ''}<div class="c"><h1>${esc(c.name_ar || c.name_en)}</h1>${c.name_en ? `<div class="sub" dir="ltr">${esc(c.name_en)}</div>` : ''}
<div class="sub">${esc(BI.vat_no[0])} | VAT: <span class="num">${esc(c.vat_no || '')}</span></div>${c.cr ? `<div class="sub">${esc(BI.cr[0])}: <span class="num">${esc(c.cr)}</span></div>` : ''}<div class="sub">${esc(addressLines(sellerOf(ctx), ctx))}</div>
<h2>${esc(BI[kind][0])}</h2><div class="sub" dir="ltr">${esc(BI[kind][1])}</div></div><hr>
${row(`${esc(BI.number[0])} / No.`, esc(inv.number || '—'))}${row(`${esc(BI.issue_date[0])} / Date`, `${esc(D.greg(inv.date))} ${esc(inv.issue_time || '')}`)}${inv.kind !== 'invoice' ? row(`${esc(BI.ref_invoice[0])}`, esc(inv.ref_number || '')) : ''}
${(() => { const b = inv.buyer || {}; const wi = inv.customer_code === 'CUS-0000'; const nm = inv.buyer_name && (!wi || inv.buyer_name !== inv.customer_name) ? inv.buyer_name : '';
  return `${nm ? row(esc(BI.customer[0]), esc(nm)) : ''}${b.phone && (nm || !wi) ? row(esc(BI.phone[0]), esc(b.phone)) : ''}${b.vat_no ? row(esc(BI.vat_no[0]), esc(b.vat_no)) : ''}`; })()}<hr>${lines}<hr>
${row(`${esc(BI.subtotal[0])}`, fmtMoney(inv.gross))}${inv.discount ? row(esc(BI.total_discount[0]), '-' + fmtMoney(inv.discount)) : ''}${row(`${esc(BI.total_taxable[0])}`, fmtMoney(inv.taxable))}${row(`${esc(BI.total_vat[0])}${(r => (r.length === 1 ? ' ' + (r[0] / 100) + '%' : ''))([...new Set(inv.lines.filter(l => l.vat > 0).map(l => l.vat_rate))])}`, fmtMoney(inv.vat))}
<hr>${row(`${esc(BI.grand_total[0])} / Total`, `${fmtMoney(inv.total)} SAR`, true)}${inv.kind !== 'invoice' && inv.reason ? `<div class="sub" style="margin-top:1mm">${esc(BI.reason[0])}: ${esc(inv.reason)}</div>` : ''}
${qr ? `<div class="c">${qr}</div>` : ''}<div class="c sub" style="margin-top:2mm">${esc(BI.thanks[0])} — ${esc(BI.thanks[1])}</div>${inv.status === 'draft' ? `<div class="c" style="font-weight:700;margin-top:1mm">*** ${esc(tr(L)('print.draft_stamp'))} ***</div>` : ''}
</body></html>`;
}

// ---------- quotation ----------
function quotation(ctx, q) {
  const P = ctx.settings.print || {}; ctx.bi = P.bilingual !== false; ctx.showHijri = P.show_hijri !== false;
  const t = tr(ctx.lang);
  const meta = [['qt_no', N(q.number)], ['issue_date', `${greg(q.date)}${hij(ctx, q.date)}`], ['valid_until', greg(q.valid_until)]];
  const band = `<div class="band" style="grid-template-columns:1fr"><div class="ttl"><h2>${one(ctx, 'quotation')}</h2>${ctx.bi ? `<div class="h2en"><span dir="${ctx.lang === 'en' ? 'rtl' : 'ltr'}">${esc(BI.quotation[ctx.lang === 'en' ? 0 : 1])}</span></div>` : ''}</div></div>`;
  const metaHtml = `<div class="meta" style="--c:${meta.length + 1}">${meta.map(([k, v]) => `<div><span class="k">${lbl(ctx, k)}</span><span class="v">${v}</span></div>`).join('')}<div><span class="k">${esc(t('common.status'))}</span><span class="v">${esc(t('status.' + (q.display_status || q.status)))}</span></div></div>`;
  const cust = { name: q.customer_name, vat_no: q.customer_vat, phone: q.customer_phone };
  const inv = { lines: q.items.map(i => ({ description: i.description, billable_qty: i.billable_qty, qty: i.qty, unit: i.unit, width_cm: i.width_cm, height_cm: i.height_cm, unit_price: i.unit_price, line_discount: i.line_discount || 0, doc_discount: 0, net: i.line_net, vat_rate: i.line_vat && i.line_net ? Math.round(i.line_vat * 10000 / i.line_net / 100) * 100 : (q.vat_enabled ? q.vat_rate : 0), vat: i.line_vat, total: i.line_total })) };
  const hasDisc = inv.lines.some(l => l.line_discount > 0);
  const cols = [['idx', '5%', 'c'], ['desc', hasDisc ? '33%' : '41%'], ['qty', '9%'], ['unit', '7%'], ['th_price', '11%'], ...(hasDisc ? [['discount', '8%']] : []), ['th_taxable', '12%'], ['th_vat', '9%'], ['th_total', '11%']];
  const unitOf = u => esc(((ctx.units || UNIT)[u] || UNIT[u] || [u, u])[ctx.lang === 'en' ? 1 : 0]);
  const rows = inv.lines.map((l, i) => `<tr><td class="c">${N(i + 1)}</td><td class="d">${esc(l.description)}${l.width_cm && l.height_cm ? `<small>${N(`${l.width_cm}×${l.height_cm} cm × ${fmtQty(l.qty)}`)}</small>` : ''}</td><td class="n">${N(fmtQty(l.billable_qty))}</td><td class="c">${unitOf(l.unit)}</td><td class="n">${M(l.unit_price)}</td>${hasDisc ? `<td class="n">${Mz(l.line_discount)}</td>` : ''}<td class="n">${M(l.net)}</td><td class="n">${Mz(l.vat)}</td><td class="n"><b>${M(l.total)}</b></td></tr>`).join('');
  const table = `<table class="li"><colgroup>${cols.map(c => `<col style="width:${c[1]}">`).join('')}</colgroup><thead><tr>${cols.map(c => `<th>${lbl(ctx, c[0])}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  const tline = (k, v, cls = '') => `<div class="${cls}"><span>${lbl(ctx, k, { stack: false })}</span>${v}</div>`;
  const totals = `<div class="tot">${tline('subtotal', M(q.gross || q.subtotal + (q.discount || 0)))}${q.discount ? tline('total_discount', M(-q.discount)) : ''}${tline('total_taxable', M(q.subtotal))}${tline('total_vat', M(q.vat))}${tline('grand_total', `<span>${M(q.total)} <small>${esc(ctx.lang === 'en' ? 'SAR' : 'ر.س')}</small></span>`, 'g')}</div>`;
  const left = [q.title ? `<div class="box"><h4>${esc(t('common.title'))}</h4>${esc(q.title)}</div>` : '', (P.show_bank !== false && P.bank_iban) ? `<div class="box"><h4>${lbl(ctx, 'bank', { stack: false })}</h4>${esc(P.bank_name || '')}<br>${N(P.bank_iban.replace(/(.{4})/g, '$1 ').trim())}</div>` : '', q.terms ? `<div class="terms"><h4>${lbl(ctx, 'terms', { stack: false })}</h4>${esc(q.terms)}</div>` : '', q.notes ? `<div class="terms"><h4>${lbl(ctx, 'notes', { stack: false })}</h4>${esc(q.notes)}</div>` : ''].filter(Boolean).join('<div style="height:8px"></div>');
  const body = `${band}${metaHtml}<div class="parties">${partyCard(ctx, 'seller', sellerOf(ctx))}${partyCard(ctx, 'customer', cust)}</div>${table}<div class="foot"><div>${left}</div>${totals}</div>
<div class="wds">${lbl(ctx, 'words', { stack: false })}: ${esc(amountToArabic(q.total))}${ctx.bi ? `<span class="en" dir="ltr">${esc(amountToEnglish(q.total))}</span>` : ''}</div>
<div class="sg" style="--n:3"><div>${lbl(ctx, 'seller_sign', { stack: false })}</div><div>${(ctx.settings.company || {}).stamp ? `<img src="${ctx.settings.company.stamp}" alt="">` : ''}${lbl(ctx, 'stamp', { stack: false })}</div><div>${lbl(ctx, 'approval', { stack: false })}</div></div>`;
  return docShell(ctx, { title: one(ctx, 'quotation'), number: q.number, body, stamp: q.status === 'cancelled' ? 'cancelled' : null });
}

// ---------- work order job sheet ----------
function jobSheet(ctx, w) {
  const t = tr(ctx.lang); ctx.bi = false; const L = ctx.lang;
  const info = P1.info([[t('common.customer'), esc(w.customer_name)], [t('common.phone'), N(w.customer_phone || '—')], [t('common.due_date'), w.due_date ? greg(w.due_date) : '—'], [t('common.status'), esc(t('status.' + w.status))],
    [t('common.title'), esc(w.title)], [t('wo.assigned'), esc(w.employee_name || '—')], [t('priority.label'), esc(t('priority.' + w.priority))], [t('wo.progress'), N(`${w.progress || 0}%`)]]);
  const items = `<table class="li"><colgroup><col style="width:5%"><col style="width:45%"><col style="width:14%"><col style="width:12%"><col style="width:12%"><col style="width:12%"></colgroup><thead><tr><th>#</th><th>${esc(t('common.description'))}</th><th>${esc(t('wo.size'))}</th><th>${esc(t('common.qty'))}</th><th>${esc(t('common.unit'))}</th><th>${esc(t('wo.done'))}</th></tr></thead><tbody>
${w.items.map((it, i) => `<tr><td class="c">${N(i + 1)}</td><td class="d">${esc(it.description)}</td><td class="c">${it.width_cm && it.height_cm ? N(`${it.width_cm}×${it.height_cm}`) : '—'}</td><td class="n">${N(fmtQty(it.qty))}</td><td class="c">${esc(uLabel(ctx, t, it.unit))}</td><td class="c"><span class="chk"></span></td></tr>`).join('')}</tbody></table>`;
  const tasks = (w.tasks || []).length ? `<div class="box" style="margin-top:10px"><h4>${esc(t('wo.checklist'))}</h4>${w.tasks.map(x => `<div style="padding:2px 0"><span class="chk ${x.done ? 'on' : ''}"></span>${esc(x.title)}${x.stage ? ` <small class="sec">(${esc(t('status.' + x.stage))})</small>` : ''}${x.done_at ? ` <small class="sec">${esc(D.greg(x.done_at.slice(0, 10)))} — ${esc(x.done_by_name || '')}</small>` : ''}</div>`).join('')}</div>` : '';
  const stages = `<div class="box" style="margin-top:10px"><h4>${esc(t('wo.stages'))}</h4><table class="vb"><tr>${['new', 'design', 'printing', 'installation', 'delivered'].map(s => `<th>${esc(t('status.' + s))}</th>`).join('')}</tr><tr>${['new', 'design', 'printing', 'installation', 'delivered'].map(s => { const ev = (w.log || []).find(e => e.to_status === s); return `<td>${ev ? N(D.greg(ev.ts.slice(0, 10))) + `<br><small>${esc(ev.user_name || '')}</small>` : '<span class="chk"></span>'}</td>`; }).join('')}</tr></table></div>`;
  const body = `${P1.titleBlock(t('wo.job_sheet'), `${esc(t('common.number'))}: <b class="num">${esc(w.number)}</b><br>${esc(t('common.date'))}: ${P1.dateBoth(w.date, L)}`)}${info}${items}${tasks}${stages}
${w.notes ? `<div class="terms"><h4>${esc(t('common.notes'))}</h4>${esc(w.notes)}</div>` : ''}<div class="sg" style="--n:3"><div>${esc(t('wo.assigned'))}</div><div>${esc(t('wo.qc'))}</div><div>${esc(t('wo.customer_receipt'))}</div></div>`;
  return docShell(ctx, { title: t('wo.job_sheet'), number: w.number, body, stamp: w.status === 'cancelled' ? 'cancelled' : null });
}

// ---------- journal voucher & stock documents ----------
function journalVoucher(ctx, j) {
  const t = tr(ctx.lang); const L = ctx.lang;
  const rows = j.lines.map((l, i) => `<tr><td class="c">${N(i + 1)}</td><td>${N(l.code)}</td><td>${esc(L === 'en' ? l.name_en : l.name_ar)}${l.cc_code ? `<small style="display:block;color:#64767A">${esc(l.cc_code)} ${esc(L === 'en' ? l.cc_en : l.cc_ar)}</small>` : ''}</td><td>${esc(l.memo || '')}</td><td class="n">${Mz(l.debit)}</td><td class="n">${Mz(l.credit)}</td></tr>`).join('')
    + `<tr class="tt"><td></td><td></td><td><b>${esc(t('common.total'))}</b></td><td></td><td class="n"><b>${M(j.total)}</b></td><td class="n"><b>${M(j.total)}</b></td></tr>`;
  const body = `${P1.titleBlock(t(j.is_opening ? 'jv.opening_title' : 'jv.title'), `${esc(t('common.number'))}: <b class="num">${esc(j.number || t('common.expected_no'))}</b><br>${esc(t('common.date'))}: ${P1.dateBoth(j.date, L)}`)}
${P1.info([[t('common.memo'), esc(j.memo)], [t('jv.ref'), esc(j.ref || '—')], [t('common.status'), esc(t('status.' + j.status))], [t('common.created_by'), esc(j.created_by_name || '')]], 4)}
<table class="li"><colgroup><col style="width:5%"><col style="width:12%"><col style="width:31%"><col style="width:22%"><col style="width:15%"><col style="width:15%"></colgroup><thead><tr><th>#</th><th>${esc(t('rc.code'))}</th><th>${esc(t('rc.account'))}</th><th>${esc(t('common.memo'))}</th><th>${esc(t('rc.debit'))}</th><th>${esc(t('rc.credit'))}</th></tr></thead><tbody>${rows}</tbody></table>
<div class="wds">${esc(t('common.words'))}: ${esc(L === 'en' ? amountToEnglish(j.total) : amountToArabic(j.total))}</div>${P1.signs(ctx, [t('print.accountant'), t('print.manager'), t('jv.approved')])}`;
  return docShell(ctx, { title: t('jv.title'), number: j.number, body, stamp: j.status === 'draft' ? 'draft' : j.status === 'cancelled' ? 'cancelled' : null });
}
function stockDoc(ctx, d) {
  const t = tr(ctx.lang); const L = ctx.lang; const cost = !ctx.hideCost;
  const rows = d.lines.map((l, i) => `<tr><td class="c">${N(i + 1)}</td><td>${N(l.sku)}</td><td>${esc(L === 'en' ? l.name_en || l.name_ar : l.name_ar)}</td><td class="c">${esc(uLabel(ctx, t, l.unit))}</td><td class="n">${N(fmtQty(l.qty))}</td>${cost ? `<td class="n">${Mz(l.unit_cost)}</td><td class="n">${Mz(Math.abs(l.value))}</td>` : ''}<td>${esc(l.note || '')}</td></tr>`).join('');
  const body = `${P1.titleBlock(t('stk.k_' + d.kind), `${esc(t('common.number'))}: <b class="num">${esc(d.number || t('common.expected_no'))}</b><br>${esc(t('common.date'))}: ${P1.dateBoth(d.date, L)}`)}
${P1.info([[t('stk.warehouse'), esc(d.warehouse_name)], [d.kind === 'transfer' ? t('stk.to_warehouse') : t('stk.reason'), esc(d.kind === 'transfer' ? d.to_warehouse_name : d.reason || '—')], [t('common.memo'), esc(d.memo || '—')], [t('common.status'), esc(t('status.' + d.status))]], 4)}
<table class="li"><colgroup><col style="width:5%"><col style="width:12%"><col style="width:${cost ? 30 : 48}%"><col style="width:8%"><col style="width:11%">${cost ? '<col style="width:11%"><col style="width:12%">' : ''}<col style="width:11%"></colgroup><thead><tr><th>#</th><th>${esc(t('rc.sku'))}</th><th>${esc(t('rc.name'))}</th><th>${esc(t('common.unit'))}</th><th>${esc(t('common.qty'))}</th>${cost ? `<th>${esc(t('rc.unit_cost'))}</th><th>${esc(t('rc.value'))}</th>` : ''}<th>${esc(t('common.notes'))}</th></tr></thead><tbody>${rows}</tbody></table>
${P1.signs(ctx, [t('stk.storekeeper'), t('print.accountant'), t('print.manager')])}`;
  return docShell(ctx, { title: t('stk.k_' + d.kind), number: d.number, body, stamp: d.status === 'draft' ? 'draft' : d.status === 'cancelled' ? 'cancelled' : null });
}

// ---------- generic report spec ----------
function cellOf(ctx, c, v) {
  const t = tr(ctx.lang);
  if (v === null || v === undefined || v === '') return '<span class="z">—</span>';
  switch (c.t) {
    case 'money': return v === 0 ? '<span class="z">0.00</span>' : M(v);
    case 'qty': return N(fmtQty(v));
    case 'int': return N(String(v));
    case 'pct': return N(pct(v));
    case 'date': return N(D.greg(v));
    case 'code': return N(v);
    case 'unit': return esc(((ctx.units || {})[v] || [])[ctx.lang === 'en' ? 1 : 0] || t('units.' + v));
    case 'chip': { const s = String(v); if (s.includes('.')) return esc(t(s)); for (const k of ['status.' + s, 'doctypes.' + s]) { const x = t(k); if (x !== k) return esc(x); } return esc(s); }
    case 'label': return typeof v === 'object' ? (v.key ? esc(t(v.key)) : esc(ctx.lang === 'en' ? v.en || v.ar : v.ar || v.en)) : esc(String(v).includes('.') && /^[a-z]/.test(v) ? t(v) : v);
    default: return typeof v === 'object' ? esc(ctx.lang === 'en' ? v.en || v.ar : v.ar || v.en) : esc(v);
  }
}
function reportDoc(ctx, spec) {
  const t = tr(ctx.lang); const L = ctx.lang;
  const title = t('reports.' + spec.name);
  const p = spec.params || {};
  const meta = [p.from || p.to ? P1.period(ctx, p.from, p.to) : p.to ? `${esc(t('common.as_of'))}: <b class="num">${D.greg(p.to)}</b>` : '', p.period ? `<b class="num">${esc(p.period)}</b>` : ''].filter(Boolean).join('<br>');
  const wide = Math.max(...spec.sections.map(s => s.columns.length)) > 7;
  const sum = spec.summary && spec.summary.length ? P1.sumBlock(spec.summary.map(s => [t(s.l), s.t === 'money' ? M(s.v) : s.t === 'pct' ? N(pct(s.v)) : s.t === 'qty' ? N(fmtQty(s.v)) : N(String(s.v)), s.hl]), Math.min(spec.summary.length, 6)) : '';
  const secs = spec.sections.map(s => {
    const numeric = c => ['money', 'qty', 'int', 'pct'].includes(c.t);
    const head = `<thead><tr>${s.columns.map(c => `<th class="${numeric(c) ? 'n' : ''}">${esc(t(c.l))}</th>`).join('')}</tr></thead>`;
    const open = s.opening !== undefined && s.opening !== null ? `<tr class="ob"><td colspan="${s.columns.length - 1}">${esc(t('common.opening_balance'))}</td><td class="n">${typeof s.opening === 'number' && s.columns[s.columns.length - 1].t === 'qty' ? N(fmtQty(s.opening)) : M(s.opening)}</td></tr>` : '';
    const body = s.rows.map(r => `<tr class="${r._bold ? 'grp' : ''}">${s.columns.map((c, i) => `<td class="${numeric(c) ? 'n' : ''}"${i === 1 && r._level ? ` style="padding-inline-start:${7 + r._level * 12}px"` : ''}>${cellOf(ctx, c, r[c.k])}</td>`).join('')}</tr>`).join('');
    const tot = s.total ? `<tr class="tt">${s.columns.map((c, i) => `<td class="${numeric(c) ? 'n' : ''}">${i === 0 ? `<b>${esc(t('common.total'))}</b>` : s.total[c.k] !== undefined && s.total[c.k] !== null ? `<b>${cellOf(ctx, c, s.total[c.k])}</b>` : ''}</td>`).join('')}</tr>` : '';
    const ttl = s.title ? `<h3 class="st">${typeof s.title === 'object' ? esc(L === 'en' ? s.title.raw_en || s.title.raw : s.title.raw) : esc(t(s.title))}</h3>` : '';
    return `<div class="sec">${ttl}<table class="t">${head}<tbody>${open}${body || `<tr><td colspan="${s.columns.length}" class="c">${esc(t('common.no_data'))}</td></tr>`}${tot}</tbody></table></div>`;
  }).join('');
  const body = `${P1.titleBlock(title, meta)}${spec.subtitle ? `<div style="font-weight:600;margin:-4px 0 8px">${esc(spec.subtitle)}</div>` : ''}${sum}<div style="height:10px"></div>${secs}`;
  return docShell(ctx, { title, number: '', body, landscape: wide }).replace('</style>', '.st{font-size:10.5pt;color:#2C2B28;margin:12px 0 5px;break-after:avoid}.sec{margin-bottom:6px}.t tr.tt td{background:#EFEFED!important;border-top:1.5px solid #0F766E}</style>');
}

function render2(kind, data, ctx) {
  if (kind === 'invoice') return ctx.format === 'thermal' ? thermal(ctx, data) : invoice(ctx, data);
  if (kind === 'quotation') return quotation(ctx, data);
  if (kind === 'work_order') return jobSheet(ctx, data);
  if (kind === 'journal') return journalVoucher(ctx, data);
  if (kind === 'stock') return stockDoc(ctx, data);
  if (kind === 'report') return reportDoc(ctx, data);
  return P1.render(kind, data, ctx);
}
module.exports = { render2, invoice, thermal, quotation, jobSheet, reportDoc, qrSvg, BI };
