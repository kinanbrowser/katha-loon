// Generic accounting document pages: receipts, payments, expenses, advances, transfers, openings, supplier bills.
import { html, raw, el, $, $$, esc, debounce } from '../lib/dom.js';
import { ic } from '../lib/icons.js';
import { t, getLang } from '../lib/i18n.js';
import { call, errMsg } from '../lib/api.js';
import { S, can } from '../lib/state.js';
import { btn, chip, field, input, textarea, select, moneyInput, dateInput, check, seg, wireForm, readForm, showError, facet, table, skeletonRows, emptyState, confirmDialog, toast, busy, money, dateCell, sumbar } from '../lib/ui.js';
import { fmtMoney, todayISO, curPeriod, splitInclusive, divRound, monthName, greg } from '../lib/fmt.js';
import { pageHead, journalCard, auditCard, printDialog, attachmentsCard, periodBar, defaultFrom } from './common.js';
import { DOC_ROUTE } from '../nav.js';
import { nf } from '../lib/numflow.js';
import { appointmentSection } from '../lib/cal.js';
const MODULE = { receipt: 'receipts', payment: 'payments', expense: 'expenses', bill: 'suppliers', transfer: 'cashboxes', opening: 'cashboxes', advance: 'advances' };
const TITLE = { receipt: 'rv.doc', payment: 'pv.doc', expense: 'ex.doc', bill: 'sup.bill', transfer: 'cb.transfer', opening: 'cb.opening', advance: 'adv.doc' };
const LIST_TITLE = { receipt: 'rv.title', payment: 'pv.title', expense: 'ex.title', advance: 'adv.title', bill: 'sup.bills' };
const NEW_LABEL = { bill: 'sup.new_bill' };
const LIST_ROUTE = { receipt: '/receipts', payment: '/payments', expense: '/expenses', advance: '/advances', transfer: '/cashboxes', opening: '/cashboxes', bill: '/suppliers' };
const ATT_ENTITY = { receipt: 'receipt', payment: 'payment', expense: 'expense', bill: 'bill' };
const METHODS = () => ['cash', 'transfer', 'mada', 'cheque'].map(v => ({ value: v, label: t('methods.' + v) }));
const words = h => { try { return h > 0 ? amountWords(h) : ''; } catch (_) { return ''; } };
let amountWords = () => '';
import('../lib/words.js').then(m => { amountWords = h => (getLang() === 'en' ? m.amountToEnglish(h) : m.amountToArabic(h)); });

// ------------------------------------------------------------------ LIST
const LIST_COLS = {
  receipt: () => [
    { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` },
    { label: t('common.date'), render: r => dateCell(r.date) },
    { label: t('rv.received_from'), cls: 'wrap-sm', render: r => html`<b class="b">${r.received_from}</b>${r.wo_number ? html`<div class="faint xs mono">${r.wo_number}</div>` : ''}` },
    { label: t('common.memo'), cls: 'muted-cell wrap-cell', render: r => r.memo || '—' },
    { label: t('common.box'), cls: 'wrap-sm', render: r => r.box_name },
    { label: t('common.method'), render: r => t('methods.' + r.method) },
    { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` },
    { label: t('common.status'), render: r => chip(r.status) }],
  payment: () => [
    { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` },
    { label: t('common.date'), render: r => dateCell(r.date) },
    { label: t('pv.paid_to'), cls: 'wrap-sm', render: r => html`<b class="b">${r.paid_to}</b>` },
    { label: t('pv.purpose'), render: r => t('pv.p_' + r.purpose) },
    { label: t('common.memo'), cls: 'muted-cell wrap-cell', render: r => r.memo || '—' },
    { label: t('common.box'), cls: 'wrap-sm', render: r => r.box_name },
    { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` },
    { label: t('common.status'), render: r => chip(r.status) }],
  expense: () => [
    { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` },
    { label: t('common.date'), render: r => dateCell(r.date) },
    { label: t('common.category'), render: r => (getLang() === 'en' ? r.cat_en : r.cat_ar) },
    { label: t('ex.vendor'), cls: 'wrap-sm', render: r => r.vendor || r.supplier_name || '—' },
    { label: t('common.memo'), cls: 'muted-cell wrap-cell', render: r => r.memo || '—' },
    { label: t('ex.pay_mode'), cls: 'wrap-sm', render: r => (r.pay_mode === 'box' ? r.box_name : html`${t('ex.pm_supplier')}`) },
    { label: t('common.vat'), n: 1, render: r => (r.vat ? fmtMoney(r.vat) : '—') },
    { label: t('common.total'), n: 1, render: r => html`<span class="amt">${money(r.total)}</span>` },
    { label: t('common.status'), render: r => chip(r.status) }],
  bill: () => [
    { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` },
    { label: t('common.date'), render: r => dateCell(r.date) },
    { label: t('common.supplier'), cls: 'wrap-sm', render: r => html`<b class="b">${r.supplier_name}</b>` },
    { label: t('sup.ref_no'), render: r => (r.ref_no ? html`<span class="mono" dir="ltr">${r.ref_no}</span>` : '—') },
    { label: t('common.category'), render: r => (getLang() === 'en' ? r.cat_en : r.cat_ar) || '—' },
    { label: t('common.memo'), cls: 'muted-cell wrap-cell', render: r => r.memo || '—' },
    { label: t('common.vat'), n: 1, render: r => (r.vat ? fmtMoney(r.vat) : '—') },
    { label: t('common.total'), n: 1, render: r => html`<span class="amt">${money(r.total)}</span>` },
    { label: t('common.status'), render: r => chip(r.status) }],
  advance: () => [
    { label: t('common.number'), render: r => html`<span class="mono">${r.number || t('status.draft')}</span>` },
    { label: t('common.date'), render: r => dateCell(r.date) },
    { label: t('common.employee'), render: r => html`<b class="b">${r.employee_name}</b>` },
    { label: t('adv.installments'), render: r => html`<span class="mono">${r.installments} × ${fmtMoney(r.installment)}</span>` },
    { label: t('adv.start'), render: r => monthName(r.start_period, getLang()) },
    { label: t('common.amount'), n: 1, render: r => html`<span class="amt">${money(r.amount)}</span>` },
    { label: t('adv.remaining'), n: 1, render: r => (r.status === 'posted' ? html`<span class="${r.remaining ? 'b' : 'faint'} mono">${fmtMoney(r.remaining)}</span>` : '—') },
    { label: t('common.status'), render: r => chip(r.status) }],
};

