#!/usr/bin/env node
// End-to-end run under Xvfb: seeds a DB, drives the real Electron app with Playwright, captures screenshots
// (AR light/dark + EN), exercises a UI posting flow, renders PDFs and verifies them page by page.
// Usage: TZ=Asia/Riyadh xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/e2e.js [outDir]
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '..', 'out'));
const SHOTS = path.join(OUT, 'screens'); const PDF = path.join(OUT, 'pdf');
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(PDF, { recursive: true });
const results = { screenshots: [], pdfs: [], checks: [], consoleErrors: [] };
const check = (name, ok, detail = '') => { results.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };

async function launch(userData) {
  const env = { ...process.env, ADSHOP_USER_DATA: userData, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow();
  win.on('console', m => { if (m.type() === 'error') results.consoleErrors.push(m.text()); });
  win.on('pageerror', e => results.consoleErrors.push('PAGEERROR ' + e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  return { app, win };
}
const settle = (win, ms = 700) => win.evaluate(() => document.fonts.ready).then(() => win.waitForTimeout(ms));
async function shot(win, name) { const f = path.join(SHOTS, name + '.png'); await settle(win); await win.screenshot({ path: f }); results.screenshots.push(f); return f; }
async function overflow(win, name) {
  const bad = await win.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll('.page *, .sidebar *, .topbar *')) {
      const cs = getComputedStyle(e);
      if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && ['hidden', 'clip'].includes(cs.overflowX) && cs.textOverflow !== 'ellipsis' && !e.closest('.sk,.chart,.tbl-wrap,.board,svg') && !e.classList.contains('ellipsis')) out.push((e.className || e.tagName) + '');
    }
    const page = document.querySelector('.content'); if (page && page.scrollWidth > page.clientWidth + 2) out.push('content-horizontal-scroll');
    return out.slice(0, 5);
  });
  check(`no clipped text: ${name}`, !bad.length, bad.join(', '));
}
const go = async (win, hash) => { await win.evaluate(h => { document.querySelectorAll('.toast').forEach(t => t.remove()); location.hash = h; }, hash); await win.waitForTimeout(250); await win.waitForSelector('.page > *', { timeout: 15000 }); await settle(win, 500); };
const api = (win, method, arg) => win.evaluate(([m, a]) => window.adshop.call(m, a), [method, arg]);

