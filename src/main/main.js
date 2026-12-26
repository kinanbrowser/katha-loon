'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, session, Menu, nativeTheme, safeStorage } = require('electron');
const APP_VERSION = require('../../package.json').version;
// Riyadh/local calendar day for file names (toISOString() is UTC: before 03:00 it would name yesterday)
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // single source of truth (login footer, about, DB meta)
const crypto = require('crypto');
const XL = require('../core/xlsx');
const path = require('path'); const fs = require('fs'); const os = require('os');
const { pathToFileURL } = require('url');
const C = require('../core');
const { build } = require('./api');
const printer = require('./printer');

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(ROOT, 'renderer');
const I18N = path.join(ROOT, 'i18n');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

if (process.env.ADSHOP_USER_DATA) app.setPath('userData', process.env.ADSHOP_USER_DATA);
app.setAppUserModelId('sa.adshop.app');
app.commandLine.appendSwitch('lang', 'en-GB'); // dd/mm/yyyy native date inputs
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

let win = null; let core = null; const state = { locked: false };
const dataDir = () => app.getPath('userData');
const dbFile = () => path.join(dataDir(), 'adshop.db');
const backupDir = () => path.join(dataDir(), 'backups');
const keyFile = () => path.join(dataDir(), 'adshop.key');

// ---------- encryption at rest: random 256-bit DB key, wrapped by the OS (Windows DPAPI via Electron safeStorage) ----------
function loadKey() {
  if (process.env.ADSHOP_NO_ENCRYPT === '1') return null;
  const ok = safeStorage.isEncryptionAvailable();
  if (fs.existsSync(keyFile())) {
    const raw = fs.readFileSync(keyFile());
    const txt = raw.slice(0, 6).toString() === 'plain:' ? raw.slice(6).toString() : safeStorage.decryptString(raw);
    return Buffer.from(txt, 'base64');
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFile(), ok ? safeStorage.encryptString(key.toString('base64')) : Buffer.from('plain:' + key.toString('base64')), { mode: 0o600 });
  return key;
}
const secrets = {
  encrypt: s => (safeStorage.isEncryptionAvailable() ? 'ss:' + safeStorage.encryptString(s).toString('base64') : 'plain:' + Buffer.from(s).toString('base64')),
  decrypt: s => (s.startsWith('ss:') ? safeStorage.decryptString(Buffer.from(s.slice(3), 'base64')) : Buffer.from(s.replace(/^plain:/, ''), 'base64').toString()),
};

function serve() {
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    let base = RENDERER;
    if (rel.startsWith('i18n/')) { base = I18N; rel = rel.slice(5); }
    if (!rel) rel = 'index.html';
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    headers.set('X-Content-Type-Options', 'nosniff');
    const ext = path.extname(file);
    const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
    if (types[ext]) headers.set('Content-Type', types[ext] + (ext === '.woff2' || ext === '.png' ? '' : '; charset=utf-8'));
    return new Response(res.body, { status: res.status, headers });
  });
}

