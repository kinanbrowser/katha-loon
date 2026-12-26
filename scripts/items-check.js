#!/usr/bin/env node
// Item form check (2.1.1 item C): new stock item through the UI with an extra unit (carton = 24, own barcode & price) and opening
// stock in two warehouses; verifies what the core saved, then adds an item from inside a new invoice ("New item") and checks the line.
// Usage: node scripts/items-check.js  (DISPLAY needed; see ../xenv.sh)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-items-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow(); const errs = []; win.on('pageerror', e => errs.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]'); await win.waitForSelector('.sidebar');
  const fails = []; const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? 'ok   ' : 'FAIL ') + m); };
  const setHidden = (sel, v) => win.evaluate(([s, val]) => { const i = document.querySelector(s); i.value = val; i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, String(v)]);
  // 1) new item with an extra unit + opening stock
  await win.evaluate(() => { location.hash = '#/products?new=1'; }); await win.waitForSelector('.drawer [name=name_ar]'); await win.waitForTimeout(600);
  await win.fill('.drawer [name=name_ar]', 'شريط LED مرن'); await win.fill('.drawer [name=sale_price]', '12'); await win.fill('.drawer [name=cost]', '5');
  await win.click('.drawer [data-act=urow-add]'); await win.waitForTimeout(300);
  await setHidden('.drawer [data-urow] [name="u.unit"]', 'carton'); await win.fill('.drawer [data-urow] [name="u.factor"]', '24');
  await win.fill('.drawer [data-urow] [name="u.barcode"]', '6281000099991'); await win.fill('.drawer [data-urow] [name="u.sale_price"]', '250');
  await win.waitForSelector('.drawer [data-orow]'); const whs = await win.$$eval('.drawer [data-orow]', r => r.map(x => +x.dataset.orow));
  await win.fill(`.drawer [data-orow="${whs[0]}"] [name="o.qty"]`, '100'); if (whs[1]) { await win.fill(`.drawer [data-orow="${whs[1]}"] [name="o.qty"]`, '20'); await win.fill(`.drawer [data-orow="${whs[1]}"] [name="o.cost"]`, '5.5'); }
  await win.click('.drawer [data-act=ok]'); await win.waitForTimeout(1200);
  const derr = await win.evaluate(() => { const d = document.querySelector('.drawer'); return d ? [...d.querySelectorAll('.has-error, .form-err, .err, [role=alert]')].map(e => (e.getAttribute('name') || '') + ':' + e.textContent.trim().slice(0, 120)).join(' | ') || 'drawer still open' : ''; });
  if (derr) console.log('drawer:', derr);
  const p = await win.evaluate(async () => { const l = (await window.adshop.call('products.list', {})).data.filter(x => x.name_ar === 'شريط LED مرن'); return l[0] ? (await window.adshop.call('products.get', { id: l[0].id })).data : null; });
  ok(!!p, 'item saved'); if (p) {
    ok(p.units.length === 1 && p.units[0].unit === 'carton' && p.units[0].factor === 24000 && p.units[0].barcode === '6281000099991' && p.units[0].sale_price === 25000, 'extra unit carton = 24, barcode, price 250.00');
    ok(p.total_qty === (whs[1] ? 120000 : 100000), 'opening qty in warehouses: ' + p.total_qty);
    ok(p.stock_value === 100 * 500 + (whs[1] ? 20 * 550 : 0), 'opening value at cost (default = item cost, per-warehouse override): ' + p.stock_value);
  }
  // 2) new item from inside an invoice
  await win.evaluate(() => { location.hash = '#/invoices/new'; }); await win.waitForSelector('[data-newitem]'); await win.waitForTimeout(500);
  await win.click('[data-newitem]'); await win.waitForSelector('.drawer [name=name_ar]'); await win.waitForTimeout(400);
  await win.fill('.drawer [name=name_ar]', 'خدمة قص ليزر'); await win.click('.drawer [data-act=ok]'); await win.waitForTimeout(1200);
  const line = await win.evaluate(() => { const tr = document.querySelector('[data-lines] tr[data-i]'); return tr ? { desc: tr.querySelector('[name=description]').value, prod: tr.querySelector('[name^="p_"]')?.value } : null; });
  ok(line && line.desc === 'خدمة قص ليزر' && +line.prod > 0, 'new item placed on the invoice line: ' + JSON.stringify(line));
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await app.close(); console.log(fails.length ? `FAILED ${fails.length}` : 'all item checks OK'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
