// Calendar/tasks shared UI: event type colors (theme tokens), themed tooltip,
// color picker (theme palette + custom), task form, appointment form section.
import { html, raw, el, $, $$, esc } from './dom.js';
import { ic } from './icons.js';
import { t, getLang } from './i18n.js';
import { call, errMsg } from './api.js';
import { can, S } from './state.js';
import { btn, field, input, textarea, select, dateInput, overlay, toast, busy, showError, readForm, wireForm } from './ui.js';
import { ctip } from './kit.js';
import { fmtMoney, greg, hijri, todayISO, addDays } from './fmt.js';

// Calm categories: ONE theme-token color per category (no per-type rainbow).
// Default view = actionable dates only; issue/posting dates behind a toggle.
export const CATEGORIES = [
  ['plan', '--accent', ['task', 'appointment']],
  ['pay', '--warning', ['invoice_due', 'bill_due']],
  ['ops', '--info', ['work_order_due', 'quotation_expiry']],
  ['salary', '--text-3', ['salary_due', 'payroll']],
  ['vat', '--danger', ['vat_return']],
  ['holiday', '--success', ['holiday']],
  ['issue', '--text-3', []],
];
export const ACTIONABLE = new Set(CATEGORIES.filter(c => c[0] !== 'issue').flatMap(c => c[2]));
// Sami rule: default calendar/dashboard = his appointments/tasks + VAT + holidays only
export const OWN_EVENTS = new Set(['task', 'appointment', 'vat_return', 'holiday']);
export const categoryOf = e => (CATEGORIES.find(c => c[2].includes(e.type)) || CATEGORIES[6])[0];
export const categoryColor = cat => `var(${(CATEGORIES.find(c => c[0] === cat) || CATEGORIES[6])[1]})`;
export const EVENT_GROUPS = CATEGORIES.map(([g, , types]) => [g, types]);
export const ALL_TYPES = [...ACTIONABLE];
export const typeLabel = type => t('cal.t_' + type);
export const shortLabel = type => { const s = t('cal.s_' + type); return s.startsWith('cal.') ? typeLabel(type) : s; };
// user-chosen color (task/appointment/type override) wins; else category token
export const eventColor = e => e.color || categoryColor(categoryOf(e));
export const eventTitle = e => e.type === 'holiday' ? t('cal.holiday_' + e.holiday) : e.type === 'appointment' ? t('cal.appt_' + (e.kind || 'general'))
  : e.type === 'task' ? (e.title || e.number || typeLabel(e.type))
  : [e.number, e.party || e.title].filter(Boolean).join(' · ') || typeLabel(e.type);
/** Short readable chip: «سداد فاتورة · مصنع الخليج» — number lives in the tooltip. */
export const chipLabel = e => {
  if (e.type === 'holiday' || e.type === 'task') return eventTitle(e);
  if (e.type === 'appointment') return [eventTitle(e), e.note].filter(Boolean).join(' · ');
  if (e.type === 'vat_return') return typeLabel(e.type);
  const who = String(e.party || e.title || '').split(/\s+/).slice(0, 2).join(' ');
  return [shortLabel(e.type), who].filter(Boolean).join(' · ');
};
/** Same record + same day = ONE chip; parts listed in the tooltip. */
export function dedupeEvents(evs) {
  const by = new Map();
  for (const e of evs) {
    const k = `${e.date}|${e.route || e.key}`;
    const cur = by.get(k);
    if (!cur) { by.set(k, { ...e, parts: [e] }); continue; }
    cur.parts.push(e);
    if (!cur.color && e.color) cur.color = e.color;
    if (cur.remaining == null && e.remaining != null) cur.remaining = e.remaining;
    if (cur.amount == null && e.amount != null) cur.amount = e.amount;
    if (!cur.note && e.note) cur.note = e.note;
    // keep the actionable/movable face of the record
    if (!cur.actionable && e.actionable) Object.assign(cur, { ...e, parts: cur.parts, color: cur.color });
  }
  return [...by.values()];
}

