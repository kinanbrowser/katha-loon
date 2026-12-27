import { html, raw, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S } from '../lib/state.js';
import { btn, field, input, wireForm, readForm, showError, toast, busy, chip, menu } from '../lib/ui.js';
import { updateSession } from '../app.js';

// Account page (Clerk layout, owner 2026-12-27): one bordered card split into an
// account sidebar (الحساب / إدارة معلومات حسابك, الملف الشخصي, الصلاحيات) and a
// panel «تفاصيل الملف الشخصي» of label-column + content-column rows separated by
// hairlines. Profile row holds the bordered update card (avatar upload/remove,
// first/last name, Cancel/Save); email and phone rows are identical (value +
// Primary badge + ⋯, + add hover row, expanding add card); password row expands
// to its form. Permissions tab uses the same two-column style. All radius/effects
// from theme tokens; selected strong, hover lighter.
export async function render(host, ctx) {
  const u = S.user; let avatar = u.avatar || '';
  let email = u.email || '', phone = u.phone || '';
  const parts = u.name.split(/\s+/).filter(Boolean);
  const first = u.first_name || parts[0] || '', last = u.last_name || parts.slice(1).join(' ');
  const initials = () => [first, last].filter(Boolean).map(w => w[0]).join('') || '?';
  const contactRow = (kind, val) => html`${val ? html`<div class="ct-row"><span class="mono" dir="ltr">${val}</span><span class="chip neutral ct-primary">${t('set.primary')}</span><button type="button" class="btn btn-icon btn-ghost btn-sm ct-menu" data-ctmenu="${kind}" aria-label="${t('common.actions')}" aria-haspopup="menu">${raw(ic('more', 'sm'))}</button></div>` : ''}
    <button type="button" class="ct-add" data-ctadd="${kind}"><span>${raw(ic('plus', 'sm'))}${t(kind === 'email' ? 'set.add_email' : 'set.add_phone')}</span>${raw(ic('chev-right', 'sm'))}</button>`;
  const addCard = kind => html`<div class="ct-card" data-ctcard="${kind}" hidden><div class="ct-card-in">
    <div><b>${t(kind === 'email' ? 'set.add_email_title' : 'set.add_phone_title')}</b><p class="xs faint" style="margin-top:2px">${t('set.verify_note')}</p></div>
    ${field(t(kind === 'email' ? 'common.email' : 'common.phone'), input('ct_' + kind, '', { type: kind === 'email' ? 'email' : 'tel', attrs: `dir="ltr" autocomplete="${kind === 'email' ? 'email' : 'tel'}" inputmode="${kind === 'email' ? 'email' : 'tel'}"` }))}
    <div class="row" style="justify-content:flex-end">${btn(t('common.cancel'), { kind: 'ghost', act: 'ct-cancel', size: 'sm' })}${btn(t('common.add'), { kind: 'primary', act: 'ct-save', size: 'sm' })}</div></div></div>`;
  const row = (label, body) => html`<section class="acct-row"><h4>${label}</h4><div class="acct-row-b">${body}</div></section>`;

  host.innerHTML = String(html`
  <form class="card acct" novalidate data-form>
    <aside class="acct-side">
      <div class="acct-side-h"><b>${t('set.account')}</b><span>${t('set.account_sub')}</span></div>
      <nav class="acct-nav">
        <button type="button" data-tab="profile" class="on">${raw(ic('user', 'sm'))}<span>${t('nav.profile')}</span></button>
        <button type="button" data-tab="perms">${raw(ic('shield-user', 'sm'))}<span>${t('set.perms')}</span></button>
        <button type="button" data-go-user-settings>${raw(ic('sliders', 'sm'))}<span>${t('set.user_title')}</span></button>
      </nav>
      <div class="acct-side-f"><span class="avatar sm">${avatar ? html`<img src="${avatar}" alt="">` : initials()}</span><span class="col"><b>${u.name}</b><span class="mono faint xs">${u.username}</span></span></div>
    </aside>
    <div class="acct-main">
      <div data-pane="profile">
        <div class="acct-main-h"><h3>${t('set.profile_details')}</h3></div>
        ${row(t('nav.profile'), html`<div class="ct-row acct-sum"><span class="avatar sm">${avatar ? html`<img src="${avatar}" alt="">` : initials()}</span><span class="col"><b>${u.name}</b><span class="mono faint xs">${u.username}</span></span><button type="button" class="btn btn-ghost btn-sm" data-act="upd" style="margin-inline-start:auto">${t('set.update_profile_title')}</button></div>
        <div class="ct-card" data-updcard hidden><div class="ct-card-in acct-upd">
          <b class="acct-upd-t">${t('set.update_profile_title')}</b>
          <div class="row" style="gap:var(--s3)"><button type="button" class="avatar lg av-pick" data-act="av" data-av aria-label="${t('set.change_avatar')}">${avatar ? html`<img src="${avatar}" alt="">` : initials()}<span class="av-ov">${raw(ic('camera', 'sm'))}</span></button>
          <div class="col"><div class="row">${btn(t('set.upload'), { icon: 'upload', act: 'av', size: 'sm' })}<button type="button" class="btn btn-ghost btn-sm danger-t" data-act="noav">${t('set.remove_avatar')}</button></div>
          <span class="xs faint">${t('set.avatar_note')}</span></div></div>
          <div class="grid2">${field(t('set.first_name'), input('first_name', first), { req: true })}${field(t('set.last_name'), input('last_name', last))}</div>
          <div class="acct-upd-f">${btn(t('common.cancel'), { kind: 'ghost', act: 'upd-cancel', size: 'sm' })}${btn(t('common.save'), { kind: 'primary', act: 'save', type: 'submit', size: 'sm' })}</div>
        </div></div>`)}
        ${row(t('set.email_addresses'), html`<div data-ct="email">${contactRow('email', email)}${addCard('email')}</div>`)}
        ${row(t('set.phone_numbers'), html`<div data-ct="phone">${contactRow('phone', phone)}${addCard('phone')}</div>`)}
        ${row(t('login.password'), html`<div class="ct-row"><button type="button" class="ct-link" data-act="pw">${t('set.set_password')}</button></div>
        <div class="ct-card" data-pwcard hidden><div class="ct-card-in"><div class="grid2">
          ${field(t('set.current_password'), input('current_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="current-password"' }))}
          ${field(t('set.new_password'), input('new_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }), { hint: t('set.pw_hint') })}
          ${field(t('set.confirm_password'), input('confirm_password', '', { type: 'password', attrs: 'dir="ltr" autocomplete="new-password"' }))}
        </div></div></div>`)}
      </div>
      <div data-pane="perms" hidden>
        <div class="acct-main-h"><h3>${t('set.perms_details')}</h3>${chip('converted', t('roles.' + u.role))}</div>
        ${Object.entries(u.permissions).filter(([, p]) => p.view).map(([m, p]) => row(t('nav.' + m),
          html`<span class="xs faint">${['create', 'post', 'cancel', 'print'].filter(a => p[a]).map(a => t('perm.' + a)).join(' · ') || t('perm.view')}</span>`))}
      </div>
    </div>
  </form>`);

  const form = $('[data-form]', host); wireForm(form);
  const saveBtn = $('[data-act=save]', form); saveBtn.disabled = true;
  const dirty = () => { saveBtn.disabled = false; };
  form.addEventListener('input', dirty);
  $('[data-go-user-settings]', host).addEventListener('click', () => ctx.go('/settings/appearance'));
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
    if (cm) { const kind = cm.dataset.ctmenu; return menu(cm, [{ icon: 'edit', label: t('common.edit'), run: () => { const card = $(`[data-ctcard="${kind}"]`, form); card.querySelector('input').value = kind === 'email' ? email : phone; expand(card); } }, { icon: 'trash', label: t(kind === 'email' ? 'set.remove_email' : 'set.remove_phone'), danger: true, run: () => { if (kind === 'email') email = ''; else phone = ''; paintContact(kind); dirty(); } }]); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'ct-cancel') collapse(a.closest('.ct-card'));
    if (a.dataset.act === 'ct-save') {
      const card = a.closest('.ct-card'), kind = card.dataset.ctcard, v = card.querySelector('input').value.trim();
      if (kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return toast('error', t('err.BAD_EMAIL'));
      if (kind === 'phone' && !/^\+?[0-9\s-]{7,20}$/.test(v)) return toast('error', t('err.BAD_PHONE'));
      if (kind === 'email') email = v; else phone = v;
      paintContact(kind); dirty();
    }
    if (a.dataset.act === 'upd') { const c = $('[data-updcard]', form); c.hidden ? expand(c) : collapse(c); }
    if (a.dataset.act === 'upd-cancel') collapse($('[data-updcard]', form));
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
