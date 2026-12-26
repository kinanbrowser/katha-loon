#!/usr/bin/env node
// Numeric field behaviour check (item 12): a field showing 0 / 0.00 empties on focus, typing gives exactly what was typed
// (no "0.005"/"10"), leaving it empty restores the formatted zero; a non-zero value is fully selected on focus.
// Usage: node scripts/numeric-check.js  (DISPLAY needed; see ../xenv.sh)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const SEL = 'input[inputmode="decimal"], input[data-type="money"], input[data-type="int"], input[data-type="qty"], input.num';
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-num-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  const fails = []; let zeros = 0, vals = 0;
  for (const r of ['/invoices/new', '/quotations/new', '/work-orders/new', '/receipts/new', '/expenses/new', '/journals/new']) {
    await win.evaluate(h => { location.hash = h; }, '#' + r); await win.waitForTimeout(500);
    // leaving an edited form asks to discard changes — confirm it
    await win.evaluate(() => { const b = document.querySelector('.overlay .modal-f .btn-danger, .overlay .modal-f .btn-primary'); if (b) b.click(); }); await win.waitForTimeout(900);
    const n = await win.$$eval(SEL, x => x.length);
    for (let i = 0; i < n; i++) {
      await win.evaluate(() => document.activeElement && document.activeElement.blur()); await win.waitForTimeout(60);
      const f = (await win.$$(SEL))[i]; if (!f) break;
      const s = await f.evaluate(x => ({ v: x.value, name: x.name, ok: !!x.offsetParent && !x.disabled && !x.readOnly }));
      if (!s.ok || s.v.trim() === '') continue;
      const zero = Number(s.v.replace(/,/g, '')) === 0; const label = `${r} [${s.name}="${s.v}"]`;
      await f.click({ timeout: 4000 }); await win.waitForTimeout(120);
      if (zero) {
        zeros++;
        if ((await f.inputValue()) !== '') fails.push(`${label}: zero not cleared on focus`);
        await win.keyboard.type('5'); if ((await f.inputValue()).replace(/,/g, '') !== '5') fails.push(`${label}: typing 5 gave "${await f.inputValue()}"`);
        await win.keyboard.press('Control+A'); await win.keyboard.press('Backspace'); await win.keyboard.press('Tab'); await win.waitForTimeout(120);
        if ((await f.inputValue()) !== s.v) fails.push(`${label}: empty on blur gave "${await f.inputValue()}" not "${s.v}"`);
      } else {
        vals++;
        const sel = await f.evaluate(x => x.selectionStart === 0 && x.selectionEnd === x.value.length);
        if (!sel) fails.push(`${label}: value not fully selected on focus`);
        await win.keyboard.press('Tab');
      }
    }
  }
  console.log(`numeric fields checked: ${zeros} zero, ${vals} non-zero`); console.log(fails.length ? 'FAILURES:\n' + fails.join('\n') : 'all numeric fields OK');
  await app.close(); process.exit(fails.length || !zeros ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
