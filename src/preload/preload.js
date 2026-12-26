'use strict';
// Narrow bridge: exposes ONE function that forwards an allow-listed method name + a plain JSON object.
const { contextBridge, ipcRenderer } = require('electron');
// Method names are validated again (allow-list) in the main process; here only the shape is checked.
const METHOD = /^[a-z][a-zA-Z]{1,20}\.[a-z][a-zA-Z]{1,30}$/;
contextBridge.exposeInMainWorld('adshop', {
  call(method, arg) {
    if (typeof method !== 'string' || !METHOD.test(method)) return Promise.resolve({ ok: false, error: { code: 'BAD_METHOD' } });
    let payload;
    try { payload = arg === undefined ? undefined : JSON.parse(JSON.stringify(arg)); } catch (_) { return Promise.resolve({ ok: false, error: { code: 'BAD_INPUT' } }); }
    return ipcRenderer.invoke('api', method, payload);
  },
  win(action) {
    if (action === 'min' || action === 'max' || action === 'close') ipcRenderer.send('win', action);
  },
  onWinState(cb) {
    const h = (_e, max) => cb(!!max);
    ipcRenderer.on('win-state', h);
    return () => ipcRenderer.removeListener('win-state', h);
  },
});