/** Themed tooltip: every merged part, comment, amount, linked record. */
export function eventTip(e) {
  const rows = [];
  for (const p of (e.parts || [e])) {
    rows.push([typeLabel(p.type), eventColor(p), greg(p.date) + (p.time ? ' ' + p.time : '')]);
    if (p.party && p === (e.parts || [e])[0]) rows.push([t('common.party'), eventColor(p), p.party]);
    if (p.remaining != null && p.remaining !== p.amount) rows.push([t('common.remaining'), 'var(--danger)', fmtMoney(p.remaining) + ' ' + t('app.currency')]);
    else if (p.amount != null) rows.push([t('common.amount'), eventColor(p), fmtMoney(p.amount) + ' ' + t('app.currency')]);
    if (p.note) rows.push([t('cal.comment'), eventColor(p), String(p.note).slice(0, 90)]);
    if (p.type === 'holiday' && ['eid_fitr', 'eid_adha', 'arafah'].includes(p.holiday)) rows.push([t('cal.holiday_note'), eventColor(p), '±1']);
  }
  if (e.number) rows.push([t('cal.linked'), eventColor(e), e.number]);
  return ctip(chipLabel(e), rows.slice(0, 9));
}
export const dateTip = (date, evs) => ctip(`${greg(date)} · ${hijri(date, getLang())}`,
  evs.length ? evs.slice(0, 6).map(e => [typeLabel(e.type), eventColor(e), chipLabel(e).slice(0, 42)]) : [[t('cal.no_events'), 'var(--text-3)', '']]);

// Curated filled palette: theme accent first, then harmonious saturated colors
// (no near-white theme chart tints — swatches must read as color, not empty).
const CURATED = [
  ['red', '#d64545'], ['orange', '#e07b39'], ['amber', '#d9a404'], ['olive', '#7a9a2e'],
  ['emerald', '#1f9d66'], ['teal', '#14919b'], ['sky', '#2e9cca'], ['blue', '#3b6fd4'],
  ['indigo', '#5b5bd6'], ['violet', '#8b5cf6'], ['pink', '#e05299'], ['magenta', '#c2187a'],
  ['brown', '#8a5a3b'], ['slate', '#5b6b7c'], ['black', '#26221f'],
];
function varHex(v) {
  const probe = el('<span style="display:none"></span>'); probe.style.color = `var(${v})`; document.body.append(probe);
  const rgb = getComputedStyle(probe).color; probe.remove();
  const m = rgb.match(/\d+/g); return m ? '#' + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('') : '#11100d';
}
/** Color picker: curated swatches + custom swatch button + clear. onPick(hex|null).
    Same picker for task / appointment / category colors everywhere. */
export function colorPicker(anchor, current, onPick, { title } = {}) {
  document.querySelectorAll('.menu').forEach(m => (m._close ? m._close() : m.remove()));
  const cur = current && /^#[0-9a-f]{6}$/i.test(current) ? current.toLowerCase() : null;
  let themeHex = varHex('--accent'); if (parseInt(themeHex.slice(1), 16) > 0xf2f2f2) themeHex = varHex('--brand-panel');
  const swatches = [['theme', themeHex], ...CURATED];
  const custom0 = cur && !swatches.some(([, c]) => c === cur) ? cur : '#c96442';
  const body = el(html`<div class="cal-colors">
    <div class="faint xs">${t('cal.theme_colors')}</div>
    <div class="cal-swatches">${swatches.map(([name, c]) => html`<button type="button" class="cal-sw ${cur === c ? 'on' : ''}" data-c="${c}" style="background:${raw(c)}" data-tip="${t('cal.c_' + name)} · ${c.toUpperCase()}" aria-label="${t('cal.c_' + name)}">${cur === c ? raw(ic('check', 'sm')) : ''}</button>`)}</div>
    <div class="cal-custom">
      <button type="button" class="cal-sw cal-sw-custom ${cur === custom0 && cur ? 'on' : ''}" data-custom data-tip="${t('cal.custom_color')}" aria-label="${t('cal.custom_color')}">${raw(ic('plus', 'sm'))}</button>
      <div class="cal-custom-meta"><b>${t('cal.custom_color')}</b><span class="mono faint" data-hex>${custom0.toUpperCase()}</span></div>
      <span class="cal-preview" data-preview style="--pv:${raw(custom0)}"><i></i>${t('cal.sample_event')}</span>
      <input type="color" class="cal-hidden-color" value="${custom0}" tabindex="-1" aria-hidden="true">
    </div>
    <button type="button" class="btn btn-primary btn-sm cal-use" data-use>${t('cal.use_color')}</button>
    <button type="button" class="btn btn-secondary btn-sm cal-clear" data-clear>${raw(ic('x', 'sm'))}${t('cal.clear_color')}</button></div>`);
  const o = overlay({ title: title || t('cal.color'), icon: 'palette', body, size: 'sm', foot: null });
  const inp = body.querySelector('input[type=color]');
  let custom = custom0;
  body.addEventListener('click', e => {
    const b = e.target.closest('[data-c]'); if (b) { o.close(); onPick(b.dataset.c); return; }
    if (e.target.closest('[data-custom]')) { inp.click(); return; }
    if (e.target.closest('[data-use]')) { o.close(); onPick(custom); return; }
    if (e.target.closest('[data-clear]')) { o.close(); onPick(null); }
  });
  inp.addEventListener('input', e => {
    custom = e.target.value.toLowerCase();
    body.querySelector('[data-hex]').textContent = custom.toUpperCase();
    body.querySelector('[data-preview]').style.setProperty('--pv', custom);
    body.querySelectorAll('.cal-sw.on').forEach(x => x.classList.remove('on'));
    body.querySelector('[data-custom]').classList.add('on');
  });
  return o;
}
/** Inline color field used in forms: swatch button + hidden input. */
export const colorField = (name, value, label) => field(label || t('cal.color'),
  html`<span class="cal-colorfield"><button type="button" class="btn btn-secondary btn-sm" data-colorbtn="${name}"><i class="cal-dot" style="background:${raw(value || 'var(--accent)')}"></i><span>${value || t('cal.theme_colors')}</span></button><input type="hidden" name="${name}" value="${value || ''}"></span>`);
