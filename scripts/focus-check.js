#!/usr/bin/env node
// Focus ring check: opens form routes, focuses every visible text control (keyboard Tab so :focus-visible applies)
// and fails if more than one element in the control's ancestor chain (up to .field) paints a focus ring.
// Usage: xvfb-run -a node scripts/focus-check.js [route ...]
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const routes = process.argv.slice(2).length ? process.argv.slice(2) : ['#/invoices/new', '#/receipts/new', '#/customers', '#/reports/vat', '#/settings'];
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-focus-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  const bad = []; let checked = 0;
  for (const r of routes) {
    await win.evaluate(h => { location.hash = h; }, r); await win.waitForTimeout(500); await win.waitForSelector('.page > *', { timeout: 8000 }).catch(() => {}); await win.waitForTimeout(500);
    const n = await win.evaluate(() => [...document.querySelectorAll('.page input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled]), .page textarea:not([disabled]), .page select:not([disabled])')].filter(e => e.offsetParent).length);
    for (let i = 0; i < n; i++) {
      const res = await win.evaluate(i => {
        const els = [...document.querySelectorAll('.page input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled]), .page textarea:not([disabled]), .page select:not([disabled])')].filter(e => e.offsetParent);
        const e = els[i]; if (!e) return null;
        const chain = []; for (let x = e; x && x !== document.body; x = x.parentElement) { chain.push(x); if (x.classList.contains('field') || x.classList.contains('page')) break; }
        const look = x => { const s = getComputedStyle(x); return s.boxShadow + '|' + s.outlineStyle + ' ' + s.outlineWidth; };
        document.activeElement && document.activeElement.blur(); const before = chain.map(look);
        e.focus({ focusVisible: true }); chain.forEach(x => x.getAnimations && x.getAnimations().forEach(a => a.finish()));
        const ring = (x, k) => { const s = getComputedStyle(x); const on = (s.boxShadow !== 'none') || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0); return on && look(x) !== before[k]; };
        const hits = chain.filter(ring).map(x => x.tagName.toLowerCase() + (typeof x.className === 'string' && x.className ? '.' + x.className.trim().split(/\s+/).join('.') : ''));
        return { id: (e.name || e.className || e.tagName), hits };
      }, i);
      if (!res) continue; checked++;
      if (res.hits.length > 1) bad.push(`${r} ${res.id}: ${res.hits.join(' > ')}`);
    }
  }
  await app.close();
  console.log(`focus-check: ${checked} controls, ${bad.length} double rings`); bad.forEach(b => console.log('  ' + b));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
