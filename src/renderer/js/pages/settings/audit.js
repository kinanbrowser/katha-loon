// Audit log viewer with filters.
import { html, raw, $ } from '../../lib/dom.js';
import { ic } from '../../lib/icons.js';
import { t, getLang, has } from '../../lib/i18n.js';
import { call } from '../../lib/api.js';
import { select, table, emptyState } from '../../lib/ui.js';
import { rangeField } from '../../lib/kit.js';
import { dateTimeShort } from '../../lib/fmt.js';
import { readPeriod } from '../common.js';
import { DOC_ROUTE } from '../../nav.js';
import { hd } from './ui.js';

const AUD_ACT = { create: 'common.new', update: 'common.edit', post: 'common.post', cancel: 'common.cancel', delete_draft: 'common.delete', reissue: 'common.reissue', login: 'login.submit', logout: 'top.logout', login_failed: 'errors.BAD_LOGIN', status: 'common.status', settings: 'set.title', backup: 'set.backup_now', restore: 'set.restore', export: 'common.export', import: 'im.title' };
const audAct = a => (AUD_ACT[a] ? t(AUD_ACT[a]) : has('aud.' + a) ? t('aud.' + a) : a);

export async function audit({ body, ctx }) {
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
