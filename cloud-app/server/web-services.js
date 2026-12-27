'use strict';
/* Browser equivalents of Electron native services (dialogs/files/backups).
   Same return shapes the renderer expects; file outputs become browser downloads,
   file inputs arrive via the bridge as a per-session pending file. */
const path = require('path'); const fs = require('fs');

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv', '.xml': 'application/xml' };
const dl = (name, buf) => ({ saved: true, path: name, download: { name, mime: MIME[path.extname(name).toLowerCase()] || 'application/octet-stream', base64: Buffer.from(buf).toString('base64') } });

function create({ appDir, getCore, session, backupDir, localDay }) {
  const C = require(path.join(appDir, 'src/core'));
  const XL = require(path.join(appDir, 'src/core/xlsx'));
  const { V } = require(path.join(appDir, 'src/core/validate'));
  const I18N_FILES = { ar: require(path.join(appDir, 'src/i18n/ar.json')), en: require(path.join(appDir, 'src/i18n/en.json')) };
  const tr = (lang, key) => key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), I18N_FILES[lang] || I18N_FILES.ar) || key;
  const core = () => getCore();
  const takePending = () => { const f = session.pendingFile; session.pendingFile = null; return f; };

  const dialogs = {
    // pickImage is handled entirely in the browser bridge (file input -> data URL).
    async pickImage() { return null; },
    async pickAttachment() {
      const f = takePending(); if (!f) return null;
      if (f.buf.length > 10 * 1024 * 1024) throw new C.errors.AppError('FILE_TOO_LARGE');
      return { filename: path.basename(f.name), mime: MIME[path.extname(f.name).toLowerCase()] || f.mime, data: new Uint8Array(f.buf) };
    },
    openAttachment(a) {
      return { download: { name: path.basename(a.filename), mime: a.mime || MIME[path.extname(a.filename).toLowerCase()] || 'application/octet-stream', base64: Buffer.from(a.data).toString('base64') } };
    },
  };

  function specToSheets(spec, lang) {
    const val = (c, v) => { if (v === null || v === undefined) return ''; if (c.t === 'label' || typeof v === 'object') return typeof v === 'object' ? (v.key ? tr(lang, v.key) : (lang === 'en' ? v.en || v.ar : v.ar || v.en)) : (/^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v); if (c.t === 'chip') return /^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v; return v; };
    const type = c => ({ money: 'money', qty: 'qty', int: 'int', pct: 'pct' }[c.t] || 'text');
    return spec.sections.map((s, i) => ({ name: s.title ? (typeof s.title === 'object' ? s.title.raw : tr(lang, s.title)) : tr(lang, 'reports.' + spec.name) || `S${i + 1}`, rtl: lang === 'ar',
      columns: s.columns.map(c => ({ label: tr(lang, c.l), type: type(c), width: c.t === 'label' || c.t === 'text' ? 34 : 16 })),
      rows: s.rows.map(r => s.columns.map(c => val(c, r[c.k]))), total: s.total ? s.columns.map((c, j) => (j === 0 ? tr(lang, 'common.total') : s.total[c.k] !== undefined ? s.total[c.k] : '')) : null }));
  }

  const files = {
    async saveText(name, text) { return dl(name, Buffer.from(text, 'utf8')); },
    async saveReport(spec, fmt, lang) {
      const sheets = specToSheets(spec, lang); const base = `${spec.name}-${localDay()}`;
      if (fmt === 'csv') return dl(base + '.csv', Buffer.from(sheets.map(s => XL.writeCsv(s.columns, s.rows, s.total)).join('\r\n'), 'utf8'));
      const out = dl(base + '.xlsx', XL.writeXlsx(sheets, { title: tr(lang, 'reports.' + spec.name) }));
      core().db.tx(() => core().audit('export', 'report', null, { name: spec.name, fmt }));
      return out;
    },
    async saveTable(x) {
      const fmt = V.oneOf(x.format, ['xlsx', 'csv'], 'format'); const cols = V.arr(x.columns, 'columns', { max: 60 }); const rows = V.arr(x.rows, 'rows', { max: 50000 });
      const base = `${String(x.name || x.module).replace(/[^\w-]+/g, '_')}-${localDay()}`;
      const out = dl(`${base}.${fmt}`, fmt === 'csv' ? Buffer.from(XL.writeCsv(cols, rows), 'utf8') : XL.writeXlsx([{ name: String(x.name || x.module).slice(0, 31), rtl: x.rtl !== false, columns: cols, rows }]));
      core().db.tx(() => core().audit('export', x.module, null, { rows: rows.length, fmt }));
      return out;
    },
    async fullExport() {
      const tables = core().db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('sqlite_sequence') AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r => r.name).filter(n => !['attachments', 'zatca_egs'].includes(n));
      const sheets = tables.map(n => { const rows = core().db.all(`SELECT * FROM ${n}`); const keys = rows.length ? Object.keys(rows[0]).filter(k => !/pass_hash|_enc$|private_key|data$/.test(k)) : ['(empty)']; return { name: n, columns: keys.map(k => ({ label: k, type: 'text', width: 18 })), rows: rows.map(r => keys.map(k => (r[k] === null ? '' : r[k]))) }; });
      const out = dl(`KTHA-LOON-data-${localDay()}.xlsx`, XL.writeXlsx(sheets, { title: 'KTHA LOON full export' }));
      core().db.tx(() => core().audit('export_full', 'settings', null, { tables: tables.length }));
      return { ...out, tables: tables.length };
    },
    async pickImport(x) {
      const f = takePending(); if (!f) return null;
      if (f.buf.length > 20 * 1024 * 1024) throw new C.errors.AppError('FILE_TOO_LARGE');
      const out = /\.csv$/i.test(f.name) ? XL.readCsv(f.buf.toString('utf8')) : XL.readXlsx(f.buf);
      return { file: path.basename(f.name), rows: out.rows.slice(0, 20001), sheets: out.sheets || null, mapping: require(path.join(appDir, 'src/core/importer')).guessMapping(x.entity, (out.rows[0] || []).map(String)) };
    },
  };

  const backups = {
    list() {
      if (!fs.existsSync(backupDir)) return [];
      return fs.readdirSync(backupDir).filter(f => f.endsWith('.adshop') || f.endsWith('.adshopx')).map(f => { const st = fs.statSync(path.join(backupDir, f)); return { name: f, size: st.size, mtime: st.mtime.toISOString(), kind: f.split('-')[0] }; }).sort((a, b) => b.mtime.localeCompare(a.mtime));
    },
    now() { const f = core().db.backup(backupDir, { prefix: 'manual', keep: 30 }); core().db.tx(() => core().audit('backup', 'settings', null, { file: path.basename(f) })); return path.basename(f); },
    auto() {},
    async inspect(x) {
      if (x.name) {
        const src = path.join(backupDir, path.basename(String(x.name)));
        if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
        return { ...core().db.inspect(src, { password: x.password }), path: null };
      }
      const f = takePending(); if (!f) return null;
      fs.mkdirSync(backupDir, { recursive: true });
      const tmp = path.join(backupDir, 'upload-' + Date.now() + '-' + path.basename(f.name));
      fs.writeFileSync(tmp, f.buf);
      try { return { ...core().db.inspect(tmp, { password: x.password }), path: null, uploadName: path.basename(tmp) }; }
      finally { /* kept so restore-by-upload can use it; rotated with backups */ }
    },
    async exportProtected(password) {
      fs.mkdirSync(backupDir, { recursive: true });
      const name = `KTHA-LOON-${localDay()}.adshopx`;
      const target = path.join(backupDir, name);
      core().db.exportProtected(target, password);
      core().db.tx(() => core().audit('backup_export', 'settings', null, { file: name }));
      return dl(name, fs.readFileSync(target));
    },
    async restore(x) {
      let src = null;
      if (x.name) src = path.join(backupDir, path.basename(String(x.name)));
      else { const f = takePending(); if (!f) return { restored: false }; fs.mkdirSync(backupDir, { recursive: true }); src = path.join(backupDir, 'upload-' + Date.now() + '-' + path.basename(f.name)); fs.writeFileSync(src, f.buf); }
      if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
      const uid = core().user && core().user.id;
      core().db.restore(src, { safetyDir: backupDir, password: x.password });
      core()._settings = null;
      const u = uid ? core().db.get('SELECT * FROM users WHERE id=? AND active=1', [uid]) : null;
      core().user = u ? C.masters.withPerms(core(), u) : null;
      core().db.tx(() => core().audit('restore', 'settings', null, { file: path.basename(src) }));
      return { restored: true, loggedOut: !core().user };
    },
    openFolder() { return true; }, // no folder on web; list above is the equivalent
  };

  return { dialogs, files, backups };
}
module.exports = { create };
