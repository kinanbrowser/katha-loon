// Lists t('key') usages in the renderer (and print/core) that are missing from ar.json / en.json.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const get = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
const ar = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/ar.json'))), en = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/en.json')));
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (!/vendor|fonts/.test(f)) walk(p); } else if (p.endsWith('.js')) files.push(p); } })(path.join(root, 'src/renderer/js'));
for (const f of fs.readdirSync(path.join(root, 'src/core'))) if (f.endsWith('.js')) files.push(path.join(root, 'src/core', f)); // print templates & reports
const miss = new Map();
for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-z0-9_]+\.[a-z0-9_.]+)'/gi)) {
  const k = m[1]; if (/[._]$/.test(k)) continue; if (get(ar, k) === undefined || get(en, k) === undefined) { if (!miss.has(k)) miss.set(k, new Set()); miss.get(k).add(path.relative(root, f)); }
}
for (const [k, fs2] of [...miss].sort()) console.log(k, '\t', [...fs2].join(','));
process.exitCode = miss.size ? 1 : 0;
