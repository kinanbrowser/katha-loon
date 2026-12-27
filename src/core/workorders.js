'use strict';
// Work orders & quotations (operational documents, numbered at creation, never deleted).
const { V } = require('./validate');
const { fail } = require('./errors');
const { nextNumber } = require('./numbering');
const docs = require('./docs');

const UNITS = ['piece', 'm2', 'meter', 'set', 'sheet', 'hour'];
const WO_STATUSES = ['new', 'design', 'printing', 'installation', 'delivered', 'cancelled'];
const QT_STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted', 'cancelled'];

function items(core, x) {
  const arr = V.arr(x, 'items', { max: 300 });
  if (!arr.length) fail('NO_ITEMS', { field: 'items' });
  return require('./sales').lineInput(core, arr);
}
/** Totals with per-line discount, document discount and per-line VAT (shared arithmetic with invoices). */
function totals(core, its, rate, vatEnabled, docDiscount) {
  const t = require('./sales').computeDoc(its, { doc_discount: docDiscount || 0 }, rate, vatEnabled);
  return { lines: t.lines.map(l => ({ ...l, line_net: l.net, line_vat: l.vat, line_total: l.total })), gross: t.gross, subtotal: t.taxable, vat: t.vat, total: t.total, discount: t.discount };
}
function writeItems(db, table, fk, id, lines) {
  db.run(`DELETE FROM ${table} WHERE ${fk}=?`, [id]);
  for (const l of lines) db.run(`INSERT INTO ${table}(${fk},pos,product_id,description,unit,width_cm,height_cm,qty,unit_price,billable_qty,disc_pct,line_discount,vat_cat,exempt_code,line_net,line_vat,line_total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, l.pos, l.product_id || null, l.description, l.unit, l.width_cm, l.height_cm, l.qty, l.unit_price, l.billable_qty, l.disc_pct || 0, l.line_discount + (l.doc_discount || 0), l.vat_cat || 'S', l.exempt_code || null, l.line_net, l.line_vat, l.line_total]);
}
const itemToLine = i => ({ product_id: i.product_id, description: i.description, unit: i.unit, width_cm: i.width_cm, height_cm: i.height_cm, qty: i.qty, unit_price: i.unit_price, line_discount: i.line_discount, vat_cat: i.vat_cat, exempt_code: i.exempt_code });
function customerFields(core, x) {
  const id = V.id(x.customer_id, 'customer_id', { req: false });
  if (!id) return { customer_id: null };
  const c = core.db.get('SELECT * FROM customers WHERE id=?', [id]) || fail('NOT_FOUND', { field: 'customer_id' });
  return { customer_id: id, customer_name: x.customer_name || c.name, customer_phone: x.customer_phone || c.phone || '', customer_vat: x.customer_vat || c.vat_no || '' };
}

// ---------- quotations ----------
function saveQuotation(core, x) {
  V.obj(x); const db = core.db; const s = core.settings();
  Object.assign(x, customerFields(core, x));
  const d = { date: V.date(x.date, 'date'), valid_until: V.date(x.valid_until, 'valid_until', { req: false }), customer_name: V.str(x.customer_name, 'customer_name', { req: true, max: 160 }), customer_id: x.customer_id || null, doc_discount: V.money(x.doc_discount, 'doc_discount', { min: 0, req: false }),
    customer_phone: V.str(x.customer_phone, 'customer_phone', { max: 30 }), customer_vat: V.str(x.customer_vat, 'customer_vat', { max: 20 }), title: V.str(x.title, 'title', { max: 200 }),
    terms: V.text(x.terms, 'terms'), notes: V.text(x.notes, 'notes'), vat_enabled: x.vat_enabled === undefined ? 1 : V.bool(x.vat_enabled) };
  if (d.valid_until && d.valid_until < d.date) fail('VALIDITY_BEFORE_DATE', { field: 'valid_until' });
  const its = items(core, x.items);
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    const rate = id ? db.val('SELECT vat_rate FROM quotations WHERE id=?', [id]) : s.vat_rate;
    const t = totals(core, its, rate, !!d.vat_enabled, d.doc_discount);
    if (id) {
      const cur = db.get('SELECT * FROM quotations WHERE id=?', [id]) || fail('NOT_FOUND');
      if (!['draft', 'sent'].includes(cur.status)) fail('IMMUTABLE');
      db.run('UPDATE quotations SET date=?,valid_until=?,customer_name=?,customer_phone=?,customer_vat=?,customer_id=?,doc_discount=?,gross=?,discount=?,title=?,terms=?,notes=?,vat_enabled=?,subtotal=?,vat=?,total=?,updated_at=? WHERE id=?',
        [d.date, d.valid_until, d.customer_name, d.customer_phone, d.customer_vat, d.customer_id, d.doc_discount, t.gross, t.discount, d.title, d.terms, d.notes, d.vat_enabled, t.subtotal, t.vat, t.total, core.nowISO(), id]);
      core.audit('update', 'quotation', id, { total: t.total });
    } else {
      const number = nextNumber(core, 'QT', d.date);
      id = db.insert('INSERT INTO quotations(number,date,valid_until,customer_name,customer_phone,customer_vat,customer_id,doc_discount,gross,discount,title,terms,notes,vat_enabled,vat_rate,subtotal,vat,total,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [number, d.date, d.valid_until, d.customer_name, d.customer_phone, d.customer_vat, d.customer_id, d.doc_discount, t.gross, t.discount, d.title, d.terms, d.notes, d.vat_enabled, rate, t.subtotal, t.vat, t.total, 'draft', core.userId(), core.nowISO()]);
      core.audit('create', 'quotation', id, { number, total: t.total });
    }
    writeItems(db, 'quotation_items', 'quotation_id', id, t.lines);
    return id;
  });
}
function getQuotation(core, id) {
  const q = core.db.get('SELECT q.*, w.number AS wo_number, i.number AS invoice_number, i.status AS invoice_status, c.code customer_code, u.name approved_by_name FROM quotations q LEFT JOIN work_orders w ON w.id=q.work_order_id LEFT JOIN sales_invoices i ON i.id=q.invoice_id LEFT JOIN customers c ON c.id=q.customer_id LEFT JOIN users u ON u.id=q.approved_by WHERE q.id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
  q.items = core.db.all('SELECT * FROM quotation_items WHERE quotation_id=? ORDER BY pos', [q.id]);
  q.display_status = displayStatus(core, q);
  return q;
}
/** draft/sent quotations past their validity show as expired (stored status unchanged until acted on). */
function displayStatus(core, q) { return ['draft', 'sent'].includes(q.status) && q.valid_until && q.valid_until < core.today() ? 'expired' : q.status; }
// approval workflow: draft -> sent -> accepted (approved) | rejected ; expired ; converted ; cancelled
const QT_FLOW = { draft: ['sent', 'accepted', 'rejected', 'cancelled'], sent: ['accepted', 'rejected', 'expired', 'draft', 'cancelled'], accepted: ['sent', 'cancelled'], rejected: ['draft'], expired: ['draft'] };
function setQuotationStatus(core, id, status) {
  status = V.oneOf(status, ['draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled'], 'status');
  return core.db.tx(() => {
    const q = getQuotation(core, id);
    if (q.status === 'converted' || q.status === 'cancelled') fail('IMMUTABLE');
    if (!(QT_FLOW[q.status] || []).includes(status)) fail('BAD_TRANSITION', { from: q.status, to: status });
    if (status === 'accepted' && q.valid_until && q.valid_until < core.today()) fail('QUOTATION_EXPIRED');
    core.db.run('UPDATE quotations SET status=?, updated_at=? WHERE id=?', [status, core.nowISO(), q.id]);
    if (status === 'accepted') core.db.run('UPDATE quotations SET approved_by=?, approved_at=? WHERE id=?', [core.userId(), core.nowISO(), q.id]);
    if (status === 'sent') core.db.run('UPDATE quotations SET sent_at=? WHERE id=?', [core.nowISO(), q.id]);
    if (['cancelled', 'rejected', 'expired'].includes(status)) try { core.db.run("UPDATE appointments SET status='cancelled',updated_at=? WHERE entity_type='quotation' AND entity_id=? AND status='open'", [core.nowISO(), q.id]); } catch (_) { /* pre-v6 */ }
    core.audit('status', 'quotation', q.id, { from: q.status, to: status });
  });
}
/**
 * Convert an APPROVED quotation into a work order and/or a draft sales invoice (links kept both ways).
 * x: { to: 'work_order' | 'invoice' | 'both', date, due_date, employee_id, inv_type, warehouse_id }
 */
function convertQuotation(core, id, x = {}) {
  const docs = require('./docs');
  return core.db.tx(() => {
    const q = getQuotation(core, id);
    const to = V.oneOf(x.to, ['work_order', 'invoice', 'both'], 'to', 'work_order');
    if (!['accepted', 'converted'].includes(q.status)) fail('QUOTATION_NOT_APPROVED');
    if (q.valid_until && q.valid_until < core.today() && q.status !== 'converted') fail('QUOTATION_EXPIRED');
    const res = {};
    if ((to === 'work_order' || to === 'both')) {
      if (q.work_order_id) fail('ALREADY_CONVERTED', { field: 'work_order' });
      res.work_order_id = saveWorkOrder(core, { date: x.date || core.today(), due_date: x.due_date || null, customer_id: q.customer_id, customer_name: q.customer_name, customer_phone: q.customer_phone, title: q.title || q.customer_name,
        employee_id: x.employee_id || null, vat_enabled: q.vat_enabled, notes: q.notes, doc_discount: 0, items: q.items.map(itemToLine) }, { quotation: q });
      core.db.run('UPDATE quotations SET work_order_id=? WHERE id=?', [res.work_order_id, q.id]);
    }
    if (to === 'invoice' || to === 'both') {
      if (q.invoice_id) fail('ALREADY_CONVERTED', { field: 'invoice' });
      if (!q.customer_id) fail('REQUIRED', { field: 'customer_id' });
      res.invoice_id = docs.saveDraft(core, 'invoice', { date: x.date || core.today(), customer_id: q.customer_id, inv_type: V.oneOf(x.inv_type, ['standard', 'simplified'], 'inv_type', q.customer_vat ? 'standard' : 'simplified'),
        warehouse_id: x.warehouse_id || null, quotation_id: q.id, work_order_id: res.work_order_id || q.work_order_id || null, terms: '', notes: q.notes, memo: q.title || '',
        lines: q.items.map(itemToLine).map(l => (q.vat_enabled ? l : { ...l, vat_cat: 'O', exempt_code: 'VATEX-SA-OOS' })) });
      core.db.run('UPDATE quotations SET invoice_id=? WHERE id=?', [res.invoice_id, q.id]);
      if (res.work_order_id || q.work_order_id) core.db.run('UPDATE work_orders SET invoice_id=? WHERE id=?', [res.invoice_id, res.work_order_id || q.work_order_id]);
    }
    core.db.run("UPDATE quotations SET status='converted', updated_at=? WHERE id=?", [core.nowISO(), q.id]);
    core.audit('convert', 'quotation', q.id, res);
    return res;
  });
}
/** Create a draft invoice from a work order (delivered or in progress). */
function invoiceFromWorkOrder(core, id, x = {}) {
  const docs = require('./docs');
  return core.db.tx(() => {
    const w = getWorkOrder(core, id);
    if (w.invoice_id) fail('ALREADY_CONVERTED', { field: 'invoice' });
    if (w.status === 'cancelled') fail('WO_CANCELLED');
    const cid = w.customer_id || V.id(x.customer_id, 'customer_id');
    const invId = docs.saveDraft(core, 'invoice', { date: x.date || core.today(), customer_id: cid, inv_type: V.oneOf(x.inv_type, ['standard', 'simplified'], 'inv_type', 'standard'), work_order_id: w.id, quotation_id: w.quotation_id, memo: w.title,
      lines: w.items.map(itemToLine).map(l => (w.vat_enabled ? l : { ...l, vat_cat: 'O', exempt_code: 'VATEX-SA-OOS' })) });
    core.db.run('UPDATE work_orders SET invoice_id=?, customer_id=COALESCE(customer_id, ?) WHERE id=?', [invId, cid, w.id]);
    core.audit('invoice_from_wo', 'work_order', w.id, { invoice_id: invId });
    return { invoice_id: invId };
  });
}

// ---------- work orders ----------
/** Resolve explicit links to an EXISTING quotation and/or invoice (Sami: link WO to a
 *  quotation/invoice that already exists). undefined = keep current, null = unlink.
 *  Conflicts (already linked elsewhere, customer mismatch, qt/inv mismatch) are rejected. */
function resolveLinks(core, x, cur, customerId) {
  const db = core.db;
  const qtId = x.quotation_id === undefined ? (cur ? cur.quotation_id : null) : V.id(x.quotation_id, 'quotation_id', { req: false });
  const invId = x.invoice_id === undefined ? (cur ? cur.invoice_id : null) : V.id(x.invoice_id, 'invoice_id', { req: false });
  let qt = null, inv = null;
  if (qtId) {
    qt = db.get('SELECT * FROM quotations WHERE id=?', [qtId]) || fail('NOT_FOUND', { field: 'quotation_id' });
    if (qt.status === 'cancelled') fail('LINK_CANCELLED', { field: 'quotation_id', number: qt.number });
    if (qt.work_order_id && (!cur || qt.work_order_id !== cur.id)) fail('LINK_TAKEN', { field: 'quotation_id', number: qt.number });
    const other = db.get('SELECT number FROM work_orders WHERE quotation_id=? AND id<>?', [qtId, cur ? cur.id : -1]);
    if (other) fail('LINK_TAKEN', { field: 'quotation_id', number: other.number });
    if (customerId && qt.customer_id && customerId !== qt.customer_id) fail('LINK_CUSTOMER_MISMATCH', { field: 'quotation_id', number: qt.number });
  }
  if (invId) {
    inv = db.get('SELECT * FROM sales_invoices WHERE id=?', [invId]) || fail('NOT_FOUND', { field: 'invoice_id' });
    if (inv.kind !== 'invoice' || inv.status === 'cancelled') fail('LINK_CANCELLED', { field: 'invoice_id', number: inv.number || '' });
    if (inv.work_order_id && (!cur || inv.work_order_id !== cur.id)) fail('LINK_TAKEN', { field: 'invoice_id', number: inv.number || '' });
    const other = db.get('SELECT number FROM work_orders WHERE invoice_id=? AND id<>?', [invId, cur ? cur.id : -1]);
    if (other) fail('LINK_TAKEN', { field: 'invoice_id', number: other.number });
    if (customerId && inv.customer_id && customerId !== inv.customer_id) fail('LINK_CUSTOMER_MISMATCH', { field: 'invoice_id', number: inv.number || '' });
  }
  if (qt && inv) {
    if (qt.invoice_id && qt.invoice_id !== inv.id) fail('LINK_MISMATCH', { field: 'invoice_id', number: qt.number });
    if (inv.quotation_id && inv.quotation_id !== qt.id) fail('LINK_MISMATCH', { field: 'quotation_id', number: inv.number || '' });
  }
  return { qt, inv, qtId: qt ? qt.id : null, invId: inv ? inv.id : null };
}
/** Write both sides of the links (and clear the old sides when unlinked/changed). */
function applyLinks(core, woId, cur, { qt, inv, qtId, invId }) {
  const db = core.db;
  if (cur && cur.quotation_id && cur.quotation_id !== qtId) db.run('UPDATE quotations SET work_order_id=NULL WHERE id=? AND work_order_id=?', [cur.quotation_id, woId]);
  if (cur && cur.invoice_id && cur.invoice_id !== invId) db.run('UPDATE sales_invoices SET work_order_id=NULL WHERE id=? AND work_order_id=?', [cur.invoice_id, woId]);
  db.run('UPDATE work_orders SET quotation_id=?, invoice_id=? WHERE id=?', [qtId, invId, woId]);
  if (qt) db.run('UPDATE quotations SET work_order_id=? WHERE id=?', [woId, qt.id]);
  if (inv) db.run('UPDATE sales_invoices SET work_order_id=?, quotation_id=COALESCE(quotation_id, ?) WHERE id=?', [woId, qtId, inv.id]);
  if (qt && inv && !qt.invoice_id) db.run('UPDATE quotations SET invoice_id=? WHERE id=?', [inv.id, qt.id]);
}
function saveWorkOrder(core, x, { quotation } = {}) {
  V.obj(x); const db = core.db; const s = core.settings();
  Object.assign(x, customerFields(core, x));
  const d = { date: V.date(x.date, 'date'), due_date: V.date(x.due_date, 'due_date', { req: false }), customer_name: V.str(x.customer_name, 'customer_name', { req: true, max: 160 }), customer_id: x.customer_id || null,
    customer_phone: V.str(x.customer_phone, 'customer_phone', { max: 30 }), title: V.str(x.title, 'title', { req: true, max: 200 }),
    priority: V.oneOf(x.priority, ['low', 'normal', 'high', 'urgent'], 'priority', 'normal'), employee_id: V.id(x.employee_id, 'employee_id', { req: false }),
    notes: V.text(x.notes, 'notes'), vat_enabled: x.vat_enabled === undefined ? 1 : V.bool(x.vat_enabled) };
  if (d.employee_id && !db.get('SELECT id FROM employees WHERE id=?', [d.employee_id])) fail('NOT_FOUND', { field: 'employee_id' });
  if (d.due_date && d.due_date < d.date) fail('DUE_BEFORE_DATE', { field: 'due_date' });
  const its = items(core, x.items);
  return db.tx(() => {
    let id = x.id ? V.id(x.id, 'id') : null;
    const cur0 = id ? db.get('SELECT * FROM work_orders WHERE id=?', [id]) : null;
    if (quotation && x.quotation_id === undefined) x.quotation_id = quotation.id;
    const links = resolveLinks(core, x, cur0, d.customer_id);
    const rate = id ? db.val('SELECT vat_rate FROM work_orders WHERE id=?', [id]) : (quotation ? quotation.vat_rate : s.vat_rate);
    const t = totals(core, its, rate, !!d.vat_enabled, V.money(x.doc_discount, 'doc_discount', { min: 0, req: false }));
    if (id) {
      const cur = db.get('SELECT * FROM work_orders WHERE id=?', [id]) || fail('NOT_FOUND');
      if (['delivered', 'cancelled'].includes(cur.status)) fail('IMMUTABLE');
      const paid = docs.workOrderPaid(db, id);
      if (t.total < paid) fail('WO_TOTAL_BELOW_PAID', { paid });
      db.run('UPDATE work_orders SET date=?,due_date=?,customer_name=?,customer_phone=?,customer_id=?,title=?,priority=?,employee_id=?,notes=?,vat_enabled=?,subtotal=?,vat=?,total=?,updated_at=? WHERE id=?',
        [d.date, d.due_date, d.customer_name, d.customer_phone, d.customer_id, d.title, d.priority, d.employee_id, d.notes, d.vat_enabled, t.subtotal, t.vat, t.total, core.nowISO(), id]);
      core.audit('update', 'work_order', id, { total: t.total });
    } else {
      const number = nextNumber(core, 'WO', d.date);
      const pos = (db.val("SELECT MAX(board_pos) FROM work_orders WHERE status='new'") || 0) + 1000;
      id = db.insert('INSERT INTO work_orders(number,date,due_date,customer_name,customer_phone,customer_id,title,priority,employee_id,quotation_id,notes,vat_enabled,vat_rate,subtotal,vat,total,status,board_pos,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [number, d.date, d.due_date, d.customer_name, d.customer_phone, d.customer_id, d.title, d.priority, d.employee_id, links.qtId, d.notes, d.vat_enabled, rate, t.subtotal, t.vat, t.total, 'new', pos, core.userId(), core.nowISO()]);
      db.run('INSERT INTO work_order_log(work_order_id,ts,user_id,from_status,to_status) VALUES (?,?,?,?,?)', [id, core.nowISO(), core.userId(), null, 'new']);
      core.audit('create', 'work_order', id, { number, total: t.total });
    }
    writeItems(db, 'work_order_items', 'work_order_id', id, t.lines);
    applyLinks(core, id, cur0, links);
    if (Array.isArray(x.tasks)) saveTasks(core, id, x.tasks);
    return id;
  });
}
function getWorkOrder(core, id) {
  const db = core.db;
  const w = db.get('SELECT w.*, e.name AS employee_name, q.number AS qt_number FROM work_orders w LEFT JOIN employees e ON e.id=w.employee_id LEFT JOIN quotations q ON q.id=w.quotation_id WHERE w.id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
  w.items = db.all('SELECT * FROM work_order_items WHERE work_order_id=? ORDER BY pos', [w.id]);
  w.paid = docs.workOrderPaid(db, w.id);
  w.remaining = w.total - w.paid;
  w.receipts = db.all("SELECT id, number, date, amount, method, status FROM receipts WHERE work_order_id=? AND status<>'draft' ORDER BY date, id", [w.id]);
  w.log = db.all('SELECT l.*, u.name AS user_name FROM work_order_log l LEFT JOIN users u ON u.id=l.user_id WHERE work_order_id=? ORDER BY l.id', [w.id]);
  w.attachments = db.all("SELECT id, filename, mime, size, created_at FROM attachments WHERE entity='work_order' AND entity_id=? ORDER BY id", [w.id]);
  w.tasks = db.all('SELECT t.*, u.name done_by_name FROM work_order_tasks t LEFT JOIN users u ON u.id=t.done_by WHERE work_order_id=? ORDER BY pos', [w.id]);
  w.progress = progressOf(w);
  w.invoice = w.invoice_id ? db.get('SELECT id, number, status, total, customer_id FROM sales_invoices WHERE id=?', [w.invoice_id]) : null;
  w.quotation = w.quotation_id ? db.get('SELECT id, number, status, total, customer_id, customer_name, customer_phone, title FROM quotations WHERE id=?', [w.quotation_id]) : null;
  return w;
}
function setWorkOrderStatus(core, id, status, note) {
  status = V.oneOf(status, WO_STATUSES, 'status');
  return core.db.tx(() => {
    const w = core.db.get('SELECT * FROM work_orders WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    if (w.status === 'cancelled') fail('IMMUTABLE');
    if (w.status === status) return;
    core.db.run('UPDATE work_orders SET status=?, updated_at=?, delivered_at=? WHERE id=?', [status, core.nowISO(), status === 'delivered' ? core.nowISO() : null, w.id]);
    core.db.run('INSERT INTO work_order_log(work_order_id,ts,user_id,from_status,to_status,note) VALUES (?,?,?,?,?,?)', [w.id, core.nowISO(), core.userId(), w.status, status, V.str(note, 'note', { max: 300 })]);
    if (['cancelled', 'delivered'].includes(status)) try { core.db.run("UPDATE appointments SET status=? ,updated_at=? WHERE entity_type='work_order' AND entity_id=? AND status='open'", [status === 'delivered' ? 'done' : 'cancelled', core.nowISO(), w.id]); } catch (_) { /* pre-v6 */ }
    core.audit('status', 'work_order', w.id, { from: w.status, to: status });
  });
}

// ---------- checklist, progress & board ordering ----------
const STAGE_PCT = { new: 0, design: 25, printing: 50, installation: 75, delivered: 100, cancelled: 0 };
/** Progress %: checklist completion when the order has tasks, otherwise the stage position in the pipeline. */
function progressOf(w) { const t = w.tasks || []; return t.length ? Math.round(t.filter(x => x.done).length * 100 / t.length) : STAGE_PCT[w.status]; }
function saveTasks(core, woId, tasks) {
  const db = core.db; V.arr(tasks, 'tasks', { max: 60 });
  const cur = new Map(db.all('SELECT * FROM work_order_tasks WHERE work_order_id=?', [woId]).map(t => [t.id, t]));
  db.run('DELETE FROM work_order_tasks WHERE work_order_id=?', [woId]);
  tasks.forEach((t, i) => {
    V.obj(t); const title = V.str(t.title, 'title', { req: true, max: 160 }); const done = V.bool(t.done);
    const prev = t.id ? cur.get(Number(t.id)) : null;
    db.run('INSERT INTO work_order_tasks(work_order_id,pos,title,stage,done,done_by,done_at) VALUES (?,?,?,?,?,?,?)', [woId, i + 1, title, t.stage ? V.oneOf(t.stage, WO_STATUSES, 'stage') : null, done,
      done ? (prev && prev.done ? prev.done_by : core.userId()) : null, done ? (prev && prev.done ? prev.done_at : core.nowISO()) : null]);
  });
}
function toggleTask(core, taskId, done) {
  return core.db.tx(() => {
    const t = core.db.get('SELECT * FROM work_order_tasks WHERE id=?', [V.id(taskId, 'id')]) || fail('NOT_FOUND');
    core.db.run('UPDATE work_order_tasks SET done=?, done_by=?, done_at=? WHERE id=?', [done ? 1 : 0, done ? core.userId() : null, done ? core.nowISO() : null, t.id]);
    core.audit(done ? 'task_done' : 'task_undone', 'work_order', t.work_order_id, { task: t.title });
    return progressOf({ tasks: core.db.all('SELECT done FROM work_order_tasks WHERE work_order_id=?', [t.work_order_id]) });
  });
}
/** Board drag & drop: move an order to a status column at a position (between two neighbours). Manual order persisted in board_pos. */
function moveOnBoard(core, x) {
  V.obj(x); const db = core.db;
  return db.tx(() => {
    const w = db.get('SELECT * FROM work_orders WHERE id=?', [V.id(x.id, 'id')]) || fail('NOT_FOUND');
    const status = V.oneOf(x.status, WO_STATUSES, 'status');
    if (status !== w.status) setWorkOrderStatus(core, w.id, status, x.note);
    const ids = V.arr(x.order, 'order', { max: 2000 }).map(v => V.id(v, 'order'));
    ids.forEach((id, i) => db.run('UPDATE work_orders SET board_pos=? WHERE id=? AND status=?', [(i + 1) * 1000, id, status]));
    return { id: w.id, status };
  });
}

// ---------- attachments ----------
const MAX_ATT = 10 * 1024 * 1024;
function addAttachment(core, entity, entityId, { filename, mime, data }) {
  entity = V.oneOf(entity, ['work_order', 'receipt', 'payment', 'expense', 'bill', 'quotation', 'journal', 'invoice', 'customer', 'product'], 'entity');
  const name = V.str(filename, 'filename', { req: true, max: 200 }).replace(/[\\/:*?"<>|]/g, '_');
  mime = V.oneOf(mime, ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], 'mime');
  if (!(data instanceof Uint8Array)) fail('BAD_INPUT');
  if (data.length > MAX_ATT) fail('FILE_TOO_LARGE');
  return core.db.tx(() => {
    const id = core.db.insert('INSERT INTO attachments(entity,entity_id,filename,mime,size,data,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)', [entity, V.id(entityId, 'id'), name, mime, data.length, data, core.userId(), core.nowISO()]);
    core.audit('attach', entity, entityId, { filename: name, size: data.length });
    return id;
  });
}
function removeAttachment(core, id) {
  return core.db.tx(() => {
    const a = core.db.get('SELECT id, entity, entity_id, filename FROM attachments WHERE id=?', [V.id(id, 'id')]) || fail('NOT_FOUND');
    core.db.run('DELETE FROM attachments WHERE id=?', [a.id]);
    core.audit('detach', a.entity, a.entity_id, { filename: a.filename });
  });
}

module.exports = { displayStatus, invoiceFromWorkOrder, progressOf, saveTasks, toggleTask, moveOnBoard, STAGE_PCT, UNITS, WO_STATUSES, QT_STATUSES, saveQuotation, getQuotation, setQuotationStatus, convertQuotation, saveWorkOrder, getWorkOrder, setWorkOrderStatus, addAttachment, removeAttachment };
