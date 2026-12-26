// Fiscal years & periods: create a year (12 monthly periods), lock / unlock a period, close a year.
import { html, raw, $ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, toneChip, field, input, dateInput, toast, confirmDialog, emptyState, dateCell } from '../lib/ui.js';
import { pageHead, formDrawer } from './common.js';

export async function render(host, ctx) {
  const admin = can('settings', 'edit');
  host.innerHTML = String(html`${pageHead({ title: t('nav.fiscal'), actions: admin ? btn(t('fy.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : '' })}<div data-y class="col" style="gap:var(--s4)"></div>`);
  const load = async () => {
    const ys = await call('fiscal.list', {});
    $('[data-y]', host).innerHTML = String(ys.length ? html`${ys.map(y => html`<div class="card"><div class="card-h"><h3>${raw(ic('calendar-lock', 'sm'))}${t('fy.year')} ${y.name} <span class="faint xs mono">${y.start_date} → ${y.end_date}</span></h3><div class="row">${y.status === 'closed' ? chip('posted', t('fy.closed')) : chip('new', t('fy.open'))}${admin && y.status === 'open' ? btn(t('fy.close'), { icon: 'lock', act: 'close', size: 'sm', attrs: `data-y="${y.id}"` }) : ''}</div></div>
      <div class="tbl-wrap"><table class="t"><thead><tr><th>${t('fy.period')}</th><th>${t('common.from')}</th><th>${t('common.to')}</th><th class="n">${t('fy.entries')}</th><th>${t('common.status')}</th><th></th></tr></thead><tbody>
      ${y.periods.map(p => html`<tr><td class="b">${p.name}</td><td>${dateCell(p.start_date)}</td><td>${dateCell(p.end_date)}</td><td class="n mono">${p.entries}</td><td>${p.locked ? toneChip('danger', html`${raw(ic('lock', 'sm'))}${t('fy.locked')}`) : toneChip('success', t('fy.unlocked'))}</td>
        <td class="act">${admin && y.status === 'open' ? html`<button class="btn btn-sm ${p.locked ? 'btn-ghost' : 'btn-secondary'}" data-lock="${p.id}" data-v="${p.locked ? 0 : 1}">${raw(ic(p.locked ? 'undo' : 'lock', 'sm'))}<span>${t(p.locked ? 'fy.unlock' : 'fy.lock')}</span></button>` : ''}</td></tr>`)}</tbody></table></div></div>`)}` : emptyState('calendar-lock', t('fy.none'), t('fy.none_hint')));
  };
  host.addEventListener('click', async e => {
    const l = e.target.closest('[data-lock]'); if (l) { try { await call('fiscal.lock', { id: +l.dataset.lock, locked: l.dataset.v === '1' }); toast('success', t('common.saved')); load(); } catch (err) { toast('error', errMsg(err)); } return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'new') { const y = new Date().getFullYear() + 1; formDrawer({ title: t('fy.new'), icon: 'calendar-lock', body: html`${field(t('common.name'), input('name', String(y)))}<div class="grid2">${field(t('common.from'), dateInput('start_date', `${y}-01-01`), { req: true })}${field(t('common.to'), dateInput('end_date', `${y}-12-31`), { req: true })}</div>`, onSubmit: async v => { await call('fiscal.createYear', v); toast('success', t('common.saved')); load(); } }); }
    if (a.dataset.act === 'close' && await confirmDialog({ title: t('fy.close'), body: t('fy.close_body'), tone: 'danger', icon: 'lock', ok: t('fy.close') })) { try { await call('fiscal.closeYear', { id: +a.dataset.y }); toast('success', t('fy.closed')); load(); } catch (err) { toast('error', errMsg(err)); } }
  });
  await load();
  return {};
}
