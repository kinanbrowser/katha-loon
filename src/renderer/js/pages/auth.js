// Login, first-run wizard and lock screen.
import { html, raw, mount, el, $, initials } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { brandMark, brandLockup } from '../lib/brand.js';
import { t, getLang, loadLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, prefs } from '../lib/state.js';
import { field, input, btn, seg, wireForm, readForm, showError, busy, toast } from '../lib/ui.js';


function brandPanel() {
  const c = S.settings.company || {}; const L = getLang();
  return html`<section class="lp-brand" aria-hidden="true"><div class="lp-bi">
    <div class="mk">${brandLockup(true, 'lp-lockup')}</div>
    <div class="lp-hero"><h2>${t('login.hero')}</h2><p>${t('login.hero_sub')}</p>
    <div class="feat"><span>${raw(ic('orders', 'sm'))}${t('login.f1')}</span><span>${raw(ic('vault', 'sm'))}${t('login.f2')}</span><span>${raw(ic('truck', 'sm'))}${t('login.f3')}</span><span>${raw(ic('salary', 'sm'))}${t('login.f4')}</span></div></div>
    <footer><span>${c.cr ? html`${t('login.cr')} <span class="mono">${c.cr}</span>` : ''}</span><span>${c.vat_no ? html`${t('login.vat')} <span class="mono">${c.vat_no}</span>` : ''}</span></footer></div></section>`;
}
/** Company logo + name above the form title — only when the brand panel (which carries the large logo) is hidden (< 1000px). */
function identity() {
  const c = S.settings.company || {}; const L = getLang();
  const name = (L === 'en' ? c.name_en || c.name_ar : c.name_ar || c.name_en) || 'KTHA LOON';
  return html`<div class="lp-id"><div class="lp-logo">${c.logo ? html`<img src="${c.logo}" alt="">` : brandMark()}</div><b>${name}</b></div>`;
}
function topToggles() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return html`<header class="lp-top"><div class="seg" data-tog="lang"><button type="button" class="${getLang() === 'ar' ? 'on' : ''}" data-v="ar">ع</button><button type="button" class="${getLang() === 'en' ? 'on' : ''}" data-v="en">EN</button></div>
   <div class="seg" data-tog="theme"><button type="button" class="${!dark ? 'on' : ''}" data-v="light" aria-label="${t('set.light')}">${raw(ic('sun', 'sm'))}</button><button type="button" class="${dark ? 'on' : ''}" data-v="dark" aria-label="${t('set.dark')}">${raw(ic('moon', 'sm'))}</button></div></header>`;
}
function wireToggles(rootEl, rerender) {
  rootEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-tog] button'); if (!b) return;
    const kind = b.closest('[data-tog]').dataset.tog;
    if (kind === 'lang') { await loadLang(b.dataset.v); S.settings.lang = b.dataset.v; prefs.set('lang', b.dataset.v); }
    else { document.documentElement.dataset.theme = b.dataset.v; S.settings.theme = b.dataset.v; prefs.set('theme', b.dataset.v); }
    rerender();
  });
}

