// Settings v2 sections: ZATCA onboarding stepper, print designer (live preview), roles & permissions matrix,
// audit log viewer (filters), backup/restore (encrypted, password), import wizard (xlsx/csv → mapping → validation → commit).
import { html, raw, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang, has } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, select, seg, check, wireForm, readForm, showError, table, toast, busy, confirmDialog, emptyState, overlay } from '../lib/ui.js';
import { toggle, rangeField } from '../lib/kit.js';
import { dateTimeShort, fmtMoney } from '../lib/fmt.js';
import { formDrawer, readPeriod } from './common.js';
import { DOC_ROUTE } from '../nav.js';
import { brandLockup } from '../lib/brand.js';
import { loadUnits } from '../lib/units.js';

const hd = (title, icon, extra = '') => html`<div class="card-h"><h3>${raw(ic(icon, 'sm'))}${title}</h3>${extra}</div>`;
const foot = (inner) => html`<div class="modal-f set-foot">${inner}</div>`;

// ============================================================ ZATCA onboarding
async function zatca({ body, ctx }) {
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

// ============================================================ print designer
async function printing({ body, s, saveSettings }) {
  const P = { ...(s.print || {}) }; const m = P.margins || {};
  const sample = await call('docs.list', { type: 'invoice', filters: { status: 'posted' } }).catch(() => []);
  const sampleId = sample.find(x => x.inv_type === 'standard')?.id || sample[0]?.id;
  const tg = k => toggle(k, P[k] !== false, t('pd.' + k));
  body.innerHTML = String(html`<form class="card" novalidate data-form>${hd(t('pd.title'), 'printer')}
    <div class="pd">
      <div class="pd-f">
        <div class="sec-t">${raw(ic('file', 'sm'))}${t('pd.paper')}</div>
        <div class="grid2">${field(t('set.paper'), seg('paper', ['A4', 'A5'].map(v => ({ value: v, label: v })), P.paper || 'A4'))}${field(t('set.voucher_paper'), seg('voucher_paper', ['A4', 'A5'].map(v => ({ value: v, label: v })), P.voucher_paper || 'A5'))}
        ${field(t('pd.thermal'), seg('thermal_width', ['80', '58'].map(v => ({ value: v, label: v + ' mm' })), String(P.thermal_width || 80)))}${field(t('pd.accent'), html`<div class="ibox pd-color"><input type="color" name="accent" value="${P.accent || '#11100D'}"><input class="mono" data-hex value="${P.accent || '#11100D'}" dir="ltr" readonly></div>`)}</div>
        <div class="grid3">${field(t('set.m_top'), input('m_top', m.top ?? 20, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}${field(t('set.m_bottom'), input('m_bottom', m.bottom ?? 18, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}${field(t('set.m_side'), input('m_side', m.right ?? 14, { type: 'number', attrs: 'data-type="int" min="5" max="40" dir="ltr"' }))}</div>
        <div class="sec-t">${raw(ic('image', 'sm'))}${t('pd.layout')}</div>
        <div class="grid2">${field(t('pd.logo_position'), seg('logo_position', [['start', 'pd.pos_start'], ['center', 'pd.pos_center'], ['end', 'pd.pos_end']].map(([value, l]) => ({ value, label: t(l) })), P.logo_position || 'start'))}${field(t('pd.qr_position'), seg('qr_position', [['top', 'pd.qr_top'], ['bottom', 'pd.qr_bottom']].map(([value, l]) => ({ value, label: t(l) })), P.qr_position || 'top'))}</div>
        <div class="sec-t">${raw(ic('eye', 'sm'))}${t('pd.show')}</div>
        <div class="pd-tg">${['show_logo', 'bilingual', 'show_hijri', 'show_seller_address', 'show_buyer_address', 'show_bank', 'show_terms', 'show_signatures', 'show_stamp'].map(tg)}</div>
        <div class="sec-t">${raw(ic('pen', 'sm'))}${t('pd.texts')}</div>
        ${field(t('set.header_text'), input('header_text', P.header_text))}${field(t('set.footer_text'), input('footer_text', P.footer_text))}
        <div class="grid2">${field(t('set.signatures') + ' (AR)', input('signatures_ar', P.signatures_ar))}${field(t('set.signatures') + ' (EN)', input('signatures_en', P.signatures_en, { attrs: 'dir="ltr"' }))}</div>
        <div class="sec-t">${raw(ic('vault', 'sm'))}${t('pd.bank')}</div>
        <div class="grid2">${field(t('pd.bank_name'), input('bank_name', P.bank_name))}${field(t('pd.bank_account_name'), input('bank_account_name', P.bank_account_name))}${field('IBAN', input('bank_iban', P.bank_iban, { attrs: 'dir="ltr"' }), { span: true })}</div>
      </div>
      <div class="pd-p"><div class="pd-pbar"><span class="sec-t">${raw(ic('eye', 'sm'))}${t('pd.live')}</span><span class="grow"></span>${seg('pv_kind', [['invoice', 'doctypes.invoice'], ['receipt', 'doctypes.receipt'], ['report', 'pd.k_report']].map(([value, l]) => ({ value, label: t(l) })), 'invoice')}</div>
        <div class="pd-stage" data-stage><div class="pv-load"><span class="spin"></span>${t('pv2.rendering')}</div></div></div>
    </div>
    ${foot(html`<span class="faint xs grow">${t('pd.note')}</span>${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'save', type: 'submit' })}`)}</form>`);
  const form = $('[data-form]', body);
  const patch = () => { const v = readForm(form); const o = { paper: v.paper, voucher_paper: v.voucher_paper, thermal_width: +v.thermal_width, accent: $('[name=accent]', form).value, margins: { top: +v.m_top || 20, bottom: +v.m_bottom || 18, left: +v.m_side || 14, right: +v.m_side || 14 }, logo_position: v.logo_position, qr_position: v.qr_position, header_text: v.header_text, footer_text: v.footer_text, signatures_ar: v.signatures_ar, signatures_en: v.signatures_en, bank_name: v.bank_name, bank_account_name: v.bank_account_name, bank_iban: v.bank_iban };
    for (const k of ['show_logo', 'bilingual', 'show_hijri', 'show_seller_address', 'show_buyer_address', 'show_bank', 'show_terms', 'show_signatures', 'show_stamp']) o[k] = !!v[k]; return o; };
  let seq = 0, timer = null, pdfjs = null, receiptId = null;
  const render = async () => {
    const my = ++seq; const stage = $('[data-stage]', body); const kind = readForm(form).pv_kind || 'invoice';
    try {
      if (kind === 'receipt' && !receiptId) receiptId = (await call('docs.list', { type: 'receipt', filters: { status: 'posted' } }))[0]?.id;
      const args = kind === 'invoice' ? { kind: 'invoice', id: sampleId } : kind === 'receipt' ? { kind: 'receipt', id: receiptId } : { kind: 'report', name: 'vat_return', params: {} };
      if (!args.id && kind !== 'report') { stage.innerHTML = String(emptyState('file', t('pd.no_sample'))); return; }
      const r = await call('print.preview', { ...args, lang: getLang(), print_override: patch() }); if (my !== seq) return;
      if (!pdfjs) { pdfjs = await import('../../vendor/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href; }
      const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0)), isEvalSupported: false }).promise; const page = await doc.getPage(1);
      const v1 = page.getViewport({ scale: 1 }); const sc = Math.min(1.6, (stage.clientWidth - 32) / v1.width); const dpr = window.devicePixelRatio || 1; const vp = page.getViewport({ scale: sc * dpr });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = vp.width / dpr + 'px'; c.className = 'pd-page';
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; if (my !== seq) return;
      stage.replaceChildren(c);
    } catch (e) { if (my === seq) stage.innerHTML = String(emptyState('alert', errMsg(e))); }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(render, 450); };
  wireForm(form, later); form.addEventListener('input', e => { if (e.target.name === 'accent') $('[data-hex]', form).value = e.target.value; later(); }); form.addEventListener('change', later);
  form.onsubmit = e => { e.preventDefault(); saveSettings({ print: patch() }, form); };
  render();
}

