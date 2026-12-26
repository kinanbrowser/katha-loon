#!/usr/bin/env node
// Portable Windows x64 build: electron-builder packs dist/win-unpacked and the portable zip.
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
(async () => {
  const files = await require('electron-builder').build({ projectDir: ROOT, win: ['zip'], x64: true, publish: 'never' });
  console.log('Built:\n' + files.map(f => '  ' + path.relative(ROOT, f)).join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
