'use strict';
// Settings exposed to the renderer and validation of the values written through settings.save.
const { V } = require('../../core/validate');
const { fail } = require('../../core/errors');

const PUBLIC_KEYS = ['company', 'theme', 'lang', 'palette', 'vat_rate', 'prefixes', 'number_pad', 'allow_negative_box', 'allow_negative_stock', 'default_box_id', 'quotation_validity_days', 'quotation_terms_ar', 'quotation_terms_en', 'invoice_terms_ar', 'invoice_terms_en', 'default_due_days', 'cost_centers_enabled', 'auto_lock_minutes', 'print', 'setup_done', 'zatca', 'dashboard', 'security'];
const WRITABLE_KEYS = ['company', 'theme', 'lang', 'palette', 'vat_rate', 'prefixes', 'number_pad', 'allow_negative_box', 'allow_negative_stock', 'default_box_id', 'quotation_validity_days', 'quotation_terms_ar', 'quotation_terms_en', 'invoice_terms_ar', 'invoice_terms_en', 'default_due_days', 'cost_centers_enabled', 'auto_lock_minutes', 'print', 'dashboard', 'security'];

function publicSettings(core) {
  const s = core.settings();
  return Object.fromEntries(PUBLIC_KEYS.map(k => [k, s[k]]));
}

function sanitizeSetting(core, k, v) {
  const S = (x, f, o) => V.str(x, f, o);
  switch (k) {
    case 'company': { V.obj(v); const o = {}; for (const f of ['name_ar', 'name_en', 'tagline_ar', 'tagline_en', 'cr', 'vat_no', 'address_ar', 'address_en', 'phone', 'email', 'street', 'building_no', 'additional_no', 'district', 'city', 'postal_code', 'website']) o[f] = S(v[f], f, { max: 300 });
      if (!o.name_ar) fail('REQUIRED', { field: 'name_ar' });
      if (o.vat_no && !/^3\d{13}3$/.test(o.vat_no)) fail('BAD_VAT_NO', { field: 'vat_no' });
      if (o.cr && !/^\d{10}$/.test(o.cr)) fail('BAD_CR_NO', { field: 'cr' });
      if (o.building_no && !/^\d{4}$/.test(o.building_no)) fail('BAD_BUILDING_NO', { field: 'building_no' });
      if (o.postal_code && !/^\d{5}$/.test(o.postal_code)) fail('BAD_POSTAL_CODE', { field: 'postal_code' });
      if (o.additional_no && !/^\d{4}$/.test(o.additional_no)) fail('BAD_ADDITIONAL_NO', { field: 'additional_no' });
      o.logo = v.logo ? S(v.logo, 'logo', { max: 700000 }) : ''; if (o.logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.logo)) fail('BAD_IMAGE');
      o.stamp = v.stamp ? S(v.stamp, 'stamp', { max: 500000 }) : ''; if (o.stamp && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(o.stamp)) fail('BAD_IMAGE'); return o; }
    case 'theme': return V.oneOf(v, ['light', 'dark', 'system'], 'theme');
    case 'lang': return V.oneOf(v, ['ar', 'en'], 'lang');
    case 'palette': return V.oneOf(v, ['katha-loon', 'whatsapp', 'claude', 'vercel'], 'palette');
    case 'vat_rate': return V.int(v, 'vat_rate', { min: 0, max: 10000 });
    case 'prefixes': { V.obj(v); const o = {}; for (const key of Object.keys(core.settings().prefixes)) { o[key] = S(v[key] || core.settings().prefixes[key], 'prefix_' + key, { req: true, max: 8 }).toUpperCase(); if (!/^[A-Z0-9]{1,8}$/.test(o[key])) fail('INVALID_CHOICE', { field: 'prefix_' + key }); } return o; }
    case 'number_pad': return V.int(v, 'number_pad', { min: 3, max: 8 });
    case 'allow_negative_box': case 'allow_negative_stock': case 'cost_centers_enabled': return !!v;
    case 'default_box_id': return V.id(v, 'default_box_id', { req: false });
    case 'quotation_validity_days': return V.int(v, 'quotation_validity_days', { min: 1, max: 365 });
    case 'default_due_days': return V.int(v, 'default_due_days', { min: 0, max: 365 });
    case 'quotation_terms_ar': case 'quotation_terms_en': case 'invoice_terms_ar': case 'invoice_terms_en': return V.text(v, k);
    case 'auto_lock_minutes': return V.int(v, 'auto_lock_minutes', { min: 0, max: 240 });
    case 'dashboard': { V.obj(v); const s = JSON.stringify(v); if (s.length > 10000) fail('TOO_LONG'); return v; }
    case 'security': { V.obj(v); return { max_attempts: V.int(v.max_attempts ?? 5, 'max_attempts', { min: 0, max: 20 }), lockout_minutes: V.int(v.lockout_minutes ?? 15, 'lockout_minutes', { min: 1, max: 1440 }), backup_keep: V.int(v.backup_keep ?? 15, 'backup_keep', { min: 3, max: 100 }), backup_every_hours: V.int(v.backup_every_hours ?? 6, 'backup_every_hours', { min: 1, max: 168 }) }; }
    case 'print': { V.obj(v); const m = V.obj(v.margins || {}); const b = (f, d = true) => (v[f] === undefined ? d : !!v[f]); return {
      paper: V.oneOf(v.paper, ['A4', 'A5'], 'paper', 'A4'), voucher_paper: V.oneOf(v.voucher_paper, ['A4', 'A5'], 'voucher_paper', 'A5'),
      margins: { top: V.int(m.top, 'm_top', { min: 5, max: 40 }), right: V.int(m.right, 'm_side', { min: 5, max: 40 }), bottom: V.int(m.bottom, 'm_bottom', { min: 5, max: 40 }), left: V.int(m.left, 'm_side', { min: 5, max: 40 }) },
      show_logo: b('show_logo'), header_text: S(v.header_text, 'header_text', { max: 200 }), footer_text: S(v.footer_text, 'footer_text', { max: 200 }),
      signatures_ar: S(v.signatures_ar, 'signatures', { max: 200 }), signatures_en: S(v.signatures_en, 'signatures', { max: 200 }),
      logo_position: V.oneOf(v.logo_position, ['start', 'center', 'end'], 'logo_position', 'start'), qr_position: V.oneOf(v.qr_position, ['top', 'bottom'], 'qr_position', 'top'),
      show_bank: b('show_bank'), show_terms: b('show_terms'), show_signatures: b('show_signatures'), show_stamp: b('show_stamp'), show_hijri: b('show_hijri'), show_seller_address: b('show_seller_address'), show_buyer_address: b('show_buyer_address'), bilingual: b('bilingual'),
      thermal_width: V.oneOf(Number(v.thermal_width || 80), [58, 80], 'thermal_width', 80), accent: /^#[0-9a-fA-F]{6}$/.test(v.accent || '') ? v.accent : '#11100D',
      bank_name: S(v.bank_name, 'bank_name', { max: 80 }), bank_iban: S(v.bank_iban, 'bank_iban', { max: 34 }).replace(/\s+/g, '').toUpperCase(), bank_account_name: S(v.bank_account_name, 'bank_account_name', { max: 120 }) }; }
    default: return fail('UNKNOWN_SETTING');
  }
}

module.exports = { PUBLIC_KEYS, WRITABLE_KEYS, publicSettings, sanitizeSetting };
