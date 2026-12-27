'use strict';
// Calendar + tasks API. Same method table as everything else, so cloud sync
// (which replays api.call on the main device) carries tasks unchanged.
module.exports = function calendar(c) {
  const { C, core, me, P, any, can, requirePerm } = c;
  const ENTITY_MOD = { invoice: 'invoices', quotation: 'quotations', work_order: 'work_orders', receipt: 'receipts', payment: 'payments', bill: 'bills', expense: 'expenses', advance: 'advances', payroll: 'payroll', journal: 'journals', transfer: 'cashboxes', opening: 'cashboxes', stock: 'stock', customer: 'customers', supplier: 'suppliers', employee: 'employees' };
  const visible = e => can(me(), e.module, 'view');
  return {
    'calendar.events': { perm: P('calendar', 'view'), fn: x => C.calendar.events(core(), x).filter(visible) },
    'calendar.alerts': { perm: any, fn: () => C.calendar.alerts(core()).filter(visible) },
    'calendar.colors': { perm: P('calendar', 'view'), fn: () => C.calendar.typeColors(core()) },
    'calendar.saveColors': { perm: P('calendar', 'edit'), fn: x => C.calendar.saveTypeColors(core(), x) },
    'calendar.reschedule': { perm: P('calendar', 'view'), fn: x => {
      const spec = C.calendar.RESCHEDULABLE[x && x.type];
      if (spec) requirePerm(me(), spec.mod, 'edit');
      return C.calendar.reschedule(core(), x);
    } },
    'appointments.list': { perm: x => requirePerm(me(), ENTITY_MOD[x.entity_type] || 'calendar', 'view'), fn: x => C.calendar.listAppointments(core(), x) },
    'appointments.save': { perm: x => requirePerm(me(), ENTITY_MOD[x.entity_type] || 'calendar', 'edit'), fn: x => C.calendar.saveAppointments(core(), x) },
    'appointments.status': { perm: P('calendar', 'edit'), fn: x => C.calendar.setAppointmentStatus(core(), x) },
    'calendar.vatFiled': { perm: P('reports', 'edit'), fn: x => C.calendar.setVatFiled(core(), x) },
    'tasks.list': { perm: P('tasks', 'view'), fn: x => C.calendar.listTasks(core(), x) },
    'tasks.get': { perm: P('tasks', 'view'), fn: x => C.calendar.getTask(core(), x.id) },
    'tasks.save': { perm: x => requirePerm(me(), 'tasks', x && x.id ? 'edit' : 'create'), fn: x => C.calendar.saveTask(core(), x) },
    'tasks.delete': { perm: P('tasks', 'cancel'), fn: x => C.calendar.deleteTask(core(), x.id) },
    'tasks.duplicate': { perm: P('tasks', 'create'), fn: x => C.calendar.duplicateTask(core(), x.id) },
    'tasks.users': { perm: P('tasks', 'view'), fn: () => core().db.all('SELECT id, name, username FROM users WHERE active=1 ORDER BY name') },
  };
};
