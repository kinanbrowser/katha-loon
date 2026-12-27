// Tasks page (Studio Admin tasks table): search, status/priority facets,
// assignee, labels, sort by header, pagination, row actions, bulk select.
import { html, raw, $, $$, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, S } from '../lib/state.js';
import { btn, facet, table, emptyState, toast, confirmDialog, toneChip, dateCell } from '../lib/ui.js';
import { greg, todayISO } from '../lib/fmt.js';
import { pageHead } from './common.js';
import { TASK_STATUS, TASK_PRIORITY, taskForm, eventTip } from '../lib/cal.js';

const STATUS_TONE = { backlog: 'neutral', todo: 'info', in_progress: 'warning', done: 'success', canceled: 'danger' };
const PRIO_ICON = { low: 'arrow-down', medium: 'minus', high: 'arrow-up' };

export async function render(host, ctx) {
  const f = { q: '', status: ctx.query.status || '', priority: '', mine: false };
  let rows = [], page = 1, per = 10, sort = { key: 'due_date', dir: 1 }, selected = new Set();
  host.innerHTML = String(html`${pageHead({ title: t('task.title'), actions: html`
    ${btn(t('cal.title'), { icon: 'calendar', act: 'calendar' })}
    ${can('tasks', 'create') ? btn(t('task.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : ''}` })}
  <div class="card">
    <div class="toolbar">
      <div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('task.filter')}"></div>
      ${facet('status', t('common.status'), TASK_STATUS.map(s => ({ value: s, label: t('task.s_' + s) })), f.status)}
      ${facet('priority', t('task.priority'), TASK_PRIORITY.map(s => ({ value: s, label: t('task.p_' + s) })), '')}
      <button type="button" class="btn btn-sm facet" data-act="mine" aria-pressed="false">${raw(ic('user', 'sm'))}<span>${t('task.mine')}</span></button>
      <span class="grow"></span><span class="faint xs" data-sel></span>
    </div>
    <div data-rows></div>
    <div class="toolbar cal-pager" data-pager></div>
  </div>`);
  const sorted = () => [...rows].sort((a, b) => {
    const x = a[sort.key] ?? '', y = b[sort.key] ?? '';
    return (String(x).localeCompare(String(y)) || a.id - b.id) * sort.dir;
  });
  const draw = () => {
    const all = sorted(); const pages = Math.max(1, Math.ceil(all.length / per));
    page = Math.min(page, pages);
    const slice = all.slice((page - 1) * per, page * per);
    const head = (key, label) => html`<button type="button" class="th-sort" data-sort="${key}">${label}${sort.key === key ? raw(ic(sort.dir > 0 ? 'arrow-up' : 'arrow-down', 'sm')) : ''}</button>`;
    $('[data-rows]', host).innerHTML = String(table([
      { label: '', render: r => html`<input type="checkbox" data-sel-task="${r.id}" ${selected.has(r.id) ? raw('checked') : ''} aria-label="${r.number}">` },
      { label: head('number', t('task.task')), render: r => html`<span class="task-cell" data-ctip="${eventTip({ type: 'task', id: r.id, date: r.due_date || todayISO(), time: r.due_time, title: r.title, number: r.number, party: r.assignee_name, note: r.notes, color: r.color })}"><i class="cal-dot" style="background:${raw(r.color || 'var(--accent)')}"></i><span><b class="b ellipsis">${r.title}</b><span class="faint xs mono">${r.number}</span></span></span>` },
      { label: head('status', t('common.status')), render: r => toneChip(STATUS_TONE[r.status], t('task.s_' + r.status)) },
      { label: head('priority', t('task.priority')), render: r => html`<span class="prio">${raw(ic(PRIO_ICON[r.priority], 'sm'))}${t('task.p_' + r.priority)}</span>` },
      { label: head('assignee_name', t('task.assignee')), render: r => r.assignee_name || html`<span class="faint">${t('task.unassigned')}</span>` },
      { label: head('due_date', t('task.due')), render: r => r.due_date ? html`<span class="${r.due_date < todayISO() && !['done', 'canceled'].includes(r.status) ? 'neg' : ''}">${dateCell(r.due_date)}${r.due_time ? html` <span class="mono faint xs">${r.due_time}</span>` : ''}</span>` : '—' },
      { label: t('task.labels'), render: r => (r.labels || []).length ? html`${r.labels.map(l => toneChip('neutral', l))}` : '—' },
    ], slice, {
      acts: {
        open: { fn: r => taskForm({ task: r, onSaved: load }) },
        edit: { fn: r => taskForm({ task: r, onSaved: load }), when: () => can('tasks', 'edit') },
        approve: { fn: async r => { try { await call('tasks.save', { ...r, status: r.status === 'done' ? 'todo' : 'done' }); load(); } catch (e) { toast('error', errMsg(e)); } }, when: () => can('tasks', 'edit') },
        delete: { fn: async r => { if (await confirmDialog({ title: t('common.delete'), body: r.title, tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('tasks.delete', { id: r.id }); toast('success', t('common.deleted')); load(); } catch (e) { toast('error', errMsg(e)); } } }, when: () => can('tasks', 'cancel') },
      },
      rowAttrs: r => `class="click ${r.status === 'canceled' ? 'is-cancelled' : ''}" data-id="${r.id}" tabindex="0"`,
      empty: emptyState('check-circle', t('common.no_results'), t('common.empty_hint')),
    }));
    $('[data-sel]', host).textContent = t('task.selected', { n: selected.size, total: slice.length });
    $('[data-pager]', host).innerHTML = String(html`<span class="faint xs">${t('task.page_of', { p: page, n: pages })}</span><span class="grow"></span>
      <select name="per" class="input per-sel" aria-label="${t('common.per_page')}">${[10, 20, 30, 40, 50].map(n => html`<option value="${n}" ${n === per ? raw('selected') : ''}>${n}</option>`)}</select>
      <button type="button" class="btn btn-secondary btn-sm btn-icon" data-page="prev" ${page <= 1 ? raw('disabled') : ''} aria-label="prev">${raw(ic('chev-right', 'sm'))}</button>
      <button type="button" class="btn btn-secondary btn-sm btn-icon" data-page="next" ${page >= pages ? raw('disabled') : ''} aria-label="next">${raw(ic('chev-left', 'sm'))}</button>`);
  };
  const load = async () => {
    try {
      rows = await call('tasks.list', { q: f.q || undefined, status: f.status || undefined, priority: f.priority || undefined, assignee_id: f.mine ? S.user.id : undefined });
    } catch (e) { toast('error', errMsg(e)); rows = []; }
    draw();
  };
  const reload = debounce(load, 150);
  host.addEventListener('input', e => { if (e.target.name === 'q') { f.q = e.target.value; page = 1; reload(); } });
  host.addEventListener('change', e => {
    if (e.target.name === 'status' || e.target.name === 'priority') { f[e.target.name] = e.target.value; page = 1; load(); }
    if (e.target.name === 'per') { per = +e.target.value; page = 1; draw(); }
    const cb = e.target.closest('[data-sel-task]');
    if (cb) { cb.checked ? selected.add(+cb.dataset.selTask) : selected.delete(+cb.dataset.selTask); draw(); }
  });
  host.addEventListener('click', async e => {
    const th = e.target.closest('[data-sort]');
    if (th) { const k = th.dataset.sort; sort = { key: k, dir: sort.key === k ? -sort.dir : 1 }; return draw(); }
    const pg = e.target.closest('[data-page]'); if (pg) { page += pg.dataset.page === 'next' ? 1 : -1; return draw(); }
    const a = e.target.closest('[data-act]');
    if (a) {
      if (a.dataset.act === 'new') return taskForm({ date: ctx.query.date || null, onSaved: load });
      if (a.dataset.act === 'calendar') return ctx.go('/calendar');
      if (a.dataset.act === 'mine') { f.mine = !f.mine; a.setAttribute('aria-pressed', String(f.mine)); a.classList.toggle('on', f.mine); page = 1; return load(); }
    }
    const r = e.target.closest('tr[data-id]');
    if (r && !e.target.closest('button,input')) { const task = rows.find(x => x.id === +r.dataset.id); if (task) taskForm({ task, onSaved: load }); }
  });
  await load();
  if (ctx.query.new && can('tasks', 'create')) taskForm({ date: ctx.query.date || null, onSaved: load });
  return { onNew: () => can('tasks', 'create') && taskForm({ onSaved: load }) };
}
