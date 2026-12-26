import { html, raw, $, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S } from '../lib/state.js';
import { btn, field, input, wireForm, readForm, showError, toast, busy, chip } from '../lib/ui.js';
import { pageHead } from './common.js';
import { updateSession } from '../app.js';

export async function render(host, ctx) {
  const u = S.user; let avatar = u.avatar || '';
  host.innerHTML = String(html`${pageHead({ title: t('nav.profile') })}
  <div class="doc wide"><form class="card" novalidate data-form><div class="card-h"><h3>${t('nav.profile')}</h3></div><div class="card-b stack">
    <div class="row" style="gap:var(--s4)"><div class="avatar lg" data-av>${avatar ? html`<img src="${avatar}" alt="">` : u.name.slice(0, 1)}</div><div class="col"><b style="font-size:var(--fs-lgx)">${u.name}</b><span class="row"><span class="mono faint">${u.username}</span>${chip('converted', t('roles.' + u.role))}</span><div class="row">${btn(t('set.change_avatar'), { icon: 'image', act: 'av', size: 'sm' })}${btn(t('set.remove_avatar'), { kind: 'ghost', act: 'noav', size: 'sm' })}</div></div></div>
    ${field(t('common.name'), input('name', u.name), { req: true })}
    <div class="sec-t" style="margin-top:var(--s2)">${raw(ic('lock', 'sm'))}${t('set.change_password')}</div>
    <div class="grid2">${field(t('set.current_password'), input('current_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="current-password"' }))}${field(t('set.new_password'), input('new_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }), { hint: t('set.pw_hint') })}</div>
  </div><div class="modal-f" style="border-radius:0 0 var(--r-xl) var(--r-xl)">${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}</div></form>
  <aside class="side"><div class="card box-card"><div class="sec-t">${raw(ic('shield-user', 'sm'))}${t('set.perms')}</div>${Object.entries(u.permissions).filter(([, p]) => p.view).map(([m, p]) => html`<div class="bal"><span>${t('nav.' + m)}</span><span class="xs faint">${['create', 'post', 'cancel', 'print'].filter(a => p[a]).map(a => t('perm.' + a)).join(' · ') || t('perm.view')}</span></div>`)}</div></aside></div>`);
  const form = $('[data-form]', host); wireForm(form);
  form.addEventListener('click', async e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'av') { try { const d = await call('app.pickAvatar'); if (d) { avatar = d; $('[data-av]', form).innerHTML = `<img src="${esc(d)}" alt="">`; } } catch (err) { toast('error', errMsg(err)); } } if (a.dataset.act === 'noav') { avatar = ''; $('[data-av]', form).textContent = u.name.slice(0, 1); } });
  form.onsubmit = async e => { e.preventDefault(); const v = readForm(form); await busy($('[data-act=save]', form), async () => { try { const nu = await call('app.profile', { name: v.name, avatar, current_password: v.current_password, new_password: v.new_password || undefined }); toast('success', t('common.saved')); await updateSession(nu); } catch (err) { showError(form, err); } }); };
  return {};
}
