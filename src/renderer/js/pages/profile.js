import { html, raw, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S } from '../lib/state.js';
import { btn, field, input, wireForm, readForm, showError, toast, busy, chip, menu } from '../lib/ui.js';
import { pageHead } from './common.js';
import { updateSession } from '../app.js';

// Account page (Clerk-style, owner 2026-12-27): sidebar tabs الملف الشخصي / الصلاحيات,
// contact rows (email/phone identical pattern), expanding add/password cards, themed radius.
export async function render(host, ctx) {
  const u = S.user; let avatar = u.avatar || '';
  let email = u.email || '', phone = u.phone || '';
  const parts = u.name.split(/\s+/).filter(Boolean);
  const first = u.first_name || parts[0] || '', last = u.last_name || parts.slice(1).join(' ');
  const initials = () => [first, last].filter(Boolean).map(w => w[0]).join('') || '?';
  const contactRow = (kind, val) => val
    ? html`<div class="ct-row"><span class="mono" dir="ltr">${val}</span><span class="chip sent">${t('set.primary')}</span><button type="button" class="btn btn-icon btn-ghost btn-sm ct-menu" data-ctmenu="${kind}" aria-label="${t('common.actions')}" aria-haspopup="menu">${raw(ic('more', 'sm'))}</button></div>`
    : html`<button type="button" class="ct-add" data-ctadd="${kind}"><span>${raw(ic('plus', 'sm'))}${t(kind === 'email' ? 'set.add_email' : 'set.add_phone')}</span>${raw(ic('chev-right', 'sm'))}</button>`;
  const addCard = kind => html`<div class="ct-card" data-ctcard="${kind}" hidden><div class="ct-card-in">
    ${field(t(kind === 'email' ? 'common.email' : 'common.phone'), input('ct_' + kind, '', { type: kind === 'email' ? 'email' : 'tel', attrs: `dir="ltr" autocomplete="${kind === 'email' ? 'email' : 'tel'}" inputmode="${kind === 'email' ? 'email' : 'tel'}"` }))}
    <div class="row" style="justify-content:flex-end">${btn(t('common.cancel'), { kind: 'ghost', act: 'ct-cancel', size: 'sm' })}${btn(t('common.add'), { kind: 'primary', act: 'ct-save', size: 'sm' })}</div></div></div>`;

  host.innerHTML = String(html`${pageHead({ title: t('nav.profile') })}
  <div class="acct"><nav class="card acct-nav">
    <button type="button" data-tab="profile" class="on">${raw(ic('user', 'sm'))}<span>${t('nav.profile')}</span></button>
    <button type="button" data-tab="perms">${raw(ic('shield-user', 'sm'))}<span>${t('set.perms')}</span></button>
  </nav>
  <div data-pane="profile"><form class="card" novalidate data-form><div class="card-h"><h3>${t('nav.profile')}</h3></div><div class="card-b stack">
    <div class="row" style="gap:var(--s4)"><button type="button" class="avatar lg av-pick" data-act="av" data-av title="${t('set.change_avatar')}" aria-label="${t('set.change_avatar')}">${avatar ? html`<img src="${avatar}" alt="">` : initials()}<span class="av-ov">${raw(ic('camera', 'sm'))}</span></button>
    <div class="col"><b style="font-size:var(--fs-lgx)">${u.name}</b><span class="row"><span class="mono faint">${u.username}</span>${chip('converted', t('roles.' + u.role))}</span>
    <div class="row">${btn(t('set.change_avatar'), { icon: 'image', act: 'av', size: 'sm' })}${btn(t('set.remove_avatar'), { kind: 'ghost', act: 'noav', size: 'sm' })}</div></div></div>
    <div class="grid2">${field(t('set.first_name'), input('first_name', first), { req: true })}${field(t('set.last_name'), input('last_name', last))}</div>
    <div class="sec-t">${raw(ic('mail', 'sm'))}${t('common.email')}</div>
    <div data-ct="email">${contactRow('email', email)}${addCard('email')}</div>
    <div class="sec-t">${raw(ic('phone', 'sm'))}${t('common.phone')}</div>
    <div data-ct="phone">${contactRow('phone', phone)}${addCard('phone')}</div>
    <div class="sec-t">${raw(ic('lock', 'sm'))}${t('set.change_password')}</div>
    <div class="ct-row"><span>${t('login.password')}</span><span class="mono faint">••••••••</span><button type="button" class="btn btn-ghost btn-sm" data-act="pw" style="margin-inline-start:auto">${t('set.set_password')}</button></div>
    <div class="ct-card" data-pwcard hidden><div class="ct-card-in"><div class="grid2">
      ${field(t('set.current_password'), input('current_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="current-password"' }))}
      ${field(t('set.new_password'), input('new_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }), { hint: t('set.pw_hint') })}
      ${field(t('set.confirm_password'), input('confirm_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }))}
    </div></div></div>
  </div><div class="modal-f" style="border-radius:0 0 var(--r-xl) var(--r-xl)">${btn(t('common.cancel'), { kind: 'ghost', act: 'reset' })}${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}</div></form></div>
  <div data-pane="perms" hidden><div class="card"><div class="card-h"><h3>${t('set.perms')}</h3>${chip('converted', t('roles.' + u.role))}</div><div class="card-b stack">
    ${Object.entries(u.permissions).filter(([, p]) => p.view).map(([m, p]) => html`<div class="bal"><span>${t('nav.' + m)}</span><span class="xs faint">${['create', 'post', 'cancel', 'print'].filter(a => p[a]).map(a => t('perm.' + a)).join(' · ') || t('perm.view')}</span></div>`)}
  </div></div></div></div>`);

  const form = $('[data-form]', host); wireForm(form);
  const saveBtn = $('[data-act=save]', form); saveBtn.disabled = true;
  const dirty = () => { saveBtn.disabled = false; };
  form.addEventListener('input', dirty);
  $$('.acct-nav [data-tab]', host).forEach(b => b.addEventListener('click', () => {
    $$('.acct-nav [data-tab]', host).forEach(x => x.classList.toggle('on', x === b));
    $$('[data-pane]', host).forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  }));
  const expand = card => { card.hidden = false; requestAnimationFrame(() => card.classList.add('open')); card.querySelector('input')?.focus(); };
  const collapse = card => { card.classList.remove('open'); setTimeout(() => { card.hidden = true; }, 180); };
  const paintContact = kind => { const w = $(`[data-ct="${kind}"]`, form); w.innerHTML = String(html`${contactRow(kind, kind === 'email' ? email : phone)}${addCard(kind)}`); };
  form.addEventListener('click', async e => {
    const add = e.target.closest('[data-ctadd]');
    if (add) return expand($(`[data-ctcard="${add.dataset.ctadd}"]`, form));
    const cm = e.target.closest('[data-ctmenu]');
    if (cm) { const kind = cm.dataset.ctmenu; return menu(cm, [{ icon: 'trash', label: t(kind === 'email' ? 'set.remove_email' : 'set.remove_phone'), danger: true, run: () => { if (kind === 'email') email = ''; else phone = ''; paintContact(kind); dirty(); } }]); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'ct-cancel') collapse(a.closest('.ct-card'));
    if (a.dataset.act === 'ct-save') {
      const card = a.closest('.ct-card'), kind = card.dataset.ctcard, v = card.querySelector('input').value.trim();
      if (kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return toast('error', t('err.BAD_EMAIL'));
      if (kind === 'phone' && !/^\+?[0-9\s-]{7,20}$/.test(v)) return toast('error', t('err.BAD_PHONE'));
      if (kind === 'email') email = v; else phone = v;
      paintContact(kind); dirty();
    }
    if (a.dataset.act === 'pw') { const c = $('[data-pwcard]', form); c.hidden ? expand(c) : collapse(c); }
    if (a.dataset.act === 'reset') ctx.go('/profile');
    if (a.dataset.act === 'av') { try { const d = await call('app.pickAvatar'); if (d) { avatar = d; $('[data-av]', form).innerHTML = `<img src="${esc(d)}" alt=""><span class="av-ov">${ic('camera', 'sm')}</span>`; dirty(); } } catch (err) { toast('error', errMsg(err)); } }
    if (a.dataset.act === 'noav') { avatar = ''; $('[data-av]', form).innerHTML = `${esc(initials())}<span class="av-ov">${ic('camera', 'sm')}</span>`; dirty(); }
  });
  form.onsubmit = async e => {
    e.preventDefault(); const v = readForm(form);
    if (v.new_password && v.new_password !== v.confirm_password) return toast('error', t('set.pw_mismatch'));
    await busy(saveBtn, async () => {
      try {
        const nu = await call('app.profile', { first_name: v.first_name, last_name: v.last_name, email, phone, avatar, current_password: v.current_password, new_password: v.new_password || undefined });
        toast('success', t('common.saved')); await updateSession(nu);
      } catch (err) { showError(form, err); }
    });
  };
  return {};
}