// ============================================================ roles & permissions
const MODS = ['dashboard', 'customers', 'quotations', 'invoices', 'receipts', 'work_orders', 'suppliers', 'bills', 'payments', 'products', 'warehouses', 'stock', 'cashboxes', 'expenses', 'journals', 'accounts', 'employees', 'advances', 'payroll', 'reports', 'zatca', 'settings', 'users'];
const ACTS = ['view', 'create', 'edit', 'post', 'cancel', 'print', 'export'];
const modLabel = m => (has('nav.' + m) ? t('nav.' + m) : has('rl.m_' + m) ? t('rl.m_' + m) : m);
async function roles({ body, ctx }) {
  const draw = async () => {
    const list = await call('roles.list');
    body.innerHTML = String(html`<div class="card">${hd(t('rl.title'), 'shield-user', can('users', 'edit') ? btn(t('rl.new'), { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}
      <div class="card-b"><p class="hint">${t('rl.note')}</p></div>
      ${table([{ label: t('common.name'), render: r => html`<b class="b">${r.name}</b>` }, { label: t('rl.base'), render: r => t('roles.' + r.base) },
        { label: t('rl.modules'), n: 1, render: r => html`<span class="mono">${Object.values(r.perms || {}).filter(p => p.view).length}</span>` }, { label: t('rl.users'), n: 1, render: r => html`<span class="mono">${r.users}</span>` }],
      list, { acts: { edit: { fn: r => edit(r), when: () => can('users', 'edit') } }, empty: emptyState('shield-user', t('rl.empty'), t('rl.note')) })}</div>`);
  };
  const edit = r0 => {
    const perms = JSON.parse(JSON.stringify((r0 && r0.perms) || {}));
    const matrix = () => html`<div class="pm"><table><thead><tr><th>${t('rl.module')}</th>${ACTS.map(a => html`<th><button type="button" class="pm-col" data-col="${a}">${t('rl.a_' + a)}</button></th>`)}</tr></thead><tbody>${MODS.map(m => html`<tr><td><button type="button" class="pm-row" data-row="${m}">${modLabel(m)}</button></td>${ACTS.map(a => html`<td>${check(`p_${m}_${a}`, !!(perms[m] && perms[m][a]), '', {})}</td>`)}</tr>`)}</tbody></table></div>`;
    const o = formDrawer({ title: r0 ? r0.name : t('rl.new'), icon: 'shield-user', size: 'lg', submitLabel: t('common.save'),
      body: html`<div class="grid2">${field(t('common.name'), input('name', r0?.name || ''), { req: true })}${field(t('rl.base'), select('base', ['staff', 'accountant'].map(v => ({ value: v, label: t('roles.' + v) })), r0?.base || 'staff'), { hint: t('rl.base_hint') })}</div><div style="height:var(--s3)"></div>${matrix()}${r0 && can('users', 'cancel') ? html`<div style="margin-top:var(--s3)">${btn(t('common.delete'), { kind: 'danger', icon: 'trash', act: 'del', size: 'sm' })}</div>` : ''}`,
      onSubmit: async (v, f) => { const p = {}; for (const m of MODS) { const row = {}; let any = false; for (const a of ACTS) { row[a] = !!$(`[name=p_${m}_${a}]`, f).checked; any = any || row[a]; } if (any) p[m] = row; } await call('roles.save', { id: r0?.id, name: v.name, base: v.base, perms: p }); toast('success', t('common.saved')); await draw(); } });
    const root = o.el;
    root.addEventListener('click', async e => {
      const col = e.target.closest('[data-col]'); const row = e.target.closest('[data-row]');
      if (col) { const bx = $$(`input[name$="_${col.dataset.col}"]`, root); const on = !bx.every(b => b.checked); bx.forEach(b => { b.checked = on; }); }
      if (row) { const bx = $$(`input[name^="p_${row.dataset.row}_"]`, root); const on = !bx.every(b => b.checked); bx.forEach(b => { b.checked = on; }); }
      if (e.target.closest('[data-act=del]') && r0) { if (await confirmDialog({ title: t('confirm.delete_title'), body: t('rl.del_body', { n: r0.users }), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('roles.delete', { id: r0.id }); toast('success', t('common.deleted')); o.close(); await draw(); } catch (err) { toast('error', errMsg(err)); } } }
    });
  };
  await draw();
  body.addEventListener('click', e => { if (e.target.closest('[data-act=new]')) edit(null); });
}

// ============================================================ audit log
const AUD_ACT = { create: 'common.new', update: 'common.edit', post: 'common.post', cancel: 'common.cancel', delete_draft: 'common.delete', reissue: 'common.reissue', login: 'login.submit', logout: 'top.logout', login_failed: 'errors.BAD_LOGIN', status: 'common.status', settings: 'set.title', backup: 'set.backup_now', restore: 'set.restore', export: 'common.export', import: 'im.title' };
const audAct = a => (AUD_ACT[a] ? t(AUD_ACT[a]) : has('aud.' + a) ? t('aud.' + a) : a);
async function audit({ body, ctx }) {
  const [users, first] = await Promise.all([call('users.list').catch(() => []), call('audit.list', { limit: 1 })]);
  const f = { from: '', to: '', user_id: '', action: '', q: '' };
  body.innerHTML = String(html`<div class="card">${hd(t('set.audit'), 'clock', html`<span class="faint xs" data-n></span>`)}
    <div class="toolbar wrap"><div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div><div class="row" data-period>${rangeField('', '')}</div>
      ${select('user_id', users.map(u => ({ value: u.id, label: u.name })), '', { empty: t('common.all') + ' — ' + t('aud.user') })}${select('action', (first.actions || []).map(a => ({ value: a, label: audAct(a) })), '', { empty: t('common.all') + ' — ' + t('aud.action') })}</div>
    <div data-rows></div></div>`);
  let tm = null;
  const load = async () => {
    const rows = (await call('audit.list', { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')), limit: 500 })).rows;
    $('[data-n]', body).textContent = String(rows.length);
    $('[data-rows]', body).innerHTML = String(table([
      { label: t('common.date'), render: r => html`<span class="mono small nw">${dateTimeShort(r.ts, getLang())}</span>` },
      { label: t('aud.user'), render: r => r.user_name || '—' },
      { label: t('aud.action'), render: r => html`<span class="chip plain">${audAct(r.action)}</span>` },
      { label: t('common.doc'), render: r => { const ty = has('doctypes.' + r.entity) ? t('doctypes.' + r.entity) : has('aud.e_' + r.entity) ? t('aud.e_' + r.entity) : r.entity || '—'; return r.entity_id && DOC_ROUTE[r.entity] ? html`<a href="#${DOC_ROUTE[r.entity]}/${r.entity_id}">${ty} <span class="mono">#${r.entity_id}</span></a>` : html`${ty}${r.entity_id ? html` <span class="mono faint">#${r.entity_id}</span>` : ''}`; } },
      { label: t('aud.details'), cls: 'wrap-cell', render: r => { let d = {}; try { d = JSON.parse(r.details || '{}'); } catch (_) { /* */ } const parts = []; if (d.number) parts.push(d.number); if (d.from && d.to) parts.push(`${t('status.' + d.from)} ← ${t('status.' + d.to)}`); if (d.reason) parts.push(d.reason); if (d.file) parts.push(d.file); if (d.name && typeof d.name === 'string') parts.push(d.name); if (d.period) parts.push(d.period); if (d.username) parts.push(d.username); return html`<span class="small muted">${parts.join(' · ') || '—'}</span>`; } },
    ], rows, { empty: emptyState('clock', t('common.no_results')) }));
  };
  body.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; clearTimeout(tm); tm = setTimeout(load, 200); } });
  body.addEventListener('change', e => { if (readPeriod(e.target, f)) return load(); if (e.target.name in f && e.target.name !== 'q') { f[e.target.name] = e.target.value; load(); } });
  await load();
}

// ============================================================ backup & restore
async function backup({ body, ctx, editable }) {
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
    try { const r = await busy($('[data-act=protect]', f), () => call('backup.exportProtected', { password: v.password })); if (r && r.saved) { toast('success', t('bk.exported', { p: r.path })); f.reset(); } } catch (err) { showError(f, err); }
  });
  body.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); const r = e.target.closest('[data-restore]');
    try {
      if (r) return restore({ name: r.dataset.restore });
      if (!a) return;
      if (a.dataset.act === 'now') { await busy(a, () => call('backup.now')); toast('success', t('set.backup_done')); await draw(); }
      if (a.dataset.act === 'folder') await call('backup.openFolder');
      if (a.dataset.act === 'restore-file') await restore({});
    } catch (err) { toast('error', errMsg(err)); }
  });
}

