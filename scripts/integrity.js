#!/usr/bin/env node
// Integrity check for a KTHA LOON database. Usage: node scripts/integrity.js [path/to/adshop.db]
'use strict';
const path = require('path'); const fs = require('fs');
const C = require('../src/core');
(async () => {
  const file = path.resolve(process.argv[2] || path.join(__dirname, '..', '.tmp', 'seed', 'adshop.db'));
  if (!fs.existsSync(file)) { console.error('No database at', file); process.exit(2); }
  const core = new C.Core(await C.db.Store.open(file));
  const r = C.integrity.integrity(core);
  const tb = C.reports.trialBalance(core, {});
  console.log(`KTHA LOON integrity check — ${file}`);
  for (const c of r.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name.padEnd(38)} ${c.detail}`);
  console.log(`Trial balance: debit ${C.money.fmtMoney(tb.total_debit)} = credit ${C.money.fmtMoney(tb.total_credit)} → difference ${C.money.fmtMoney(tb.total_debit - tb.total_credit)}`);
  const docs = Object.entries(C.reports.DOC_TABLES).map(([t, tbl]) => `${t}: ${core.db.val(`SELECT COUNT(*) FROM ${tbl} WHERE status='posted'`)} posted / ${core.db.val(`SELECT COUNT(*) FROM ${tbl} WHERE status='cancelled'`)} cancelled / ${core.db.val(`SELECT COUNT(*) FROM ${tbl} WHERE status='draft'`)} draft`);
  console.log(docs.join('\n'));
  console.log(r.ok ? 'RESULT: OK' : 'RESULT: FAILED');
  process.exit(r.ok ? 0 : 1);
})();
