// Notifications center: derived live from real records (no stored/fake alerts).
// Read state + category toggles persist per user in localStorage (same prefs style as grids).
import { html, raw, el } from './dom.js';
import { ic } from './icons.js';
import { t } from './i18n.js';
import { call } from './api.js';
import { S, can, prefs } from './state.js';
import { fmtMoney, fmtQty } from './fmt.js';
import { float } from './float.js';
import { toast } from './ui.js';

const key = () => 'notify.' + (S.user?.id ?? 'anon');
export const notifyPrefs = () => ({ read: [], cats: { wo: true, inv: true, stock: true, task: true, pay: true }, seen: null, ...prefs.get(key(), {}) });
const save = p => prefs.set(key(), p);
let items = [], firstLoad = true;

export async function refreshNotifications(go) {
  const p = notifyPrefs(), today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), out = [];
  try {
    if (p.cats.wo && can('work_orders', 'view')) for (const w of await call('wo.list', {})) {
      if (['delivered', 'cancelled'].includes(w.status) || !w.due_date) continue;
      if (w.due_date < today) out.push({ id: 'wo' + w.id + w.due_date, cat: 'wo', icon: 'clock', tone: 'danger', title: t('notify.wo_overdue'), detail: `${w.number} · ${w.title || ''}`, time: w.due_date, route: '/work-orders/' + w.id });
      else if (w.due_date <= soon) out.push({ id: 'wod' + w.id + w.due_date, cat: 'wo', icon: 'calendar', tone: 'warning', title: t('notify.wo_due'), detail: `${w.number} · ${w.title || ''}`, time: w.due_date, route: '/work-orders/' + w.id });
    }
    if (p.cats.inv && can('invoices', 'view')) for (const r of await call('docs.list', { type: 'invoice', filters: {} }))
      if (r.pay_status === 'overdue') out.push({ id: 'inv' + r.id, cat: 'inv', icon: 'invoice', tone: 'danger', title: t('notify.inv_overdue'), detail: `${r.number} · ${r.buyer_name || ''} · ${t('notify.remaining')} ${fmtMoney(r.remaining)}`, time: r.due_date || r.date, route: '/invoices/' + r.id });
    if (p.cats.stock && can('products', 'view')) for (const r of await call('products.list', { low: true }))
      out.push({ id: 'stk' + r.id, cat: 'stock', icon: 'alert', tone: 'warning', title: t('notify.low_stock'), detail: `${r.name_ar || r.name_en || r.sku} · ${fmtQty(r.stock_qty)} / ${fmtQty(r.min_stock)}`, time: today, route: '/products/' + r.id });
    if (p.cats.task || p.cats.pay) for (const e of await call('calendar.alerts')) {
      const isTask = e.type === 'task' || e.type === 'appointment';
      if (isTask && !p.cats.task) continue;
      if (!isTask && !p.cats.pay) continue;
      if (e.type === 'work_order_due' || e.type === 'invoice_due') continue; // already covered above
      const overdue = e.date < today;
      out.push({ id: 'cal' + e.key, cat: isTask ? 'task' : 'pay', icon: isTask ? 'check-circle' : 'calendar',
        tone: overdue ? 'danger' : 'warning',
        title: t(isTask ? (overdue ? 'notify.task_overdue' : 'notify.task_due') : e.type === 'vat_return' ? 'cal.t_vat_return' : e.type === 'salary_due' ? 'notify.salary_due' : overdue ? 'notify.pay_overdue' : 'notify.pay_due'),
        detail: `${t('cal.t_' + e.type)}${e.number ? ' · ' + e.number : ''}${e.party ? ' · ' + e.party : ''}${e.note ? ' · ' + String(e.note).slice(0, 60) : ''}`,
        time: e.date, route: e.route });
    }
  } catch (_) { /* offline/perm: keep previous */ return items; }
  items = out.sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const ids = items.map(i => i.id);
  if (!firstLoad && p.seen) { const fresh = items.filter(i => !p.seen.includes(i.id)); if (fresh.length) toast('info', `${t('notify.new_alert')}: ${fresh[0].title}`); }
  firstLoad = false; save({ ...p, seen: ids, read: p.read.filter(id => ids.includes(id)) });
  paintBadge(); return items;
}
const rel = d => { if (!d) return ''; const n = Math.round((new Date(d) - new Date(new Date().toISOString().slice(0, 10))) / 864e5);
  return n === 0 ? t('notify.today') : n === -1 ? t('notify.yesterday') : n < 0 ? t('notify.days_ago', { n: -n }) : t('notify.in_days', { n }); };
const unread = () => { const r = notifyPrefs().read; return items.filter(i => !r.includes(i.id)).length; };
function paintBadge() { const b = document.querySelector('[data-notify-badge]'); if (b) { const n = unread(); b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); } }

export function openNotifications(anchor, go) {
  document.querySelectorAll('.notify-panel').forEach(m => m.remove());
  const p = notifyPrefs();
  const panel = el(html`<div class="menu notify-panel" role="dialog" aria-label="${t('notify.title')}">
    <div class="np-h"><b>${t('notify.title')}</b>${unread() ? html`<span class="chip sent">${t('notify.new', { n: unread() })}</span>` : ''}<span class="grow"></span>${items.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-all>${t('notify.mark_all')}</button>` : ''}</div>
    <div class="np-list">${items.length ? items.map(i => html`<button type="button" class="np-it ${p.read.includes(i.id) ? '' : 'unread'}" data-id="${i.id}" data-route="${i.route}"><span class="np-ic ${i.tone}">${raw(ic(i.icon, 'sm'))}</span><span class="grow"><b>${i.title}</b><small>${i.detail}</small><span class="np-act">${t('notify.view_' + i.cat)}</span></span><span class="faint xs">${rel(i.time)}</span>${p.read.includes(i.id) ? '' : html`<i class="np-dot"></i>`}</button>`) : html`<div class="np-empty">${raw(ic('bell'))}<span>${t('notify.empty')}</span></div>`}</div></div>`);
  document.body.append(panel);
  const stop = float(anchor, panel, { placement: 'bottom-end', gap: 6, fitHeight: true });
  const close = () => { stop(); panel.remove(); document.removeEventListener('mousedown', out, true); };
  const out = e => { if (!panel.contains(e.target) && !anchor.contains(e.target)) close(); };
  document.addEventListener('mousedown', out, true);
  panel.addEventListener('click', e => {
    if (e.target.closest('[data-all]')) { const q = notifyPrefs(); save({ ...q, read: items.map(i => i.id) }); paintBadge(); close(); return; }
    const it = e.target.closest('[data-route]'); if (!it) return;
    const q = notifyPrefs(); if (!q.read.includes(it.dataset.id)) save({ ...q, read: [...q.read, it.dataset.id] });
    paintBadge(); close(); go(it.dataset.route);
  });
}
