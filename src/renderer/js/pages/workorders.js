// Work orders: kanban board (drag & drop between and within lanes, keyboard accessible, manual order persisted) and list view.
// Shared sorting (manual / name / date / due / progress / priority, asc-desc), filters, progress bar + checklist, overdue highlight.
import { html, raw, el, $, $$, debounce, initials } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, prefs } from '../lib/state.js';
import { btn, chip, toneChip, select, skeletonRows, emptyState, money, dateCell, toast, sumbar, overlay, check } from '../lib/ui.js';
import { fmtMoney, todayISO, greg } from '../lib/fmt.js';
import { sortable } from '../lib/dnd.js';
import { comboValue } from '../lib/kit.js';
import { pageHead, periodBar, readPeriod, printDialog } from './common.js';

const LANES = ['new', 'design', 'printing', 'installation', 'delivered'];
const LANE_COLOR = { new: 'var(--info)', design: 'var(--accent)', printing: 'var(--warning)', installation: 'var(--text-3)', delivered: 'var(--success)' };
const PRIO = { low: 0, normal: 1, high: 2, urgent: 3 };
const SORTS = ['manual', 'name', 'date', 'due', 'progress', 'priority'];
const progress = w => (w.tasks_total ? Math.round(w.tasks_done * 100 / w.tasks_total) : w.status === 'delivered' ? 100 : Math.round(LANES.indexOf(w.status) * 100 / 4));
const isLate = (w, today) => !!w.due_date && w.due_date < today && !['delivered', 'cancelled'].includes(w.status);

export function sortRows(rows, key, dir) {
  const k = { manual: w => w.board_pos || 0, name: w => (w.title || w.customer_name || '').toLowerCase(), date: w => w.date + String(w.id).padStart(8, '0'), due: w => w.due_date || '9999', progress, priority: w => -PRIO[w.priority || 'normal'] }[key] || (w => w.id);
  const s = [...rows].sort((a, b) => { const x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : a.id - b.id); });
  return dir === 'desc' ? s.reverse() : s;
}

