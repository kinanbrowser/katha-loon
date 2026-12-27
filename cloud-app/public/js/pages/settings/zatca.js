// ZATCA onboarding stepper and status.
import { html, raw, $ } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, getLang, has } from '../../lib/i18n.js';
import { call, errMsg } from '../../lib/api.js';
import { btn, chip, field, input, seg, wireForm, readForm, showError, toast, busy } from '../../lib/ui.js';
import { toggle } from '../../lib/kit.js';
import { dateTimeShort } from '../../lib/fmt.js';
import { hd } from './ui.js';

export async function zatca({ body, ctx }) {
  const draw = async () => {
    const st = await call('zatca.status');
    const z = st.settings; const egs = st.egs; const missing = st.seller_missing || [];
    const stage = !egs ? 1 : egs.status === 'compliance' || !egs.compliance ? 2 : egs.status === 'compliance_passed' ? 3 : egs.status === 'active' ? 4 : 2;
    const steps = [['zo.s1', 'zo.s1d'], ['zo.s2', 'zo.s2d'], ['zo.s3', 'zo.s3d'], ['zo.s4', 'zo.s4d']];
    const res = egs && egs.compliance ? egs.compliance.results || [] : [];
    const isCur = i => (stage === 4 ? false : i + 1 === stage);
    body.innerHTML = String(html`<div class="card">${hd(t('zo.title'), 'zatca', html`${egs ? chip(egs.status === 'active' ? 'posted' : 'draft', t('zo.st_' + egs.status)) : chip('none', t('zo.not_onboarded'))}`)}
    <div class="card-b">
      <div class="zsteps">${steps.map(([a, b], i) => html`<div class="zstep ${i + 1 < stage || stage === 4 ? 'done' : ''} ${isCur(i) ? 'cur' : ''}"><span class="n">${i + 1 < stage || stage === 4 ? raw(ic('check', 'sm')) : i + 1}</span><div><b>${t(a)}</b><small>${t(b)}</small></div></div>`)}</div>
      ${missing.length ? html`<div class="notice warning" style="margin-bottom:var(--s4)">${raw(ic('alert', 'sm'))}<div><b>${t('zo.seller_missing')}</b><div class="small">${missing.map(m => (has('fields.' + m) ? t('fields.' + m) : m)).join(' · ')}</div><a href="#/settings/company" class="small">${t('zo.fix_company')}</a></div></div>` : ''}
      <form data-onb class="grid2" novalidate>
        ${field(t('zo.env'), seg('env', ['developer', 'simulation', 'production'].map(v => ({ value: v, label: t('zo.env_' + v) })), (egs && egs.env) || z.env || 'developer', { lg: true }), { span: true, hint: t('zo.env_hint') })}
        ${field(t('zo.otp'), input('otp', '', { attrs: 'dir="ltr" inputmode="numeric" maxlength="10" autocomplete="one-time-code"' }), { req: true, hint: t('zo.otp_hint') })}
        ${field(t('zo.egs_name'), input('name', '', { attrs: 'dir="ltr"' }), { hint: t('zo.egs_name_hint') })}
        ${field(t('zo.branch'), input('org_unit', ''), { hint: t('zo.branch_hint') })}
        ${field(t('zo.industry'), input('industry', 'Advertising & Printing', { attrs: 'dir="ltr"' }))}
        ${field(t('zo.location'), input('location', ''), { span: true })}
      </form>
      <div class="zactions">
        ${btn(t('zo.do_ccsid'), { kind: stage === 1 ? 'primary' : 'secondary', icon: 'shield-user', act: 'onboard' })}
        ${btn(t('zo.do_checks'), { kind: stage === 2 ? 'primary' : 'secondary', icon: 'check-circle', act: 'checks', disabled: !egs })}
        ${btn(t('zo.do_pcsid'), { kind: stage === 3 ? 'primary' : 'secondary', icon: 'zatca', act: 'pcsid', disabled: !egs || !['compliance_passed', 'active'].includes(egs.status) })}
      </div>
      ${res.length ? html`<div class="sec-t" style="margin:var(--s4) 0 var(--s2)">${raw(ic('list', 'sm'))}${t('zo.check_results')}</div><div class="zres">${res.map(r => html`<div><span class="${r.status === 'PASS' || r.state === 'PASS' || /REPORTED|CLEARED/.test(r.status || '') ? 'check-ok' : r.errors && r.errors.length ? 'check-bad' : 'check-ok'}">${raw(ic(r.errors && r.errors.length ? 'alert' : 'check-circle', 'sm'))}</span><span class="grow">${t('zo.t_' + r.type)}</span><span class="mono xs faint">${r.status || r.http}</span></div>`)}</div>` : ''}
    </div></div>
    <div class="card" style="margin-top:var(--s4)">${hd(t('zo.status'), 'info')}<div class="card-b grid2">
      <div class="col" style="gap:var(--s2)">
        <div class="bal"><span class="muted">${t('zo.phase')}</span><b>${t('zo.phase_' + z.phase)}</b></div>
        <div class="bal"><span class="muted">${t('zo.env')}</span><b>${t('zo.env_' + ((egs && egs.env) || z.env))}</b></div>
        ${egs ? html`<div class="bal"><span class="muted">${t('zo.egs_name')}</span><b class="mono xs" dir="ltr">${egs.name}</b></div><div class="bal"><span class="muted">${t('zo.pcsid_exp')}</span><b class="mono">${egs.pcsid_expires ? dateTimeShort(egs.pcsid_expires, getLang()) : '—'}</b></div>` : ''}
      </div>
      <div class="col" style="gap:var(--s2)">${['pending', 'reported', 'cleared', 'warning', 'rejected', 'local'].map(k => html`<div class="bal"><span class="muted">${t('zt.st_' + k)}</span><b class="mono">${st.counts[k] || 0}</b></div>`)}
        ${st.overdue ? html`<div class="notice danger">${raw(ic('alert', 'sm'))}<span>${t('zo.overdue', { n: st.overdue })}</span></div>` : ''}</div>
      <div class="span-all row" style="gap:var(--s3)">${toggle('phase2', z.phase === 2, t('zo.enable_p2'), { disabled: !egs || egs.status !== 'active', hint: t('zo.enable_p2_hint') })}${toggle('auto_submit', z.auto_submit !== false, t('zo.auto'))}</div>
    </div></div>
    <p class="hint" style="margin-top:var(--s3)">${t('zo.disclaimer')}</p>`);
    wireForm(body);
  };
  await draw();
  body.addEventListener('change', async e => {
    if (e.target.name === 'phase2' || e.target.name === 'auto_submit') { try { await call('zatca.settings', { phase: $('[name=phase2]', body).checked ? 2 : 1, auto_submit: $('[name=auto_submit]', body).checked }); toast('success', t('common.saved')); } catch (err) { toast('error', errMsg(err)); e.target.checked = !e.target.checked; } }
  });
  body.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const f = $('[data-onb]', body);
    try {
      if (a.dataset.act === 'onboard') { const v = readForm(f); await busy(a, () => call('zatca.onboard', { env: v.env, otp: v.otp, name: v.name || undefined, org_unit: v.org_unit || undefined, industry: v.industry || undefined, location: v.location || undefined })); toast('success', t('zo.ccsid_ok')); }
      if (a.dataset.act === 'checks') { const r = await busy(a, () => call('zatca.compliance')); toast(r.passed ? 'success' : 'warning', t(r.passed ? 'zo.checks_ok' : 'zo.checks_bad')); }
      if (a.dataset.act === 'pcsid') { await busy(a, () => call('zatca.production')); toast('success', t('zo.pcsid_ok')); }
      await draw();
    } catch (err) { if (a.dataset.act === 'onboard') showError(f, err); toast('error', errMsg(err)); }
  });
}
