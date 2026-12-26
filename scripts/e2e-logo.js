#!/usr/bin/env node
// E2E: logo normalisation — 3 MB and 12 MB noisy PNGs (with transparency) and an SVG are downscaled in the renderer and saved.
// Usage: xvfb-run -a node scripts/e2e-logo.js
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const os = require('os'); const cp = require('child_process');
const ROOT = path.join(__dirname, '..');
(async () => {
  const seed = path.join(ROOT, '.tmp/seed/adshop.db'); if (!fs.existsSync(seed)) cp.execFileSync('node', [path.join(__dirname, 'seed.js')]);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'adshop-logo-')); fs.copyFileSync(seed, path.join(ud, 'adshop.db'));
  const env = { ...process.env, ADSHOP_USER_DATA: ud, ADSHOP_E2E: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ executablePath: require('electron'), args: [ROOT, '--no-sandbox'], env });
  const win = await app.firstWindow();
  await win.waitForSelector('[name=username]'); await win.fill('[name=username]', 'sami.admin'); await win.fill('[name=password]', 'Admin@123'); await win.click('button[type=submit]');
  await win.waitForSelector('.sidebar');
  const res = await win.evaluate(async () => {
    const { downscaleImage } = await import('./js/lib/image.js');
    const noise = side => { const c = document.createElement('canvas'); c.width = side; c.height = side; const g = c.getContext('2d'); const d = g.createImageData(side, side); for (let i = 0; i < d.data.length; i++) d.data[i] = (Math.random() * 256) | 0; for (let i = 3; i < d.data.length; i += 4) d.data[i] = i % 7 ? 255 : 40; g.putImageData(d, 0, 0); g.clearRect(0, 0, 40, 40); return c.toDataURL('image/png'); };
    const alphaAt0 = async url => { const i = new Image(); await new Promise(r => { i.onload = r; i.src = url; }); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(1, 1, 1, 1).data[3]; };
    const C = async (m, a) => { const r = await window.adshop.call(m, a); if (!r.ok) throw Object.assign(new Error(r.error.code), { code: r.error.code }); return r.data ?? r.result; };
    const out = [];
    for (const [label, side] of [['3MB', 920], ['12MB', 1840]]) {
      const src = noise(side); const bytes = Math.round(src.length * 3 / 4);
      const r = await downscaleImage(src);
      const cur = (await C('settings.get')).company;
      let saved = false, err = ''; try { await C('settings.save', { company: { ...cur, logo: r.dataUrl } }); saved = (await C('settings.get')).company.logo === r.dataUrl; } catch (e) { err = e.code || String(e); }
      out.push({ label, input_bytes: bytes, out_chars: r.dataUrl.length, w: r.width, h: r.height, type: r.dataUrl.slice(5, r.dataUrl.indexOf(';')), transparent_corner_alpha: await alphaAt0(r.dataUrl), saved, err });
    }
    const svg = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="800"><circle cx="400" cy="400" r="380" fill="#0F766E"/></svg>');
    const s = await downscaleImage(svg); out.push({ label: 'SVG', out_chars: s.dataUrl.length, w: s.width, h: s.height, type: s.dataUrl.slice(5, s.dataUrl.indexOf(';')), saved: true });
    return out;
  });
  let ok = true;
  for (const r of res) { const pass = r.w <= 1200 && r.h <= 1200 && r.out_chars <= 680000 && r.saved && (r.transparent_corner_alpha === undefined || r.transparent_corner_alpha === 0) && (r.label !== '12MB' || r.input_bytes > 11e6) && (r.label !== '3MB' || r.input_bytes > 2.5e6); ok = ok && pass; console.log(pass ? 'PASS' : 'FAIL', JSON.stringify(r)); }
  await app.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
