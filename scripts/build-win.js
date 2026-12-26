#!/usr/bin/env node
// Windows x64 build:
//  1. electron-builder packs dist/win-unpacked (+ portable zip); scripts/after-pack.js embeds icon/version (resedit).
//  2. NSIS compiles build/installer.nsi into dist/KTHA-LOON-Setup-<ver>-x64.exe.
//     It uses system makensis if installed, else the makensis that electron-builder keeps in its cache.
'use strict';
const path = require('path'); const cp = require('child_process'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');

function findMakensis() {
  const names = process.platform === 'win32' ? ['makensis.exe'] : ['makensis'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  // electron-builder's bundled NSIS (downloaded on its first NSIS build)
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache'),
    process.env.XDG_CACHE_HOME && path.join(process.env.XDG_CACHE_HOME, 'electron-builder'),
    path.join(os.homedir(), '.cache', 'electron-builder'),
  ].filter(Boolean);
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root)) {
      if (!entry.startsWith('nsis-') || entry.startsWith('nsis-resources')) continue;
      const base = path.join(root, entry);
      for (const sub of fs.readdirSync(base)) {
        for (const bin of ['Bin', '']) {
          for (const name of names) {
            const p = path.join(base, sub, bin, name);
            if (fs.existsSync(p)) return p;
          }
        }
      }
    }
  }
  return null;
}

(async () => {
  const pkg = require('../package.json');
  const files = await require('electron-builder').build({ projectDir: ROOT, win: ['dir', 'zip'], x64: true, publish: 'never' });
  const src = path.join(ROOT, 'dist', 'win-unpacked');
  if (!fs.existsSync(path.join(src, `${pkg.productName}.exe`))) throw new Error(`win-unpacked missing ${pkg.productName}.exe`);
  const makensis = findMakensis();
  if (!makensis) {
    throw new Error('makensis not found. Install NSIS 3 (https://nsis.sourceforge.io) and add it to PATH. The unpacked app is ready in dist\\win-unpacked.');
  }
  const out = path.join(ROOT, 'dist', `KTHA-LOON-Setup-${pkg.version}-x64.exe`);
  console.log('Using ' + makensis);
  cp.execFileSync(makensis, ['-V2', `-DVERSION=${pkg.version}`, `-DSRC_DIR=${src}`, `-DOUT_FILE=${out}`, path.join(ROOT, 'build', 'installer.nsi')], { stdio: 'inherit', cwd: path.join(ROOT, 'build') });
  console.log('Built:\n' + [...files, out].map(f => '  ' + path.relative(ROOT, f)).join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
