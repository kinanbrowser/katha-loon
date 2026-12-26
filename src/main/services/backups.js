'use strict';
// Backup list/create/inspect/restore/export. All file access stays in the main process.
const path = require('path'); const fs = require('fs');
const C = require('../../core');

function create({ getCore, backupDir, getWin, dialog, shell, localDay }) {
  const core = () => getCore();
  const backups = {
    list() {
      if (!fs.existsSync(backupDir())) return [];
      return fs.readdirSync(backupDir()).filter(f => f.endsWith('.adshop') || f.endsWith('.adshopx')).map(f => { const st = fs.statSync(path.join(backupDir(), f)); return { name: f, size: st.size, mtime: st.mtime.toISOString(), kind: f.split('-')[0] }; }).sort((a, b) => b.mtime.localeCompare(a.mtime));
    },
    now() { const f = core().db.backup(backupDir(), { prefix: 'manual', keep: 30 }); core().db.tx(() => core().audit('backup', 'settings', null, { file: path.basename(f) })); return path.basename(f); },
    auto(force) {
      const sec = core().settings().security || {}; const every = (sec.backup_every_hours || 6) * 3600 * 1000;
      const last = backups.list().find(b => b.kind === 'auto');
      if (force || !last || Date.now() - Date.parse(last.mtime) > every) core().db.backup(backupDir(), { prefix: 'auto', keep: sec.backup_keep || 15 });
    },
    async pick() { const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile'], filters: [{ name: 'KTHA LOON backup', extensions: ['adshop', 'adshopx', 'db', 'sqlite'] }] }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]; },
    async inspect(x) {
      let src = x.name ? path.join(backupDir(), path.basename(String(x.name))) : (x.path && process.env.ADSHOP_E2E === '1' ? String(x.path) : await backups.pick());
      if (!src) return null; if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
      return { ...core().db.inspect(src, { password: x.password }), path: x.name ? null : src };
    },
    async exportProtected(password) {
      const def = `KTHA-LOON-${localDay()}.adshopx`;
      const target = process.env.ADSHOP_E2E === '1' ? path.join(backupDir(), def) : (await dialog.showSaveDialog(getWin(), { defaultPath: def, filters: [{ name: 'KTHA LOON encrypted backup', extensions: ['adshopx'] }] })).filePath;
      if (!target) return { saved: false };
      core().db.exportProtected(target, password);
      core().db.tx(() => core().audit('backup_export', 'settings', null, { file: path.basename(target) }));
      return { saved: true, path: target };
    },
    async restore(x) {
      // A raw path is accepted only for automated tests; users pick the file through the native dialog.
      let src = x.name ? path.join(backupDir(), path.basename(String(x.name))) : (x.path && process.env.ADSHOP_E2E === '1' ? String(x.path) : await backups.pick());
      if (!src) return { restored: false };
      if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
      const uid = core().user && core().user.id;
      core().db.restore(src, { safetyDir: backupDir(), password: x.password });
      core()._settings = null;
      const u = uid ? core().db.get('SELECT * FROM users WHERE id=? AND active=1', [uid]) : null;
      core().user = u ? C.masters.withPerms(core(), u) : null;
      core().db.tx(() => core().audit('restore', 'settings', null, { file: path.basename(src) }));
      return { restored: true, loggedOut: !core().user };
    },
    openFolder() { fs.mkdirSync(backupDir(), { recursive: true }); shell.openPath(backupDir()); return true; },
  };
  return backups;
}

module.exports = { create };
