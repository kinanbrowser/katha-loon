// Shared page pieces: page header, attachments card, journal & audit cards, print dialog, filters.
import { html, raw, el, $, $$, esc } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang, isRtl as isRtlNow } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can, S } from '../lib/state.js';
import { btn, chip, overlay, toast, seg, busy, money } from '../lib/ui.js';
import { previewDoc } from '../lib/preview.js';
import { rangeField } from '../lib/kit.js';
export const readPeriod = (node, per) => { const w = node.closest('[data-period]'); if (!w) return false; for (const k of ['from', 'to']) { const i = w.querySelector(`[name=${k}]`); if (i) per[k] = i.value; } return true; };
import { fmtMoney, dateTime, dateTimeShort, greg, todayISO, monthStart, addDays } from '../lib/fmt.js';

export function pageHead({ crumbs = [], title, no, status, actions = '', titleCls = '' }) {
  return html`<div class="page-h"><div>${crumbs.length ? html`<div class="crumb">${crumbs.map((c, i) => html`${i ? raw(ic('chev-right', 'sm')) : ''}${c.href ? html`<a href="#${c.href}">${c.label}</a>` : html`<span>${c.label}</span>`}`)}</div>` : ''}
  <h1 class="${titleCls}">${title}${no ? html`<span class="no mono">${no}</span>` : ''}${status || ''}</h1></div><div class="actions">${actions}</div></div>`;
}

export function journalCard(entries) {
  if (!entries || !entries.length) return '';
  const L = getLang();
  return html`<div class="card"><div class="card-h"><h3>${raw(ic('book', 'sm'))}${t('common.ledger')}</h3></div><div class="card-b">${entries.map(e => html`<div class="entry"><div class="eh"><span class="mono">#${e.id} · ${greg(e.date)}</span><span>${e.is_reversal ? html`<span class="chip danger">${t('status.cancelled')}</span>` : html`<span class="chip success">${t('status.posted')}</span>`}</span></div>
    <table class="t"><thead><tr><th>${t('common.account')}</th><th class="n">${t('common.debit')}</th><th class="n">${t('common.credit')}</th></tr></thead><tbody>${e.lines.map(l => html`<tr><td><span class="mono faint">${l.code}</span> ${L === 'en' ? l.name_en : l.name_ar}</td><td class="n">${l.debit ? fmtMoney(l.debit) : '—'}</td><td class="n">${l.credit ? fmtMoney(l.credit) : '—'}</td></tr>`)}</tbody></table></div>`)}</div></div>`;
}

const ACTIONS = { create: 'common.new', update: 'common.edit', post: 'common.post', cancel: 'common.cancel', delete_draft: 'common.delete', reissue: 'common.reissue', attach: 'common.attachments', status: 'common.status', convert: 'qt.convert', update_line: 'pr.edit_line' };
/** Status / history timeline: dot + line on the start side; each entry = head row + muted meta row (user · date time). */
export function statusPair(from, to) {
  const arrow = raw(ic(isRtlNow() ? 'arrow-left' : 'arrow-right', 'sm'));
  return html`<span class="tl-pair">${from ? html`${chip(from)}<span class="tl-arr" aria-hidden="true">${arrow}</span>` : ''}${chip(to)}</span>`;
}
export function timeline(items) {
  return html`<ol class="tl">${items.map(x => html`<li class="tl-ev"><span class="tl-dot" aria-hidden="true"></span><div class="tl-body"><div class="tl-head">${x.head}</div><div class="tl-meta"><span>${x.user || '—'}</span><span class="tl-sep">·</span><span class="mono nw">${dateTimeShort(x.ts, getLang())}</span>${x.note ? html`<span class="tl-sep">·</span><span class="tl-note">${x.note}</span>` : ''}</div></div></li>`)}</ol>`;
}
/** Horizontal status track (work orders): nodes on a line, flows with the page direction, scrolls sideways when long. */
export function statusTrack(log) {
  const rows = [...log].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  return html`<div class="ht-wrap" data-ht><ol class="ht">${rows.map((l, i) => html`<li class="ht-n${i === rows.length - 1 ? ' cur' : ''}"><div class="ht-top">${chip(l.to_status)}</div><span class="ht-dot" aria-hidden="true"></span><div class="ht-meta"><span class="nw">${l.user_name || '—'}</span><span class="mono nw">${dateTimeShort(l.ts, getLang())}</span>${l.note ? html`<span class="ht-note" data-tip="${l.note}">${l.note}</span>` : ''}</div></li>`)}</ol></div>`;
}
/** Scroll a status track to its latest node and toggle edge fades. */
export function wireTrack(root) {
  for (const w of root.querySelectorAll('[data-ht]')) {
    const upd = () => { const max = w.scrollWidth - w.clientWidth; const x = Math.abs(w.scrollLeft); w.classList.toggle('fade-s', x > 2); w.classList.toggle('fade-e', max - x > 2); };
    const last = w.querySelector('.ht-n:last-child'); if (last) w.scrollLeft = isRtlNow() ? -(w.scrollWidth) : w.scrollWidth;
    w.addEventListener('scroll', upd, { passive: true }); requestAnimationFrame(upd);
  }
}
export function auditCard(audit) {
  if (!audit || !audit.length) return '';
  return html`<div class="card"><div class="card-h"><h3>${raw(ic('clock', 'sm'))}${t('common.history')}</h3></div><div class="card-b">${timeline(audit.map(a => {
    let det = '', pair = ''; try { const d = JSON.parse(a.details || '{}'); if (d.from && d.to) pair = statusPair(d.from, d.to); else det = d.reason || d.number || ''; } catch (_) { /* */ }
    return { head: html`<b>${t(ACTIONS[a.action] || 'common.edit')}</b>${pair}`, user: a.user_name, ts: a.ts, note: det };
  }))}</div></div>`;
}

