'use strict';
/* Web printing: renders the ORIGINAL print templates (core/print + core/print2) exactly as
   Electron does, then: preview/save-PDF via headless Chromium when available,
   direct print via the browser print dialog (bridge opens the HTML). */
const fs = require('fs'); const path = require('path'); const os = require('os');

function create({ appDir, getCore }) {
  const C = require(path.join(appDir, 'src/core'));
  const { V } = require(path.join(appDir, 'src/core/validate'));
  const P2 = require(path.join(appDir, 'src/core/print2'));
  const R2 = require(path.join(appDir, 'src/core/reports2'));
  const { REPORTS } = require(path.join(appDir, 'src/main/api'));
  const fontDir = path.join(appDir, 'src/renderer/fonts');

  function gather(core, x) {
    const k = x.kind;
    if (k === 'invoice') return C.sales.getInvoice(core, x.id);
    if (['receipt', 'payment', 'expense', 'bill', 'advance', 'transfer', 'opening', 'journal', 'stock'].includes(k)) return C.lists.getDoc(core, k, x.id);
    if (k === 'payroll') return C.payroll.getPayroll(core, x.id);
    if (k === 'quotation') return C.wo.getQuotation(core, x.id);
    if (k === 'work_order') return C.wo.getWorkOrder(core, x.id);
    if (k === 'report') { const p = { ...V.obj(x.params || {}) }; if (x.hideCost) p.hide_cost = true; return R2.run(core, V.str(x.name, 'name', { req: true }), p); }
    if (R2.REG[k]) return R2.run(core, k, V.obj(x.params || {}));
    if (REPORTS[k]) return C.reports[REPORTS[k]](core, V.obj(x.params || {}));
    throw new C.errors.AppError('BAD_TYPE');
  }
  function html(x) {
    const core = getCore();
    const lang = V.oneOf(x.lang, ['ar', 'en'], 'lang', core.settings().lang || 'ar');
    const paper = x.paper ? V.oneOf(x.paper, ['A4', 'A5'], 'paper') : null;
    const data = gather(core, x);
    const now = core.now();
    const base = core.settings(); const settings = x.print_override ? { ...base, print: { ...base.print, ...V.obj(x.print_override) } } : base;
    const ctx = { lang, settings, units: C.inventory.unitMap(core.db), fontDir, today: core.today(), time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, userName: core.user ? core.user.name : '', paper,
      format: x.format === 'thermal' ? 'thermal' : 'a4', width: x.width, hideCost: !!x.hideCost };
    const kind = R2.REG[x.kind] ? 'report' : x.kind;
    let out = ['invoice', 'quotation', 'work_order', 'journal', 'stock', 'report'].includes(kind) ? P2.render2(kind, data, ctx) : C.print.render(kind, data, ctx);
    // file:// font URLs (Electron) -> web font path served by this server
    out = out.replace(/file:\/\/[^"')]*\/(Cairo-[A-Za-z]+\.woff2)/g, '/fonts/$1');
    return { out, data, lang };
  }
  const nameFor = (x, data) => {
    const base = data.number || (data.supplier && data.supplier.code) || (data.party && data.party.code) || (data.employee && data.employee.code) || (data.box && data.box.name) || x.name || x.kind;
    return `${x.kind === 'report' ? x.name : x.kind}-${String(base).replace(/[\\/:*?"<>| ]+/g, '_')}.pdf`;
  };

  function chromiumPath() {
    if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
    const roots = [path.join(os.homedir(), '.cache/ms-playwright')];
    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      for (const e of fs.readdirSync(root).sort().reverse()) {
        for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
          const p = path.join(root, e, rel);
          if (fs.existsSync(p)) return p;
        }
      }
    }
    return null;
  }
  let browserPromise = null;
  async function pdfOf(x, origin) {
    const { out, data } = html(x);
    const exe = chromiumPath();
    if (!exe) { const e = new Error('PDF_UNAVAILABLE'); e.code = 'PDF_UNAVAILABLE'; throw e; }
    const { chromium } = require(path.join(appDir, 'node_modules/playwright-core'));
    if (!browserPromise) browserPromise = chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
    const browser = await browserPromise;
    const page = await browser.newPage();
    try {
      // absolute font URLs so headless Chromium can load Cairo from this server
      const doc = origin ? out.replace(/url\("\/fonts\//g, `url("${origin}/fonts/`) : out;
      await page.setContent(doc, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      await page.waitForTimeout(150);
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      return { pdf, data };
    } finally { await page.close().catch(() => {}); }
  }

  return {
    html,
    async close() { if (browserPromise) { const b = await browserPromise.catch(() => null); browserPromise = null; if (b) await b.close().catch(() => {}); } },
    async preview(x, origin) {
      V.obj(x);
      const { pdf, data } = await pdfOf(x, origin);
      return { pdf: Buffer.from(pdf).toString('base64'), name: nameFor(x, data), bytes: pdf.length };
    },
    async run(x, origin) {
      V.obj(x);
      const action = V.oneOf(x.action, ['print', 'pdf'], 'action', 'print');
      if (action === 'print') return { printHtml: html(x).out };
      const { pdf, data } = await pdfOf(x, origin);
      const name = nameFor(x, data);
      return { saved: true, path: name, bytes: pdf.length, download: { name, mime: 'application/pdf', base64: Buffer.from(pdf).toString('base64') } };
    },
  };
}
module.exports = { create };
