// Manual journal entry editor: balanced lines (account picker, debit/credit, memo), live difference, save / post, preview.
import { html, raw, $, $$ } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { can } from '../lib/state.js';
import { btn, chip, field, input, check, dateInput, wireForm, readForm, showError, toast, busy, confirmDialog } from '../lib/ui.js';
import { comboField } from '../lib/kit.js';
import { fmtMoney, parseMoney, todayISO } from '../lib/fmt.js';
import { sortable } from '../lib/dnd.js';
import { nf } from '../lib/numflow.js';
import { pageHead, journalCard, auditCard, printDialog } from './common.js';

export async function render(host, ctx) {
  const isNew = ctx.params[0] === 'new';
  const d = isNew ? { date: todayISO(), status: 'draft', lines: [{}, {}] } : await call('docs.get', { type: 'journal', id: +ctx.params[0] });
  const accs = await call('accounts.postable', {}); const nm = a => (getLang() === 'en' ? a.name_en || a.name_ar : a.name_ar);
  const opts = accs.map(a => ({ value: a.id, label: `${a.code} — ${nm(a)}` }));
  const ro = !(d.status === 'draft' && can('journals', isNew ? 'create' : 'edit')); let dirty = false;
  let lines = (d.lines || []).map(l => ({ account_id: l.account_id, debit: l.debit || 0, credit: l.credit || 0, memo: l.memo || '' }));
  const row = (l, i) => html`<tr class="ln" data-i="${i}"><td class="gripc">${ro ? html`<span class="faint mono">${i + 1}</span>` : html`<button type="button" class="grip" aria-label="${t('inv.drag')}">${raw(ic('grip', 'sm'))}</button>`}</td>
    <td>${comboField('a_' + i, l.account_id || '', { options: opts, disabled: ro, placeholder: t('jv.pick_account') })}</td>
    <td style="width:150px"><input class="input mono num" name="debit" value="${l.debit ? fmtMoney(l.debit) : ''}" dir="ltr" inputmode="decimal" placeholder="0.00"${ro ? raw(' disabled') : ''}></td>
    <td style="width:150px"><input class="input mono num" name="credit" value="${l.credit ? fmtMoney(l.credit) : ''}" dir="ltr" inputmode="decimal" placeholder="0.00"${ro ? raw(' disabled') : ''}></td>
    <td><input class="input" name="lmemo" value="${l.memo}"${ro ? raw(' disabled') : ''}></td><td class="act">${ro ? '' : html`<button type="button" class="btn btn-icon btn-ghost btn-sm" data-rm title="${t('common.remove')}">${raw(ic('x', 'sm'))}</button>`}</td></tr>`;
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: t('nav.journals'), href: '/journals' }, { label: d.number || t('common.new') }], title: t('doctypes.journal'), no: d.number || '', status: chip(d.status),
    actions: html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${d.id && can('journals', 'print') ? btn(t('pv2.preview'), { icon: 'printer', act: 'print' }) : ''}${d.status === 'posted' && can('journals', 'cancel') ? btn(t('common.cancel_doc'), { kind: 'danger', icon: 'x', act: 'cancel' }) : ''}${!ro ? btn(t('common.save_draft'), { icon: 'save', act: 'save' }) : ''}${!ro && can('journals', 'post') ? btn(t('common.save_post'), { kind: 'primary', icon: 'check', act: 'post' }) : ''}` })}
  <div class="col" style="gap:var(--s4)"><form class="card" data-form novalidate><div class="card-b grid4">${field(t('common.date'), dateInput('date', d.date, { disabled: ro }), { req: true })}${field(t('jv.ref'), input('ref', d.ref || '', { disabled: ro, attrs: 'dir="ltr"' }))}${field(t('jv.memo'), input('memo', d.memo || '', { disabled: ro }), { req: true, cls: 'span2' })}${check('is_opening', !!d.is_opening, t('jv.opening'), { disabled: ro })}</div></form>
  <div class="card" data-lc><div class="tbl-wrap lines-wrap" data-skip><table class="t lines"><thead><tr><th style="width:34px"></th><th>${t('common.account')}</th><th class="n">${t('common.debit')}</th><th class="n">${t('common.credit')}</th><th>${t('jv.line_memo')}</th><th style="width:40px"></th></tr></thead><tbody data-l>${lines.map(row)}</tbody></table></div>
    ${ro ? '' : html`<button type="button" class="lines-add" data-add>${raw(ic('plus', 'sm'))}<span>${t('common.add_line')}</span></button>`}<div class="totals2" data-tot style="margin:var(--s3) var(--s5) var(--s4) auto;max-width:360px"></div></div>
  ${journalCard(d.entries)}${auditCard(d.audit)}</div>`);
  const form = $('[data-form]', host), tb = $('[data-l]', host), card = $('[data-lc]', host);
  const read = () => { $$('tr[data-i]', tb).forEach(tr => { const l = lines[+tr.dataset.i]; l.account_id = +tr.querySelector('input[type=hidden]').value || null; l.debit = parseMoney(tr.querySelector('[name=debit]').value) || 0; l.credit = parseMoney(tr.querySelector('[name=credit]').value) || 0; l.memo = tr.querySelector('[name=lmemo]').value; }); };
  const tot = () => { read(); const dr = lines.reduce((a, l) => a + l.debit, 0), cr = lines.reduce((a, l) => a + l.credit, 0);
    $('[data-tot]', host).innerHTML = String(html`<div class="r"><span class="muted">${t('common.debit')}</span><b class="mono">${raw(nf(dr, 'jv.dr'))}</b></div><div class="r"><span class="muted">${t('common.credit')}</span><b class="mono">${raw(nf(cr, 'jv.cr'))}</b></div><div class="r g ${dr === cr ? '' : 'bad'}"><span>${dr === cr ? t('jv.balanced') : t('jv.difference')}</span><span class="mono">${raw(nf(Math.abs(dr - cr), 'jv.diff'))}</span></div>`); };
  const redraw = () => { tb.innerHTML = String(html`${lines.map(row)}`); tot(); };
  if (!ro) {
    wireForm(form, () => { dirty = true; });
    tb.addEventListener('input', e => { const i = e.target; if (i.name === 'debit' && i.value) i.closest('tr').querySelector('[name=credit]').value = ''; if (i.name === 'credit' && i.value) i.closest('tr').querySelector('[name=debit]').value = ''; dirty = true; tot(); });
    tb.addEventListener('change', () => { dirty = true; tot(); });
    card.addEventListener('click', e => { if (e.target.closest('[data-add]')) { read(); lines.push({ debit: 0, credit: 0, memo: '' }); redraw(); dirty = true; } const r = e.target.closest('[data-rm]'); if (r) { read(); lines.splice(+r.closest('tr').dataset.i, 1); if (lines.length < 2) lines.push({ debit: 0, credit: 0, memo: '' }); redraw(); dirty = true; } });
    sortable([tb], { item: 'tr', handle: '.grip', onDrop: ({ order }) => { read(); lines = order.map(tr => lines[+tr.dataset.i]); redraw(); dirty = true; } });
  }
  tot();
  const save = async (post, b) => { read(); const v = readForm(form); const data = { id: d.id, date: v.date, ref: v.ref, memo: v.memo, is_opening: !!v.is_opening, lines: lines.filter(l => l.account_id && (l.debit || l.credit)) };
    await busy(b, async () => { try { const r = await call(post ? 'docs.saveAndPost' : 'docs.save', { type: 'journal', data }); dirty = false; toast('success', t('common.saved')); ctx.go('/journals/' + (r && r.id || r || d.id)); } catch (e) { showError(form, e); } }); };
  host.addEventListener('click', async e => { const a = e.target.closest('.page-h [data-act]'); if (!a) return; const k = a.dataset.act;
    if (k === 'back') ctx.go('/journals'); if (k === 'save') save(false, a); if (k === 'post') save(true, a); if (k === 'print') printDialog('journal', { id: d.id });
    if (k === 'cancel') { const reason = await confirmDialog({ title: t('common.cancel_doc'), body: t('confirm.cancel_body'), tone: 'danger', icon: 'alert', reason: true, ok: t('common.yes_cancel') }); if (!reason) return; try { await call('docs.cancel', { type: 'journal', id: d.id, reason: typeof reason === 'string' ? reason : '' }); ctx.go('/journals/' + d.id); } catch (err) { toast('error', errMsg(err)); } } });
  return { isDirty: () => dirty, onSave: () => !ro && save(false, $('[data-act=save]', host)), onPrint: () => d.id && printDialog('journal', { id: d.id }) };
}