const wbtn = (k, icn, lbl, id) => `<button type="button" class="btn btn-icon btn-ghost btn-sm" data-wact="${k}" data-wid="${id}" data-tip="${t(lbl)}" aria-label="${t(lbl)}">${ic(icn, 'sm')}</button>`;
const wact = r => `<div class="ract">${wbtn('open', 'eye', 'common.open', r.id)}${can('work_orders', 'print') ? wbtn('print', 'printer', 'common.print', r.id) : ''}</div>`;
export async function render(host, ctx) {
  const f = { q: '', status: ctx.query.status || '', employee_id: '', priority: '', late: false, from: '', to: '' };
  let view = ctx.query.status ? 'list' : prefs.get('wo.view', 'board');
  let sort = prefs.get('wo.sort', 'manual'), dir = prefs.get('wo.dir', 'asc');
  const emps = await call('employees.list', {}).catch(() => []);
  const today = todayISO(); let rows = []; let sorters = [];
  host.innerHTML = String(html`${pageHead({ title: t('wo.title'), actions: html`<div class="seg" data-view role="radiogroup"><button type="button" data-v="board" class="${view === 'board' ? 'on' : ''}">${raw(ic('board', 'sm'))}${t('wo.board')}</button><button type="button" data-v="list" class="${view === 'list' ? 'on' : ''}">${raw(ic('list', 'sm'))}${t('wo.list')}</button></div>${can('work_orders', 'create') ? btn(t('wo.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : ''}` })}
  <div class="card" style="margin-bottom:var(--s4)"><div class="toolbar wrap" style="border-bottom:0">
    <div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…"></div>
    <span data-stf>${view === 'list' ? select('status', [...LANES, 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), f.status, { empty: t('common.all') + ' — ' + t('common.status') }) : ''}</span>
    ${select('employee_id', emps.map(e => ({ value: e.id, label: e.name })), '', { empty: t('common.all') + ' — ' + t('common.employee') })}
    ${select('priority', Object.keys(PRIO).map(p => ({ value: p, label: t('priority.' + p) })), '', { empty: t('common.all') + ' — ' + t('priority.label') })}
    ${periodBar('', '')}${check('late', false, t('wo.overdue_only'))}<span class="grow"></span>
    <div class="row" style="gap:var(--s15)"><span class="faint xs">${t('wo.sort_by')}</span>${select('sort', SORTS.map(s => ({ value: s, label: t('wo.sort_' + s) })), sort, {})}<button type="button" class="btn btn-icon btn-sm" data-act="dir" title="${t(dir === 'asc' ? 'wo.asc' : 'wo.desc')}">${raw(ic(dir === 'asc' ? 'arrow-up' : 'arrow-down', 'sm'))}</button></div>
  </div></div><div data-body>${skeletonRows(8, 6)}</div>`);
  const bodyEl = $('[data-body]', host);

  const card = w => { const p = progress(w); const late = isLate(w, today);
    return html`<div class="wc2 ${late ? 'late' : ''}" data-id="${w.id}" tabindex="0" aria-label="${w.number} ${w.title || ''}">
      <div class="r1">${can('work_orders', 'edit') ? html`<button type="button" class="grip" aria-label="${t('wo.drag')}" title="${t('wo.drag')}">${raw(ic('grip', 'sm'))}</button>` : ''}<i class="prio prio-${w.priority || 'normal'}" title="${t('priority.' + (w.priority || 'normal'))}"></i><span class="mono">${w.number}</span><span class="grow"></span>${w.employee_name ? html`<span class="avatar" style="width:22px;height:22px;font-size:var(--fs-2xs)" title="${w.employee_name}">${initials(w.employee_name)}</span>` : ''}</div>
      <div class="ttl">${w.title || w.customer_name}</div><div class="cust ellipsis">${w.customer_name}</div>
      <div class="row" style="gap:var(--s2)"><div class="pbar ${p === 100 ? 'ok' : ''}" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100" title="${t('wo.progress')} ${p}%"><i style="width:${raw(String(p))}%"></i></div>
        ${w.tasks_total ? html`<button type="button" class="chip neutral" data-tasks="${w.id}" title="${t('wo.checklist')}">${raw(ic('check-circle', 'sm'))}<span class="mono">${w.tasks_done}/${w.tasks_total}</span></button>` : html`<span class="mono xs faint">${p}%</span>`}</div>
      <div class="r3"><span class="${late ? 'late-chip' : ''}" title="${late ? t('wo.overdue') : t('common.due_date')}">${raw(ic(late ? 'alert' : 'calendar', 'sm'))} <span class="mono">${greg(w.due_date)}</span></span><span class="mono" style="color:var(--text);font-weight:600">${fmtMoney(w.total)}</span></div></div>`; };

  const drawBoard = () => {
    bodyEl.innerHTML = String(html`<div class="board2">${LANES.map(l => { const items = sortRows(rows.filter(r => r.status === l), sort, dir); const shown = l === 'delivered' ? items.slice(0, 30) : items;
      return html`<div class="card lane" data-lane="${l}"><div class="lane-h card-h"><i class="dotc" style="background:${raw(LANE_COLOR[l])}"></i><b>${t('status.' + l)}</b><span class="badge-n mono">${items.length}</span><span class="sum mono">${fmtMoney(items.reduce((a, r) => a + r.total, 0))}</span></div>
        <div class="lane-b" data-lb="${l}" aria-label="${t('status.' + l)}">${shown.map(card)}${!items.length ? html`<div class="lane-empty faint xs">${t('wo.lane_empty')}</div>` : ''}</div></div>`; })}</div>`);
    if (!can('work_orders', 'edit')) return;
    sorters.forEach(s => s && s.destroy && s.destroy());
    sorters = [sortable($$('[data-lb]', bodyEl), { item: '.wc2', group: 'wo', label: n => n.getAttribute('aria-label'),
      messages: { grab: n => t('wo.dnd_grab', { x: n }), moved: (n, i) => t('wo.dnd_moved', { x: n, i }), drop: n => t('wo.dnd_drop', { x: n }), cancel: n => t('wo.dnd_cancel', { x: n }) },
      onDrop: async ({ el: node, to }) => {
        const id = +node.dataset.id; const status = to.dataset.lb; const order = $$('.wc2', to).map(n => +n.dataset.id);
        const w = rows.find(r => r.id === id); const from = w.status;
        try {
          await call('wo.move', { id, status, order });
          w.status = status; order.forEach((oid, i) => { const r = rows.find(x => x.id === oid); if (r) r.board_pos = (i + 1) * 1000; });
          if (sort !== 'manual') { sort = 'manual'; dir = 'asc'; prefs.set('wo.sort', sort); prefs.set('wo.dir', dir); comboValue(host, 'sort', 'manual', t('wo.sort_manual')); toast('info', t('wo.sort_manual_on')); }
          if (from !== status) { toast('success', t('wo.moved_to', { x: t('status.' + status) })); ctx.refreshBadges(); }
          drawBoard();
        } catch (e) { toast('error', errMsg(e)); load(); }
      } })];
  };
  const th = (key, label, n) => html`<th class="${n ? 'n' : ''}"><button type="button" class="sortb ${sort === key ? 'on' : ''} ${sort === key && dir === 'desc' ? 'desc' : ''}" data-sort="${key}">${label}${raw(ic('arrow-up', 'sm'))}</button></th>`;
  const drawList = () => {
    const list = sortRows(rows, sort, dir);
    const tot = list.filter(r => r.status !== 'cancelled').reduce((a, r) => ({ total: a.total + r.total, paid: a.paid + r.paid }), { total: 0, paid: 0 });
    bodyEl.innerHTML = String(html`<div class="card"><div class="tbl-wrap"><table class="t"><thead><tr>${th('date', t('common.number'))}${th('name', t('wo.job'))}${th('priority', t('priority.label'))}${th('due', t('common.due_date'))}${th('progress', t('wo.progress'))}<th class="n">${t('common.total')}</th><th class="n">${t('common.remaining')}</th><th>${t('common.status')}</th><th class="ract-c"></th></tr></thead>
      <tbody>${list.length ? list.map(r => { const p = progress(r); return html`<tr class="click ${isLate(r, today) ? 'late' : ''} ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-id="${r.id}" tabindex="0">
        <td><span class="mono">${r.number}</span><div class="faint xs">${greg(r.date)}</div></td><td><b class="b">${r.title || r.customer_name}</b><div class="faint xs ellipsis" style="max-width:280px">${r.customer_name}${r.employee_name ? ` · ${r.employee_name}` : ''}</div></td><td><span class="row" style="gap:var(--s15)"><i class="prio prio-${r.priority || 'normal'}"></i>${t('priority.' + (r.priority || 'normal'))}</span></td>
        <td>${r.due_date ? html`<span class="mono ${isLate(r, today) ? 'late-chip' : ''}">${greg(r.due_date)}</span>` : '—'}</td>
        <td style="min-width:120px"><div class="row" style="gap:var(--s2)"><div class="pbar ${p === 100 ? 'ok' : ''}"><i style="width:${raw(String(p))}%"></i></div><span class="mono xs">${r.tasks_total ? `${r.tasks_done}/${r.tasks_total}` : p + '%'}</span></div></td>
        <td class="n">${money(r.total)}</td><td class="n"><span class="mono ${r.remaining > 0 && r.status !== 'cancelled' ? 'b' : 'faint'}">${fmtMoney(r.remaining)}</span></td><td>${chip(r.status)}</td><td class="ract-c">${raw(wact(r))}</td></tr>`; }) : html`<tr><td colspan="9">${emptyState('orders', t('common.no_results'), t('common.empty_hint'))}</td></tr>`}</tbody></table></div>
      ${sumbar([[t('common.count'), html`<span class="mono">${list.length}</span>`], [t('common.total'), money(tot.total)], [t('common.paid'), money(tot.paid)], [t('common.remaining'), money(tot.total - tot.paid), true]])}</div>`);
  };
  const load = async () => {
    const q = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== '' && v !== false && !['priority', 'late'].includes(k)));
    if (view === 'board') delete q.status;
    rows = (await call('wo.list', q)).filter(r => (!f.priority || (r.priority || 'normal') === f.priority) && (!f.late || isLate(r, today)) && (view === 'list' || r.status !== 'cancelled'));
    if (view === 'board') drawBoard(); else drawList();
  };
  const checklist = async id => {
    const w = await call('wo.get', { id });
    const body = el(html`<div class="stack">${w.tasks.map(k => html`<label class="check"><input type="checkbox" data-task="${k.id}"${k.done ? raw(' checked') : ''}${can('work_orders', 'edit') ? '' : raw(' disabled')}><span>${k.title}${k.done_by_name ? html` <small class="faint">— ${k.done_by_name}</small>` : ''}</span></label>`)}</div>`);
    body.addEventListener('change', async e => { const c = e.target.closest('[data-task]'); if (!c) return; try { await call('wo.task', { id: +c.dataset.task, done: c.checked }); } catch (err) { c.checked = !c.checked; toast('error', errMsg(err)); } });
    overlay({ title: `${t('wo.checklist')} · ${w.number}`, icon: 'check-circle', body, size: 'sm', onClose: () => load() });
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; reload(); } });
  host.addEventListener('change', e => {
    if (readPeriod(e.target, f)) return reload();
    const n = e.target.name; if (n === 'sort') { sort = e.target.value || 'manual'; prefs.set('wo.sort', sort); return view === 'board' ? drawBoard() : drawList(); }
    if (n === 'late') { f.late = e.target.checked; return reload(); }
    if (n in f) { f[n] = e.target.value; reload(); }
  });
  host.addEventListener('click', e => {
    const wa = e.target.closest('[data-wact]'); if (wa) { e.stopPropagation(); if (wa.dataset.wact === 'print') return printDialog('work_order', { id: +wa.dataset.wid }); return ctx.go('/work-orders/' + wa.dataset.wid); }
    const v = e.target.closest('[data-view] button'); if (v) { view = v.dataset.v; prefs.set('wo.view', view); $$('[data-view] button', host).forEach(b => b.classList.toggle('on', b === v)); $('[data-stf]', host).innerHTML = view === 'list' ? String(select('status', [...LANES, 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), f.status, { empty: t('common.all') + ' — ' + t('common.status') })) : ''; if (view === 'board') f.status = ''; return load(); }
    const tk = e.target.closest('[data-tasks]'); if (tk) { e.stopPropagation(); return checklist(+tk.dataset.tasks); }
    const sb = e.target.closest('[data-sort]'); if (sb) { const k = sb.dataset.sort; if (sort === k) dir = dir === 'asc' ? 'desc' : 'asc'; else { sort = k; dir = 'asc'; } prefs.set('wo.sort', sort); prefs.set('wo.dir', dir); comboValue(host, 'sort', sort, t('wo.sort_' + sort)); return drawList(); }
    if (e.target.closest('.grip')) return;
    const a = e.target.closest('[data-act]');
    if (a && a.dataset.act === 'dir') { dir = dir === 'asc' ? 'desc' : 'asc'; prefs.set('wo.dir', dir); a.innerHTML = ic(dir === 'asc' ? 'arrow-up' : 'arrow-down', 'sm'); return view === 'board' ? drawBoard() : drawList(); }
    if (a && a.dataset.act === 'new') return ctx.go('/work-orders/new');
    const c = e.target.closest('[data-id]'); if (c && !c.classList.contains('dnd-kb')) return ctx.go('/work-orders/' + c.dataset.id);
  });
  host.addEventListener('keydown', e => { const c = e.target.closest('[data-id]'); if (c && e.key === 'Enter' && e.target === c && !e.defaultPrevented) ctx.go('/work-orders/' + c.dataset.id); });
  await load();
  return { onNew: () => can('work_orders', 'create') && ctx.go('/work-orders/new'), cleanup: () => sorters.forEach(s => s && s.destroy && s.destroy()) };
}