export async function renderList(host, ctx) {
  const type = ctx.type; const mod = MODULE[type]; const route = LIST_ROUTE[type];
  const f = { q: '', status: '', from: ctx.query.from || '', to: ctx.query.to || '', box_id: '', ...(ctx.query.purpose ? { purpose: ctx.query.purpose } : {}) };
  const boxes = await call('boxes.list', { all: true });
  host.innerHTML = String(html`${pageHead({ title: t(LIST_TITLE[type]), actions: html`${can(mod, 'create') ? btn(t(NEW_LABEL[type] || LIST_TITLE[type].split('.')[0] + '.new'), { kind: 'primary', icon: 'plus', act: 'new' }) : ''}` })}
  <div class="card"><div class="toolbar">
    <div class="ibox"><span class="adorn">${raw(ic('search', 'sm'))}</span><input name="q" placeholder="${t('common.search')}…" aria-label="${t('common.search')}"></div>
    ${facet('status', t('common.status'), ['draft', 'posted', 'cancelled'].map(s => ({ value: s, label: t('status.' + s) })), '')}
    ${type !== 'advance' && type !== 'expense' && type !== 'bill' ? facet('box_id', t('common.box'), boxes.map(b => ({ value: b.id, label: b.name })), '') : ''}
    ${periodBar(f.from, f.to)}
  </div><div data-rows>${skeletonRows(8, 7)}</div><div data-sum></div></div>`);
  const rowsEl = $('[data-rows]', host), sumEl = $('[data-sum]', host);
  let rows = [];
  const load = async () => {
    rows = await call('docs.list', { type, filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')) });
    rowsEl.innerHTML = String(table(LIST_COLS[type](), rows, {
      acts: { edit: { fn: r => open(r.id), when: r => r.status === 'draft' }, open: { fn: r => open(r.id), when: r => r.status !== 'draft' }, print: { fn: r => printDialog(type, { id: r.id, voucher: true }), when: () => can(mod, 'print') } },
      rowAttrs: r => `class="click ${r.status === 'cancelled' ? 'is-cancelled' : ''}" data-id="${r.id}" tabindex="0"`,
      empty: emptyState(type === 'receipt' ? 'receipt-in' : type === 'payment' ? 'receipt-out' : type === 'expense' || type === 'bill' ? 'expense' : 'advance', t('common.no_results'), t('common.empty_hint')),
    }));
    const posted = rows.filter(r => r.status === 'posted');
    const tot = posted.reduce((s, r) => s + (r.amount ?? r.total), 0);
    sumEl.innerHTML = String(sumbar([[t('common.count'), html`<span class="mono">${rows.length}</span>`], [t('status.draft'), html`<span class="mono">${rows.filter(r => r.status === 'draft').length}</span>`], [t('status.cancelled'), html`<span class="mono">${rows.filter(r => r.status === 'cancelled').length}</span>`], [t('common.total') + ' (' + t('status.posted') + ')', money(tot), true]]));
  };
  const reload = debounce(() => load().catch(e => toast('error', errMsg(e))), 160);
  host.addEventListener('input', e => { if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  host.addEventListener('change', e => { if (e.target.name in f) { f[e.target.name] = e.target.value; reload(); } });
  const open = id => ctx.go(`${DOC_ROUTE[type]}/${id}`);
  host.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-id]'); if (tr) return open(tr.dataset.id);
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'new') ctx.go(`${DOC_ROUTE[type]}/new`);
  });
  host.addEventListener('keydown', e => { const tr = e.target.closest('tr[data-id]'); if (tr && e.key === 'Enter') open(tr.dataset.id); });
  await load();
  return { onNew: () => can(mod, 'create') && ctx.go(`${DOC_ROUTE[type]}/new`) };
}

// ------------------------------------------------------------------ EDITOR
const box = (st, id) => st.lists.boxes.find(b => String(b.id) === String(id));
function boxEffect(st, sign) {
  const b = box(st, st.d.box_id); const amt = st.d.amount > 0 ? st.d.amount : 0;
  if (!b) return '';
  const posted = st.doc && st.doc.status !== 'draft';
  const cur = posted ? b.balance - (st.doc.status === 'posted' ? sign * amt : 0) : b.balance;
  const after = cur + sign * amt;
  return html`<div class="card box-card"><div class="sec-t">${raw(ic('vault', 'sm'))}${t('rv.effect')}</div>
    <div class="bal"><span class="muted">${b.name} — ${t('rv.current')}</span><b class="mono">${fmtMoney(cur)}</b></div>
    <div class="bal"><span class="muted">${t('rv.this')}</span><b class="mono ${sign > 0 ? 'pos' : 'neg'}" dir="ltr">${fmtMoney(sign * amt, { sign: true })}</b></div>
    <div class="bal total ${after < 0 ? 'bad' : ''}"><span>${t('rv.after')}</span><b class="mono">${fmtMoney(after)} <span class="cur">${t('app.currency')}</span></b></div>
    ${after < 0 && !st.doc?.status?.match(/posted|cancelled/) ? html`<div class="notice ${S.settings.allow_negative_box ? 'warning' : 'danger'}">${raw(ic('alert', 'sm'))}<span>${t('errors.NEGATIVE_BOX', { box: b.name, balance: fmtMoney(after) })}</span></div>` : ''}</div>`;
}
const boxOptions = st => st.lists.boxes.filter(b => b.active || String(b.id) === String(st.d.box_id)).map(b => ({ value: b.id, label: `${b.name} — ${fmtMoney(b.balance)}` }));
function methodFields(st, ro) {
  const d = st.d;
  return html`${field(t('common.method'), seg('method', METHODS(), d.method || 'cash', { lg: true, disabled: ro }))}
   ${d.method === 'cheque' ? html`${field(t('common.cheque_no'), input('cheque_no', d.cheque_no, { disabled: ro, attrs: 'dir="ltr"' }), { req: true })}${field(t('common.cheque_date'), dateInput('cheque_date', d.cheque_date, { disabled: ro }), { req: true })}` : ''}
   ${d.method === 'transfer' || d.method === 'mada' ? field(t('common.bank_ref'), input('bank_ref', d.bank_ref, { disabled: ro, attrs: 'dir="ltr"' })) : ''}`;
}
const wordsBox = st => (st.d.amount > 0 ? html`<div class="span-all words" data-words>${raw(ic('pen', 'sm'))}<span>${words(st.d.amount)}</span></div>` : html`<div class="span-all" data-words></div>`);
const numberField = st => field(t('common.number'), html`<div class="ibox" style="background:var(--surface-2)"><input readonly value="${st.doc?.number || st.peek || ''}" dir="ltr" style="color:var(--text-2)"><span class="adorn">${raw(ic('lock', 'sm'))}</span></div>`, { hint: st.doc?.number ? '' : t('common.expected_no') });
const dateField = (st, ro) => field(t('common.date'), dateInput('date', st.d.date, { disabled: ro }), { req: true });
const memoField = (st, ro, req) => field(t('common.memo'), textarea('memo', st.d.memo, { disabled: ro }), { span: true, req });

