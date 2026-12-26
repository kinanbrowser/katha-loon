// Quick smoke: launch app with seeded DB, log in, visit routes, collect console errors + screenshots.
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os');
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-ud-'));
  fs.copyFileSync(path.join(__dirname, '../.tmp/seed/adshop.db'), path.join(ud, 'adshop.db'));
  const out = process.argv[2] || '/tmp/smoke'; fs.mkdirSync(out, { recursive: true });
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env });
  const win = await app.firstWindow();
  const errs = [];
  win.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  win.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('form.lp-box', { timeout: 20000 });
  await win.screenshot({ path: out + '/login.png' });
  await win.fill('input[name=username]', 'sami.admin'); await win.fill('input[name=password]', 'Admin@123');
  await win.click('button[type=submit]');
  await win.waitForSelector('.kpis .kpi .val', { timeout: 20000 });
  await win.waitForTimeout(600);
  const routes = (process.argv[3] || '/dashboard').split(',');
  for (const r of routes) {
    await win.evaluate(r => { location.hash = r; }, r);
    await win.waitForTimeout(900);
    await win.screenshot({ path: `${out}/${r.replace(/[/?=&]/g, '_')}.png` });
  }
  console.log('ERRORS:', JSON.stringify(errs, null, 1));
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
