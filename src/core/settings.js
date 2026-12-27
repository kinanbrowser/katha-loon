'use strict';
const DEFAULTS = {
  company: { name_ar: '', name_en: '', tagline_ar: '', tagline_en: '', cr: '', vat_no: '', address_ar: '', address_en: '', phone: '', email: '', logo: '' },
  theme: 'system', lang: 'ar', palette: 'katha-loon',
  vat_rate: 1500,
  prefixes: { RV: 'RV', PV: 'PV', EX: 'EX', PI: 'PI', TR: 'TR', OB: 'OB', ADV: 'ADV', PR: 'PR', WO: 'WO', QT: 'QT', INV: 'INV', SIM: 'SIM', CRN: 'CRN', DBN: 'DBN', JV: 'JV', OS: 'OS', ADJ: 'ADJ', TRF: 'TRF' },
  number_pad: 4,
  allow_negative_box: false,
  allow_negative_stock: false,
  invoice_terms_ar: 'البضاعة المباعة لا ترد ولا تستبدل بعد التسليم إلا وفق سياسة الاسترجاع.\nيستحق السداد خلال المدة المتفق عليها.',
  invoice_terms_en: 'Goods sold are not returnable after delivery except per the return policy.\nPayment due within the agreed term.',
  default_due_days: 30,
  cost_centers_enabled: false,
  zatca: { phase: 1, env: 'developer', auto_submit: true, qr_position: 'top' },
  dashboard: null,
  security: { max_attempts: 5, lockout_minutes: 15, backup_keep: 15, backup_every_hours: 6 },
  default_box_id: null,
  quotation_validity_days: 15,
  quotation_terms_ar: 'الأسعار شاملة ضريبة القيمة المضافة 15%.\nيُدفع 50% عند الاعتماد والباقي عند التسليم.\nمدة التنفيذ تبدأ من تاريخ اعتماد التصميم.',
  quotation_terms_en: 'Prices include 15% VAT.\n50% payable on approval, balance on delivery.\nLead time starts from design approval.',
  auto_lock_minutes: 15,
  calendar_colors: {},
  vat_filing: 'quarterly', vat_filed: [],
  print: {
    paper: 'A4', voucher_paper: 'A5', margins: { top: 20, right: 14, bottom: 18, left: 14 },
    show_logo: true, header_text: '', footer_text: '',
    signatures_ar: 'المحاسب|المدير المالي|المستلم', signatures_en: 'Accountant|Finance Manager|Receiver',
    logo_position: 'start', show_bank: true, show_terms: true, show_signatures: true, show_stamp: true, show_hijri: true, show_seller_address: true, show_buyer_address: true,
    qr_position: 'top', bilingual: true, thermal_width: 80, accent: '#11100D', bank_name: '', bank_iban: '', bank_account_name: '',
  },
  setup_done: false,
};

function getAll(db) {
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  for (const r of db.all('SELECT key, value FROM settings')) {
    try { const v = JSON.parse(r.value); out[r.key] = (v && typeof v === 'object' && !Array.isArray(v) && out[r.key] && typeof out[r.key] === 'object') ? deepMerge(out[r.key], v) : v; } catch (_) { /* skip */ }
  }
  // 2.1.1 brand palette: the old default teal print accent follows the new ink default (a user-picked colour is kept)
  if (out.print && /^#0F766E$/i.test(out.print.accent || '')) out.print.accent = DEFAULTS.print.accent;
  return out;
}
function deepMerge(a, b) { const o = { ...a }; for (const k of Object.keys(b)) o[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') ? deepMerge(a[k], b[k]) : b[k]; return o; }
function get(db, key) { return getAll(db)[key]; }
function set(db, key, value) {
  if (!(key in DEFAULTS)) throw new Error('UNKNOWN_SETTING');
  db.run('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, JSON.stringify(value)]);
}
module.exports = { DEFAULTS, getAll, get, set };
