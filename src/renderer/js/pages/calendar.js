// Calendar page (Studio Admin pattern): month/week/day, type filters, today,
// click date -> create menu prefilled with that date, click event -> record,
// drag movable events to reschedule (confirmation), themed hover tooltip.
import { html, raw, $, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, prefs } from '../lib/state.js';
import { btn, seg, menu, toast, confirmDialog, emptyState } from '../lib/ui.js';
import { fmtMoney, greg, hijri, todayISO, addDays, monthName } from '../lib/fmt.js';
import { pageHead } from './common.js';
import { CATEGORIES, ACTIONABLE, OWN_EVENTS, categoryOf, categoryColor, dedupeEvents, chipLabel, shortLabel, typeLabel, eventColor, eventTitle, eventTip, dateTip, taskForm, colorPicker } from '../lib/cal.js';

const D = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
const iso = d => d.toISOString().slice(0, 10);
const weekStart = date => { const d = D(date); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return iso(d); };
const monthGrid = date => { const s = weekStart(date.slice(0, 7) + '-01'); return Array.from({ length: 42 }, (_, i) => addDays(s, i)); };

export async function render(host, ctx) {
  let view = prefs.get('cal.view', 'month');
  let cursor = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.date || '') ? ctx.query.date : todayISO();
  let hidden = new Set(prefs.get('cal.hiddenCats', []));
  let showAuto = !!prefs.get('cal.showAuto', false); // derived document events, off by default (Sami rule)
  let events = [];
  // default: actionable dates only, deduped per record/day, category filters
  const visible = () => dedupeEvents(events.filter(e => (showAuto || OWN_EVENTS.has(e.type)) && !hidden.has(categoryOf(e))));
  const range = () => view === 'month' ? [monthGrid(cursor)[0], monthGrid(cursor)[41]]
    : view === 'week' ? [weekStart(cursor), addDays(weekStart(cursor), 6)] : [cursor, cursor];
  const title = () => view === 'month' ? monthName(cursor.slice(0, 7), getLang())
    : view === 'week' ? `${greg(weekStart(cursor))} — ${greg(addDays(weekStart(cursor), 6))}` : `${greg(cursor)} · ${hijri(cursor, getLang())}`;
  const evChip = e => html`<button type="button" class="cal-ev ${e.date < todayISO() && OWN_EVENTS.has(e.type) && e.type !== 'holiday' ? 'overdue' : ''}" draggable="${e.movable ? 'true' : 'false'}" data-ev="${e.key}" data-ctip="${eventTip(e)}" style="--ev:${raw(eventColor(e))}" aria-label="${typeLabel(e.type)} ${chipLabel(e)}">
    <i></i>${e.type === 'holiday' ? raw(ic('flag', 'xs')) : ''}<span class="ellipsis">${e.time ? html`<b class="mono">${e.time}</b> ` : ''}${chipLabel(e)}</span></button>`;
  const dayCell = (date, big) => {
    const evs = visible().filter(e => e.date === date);
    const shown = big ? evs : evs.slice(0, view === 'week' ? 5 : 2);
    return html`<div class="cal-day ${date === todayISO() ? 'today' : ''} ${date.slice(0, 7) !== cursor.slice(0, 7) && view === 'month' ? 'out' : ''}" data-date="${date}" data-ctip="${dateTip(date, evs)}" tabindex="0" role="button" aria-label="${greg(date)}">
      <div class="cal-dh"><b class="mono">${+date.slice(8, 10)}</b><span class="faint xs">${hijri(date, getLang()).split(' ')[0]}</span></div>
      <div class="cal-evs">${shown.map(evChip)}${evs.length > shown.length ? html`<button type="button" class="cal-more" data-more="${date}">${t('cal.more', { n: evs.length - shown.length })}</button>` : ''}</div></div>`;
  };
  const weekday = i => new Intl.DateTimeFormat(getLang() === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 27 + i)));
  const draw = () => {
    const [from, to] = range();
    const body = view === 'day'
      ? html`<div class="cal-dayview">${dayCell(cursor, true)}${visible().filter(e => e.date === cursor).length ? '' : emptyState('calendar', t('cal.no_events'))}</div>`
      : html`<div class="cal-grid ${view}"><div class="cal-wd">${Array.from({ length: 7 }, (_, i) => html`<span>${weekday(i)}</span>`)}</div>
        <div class="cal-days">${(view === 'month' ? monthGrid(cursor) : Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i))).map(d => dayCell(d, view === 'week'))}</div></div>`;
    host.innerHTML = String(html`${pageHead({ title: t('cal.title'), actions: html`
      ${btn(t('cal.today'), { size: 'sm', act: 'today' })}
      <button type="button" class="btn btn-secondary btn-sm btn-icon" data-act="prev" aria-label="prev">${raw(ic('chev-right', 'sm'))}</button>
      <button type="button" class="btn btn-secondary btn-sm btn-icon" data-act="next" aria-label="next">${raw(ic('chev-left', 'sm'))}</button>
      ${seg('calview', [{ value: 'month', label: t('cal.month') }, { value: 'week', label: t('cal.week') }, { value: 'day', label: t('cal.day') }], view)}
      ${can('tasks', 'create') ? btn(t('cal.add_task'), { kind: 'primary', icon: 'plus', act: 'new-task' }) : ''}` })}
    <div class="card cal-card">
      <div class="toolbar cal-bar"><b class="cal-title">${title()}</b><span class="faint xs">${t('cal.events_n', { n: visible().length })} · ${greg(from)} — ${greg(to)}</span><span class="grow"></span>
      <button type="button" class="btn btn-secondary btn-sm ${showAuto ? 'on' : ''}" data-act="issue" aria-pressed="${showAuto}">${raw(ic('eye', 'sm'))}${t('cal.show_auto')}</button></div>
      ${body}
      <div class="cal-legend">${CATEGORIES.filter(([g]) => showAuto || ['plan', 'vat', 'holiday'].includes(g)).map(([g]) => html`<button type="button" class="cal-lt ${hidden.has(g) ? 'off' : ''}" data-cat="${g}" aria-pressed="${!hidden.has(g)}"><i style="background:${raw(categoryColor(g))}"></i>${t('cal.cat_' + g)}</button>`)}</div>
    </div>`);
  };
  const load = async () => {
    const [from, to] = range();
    try { events = await call('calendar.events', { from, to }); } catch (e) { toast('error', errMsg(e)); events = []; }
    draw();
  };
  const createMenu = (anchor, date) => {
    const items = [];
    const add = (mod, icon, label, route) => { if (can(mod, 'create')) items.push({ icon, label, run: () => ctx.go(route) }); };
    if (can('tasks', 'create')) items.push({ icon: 'check-circle', label: t('cal.add_task'), run: () => taskForm({ date, onSaved: load }) });
    add('quotations', 'quote', t('nav.quotations'), `/quotations/new?date=${date}`);
    add('invoices', 'invoice', t('nav.invoices'), `/invoices/new?date=${date}`);
    add('work_orders', 'orders', t('nav.work_orders'), `/work-orders/new?date=${date}`);
    add('receipts', 'receipt-in', t('nav.receipts'), `/receipts/new?date=${date}`);
    add('payments', 'receipt-out', t('nav.payments'), `/payments/new?date=${date}`);
    add('bills', 'bill', t('nav.bills'), `/bills/new?date=${date}`);
    add('expenses', 'expense', t('nav.expenses'), `/expenses/new?date=${date}`);
    add('advances', 'advance', t('nav.advances'), `/advances/new?date=${date}`);
    add('journals', 'journal', t('nav.journals'), `/journals/new?date=${date}`);
    if (items.length) menu(anchor, items, { header: t('cal.create_on', { date: greg(date) }) });
  };
  host.addEventListener('click', async e => {
    const segB = e.target.closest('.seg button'); if (segB) { view = segB.dataset.v; prefs.set('cal.view', view); return load(); }
    const lt = e.target.closest('[data-cat]');
    if (lt && e.target.closest('.cal-legend')) {
      const cat = lt.dataset.cat;
      if (e.altKey && can('calendar', 'edit')) { // alt-click a category: set its color (all its types)
        const types = (CATEGORIES.find(c => c[0] === cat) || [])[2] || [];
        const colors = await call('calendar.colors').catch(() => ({}));
        return colorPicker(lt, colors[types[0]] || null, async c => {
          try { await call('calendar.saveColors', { colors: { ...colors, ...Object.fromEntries(types.map(x => [x, c])) } }); load(); } catch (err) { toast('error', errMsg(err)); }
        }, { title: t('cal.type_color') + ': ' + t('cal.cat_' + cat) });
      }
      hidden.has(cat) ? hidden.delete(cat) : hidden.add(cat);
      prefs.set('cal.hiddenCats', [...hidden]); return draw();
    }
    const more = e.target.closest('[data-more]');
    if (more) { // +N opens the full day list
      const date = more.dataset.more;
      return menu(more, visible().filter(x => x.date === date).map(x => ({
        icon: x.type === 'holiday' ? 'flag' : 'calendar', label: chipLabel(x),
        run: async () => x.type === 'task' ? taskForm({ task: await call('tasks.get', { id: x.id }).catch(() => null), onSaved: load }) : ctx.go(x.route),
      })), { header: t('cal.day_list', { date: greg(date) }) });
    }
    const ev = e.target.closest('[data-ev]');
    if (ev) { const x = visible().find(v => v.key === ev.dataset.ev); if (x) return x.type === 'task' ? taskForm({ task: await call('tasks.get', { id: x.id }).catch(() => null), onSaved: load }) : ctx.go(x.route); }
    const a = e.target.closest('[data-act]');
    if (a) {
      const act = a.dataset.act;
      if (act === 'today') { cursor = todayISO(); return load(); }
      if (act === 'prev' || act === 'next') {
        const n = act === 'next' ? 1 : -1;
        cursor = view === 'month' ? iso(new Date(Date.UTC(+cursor.slice(0, 4), +cursor.slice(5, 7) - 1 + n, 1))) : addDays(cursor, n * (view === 'week' ? 7 : 1));
        return load();
      }
      if (act === 'new-task') return taskForm({ date: cursor, onSaved: load });
      if (act === 'issue') { showAuto = !showAuto; prefs.set('cal.showAuto', showAuto); return draw(); }
    }
    const day = e.target.closest('[data-date]');
    if (day) createMenu(day, day.dataset.date);
  });
  host.addEventListener('keydown', e => {
    const day = e.target.closest && e.target.closest('[data-date]');
    if (day && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); createMenu(day, day.dataset.date); }
  });
  // drag movable events onto another date (confirmation before writing)
  let dragKey = null;
  host.addEventListener('dragstart', e => { const ev = e.target.closest('[data-ev]'); dragKey = ev ? ev.dataset.ev : null; if (dragKey) e.dataTransfer.setData('text/plain', dragKey); });
  host.addEventListener('dragover', e => { const day = e.target.closest('[data-date]'); if (day && dragKey) { e.preventDefault(); $$('.cal-day.drop', host).forEach(x => x.classList.remove('drop')); day.classList.add('drop'); } });
  host.addEventListener('drop', async e => {
    const day = e.target.closest('[data-date]'); if (!day || !dragKey) return;
    e.preventDefault(); const x = visible().find(v => v.key === dragKey); dragKey = null;
    $$('.cal-day.drop', host).forEach(v => v.classList.remove('drop'));
    if (!x || x.date === day.dataset.date) return;
    if (!(await confirmDialog({ title: t('cal.title'), body: t('cal.reschedule_q', { title: eventTitle(x), date: greg(day.dataset.date) }), ok: t('common.confirm'), icon: 'calendar' }))) return;
    try { await call('calendar.reschedule', { type: x.type, id: x.id, date: day.dataset.date }); toast('success', t('cal.moved')); load(); }
    catch (err) { toast('error', errMsg(err)); }
  });
  await load();
  return { onNew: () => can('tasks', 'create') && taskForm({ date: cursor, onSaved: load }) };
}

