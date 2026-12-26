'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const M = require('../src/core/money'); const W = require('../src/core/words');

test('parseMoney / fmtMoney', () => {
  assert.equal(M.parseMoney('12,650.5'), 1265050);
  assert.equal(M.parseMoney('١٢٬٦٥٠٫٥٠'), 1265050);
  assert.equal(M.parseMoney('0.01'), 1);
  assert.equal(M.parseMoney('1.234'), null);
  assert.equal(M.parseMoney('abc'), null);
  assert.equal(M.fmtMoney(1265050), '12,650.50');
  assert.equal(M.fmtMoney(-5), '-0.05');
  assert.equal(M.fmtMoney(100, { sign: true }), '+1.00');
});
test('divRound half-up', () => {
  assert.equal(M.divRound(5, 10), 1); assert.equal(M.divRound(4, 10), 0); assert.equal(M.divRound(-5, 10), -1); assert.equal(M.divRound(15, 10), 2);
});
test('VAT 15% rounding per line', () => {
  assert.equal(M.vatOf(333, 1500), 50);   // 49.95 -> 50
  assert.equal(M.vatOf(1, 1500), 0);      // 0.15 -> 0
  assert.equal(M.vatOf(10, 1500), 2);     // 1.5 -> 2 (half-up)
  // three lines of 0.10 SAR: per-line VAT 0.02 each = 0.06, not 0.05 (document-level would be 0.045 -> 0.05)
  const t = M.computeTotals([{ unit: 'piece', qty: 1000, unit_price: 10 }, { unit: 'piece', qty: 1000, unit_price: 10 }, { unit: 'piece', qty: 1000, unit_price: 10 }], 1500);
  assert.equal(t.subtotal, 30); assert.equal(t.vat, 6); assert.equal(t.total, 36);
  assert.deepEqual(t.lines.map(l => l.line_vat), [2, 2, 2]);
});
test('area pricing m2 and fractional qty', () => {
  const t = M.computeTotals([{ unit: 'm2', width_cm: 600, height_cm: 120, qty: 1000, unit_price: 35000 }, { unit: 'piece', qty: 2500, unit_price: 3333 }], 1500);
  assert.equal(t.lines[0].billable_qty, 7200); // 7.2 m2
  assert.equal(t.lines[0].line_net, 252000);   // 7.2 * 350.00
  assert.equal(t.lines[0].line_vat, 37800);
  assert.equal(t.lines[1].line_net, 8333);     // 2.5 * 33.33 = 83.325 -> 83.33
  assert.equal(t.lines[1].line_vat, 1250);     // 12.4995 -> 12.50
  assert.equal(t.total, t.subtotal + t.vat);
});
test('splitInclusive keeps net+vat = gross', () => {
  for (const g of [1, 99, 115, 11500, 1265000, 123457]) { const s = M.splitInclusive(g, 1500); assert.equal(s.net + s.vat, g); }
  assert.deepEqual(M.splitInclusive(11500, 1500), { net: 10000, vat: 1500 });
});
test('Arabic amount in words', () => {
  assert.equal(W.amountToArabic(1265000), 'فقط اثنا عشر ألفاً وستمائة وخمسون ريالاً سعودياً لا غير');
  assert.equal(W.amountToArabic(100), 'فقط ريال سعودي واحد لا غير');
  assert.equal(W.amountToArabic(200), 'فقط ريالان سعوديان لا غير');
  assert.equal(W.amountToArabic(500), 'فقط خمسة ريالات سعودية لا غير');
  assert.equal(W.amountToArabic(1200000), 'فقط اثنا عشر ألف ريال سعودي لا غير');
  assert.equal(W.amountToArabic(100000), 'فقط ألف ريال سعودي لا غير');
  assert.equal(W.amountToArabic(200000), 'فقط ألفا ريال سعودي لا غير');
  assert.equal(W.amountToArabic(250000), 'فقط ألفان وخمسمائة ريال سعودي لا غير');
  assert.equal(W.amountToArabic(300000), 'فقط ثلاثة آلاف ريال سعودي لا غير');
  assert.equal(W.amountToArabic(20000000), 'فقط مئتا ألف ريال سعودي لا غير');
  assert.equal(W.amountToArabic(300000000), 'فقط ثلاثة ملايين ريال سعودي لا غير');
  assert.equal(W.amountToArabic(1250), 'فقط اثنا عشر ريالاً سعودياً وخمسون هللة لا غير');
  assert.equal(W.amountToArabic(25), 'فقط خمس وعشرون هللة لا غير');
  assert.equal(W.amountToArabic(1), 'فقط هللة واحدة لا غير');
  assert.equal(W.amountToArabic(0), 'فقط صفر ريال سعودي لا غير');
  assert.equal(W.amountToArabic(1234567), 'فقط اثنا عشر ألفاً وثلاثمائة وخمسة وأربعون ريالاً سعودياً وسبع وستون هللة لا غير');
  assert.throws(() => W.amountToArabic(-1));
});
test('English amount in words', () => {
  assert.equal(W.amountToEnglish(1265000), 'Twelve Thousand Six Hundred Fifty Saudi Riyals Only');
  assert.equal(W.amountToEnglish(100), 'One Saudi Riyal Only');
  assert.equal(W.amountToEnglish(1234567), 'Twelve Thousand Three Hundred Forty-Five Saudi Riyals and Sixty-Seven Halalas Only');
  assert.equal(W.amountToEnglish(5), 'Five Halalas Only');
  assert.equal(W.amountToEnglish(100100000), 'One Million One Thousand Saudi Riyals Only');
});
test('renderer words module is in sync with core', () => {
  const fs = require('fs'); const path = require('path');
  const a = fs.readFileSync(path.join(__dirname, '../src/core/words.js'), 'utf8').replace(/'use strict';\n|module\.exports.*\n/g, '');
  const b = fs.readFileSync(path.join(__dirname, '../src/renderer/js/lib/words.js'), 'utf8').replace(/\/\/ ESM copy.*\n|export \{.*\n/g, '');
  assert.equal(a, b);
});
