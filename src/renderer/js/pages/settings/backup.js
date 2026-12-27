// Backup & restore section: list, create now, export encrypted, restore.
import { html, raw, $, esc } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, getLang } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { S } from '../../lib/state.js';
import { btn, chip, field, input, readForm, showError, table, toast, toastLoading, busy, confirmDialog, emptyState, overlay } from '../../lib/ui.js';
import { dateTimeShort } from '../../lib/fmt.js';
import { hd, foot } from './ui.js';

export async function backup({ body, ctx, editable }) {
  const draw = async () => {
    const list = await call('backup.list');
    body.innerHTML = String(html`<div class="card">${hd(t('set.backup'), 'database', html`<div class="actions">${btn(t('set.open_folder'), { icon: 'folder', act: 'folder', size: 'sm' })}${editable ? btn(t('set.backup_now'), { kind: 'primary', icon: 'save', act: 'now', size: 'sm' }) : ''}</div>`)}
      <div class="card-b col" style="gap:var(--s3)"><div class="notice">${raw(ic('info', 'sm'))}<span>${t('set.backup_note')}</span></div><div class="hint">${t('set.data_folder')}: <span class="mono" dir="ltr">${S.info.dataDir}</span></div></div>
      ${table([{ label: t('common.name'), render: b => html`<span class="mono small" dir="ltr">${b.name}</span>` }, { label: t('common.type'), render: b => chip(b.kind === 'auto' ? 'sent' : 'posted', b.kind === 'auto' ? t('set.backup_auto') : b.kind === 'manual' ? t('set.backup_manual') : t('bk.k_' + b.kind)) },
        { label: t('common.date'), render: b => html`<span class="mono small nw">${dateTimeShort(b.at || b.mtime || b.date, getLang())}</span>` }, { label: t('bk.size'), n: 1, render: b => html`<span class="mono">${b.size ? (b.size / 1048576).toFixed(1) + ' MB' : '—'}</span>` },
        { label: '', render: b => (editable ? btn(t('set.restore'), { size: 'sm', icon: 'undo', attrs: `data-restore="${esc(b.name)}"` }) : '') }], list, { empty: emptyState('database', t('bk.none')) })}</div>
      ${editable ? html`<div class="grid2" style="margin-top:var(--s4)">
        <form class="card" data-protect novalidate>${hd(t('bk.protected'), 'lock')}<div class="card-b col" style="gap:var(--s3)"><p class="hint">${t('bk.protected_note')}</p>${field(t('bk.password'), input('password', '', { type: 'password', attrs: 'autocomplete="new-password"' }), { req: true, hint: t('bk.pw_hint') })}${field(t('bk.password2'), input('password2', '', { type: 'password', attrs: 'autocomplete="new-password"' }), { req: true })}</div>${foot(html`<span class="grow"></span>${btn(t('bk.export'), { kind: 'primary', icon: 'download', type: 'submit', act: 'protect' })}`)}</form>
        <div class="card">${hd(t('bk.restore_file'), 'upload')}<div class="card-b col" style="gap:var(--s3)"><p class="hint">${t('bk.restore_note')}</p><div class="notice warning">${raw(ic('alert', 'sm'))}<span>${t('set.restore_confirm')}</span></div></div>${foot(html`<span class="grow"></span>${btn(t('set.restore_file'), { icon: 'upload', act: 'restore-file' })}`)}</div></div>` : ''}`);
  };
  const askPassword = () => new Promise(res => {
    const o = overlay({ title: t('bk.need_pw'), icon: 'lock', body: html`<form class="col" style="gap:var(--s3)" data-pw novalidate><p class="hint">${t('bk.need_pw_note')}</p>${field(t('bk.password'), input('password', '', { type: 'password' }), { req: true })}</form>`,
      foot: html`<button class="btn btn-ghost" data-x>${t('common.cancel')}</button><button class="btn btn-primary" data-ok>${t('set.restore')}</button>`, onClose: () => fin(null) });
    const root = o.el; let done = false; const fin = v => { if (done) return; done = true; res(v); };
    root.querySelector('[data-x]')?.addEventListener('click', () => { fin(null); o.close(); });
    const ok = () => { const v = root.querySelector('[name=password]').value; fin(v); o.close(); };
    root.querySelector('[data-ok]')?.addEventListener('click', ok); root.querySelector('[data-pw]')?.addEventListener('submit', e => { e.preventDefault(); ok(); });
  });
  const restore = async (x) => {
    if (!(await confirmDialog({ title: t('set.restore'), body: t('set.restore_confirm'), tone: 'danger', icon: 'alert', ok: t('set.restore') }))) return;
    let arg = { ...x };
    for (let i = 0; i < 3; i++) {
      try { const r = await call('backup.restore', arg); if (r && r.restored) { toast('success', t('set.restored')); setTimeout(() => location.reload(), 600); } return; }
      catch (e) { if (e.code === 'BACKUP_NEEDS_PASSWORD' || e.code === 'BAD_BACKUP_PASSWORD') { if (i) toast('error', errMsg(e)); const pw = await askPassword(); if (!pw) return; arg = { ...arg, password: pw }; } else { toast('error', errMsg(e)); return; } }
    }
  };
  await draw();
  body.addEventListener('submit', async e => {
    const f = e.target.closest('[data-protect]'); if (!f) return; e.preventDefault(); const v = readForm(f);
    if ((v.password || '').length < 8) return showError(f, { code: 'WEAK_PASSWORD', params: { field: 'password' } });
    if (v.password !== v.password2) return showError(f, { code: 'PASSWORD_MISMATCH', params: { field: 'password2' } });
    try { const lt = toastLoading(); const r = await busy($('[data-act=protect]', f), () => call('backup.exportProtected', { password: v.password })); if (r && r.saved) { lt.update('success', t('bk.exported', { p: r.path })); f.reset(); } else lt.close(); } catch (err) { showError(f, err); }
  });
  body.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); const r = e.target.closest('[data-restore]');
    try {
      if (r) return restore({ name: r.dataset.restore });
      if (!a) return;
      if (a.dataset.act === 'now') { const lt = toastLoading(); try { await busy(a, () => call('backup.now')); lt.update('success', t('set.backup_done')); } catch (err) { lt.update('error', errMsg(err)); throw err; } await draw(); }
      if (a.dataset.act === 'folder') await call('backup.openFolder');
      if (a.dataset.act === 'restore-file') await restore({});
    } catch (err) { toast('error', errMsg(err)); }
  });
}
