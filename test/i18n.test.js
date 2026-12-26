'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const ar = require('../src/i18n/ar.json'); const en = require('../src/i18n/en.json');
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'object' ? flat(v, p + k + '.') : [p + k]);
test('ar and en i18n files have identical keys', () => {
  const a = new Set(flat(ar)), e = new Set(flat(en));
  assert.deepEqual([...a].filter(k => !e.has(k)), []);
  assert.deepEqual([...e].filter(k => !a.has(k)), []);
});
test('placeholders match between languages', () => {
  const get = (o, k) => k.split('.').reduce((x, y) => x[y], o);
  for (const k of flat(ar)) { const ph = s => (s.match(/\{\w+\}/g) || []).sort().join(); assert.equal(ph(get(ar, k)), ph(get(en, k)), k); }
});