export function login(root, { onDone }) {
  const pl = prefs.get('lang', null); const pt = prefs.get('theme', null);
  const draw = async () => {
    const remembered = prefs.get('remember.username', '');
    mount(root, html`<div class="login">
    <section class="lp-form">${topToggles()}
      <div class="lp-center"><form class="lp-box" autocomplete="off" novalidate>
        ${identity()}
        <h1>${t('login.title')}</h1><p class="sub">${t('login.sub')}</p>
        <div class="stack">
          ${field(t('login.username'), html`<div class="ibox"><span class="adorn">${raw(ic('user', 'sm'))}</span><input name="username" value="${remembered}" autocomplete="username" dir="ltr" autofocus></div>`)}
          ${field(t('login.password'), html`<div class="ibox"><span class="adorn">${raw(ic('lock', 'sm'))}</span><input name="password" type="password" autocomplete="current-password" dir="ltr"><button type="button" class="btn btn-icon btn-ghost btn-sm lp-eye" data-eye aria-pressed="false" aria-label="${t('login.show_pw')}" data-tip="${t('login.show_pw')}">${raw(ic('eye', 'sm'))}</button></div>
            <div class="lp-caps" data-caps hidden>${raw(ic('alert', 'sm'))}<span>${t('login.caps')}</span></div>`)}
          <div class="notice danger lp-err" data-err role="alert" hidden></div>
          <label class="check"><input type="checkbox" name="remember"${remembered ? raw(' checked') : ''}><span>${t('login.remember')}</span></label>
          <button type="submit" class="btn btn-primary btn-block lp-submit">${t('login.submit')}</button>
        </div>
        <footer class="lp-meta"><span>KTHA LOON</span><span>${t('app.version')} <span class="mono" dir="ltr">${S.info.version}</span></span></footer>
      </form></div>
    </section>${brandPanel()}</div>`);
    const f = $('form', root);
    const eye = $('[data-eye]', f), caps = $('[data-caps]', f), errBox = $('[data-err]', f);
    eye.onclick = () => { const p = f.password; const show = p.type === 'password'; p.type = show ? 'text' : 'password'; eye.setAttribute('aria-pressed', String(show)); eye.innerHTML = ic(show ? 'eye-off' : 'eye', 'sm'); const l = t(show ? 'login.hide_pw' : 'login.show_pw'); eye.setAttribute('aria-label', l); eye.setAttribute('data-tip', l); p.focus(); };
    const capsCheck = e => { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); };
    f.password.addEventListener('keydown', capsCheck); f.password.addEventListener('keyup', capsCheck); f.password.addEventListener('blur', () => { caps.hidden = true; });
    f.addEventListener('input', () => { errBox.hidden = true; f.querySelectorAll('.has-error').forEach(x => x.classList.remove('has-error')); });
    f.onsubmit = async e => {
      e.preventDefault();
      const b = $('button[type=submit]', f);
      await busy(b, async () => {
        try {
          const u = await call('app.login', { username: f.username.value, password: f.password.value });
          prefs.set('remember.username', f.remember.checked ? f.username.value : '');
          S.user = u; onDone();
        } catch (err) { errBox.innerHTML = `${ic('alert', 'sm')}<span></span>`; errBox.lastChild.textContent = errMsg(err); errBox.hidden = false; f.password.closest('.ibox').classList.add('has-error'); f.password.select(); }
      });
    };
    setTimeout(() => (remembered ? f.password : f.username).focus(), 50);
  };
  if (pl && pl !== getLang()) loadLang(pl).then(draw); else draw();
  if (pt) document.documentElement.dataset.theme = pt;
  wireToggles(root, draw);
}

