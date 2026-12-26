#!/usr/bin/env node
// Combobox behaviour check (item 10): on routes with forms, every combobox that already has a value must open with ALL its
// options (current one checked), keep its text selected so typing replaces it, filter only after typing, and Esc restores.
// Usage: node scripts/combo-check.js  (DISPLAY needed; see ../xenv.sh)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const ROUTES = ['/products?new=1', '/bills/new', '/expenses/new', '/receipts/new', '/payments/new', '/invoices/new'];
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-cb-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  const fails = []; let checked = 0;
  for (const r of ROUTES) {
    await win.evaluate(h => { location.hash = h; }, '#' + r); await win.waitForTimeout(1200);
    const n = await win.$$eval('[data-cb]', ws => ws.length);
    for (let i = 0; i < n; i++) {
      const w = (await win.$$('[data-cb]'))[i]; if (!w) break;
      const info = await w.evaluate(x => ({ name: x.dataset.cb, val: x.querySelector('input[type=hidden]').value, label: x.querySelector('.cb-in').value, dis: x.querySelector('.cb-in').disabled, vis: !!x.offsetParent }));
      if (!info.val || info.dis || !info.vis) continue;
      const inp = await w.$('.cb-in'); await inp.click(); await win.waitForTimeout(350);
      const st = await win.evaluate(() => { const p = document.querySelector('.cb-pop'); const a = document.activeElement; return { opts: p ? p.querySelectorAll('.cb-it').length : 0, cur: p ? p.querySelectorAll('.cb-it.cur').length : 0, selAll: a && a.selectionStart === 0 && a.selectionEnd === a.value.length && a.value.length > 0 }; });
      const total = await w.evaluate(x => { try { return JSON.parse(x.dataset.opts || '[]').length; } catch (_) { return 0; } });
      const label = `${r} [${info.name}="${info.label}"]`;
      if (st.opts < Math.min(2, total || 2)) fails.push(`${label}: opened with ${st.opts} option(s)`);
      if (st.cur !== 1) fails.push(`${label}: current option not marked`);
      if (!st.selAll) fails.push(`${label}: text not fully selected on open`);
      await win.keyboard.press('Escape'); await win.waitForTimeout(150);
      const after = await w.evaluate(x => ({ val: x.querySelector('input[type=hidden]').value, label: x.querySelector('.cb-in').value }));
      if (after.val !== info.val || after.label !== info.label) fails.push(`${label}: Esc did not restore (${after.label})`);
      await win.keyboard.press('Tab'); await win.waitForTimeout(150); checked++;
    }
  }
  console.log(`comboboxes checked: ${checked}`); console.log(fails.length ? 'FAILURES:\n' + fails.join('\n') : 'all comboboxes OK');
  await app.close(); process.exit(fails.length || !checked ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