// ---- receipts from customers: allocation of the amount to open invoices (FIFO helper) ----
let OPEN_CACHE = [];
const st_open = () => OPEN_CACHE;
async function loadOpen(st) {
  OPEN_CACHE = st.d.customer_id ? await call('customers.open', { customer_id: +st.d.customer_id, ...(st.doc && st.doc.id ? { exclude_receipt_id: st.doc.id } : {}) }).catch(() => []) : [];
  st.lists.open = OPEN_CACHE;
}
function customerAlloc(st, ro) {
  const d = st.d; const open = st.lists.open || [];
  const allocated = open.reduce((a, i) => a + (d['alloc_' + i.id] || 0), 0); const left = (d.amount || 0) - allocated;
  return html`${field(t('common.customer'), select('customer_id', (st.lists.customers || []).map(c => ({ value: c.id, label: c.name, sub: [c.code, c.phone, c.vat_no].filter(Boolean).join(' · ') })), d.customer_id, { empty: '', disabled: ro }), { req: true, span: true })}
  ${d.customer_id ? html`<div class="field span2" data-alloc><div class="row" style="justify-content:space-between"><label>${t('rv.alloc_title')}</label>${ro ? '' : html`<button type="button" class="btn btn-sm btn-ghost" data-autoalloc>${raw(ic('convert', 'sm'))}<span>${t('rv.alloc_auto')}</span></button>`}</div>
    ${open.length ? html`<div class="tbl-wrap"><table class="t"><thead><tr><th>${t('common.number')}</th><th>${t('common.date')}</th><th>${t('common.due_date')}</th><th class="n">${t('common.total')}</th><th class="n">${t('common.remaining')}</th><th class="n" style="width:150px">${t('rv.alloc_amount')}</th></tr></thead>
      <tbody>${open.map(i => html`<tr class="${i.due_date && i.due_date < todayISO() ? 'late' : ''}"><td class="mono">${i.number}</td><td>${dateCell(i.date)}</td><td>${i.due_date ? dateCell(i.due_date) : '—'}</td><td class="n mono">${fmtMoney(i.total)}</td><td class="n mono">${fmtMoney(i.remaining)}</td><td class="n">${moneyInput('alloc_' + i.id, d['alloc_' + i.id] || null, { disabled: ro })}</td></tr>`)}</tbody></table></div>
      <div class="row xs" style="justify-content:flex-end;gap:var(--s4);margin-top:var(--s15)"><span class="muted">${t('rv.alloc_total')} <b class="mono">${fmtMoney(allocated)}</b></span><span class="${left < 0 ? 'danger' : 'muted'}">${t('rv.alloc_left')} <b class="mono">${fmtMoney(left)}</b></span></div>`
    : html`<div class="hint">${t('rv.alloc_none')}</div>`}</div>` : ''}`;
}
function autoAllocate(st, root) {
  let left = st.d.amount || 0;
  for (const i of st.lists.open || []) { const a = Math.max(0, Math.min(left, i.remaining)); left -= a; const inp = root.querySelector(`[name="alloc_${i.id}"]`); if (inp) inp.value = a ? fmtMoney(a) : ''; st.d['alloc_' + i.id] = a; }
}
const CFG = {
  receipt: {
    needs: ['boxes', 'work_orders', 'employees', 'customers'], structural: ['source', 'method', 'employee_id', 'work_order_id', 'customer_id'],
    defaults: st => ({ source: st.query.customer_id ? 'customer' : 'income', customer_id: st.query.customer_id || '', ...(st.query.invoice_id && st.query.amount ? { ['alloc_' + st.query.invoice_id]: +st.query.amount } : {}), method: 'cash', box_id: S.settings.default_box_id || st.lists.boxes[0]?.id, work_order_id: st.query.work_order_id || '', amount: st.query.amount ? +st.query.amount : null }),
    form(st, ro) {
      const d = st.d; const src = d.source || 'income';
      const wo = st.lists.work_orders.find(w => String(w.id) === String(d.work_order_id));
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('rv.source'), seg('source', [{ value: 'customer', label: t('rv.src_customer') }, { value: 'income', label: t('rv.src_income') }, { value: 'employee', label: t('rv.src_employee') }, { value: 'capital', label: t('rv.src_capital') }], src, { lg: true, disabled: ro }), { span: true })}
      ${src === 'customer' ? customerAlloc(st, ro) : ''}
      ${src === 'customer' ? '' : src === 'employee' ? html`${field(t('common.employee'), select('employee_id', st.lists.employees.map(e => ({ value: e.id, label: `${e.name} — ${t('emp.adv_balance')} ${fmtMoney(e.adv_balance)}` })), d.employee_id, { empty: '', disabled: ro }), { req: true })}
         ${field(t('rv.advance'), select('advance_id', (st.lists.advances || []).map(a => ({ value: a.id, label: `${a.number} — ${t('adv.remaining')} ${fmtMoney(a.remaining)}` })), d.advance_id, { empty: t('common.optional'), disabled: ro }))}`
        : html`${field(t('rv.received_from'), html`<div class="ibox"><input name="received_from" value="${d.received_from || ''}"${ro ? raw(' disabled') : ''}><span class="adorn">${raw(ic('user', 'sm'))}</span></div>`, { span: true, req: !wo })}`}
      ${field(t('common.amount'), moneyInput('amount', d.amount, { big: true, disabled: ro }), { req: true, cls: 'amount' })}
      ${field(t('rv.box'), select('box_id', boxOptions(st), d.box_id, { empty: '', disabled: ro }), { req: true })}
      ${wordsBox(st)}
      ${methodFields(st, ro)}
      ${src === 'income' ? html`${field(t('common.work_order'), select('work_order_id', st.lists.work_orders.map(w => ({ value: w.id, label: `${w.number} · ${w.customer_name} — ${t('common.remaining')} ${fmtMoney(w.remaining)}` })), d.work_order_id, { empty: t('common.optional'), disabled: ro }), { hint: wo ? `${t('rv.wo_total')} ${fmtMoney(wo.total)} · ${t('common.paid')} ${fmtMoney(wo.paid)}` : '' })}` : ''}
      ${memoField(st, ro)}`;
    },
    side(st) {
      const d = st.d; const wo = st.lists.work_orders.find(w => String(w.id) === String(d.work_order_id));
      const amt = d.amount > 0 ? d.amount : 0;
      const woCard = wo ? (() => { const paidBefore = st.doc?.status === 'posted' ? wo.paid - amt : wo.paid; const after = wo.total - paidBefore - amt; return html`<div class="card box-card"><div class="sec-t">${raw(ic('orders', 'sm'))}${wo.number}</div><div class="bal"><span class="muted">${t('rv.wo_total')}</span><b class="mono">${fmtMoney(wo.total)}</b></div><div class="bal"><span class="muted">${t('common.paid')}</span><b class="mono">${fmtMoney(paidBefore)}</b></div><div class="bal total ${after < 0 ? 'bad' : ''}"><span>${t('rv.wo_after')}</span><b class="mono">${fmtMoney(after)}</b></div><div class="progress"><i style="width:${raw(String(Math.min(100, Math.round((paidBefore + amt) * 100 / Math.max(1, wo.total)))))}%"></i></div></div>`; })() : '';
      const vat = d.vat_included && d.source === 'income' && amt ? splitInclusive(amt, S.settings.vat_rate) : null;
      return html`${boxEffect(st, +1)}${woCard}`;
    },
    payload: d => ({ date: d.date, source: d.source, received_from: d.received_from, amount: d.amount, box_id: +d.box_id || null, method: d.method, cheque_no: d.cheque_no, cheque_date: d.cheque_date || null, bank_ref: d.bank_ref, work_order_id: d.source === 'income' ? +d.work_order_id || null : null, employee_id: d.source === 'employee' ? +d.employee_id || null : null, advance_id: d.source === 'employee' ? +d.advance_id || null : null, vat_included: d.source === 'income' && !!d.vat_included, memo: d.memo, ...(d.source === 'customer' ? { customer_id: +d.customer_id || null, allocations: (st_open(d)).map(i => ({ invoice_id: i.id, amount: d['alloc_' + i.id] || 0 })).filter(a => a.amount > 0) } : {}) }),
    async onStructural(st, name) { if (name === 'employee_id' && st.d.employee_id) st.lists.advances = await call('advances.open', { employee_id: +st.d.employee_id }); if ((name === 'customer_id' || name === 'source') && st.d.source === 'customer') await loadOpen(st); },
  },
  payment: {
    needs: ['boxes', 'suppliers', 'categories', 'unpaid'], structural: ['purpose', 'method', 'supplier_id', 'payroll_line_id'],
    defaults: st => ({ purpose: st.query.purpose || 'supplier', method: 'cash', box_id: S.settings.default_box_id || st.lists.boxes[0]?.id, supplier_id: st.query.supplier_id || '', payroll_line_id: st.query.payroll_line_id || '', amount: st.query.amount ? +st.query.amount : null }),
    form(st, ro) {
      const d = st.d; const p = d.purpose || 'supplier';
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('pv.purpose'), seg('purpose', ['supplier', 'salary', 'expense', 'capital'].map(v => ({ value: v, label: t('pv.p_' + v) })), p, { lg: true, disabled: ro }), { span: true })}
      ${p === 'supplier' ? field(t('common.supplier'), select('supplier_id', st.lists.suppliers.map(s => ({ value: s.id, label: `${s.name} — ${t('sup.balance')} ${fmtMoney(s.balance)}` })), d.supplier_id, { empty: '', disabled: ro }), { req: true, span: true }) : ''}
      ${p === 'salary' ? field(t('pv.payroll_line'), select('payroll_line_id', st.lists.unpaid.map(l => ({ value: l.id, label: `${monthName(l.period, getLang())} — ${l.name} — ${t('pv.salary_remaining')} ${fmtMoney(l.remaining)}` })), d.payroll_line_id, { empty: '', disabled: ro }), { req: true, span: true }) : ''}
      ${p === 'expense' ? field(t('common.category'), select('category_id', st.lists.categories.map(c => ({ value: c.id, label: getLang() === 'en' ? c.path_en || c.name_en : c.path_ar || c.name_ar })), d.category_id, { empty: '', disabled: ro }), { req: true }) : ''}
      ${p === 'expense' || p === 'capital' ? field(t('pv.paid_to'), input('paid_to', d.paid_to, { disabled: ro }), { req: true, span: p === 'capital' }) : ''}
      ${field(t('common.amount'), moneyInput('amount', d.amount, { big: true, disabled: ro }), { req: true })}
      ${field(t('pv.box'), select('box_id', boxOptions(st), d.box_id, { empty: '', disabled: ro }), { req: true })}
      ${wordsBox(st)}${methodFields(st, ro)}
      ${memoField(st, ro)}`;
    },
    side(st) {
      const d = st.d; const amt = d.amount > 0 ? d.amount : 0; let extra = '';
      if (d.purpose === 'supplier' && d.supplier_id) { const s = st.lists.suppliers.find(x => String(x.id) === String(d.supplier_id)); if (s) { const before = st.doc?.status === 'posted' ? s.balance + amt : s.balance; extra = html`<div class="card box-card"><div class="sec-t">${raw(ic('truck', 'sm'))}${s.name}</div><div class="bal"><span class="muted">${t('pv.supplier_due')}</span><b class="mono">${fmtMoney(before)}</b></div><div class="bal total"><span>${t('rv.after')}</span><b class="mono">${fmtMoney(before - amt)}</b></div></div>`; } }
      if (d.purpose === 'salary' && d.payroll_line_id) { const l = st.lists.unpaid.find(x => String(x.id) === String(d.payroll_line_id)); if (l) extra = html`<div class="card box-card"><div class="sec-t">${raw(ic('salary', 'sm'))}${l.name}</div><div class="bal"><span class="muted">${t('pr.net')}</span><b class="mono">${fmtMoney(l.net)}</b></div><div class="bal total ${l.remaining - amt < 0 ? 'bad' : ''}"><span>${t('pv.salary_remaining')}</span><b class="mono">${fmtMoney(l.remaining - amt)}</b></div></div>`; }
      return html`${boxEffect(st, -1)}${extra}`;
    },
    payload: d => ({ date: d.date, purpose: d.purpose, paid_to: d.paid_to, amount: d.amount, box_id: +d.box_id || null, method: d.method, cheque_no: d.cheque_no, cheque_date: d.cheque_date || null, bank_ref: d.bank_ref, supplier_id: d.purpose === 'supplier' ? +d.supplier_id || null : null, payroll_line_id: d.purpose === 'salary' ? +d.payroll_line_id || null : null, category_id: d.purpose === 'expense' ? +d.category_id || null : null, vat_included: d.purpose === 'expense' && !!d.vat_included, memo: d.memo }),
    async onStructural(st, name) { if (name === 'payroll_line_id') { const l = st.lists.unpaid.find(x => String(x.id) === String(st.d.payroll_line_id)); if (l && !st.d.amount) st.d.amount = l.remaining; } },
  },
  expense: {
    needs: ['boxes', 'suppliers', 'categories'], structural: ['pay_mode', 'method', 'with_vat', 'supplier_id'],
    defaults: st => ({ pay_mode: 'box', method: 'cash', with_vat: false, box_id: S.settings.default_box_id || st.lists.boxes[0]?.id, category_id: st.lists.categories[0]?.id }),
    totals(st) { const net = st.d.net > 0 ? st.d.net : 0; const vat = st.d.with_vat ? divRound(net * S.settings.vat_rate, 10000) : 0; return { net, vat, total: net + vat }; },
    form(st, ro) {
      const d = st.d;
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('common.category'), select('category_id', st.lists.categories.map(c => ({ value: c.id, label: getLang() === 'en' ? c.path_en || c.name_en : c.path_ar || c.name_ar })), d.category_id, { empty: '', disabled: ro }), { req: true })}
      ${field(t('ex.vendor'), input('vendor', d.vendor, { disabled: ro }))}
      ${field(t('ex.net'), moneyInput('net', d.net, { big: true, disabled: ro }), { req: true })}
      ${field(t('ex.ref_no'), input('ref_no', d.ref_no, { disabled: ro, attrs: 'dir="ltr"' }))}
      <div class="field span-all">${check('with_vat', d.with_vat, `${t('common.with_vat')} (${S.settings.vat_rate / 100}%)`, { disabled: ro })}</div>
      ${field(t('ex.pay_mode'), seg('pay_mode', [{ value: 'box', label: t('ex.pm_box') }, { value: 'supplier', label: t('ex.pm_supplier') }], d.pay_mode, { lg: true, disabled: ro }), { span: true })}
      ${d.pay_mode === 'supplier' ? field(t('common.supplier'), select('supplier_id', st.lists.suppliers.map(s => ({ value: s.id, label: s.name })), d.supplier_id, { empty: '', disabled: ro }), { req: true, span: true })
        : html`${field(t('common.box'), select('box_id', boxOptions(st), d.box_id, { empty: '', disabled: ro }), { req: true })}${field(t('common.method'), select('method', METHODS(), d.method, { disabled: ro }))}`}
      ${memoField(st, ro)}`;
    },
    side(st) {
      const x = CFG.expense.totals(st);
      const tot = html`<div class="card box-card"><div class="sec-t">${raw(ic('expense', 'sm'))}${t('common.total')}</div><div class="bal"><span class="muted">${t('ex.net')}</span><b class="mono">${raw(nf(x.net, 'ex.net'))}</b></div><div class="bal"><span class="muted">${t('ex.vat_amount')}</span><b class="mono">${raw(nf(x.vat, 'ex.vat'))}</b></div><div class="bal total"><span>${t('common.total')}</span><b class="mono">${raw(nf(x.total, 'ex.total'))} <span class="cur">${t('app.currency')}</span></b></div>${x.total ? html`<div class="words">${raw(ic('pen', 'sm'))}<span>${words(x.total)}</span></div>` : ''}</div>`;
      return html`${tot}${st.d.pay_mode === 'box' ? boxEffect({ ...st, d: { ...st.d, amount: x.total } }, -1) : ''}`;
    },
    payload: d => ({ date: d.date, category_id: +d.category_id || null, vendor: d.vendor, net: d.net, with_vat: !!d.with_vat, ref_no: d.ref_no, pay_mode: d.pay_mode, box_id: d.pay_mode === 'box' ? +d.box_id || null : null, supplier_id: d.pay_mode === 'supplier' ? +d.supplier_id || null : null, method: d.method, memo: d.memo }),
  },
  bill: {
    needs: ['suppliers', 'categories'], structural: ['with_vat', 'supplier_id'],
    defaults: st => ({ with_vat: true, supplier_id: st.query.supplier_id || '', category_id: st.lists.categories[0]?.id }),
    form(st, ro) {
      const d = st.d;
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('common.supplier'), select('supplier_id', st.lists.suppliers.map(s => ({ value: s.id, label: s.name })), d.supplier_id, { empty: '', disabled: ro }), { req: true })}
      ${field(t('sup.ref_no'), input('ref_no', d.ref_no, { disabled: ro, attrs: 'dir="ltr"' }))}
      ${field(t('common.category'), select('category_id', st.lists.categories.map(c => ({ value: c.id, label: getLang() === 'en' ? c.path_en || c.name_en : c.path_ar || c.name_ar })), d.category_id, { empty: '', disabled: ro }), { req: true })}
      ${field(t('ex.net'), moneyInput('net', d.net, { disabled: ro }), { req: true })}
      <div class="field span-all">${check('with_vat', d.with_vat, `${t('common.with_vat')} (${S.settings.vat_rate / 100}%)`, { disabled: ro })}</div>
      ${field(t('common.memo'), textarea('memo', d.memo, { disabled: ro }), { span: true, req: true })}`;
    },
    side(st) {
      const x = CFG.expense.totals(st); const s = st.lists.suppliers.find(z => String(z.id) === String(st.d.supplier_id));
      const before = s ? (st.doc?.status === 'posted' ? s.balance - x.total : s.balance) : 0;
      return html`<div class="card box-card"><div class="sec-t">${raw(ic('file', 'sm'))}${t('common.total')}</div><div class="bal"><span class="muted">${t('ex.net')}</span><b class="mono">${raw(nf(x.net, 'ex.net'))}</b></div><div class="bal"><span class="muted">${t('ex.vat_amount')}</span><b class="mono">${raw(nf(x.vat, 'ex.vat'))}</b></div><div class="bal total"><span>${t('common.total')}</span><b class="mono">${raw(nf(x.total, 'ex.total'))}</b></div></div>
      ${s ? html`<div class="card box-card"><div class="sec-t">${raw(ic('truck', 'sm'))}${s.name}</div><div class="bal"><span class="muted">${t('pv.supplier_due')}</span><b class="mono">${fmtMoney(before)}</b></div><div class="bal total"><span>${t('rv.after')}</span><b class="mono">${fmtMoney(before + x.total)}</b></div></div>` : ''}`;
    },
    payload: d => ({ date: d.date, supplier_id: +d.supplier_id || null, category_id: +d.category_id || null, ref_no: d.ref_no, net: d.net, with_vat: !!d.with_vat, memo: d.memo }),
  },
  advance: {
    needs: ['boxes', 'employees'], structural: ['method', 'employee_id'],
    defaults: st => ({ method: 'cash', installments: 3, start_period: curPeriod(), employee_id: st.query.employee_id || '', box_id: S.settings.default_box_id || st.lists.boxes[0]?.id }),
    form(st, ro) {
      const d = st.d;
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('common.employee'), select('employee_id', st.lists.employees.map(e => ({ value: e.id, label: `${e.name} — ${e.job || ''}` })), d.employee_id, { empty: '', disabled: ro }), { req: true, span: true })}
      ${field(t('common.amount'), moneyInput('amount', d.amount, { big: true, disabled: ro }), { req: true })}
      ${field(t('common.box'), select('box_id', boxOptions(st), d.box_id, { empty: '', disabled: ro }), { req: true })}
      ${wordsBox(st)}
      ${field(t('adv.installments'), input('installments', d.installments, { type: 'number', disabled: ro, attrs: 'min="1" max="60" data-type="int" dir="ltr"' }), { req: true })}
      ${field(t('adv.start'), ro ? input('start_period_view', monthName(d.start_period, getLang()), { disabled: true }) : input('start_period', d.start_period, { type: 'month' }), { req: true })}
      ${methodFields(st, ro)}${memoField(st, ro)}`;
    },
    side(st) {
      const d = st.d; const amt = d.amount > 0 ? d.amount : 0; const n = Math.max(1, Math.min(60, +d.installments || 1));
      const inst = Math.ceil(amt / n); const months = [];
      if (amt && /^\d{4}-\d{2}$/.test(d.start_period || '')) { let [y, m] = d.start_period.split('-').map(Number); let left = amt; for (let i = 0; i < n && left > 0; i++) { const v = Math.min(inst, left); months.push([`${y}-${String(m).padStart(2, '0')}`, v]); left -= v; m++; if (m > 12) { m = 1; y++; } } }
      const e = st.lists.employees.find(x => String(x.id) === String(d.employee_id));
      return html`${boxEffect(st, -1)}<div class="card box-card"><div class="sec-t">${raw(ic('calendar', 'sm'))}${t('adv.schedule')}</div>${e ? html`<div class="bal"><span class="muted">${t('emp.adv_balance')}</span><b class="mono">${fmtMoney(e.adv_balance)}</b></div>` : ''}
        ${months.length ? months.map(([p, v]) => html`<div class="bal"><span class="muted">${monthName(p, getLang())}</span><b class="mono">${fmtMoney(v)}</b></div>`) : html`<span class="hint">—</span>`}</div>`;
    },
    payload: d => ({ date: d.date, employee_id: +d.employee_id || null, amount: d.amount, box_id: +d.box_id || null, installments: d.installments, start_period: d.start_period, method: d.method, cheque_no: d.cheque_no, cheque_date: d.cheque_date || null, bank_ref: d.bank_ref, memo: d.memo }),
  },
  transfer: {
    needs: ['boxes'], structural: ['from_box_id', 'to_box_id'],
    defaults: st => ({ from_box_id: st.lists.boxes[0]?.id, to_box_id: st.lists.boxes[1]?.id }),
    form(st, ro) {
      const d = st.d; const opts = boxOptions(st);
      return html`${numberField(st)}${dateField(st, ro)}${field(t('cb.from_box'), select('from_box_id', opts, d.from_box_id, { empty: '', disabled: ro }), { req: true })}${field(t('cb.to_box'), select('to_box_id', opts, d.to_box_id, { empty: '', disabled: ro }), { req: true })}
      ${field(t('common.amount'), moneyInput('amount', d.amount, { big: true, disabled: ro }), { req: true, span: true })}${wordsBox(st)}${memoField(st, ro)}`;
    },
    side(st) { return html`${boxEffect({ ...st, d: { ...st.d, box_id: st.d.from_box_id } }, -1)}${boxEffect({ ...st, d: { ...st.d, box_id: st.d.to_box_id } }, +1)}`; },
    payload: d => ({ date: d.date, from_box_id: +d.from_box_id || null, to_box_id: +d.to_box_id || null, amount: d.amount, memo: d.memo }),
  },
  opening: {
    needs: ['boxes', 'suppliers', 'employees'], structural: ['target'],
    defaults: st => ({ target: st.query.target || 'box', target_id: st.query.target_id || '', date: `${todayISO().slice(0, 4)}-01-01` }),
    form(st, ro) {
      const d = st.d; const lists = { box: st.lists.boxes.map(b => ({ value: b.id, label: b.name })), supplier: st.lists.suppliers.map(s => ({ value: s.id, label: s.name })), employee: st.lists.employees.map(e => ({ value: e.id, label: e.name })) };
      return html`${numberField(st)}${dateField(st, ro)}
      ${field(t('cb.target'), seg('target', [{ value: 'box', label: t('cb.t_box') }, { value: 'supplier', label: t('cb.t_supplier') }, { value: 'employee', label: t('cb.t_employee') }], d.target, { lg: true, disabled: ro }), { span: true })}
      ${field(t('cb.target'), select('target_id', lists[d.target] || [], d.target_id, { empty: '', disabled: ro }), { req: true })}
      ${field(t('common.amount'), moneyInput('amount', d.amount, { disabled: ro }), { req: true })}${memoField(st, ro)}`;
    },
    side() { return html`<div class="notice">${raw(ic('info', 'sm'))}<span>${t('cb.opening')} — ${t('doctypes.opening')}: ${t('rep.d_trial_balance')}</span></div>`; },
    payload: d => ({ date: d.date, target: d.target, target_id: +d.target_id || null, amount: d.amount, memo: d.memo }),
  },
};

async function loadLists(needs) {
  const L = {};
  await Promise.all(needs.map(async n => {
    if (n === 'boxes') L.boxes = await call('boxes.list', { all: true });
    if (n === 'suppliers') L.suppliers = await call('suppliers.list', {});
    if (n === 'employees') L.employees = await call('employees.list', {});
    if (n === 'categories') L.categories = await call('categories.list', {});
    if (n === 'customers') L.customers = await call('customers.list', {}).catch(() => []);
    if (n === 'work_orders') L.work_orders = can('work_orders', 'view') ? await call('wo.list', { open: true }) : [];
    if (n === 'unpaid') L.unpaid = can('payments', 'view') ? await call('payroll.unpaid', {}) : [];
  }));
  return L;
}

export async function renderDoc(host, ctx) {
  const type = ctx.type; const cfg = CFG[type]; const mod = MODULE[type];
  const isNew = ctx.params[0] === 'new';
  const st = { query: ctx.query, lists: await loadLists(cfg.needs), d: {}, doc: null, peek: '', dirty: false };
  if (!isNew) {
    st.doc = await call('docs.get', { type, id: +ctx.params[0] });
    st.d = { ...st.doc, with_vat: st.doc.vat > 0 };
    // make sure linked work orders / payroll lines of this doc are present in lists
    if (type === 'receipt' && st.doc.work_order_id && !st.lists.work_orders.find(w => w.id === st.doc.work_order_id)) st.lists.work_orders.push({ id: st.doc.work_order_id, number: st.doc.wo_number, customer_name: st.doc.wo_title || '', total: st.doc.wo_total, paid: st.doc.wo_paid, remaining: st.doc.wo_total - st.doc.wo_paid });
    if (type === 'receipt' && st.doc.customer_id) { for (const a of st.doc.allocations || []) st.d['alloc_' + a.invoice_id] = a.amount; await loadOpen(st); }
    if (type === 'receipt' && st.doc.employee_id) st.lists.advances = await call('advances.open', { employee_id: st.doc.employee_id }).catch(() => []);
    if (type === 'payment' && st.doc.payroll_line_id && !st.lists.unpaid.find(l => l.id === st.doc.payroll_line_id)) st.lists.unpaid.push({ id: st.doc.payroll_line_id, period: st.doc.payroll_period, name: st.doc.employee_name || st.doc.paid_to, net: st.doc.payroll_net, remaining: st.doc.payroll_net - st.doc.payroll_paid + (st.doc.status === 'posted' ? st.doc.amount : 0) });
  } else {
    st.d = { date: ctx.query.date || todayISO(), memo: '', ...cfg.defaults(st) };
    if (st.d.employee_id && cfg.onStructural) await cfg.onStructural(st, 'employee_id');
    if (st.d.payroll_line_id && cfg.onStructural) await cfg.onStructural(st, 'payroll_line_id');
    // receipt opened from a work order: link it (the WO may be delivered and therefore not in the open list)
    if (type === 'receipt' && st.query.work_order_id) {
      let wo = st.lists.work_orders.find(w => String(w.id) === String(st.query.work_order_id));
      if (!wo) { try { const g = await call('wo.get', { id: +st.query.work_order_id }); wo = { id: g.id, number: g.number, customer_name: g.customer_name, total: g.total, paid: g.paid, remaining: g.remaining }; st.lists.work_orders.push(wo); } catch (_) { /* */ } }
      if (wo) Object.assign(st.d, { source: 'income', work_order_id: String(wo.id), received_from: wo.customer_name || '', memo: t('rv.memo_wo', { n: wo.number }) });
    }
    // receipt opened from an invoice: customer source with the allocation to that invoice
    if (type === 'receipt' && st.d.source === 'customer' && st.d.customer_id) {
      await loadOpen(st);
      const inv = st.query.invoice_id && (st.lists.open || []).find(i => String(i.id) === String(st.query.invoice_id));
      if (inv) { const c = (st.lists.customers || []).find(x => String(x.id) === String(st.d.customer_id)); st.d.received_from = c ? c.name : st.d.received_from; st.d.memo = t('rv.memo_inv', { n: inv.number }); }
    }
  }
  const backTo = st.query.back || '';
  const status = st.doc ? st.doc.status : 'draft';
  const ro = status !== 'draft' || !can(mod, 'create');
  if (!st.doc || !st.doc.number) st.peek = await call('docs.peek', { type, date: st.d.date }).catch(() => '');

  const listHref = LIST_ROUTE[type];
  const listLabel = type === 'transfer' || type === 'opening' ? t('nav.cashboxes') : type === 'bill' ? t('nav.suppliers') : t(LIST_TITLE[type]);
  const actions = () => {
    if (status === 'draft') return html`${btn(t('common.cancel'), { kind: 'ghost', act: 'back' })}${st.doc && can(mod, 'create') ? btn(t('common.delete'), { kind: 'danger', icon: 'trash', act: 'delete' }) : ''}${st.doc && can(mod, 'print') ? btn(t('common.print'), { icon: 'printer', act: 'print' }) : ''}${can(mod, 'create') ? btn(t('common.save_draft'), { icon: 'save', act: 'save' }) : ''}${can(mod, 'create') && can(mod, 'post') ? btn(t('common.save_post'), { kind: 'primary', icon: 'check', act: 'post' }) : ''}`;
    return html`${btn(t('common.back'), { kind: 'ghost', act: 'back' })}${status === 'posted' && can(mod, 'cancel') ? html`${btn(t('common.cancel'), { kind: 'danger', icon: 'x', act: 'cancel' })}${can(mod, 'create') ? btn(t('common.reissue'), { icon: 'undo', act: 'reissue' }) : ''}` : ''}${can(mod, 'print') ? btn(t('common.print'), { kind: 'primary', icon: 'printer', act: 'print' }) : ''}`;
  };
  const meta = st.doc ? html`<div class="card-f"><span>${t('common.created_by')}: ${st.doc.created_by_name || '—'}</span>${st.doc.posted_by_name ? html`<span>${t('common.posted_by')}: ${st.doc.posted_by_name}</span>` : ''}${st.doc.cancelled_by_name ? html`<span>${t('common.cancelled_by')}: ${st.doc.cancelled_by_name} — ${st.doc.cancel_reason || ''}</span>` : ''}</div>` : '';
  host.innerHTML = String(html`${pageHead({ crumbs: [{ label: listLabel, href: listHref }, { label: isNew ? t('common.new') : st.doc.number || t('status.draft') }], title: t(TITLE[type]), no: st.doc?.number || '', status: chip(status), actions: actions() })}
  <div class="doc">
    <div class="col" style="gap:var(--s4)">
      <form class="card" novalidate autocomplete="off" data-form><div class="card-h"><h3>${t('rv.info')}</h3><span class="faint xs">${ro ? '' : t('common.required_note')}</span></div><div class="card-b grid2" data-fields></div>${meta}</form>
      ${st.doc ? html`${journalCard(st.doc.entries)}${auditCard(st.doc.audit)}` : ''}
    </div>
    <aside class="side" data-side></aside>
  </div>`);
  const form = $('[data-form]', host), fieldsEl = $('[data-fields]', host), sideEl = $('[data-side]', host);
  const APPT_KINDS = { receipt: ['payment', 'followup', 'general'], payment: ['payment', 'salary', 'general'], bill: ['payment', 'delivery', 'general'], expense: ['payment', 'general'], advance: ['salary', 'general'], transfer: ['general'], opening: ['general'] };
  const appt = appointmentSection({ entityType: type, entityId: st.doc?.id || null, kinds: APPT_KINDS[type] || ['general'], editable: can(mod, 'create') });
  host.querySelector('.doc .col').append(appt.el);
  const drawFields = () => { fieldsEl.innerHTML = String(cfg.form(st, ro)); };
  let attEl = null;
  const drawSide = () => { sideEl.innerHTML = String(cfg.side(st)); if (attEl) sideEl.append(attEl); };
  const drawWords = () => { const w = $('[data-words]', host); if (w) { w.className = st.d.amount > 0 ? 'span-all words' : 'span-all'; w.innerHTML = st.d.amount > 0 ? `${ic('pen', 'sm')}<span>${esc(words(st.d.amount))}</span>` : ''; } };
  drawFields(); drawSide();
  if (ATT_ENTITY[type] && st.doc) { attEl = await attachmentsCard(ATT_ENTITY[type], st.doc.id, { editable: can(mod, 'create') && status !== 'cancelled' }); sideEl.append(attEl); }
  const sync = () => { const v = readForm(form); for (const [k, x] of Object.entries(v)) st.d[k] = x === 'NaN' ? st.d[k] : x; };
  form.addEventListener('click', e => { if (e.target.closest('[data-autoalloc]')) { autoAllocate(st, form); drawFields(); drawSide(); st.dirty = true; } });
  if (!ro) wireForm(form, async (name, _v, _i, isChange) => {
    sync(); st.dirty = true;
    if (cfg.structural.includes(name) && (isChange || name in { source: 1, purpose: 1, method: 1, pay_mode: 1, target: 1 })) { if (cfg.onStructural) await cfg.onStructural(st, name); drawFields(); }
    if (name === 'date' && !st.doc?.number && st.d.date) call('docs.peek', { type, date: st.d.date }).then(p => { st.peek = p; const n = fieldsEl.querySelector('input[readonly]'); if (n) n.value = p; }).catch(() => {});
    drawSide(); drawWords();
  });

  const save = async (andPost, button) => {
    sync();
    const v = readForm(form);
    for (const [k, x] of Object.entries(v)) if (x === 'NaN') return showError(form, { code: 'INVALID_AMOUNT', params: { field: k } });
    const data = cfg.payload(st.d); if (st.doc) data.id = st.doc.id;
    if (andPost && !(await confirmDialog({ title: t('confirm.post_title'), body: t('confirm.post_body'), ok: t('common.post'), icon: 'check' }))) return;
    await busy(button, async () => {
      try {
        let id;
        if (andPost) { const r = await call('docs.saveAndPost', { type, data }); id = r.id; toast('success', `${t('common.posted')} — ${r.number}`); }
        else { id = await call('docs.save', { type, data }); toast('success', t('common.saved')); }
        await appt.save(id);
        st.dirty = false; ctx.refreshBadges();
        ctx.go(backTo || `${DOC_ROUTE[type]}/${id}`);
      } catch (e) { showError(form, e); }
    });
  };
  host.addEventListener('click', async e => {
    const a = e.target.closest('.page-h [data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'back') return ctx.go(backTo || listHref);
    if (act === 'save') return save(false, a);
    if (act === 'post') return save(true, a);
    if (act === 'print') return printDialog(type, { id: st.doc.id, voucher: true });
    if (act === 'delete') { if (await confirmDialog({ title: t('confirm.delete_title'), body: t('confirm.delete_body'), tone: 'danger', icon: 'trash', ok: t('common.delete') })) { try { await call('docs.delete', { type, id: st.doc.id }); toast('success', t('common.deleted')); st.dirty = false; ctx.go(listHref); } catch (err) { toast('error', errMsg(err)); } } }
    if (act === 'cancel' || act === 'reissue') {
      const r = await confirmDialog({ title: t('confirm.cancel_title'), body: act === 'cancel' ? t('confirm.cancel_body') : t('confirm.reissue_body'), tone: 'danger', icon: 'alert', ok: act === 'cancel' ? t('common.yes_cancel') : t('common.reissue'), reason: true });
      if (!r) return;
      try {
        if (act === 'cancel') { await call('docs.cancel', { type, id: st.doc.id, reason: r.reason }); toast('success', t('common.cancelled_ok')); ctx.go(`${DOC_ROUTE[type]}/${st.doc.id}`); }
        else { const n = await call('docs.reissue', { type, id: st.doc.id, reason: r.reason }); toast('success', t('common.cancelled_ok')); ctx.go(`${DOC_ROUTE[type]}/${n.id}`); }
        ctx.refreshBadges();
      } catch (err) { toast('error', errMsg(err)); }
    }
  });
  return {
    isDirty: () => st.dirty,
    onSave: () => !ro && save(false, $('[data-act=save]', host)),
    onPrint: () => st.doc && can(mod, 'print') && printDialog(type, { id: st.doc.id, voucher: true }),
    onNew: () => can(mod, 'create') && ctx.go(`${DOC_ROUTE[type]}/new`),
  };
}