// ============================================================ import wizard
const IM_ENT = [['customers', 'customer'], ['suppliers', 'truck'], ['products', 'product'], ['accounts', 'tree'], ['opening', 'book']];
async function importer({ body, ctx }) {
  const st = { step: 1, entity: 'customers', file: null, rows: [], mapping: {}, prev: null, skip: true };
  const steps = ['im.s1', 'im.s2', 'im.s3', 'im.s4'];
  const fieldLabel = k => (has('im.f_' + k) ? t('im.f_' + k) : has('fields.' + k) ? t('fields.' + k) : k);
  const draw = () => {
    const headers = (st.rows[0] || []).map(String);
    const fields = st.prev ? st.prev.fields : null;
    body.innerHTML = String(html`<div class="card">${hd(t('im.title'), 'upload')}
      <div class="card-b">
        <ol class="im-steps">${steps.map((s, i) => html`<li class="${i + 1 < st.step ? 'done' : i + 1 === st.step ? 'cur' : ''}"><span class="n">${i + 1 < st.step ? raw(ic('check', 'sm')) : i + 1}</span>${t(s)}</li>`)}</ol>
        ${st.step === 1 ? html`<div class="im-ents">${IM_ENT.map(([k, i]) => html`<button type="button" class="im-ent ${st.entity === k ? 'on' : ''}" data-ent="${k}"><span class="ri">${raw(ic(i))}</span><b>${t('im.e_' + k)}</b><small>${t('im.ed_' + k)}</small></button>`)}</div>
          <div class="row" style="margin-top:var(--s4);gap:var(--s3)">${btn(t('im.pick'), { kind: 'primary', icon: 'upload', act: 'pick' })}<span class="hint">${t('im.pick_hint')}</span></div>` : ''}
        ${st.step === 2 ? html`<div class="row" style="gap:var(--s2);margin-bottom:var(--s3)"><span class="chip plain">${raw(ic('file', 'sm'))}${st.file}</span><span class="faint xs">${t('im.rows', { n: Math.max(0, st.rows.length - 1) })}</span></div>
          <div class="tbl-wrap"><table class="t"><thead><tr><th>${t('im.field')}</th><th>${t('im.column')}</th><th>${t('im.sample')}</th></tr></thead><tbody>${Object.entries(fields || {}).map(([k, [ty, req]]) => { const ci = st.mapping[k]; return html`<tr><td><b>${fieldLabel(k)}</b>${req ? html` <span class="req">*</span>` : ''}<div class="faint xs">${t('im.t_' + ty)}</div></td><td style="width:280px">${select('map_' + k, headers.map((h, i) => ({ value: i, label: h || `#${i + 1}` })), ci ?? '', { empty: t('im.skip_col') })}</td><td class="muted-cell">${ci !== undefined && ci !== '' && st.rows[1] ? String(st.rows[1][ci] ?? '') : '—'}</td></tr>`; })}</tbody></table></div>` : ''}
        ${st.step >= 3 && st.prev ? html`<div class="rv-sum" style="padding:0 0 var(--s3);border:0"><div><span>${t('im.total')}</span><b class="mono">${st.prev.total ?? st.prev.results.length}</b></div><div><span>${t('im.valid')}</span><b class="mono pos">${st.prev.ok}</b></div><div class="${st.prev.errors ? 'hl' : ''}"><span>${t('im.invalid')}</span><b class="mono">${st.prev.errors}</b></div></div>
          ${table([{ label: t('im.row'), render: r => html`<span class="mono faint">${r.row || '—'}</span>`, w: '70px' }, { label: t('common.status'), render: r => (r.ok ? html`<span class="check-ok">${raw(ic('check-circle', 'sm'))}</span>` : html`<span class="check-bad">${raw(ic('alert', 'sm'))}</span>`), w: '60px' },
            { label: t('im.data'), cls: 'wrap-cell', render: r => (r.ok ? html`<span class="small">${Object.entries(r.data || {}).filter(([, v]) => v !== null && v !== '' && v !== undefined).slice(0, 4).map(([k, v]) => `${fieldLabel(k)}: ${typeof v === 'number' && /price|cost|debit|credit|limit/.test(k) ? fmtMoney(v) : v}`).join(' · ')}</span>` : html`<span class="small neg">${errMsg(r.error)}</span>`) }],
          [...st.prev.results.filter(r => !r.ok), ...st.prev.results.filter(r => r.ok)].slice(0, 200))}
          ${st.step === 3 && st.prev.errors ? html`<div style="margin-top:var(--s3)">${toggle('skip', st.skip, t('im.skip_invalid'), { disabled: st.entity === 'opening' })}</div>` : ''}
          ${st.step === 4 ? html`<div class="notice success" style="margin-top:var(--s3)">${raw(ic('check-circle', 'sm'))}<b>${t('im.done', { n: st.prev.ok })}</b></div>` : ''}` : ''}
      </div>
      ${foot(html`${st.step > 1 && st.step < 4 ? btn(t('common.back'), { kind: 'ghost', act: 'back' }) : ''}<span class="grow"></span>${st.step === 2 ? btn(t('im.validate'), { kind: 'primary', icon: 'check-circle', act: 'validate' }) : ''}${st.step === 3 ? btn(t('im.commit'), { kind: 'primary', icon: 'save', act: 'commit', disabled: !st.prev.ok || (st.prev.errors && (!st.skip || st.entity === 'opening')) }) : ''}${st.step === 4 ? btn(t('im.again'), { act: 'again' }) : ''}`)}</div>`);
  };
  const args = () => ({ entity: st.entity, rows: st.rows, mapping: Object.fromEntries(Object.entries(st.mapping).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, +v])), skip_invalid: st.skip });
  draw();
  body.addEventListener('change', e => { const n = e.target.name || ''; if (n.startsWith('map_')) { st.mapping[n.slice(4)] = e.target.value; draw(); } if (n === 'skip') { st.skip = e.target.checked; draw(); } });
  body.addEventListener('click', async e => {
    const en = e.target.closest('[data-ent]'); if (en) { st.entity = en.dataset.ent; return draw(); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    try {
      if (a.dataset.act === 'pick') { const r = await busy(a, () => call('import.pick', { entity: st.entity })); if (!r) return; Object.assign(st, { file: r.file, rows: r.rows, mapping: Object.fromEntries(Object.entries(r.mapping || {}).map(([k, v]) => [k, String(v)])) }); st.prev = await call('import.preview', args()); st.step = 2; }
      else if (a.dataset.act === 'validate') { st.prev = await busy(a, () => call('import.preview', args())); st.step = 3; }
      else if (a.dataset.act === 'commit') { const r = await busy(a, () => call('import.commit', args())); st.prev = r; st.step = r.committed ? 4 : 3; toast(r.committed ? 'success' : 'error', r.committed ? t('im.done', { n: r.ok }) : t('im.not_committed')); }
      else if (a.dataset.act === 'back') st.step = Math.max(1, st.step - 1);
      else if (a.dataset.act === 'again') Object.assign(st, { step: 1, file: null, rows: [], mapping: {}, prev: null });
      draw();
    } catch (err) { toast('error', errMsg(err)); }
  });
}

/** About: brand lockup, product, version, company, data folder. */
async function about({ body }) {
  const I = S.info || {}; const c = (S.settings || {}).company || {};
  const row = (k, v, ltr) => html`<div class="ab-r"><span class="faint">${k}</span><b ${ltr ? raw('dir="ltr" class="mono"') : ''}>${v || '—'}</b></div>`;
  body.innerHTML = String(html`<div class="card">${hd(t('set.about'), 'info')}
    <div class="card-b about">${brandLockup(false, 'ab-lockup')}
      <div class="ab-rows">${row(t('about.app'), 'AdShop')}${row(t('app.version'), I.version, true)}${row(t('about.company'), getLang() === 'en' ? c.name_en || c.name_ar : c.name_ar)}${row(t('set.vat_no'), c.vat_no, true)}${row(t('about.platform'), I.platform, true)}${row(t('set.data_folder'), I.dataDir, true)}${row(t('about.encrypted'), I.encrypted ? t('common.yes') : t('common.no'))}</div>
      <p class="hint">${t('about.note')}</p></div></div>`);
}
/** Shared manager for a category tree (expense categories, item categories): indented list, parent picker, activate/deactivate. */
function treeManager({ body, ctx, sec, icon, list, save, toggle, canEdit, newLabel, hint }) {
  const draw = async () => {
    const rows = await list(); const L = getLang();
    body.innerHTML = String(html`<div class="card">${hd(t('set.' + sec), icon, canEdit ? btn(newLabel, { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}${hint ? html`<div class="card-b"><p class="hint">${hint}</p></div>` : ''}
      ${rows.length ? table([{ label: t('ex.name_ar'), render: r => html`<span class="tree-n" style="--d:${r.depth || 0}" title="${L === 'en' ? r.path_en : r.path_ar}">${r.depth ? raw(ic('chev-left', 'sm')) : ''}<b class="b">${r.name_ar}</b></span>` },
        { label: t('ex.name_en'), render: r => html`<span dir="ltr">${r.name_en}</span>` },
        { label: t('common.status'), render: r => (r.active ? chip('posted', t('common.active')) : chip('cancelled', t('common.inactive'))) },
        { label: '', render: r => (canEdit ? html`<div class="row" style="justify-content:flex-end">${btn(t('tree.add_child'), { kind: 'ghost', size: 'sm', icon: 'plus', attrs: `data-child="${r.id}"${r.active && (r.depth || 0) < 3 ? '' : ' disabled'}` })}${btn(t('common.edit'), { kind: 'ghost', size: 'sm', icon: 'pen', attrs: `data-edit="${r.id}"` })}${btn(r.active ? t('common.deactivate') : t('common.activate'), { kind: 'ghost', size: 'sm', attrs: `data-tog="${r.id}"` })}</div>` : '') }], rows)
        : emptyState(icon, t('tree.empty'))}</div>`);
    const edit = (c0, parent) => {
      const opts = rows.filter(r => r.active && (!c0 || (r.id !== c0.id && !(L === 'en' ? r.path_en : r.path_ar).startsWith((L === 'en' ? c0.path_en : c0.path_ar) + ' › '))) && (r.depth || 0) < 3).map(r => ({ value: r.id, label: L === 'en' ? r.path_en : r.path_ar }));
      formDrawer({ title: c0 ? t('common.edit') : newLabel, icon, body: html`${field(t('ex.name_ar'), input('name_ar', c0?.name_ar), { req: true })}${field(t('ex.name_en'), input('name_en', c0?.name_en, { attrs: 'dir="ltr"' }))}${field(t('tree.parent'), select('parent_id', opts, c0 ? c0.parent_id || '' : parent || '', { empty: t('tree.root') }))}`,
        onSubmit: async v => { await save({ ...v, parent_id: v.parent_id ? Number(v.parent_id) : null, id: c0?.id }); toast('success', t('common.saved')); draw(); } });
    };
    body.onclick = async e => {
      if (e.target.closest('[data-act=new]')) return edit(null);
      const ch = e.target.closest('[data-child]'); if (ch) return edit(null, Number(ch.dataset.child));
      const ed1 = e.target.closest('[data-edit]'); if (ed1) return edit(rows.find(x => x.id === +ed1.dataset.edit));
      const tg = e.target.closest('[data-tog]'); if (tg) { const x = rows.find(y => y.id === +tg.dataset.tog); try { await toggle(x.id, !x.active); draw(); } catch (err) { toast('error', errMsg(err)); } }
    };
  };
  return draw();
}
async function categories({ body, ctx }) {
  return treeManager({ body, ctx, sec: 'categories', icon: 'tag', canEdit: can('expenses', 'create'), newLabel: t('ex.new_category'), hint: t('tree.exp_hint'),
    list: () => call('categories.list', { all: true }), save: x => call('categories.save', x), toggle: (id, active) => call('categories.setActive', { id, active }) });
}
async function item_categories({ body, ctx }) {
  return treeManager({ body, ctx, sec: 'item_categories', icon: 'folder', canEdit: can('products', 'create'), newLabel: t('tree.new_item_cat'),
    list: () => call('pcat.listAll'), save: x => call('pcat.save', x), toggle: (id, active) => call('pcat.setActive', { id, active }) });
}
/** Units master: built-ins (renamable, symbols) + the shop's own units; deactivated units disappear from pickers only. */
async function units({ body }) {
  const editable = can('settings', 'edit');
  const draw = async () => {
    const rows = await call('units.list', { all: true }); await loadUnits();
    body.innerHTML = String(html`<div class="card">${hd(t('set.units'), 'scale', editable ? btn(t('unt.new'), { kind: 'primary', icon: 'plus', act: 'new', size: 'sm' }) : '')}<div class="card-b"><p class="hint">${t('unt.hint')}</p></div>
      ${table([{ label: t('ex.name_ar'), render: r => html`<b class="b">${r.name_ar}</b>` }, { label: t('ex.name_en'), render: r => html`<span dir="ltr">${r.name_en}</span>` },
        { label: t('unt.symbol'), render: r => html`<span class="mono">${r.sym_ar || '—'}</span> · <span class="mono" dir="ltr">${r.sym_en || '—'}</span>` },
        { label: t('common.type'), render: r => chip(r.system ? 'draft' : 'sent', r.system ? t('unt.builtin') : t('unt.custom')) },
        { label: t('unt.used'), n: 1, render: r => html`<span class="mono">${r.used || 0}</span>` },
        { label: t('common.status'), render: r => (r.active ? chip('posted', t('common.active')) : chip('cancelled', t('common.inactive'))) },
        { label: '', render: r => (editable ? html`<div class="row" style="justify-content:flex-end">${btn(t('common.edit'), { kind: 'ghost', size: 'sm', icon: 'pen', attrs: `data-edit="${r.id}"` })}${r.code === 'piece' ? '' : btn(r.active ? t('common.deactivate') : t('common.activate'), { kind: 'ghost', size: 'sm', attrs: `data-tog="${r.id}"` })}</div>` : '') }], rows)}</div>`);
    const edit = u => formDrawer({ title: u ? t('common.edit') : t('unt.new'), icon: 'scale', body: html`<div class="grid2">${field(t('ex.name_ar'), input('name_ar', u?.name_ar), { req: true })}${field(t('ex.name_en'), input('name_en', u?.name_en, { attrs: 'dir="ltr"' }))}
      ${field(t('unt.sym_ar'), input('sym_ar', u?.sym_ar), { hint: t('unt.sym_hint') })}${field(t('unt.sym_en'), input('sym_en', u?.sym_en, { attrs: 'dir="ltr"' }))}</div>`,
      onSubmit: async v => { await call('units.save', { ...v, id: u?.id }); toast('success', t('common.saved')); draw(); } });
    body.onclick = async e => {
      if (e.target.closest('[data-act=new]')) return edit(null);
      const ed1 = e.target.closest('[data-edit]'); if (ed1) return edit(rows.find(x => x.id === +ed1.dataset.edit));
      const tg = e.target.closest('[data-tog]'); if (tg) { const x = rows.find(y => y.id === +tg.dataset.tog); try { await call('units.setActive', { id: x.id, active: !x.active }); draw(); } catch (err) { toast('error', errMsg(err)); } }
    };
  };
  return draw();
}
export const EXT = { zatca, printing, roles, audit, backup, import: importer, about, categories, item_categories, units };