const backups = {
  list() {
    if (!fs.existsSync(backupDir())) return [];
    return fs.readdirSync(backupDir()).filter(f => f.endsWith('.adshop') || f.endsWith('.adshopx')).map(f => { const st = fs.statSync(path.join(backupDir(), f)); return { name: f, size: st.size, mtime: st.mtime.toISOString(), kind: f.split('-')[0] }; }).sort((a, b) => b.mtime.localeCompare(a.mtime));
  },
  now() { const f = core.db.backup(backupDir(), { prefix: 'manual', keep: 30 }); core.db.tx(() => core.audit('backup', 'settings', null, { file: path.basename(f) })); return path.basename(f); },
  auto(force) {
    const sec = core.settings().security || {}; const every = (sec.backup_every_hours || 6) * 3600 * 1000;
    const last = backups.list().find(b => b.kind === 'auto');
    if (force || !last || Date.now() - Date.parse(last.mtime) > every) core.db.backup(backupDir(), { prefix: 'auto', keep: sec.backup_keep || 15 });
  },
  async pick() { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'AdShop backup', extensions: ['adshop', 'adshopx', 'db', 'sqlite'] }] }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]; },
  async inspect(x) {
    let src = x.name ? path.join(backupDir(), path.basename(String(x.name))) : (x.path && process.env.ADSHOP_E2E === '1' ? String(x.path) : await backups.pick());
    if (!src) return null; if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
    return { ...core.db.inspect(src, { password: x.password }), path: x.name ? null : src };
  },
  async exportProtected(password) {
    const def = `AdShop-${localDay()}.adshopx`;
    const target = process.env.ADSHOP_E2E === '1' ? path.join(backupDir(), def) : (await dialog.showSaveDialog(win, { defaultPath: def, filters: [{ name: 'AdShop encrypted backup', extensions: ['adshopx'] }] })).filePath;
    if (!target) return { saved: false };
    core.db.exportProtected(target, password);
    core.db.tx(() => core.audit('backup_export', 'settings', null, { file: path.basename(target) }));
    return { saved: true, path: target };
  },
  async restore(x) {
    let src = x.name ? path.join(backupDir(), path.basename(String(x.name))) : x.path ? String(x.path) : await backups.pick();
    if (!src) return { restored: false };
    if (!fs.existsSync(src)) throw new C.errors.AppError('NOT_FOUND');
    const uid = core.user && core.user.id;
    core.db.restore(src, { safetyDir: backupDir(), password: x.password });
    core._settings = null;
    const u = uid ? core.db.get('SELECT * FROM users WHERE id=? AND active=1', [uid]) : null;
    core.user = u ? C.masters.withPerms(core, u) : null;
    core.db.tx(() => core.audit('restore', 'settings', null, { file: path.basename(src) }));
    return { restored: true, loggedOut: !core.user };
  },
  openFolder() { fs.mkdirSync(backupDir(), { recursive: true }); shell.openPath(backupDir()); return true; },
};

