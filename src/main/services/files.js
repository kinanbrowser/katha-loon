'use strict';
// Exports (xlsx/csv/xml) and imports (xlsx/csv). Uses native save/open dialogs unless ADSHOP_E2E=1.
const path = require('path'); const fs = require('fs');
const C = require('../../core');
const XL = require('../../core/xlsx');
const { V } = require('../../core/validate');
const I18N_FILES = { ar: require('../../i18n/ar.json'), en: require('../../i18n/en.json') };
const tr = (lang, key) => key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), I18N_FILES[lang] || I18N_FILES.ar) || key;

function create({ getCore, dataDir, getWin, dialog, localDay }) {
  const core = () => getCore();
  async function saveAs(defName, filters) {
    if (process.env.ADSHOP_E2E === '1') { const d = path.join(dataDir(), 'exports'); fs.mkdirSync(d, { recursive: true }); return path.join(d, defName); }
    const r = await dialog.showSaveDialog(getWin(), { defaultPath: defName, filters }); return r.canceled ? null : r.filePath;
  }
  function specToSheets(spec, lang) {
    const val = (c, v) => { if (v === null || v === undefined) return ''; if (c.t === 'label' || typeof v === 'object') return typeof v === 'object' ? (v.key ? tr(lang, v.key) : (lang === 'en' ? v.en || v.ar : v.ar || v.en)) : (/^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v); if (c.t === 'chip') return /^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v; return v; };
    const type = c => ({ money: 'money', qty: 'qty', int: 'int', pct: 'pct' }[c.t] || 'text');
    return spec.sections.map((s, i) => ({ name: s.title ? (typeof s.title === 'object' ? s.title.raw : tr(lang, s.title)) : tr(lang, 'reports.' + spec.name) || `S${i + 1}`, rtl: lang === 'ar',
      columns: s.columns.map(c => ({ label: tr(lang, c.l), type: type(c), width: c.t === 'label' || c.t === 'text' ? 34 : 16 })),
      rows: s.rows.map(r => s.columns.map(c => val(c, r[c.k]))), total: s.total ? s.columns.map((c, j) => (j === 0 ? tr(lang, 'common.total') : s.total[c.k] !== undefined ? s.total[c.k] : '')) : null }));
  }
  return {
    async saveText(name, text, filters) { const t = await saveAs(name, filters); if (!t) return { saved: false }; fs.writeFileSync(t, text, 'utf8'); return { saved: true, path: t }; },
    async saveReport(spec, fmt, lang) {
      const sheets = specToSheets(spec, lang); const base = `${spec.name}-${localDay()}`;
      if (fmt === 'csv') { const t = await saveAs(base + '.csv', [{ name: 'CSV', extensions: ['csv'] }]); if (!t) return { saved: false }; fs.writeFileSync(t, sheets.map(s => XL.writeCsv(s.columns, s.rows, s.total)).join('\r\n')); return { saved: true, path: t }; }
      const t = await saveAs(base + '.xlsx', [{ name: 'Excel', extensions: ['xlsx'] }]); if (!t) return { saved: false };
      fs.writeFileSync(t, XL.writeXlsx(sheets, { title: tr(lang, 'reports.' + spec.name) })); core().db.tx(() => core().audit('export', 'report', null, { name: spec.name, fmt })); return { saved: true, path: t };
    },
    /** x: { module, name, format, columns:[{label,type}], rows:[[...]] } — any list exported from the UI as displayed */
    async saveTable(x) {
      const fmt = V.oneOf(x.format, ['xlsx', 'csv'], 'format'); const cols = V.arr(x.columns, 'columns', { max: 60 }); const rows = V.arr(x.rows, 'rows', { max: 50000 });
      const base = `${String(x.name || x.module).replace(/[^\w-]+/g, '_')}-${localDay()}`;
      const t = await saveAs(`${base}.${fmt}`, [{ name: fmt.toUpperCase(), extensions: [fmt] }]); if (!t) return { saved: false };
      fs.writeFileSync(t, fmt === 'csv' ? XL.writeCsv(cols, rows) : XL.writeXlsx([{ name: String(x.name || x.module).slice(0, 31), rtl: x.rtl !== false, columns: cols, rows }]));
      core().db.tx(() => core().audit('export', x.module, null, { rows: rows.length, fmt })); return { saved: true, path: t };
    },
    async fullExport() {
      const t = await saveAs(`KTHA-LOON-data-${localDay()}.xlsx`, [{ name: 'Excel', extensions: ['xlsx'] }]); if (!t) return { saved: false };
      const tables = core().db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('sqlite_sequence') AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r => r.name).filter(n => !['attachments', 'zatca_egs'].includes(n));
      const sheets = tables.map(n => { const rows = core().db.all(`SELECT * FROM ${n}`); const keys = rows.length ? Object.keys(rows[0]).filter(k => !/pass_hash|_enc$|private_key|data$/.test(k)) : ['(empty)']; return { name: n, columns: keys.map(k => ({ label: k, type: 'text', width: 18 })), rows: rows.map(r => keys.map(k => (r[k] === null ? '' : r[k]))) }; });
      fs.writeFileSync(t, XL.writeXlsx(sheets, { title: 'KTHA LOON full export' })); core().db.tx(() => core().audit('export_full', 'settings', null, { tables: tables.length })); return { saved: true, path: t, tables: tables.length };
    },
    async pickImport(x) {
      let p = x.path && process.env.ADSHOP_E2E === '1' ? String(x.path) : null;
      if (!p) { const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] }); if (r.canceled || !r.filePaths[0]) return null; p = r.filePaths[0]; }
      const buf = fs.readFileSync(p); if (buf.length > 20 * 1024 * 1024) throw new C.errors.AppError('FILE_TOO_LARGE');
      const out = /\.csv$/i.test(p) ? XL.readCsv(buf.toString('utf8')) : XL.readXlsx(buf);
      return { file: path.basename(p), rows: out.rows.slice(0, 20001), sheets: out.sheets || null, mapping: require('../../core/importer').guessMapping(x.entity, (out.rows[0] || []).map(String)) };
    },
  };
}

module.exports = { create };
