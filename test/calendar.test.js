'use strict';
/** Calendar + tasks + appointments + VAT filing + Saudi holidays (2026-12-27). */
const test = require('node:test'); const assert = require('node:assert/strict');
const { C, fresh, salesSetup } = require('./helpers');
const cal = C.calendar;

test('tasks CRUD, colors, duplicate, calendar event + alerts', async () => {
  const core = salesSetup(await fresh());
  const t = cal.getTask(core, cal.saveTask(core, { title: 'متابعة عميل', notes: 'اتصال قبل التسليم', status: 'todo', priority: 'high', due_date: '2026-12-28', color: '#123ABC', labels: ['مهم'] }));
  assert.ok(t.id && t.number);
  assert.equal(cal.getTask(core, t.id).color, '#123abc');
  const dup = cal.getTask(core, cal.duplicateTask(core, t.id));
  assert.notEqual(dup.id, t.id);
  const evs = cal.events(core, { from: '2026-12-01', to: '2027-01-31' });
  const te = evs.find(e => e.type === 'task' && e.id === t.id);
  assert.ok(te && te.color === '#123abc' && te.note.includes('اتصال') && te.movable);
  assert.ok(cal.alerts(core).some(e => e.type === 'task' && e.id === t.id));
  cal.saveTask(core, { id: t.id, title: 'متابعة عميل', status: 'done', due_date: '2026-12-28' });
  assert.ok(!cal.alerts(core).some(e => e.type === 'task' && e.id === t.id));
  cal.deleteTask(core, dup.id);
  assert.throws(() => cal.getTask(core, dup.id));
});

test('dated entities surface; reschedule safe dates only', async () => {
  const core = salesSetup(await fresh());
  const inv = C.docs.create(core, 'invoice', { date: '2026-12-20', due_date: '2027-01-19', customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pDesign, qty: 1000, unit_price: 100000 }] });
  const evs = cal.events(core, { from: '2026-12-01', to: '2027-02-28' });
  assert.ok(evs.some(e => e.type === 'invoice_issue' && e.id === inv.id && !e.actionable)); // derived document dates hidden by default (Sami rule)
  assert.ok(evs.filter(e => e.actionable).every(e => cal.ACTIONABLE.has(e.type)));
  const due = evs.find(e => e.type === 'invoice_due' && e.id === inv.id);
  assert.ok(due && due.movable && due.remaining > 0 && !due.actionable); // due date derived: behind toggle, not default
  cal.reschedule(core, { type: 'invoice_due', id: inv.id, date: '2027-01-25' });
  assert.equal(core.db.val('SELECT due_date FROM sales_invoices WHERE id=?', [inv.id]), '2027-01-25');
  assert.throws(() => cal.reschedule(core, { type: 'invoice_issue', id: inv.id, date: '2027-01-25' }), /IMMUTABLE/);
  assert.throws(() => cal.reschedule(core, { type: 'invoice_due', id: inv.id, date: '2026-12-01' }));
});

test('appointments linked to invoice, holiday warning, close on cancel', async () => {
  const core = salesSetup(await fresh());
  const inv = C.docs.create(core, 'invoice', { date: '2026-12-20', customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pDesign, qty: 1000, unit_price: 50000 }] });
  const r = cal.saveAppointments(core, { entity_type: 'invoice', entity_id: inv.id, items: [
    { kind: 'payment', date: '2027-09-23', color: '#AABBCC', comment: 'سداد بعد الإجازة', remind_days: 2 },
    { kind: 'delivery', date: '2027-01-10' }] });
  assert.equal(r.rows.length, 2);
  assert.ok(r.warnings.some(w => w.holiday === 'national_day'));
  const evs = cal.events(core, { from: '2027-09-01', to: '2027-09-30' });
  const ap = evs.find(e => e.type === 'appointment');
  assert.ok(ap && ap.color === '#aabbcc' && ap.note.includes('سداد') && ap.route.includes('/invoices/' + inv.id));
  const draft = C.docs.saveDraft(core, 'invoice', { date: '2026-12-21', customer_id: core.cust, warehouse_id: core.wh1, lines: [{ product_id: core.pDesign, qty: 1000, unit_price: 1000 }] });
  cal.saveAppointments(core, { entity_type: 'invoice', entity_id: draft.id || draft, items: [{ kind: 'payment', date: '2027-02-01' }] });
  C.docs.deleteDraft(core, 'invoice', draft.id || draft);
  assert.equal(cal.listAppointments(core, { entity_type: 'invoice', entity_id: draft.id || draft }).filter(a => a.status === 'open').length, 0);
  cal.closeAppointments(core, 'invoice', inv.id, 'cancelled');
  assert.equal(cal.listAppointments(core, { entity_type: 'invoice', entity_id: inv.id }).filter(a => a.status === 'open').length, 0);
});

test('VAT return deadline quarterly, filed status, alerts window', async () => {
  const core = salesSetup(await fresh());
  const evs = cal.events(core, { from: '2027-01-01', to: '2027-01-31' });
  const vat = evs.find(e => e.type === 'vat_return' && e.period === '2026-Q4');
  assert.ok(vat && vat.date === '2027-01-31' && vat.route.includes('period=2026-Q4'));
  cal.setVatFiled(core, { period: '2026-Q4', filed: true });
  const evs2 = cal.events(core, { from: '2027-01-01', to: '2027-01-31' });
  assert.equal(evs2.find(e => e.type === 'vat_return' && e.period === '2026-Q4').status, 'filed');
});

test('Saudi official holidays only, Hijri computed offline', () => {
  const h = cal.holidays('2026-01-01', '2026-12-31');
  const keys = h.map(x => x.key);
  assert.ok(keys.includes('founding_day') && keys.includes('national_day'));
  assert.ok(keys.includes('eid_fitr') && keys.includes('eid_adha') && keys.includes('arafah'));
  assert.ok(h.some(x => x.date === '2026-09-23' && x.key === 'national_day'));
  assert.ok(h.some(x => x.date === '2026-02-22' && x.key === 'founding_day'));
  assert.ok(!keys.includes('new_year') && !keys.includes('mawlid'));
});

test('type color override stored and applied', async () => {
  const core = await fresh();
  cal.saveTypeColors(core, { colors: { task: '#112233' } });
  assert.equal(cal.typeColors(core).task, '#112233');
  assert.throws(() => cal.saveTypeColors(core, { colors: { task: 'red' } }));
});
