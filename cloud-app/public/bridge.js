'use strict';
/* Web bridge: same shape as Electron preload (window.adshop.call/win/onWinState).
   All accounting/permissions run server-side in the original core+API; this file only
   transports calls and provides browser equivalents for native file dialogs/downloads/print. */
(function () {
  const METHOD = /^[a-z][a-zA-Z]{1,20}\.[a-z][a-zA-Z]{1,30}$/;
  const IMAGE_METHODS = { 'app.pickAvatar': 256, 'settings.pickLogo': 100 * 1024, 'products.pickImage': 300 };
  const PICK_METHODS = {
    'att.add': { accept: '.pdf,.png,.jpg,.jpeg,.webp', max: 10 * 1024 * 1024 },
    'import.pick': { accept: '.xlsx,.csv', max: 20 * 1024 * 1024 },
    'backup.inspect': { accept: '.adshop,.adshopx,.db,.sqlite', max: 200 * 1024 * 1024, onlyWhenNoName: true },
    'backup.restore': { accept: '.adshop,.adshopx,.db,.sqlite', max: 200 * 1024 * 1024, onlyWhenNoName: true },
  };

  function pickFile(accept) {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = accept; input.style.display = 'none';
      document.body.append(input);
      input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); resolve(f || null); });
      input.addEventListener('cancel', () => { input.remove(); resolve(null); });
      input.click();
    });
  }
  const readAs = (file, how) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result); r.onerror = () => reject(r.error);
    if (how === 'dataURL') r.readAsDataURL(file); else r.readAsArrayBuffer(file);
  });
  function download(d) {
    if (!d || !d.base64) return;
    const bytes = Uint8Array.from(atob(d.base64), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: d.mime || 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = d.name || 'download';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  async function post(path, body) {
    const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    return r.json().catch(() => ({ ok: false, error: { code: 'UNKNOWN' } }));
  }

  async function call(method, arg) {
    if (typeof method !== 'string' || !METHOD.test(method)) return { ok: false, error: { code: 'BAD_METHOD' } };
    try {
      if (IMAGE_METHODS[method]) {
        const f = await pickFile('image/png,image/jpeg,image/webp,image/svg+xml');
        if (!f) return { ok: true, data: null };
        if (f.size > IMAGE_METHODS[method] * 1024) return { ok: false, error: { code: 'IMAGE_TOO_LARGE' } };
        return { ok: true, data: await readAs(f, 'dataURL') };
      }
      const pick = PICK_METHODS[method];
      if (pick && !(pick.onlyWhenNoName && arg && arg.name)) {
        const f = await pickFile(pick.accept);
        if (!f) return { ok: true, data: method === 'backup.restore' ? { restored: false } : null };
        if (f.size > pick.max) return { ok: false, error: { code: 'FILE_TOO_LARGE' } };
        const buf = new Uint8Array(await readAs(f, 'buffer'));
        let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        const up = await post('/api/pending-file', { name: f.name, mime: f.type || '', base64: btoa(bin) });
        if (!up.ok) return up;
      }
      const r = await post('/api', { method, arg: arg === undefined ? null : arg });
      if (r && r.ok && r.data && typeof r.data === 'object') {
        if (r.data.download) download(r.data.download);
        if (r.data.printHtml) {
          const w = window.open('', '_blank');
          if (w) { w.document.open(); w.document.write(r.data.printHtml); w.document.close(); w.focus(); setTimeout(() => w.print(), 350); }
          r.data = { printed: true };
        }
      }
      return r;
    } catch (_) {
      return { ok: false, error: { code: 'UNKNOWN' } };
    }
  }

  window.adshop = {
    call,
    win() { /* browser window controls: no-op */ },
    onWinState() { return () => {}; },
  };
})();
