#!/usr/bin/env node
// Windows x64 build from Linux/macOS/Windows without wine:
//  1. electron-builder packs dist/win-unpacked (+ portable zip); scripts/after-pack.js embeds icon/version (resedit).
//  2. System NSIS (makensis >= 3) compiles build/installer.nsi into dist/AdShop-Setup-<ver>-x64.exe.
'use strict';
const path = require('path'); const cp = require('child_process'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
(async () => {
  const pkg = require('../package.json');
  const files = await require('electron-builder').build({ projectDir: ROOT, win: ['dir', 'zip'], x64: true, publish: 'never' });
  const src = path.join(ROOT, 'dist', 'win-unpacked');
  if (!fs.existsSync(path.join(src, 'AdShop.exe'))) throw new Error('win-unpacked missing');
  const out = path.join(ROOT, 'dist', `AdShop-Setup-${pkg.version}-x64.exe`);
  cp.execFileSync('makensis', ['-V2', `-DVERSION=${pkg.version}`, `-DSRC_DIR=${src}`, `-DOUT_FILE=${out}`, path.join(ROOT, 'build', 'installer.nsi')], { stdio: 'inherit', cwd: path.join(ROOT, 'build') });
  console.log('Built:\n' + [...files, out].map(f => '  ' + path.relative(ROOT, f)).join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
