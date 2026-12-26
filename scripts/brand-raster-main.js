'use strict';
// minimal Electron main for scripts/brand-raster.js: one transparent window
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => { const w = new BrowserWindow({ width: 1024, height: 1024, transparent: true, frame: false, show: true, webPreferences: { sandbox: true } }); w.loadURL('about:blank'); });
