'use strict';
// Native file dialogs: images (logo/avatar/product), attachments, and opening saved attachments.
const path = require('path'); const fs = require('fs'); const os = require('os');
const C = require('../../core');

const MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

function create({ getWin, dialog, shell }) {
  return {
    async pickImage(maxKb) {
      // The renderer downscales the picked image (≤1200 px, ≤680 KB) before saving, so only absurd files are refused here.
      const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const buf = fs.readFileSync(r.filePaths[0]);
      if (buf.length > maxKb * 1024) throw new C.errors.AppError('IMAGE_TOO_LARGE');
      return `data:${MIME[path.extname(r.filePaths[0]).toLowerCase()]};base64,${buf.toString('base64')}`;
    },
    async pickAttachment() {
      const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile'], filters: [{ name: 'PDF / Images', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }] });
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
}

module.exports = { create };
