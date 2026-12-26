'use strict';
// Palette fuzzy scorer (renderer ESM) + Arabic normalisation parity with the core (shared/arabic.js, used by norm_ar in SQL).
const test = require('node:test'); const assert = require('node:assert');
const path = require('path'); const { pathToFileURL } = require('url');
const { normAr, fuzzyLike } = require('../src/shared/arabic');
const load = () => import(pathToFileURL(path.join(__dirname, '../src/renderer/js/lib/fuzzy.js')).href);

test('Arabic normalisation: hamza forms, taa marbuta, alef maqsura, tashkeel, tatweel, digits — renderer = core', async () => {
  const F = await load();
  const cases = ['أحمد', 'إبراهيم', 'آمنة', 'مستشفى', 'مُحَمَّد', 'مـــدارس', 'فاتورة ١٢٣', 'Gulf Events'];
  for (const s of cases) assert.strictEqual(F.normalize(s), normAr(s), s);
  assert.strictEqual(normAr('مُؤسَّسة الأُفُق'), 'مؤسسه الافق');
  assert.strictEqual(normAr('مستشفى'), 'مستشفي');
});
test('fuzzy LIKE pattern is an escaped subsequence', () => {
  assert.strictEqual(fuzzyLike('ab'), '%a%b%');
  assert.strictEqual(fuzzyLike('10%'), '%1%0%\\%%');
});
test('command-score style ranking: prefix > word start > scattered; no match = 0; highlights original indices', async () => {
  const { score } = await load();
  const s = q => score('مستشفى الشفاء التخصصي', q).score;
  assert.ok(s('مستشفي') > s('الشفاء'));
  assert.ok(s('الشفاء') > s('سشف'));
  assert.strictEqual(score('Invoices', 'xyz').score, 0);
  assert.ok(score('Invoices', 'inv').score > score('New invoice', 'inv').score);
  const r = score('مُحمد', 'محمد'); assert.deepStrictEqual(r.idx, [0, 2, 3, 4]); // tashkeel skipped, indices map to the original
  assert.ok(score('INV-2026-0003', 'inv 3').score > 0);
});
test('highlight wraps matched characters and escapes HTML', async () => {
  const { highlight } = await load();
  assert.strictEqual(highlight('a<b', [0, 2]), '<mark>a</mark>&lt;<mark>b</mark>');
});