export function wireColorFields(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-colorbtn]'); if (!b) return;
    const hid = root.querySelector(`input[type=hidden][name="${b.dataset.colorbtn}"]`);
    colorPicker(b, hid.value || null, c => {
      hid.value = c || '';
      b.querySelector('.cal-dot').style.background = c || 'var(--accent)';
      b.querySelector('span').textContent = c || t('cal.theme_colors');
      hid.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
}

export const TASK_STATUS = ['backlog', 'todo', 'in_progress', 'done', 'canceled'];
export const TASK_PRIORITY = ['low', 'medium', 'high'];
/** Task create/edit drawer. opts: {task, date, users, onSaved} */
export async function taskForm({ task = null, date = null, onSaved } = {}) {
  const users = await call('tasks.users').catch(() => []);
  const d = task || { title: '', notes: '', status: 'todo', priority: 'medium', labels: [], assignee_id: S.user?.id || '', due_date: date || todayISO(), due_time: '', remind_days: 1, color: '' };
  const body = el(html`<form class="stack" novalidate>
    ${field(t('task.task'), input('title', d.title, { ph: t('task.task') }), { req: true })}
    <div class="grid2">
      ${field(t('common.status'), select('status', TASK_STATUS.map(s => ({ value: s, label: t('task.s_' + s) })), d.status))}
      ${field(t('task.priority'), select('priority', TASK_PRIORITY.map(s => ({ value: s, label: t('task.p_' + s) })), d.priority))}
      ${field(t('task.assignee'), select('assignee_id', users.map(u => ({ value: u.id, label: u.name })), d.assignee_id || '', { empty: t('task.unassigned') }))}
      ${field(t('task.due'), dateInput('due_date', d.due_date || ''))}
      ${field(t('task.time'), input('due_time', d.due_time || '', { type: 'time' }))}
      ${field(t('task.remind'), input('remind_days', d.remind_days ?? 1, { type: 'number', attrs: 'min="0" max="60" data-type="int" dir="ltr"' }))}
    </div>
    ${field(t('task.labels'), input('labels', (d.labels || []).join(', ')), { hint: t('task.labels_hint') })}
    ${colorField('color', d.color || '', t('task.color'))}
    ${field(t('task.notes'), textarea('notes', d.notes || '', { rows: 3 }))}
    <button type="submit" hidden></button></form>`);
  wireForm(body); wireColorFields(body);
  const foot = el(html`<div style="display:contents">${btn(t('common.cancel'), { kind: 'ghost', act: 'x' })}${btn(t('common.save'), { kind: 'primary', icon: 'save', act: 'ok' })}</div>`);
  const o = overlay({ title: task ? t('task.edit') : t('task.new'), icon: 'check-circle', body, foot, drawer: true });
  const submit = async b => busy(b, async () => {
    try {
      const v = readForm(body);
      const id = await call('tasks.save', { ...v, id: task?.id, assignee_id: +v.assignee_id || null, due_date: v.due_date || null, due_time: v.due_time || null, color: v.color || null, labels: String(v.labels || '').split(/[,،]/).map(s => s.trim()).filter(Boolean) });
      o.close(); toast('success', t('common.saved')); if (onSaved) onSaved(id);
    } catch (e) { showError(body, e); }
  });
  body.onsubmit = e => { e.preventDefault(); submit(foot.querySelector('[data-act=ok]')); };
  foot.onclick = e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'x') o.close(); else submit(a); };
  setTimeout(() => body.querySelector('[name=title]')?.focus(), 60);
  return o;
}

