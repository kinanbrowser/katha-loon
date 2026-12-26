import { html, raw, $, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, seg, check, table, emptyState, money, dateCell, toast, sumbar } from '../lib/ui.js';
import { fmtMoney, todayISO, monthStart, addDays } from '../lib/fmt.js';
import { pageHead, formDrawer, printDialog, periodBar, readPeriod } from './common.js';
import { statementTable } from './report1.js';
import { nf } from '../lib/numflow.js';

export function boxDrawer(b, onSaved) {
  b = b || { kind: 'cash' };
  const o = formDrawer({ title: b.id ? t('common.edit') + ' — ' + b.name : t('cb.new_box'), icon: 'vault', body: html`
    ${field(t('common.name'), input('name', b.name), { req: true })}
    ${field(t('cb.kind'), seg('kind', [{ value: 'cash', label: t('cb.k_cash') }, { value: 'bank', label: t('cb.k_bank') }], b.kind, { lg: true }))}
    <div class="grid2">${field(t('cb.bank_name'), input('bank_name', b.bank_name))}${field(t('cb.iban'), input('iban', b.iban, { attrs: 'dir="ltr"' }))}</div>
    ${check('is_default', !!b.is_default, t('cb.make_default'))}`,
    onSubmit: async v => { const id = await call('boxes.save', { ...v, id: b.id }); if (v.is_default) { S.settings = await call('settings.get').catch(() => S.settings); } toast('success', t('common.saved')); onSaved(id); } });
  return o;
}

export async function render(host, ctx) {
  const boxes = await call('boxes.list', { all: true });
  let sel = +(ctx.query.box || (boxes.find(b => b.is_default) || boxes[0] || {}).id); let tab = 'movements';
  const per = { from: monthStart(addDays(todayISO(), -60)), to: todayISO() };
  const total = boxes.filter(b => b.active).reduce((s, b) => s + b.balance, 0);
  host.innerHTML = String(html`${pageHead({ title: t('cb.title'), actions: html`${can('cashboxes', 'create') ? html`${btn(t('cb.opening'), { icon: 'book', act: 'opening' })}${btn(t('cb.new_box'), { icon: 'plus', act: 'new' })}${btn(t('cb.transfer'), { kind: 'primary', icon: 'swap', act: 'transfer' })}` : ''}` })}
  <div class="boxes">${boxes.map(b => html`<div class="card boxc ${b.id === sel ? 'on' : ''}" data-box="${b.id}" tabindex="0"><div class="row between"><span class="row" style="min-width:0"><span class="bx-ico">${raw(ic(b.kind === 'bank' ? 'building' : 'vault', 'sm'))}</span><b class="ellipsis">${b.name}</b></span>${b.is_default ? html`<span class="chip accent">${t('cb.default')}</span>` : ''}${b.active ? '' : chip('cancelled', t('common.inactive'))}</div>
    <div class="v mono">${raw(nf(b.balance, 'cb.' + b.id))} <span class="cur">${t('app.currency')}</span></div><div class="row between xs faint"><span>${t(b.kind === 'bank' ? 'cb.k_bank' : 'cb.k_cash')}${b.iban ? html` · <span class="mono">${b.iban}</span>` : ''}</span>${can('cashboxes', 'create') ? html`<button class="btn btn-ghost btn-sm" data-edit="${b.id}">${raw(ic('pen', 'sm'))}<span>${t('common.edit')}</span></button>` : ''}</div></div>`)}
    <div class="card boxc" style="cursor:default;background:var(--accent-soft);border-color:transparent"><b>${t('cb.total_cash')}</b><div class="v mono" style="color:var(--accent-text)">${raw(nf(total, 'cb.total'))} <span class="cur">${t('app.currency')}</span></div><span class="xs faint">${boxes.filter(b => b.active).length} ${t('cb.boxes')}</span></div></div>
  <div class="card"><div class="tabs">${['movements', 'transfers', 'openings'].map(k => html`<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t(k === 'movements' ? 'cb.movements' : k === 'transfers' ? 'cb.transfer' : 'cb.opening')}</button>`)}</div><div data-body></div></div>`);
  const body = $('[data-body]', host);
  const draw = async () => {
    try {
      if (tab === 'movements') {
        body.innerHTML = String(html`<div class="toolbar">${periodBar(per.from, per.to)}<span class="grow"></span>${can('reports', 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print', size: 'sm' }) : ''}</div><div data-st></div>`);
        const r = await call('reports.run', { name: 'box_movements', params: { box_id: sel, ...per } });
        $('[data-st]', body).innerHTML = String(statementTable(r, { a: 'debit', b: 'credit', al: t('rep.in'), bl: t('rep.out'), closing: t('common.closing_balance') }));
      } else {
        const type = tab === 'transfers' ? 'transfer' : 'opening';
        const rows = await call('docs.list', { type, filters: {} });
        body.innerHTML = String(table(type === 'transfer' ? [
          { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('cb.from_box'), render: r => r.from_name }, { label: t('cb.to_box'), render: r => r.to_name }, { label: t('common.memo'), cls: 'wrap-cell muted-cell', render: r => r.memo || '—' }, { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }]
          : [{ label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` }, { label: t('common.date'), render: r => dateCell(r.date) }, { label: t('cb.target'), render: r => html`${t('cb.t_' + r.target)} — <b>${r.target_name}</b>` }, { label: t('common.memo'), cls: 'wrap-cell muted-cell', render: r => r.memo || '—' }, { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` }, { label: t('common.status'), render: r => chip(r.status) }],
          rows, { rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-href="/${type === 'transfer' ? 'transfers' : 'openings'}/${r.id}"`, empty: emptyState('swap') }));
      }
    } catch (e) { body.innerHTML = String(emptyState('alert', errMsg(e))); }
  };
  host.addEventListener('change', e => { if (readPeriod(e.target, per)) draw(); });
  host.addEventListener('click', e => {
    const ed = e.target.closest('[data-edit]'); if (ed) { e.stopPropagation(); return boxDrawer(boxes.find(b => b.id === +ed.dataset.edit), () => ctx.go('/cashboxes?box=' + ed.dataset.edit)); }
    const bx = e.target.closest('[data-box]'); if (bx) { sel = +bx.dataset.box; $$('[data-box]', host).forEach(x => x.classList.toggle('on', x === bx)); tab = 'movements'; $$('[data-tab]', host).forEach(x => x.classList.toggle('on', x.dataset.tab === tab)); return draw(); }
    const tb = e.target.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; $$('[data-tab]', host).forEach(x => x.classList.toggle('on', x === tb)); return draw(); }
    const h = e.target.closest('[data-href]'); if (h) return ctx.go(h.dataset.href);
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'new') boxDrawer(null, id => ctx.go('/cashboxes?box=' + id));
    if (a.dataset.act === 'transfer') ctx.go('/transfers/new');
    if (a.dataset.act === 'opening') ctx.go(`/openings/new?target=box&target_id=${sel}`);
    if (a.dataset.act === 'print') printDialog('box_movements', { params: { box_id: sel, ...per } });
  });
  await draw();
  return { onPrint: () => printDialog('box_movements', { params: { box_id: sel, ...per } }), onNew: () => can('cashboxes', 'create') && ctx.go('/transfers/new') };
}
