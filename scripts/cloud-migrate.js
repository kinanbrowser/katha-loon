'use strict';
/**
 * Migration to/from the sync setup. The MAIN device keeps the real database file;
 * importing = placing an existing database (or trial.db) as the main device's DB.
 *   node scripts/cloud-migrate.js import <source.db> <mainDataDir>
 *   node scripts/cloud-migrate.js export <mainDataDir> <out.db>   (plain SQLite copy)
 * The app encrypts the DB at rest on next open (installation key). A safety copy of
 * any existing main DB is kept beside it. Never import over a live main device
 * while clients are connected — stop the program first.
 */
const fs = require('fs'); const path = require('path');
const { Store } = require('../src/core/db');
async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'import') {
    if (!fs.existsSync(a)) throw new Error('source not found: ' + a);
    fs.mkdirSync(b, { recursive: true });
    const dest = path.join(b, 'adshop.db');
    if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + '.before-import-' + Date.now());
    fs.copyFileSync(a, dest);
    const store = await Store.open(dest); // migrates + verifies integrity
    console.log('imported. schema', store.info().schema_version, 'invoices', store.val('SELECT COUNT(*) FROM sales_invoices'), 'users', store.val('SELECT COUNT(*) FROM users'));
    store.close();
  } else if (cmd === 'export') {
    const store = await Store.open(path.join(a, 'adshop.db'));
    fs.writeFileSync(b, store.exportBytes());
    console.log('exported to', b, 'invoices', store.val('SELECT COUNT(*) FROM sales_invoices'));
    store.close();
  } else { console.error('usage: cloud-migrate.js import <source.db> <mainDataDir> | export <mainDataDir> <out.db>'); process.exit(2); }
}
main().catch(e => { console.error(e.message); process.exit(1); });