export function wizard(root, { onDone }) {
  let step = 0; const data = { company: {}, lang: getLang(), box_name: '' };
  const draw = () => {
    const c = data.company;
    const steps = [
      html`<div class="grid2">${field(t('set.name_ar'), input('name_ar', c.name_ar), { req: true })}${field(t('set.name_en'), input('name_en', c.name_en, { attrs: 'dir="ltr"' }))}
        ${field(t('set.tagline_ar'), input('tagline_ar', c.tagline_ar))}${field(t('set.tagline_en'), input('tagline_en', c.tagline_en, { attrs: 'dir="ltr"' }))}
        ${field(t('set.cr'), input('cr', c.cr, { attrs: 'inputmode="numeric" dir="ltr"' }))}${field(t('set.vat_no'), input('vat_no', c.vat_no, { attrs: 'inputmode="numeric" dir="ltr"', ph: '3XXXXXXXXXXXXX3' }))}
        ${field(t('set.address_ar'), input('address_ar', c.address_ar), { span: true })}${field(t('common.phone'), input('phone', c.phone, { attrs: 'dir="ltr"' }))}${field(t('common.email'), input('email', c.email, { attrs: 'dir="ltr"' }))}</div>`,
      html`<div class="stack">${field(t('common.name'), input('name', data.name), { req: true })}${field(t('login.username'), input('username', data.username, { attrs: 'dir="ltr" autocomplete="off"', ph: 'admin' }), { req: true, hint: t('errors.BAD_USERNAME') })}
        <div class="grid2">${field(t('login.password'), input('password', data.password, { type: 'password', attrs: 'dir="ltr"' }), { req: true, hint: t('set.pw_hint') })}${field(t('wizard.confirm_pw'), input('password2', data.password2, { type: 'password', attrs: 'dir="ltr"' }), { req: true })}</div></div>`,
      html`<div class="stack">${field(t('wizard.box_name'), input('box_name', data.box_name || t('wizard.box_default')))}${field(t('set.language'), seg('lang', [{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }], data.lang, { lg: true }))}</div>`,
    ];
    mount(root, html`<div class="login"><section class="lp-form">${topToggles()}<div class="lp-center"><form class="lp-box wide" novalidate autocomplete="off">
      <h1>${t('wizard.title')}</h1><p class="sub">${t('wizard.sub')}</p>
      <div class="steps">${[t('wizard.s1'), t('wizard.s2'), t('wizard.s3')].map((s, i) => html`<div class="${i <= step ? 'on' : ''}"><i></i>${s}</div>`)}</div>
      <div data-step>${steps[step]}</div>
      <div class="row between" style="margin-top:var(--s6)">${step ? btn(t('wizard.prev'), { kind: 'ghost', act: 'prev', icon: 'chev-left' }) : html`<span></span>`}${btn(step < 2 ? t('wizard.next') : t('wizard.finish'), { kind: 'primary', type: 'submit', icon: step < 2 ? 'chev-right' : 'check' })}</div>
    </form></div></section>${brandPanel()}</div>`);
    const f = $('form', root); wireForm(f);
    const collect = () => { const v = readForm(f); if (step === 0) Object.assign(data.company, v); else Object.assign(data, v); };
    f.addEventListener('click', e => { if (e.target.closest('[data-act=prev]')) { collect(); step--; draw(); } });
    f.onsubmit = async e => {
      e.preventDefault(); collect();
      if (step === 0) { if (!data.company.name_ar) return showError(f, { code: 'REQUIRED', params: { field: 'name_ar' } }); if (data.company.vat_no && !/^3\d{13}3$/.test(data.company.vat_no)) return showError(f, { code: 'BAD_VAT_NO', params: { field: 'vat_no' } }); }
      if (step === 1) {
        if (!data.name) return showError(f, { code: 'REQUIRED', params: { field: 'name' } });
        if (!/^[a-zA-Z0-9._-]{3,40}$/.test(data.username || '')) return showError(f, { code: 'BAD_USERNAME', params: { field: 'username' } });
        if ((data.password || '').length < 6) return showError(f, { code: 'WEAK_PASSWORD', params: { field: 'password' } });
        if (data.password !== data.password2) { showError(f, { code: 'X', params: { field: 'password2' } }); toast('error', t('wizard.pw_mismatch')); return; }
      }
      if (step < 2) { step++; draw(); return; }
      await busy($('button[type=submit]', f), async () => {
        try { const u = await call('app.firstRun', { company: data.company, name: data.name, username: data.username, password: data.password, box_name: data.box_name, lang: data.lang }); S.user = u; toast('success', t('wizard.done')); onDone(); }
        catch (err) { showError(f, err); }
      });
    };
  };
  draw(); wireToggles(root, draw);
}

export function lockScreen(host, { user, onUnlock, onSwitch }) {
  const n = el(html`<div class="lockscreen"><form class="card lock-card" novalidate>
    <div class="avatar lg">${user.avatar ? html`<img src="${user.avatar}" alt="">` : initials(user.name)}</div>
    <div><h2 style="font-size:var(--fs-xl)">${t('lock.title')}</h2><p class="muted small" style="margin-top:var(--s1)">${t('lock.sub', { name: user.name })}</p></div>
    <div class="field" style="width:100%"><div class="ibox"><span class="adorn">${raw(ic('lock', 'sm'))}</span><input type="password" name="password" dir="ltr" style="text-align:start" autofocus aria-label="${t('login.password')}"></div></div>
    <button class="btn btn-primary btn-block" type="submit">${raw(ic('lock', 'sm'))}<span>${t('lock.unlock')}</span></button>
    <button class="btn btn-ghost btn-sm" type="button" data-switch>${t('lock.switch')}</button></form></div>`);
  host.append(n);
  const f = $('form', n); setTimeout(() => f.password.focus(), 50);
  f.onsubmit = async e => { e.preventDefault(); try { await call('app.unlock', { password: f.password.value }); n.remove(); onUnlock(); } catch (err) { showError(f, { ...err, params: { field: 'password' } }); f.password.select(); } };
  $('[data-switch]', n).onclick = () => { n.remove(); onSwitch(); };
}
