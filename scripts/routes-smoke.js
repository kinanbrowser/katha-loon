#!/usr/bin/env node
// Route smoke: signs in on the seeded DB and opens EVERY route the app can reach — nav items, their "new" forms,
// every settings tab, every report, and the first saved record of each document list (opened by clicking its row).
// Fails (exit 1) on the generic error page, an uncaught page error, or a console error.
// Usage: xvfb-run -a node scripts/routes-smoke.js [lang=ar]   (needs DISPLAY; see ../xenv.sh)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const lang = process.argv[2] || 'ar';
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-routes-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); let errs = [];
  win.on('console', m => { if (m.type() === 'error') errs.push(m.text().split('\n')[0]); }); win.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  await win.evaluate(l => window.adshop.call('app.prefs', { lang: l }), lang); await win.reload(); await win.waitForSelector('.sidebar');
  const go = async r => { await win.evaluate(h => { location.hash = h; }, '#' + r); await win.waitForTimeout(350); await win.waitForSelector('.page > *', { timeout: 8000 }).catch(() => {}); await win.waitForTimeout(450); };
  const hrefs = sel => win.evaluate(s => [...document.querySelectorAll(s)].map(a => (a.getAttribute('href') || '').replace(/^#/, '')).filter(h => h.startsWith('/')), sel);
  const nav = await win.evaluate(async () => { const m = await import('app://adshop/js/nav.js'); return m.ALL_ITEMS.flatMap(i => [i.route, i.newRoute].filter(Boolean)); });
  await go('/settings/company'); const settings = await win.evaluate(() => [...document.querySelectorAll('.set-nav [data-sec]')].map(b => '/settings/' + b.dataset.sec));
  await go('/reports'); const reports = await hrefs('.page a[href^="#/reports/"]');
  const routes = [...new Set([...nav, ...settings, ...reports, '/profile'])];
  const fails = []; let n = 0;
  const check = async (label) => {
    const bad = await win.evaluate(() => !!document.querySelector('.page > .card > .empty [data-back]'));
    if (bad || errs.length) fails.push(`${label}: ${bad ? 'ERROR PAGE ' : ''}${errs.join(' | ')}`); n++; errs = [];
  };
  const tabs = async label => { const n = await win.$$eval('.page [data-tab]', b => b.length); for (let i = 0; i < n; i++) { const b = (await win.$$('.page [data-tab]'))[i]; if (!b) break; const name = await b.getAttribute('data-tab'); await b.click(); await win.waitForTimeout(600); await check(`${label} [tab ${name}]`); } };
  for (const r of routes) { await go(r); await check(r); await tabs(r); }
  // first record of each list (detail/editor pages)
  for (const r of ['/invoices', '/notes', '/quotations', '/work-orders', '/receipts', '/payments', '/expenses', '/advances', '/bills', '/journals', '/suppliers', '/employees', '/payroll', '/customers']) {
    await go(r); const row = await win.$('.page tr[data-id]');
    if (!row) continue; await row.click(); await win.waitForTimeout(900); await check(r + ' → first record'); await tabs(r + ' → first record');
  }
  console.log(`routes checked: ${n}`); console.log(fails.length ? 'FAILURES:\n' + fails.join('\n') : 'all routes OK');
  await app.close(); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
