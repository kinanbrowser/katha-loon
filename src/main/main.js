'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, session, Menu, nativeTheme, safeStorage } = require('electron');
const APP_VERSION = require('../../package.json').version;
// Riyadh/local calendar day for file names (toISOString() is UTC: before 03:00 it would name yesterday)
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // single source of truth (login footer, about, DB meta)
const crypto = require('crypto');
const path = require('path'); const fs = require('fs');
const { pathToFileURL } = require('url');
const C = require('../core');
const { build } = require('./api');
const printer = require('./printer');
const services = {
  backups: require('./services/backups'),
  files: require('./services/files'),
  dialogs: require('./services/dialogs'),
};

const ROOT = path.join(__dirname, '..');
const RENDERER = path.join(ROOT, 'renderer');
const I18N = path.join(ROOT, 'i18n');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

// Keep data in the existing %APPDATA%\AdShop folder so current databases and backups stay reachable.
app.setPath('userData', process.env.ADSHOP_USER_DATA || path.join(app.getPath('appData'), 'AdShop'));
app.setAppUserModelId('sa.adshop.app');
app.commandLine.appendSwitch('lang', 'en-GB'); // dd/mm/yyyy native date inputs
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

let win = null; let core = null; let backups = null; const state = { locked: false };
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

function createWindow() {
  const s = core.settings();
  const dark = s.theme === 'dark' || (s.theme === 'system' && nativeTheme.shouldUseDarkColors);
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false, backgroundColor: dark ? '#0B0B0A' : '#F5F5F4',
    title: 'KTHA LOON', icon: path.join(RENDERER, 'img', 'icon.png'), autoHideMenuBar: true, titleBarStyle: 'hidden',
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: !app.isPackaged || process.env.ADSHOP_DEVTOOLS === '1' },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://adshop/')) e.preventDefault(); });
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => win.webContents.send('win-state', true));
  win.on('unmaximize', () => win.webContents.send('win-state', false));
  win.webContents.on('did-finish-load', () => win.webContents.send('win-state', win.isMaximized()));
  const pal = ['katha-loon', 'whatsapp', 'claude', 'vercel'].includes(s.palette) ? s.palette : 'katha-loon';
  win.loadURL(`app://adshop/index.html?t=${dark ? 'dark' : 'light'}&p=${pal}`);
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [CSP] } }));
  serve();
  fs.mkdirSync(dataDir(), { recursive: true });
  let store;
  try { store = await C.db.Store.open(dbFile(), { key: loadKey(), backupDir: backupDir(), meta: { app: 'KTHA LOON', version: APP_VERSION } }); }
  catch (e) {
    dialog.showErrorBox('KTHA LOON', `${e.code === 'DB_AUTH_FAILED' || e.code === 'DB_CORRUPT' ? 'The database failed its integrity check (it may be damaged or was encrypted on another computer). Restore a backup from the backups folder.\nفشل التحقق من سلامة قاعدة البيانات. يرجى الاستعادة من نسخة احتياطية.' : e.message}\n\n${dbFile()}`);
    shell.openPath(backupDir()); app.quit(); return;
  }
  core = new C.Core(store);
  core.secrets = secrets;
  const deps = { getCore: () => core, getWin: () => win, dialog, shell, backupDir, dataDir, localDay };
  backups = services.backups.create(deps);
  const files = services.files.create(deps);
  const dialogs = services.dialogs.create(deps);
  if (!C.masters.needsSetup(core)) { try { backups.auto(false); } catch (e) { console.error('auto backup failed', e); } }
  setInterval(() => { try { if (!C.masters.needsSetup(core)) backups.auto(false); } catch (e) { console.error(e); } }, 15 * 60 * 1000);
  // ZATCA clearance/reporting queue: offline tolerant, retries with backoff
  let zBusy = false;
  const zatcaKick = async () => { if (zBusy || !core || !core.user) return; const z = core.settings().zatca || {}; if (z.phase !== 2 || z.auto_submit === false) return; zBusy = true; try { await C.zatca.processQueue(core); } catch (e) { console.error('zatca queue', e); } finally { zBusy = false; } };
  setInterval(zatcaKick, 2 * 60 * 1000);
  const pr = printer.create({ getCore: () => core, tmpDir: path.join(dataDir(), 'print-tmp'), fontDir: path.join(RENDERER, 'fonts'), getWindow: () => win });
  const api = build({ get core() { return core; }, state, version: APP_VERSION, dataDir: dataDir(), dialogs, backups, print: pr, files, zatcaKick });
  // ---- sync: main device hosts the DB; clients connect directly (LAN/tunnel) or via cloud hub ----
  let queue = Promise.resolve();
  const enqueue = fn => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; };
  const syncClient = require('./sync-client').createSyncClient({ dataDir: dataDir(), secrets, getCore: () => core });
  const syncServer = require('./sync-server').createSyncServer({ core, api, state, version: APP_VERSION, enqueue });
  let mainAgent = null;
  const startSync = async () => {
    const st = syncClient.status();
    if (st.role === 'main') {
      syncClient.ensureSyncKey();
      try { await syncServer.listen(st.port); } catch (e) { console.error('sync server', e.message); }
      mainAgent = require('./sync-main-agent').createMainAgent({ core, syncServer, cfg: syncClient.mainCfg(), httpJson: syncClient.httpJson });
      mainAgent.tick();
    }
    if (st.role === 'client') { syncClient.pullFromHub(); syncClient.pullMirror(); }
  };
  startSync();
  setInterval(() => { if (mainAgent) mainAgent.tick(); syncClient.pullFromHub(); syncClient.pullMirror(); }, 15000);
  const cloudMethods = {
    'cloud.status': async () => ({ ok: true, data: { ...syncClient.status(), agent: mainAgent ? mainAgent.status() : null, seq: syncServer.seq() } }),
    'cloud.configure': async arg => { const st = syncClient.configure(arg || {}); await startSync(); return { ok: true, data: st }; },
    'cloud.test': async arg => ({ ok: true, data: await syncClient.test(arg && arg.url) }),
    'cloud.syncNow': async () => { if (mainAgent) await mainAgent.tick(); const r = await syncClient.pullFromHub(true); return { ok: true, data: r }; },
    'cloud.pairing': async () => ({ ok: true, data: { device: syncClient.status().device, devicePub: syncClient.status().devicePub, syncKey: syncClient.status().role === 'main' ? syncClient.ensureSyncKey() : null } }),
  };
  const allowed = new Set([...api.methods, ...Object.keys(cloudMethods)]);
  ipcMain.handle('api', (e, method, arg) => {
    if (!win || e.sender !== win.webContents || !String(e.senderFrame && e.senderFrame.url).startsWith('app://adshop/')) return { ok: false, error: { code: 'FORBIDDEN' } };
    if (typeof method !== 'string' || !allowed.has(method)) return { ok: false, error: { code: 'BAD_METHOD' } };
    if (cloudMethods[method]) return cloudMethods[method](arg);
    return syncClient.call(method, arg, (m, a) => enqueue(async () => { const r = await api.call(m, a); if (syncClient.status().role === 'main') syncServer.recordLocal(m, a, r); return r; }));
  });
  ipcMain.on('win', (e, action) => {
    if (!win || e.sender !== win.webContents) return;
    if (action === 'min') win.minimize();
    else if (action === 'max') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else if (action === 'close') win.close();
  });
  createWindow();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => {
  try { if (core && backups && !C.masters.needsSetup(core)) { backups.auto(true); core.db.persist(); } } catch (e) { console.error(e); }
  app.quit();
});