/** Attachments card for an entity; returns element wired with add/open/remove. */
export async function attachmentsCard(entity, id, { editable }) {
  const box = el(html`<div class="card box-card"><div class="sec-t">${raw(ic('clip', 'sm'))}${t('common.attachments')} <span class="badge-n mono" style="margin-inline-start:auto">0</span></div><div class="col" data-list></div></div>`);
  const load = async () => {
    const list = id ? await call('att.list', { entity, id }) : [];
    $('.badge-n', box).textContent = list.length;
    $('[data-list]', box).innerHTML = String(html`${editable && id ? html`<button type="button" class="drop" data-add><span class="ico">${raw(ic('upload', 'sm'))}</span><div><b style="color:var(--text);font-weight:600">${t('common.drop_files')}</b><div class="hint">${t('common.drop_hint')}</div></div></button>` : ''}
      ${list.map(a => html`<div class="att"><span class="ico ${a.mime === 'application/pdf' ? 'pdf' : ''}">${raw(ic(a.mime === 'application/pdf' ? 'file' : 'image', 'sm'))}</span><div class="grow"><b class="ellipsis" data-open="${a.id}" title="${t('common.open')}">${a.filename}</b><small class="mono">${Math.max(1, Math.round(a.size / 1024))} KB</small></div>${editable ? html`<button class="btn btn-ghost btn-sm btn-icon" style="border:0" data-rm="${a.id}" title="${t('common.remove')}">${raw(ic('x', 'sm'))}</button>` : ''}</div>`)}
      ${!list.length && !(editable && id) ? html`<span class="hint">${t('common.no_data')}</span>` : ''}`);
  };
  box.addEventListener('click', async e => {
    try {
      if (e.target.closest('[data-add]')) { const r = await call('att.add', { entity, id }); if (r) { toast('success', t('common.saved')); load(); } }
      const o = e.target.closest('[data-open]'); if (o) await call('att.open', { id: +o.dataset.open });
      const r = e.target.closest('[data-rm]'); if (r) { await call('att.remove', { id: +r.dataset.rm }); load(); }
    } catch (err) { toast('error', errMsg(err)); }
  });
  await load();
  return box;
}

/** Print: opens the in-app preview (exact PDF, zoom, pages, language/paper switches, Print / Save PDF). */
export function printDialog(kind, { id, params, voucher, thermal, title, name } = {}) {
  return previewDoc({ kind, id, params, voucher, thermal, title, name });
}

/** Period filter presets */
export function periodBar(from, to) {
  return html`<div class="row" data-period>${rangeField(from, to)}</div>`;
}
export const defaultFrom = () => monthStart(addDays(todayISO(), -150));
export { money };

/** Drawer with a form; onSubmit(values, formEl) may throw API errors (shown on fields). */
import { wireForm as _wire, readForm as _read, showError as _showErr } from '../lib/ui.js';
export function formDrawer({ title, icon, body, submitLabel, onSubmit, size }) {
  const form = el(html`<form novalidate autocomplete="off" class="stack">${body}<button type="submit" hidden></button></form>`);
  _wire(form);
  const foot = el(html`<div style="display:contents">${btn(t('common.cancel'), { kind: 'ghost', act: 'x' })}${btn(submitLabel || t('common.save'), { kind: 'primary', icon: 'save', act: 'ok' })}</div>`);
  const o = overlay({ title, icon, body: form, foot, drawer: true, size });
  const submit = async () => { const b = foot.querySelector('[data-act=ok]'); await busy(b, async () => { try { await onSubmit(_read(form), form); o.close(); } catch (e) { _showErr(form, e); } }); };
  form.onsubmit = e => { e.preventDefault(); submit(); };
  foot.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (!a) return; if (a.dataset.act === 'x') o.close(); else submit(); });
  return o;
}