// ---------- files: exports (xlsx/csv/xml), imports, full export ----------
const I18N_FILES = { ar: require('../i18n/ar.json'), en: require('../i18n/en.json') };
const tr = (lang, key) => key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), I18N_FILES[lang] || I18N_FILES.ar) || key;
async function saveAs(defName, filters) {
  if (process.env.ADSHOP_E2E === '1') { const d = path.join(dataDir(), 'exports'); fs.mkdirSync(d, { recursive: true }); return path.join(d, defName); }
  const r = await dialog.showSaveDialog(win, { defaultPath: defName, filters }); return r.canceled ? null : r.filePath;
}
function specToSheets(spec, lang) {
  const val = (c, v) => { if (v === null || v === undefined) return ''; if (c.t === 'label' || typeof v === 'object') return typeof v === 'object' ? (v.key ? tr(lang, v.key) : (lang === 'en' ? v.en || v.ar : v.ar || v.en)) : (/^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v); if (c.t === 'chip') return /^[a-z_]+\.[a-z0-9_]+$/.test(v) ? tr(lang, v) : v; return v; };
  const type = c => ({ money: 'money', qty: 'qty', int: 'int', pct: 'pct' }[c.t] || 'text');
  return spec.sections.map((s, i) => ({ name: s.title ? (typeof s.title === 'object' ? s.title.raw : tr(lang, s.title)) : tr(lang, 'reports.' + spec.name) || `S${i + 1}`, rtl: lang === 'ar',
    columns: s.columns.map(c => ({ label: tr(lang, c.l), type: type(c), width: c.t === 'label' || c.t === 'text' ? 34 : 16 })),
    rows: s.rows.map(r => s.columns.map(c => val(c, r[c.k]))), total: s.total ? s.columns.map((c, j) => (j === 0 ? tr(lang, 'common.total') : s.total[c.k] !== undefined ? s.total[c.k] : '')) : null }));
}
const files = {
  async saveText(name, text, filters) { const t = await saveAs(name, filters); if (!t) return { saved: false }; fs.writeFileSync(t, text, 'utf8'); return { saved: true, path: t }; },
  async saveReport(spec, fmt, lang) {
    const sheets = specToSheets(spec, lang); const base = `${spec.name}-${localDay()}`;
    if (fmt === 'csv') { const t = await saveAs(base + '.csv', [{ name: 'CSV', extensions: ['csv'] }]); if (!t) return { saved: false }; fs.writeFileSync(t, sheets.map(s => XL.writeCsv(s.columns, s.rows, s.total)).join('\r\n')); return { saved: true, path: t }; }
    const t = await saveAs(base + '.xlsx', [{ name: 'Excel', extensions: ['xlsx'] }]); if (!t) return { saved: false };
    fs.writeFileSync(t, XL.writeXlsx(sheets, { title: tr(lang, 'reports.' + spec.name) })); core.db.tx(() => core.audit('export', 'report', null, { name: spec.name, fmt })); return { saved: true, path: t };
  },
  /** x: { module, name, format, columns:[{label,type}], rows:[[...]] } — any list exported from the UI as displayed */
  async saveTable(x) {
    const fmt = V.oneOf(x.format, ['xlsx', 'csv'], 'format'); const cols = V.arr(x.columns, 'columns', { max: 60 }); const rows = V.arr(x.rows, 'rows', { max: 50000 });
    const base = `${String(x.name || x.module).replace(/[^\w-]+/g, '_')}-${localDay()}`;
    const t = await saveAs(`${base}.${fmt}`, [{ name: fmt.toUpperCase(), extensions: [fmt] }]); if (!t) return { saved: false };
    fs.writeFileSync(t, fmt === 'csv' ? XL.writeCsv(cols, rows) : XL.writeXlsx([{ name: String(x.name || x.module).slice(0, 31), rtl: x.rtl !== false, columns: cols, rows }]));
    core.db.tx(() => core.audit('export', x.module, null, { rows: rows.length, fmt })); return { saved: true, path: t };
  },
  async fullExport() {
    const t = await saveAs(`AdShop-data-${localDay()}.xlsx`, [{ name: 'Excel', extensions: ['xlsx'] }]); if (!t) return { saved: false };
    const tables = core.db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('sqlite_sequence') AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r => r.name).filter(n => !['attachments', 'zatca_egs'].includes(n));
    const sheets = tables.map(n => { const rows = core.db.all(`SELECT * FROM ${n}`); const keys = rows.length ? Object.keys(rows[0]).filter(k => !/pass_hash|_enc$|private_key|data$/.test(k)) : ['(empty)']; return { name: n, columns: keys.map(k => ({ label: k, type: 'text', width: 18 })), rows: rows.map(r => keys.map(k => (r[k] === null ? '' : r[k]))) }; });
    fs.writeFileSync(t, XL.writeXlsx(sheets, { title: 'AdShop full export' })); core.db.tx(() => core.audit('export_full', 'settings', null, { tables: tables.length })); return { saved: true, path: t, tables: tables.length };
  },
  async pickImport(x) {
    let p = x.path && process.env.ADSHOP_E2E === '1' ? String(x.path) : null;
    if (!p) { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] }); if (r.canceled || !r.filePaths[0]) return null; p = r.filePaths[0]; }
    const buf = fs.readFileSync(p); if (buf.length > 20 * 1024 * 1024) throw new C.errors.AppError('FILE_TOO_LARGE');
    const out = /\.csv$/i.test(p) ? XL.readCsv(buf.toString('utf8')) : XL.readXlsx(buf);
    return { file: path.basename(p), rows: out.rows.slice(0, 20001), sheets: out.sheets || null, mapping: require('../core/importer').guessMapping(x.entity, (out.rows[0] || []).map(String)) };
  },
};
const { V } = require('../core/validate');

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const dialogs = {
  async pickImage(maxKb) {
    // The renderer downscales the picked image (≤1200 px, ≤680 KB) before saving, so only absurd files are refused here.
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const buf = fs.readFileSync(r.filePaths[0]);
    if (buf.length > maxKb * 1024) throw new C.errors.AppError('IMAGE_TOO_LARGE');
    return `data:${MIME[path.extname(r.filePaths[0]).toLowerCase()]};base64,${buf.toString('base64')}`;
  },
  async pickAttachment() {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PDF / Images', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0]; const st = fs.statSync(p);
    if (st.size > 10 * 1024 * 1024) throw new C.errors.AppError('FILE_TOO_LARGE');
    return { filename: path.basename(p), mime: MIME[path.extname(p).toLowerCase()], data: new Uint8Array(fs.readFileSync(p)) };
  },
  openAttachment(a) {
    const dir = path.join(os.tmpdir(), 'adshop-att'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${a.id}-${path.basename(a.filename)}`); fs.writeFileSync(f, Buffer.from(a.data));
    shell.openPath(f); return true;
  },
};

function createWindow() {
  const s = core.settings();
  const dark = s.theme === 'dark' || (s.theme === 'system' && nativeTheme.shouldUseDarkColors);
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false, backgroundColor: dark ? '#0B0B0A' : '#F5F5F4',
    title: 'AdShop', icon: path.join(RENDERER, 'img', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: !app.isPackaged || process.env.ADSHOP_DEVTOOLS === '1' },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.once('ready-to-show', () => win.show());
  win.loadURL('app://adshop/index.html' + (dark ? '?t=dark' : ''));
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [CSP] } }));
  serve();
  fs.mkdirSync(dataDir(), { recursive: true });
  let store;
  try { store = await C.db.Store.open(dbFile(), { key: loadKey(), backupDir: backupDir(), meta: { app: 'AdShop', version: APP_VERSION } }); }
  catch (e) {
    dialog.showErrorBox('AdShop', `${e.code === 'DB_AUTH_FAILED' || e.code === 'DB_CORRUPT' ? 'The database failed its integrity check (it may be damaged or was encrypted on another computer). Restore a backup from the backups folder.\nفشل التحقق من سلامة قاعدة البيانات. يرجى الاستعادة من نسخة احتياطية.' : e.message}\n\n${dbFile()}`);
    shell.openPath(backupDir()); app.quit(); return;
  }
  core = new C.Core(store);
  core.secrets = secrets;
  if (!C.masters.needsSetup(core)) { try { backups.auto(false); } catch (e) { console.error('auto backup failed', e); } }
  setInterval(() => { try { if (!C.masters.needsSetup(core)) backups.auto(false); } catch (e) { console.error(e); } }, 15 * 60 * 1000);
  // ZATCA clearance/reporting queue: offline tolerant, retries with backoff
  let zBusy = false;
  const zatcaKick = async () => { if (zBusy || !core || !core.user) return; const z = core.settings().zatca || {}; if (z.phase !== 2 || z.auto_submit === false) return; zBusy = true; try { await C.zatca.processQueue(core); } catch (e) { console.error('zatca queue', e); } finally { zBusy = false; } };
  setInterval(zatcaKick, 2 * 60 * 1000);
  const pr = printer.create({ getCore: () => core, tmpDir: path.join(dataDir(), 'print-tmp'), fontDir: path.join(RENDERER, 'fonts'), getWindow: () => win });
  const api = build({ get core() { return core; }, state, version: APP_VERSION, dataDir: dataDir(), dialogs, backups, print: pr, files, zatcaKick });
  const allowed = new Set(api.methods);
  ipcMain.handle('api', (e, method, arg) => {
    if (!win || e.sender !== win.webContents || !String(e.senderFrame && e.senderFrame.url).startsWith('app://adshop/')) return { ok: false, error: { code: 'FORBIDDEN' } };
    if (typeof method !== 'string' || !allowed.has(method)) return { ok: false, error: { code: 'BAD_METHOD' } };
    return api.call(method, arg);
  });
  createWindow();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => {
  try { if (core && !C.masters.needsSetup(core)) { backups.auto(true); core.db.persist(); } } catch (e) { console.error(e); }
  app.quit();
});
