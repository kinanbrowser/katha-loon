'use strict';
// Color palette preference: stored per user via savePrefs, validated against
// the known palette list (renderer css/palettes.css + js/lib/palettes.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { C, fresh } = require('./helpers');

test('palette pref: known palettes save per user, unknown values are rejected', async () => {
  const core = await fresh();
  C.masters.login(core, 'admin', 'secret123');
  for (const p of ['katha-loon', 'whatsapp', 'claude', 'vercel']) {
    assert.equal(C.masters.savePrefs(core, { palette: p }).palette, p);
  }
  assert.throws(() => C.masters.savePrefs(core, { palette: 'neon' }), e => e.code === 'INVALID_CHOICE');
  assert.throws(() => C.masters.savePrefs(core, { palette: 42 }), e => e.code === 'INVALID_CHOICE');
  // a rejected value leaves the stored palette untouched
  assert.equal(C.masters.savePrefs(core, {}).palette, 'vercel');
  // themes Sami did not pick are not accepted
  assert.throws(() => C.masters.savePrefs(core, { palette: 'discord' }), e => e.code === 'INVALID_CHOICE');
});

test('global palette setting validates and theme primary reaches print templates', async () => {
  const { sanitizeSetting } = require('../src/main/api/settings');
  const core = await fresh();
  assert.equal(sanitizeSetting(core, 'palette', 'whatsapp'), 'whatsapp');
  assert.throws(() => sanitizeSetting(core, 'palette', 'discord'), e => e.code === 'INVALID_CHOICE');
  // the removed logo-accent setting is not writable anymore
  assert.throws(() => sanitizeSetting(core, 'accent', 'magenta'), e => e.code === 'UNKNOWN_SETTING');

  const print = require('../src/core/print');
  const th = print.printTheme({ palette: 'claude', print: {} });
  assert.equal(th.accent, '#C96442'); // claude primary, as in the starter
  assert.equal(th.accentFg, '#FFFFFF');
  assert.equal(th.soft, '#F3EDE3'); // claude paper tint, light even in dark mode
  assert.equal(print.printTheme({ palette: 'vercel', print: {} }).accent, '#000000');
  assert.equal(print.printTheme({ palette: 'whatsapp', print: {} }).accent, '#075E54');
  // custom print-designer color still wins when set
  assert.equal(print.printTheme({ print: { accent: '#123456' } }).accent, '#123456');
  // unknown values fall back to brand
  assert.equal(print.printTheme({ palette: 'neon', print: {} }).accent, '#11100D');
});
