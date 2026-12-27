// Cloud sync section: main device hosts the DB; clients connect via hub/direct, encrypted mirror.
import { html, raw, $, esc } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { btn, field, input, select, toast, busy } from '../../lib/ui.js';
import { hd } from './ui.js';

export async function cloud({ body, editable }) {
  const st = await call('cloud.status').catch(() => ({ role: 'off' }));
  const paired = (st.pairedDevices || []).map(d => `${d.id}:${d.pub}`).join('\n');
  body.innerHTML = String(html`<form class="card" data-form novalidate>${hd(t('cloud.title'), 'database')}
    <div class="card-b col" style="gap:var(--s3)">
      <div class="notice">${raw(ic('info', 'sm'))}<span>${t('cloud.note')}</span></div>
      <div class="row" style="gap:var(--s3);align-items:center"><span class="hint">${t('cloud.status')}:</span>
        <b>${st.role === 'off' ? t('cloud.role_off') : st.online ? t('cloud.online') : t('cloud.offline')}</b>
        <span class="hint mono" dir="ltr">${esc(st.device || '')} · seq ${st.seq || 0}</span>
        ${btn(t('cloud.sync_now'), { size: 'sm', icon: 'refresh', act: 'sync' })}</div>
      <div class="grid2">
        ${field(t('cloud.role'), select('role', [['off', t('cloud.role_off')], ['main', t('cloud.role_main')], ['client', t('cloud.role_client')]], st.role))}
        ${field(t('cloud.device'), input('device', st.device || ''))}
        ${field(t('cloud.hub_url'), input('hubUrl', st.hubUrl || '', { attrs: 'dir="ltr" placeholder="https://…"' }))}
        ${field(t('cloud.main_url'), input('url', st.url || '', { attrs: 'dir="ltr" placeholder="http://192.168.1.10:47821"' }))}
        ${field(t('cloud.port'), input('port', st.port || 47821, { attrs: 'dir="ltr" inputmode="numeric"' }))}
        ${field(t('cloud.sync_key'), input('syncKey', '', { attrs: 'dir="ltr" autocomplete="off"', placeholder: st.hasSyncKey ? '••••••••' : '' }))}
        ${field(t('cloud.pairing_secret'), input('pairingSecret', '', { attrs: 'dir="ltr" autocomplete="off"' }))}
      </div>
      ${field(t('cloud.paired'), html`<textarea name="paired" rows="3" dir="ltr" class="mono small">${esc(paired)}</textarea>`)}
      <div class="row" style="gap:var(--s2)">${btn(t('cloud.show_key'), { size: 'sm', icon: 'lock', act: 'pairing' })}<span class="mono small" dir="ltr" data-pairing></span></div>
    </div>
    <div class="modal-f" style="border-radius:0 0 var(--r-xl) var(--r-xl)">${btn(t('common.save'), { kind: 'primary', icon: 'save', type: 'submit', act: 'save' })}</div></form>`);
  const form = $('[data-form]', body);
  form.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'sync') { await busy(a, async () => { await call('cloud.syncNow'); toast('success', t('common.saved')); }); }
    if (a.dataset.act === 'pairing') {
      const p = await call('cloud.pairing');
      $('[data-pairing]', form).textContent = `${p.device}:${p.devicePub}${p.syncKey ? '  |  ' + p.syncKey : ''}`;
    }
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    const pairedDevices = String(v.paired || '').split('\n').map(l => l.trim()).filter(Boolean)
      .map(l => { const i = l.indexOf(':'); return { id: l.slice(0, i), pub: l.slice(i + 1) }; });
    try {
      await call('cloud.configure', { role: v.role, device: v.device, hubUrl: v.hubUrl, url: v.url, port: Number(v.port), syncKey: v.syncKey || undefined, pairingSecret: v.pairingSecret || undefined, pairedDevices });
      toast('success', t('cloud.saved_restart'));
    } catch (err) { toast('error', errMsg(err)); }
  };
}
