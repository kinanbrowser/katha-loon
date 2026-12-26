'use strict';
// Money is always an integer number of halalas (1 SAR = 100 halalas).
// Quantities are integer thousandths ("milli") to keep all arithmetic exact.

function isInt(n) { return Number.isSafeInteger(n); }

/** Round a/b half-up (away from zero) for safe integers, b > 0. */
function divRound(a, b) {
  if (!isInt(a) || !isInt(b) || b <= 0) throw new Error('divRound: bad operands');
  const neg = a < 0; const x = Math.abs(a);
  const q = Math.floor(x / b); const r = x - q * b;
  const res = (r * 2 >= b) ? q + 1 : q;
  return neg ? -res : res;
}

/** Parse a user typed amount ("12,650.5" / "١٢٬٦٥٠٫٥") into halalas. Returns null when invalid. */
function parseMoney(input) {
  if (typeof input === 'number') { if (!isFinite(input)) return null; input = input.toFixed(2); }
  if (typeof input !== 'string') return null;
  let s = input.trim()
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u066C,\s]/g, '').replace(/\u066B/g, '.');
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return null;
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  const [i, f = ''] = s.split('.');
  const v = Number(i) * 100 + Number((f + '00').slice(0, 2));
  if (!isInt(v)) return null;
  return neg ? -v : v;
}

/** Parse a quantity with up to 3 decimals into thousandths. */
function parseQty(input) {
  if (typeof input === 'number') input = String(input);
  if (typeof input !== 'string') return null;
  const s = input.trim().replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/\u066B/g, '.').replace(/,/g, '');
  if (!/^\d+(\.\d{0,3})?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  return Number(i) * 1000 + Number((f + '000').slice(0, 3));
}

/** Format halalas as "12,650.00" (latin digits, tabular). */
function fmtMoney(h, { sign = false } = {}) {
  if (!isInt(h)) h = 0;
  const neg = h < 0; const a = Math.abs(h);
  const i = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const f = String(a % 100).padStart(2, '0');
  return (neg ? '-' : (sign && h > 0 ? '+' : '')) + i + '.' + f;
}

function fmtQty(m) {
  if (!isInt(m)) return '0';
  const i = Math.floor(m / 1000); const f = m % 1000;
  return f ? (i + '.' + String(f).padStart(3, '0').replace(/0+$/, '')) : String(i);
}

/**
 * Billable quantity (milli) for an item. For unit "m2" with width/height in cm, area*qty.
 */
function billableQty({ unit, qty, width_cm, height_cm }) {
  if (unit === 'm2' && width_cm > 0 && height_cm > 0) return divRound(width_cm * height_cm * qty, 10000);
  return qty;
}

/** Line net in halalas = qty(milli) * unit price(halalas) / 1000, rounded half-up. */
function lineNet(qtyMilli, unitPrice) { return divRound(qtyMilli * unitPrice, 1000); }

/** VAT for an amount with rate in basis points (1500 = 15%), rounded half-up. */
function vatOf(net, rateBp) { return divRound(net * rateBp, 10000); }

/** Split a VAT-inclusive gross amount into {net, vat} so that net + vat === gross. */
function splitInclusive(gross, rateBp) {
  const net = divRound(gross * 10000, 10000 + rateBp);
  return { net, vat: gross - net };
}

/**
 * Compute document totals with VAT rounded PER LINE.
 * items: [{unit, qty (milli), width_cm, height_cm, unit_price (halalas)}]
 */
function computeTotals(items, rateBp, vatEnabled = true) {
  let subtotal = 0, vat = 0;
  const lines = items.map(it => {
    const bq = billableQty(it);
    const net = lineNet(bq, it.unit_price);
    const v = vatEnabled ? vatOf(net, rateBp) : 0;
    subtotal += net; vat += v;
    return { ...it, billable_qty: bq, line_net: net, line_vat: v, line_total: net + v };
  });
  return { lines, subtotal, vat, total: subtotal + vat };
}

module.exports = { divRound, parseMoney, parseQty, fmtMoney, fmtQty, billableQty, lineNet, vatOf, splitInclusive, computeTotals, isInt };