export const APPT_KINDS = ['payment', 'delivery', 'followup', 'salary', 'general'];
/**
 * Appointment section for record forms. Returns element; collect() reads rows,
 * save(entityId) persists through the API (after the record itself is saved).
 */
export function appointmentSection({ entityType, entityId = null, kinds = APPT_KINDS, defaults = [], editable = true }) {
  let rows = [];
  const box = el(html`<div class="card appt-card"><div class="card-h"><h3>${raw(ic('calendar', 'sm'))}${t('cal.appt_title')}</h3><span class="faint xs">${t('cal.appt_hint')}</span><span class="grow"></span>${editable ? btn(t('cal.appt_add'), { size: 'sm', icon: 'plus', act: 'add-appt' }) : ''}</div>
    <div class="card-b stack" data-appts></div></div>`);
  const list = $('[data-appts]', box);
  const draw = () => {
    box.classList.toggle('is-empty', !rows.length);
    list.innerHTML = String(rows.length ? rows.map((r, i) => html`<div class="appt-row" data-i="${i}">
      <i class="cal-dot" style="background:${raw(r.color || 'var(--chart-b)')}"></i>
      ${select('appt_kind_' + i, kinds.map(k => ({ value: k, label: t('cal.appt_' + k) })), r.kind)}
      ${dateInput('appt_date_' + i, r.date)}
      ${input('appt_time_' + i, r.time || '', { type: 'time' })}
      ${input('appt_comment_' + i, r.comment || '', { ph: t('cal.appt_comment') })}
      ${input('appt_remind_' + i, r.remind_days ?? 1, { type: 'number', attrs: 'min="0" max="60" data-type="int" dir="ltr" title="' + t('task.remind') + '"' })}
      <button type="button" class="btn btn-icon btn-ghost btn-sm" data-appt-color="${i}" data-tip="${t('cal.color')}" aria-label="${t('cal.color')}">${raw(ic('palette', 'sm'))}</button>
      ${editable ? html`<button type="button" class="btn btn-icon btn-ghost btn-sm" data-appt-del="${i}" data-tip="${t('common.delete')}" aria-label="${t('common.delete')}">${raw(ic('trash', 'sm'))}</button>` : ''}
    </div>`) : html`<span class="hint">${t('cal.appt_hint')}</span>`);
    wireForm(list);
  };
  const collect = () => rows.map((r, i) => {
    const g = n => list.querySelector(`[name="appt_${n}_${i}"]`)?.value ?? '';
    return { kind: g('kind') || r.kind, date: g('date'), time: g('time') || null, comment: g('comment'), remind_days: g('remind') === '' ? 1 : +g('remind'), color: r.color || null };
  }).filter(r => r.date);
  box.addEventListener('click', e => {
    if (e.target.closest('[data-act=add-appt]')) { rows = collect(); rows.push({ kind: kinds[0], date: todayISO(), time: '', comment: '', remind_days: 1, color: null }); draw(); return; }
    const del = e.target.closest('[data-appt-del]'); if (del) { rows = collect(); rows.splice(+del.dataset.apptDel, 1); draw(); return; }
    const col = e.target.closest('[data-appt-color]');
    if (col) { const i = +col.dataset.apptColor; rows = collect(); colorPicker(col, rows[i].color, c => { rows[i].color = c; draw(); }); }
  });
  const load = async () => {
    if (entityId) { try { rows = (await call('appointments.list', { entity_type: entityType, entity_id: entityId })).filter(a => a.status === 'open'); } catch (_) { rows = []; } }
    if (!rows.length && defaults.length) rows = defaults.map(d => ({ kind: d.kind || kinds[0], date: d.date || todayISO(), time: '', comment: d.comment || '', remind_days: 1, color: d.color || null }));
    draw();
  };
  load();
  return { el: box, collect, save: async id => { if (!editable || !can('calendar', 'view')) return;
    const r = await call('appointments.save', { entity_type: entityType, entity_id: id, items: collect() });
    for (const w of (r && r.warnings) || []) toast('warning', t('cal.holiday_warn', { d: greg(w.date), h: t('cal.holiday_' + w.holiday) })); } };
}
export { addDays, todayISO };