(async () => {
  // ---------- seed ----------
  const seedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-seed-'));
  console.log(cp.execFileSync('node', [path.join(__dirname, 'seed.js'), seedDir], { encoding: 'utf8' }).split('\n').slice(-4).join(' '));

  // ---------- first-run wizard (empty data dir) ----------
  if (process.env.E2E_SKIP_SHOTS !== '1') { const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-empty-'));
    const { app, win } = await launch(ud);
    await win.waitForSelector('.steps', { timeout: 20000 }); await shot(win, 'ar-light-01-wizard');
    await win.fill('[name=name_ar]', 'مطبعة الاختبار'); await win.click('button[type=submit]');
    await win.waitForSelector('[name=username]'); await win.fill('[name=name]', 'مدير'); await win.fill('[name=username]', 'admin'); await win.fill('[name=password]', 'secret1'); await win.fill('[name=password2]', 'secret1'); await win.click('button[type=submit]');
    await win.waitForSelector('[name=box_name]'); await win.click('button[type=submit]');
    await win.waitForSelector('.kpis', { timeout: 20000 }); check('wizard creates company + admin and opens dashboard', true);
    await app.close(); }

  // ---------- main run ----------
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-ud-'));
  fs.copyFileSync(path.join(seedDir, 'adshop.db'), path.join(ud, 'adshop.db'));
  const { app, win } = await launch(ud);
  await win.waitForSelector('form.lp-box', { timeout: 20000 });
  await shot(win, 'ar-light-00-login');
  await win.click('[data-tog=theme] [data-v=dark]'); await shot(win, 'ar-dark-00-login'); await win.click('[data-tog=theme] [data-v=light]');
  await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'wrong-pass'); await win.click('button[type=submit]');
  await win.waitForSelector('.toast.error'); check('wrong password rejected', true);
  await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.kpis .kpi .val', { timeout: 20000 });

  const ids = await win.evaluate(async () => {
    const c = (m, a) => window.adshop.call(m, a).then(r => r.data);
    const wo = (await c('wo.list', {}))[0]; const delivered = (await c('wo.list', { status: 'delivered' }))[0];
    const qt = (await c('qt.list', { status: 'converted' }))[0]; const qtOpen = (await c('qt.list', { status: 'sent' }))[0];
    const rv = (await c('docs.list', { type: 'receipt', filters: { status: 'posted' } })).find(r => r.work_order_id);
    const pv = (await c('docs.list', { type: 'payment', filters: { status: 'posted', purpose: 'supplier' } }))[0];
    const ex = (await c('docs.list', { type: 'expense', filters: { status: 'posted' } })).find(e => e.vat);
    const adv = (await c('docs.list', { type: 'advance', filters: {} }))[0];
    const prs = await c('docs.list', { type: 'payroll', filters: {} });
    const sups = await c('suppliers.list', {}); const emps = await c('employees.list', {});
    const busy = sups.find(s => s.name.includes('الخليج'));
    return { wo: wo.id, delivered: delivered.id, qt: qt.id, qtOpen: (qtOpen || qt).id, rv: rv.id, pv: pv.id, ex: ex.id, adv: adv.id, prDraft: prs.find(p => p.status === 'draft').id, prPosted: prs.find(p => p.status === 'posted').id, sup: busy.id, emp: emps.find(e => e.adv_balance > 0)?.id || emps[0].id };
  });

  const SCREENS = [
    ['02-dashboard', '/dashboard'], ['03-work-orders-board', '/work-orders'], ['04-work-order', `/work-orders/${ids.wo}`], ['05-work-order-delivered', `/work-orders/${ids.delivered}`],
    ['06-quotations', '/quotations'], ['07-quotation', `/quotations/${ids.qtOpen}`], ['08-receipts', '/receipts'], ['09-receipt-new', '/receipts/new'], ['10-receipt-posted', `/receipts/${ids.rv}`],
    ['11-payments', '/payments'], ['12-payment-posted', `/payments/${ids.pv}`], ['13-expenses', '/expenses'], ['14-expense', `/expenses/${ids.ex}`], ['15-cashboxes', '/cashboxes'],
    ['16-suppliers', '/suppliers'], ['17-supplier-statement', `/suppliers/${ids.sup}`], ['18-employees', '/employees'], ['19-employee', `/employees/${ids.emp}`], ['20-advances', '/advances'], ['21-advance', `/advances/${ids.adv}`],
    ['22-payroll-list', '/payroll'], ['23-payroll-draft', `/payroll/${ids.prDraft}`], ['24-payroll-posted', `/payroll/${ids.prPosted}`], ['25-reports', '/reports'], ['26-report-trial-balance', '/reports/trial_balance'],
    ['27-report-expenses', '/reports/expenses'], ['28-settings-company', '/settings/company'], ['29-settings-numbering', '/settings/numbering'], ['30-settings-printing', '/settings/printing'], ['31-settings-backup', '/settings/backup'],
    ['32-users', '/settings/users'], ['33-integrity', '/settings/integrity'], ['34-profile', '/profile'], ['35-transfer-new', '/transfers/new'], ['36-bill-new', `/bills/new?supplier_id=${ids.sup}`],
  ];
  const SKIP = process.env.E2E_SKIP_SHOTS === '1';
  if (!SKIP) for (const [n, h] of SCREENS) { await go(win, h); await shot(win, 'ar-light-' + n); await overflow(win, 'ar-light-' + n); }

  // overlays (light)
  if (!SKIP) {
  await go(win, '/dashboard');
  await win.keyboard.press('Control+k'); await win.waitForSelector('.palette'); await win.keyboard.type('WO-2026'); await win.waitForTimeout(500); await shot(win, 'ar-light-40-palette'); await win.keyboard.press('Escape'); await win.waitForTimeout(250);
  await go(win, '/suppliers'); await win.keyboard.press('Control+n'); await win.waitForSelector('.drawer'); await shot(win, 'ar-light-41-drawer-new-supplier'); await win.keyboard.press('Escape'); await win.waitForTimeout(300);
  await go(win, `/receipts/${ids.rv}`); await win.keyboard.press('Control+p'); await win.waitForSelector('.modal'); await shot(win, 'ar-light-42-print-dialog'); await win.keyboard.press('Escape'); await win.waitForTimeout(300);
  await win.click('[data-act=collapse]'); await go(win, '/dashboard'); await shot(win, 'ar-light-43-sidebar-collapsed'); await win.click('[data-act=collapse]');
  }

  // ---------- UI flow: create + post a receipt linked to a work order, then cancel it ----------
  await go(win, `/work-orders/${ids.wo}`);
  const woBefore = await api(win, 'wo.get', { id: ids.wo });
  const rec = woBefore.data.remaining > 0;
  if (rec) {
    await win.click('[data-act=receive]'); await win.waitForSelector('[name=received_from], [name=amount]');
    await win.fill('[name=amount]', '100'); await win.fill('textarea[name=memo]', 'دفعة اختبار من الواجهة');
    await shot(win, 'ar-light-44-receipt-form-filled');
    await win.click('.page-h [data-act=post]'); await win.waitForSelector('.modal'); await shot(win, 'ar-light-45-confirm-post');
    await win.click('.modal [data-act=yes]'); await win.waitForSelector('.page-h .chip.success', { timeout: 15000 });
    const woAfter = await api(win, 'wo.get', { id: ids.wo });
    check('UI receipt posting updates work-order paid', woAfter.data.paid === woBefore.data.paid + 10000, `${woBefore.data.paid} -> ${woAfter.data.paid}`);
    await win.click('.page-h [data-act=cancel]'); await win.waitForSelector('.modal textarea[name=reason]'); await win.fill('.modal textarea[name=reason]', 'اختبار إلغاء'); await win.click('.modal [data-act=yes]');
    await win.waitForSelector('.page-h .chip.danger', { timeout: 15000 });
    const woCancel = await api(win, 'wo.get', { id: ids.wo });
    check('UI cancel reverses the receipt', woCancel.data.paid === woBefore.data.paid);
  }
  // validation error shown on field
  await go(win, '/payments/new'); await win.click('.page-h [data-act=save]'); await win.waitForSelector('.err'); check('client shows field validation error', true);
  await shot(win, 'ar-light-46-validation-error');
  // negative box guard through API
  const neg = await api(win, 'docs.saveAndPost', { type: 'payment', data: { date: '2026-12-25', box_id: 1, amount: 999999999, purpose: 'capital', paid_to: 'x', method: 'cash' } });
  check('API rejects payment that would make the box negative', !neg.ok && neg.error.code === 'NEGATIVE_BOX');
  const forged = await win.evaluate(() => window.adshop.call('db.exec', { sql: 'DELETE FROM journal_lines' }));
  check('preload rejects unknown IPC method', !forged.ok && forged.error.code === 'BAD_METHOD');

  // ---------- lock screen ----------
  await win.keyboard.press('Control+l'); await win.waitForSelector('.lockscreen'); await shot(win, 'ar-light-47-lock');
  const locked = await api(win, 'dash.get', {}); check('API refuses calls while locked', !locked.ok && locked.error.code === 'LOCKED');
  await win.fill('.lockscreen [name=password]', 'Admin@123'); await win.click('.lockscreen button[type=submit]'); await win.waitForSelector('.lockscreen', { state: 'detached' });

  // ---------- dark ----------
  if (!SKIP) {
  await win.click('[data-act=theme]'); await win.waitForTimeout(400);
  for (const [n, h] of SCREENS.filter(([n]) => /dashboard|board|work-order$|receipt-new|receipt-posted|cashboxes|supplier-statement|payroll-posted|reports|trial|settings-company|users|employee$|quotation$/.test(n))) { await go(win, h); await shot(win, 'ar-dark-' + n); await overflow(win, 'ar-dark-' + n); }
  await go(win, '/dashboard'); await win.keyboard.press('Control+k'); await win.waitForSelector('.palette'); await win.keyboard.type('مصنع'); await win.waitForTimeout(500); await shot(win, 'ar-dark-40-palette'); await win.keyboard.press('Escape');
  await win.waitForTimeout(250); await go(win, `/payments/${ids.pv}`); await win.click('.page-h [data-act=cancel]'); await win.waitForSelector('.modal'); await shot(win, 'ar-dark-45-confirm-cancel'); await win.keyboard.press('Escape');

  // ---------- English ----------
  await win.click('[data-act=lang]'); await win.waitForTimeout(500);
  for (const [n, h] of SCREENS.filter(([n]) => /dashboard|work-order$|receipt-posted|supplier-statement|payroll-posted|reports|settings-company/.test(n))) { await go(win, h); await shot(win, 'en-dark-' + n); await overflow(win, 'en-dark-' + n); }
  await win.click('[data-act=theme]'); await win.waitForTimeout(300);
  for (const [n, h] of SCREENS.filter(([n]) => /dashboard|work-orders-board|receipt-new|quotation$|cashboxes|employee$|trial/.test(n))) { await go(win, h); await shot(win, 'en-light-' + n); await overflow(win, 'en-light-' + n); }
  await win.click('[data-act=lang]'); await win.waitForTimeout(500);
  }

  // ---------- staff role: restricted navigation ----------
  if (!SKIP) {
    await api(win, 'app.logout', {}); await win.evaluate(() => { location.hash = ''; location.reload(); });
    await win.waitForSelector('form.lp-box', { timeout: 20000 });
    await win.fill('[name=username]', 'fahad.staff'); await win.fill('[name=password]', 'Staff@123'); await win.click('button[type=submit]');
    await win.waitForSelector('.kpis', { timeout: 20000 }); await settle(win);
    const nav = await win.evaluate(() => [...document.querySelectorAll('.nav a')].map(a => a.dataset.nav));
    check('staff sees only permitted modules', !nav.includes('payroll') && !nav.includes('settings') && nav.includes('work_orders'), nav.join(','));
    await shot(win, 'ar-light-48-staff-dashboard');
    const f = await api(win, 'docs.list', { type: 'payment', filters: {} }); check('staff blocked from payments API', !f.ok && f.error.code === 'FORBIDDEN');
    await api(win, 'app.logout', {}); await win.evaluate(() => { location.hash = ''; location.reload(); });
    await win.waitForSelector('form.lp-box'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]'); await win.waitForSelector('.kpis');
  }

  // ---------- PDFs ----------
  const pdf = async (name, arg) => { const f = path.join(PDF, name + '.pdf'); const r = await api(win, 'print.run', { ...arg, action: 'pdf', savePath: f }); check(`pdf ${name} rendered`, r.ok && r.data.saved, r.ok ? `${r.data.bytes} bytes` : JSON.stringify(r.error)); results.pdfs.push(f); return f; };
  const year = { from: '2026-01-01', to: '2026-12-31' };
  const stAr = await pdf('supplier-statement-ar', { kind: 'supplier_statement', params: { supplier_id: ids.sup, ...year }, lang: 'ar' });
  const stEn = await pdf('supplier-statement-en', { kind: 'supplier_statement', params: { supplier_id: ids.sup, ...year }, lang: 'en' });
  const prAr = await pdf('payroll-sheet-ar', { kind: 'payroll', id: ids.prPosted, lang: 'ar' });
  const qtAr = await pdf('quotation-ar', { kind: 'quotation', id: ids.qtOpen, lang: 'ar' });
  await pdf('quotation-en', { kind: 'quotation', id: ids.qtOpen, lang: 'en' });
  const rvA5 = await pdf('receipt-voucher-ar-a5', { kind: 'receipt', id: ids.rv, lang: 'ar', paper: 'A5' });
  await pdf('receipt-voucher-ar-a4', { kind: 'receipt', id: ids.rv, lang: 'ar', paper: 'A4' });
  await pdf('receipt-voucher-en-a5', { kind: 'receipt', id: ids.rv, lang: 'en', paper: 'A5' });
  await pdf('payment-voucher-ar', { kind: 'payment', id: ids.pv, lang: 'ar' });
  await pdf('work-order-ar', { kind: 'work_order', id: ids.wo, lang: 'ar' });
  await pdf('trial-balance-ar', { kind: 'trial_balance', params: {}, lang: 'ar' });
  await pdf('general-journal-ar', { kind: 'journal', params: { from: '2026-12-01', to: '2026-12-31' }, lang: 'ar' });
  await pdf('box-movements-ar', { kind: 'box_movements', params: { box_id: 1, from: '2026-11-01', to: '2026-12-31' }, lang: 'ar' });
  await pdf('expenses-ar', { kind: 'expenses', params: { from: '2026-10-01', to: '2026-12-31' }, lang: 'ar' });
  await pdf('supplier-balances-ar', { kind: 'supplier_balances', params: {}, lang: 'ar' });
  await pdf('advance-statement-ar', { kind: 'advance_statement', params: { employee_id: ids.emp, ...year }, lang: 'ar' });
  await pdf('work-orders-report-ar', { kind: 'work_orders', params: year, lang: 'ar' });
  await pdf('quotations-report-ar', { kind: 'quotations', params: year, lang: 'ar' });
  await app.close();

  // ---------- page-by-page PDF verification ----------
  const pages = f => Number((cp.execFileSync('pdfinfo', [f], { encoding: 'utf8' }).match(/Pages:\s+(\d+)/) || [])[1]);
  const text = (f, p) => cp.execFileSync('pdftotext', ['-layout', '-f', String(p), '-l', String(p), f, '-'], { encoding: 'utf8' }).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const n = pages(stEn);
  check('supplier statement is multi-page', n >= 2, `${n} pages`);
  let theadAll = true, pnAll = true, totalsOnlyLast = true, hdrAll = true;
  for (let p = 1; p <= n; p++) {
    const tx = text(stEn, p);
    if (!/Credit/.test(tx) || !/Debit/.test(tx) || !/Description/.test(tx) || !/Balance/.test(tx)) theadAll = false;
    if (!new RegExp(`Page ${p} of ${n}`).test(tx)) pnAll = false;
    if (!/Supplier statement/.test(tx)) hdrAll = false;
    const hasTotals = /Closing balance due to/.test(tx) || /Total purchases/.test(tx);
    if ((p < n && hasTotals) || (p === n && !hasTotals)) totalsOnlyLast = false;
  }
  check('statement: table header repeats on every page', theadAll); check('statement: "Page X of Y" on every page', pnAll);
  check('statement: running header on every page', hdrAll); check('statement: totals/closing balance only on last page', totalsOnlyLast);
  const nAr = pages(stAr); let arPn = true;
  for (let p = 1; p <= nAr; p++) { const tx = text(stAr, p); if (!tx.includes(`${p}`) || !tx.includes(`${nAr}`) || !/صفحة|ﺻﻔﺤﺔ|ﺔﺤﻔﺻ/.test(tx)) arPn = false; }
  check('Arabic statement: page numbers on every page', arPn, `${nAr} pages`);
  // render PNGs for visual review
  for (const f of [stAr, stEn, prAr, qtAr, rvA5]) cp.execFileSync('pdftoppm', ['-r', '60', '-png', f, f.replace(/\.pdf$/, '')]);
  // row integrity: every running-balance row number appears exactly once across pages
  const allRows = []; for (let p = 1; p <= n; p++) for (const line of text(stEn, p).split('\n')) { const m = line.match(/^\s*(\d+)\s+\d{4}\/\d{2}\/\d{2}/); if (m) allRows.push(+m[1]); }
  check('statement: no row split or duplicated across pages', allRows.length > 0 && allRows.every((v, i) => v === i + 1), `${allRows.length} rows`);

  fs.writeFileSync(path.join(OUT, 'e2e-results.json'), JSON.stringify(results, null, 1));
  const failed = results.checks.filter(c => !c.ok);
  console.log(`\nE2E: ${results.checks.length - failed.length}/${results.checks.length} checks passed, ${results.screenshots.length} screenshots, ${results.pdfs.length} PDFs, console errors: ${results.consoleErrors.length}`);
  if (results.consoleErrors.length) console.log(results.consoleErrors.slice(0, 10));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
