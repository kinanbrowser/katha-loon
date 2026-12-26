'use strict';
// Prints documents/reports through a hidden, script-less BrowserWindow: system print dialog, save as PDF, or in-app preview (PDF bytes).
const { BrowserWindow, dialog, shell } = require('electron');
const fs = require('fs'); const path = require('path');
const C = require('../core');
const { V } = require('../core/validate');
const { REPORTS } = require('./api');
const P2 = require('../core/print2');
const R2 = require('../core/reports2');

function create({ getCore, tmpDir, fontDir, getWindow }) {
  fs.mkdirSync(tmpDir, { recursive: true });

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
    const base = core.settings(); const settings = x.print_override ? { ...base, print: { ...base.print, ...V.obj(x.print_override) } } : base; // live preview in the print designer
    const ctx = { lang, settings, units: C.inventory.unitMap(core.db), fontDir, today: core.today(), time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, userName: core.user ? core.user.name : '', paper,
      format: x.format === 'thermal' ? 'thermal' : 'a4', width: x.width, hideCost: !!x.hideCost };
    const kind = R2.REG[x.kind] ? 'report' : x.kind;
    const out = ['invoice', 'quotation', 'work_order', 'journal', 'stock', 'report'].includes(kind) ? P2.render2(kind, data, ctx) : C.print.render(kind, data, ctx);
    return { out, data, lang };
  }
  async function renderToWindow(x) {
    const { out, data } = html(x);
    const file = path.join(tmpDir, `print-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`);
    fs.writeFileSync(file, out, 'utf8');
    const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await win.loadFile(file);
    await new Promise(r => setTimeout(r, 250)); // let fonts settle
    return { win, file, data };
  }
  const nameFor = (x, data) => {
    const base = data.number || (data.supplier && data.supplier.code) || (data.party && data.party.code) || (data.employee && data.employee.code) || (data.box && data.box.name) || x.name || x.kind;
    return `${x.kind === 'report' ? x.name : x.kind}-${String(base).replace(/[\\/:*?"<>| ]+/g, '_')}.pdf`;
  };
  async function pdfOf(x) {
    const { win, file, data } = await renderToWindow(x);
    try { return { pdf: await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }), data }; }
    finally { win.destroy(); fs.rm(file, { force: true }, () => {}); }
  }

  async function run(x) {
    V.obj(x);
    const action = V.oneOf(x.action, ['print', 'pdf'], 'action', 'print');
    if (action === 'print') {
      const { win, file } = await renderToWindow(x);
      try {
        await new Promise((resolve, reject) => win.webContents.print({ silent: false, printBackground: true }, (ok, err) => (ok || err === 'cancelled' ? resolve() : reject(new Error(err)))));
        return { printed: true };
      } finally { win.destroy(); fs.rm(file, { force: true }, () => {}); }
    }
    const { pdf, data } = await pdfOf(x);
    let target;
    if (process.env.ADSHOP_E2E === '1' && x.savePath) target = String(x.savePath);
    else {
      const r = await dialog.showSaveDialog(getWindow(), { defaultPath: nameFor(x, data), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return { saved: false };
      target = r.filePath;
    }
    fs.writeFileSync(target, pdf);
    if (x.open && process.env.ADSHOP_E2E !== '1') shell.openPath(target);
    return { saved: true, path: target, bytes: pdf.length };
  }
  /** In-app preview: returns the PDF (base64) rendered exactly as it will print, plus a suggested file name. */
  async function preview(x) {
    V.obj(x);
    const { pdf, data } = await pdfOf(x);
    return { pdf: Buffer.from(pdf).toString('base64'), name: nameFor(x, data), bytes: pdf.length };
  }
  /** Save bytes produced by preview (renderer passes them back) without re-rendering. */
  return { run, preview, html };
}
module.exports = { create };
