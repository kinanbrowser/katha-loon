#!/usr/bin/env node
// Quick visual check: seeds (or reuses) a DB, signs in, opens the given routes and screenshots each.
// Usage: xvfb-run -a node scripts/shot.js <outDir> [lang=ar] [theme=light] route1 route2 ...   (route "@js:<code>" runs code in page)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const [out, lang = 'ar', theme = 'light', ...routes] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-shot-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); const errs = [];
  win.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); win.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  await win.evaluate(([l, t]) => window.adshop.call('app.prefs', { lang: l, theme: t }), [lang, theme]); await win.reload(); await win.waitForSelector('.sidebar');
  let n = 0;
  for (const r of routes) {
    if (r.startsWith('@js:')) { await win.evaluate(r.slice(4)); await win.waitForTimeout(600); }
    else { await win.evaluate(h => { location.hash = h; }, r); await win.waitForTimeout(400); await win.waitForSelector('.page > *', { timeout: 8000 }).catch(() => {}); await win.waitForTimeout(700); }
    const f = path.join(out, `${String(++n).padStart(2, '0')}-${lang}-${theme}-${r.replace(/^@js:.*/, 'js').replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png`);
    await win.evaluate(() => document.fonts.ready); await win.screenshot({ path: f }); console.log('shot', f);
  }
  console.log('console errors:', errs.length ? errs.join('\n') : 'none');
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
