#!/usr/bin/env node
// Rasterises the brand SVGs (src/renderer/img/brand) with Chromium: transparent PNGs, the app icon (build/icon.png/.ico)
// and the default company logo (mark-512.png, used as the seeded/first-run letterhead logo).
// Usage: node scripts/brand-raster.js   (needs a display; see xenv.sh)
'use strict';
const { _electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..'); const B = path.join(ROOT, 'src/renderer/img/brand');
const jobs = [['mark-icon.svg', 1024, 1024, path.join(ROOT, 'build/icon.png'), 0.06], ['mark-icon.svg', 512, 512, path.join(B, 'mark-512.png'), 0],
  ['lockup.svg', 1600, 394, path.join(B, 'lockup.png'), 0], ['lockup-dark.svg', 1600, 394, path.join(B, 'lockup-dark.png'), 0]];
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, 'brand-raster-main.js'), '--no-sandbox'] });
  const win = await app.firstWindow();
  for (const [svg, w, h, out, pad] of jobs) {
    await win.setViewportSize({ width: w, height: h });
    const src = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(B, svg)).toString('base64');
    const p = Math.round(w * pad);
    await win.setContent(`<html><body style="margin:0;background:transparent"><img src="${src}" style="display:block;width:${w - 2 * p}px;height:${h - 2 * p}px;margin:${p}px;${pad ? 'border-radius:' + Math.round(w * .08) + 'px' : ''}"></body></html>`);
    await win.waitForTimeout(200);
    await win.screenshot({ path: out, omitBackground: true }); console.log('png', out);
  }
  await app.close();
  // ICO (PNG-compressed entries 16..256) from build/icon.png
  const { execFileSync } = require('child_process');
  execFileSync(process.env.PYTHON || (fs.existsSync('/usr/local/bin/python3') ? '/usr/local/bin/python3' : 'python3'), ['-c', `from PIL import Image\nim=Image.open('${path.join(ROOT, 'build/icon.png')}').convert('RGBA')\nim.save('${path.join(ROOT, 'build/icon.ico')}',sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])`]);
  fs.copyFileSync(path.join(ROOT, 'build/icon.png'), path.join(ROOT, 'src/renderer/img/icon.png'));
  console.log('ico ok');
})().catch(e => { console.error(e); process.exit(1); });