/** Dashboard widget (variant 3, Studio Admin): abbreviated smart info cards on
 * top (hover = full tooltip), then bordered day cells with large day numbers,
 * small Hijri, today highlighted, one event chip per day. Fills the fixed
 * large-card height; content fits inside, never overflows. */
export async function miniCalendar(host, go) {
  const today = todayISO(); const days = monthGrid(today);
  let events = [];
  try { events = await call('calendar.events', { from: days[0], to: addDays(today, 60) }); } catch (_) { /* no perm */ }
  const act = dedupeEvents(events.filter(e => OWN_EVENTS.has(e.type))); // dashboard: his appointments/tasks + VAT + holidays only
  const byDate = {}; for (const e of act) (byDate[e.date] = byDate[e.date] || []).push(e);
  const overdue = act.filter(e => e.date < today && e.type !== 'holiday' && e.date >= addDays(today, -30));
  const upcoming = act.filter(e => e.date >= today && e.type !== 'holiday');
  const pool = [...overdue, ...upcoming].sort((a, b) => (a.date < today) === (b.date < today) ? a.date.localeCompare(b.date) : a.date < today ? -1 : 1);
  // Cards shrink automatically as appointments grow (and as the widget
  // narrows): 3 large · 4 medium · 5–6 compact in 2 rows · 7–9 smallest ·
  // beyond 9 the last slot becomes a «+N» card to the full calendar.
  // Total widget height stays the fixed large-card height; the day grid
  // (1fr) absorbs the difference. Full info always in the hover tooltip.
  const layout = w => {
    const n = pool.length;
    if (!n) return { show: 0, cols: 3, size: 'lg', more: 0 };
    if (n <= 3) return { show: n, cols: w < 430 ? Math.min(n, 2) : n, size: w < 430 ? 'md' : 'lg', more: 0 };
    if (n === 4) return { show: 4, cols: w < 440 ? 2 : 4, size: 'md', more: 0 };
    if (n <= 6) return { show: n, cols: w < 430 ? 2 : 3, size: 'sm', more: 0 };
    const show = Math.min(n, 9);
    return { show: n > 9 ? 8 : show, cols: w < 480 ? 3 : 5, size: 'xs', more: n > 9 ? n - 8 : 0 };
  };
  const card = e => {
    const amt = e.remaining ?? e.amount;
    const sub = [greg(e.date).slice(5), e.party || e.title || e.number].filter(Boolean).join(' · ');
    return html`<button type="button" class="mini-card ${e.date < today ? 'overdue' : ''}" data-route="${e.route}" data-ctip="${eventTip(e)}" style="--ev:${raw(eventColor(e))}">
      <span class="mini-card-t"><i></i><span class="ellipsis">${typeLabel(e.type)}</span>${e.date < today ? html`<span class="mini-card-od">${t('cal.overdue')}</span>` : ''}</span>
      <b class="mono ellipsis">${amt != null ? html`${fmtMoney(amt)} <small>${t('app.currency')}</small>` : (e.party || e.title || chipLabel(e))}</b>
      <span class="mini-card-s ellipsis">${sub}</span></button>`;
  };
  const cardsHtml = w => {
    const L = layout(w || 640);
    if (!L.show) return html`<div class="mini-cards"><div class="mini-card none">${t('cal.no_events')}</div></div>`;
    const more = L.more ? html`<button type="button" class="mini-card more" data-route="/calendar"><b class="mono">+${L.more}</b><span class="mini-card-s ellipsis">${t('cal.title')}</span></button>` : '';
    return html`<div class="mini-cards sz-${L.size}" style="--mc-cols:${L.cols}">${pool.slice(0, L.show).map(card)}${more}</div>`;
  };
  host.innerHTML = String(html`<div class="mini-cal">
    <div data-mini-cards>${cardsHtml(host.clientWidth)}</div>
    <div class="cal-wd mini">${Array.from({ length: 7 }, (_, i) => html`<span>${new Intl.DateTimeFormat(getLang() === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 27 + i)))}</span>`)}</div>
    <div class="mini-days">${days.map(date => { const evs = byDate[date] || []; const e0 = evs[0]; return html`<button type="button" class="mini-day ${date === today ? 'today' : ''} ${date.slice(0, 7) !== today.slice(0, 7) ? 'out' : ''}" data-date="${date}" data-ctip="${dateTip(date, evs)}" aria-label="${greg(date)}">
      <span class="mini-dh"><b class="mono">${+date.slice(8, 10)}</b><span class="mini-hijri">${hijri(date, getLang()).split(' ')[0]}</span></span>
      ${e0 ? html`<span class="mini-chip" style="--ev:${raw(eventColor(e0))}"><span class="ellipsis">${e0.type === 'holiday' || e0.type === 'task' ? chipLabel(e0) : shortLabel(e0.type)}</span>${evs.length > 1 ? html`<b class="mono">+${evs.length - 1}</b>` : ''}</span>` : ''}</button>`; })}</div>
  </div>`);
  host.addEventListener('click', e => {
    const ev = e.target.closest('[data-route]'); if (ev) return go(ev.dataset.route);
    const day = e.target.closest('[data-date]'); if (day) go('/calendar?date=' + day.dataset.date);
  });
  // re-shrink/grow cards when the widget is resized/moved (S/M/L, window)
  if (typeof ResizeObserver !== 'undefined' && pool.length) {
    let sig = '';
    const ro = new ResizeObserver(() => {
      if (!host.isConnected) return ro.disconnect();
      const L = layout(host.clientWidth || 640); const s = `${L.show}/${L.cols}/${L.size}/${L.more}`;
      if (s === sig) return; sig = s;
      const box = host.querySelector('[data-mini-cards]'); if (box) box.innerHTML = String(cardsHtml(host.clientWidth));
    });
    ro.observe(host);
  }
}
