// Electron script: renders the key print templates of a seeded DB to PDF (no UI). Usage: electron scripts/render-pdfs.js <db> <outDir> [lang]
'use strict';
const { app } = require('electron');
const path = require('path'); const fs = require('fs');
const C = require('../src/core');
const printer = require('../src/main/printer');
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const [db, out, lang = 'ar'] = process.argv.slice(-3).length === 3 && !process.argv.slice(-3)[0].endsWith('.js') ? process.argv.slice(-3) : [process.argv[process.argv.length - 2], process.argv[process.argv.length - 1], 'ar'];
  fs.mkdirSync(out, { recursive: true });
  const kf = path.join(path.dirname(db), 'adshop.key'); const kr = fs.existsSync(kf) ? fs.readFileSync(kf, 'utf8') : ''; const store = await C.db.Store.open(db, kr.startsWith('plain:') ? { key: Buffer.from(kr.slice(6), 'base64') } : {}); const core = new C.Core(store, { clock: () => new Date('2026-12-25T10:30:00') });
  core.user = C.masters.withPerms(core, core.db.get("SELECT * FROM users WHERE role='admin' LIMIT 1"));
  const pr = printer.create({ getCore: () => core, tmpDir: path.join(out, '.tmp'), fontDir: path.join(__dirname, '..', 'src', 'renderer', 'fonts'), getWindow: () => null });
  const q = (sql, p = []) => core.db.val(sql, p);
  const big = q('SELECT invoice_id FROM sales_invoice_lines GROUP BY invoice_id ORDER BY COUNT(*) DESC LIMIT 1');
  const jobs = [
    ['01-tax-invoice-multipage', { kind: 'invoice', id: big }],
    ['02-tax-invoice', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='invoice' AND inv_type='standard' AND status='posted' AND doc_discount>0 ORDER BY id DESC LIMIT 1") }],
    ['03-simplified-a4', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='invoice' AND inv_type='simplified' AND status='posted' ORDER BY id DESC LIMIT 1") }],
    ['04-simplified-80mm', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='invoice' AND inv_type='simplified' AND status='posted' ORDER BY id DESC LIMIT 1"), format: 'thermal', width: 80 }],
    ['05-credit-note', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='credit' AND status='posted' ORDER BY id LIMIT 1") }],
    ['06-debit-note', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='debit' AND status='posted' ORDER BY id LIMIT 1") }],
    ['07-quotation', { kind: 'quotation', id: q("SELECT id FROM quotations WHERE customer_id IS NOT NULL ORDER BY id LIMIT 1") }],
    ['08-receipt-voucher', { kind: 'receipt', id: q("SELECT r.id FROM receipts r WHERE source='customer' AND (SELECT COUNT(*) FROM receipt_allocations WHERE receipt_id=r.id)>1 LIMIT 1"), paper: 'A5' }],
    ['09-payment-voucher', { kind: 'payment', id: q("SELECT p.id FROM payments p WHERE purpose='supplier' AND EXISTS (SELECT 1 FROM payment_allocations WHERE payment_id=p.id) LIMIT 1"), paper: 'A5' }],
    ['10-work-order', { kind: 'work_order', id: q("SELECT work_order_id FROM work_order_tasks GROUP BY work_order_id ORDER BY COUNT(*) DESC LIMIT 1") }],
    ['11-purchase-bill', { kind: 'bill', id: q('SELECT id FROM supplier_bills WHERE has_lines=1 ORDER BY id LIMIT 1'), paper: 'A4' }],
    ['12-vat-return-q4', { kind: 'report', name: 'vat_return', params: { period: '2026-Q4' } }],
    ['13-customer-statement', { kind: 'report', name: 'customer_statement', params: { customer_id: q("SELECT customer_id FROM sales_invoices GROUP BY customer_id ORDER BY COUNT(*) DESC LIMIT 1"), from: '2026-07-01', to: '2026-12-31' } }],
    ['14-income-statement', { kind: 'report', name: 'income_statement', params: { from: '2026-01-01', to: '2026-12-31' } }],
    ['15-balance-sheet', { kind: 'report', name: 'balance_sheet', params: { to: '2026-12-31' } }],
    ['16-trial-balance', { kind: 'report', name: 'trial_balance', params: { from: '2026-01-01', to: '2026-12-31' } }],
    ['17-customer-aging', { kind: 'report', name: 'customer_aging', params: { to: '2026-12-31' } }],
    ['18-journal-voucher', { kind: 'journal', id: q('SELECT id FROM journals LIMIT 1') }],
    ['19-stock-transfer', { kind: 'stock', id: q("SELECT id FROM stock_docs WHERE kind='transfer' LIMIT 1") }],
    ['20-simplified-58mm', { kind: 'invoice', id: q("SELECT id FROM sales_invoices WHERE kind='invoice' AND inv_type='simplified' AND status='posted' ORDER BY id DESC LIMIT 1"), format: 'thermal', width: 58 }],
  ];
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  for (const [name, x] of jobs) {
    if (only && !only.some(o => name.startsWith(o))) continue;
    try { const r = await pr.preview({ ...x, lang }); fs.writeFileSync(path.join(out, `${name}${lang === 'en' ? '-en' : ''}.pdf`), Buffer.from(r.pdf, 'base64')); console.log('ok', name, r.bytes); }
    catch (e) { console.error('FAIL', name, e.stack || e); }
  }
  app.quit();
});
