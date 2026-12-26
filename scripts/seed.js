#!/usr/bin/env node
// Seeds a realistic sample database. Usage: node scripts/seed.js [userDataDir]   (default ./.tmp/seed)
'use strict';
const path = require('path'); const fs = require('fs');
const C = require('../src/core');
const D = C.docs;

const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', '.tmp', 'seed'));
const TODAY = process.env.SEED_TODAY || '2026-12-25';
let seed = 20261225; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const sar = v => Math.round(v * 100);
const dayOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'adshop.db');
  for (const f of [file]) if (fs.existsSync(f)) fs.unlinkSync(f);
  const store = await C.db.Store.open(file);
  let now = new Date('2026-06-28T09:00:00');
  const core = new C.Core(store, { clock: () => now });
  const at = (date, hh = 10) => { now = new Date(`${date}T${String(hh).padStart(2, '0')}:${String(between(0, 59)).padStart(2, '0')}:00`); };
  // persist only at the end for speed
  const realPersist = store.persist.bind(store); store.persist = () => {};

  C.masters.firstRun(core, { username: 'sami.admin', name: 'سامي العتيبي', password: 'Admin@123', lang: 'ar', box_name: 'الخزنة الرئيسية',
    company: { name_ar: 'كذا لون للدعاية والإعلان', name_en: 'Ktha Loon Advertising', tagline_ar: 'دعاية وإعلان · لوحات · طباعة', tagline_en: 'Advertising · Signage · Printing', cr: '1010987654', vat_no: '310245678900003', address_ar: 'الرياض — حي العليا، طريق الملك فهد', address_en: 'Riyadh — Al Olaya, King Fahd Rd', phone: '011 456 7890', email: 'info@kthaloon.sa', street: 'طريق الملك فهد', building_no: '2322', additional_no: '7788', district: 'العليا', city: 'الرياض', postal_code: '12211' } });
  C.masters.saveUser(core, { username: 'nora.acc', name: 'نورة القحطاني', role: 'accountant', password: 'Acc@1234' });
  C.masters.saveUser(core, { username: 'fahad.staff', name: 'فهد الدوسري', role: 'staff', password: 'Staff@123' });
  const main = core.settings().default_box_id;
  const bank = C.masters.saveBox(core, { name: 'مصرف الراجحي — الحساب الجاري', kind: 'bank', bank_name: 'مصرف الراجحي', iban: 'SA1780000123608010167519' });
  const cats = Object.fromEntries(C.masters.listCategories(core).map(c => [c.name_en, c.id]));

  const suppliers = [
    ['مصنع الخليج للأكريليك', '300987654300003', '0551234001', 1845000],
    ['مؤسسة الفينيل الذهبي', '301122334400003', '0551234002', 0],
    ['شركة الأحبار المتقدمة', '302233445500003', '0551234003', 620000],
    ['ورشة النور للحديد والكلادينج', '', '0551234004', 0],
    ['مطابع الصفوة للورق', '303344556600003', '0551234005', 275000],
  ].map(([name, vat, phone, ob]) => ({ id: C.masters.saveSupplier(core, { name, vat_no: vat, phone, address: 'الرياض', contact: pick(['أبو خالد', 'م. ياسر', 'أ. سعود', 'أبو فيصل']) }), ob }));
  const employees = [
    ['محمد عبدالله الشهري', 'مصمم جرافيك', 650000, 150000], ['أحمد سعيد الغامدي', 'فني طباعة', 520000, 100000], ['خالد ناصر العتيبي', 'فني تركيب', 480000, 120000],
    ['يوسف علي الزهراني', 'مندوب مبيعات', 550000, 200000], ['عبدالرحمن فهد المطيري', 'فني لحام وكلادينج', 450000, 80000], ['ريم سالم الحربي', 'محاسبة', 600000, 100000],
  ].map(([name, job, basic, allow], i) => C.masters.saveEmployee(core, { name, job, basic, allowances: allow, phone: '05' + String(50000000 + i * 1234567).slice(0, 8), hire_date: dayOf(2023 + (i % 3), 1 + i, 10), national_id: '10' + String(23456789 + i * 1111) }));

  at('2026-07-01', 8);
  D.create(core, 'opening', { date: '2026-07-01', target: 'box', target_id: main, amount: sar(60000), memo: 'رصيد افتتاحي للخزنة' });
  D.create(core, 'opening', { date: '2026-07-01', target: 'box', target_id: bank, amount: sar(260000), memo: 'رصيد افتتاحي للحساب البنكي' });
  for (const s of suppliers) if (s.ob) D.create(core, 'opening', { date: '2026-07-01', target: 'supplier', target_id: s.id, amount: s.ob, memo: 'رصيد افتتاحي مستحق' });

  const customers = ['مؤسسة النخبة للمقاولات', 'شركة دار الضيافة', 'مطعم البيت الشامي', 'مجمع الرياض الطبي', 'شركة الأفق العقارية', 'مدارس الرواد الأهلية', 'معرض الفخامة للسيارات', 'صيدليات الدواء الشافي', 'كافيه سنابل', 'مركز اللياقة الذهبية', 'شركة البناء الحديث', 'مكتب المحامي فيصل الحربي'];
  const jobs = [
    ['لوحة واجهة كلادينج مع حروف بارزة مضيئة', [['لوحة كلادينج ألومنيوم', 'm2', 600, 120, 1000, sar(350)], ['حروف بارزة أكريليك مضيئة LED', 'piece', 0, 0, 18000, sar(95)], ['تركيب ونقل', 'set', 0, 0, 1000, sar(1200)]]],
    ['طباعة بروشورات A4 ملون', [['بروشور A4 ورق كوشيه 170 جم وجهين', 'piece', 0, 0, 5000000, sar(0.69)]]],
    ['ستيكر واجهة زجاجية ون واي', [['فينيل ون واي مطبوع', 'm2', 400, 220, 1000, sar(85)], ['تركيب', 'set', 0, 0, 1000, sar(450)]]],
    ['بنر إعلاني خارجي', [['بنر فلكس 440 جم مطبوع', 'm2', 800, 300, 1000, sar(28)], ['إطار حديد', 'meter', 0, 0, 22000, sar(35)]]],
    ['كروت شخصية وأظرف', [['كرت شخصي 350 جم سلوفان مطفي', 'piece', 0, 0, 2000000, sar(0.25)], ['ظرف رسمي مطبوع', 'piece', 0, 0, 1000000, sar(0.6)]]],
    ['رول أب ومعرض', [['رول أب 85×200 مع حقيبة', 'piece', 0, 0, 6000, sar(185)], ['خلفية معرض 3×2.5م', 'm2', 300, 250, 1000, sar(120)]]],
    ['لوحات إرشادية داخلية', [['لوحة أكريليك 3مم مع ستاندات', 'piece', 0, 0, 24000, sar(140)]]],
    ['تغليف سيارات', [['فينيل تغليف سيارة كامل', 'set', 0, 0, 2000, sar(2800)]]],
  ];
  const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

  // ---- quotations (20) & work orders (30)
  const wos = [];
  let q = 0, w = 0;
  for (let i = 0; i < 30; i++) {
    const m = months[Math.min(5, Math.floor(i / 5))]; const day = Math.min(between(1, 26), m === '2026-12' ? 24 : 28);
    const date = `${m}-${String(day).padStart(2, '0')}`; at(date, 9);
    const [title, items] = pick(jobs); const cust = pick(customers);
    const its = items.map(([description, unit, wcm, hcm, qty, price]) => ({ description, unit, width_cm: wcm || null, height_cm: hcm || null, qty: Math.max(1000, Math.round(qty * (0.8 + rnd() * 1.2) / 1000) * 1000), unit_price: Math.round(price * 2.5) }));
    let woId;
    if (q < 20 && i % 3 !== 2) {
      const qid = C.wo.saveQuotation(core, { date, valid_until: date.slice(0, 8) + String(Math.min(28, day + 10)).padStart(2, '0'), customer_name: cust, customer_phone: '05' + between(10000000, 99999999), title, items: its, terms: core.settings().quotation_terms_ar });
      q++;
      if (i % 4 === 0 && q > 2) { C.wo.setQuotationStatus(core, qid, 'sent'); continue; }
      C.wo.setQuotationStatus(core, qid, 'accepted');
      woId = C.wo.convertQuotation(core, qid, { date, due_date: date.slice(0, 8) + String(Math.min(28, day + between(2, 10))).padStart(2, '0'), employee_id: pick(employees) }).work_order_id;
    } else {
      woId = C.wo.saveWorkOrder(core, { date, due_date: date.slice(0, 8) + String(Math.min(28, day + between(2, 12))).padStart(2, '0'), customer_name: cust, customer_phone: '05' + between(10000000, 99999999), title, items: its, employee_id: pick(employees), priority: pick(['normal', 'normal', 'high', 'urgent', 'low']) });
    }
    w++; wos.push({ id: woId, date, m });
  }
  // extra quotations to reach 20, a few rejected/expired
  while (q < 20) { const date = dayOf(2026, 12, between(5, 24)); at(date); const [title, items] = pick(jobs); const qid = C.wo.saveQuotation(core, { date, valid_until: '2026-12-31', customer_name: pick(customers), title, items: items.map(([description, unit, wcm, hcm, qty, price]) => ({ description, unit, width_cm: wcm || null, height_cm: hcm || null, qty, unit_price: price })) }); if (q % 3 === 0) C.wo.setQuotationStatus(core, qid, pick(['rejected', 'expired', 'sent'])); q++; }
  while (w < 30) { const date = dayOf(2026, 12, between(10, 24)); at(date); const [title, items] = pick(jobs); wos.push({ id: C.wo.saveWorkOrder(core, { date, due_date: '2026-12-30', customer_name: pick(customers), title, items: items.map(([description, unit, wcm, hcm, qty, price]) => ({ description, unit, width_cm: wcm || null, height_cm: hcm || null, qty, unit_price: price })), employee_id: pick(employees) }), date, m: '2026-12' }); w++; }

  // ---- receipts linked to work orders (deposit + balance), status progression
  let receipts = 0;
  for (const [i, wo] of wos.entries()) {
    const full = C.wo.getWorkOrder(core, wo.id);
    const ageDays = (Date.parse(TODAY) - Date.parse(wo.date)) / 864e5;
    const dep = Math.round(full.total * 0.5 / 100) * 100;
    at(wo.date, 11);
    if (i % 7 !== 6) { D.create(core, 'receipt', { date: wo.date, box_id: i % 3 === 0 ? bank : main, amount: dep, method: i % 3 === 0 ? 'transfer' : pick(['cash', 'mada', 'cash']), bank_ref: i % 3 === 0 ? 'TRX' + between(100000, 999999) : '', work_order_id: wo.id, memo: `دفعة أولى (50%) — ${full.title}` }); receipts++; }
    const stages = ageDays > 40 ? ['design', 'printing', 'installation', 'delivered'] : ageDays > 20 ? ['design', 'printing', 'installation'] : ageDays > 8 ? ['design', 'printing'] : ageDays > 3 ? ['design'] : [];
    for (const s of stages) C.wo.setWorkOrderStatus(core, wo.id, s);
    if (stages.includes('delivered') && i % 5 !== 4) {
      const d2 = new Date(Date.parse(wo.date) + 864e5 * between(10, 25)).toISOString().slice(0, 10);
      if (d2 <= TODAY) { at(d2, 15); const paid = C.docs.workOrderPaid(core.db, wo.id); D.create(core, 'receipt', { date: d2, box_id: main, amount: full.total - paid, method: pick(['cash', 'mada', 'cheque']), cheque_no: String(between(100000, 999999)), cheque_date: d2, work_order_id: wo.id, memo: `سداد المتبقي — ${full.number}` }); receipts++; }
    }
  }
  if (wos.length > 4) C.wo.setWorkOrderStatus(core, wos[wos.length - 3].id, 'cancelled', 'ألغى العميل الطلب');
  // today's receipts
  at(TODAY, 10); D.create(core, 'receipt', { date: TODAY, box_id: main, amount: sar(3450), received_from: 'شركة دار الضيافة', phone: '0551112223', method: 'cash', memo: 'طباعة بروشورات 5,000 نسخة' }); receipts++;
  D.create(core, 'receipt', { date: TODAY, box_id: main, amount: sar(1150), received_from: 'عميل نقدي', method: 'mada', vat_included: true, memo: 'طباعة فورية — كروت ودعوات' }); receipts++;

  // ---- supplier bills (25) and supplier payments
  let pays = 0; const billCats = [cats['Purchases & Materials'], cats['Purchases & Materials'], cats['Maintenance']];
  const items = ['ألواح أكريليك 3مم', 'فينيل لاصق لامع', 'بنر فلكس 440 جم', 'حبر سولفنت CMYK', 'ألواح فوم 5مم', 'شريط LED خارجي', 'ستيل ذهبي مرآة', 'ألواح كلادينج', 'محولات كهرباء 12V', 'فينيل شفاف ون واي', 'ورق كوشيه 300 جم', 'رول ستيكر مطفي'];
  for (let i = 0; i < 25; i++) {
    const m = months[i % 6]; const date = `${m}-${String(between(2, m === '2026-12' ? 22 : 27)).padStart(2, '0')}`; at(date, 12);
    const s = suppliers[i % 5];
    D.create(core, 'bill', { date, supplier_id: s.id, category_id: pick(billCats), ref_no: 'INV-' + between(4000, 9999), net: sar(between(12, 160) * 50), with_vat: i % 5 !== 3, memo: `فاتورة مشتريات — ${items[i % items.length]}` });
  }
  for (let i = 0; i < 12; i++) {
    const m = months[i % 6]; const date = `${m}-${String(between(5, m === '2026-12' ? 23 : 28)).padStart(2, '0')}`; at(date, 13);
    const s = suppliers[i % 5]; const bal = C.masters.listSuppliers(core).find(x => x.id === s.id).balance;
    const amt = Math.max(sar(500), Math.round(bal * 0.35 / 50000) * 50000);
    if (bal <= 0) continue;
    D.create(core, 'payment', { date, box_id: i % 2 ? bank : main, amount: Math.min(amt, bal), purpose: 'supplier', supplier_id: s.id, method: i % 2 ? 'transfer' : 'cheque', cheque_no: String(between(100000, 999999)), cheque_date: date, bank_ref: 'TRF' + between(1000, 9999), memo: 'سداد دفعة من الحساب' }); pays++;
  }

  // ---- a busy supplier account (multi-page statement): weekly small bills + periodic payments
  for (let i = 0; i < 44; i++) {
    const d = new Date(Date.UTC(2026, 6, 2 + i * 4)).toISOString().slice(0, 10); if (d > TODAY) break; at(d, 14);
    D.create(core, 'bill', { date: d, supplier_id: suppliers[0].id, category_id: cats['Purchases & Materials'], ref_no: 'GA-' + (7100 + i), net: sar(between(6, 40) * 25), with_vat: true, memo: `توريد ${items[i % items.length]}` });
    if (i % 4 === 3) { at(d, 15); const bal = C.masters.listSuppliers(core).find(x => x.id === suppliers[0].id).balance; D.create(core, 'payment', { date: d, box_id: bank, amount: Math.min(bal, sar(2500)), purpose: 'supplier', supplier_id: suppliers[0].id, method: 'transfer', bank_ref: 'TRF' + between(1000, 9999), memo: 'دفعة أسبوعية' }); pays++; }
  }
  // ---- expenses over 6 months (rent, utilities, fuel, marketing, misc) + 1 on supplier credit
  let exps = 0;
  for (const m of months) {
    const last = m === '2026-12' ? 24 : 28;
    at(`${m}-01`, 9); D.create(core, 'expense', { date: `${m}-01`, category_id: cats['Rent'], net: sar(8500), pay_mode: 'box', box_id: bank, method: 'transfer', vendor: 'مكتب العقار المتحد', memo: `إيجار المحل — ${m}` }); exps++;
    for (let k = 0; k < 6; k++) {
      const day = between(3, last); const date = `${m}-${String(day).padStart(2, '0')}`; at(date, 16);
      const [cat, vendor, memo, lo, hi] = pick([[cats['Utilities & Telecom'], 'الشركة السعودية للكهرباء', 'فاتورة كهرباء المحل', 900, 2400], [cats['Utilities & Telecom'], 'STC', 'فاتورة اتصالات وإنترنت', 350, 650], [cats['Transport & Fuel'], 'محطة الدريس', 'وقود سيارة التركيب', 150, 450], [cats['Maintenance'], 'ورشة الصيانة السريعة', 'صيانة ماكينة الطباعة', 600, 2500], [cats['Marketing'], 'إعلانات سناب', 'حملة إعلانية', 500, 1500], [cats['Miscellaneous'], 'بقالة الحي', 'ضيافة ومستلزمات مكتبية', 80, 300], [cats['Government Fees'], 'وزارة التجارة', 'رسوم تجديد', 200, 800]]);
      D.create(core, 'expense', { date, category_id: cat, net: sar(between(lo, hi)), with_vat: k % 2 === 0, pay_mode: 'box', box_id: main, method: pick(['cash', 'mada']), vendor, memo }); exps++;
    }
  }
  at('2026-11-12'); D.create(core, 'expense', { date: '2026-11-12', category_id: cats['Maintenance'], net: sar(1800), with_vat: true, pay_mode: 'supplier', supplier_id: suppliers[3].id, vendor: '', ref_no: 'M-221', memo: 'إصلاح هيكل لوحة عميل' }); exps++;

  // ---- advances (3) + one cash repayment
  at('2026-08-03'); const adv1 = D.create(core, 'advance', { date: '2026-08-03', box_id: main, amount: sar(1500), employee_id: employees[1], installments: 3, start_period: '2026-08', memo: 'سلفة شخصية' });
  at('2026-10-10'); const adv2 = D.create(core, 'advance', { date: '2026-10-10', box_id: main, amount: sar(3000), employee_id: employees[2], installments: 6, start_period: '2026-11', memo: 'سلفة ظرف طارئ' });
  at('2026-12-02'); D.create(core, 'advance', { date: '2026-12-02', box_id: main, amount: sar(2000), employee_id: employees[4], installments: 4, start_period: '2026-12', memo: 'سلفة' });

  // ---- payroll Jul..Nov posted & paid (30 salary vouchers), Dec draft
  for (const m of months.slice(0, 5)) {
    const end = dayOf(+m.slice(0, 4), +m.slice(5), 28); at(end, 17);
    const pid = C.payroll.generate(core, { period: m, date: end, memo: `رواتب ${m}` });
    if (m === '2026-09') { const l = C.payroll.getPayroll(core, pid).lines[3]; C.payroll.updateLine(core, { id: l.id, additions: sar(500), deductions: 0, advance_deduction: l.advance_deduction, note: 'عمولة مبيعات' }); }
    D.post(core, 'payroll', pid);
    for (const l of C.payroll.getPayroll(core, pid).lines) {
      const bx = C.masters.listBoxes(core).sort((a, b) => b.balance - a.balance)[0];
      D.create(core, 'payment', { date: end, box_id: bx.id, amount: l.net, purpose: 'salary', payroll_line_id: l.id, method: 'transfer', bank_ref: 'WPS-' + m.replace('-', ''), memo: `راتب ${m} — ${l.name}` }); pays++;
    }
  }
  at('2026-12-24', 18); C.payroll.generate(core, { period: '2026-12', date: '2026-12-31', memo: 'رواتب ديسمبر' });
  at('2026-11-20'); D.create(core, 'receipt', { date: '2026-11-20', box_id: main, amount: sar(1000), source: 'employee', employee_id: employees[2], advance_id: adv2.id, method: 'cash', memo: 'سداد نقدي جزئي للسلفة' }); receipts++;

  // ---- transfers & a few corrections (cancel/reissue) & drafts
  for (const [date, amt] of [['2026-08-15', 20000], ['2026-10-01', 15000], ['2026-12-10', 10000]]) { at(date); D.create(core, 'transfer', { date, from_box_id: main, to_box_id: bank, amount: sar(amt), memo: 'إيداع نقدية في البنك' }); }
  at('2026-12-20'); D.create(core, 'transfer', { date: '2026-12-20', from_box_id: bank, to_box_id: main, amount: sar(5000), memo: 'سحب نقدية لمصروفات الشهر' });
  at('2026-12-18', 12); const wrong = D.create(core, 'payment', { date: '2026-12-18', box_id: main, amount: sar(750), purpose: 'expense', category_id: cats['Transport & Fuel'], paid_to: 'شركة نقل', memo: 'نقل لوحات — مبلغ خاطئ' }); pays++;
  at('2026-12-18', 13); const re = D.reissue(core, 'payment', wrong.id, 'المبلغ الصحيح 570 ريال'); C.docs.saveDraft(core, 'payment', { ...C.docs.get(core, 'payment', re.id), id: re.id, amount: sar(570), memo: 'نقل لوحات' }); D.post(core, 'payment', re.id); pays++;
  at('2026-12-21', 10); const rc = D.create(core, 'receipt', { date: '2026-12-21', box_id: main, amount: sar(500), received_from: 'عميل', method: 'cash', memo: 'سند مكرر' }); receipts++;
  at('2026-12-21', 11); D.cancel(core, 'receipt', rc.id, 'سند مكرر بالخطأ');
  at(TODAY, 9); D.saveDraft(core, 'payment', { date: TODAY, box_id: main, amount: sar(1200), purpose: 'supplier', supplier_id: suppliers[1].id, method: 'cash', memo: 'دفعة تحت الإعداد' });
  D.saveDraft(core, 'receipt', { date: TODAY, box_id: main, amount: sar(4000), received_from: 'مدارس الرواد الأهلية', method: 'transfer', memo: 'دفعة مقدمة — لوحات إرشادية' });

  // =========================== v2: customers, inventory, sales tax invoices, notes, allocations ===========================
  at('2026-06-28', 9);
  core.setSetting('print', { ...core.settings().print, bank_name: 'مصرف الراجحي', bank_iban: 'SA1780000123608010167519', bank_account_name: 'كذا لون للدعاية والإعلان' });
  core.setSetting('invoice_terms_ar', core.settings().invoice_terms_ar);
  const ccs = ['الإنتاج والطباعة', 'التركيب والمواقع', 'الإدارة'].map((n, i) => C.gl.saveCostCenter(core, { name_ar: n, name_en: ['Production', 'Installation', 'Administration'][i] }));
  const wh1 = C.inventory.defaultWarehouse(core.db); const wh2 = C.inventory.saveWarehouse(core, { name: 'مستودع الورشة — السلي', address: 'الرياض، حي السلي' });
  const pc = Object.fromEntries([['خامات اللوحات', 'Signage materials'], ['أحبار ومستهلكات', 'Inks & consumables'], ['ورق ومطبوعات', 'Paper & print'], ['خدمات', 'Services']].map(([a, e]) => [e, C.inventory.saveCategory(core, { name_ar: a, name_en: e })]));
  const P = {};
  const prod = (k, o) => { P[k] = C.inventory.saveProduct(core, o); };
  prod('acr3', { name_ar: 'لوح أكريليك شفاف 3 مم', name_en: 'Clear acrylic sheet 3mm', unit: 'sheet', category_id: pc['Signage materials'], sale_price: sar(260), cost: sar(150), min_stock: 20000, barcode: '6281000010011' });
  prod('acr5', { name_ar: 'لوح أكريليك أبيض 5 مم', name_en: 'White acrylic sheet 5mm', unit: 'sheet', category_id: pc['Signage materials'], sale_price: sar(390), cost: sar(230), min_stock: 15000, barcode: '6281000010028' });
  prod('flex', { name_ar: 'رول فلكس 440 جرام', name_en: 'Flex banner roll 440gsm', unit: 'm2', category_id: pc['Signage materials'], sale_price: sar(28), cost: sar(9), min_stock: 200000, units: [{ unit: 'roll', factor: 50000 }] });
  prod('vinyl', { name_ar: 'فينيل لاصق مطفي', name_en: 'Matte self-adhesive vinyl', unit: 'm2', category_id: pc['Signage materials'], sale_price: sar(35), cost: sar(12), min_stock: 100000 });
  prod('comp', { name_ar: 'لوح كلادينج 4 مم', name_en: 'Aluminium composite panel 4mm', unit: 'sheet', category_id: pc['Signage materials'], sale_price: sar(420), cost: sar(260), min_stock: 10000 });
  prod('led', { name_ar: 'وحدة إضاءة LED', name_en: 'LED module', unit: 'piece', category_id: pc['Signage materials'], sale_price: sar(9), cost: sar(4), min_stock: 500000, units: [{ unit: 'box', factor: 100000 }] });
  prod('ink', { name_ar: 'حبر إيكو سولفنت', name_en: 'Eco-solvent ink', unit: 'liter', category_id: pc['Inks & consumables'], sale_price: sar(180), cost: sar(95), min_stock: 10000, units: [{ unit: 'carton', factor: 4000 }] });
  prod('paper', { name_ar: 'ورق كوشيه 300 جرام', name_en: 'Coated paper 300gsm', unit: 'pack', category_id: pc['Paper & print'], sale_price: sar(95), cost: sar(55), min_stock: 30000 });
  prod('rollup', { name_ar: 'ستاند رول أب 85×200', name_en: 'Roll-up stand 85x200', unit: 'piece', category_id: pc['Signage materials'], sale_price: sar(220), cost: sar(110), min_stock: 10000 });
  prod('book', { name_ar: 'كتيب تعليمي مطبوع', name_en: 'Printed education booklet', unit: 'piece', category_id: pc['Paper & print'], sale_price: sar(12), cost: sar(5), vat_cat: 'Z', exempt_code: 'VATEX-SA-EDU' });
  prod('design', { name_ar: 'تصميم هوية بصرية', name_en: 'Brand identity design', type: 'service', category_id: pc.Services, sale_price: sar(3500) });
  prod('install', { name_ar: 'تركيب لوحات بالموقع', name_en: 'On-site signage installation', type: 'service', category_id: pc.Services, sale_price: sar(450), unit: 'hour' });
  prod('print', { name_ar: 'طباعة رقمية عالية الدقة', name_en: 'High-resolution digital printing', type: 'service', category_id: pc.Services, sale_price: sar(45), unit: 'm2' });
  prod('export', { name_ar: 'تصميم لعميل خارجي (تصدير خدمات)', name_en: 'Design services (export)', type: 'service', category_id: pc.Services, sale_price: sar(2000), vat_cat: 'Z', exempt_code: 'VATEX-SA-33' });
  prod('box', { name_ar: 'لوحة أكريليك مضيئة جاهزة', name_en: 'Illuminated acrylic sign (ready)', unit: 'piece', category_id: pc['Signage materials'], sale_price: sar(1850), cost: sar(900), min_stock: 3000 });
  D.create(core, 'stock', { date: '2026-06-30', kind: 'opening', warehouse_id: wh1, memo: 'جرد أول المدة', lines: [
    { product_id: P.acr3, qty: 60000, unit_cost: sar(150) }, { product_id: P.acr5, qty: 140000, unit_cost: sar(230) }, { product_id: P.flex, qty: 3000000, unit_cost: sar(9) }, { product_id: P.vinyl, qty: 2000000, unit_cost: sar(12) },
    { product_id: P.comp, qty: 30000, unit_cost: sar(260) }, { product_id: P.led, qty: 2000000, unit_cost: sar(4) }, { product_id: P.ink, qty: 40000, unit_cost: sar(95) }, { product_id: P.paper, qty: 400000, unit_cost: sar(55) },
    { product_id: P.rollup, qty: 160000, unit_cost: sar(110) }, { product_id: P.book, qty: 3000000, unit_cost: sar(5) }, { product_id: P.box, qty: 70000, unit_cost: sar(900) }] });
  D.create(core, 'stock', { date: '2026-06-30', kind: 'opening', warehouse_id: wh2, memo: 'جرد أول المدة — الورشة', lines: [{ product_id: P.flex, qty: 300000, unit_cost: sar(9) }, { product_id: P.vinyl, qty: 150000, unit_cost: sar(12) }, { product_id: P.ink, qty: 12000, unit_cost: sar(95) }] });
  const CUSTS = [
    ['شركة الأفق التجارية', 'Al Ofoq Trading Co.', '399999999800003', '1010222333', '4521', 'شارع التحلية', 'السليمانية', 'الرياض', '12245', '1234', 5000000, 30],
    ['مدارس الرواد الأهلية', 'Al Rowad Private Schools', '300555666700003', '1010444555', '3310', 'طريق الأمير تركي', 'الملقا', 'الرياض', '13521', '6620', 3000000, 30],
    ['مطاعم بيت الشاورما', 'Shawarma House Restaurants', '301777888900003', '1010666777', '8112', 'شارع الأمير محمد بن عبدالعزيز', 'العليا', 'الرياض', '12241', '3301', 1500000, 15],
    ['مستشفى الشفاء التخصصي', 'Al Shifa Specialist Hospital', '302123456700003', '1010888999', '6230', 'طريق الملك عبدالله', 'الحمراء', 'الرياض', '13216', '2210', 8000000, 45],
    ['مجموعة دار الضيافة', 'Dar Al Diyafa Group', '303987654300003', '4030111222', '2741', 'طريق المدينة', 'الروضة', 'جدة', '23435', '8812', 4000000, 30],
    ['معرض النخبة للسيارات', 'Elite Auto Showroom', '304246813500003', '2050333444', '9081', 'طريق الملك فهد', 'الراكة', 'الخبر', '34227', '4417', 2500000, 30],
    ['مكتبة جرير — فرع النخيل', 'Jarir Bookstore — Nakheel', '305135792400003', '1010555666', '7720', 'طريق الملك فهد', 'النخيل', 'الرياض', '12382', '5531', 6000000, 30],
    ['صالون لمسة للتجميل', 'Lamsa Beauty Salon', '', '', '1182', 'شارع العروبة', 'الورود', 'الرياض', '12251', '', 0, 0],
    ['جمعية البر الخيرية', 'Al Birr Charity', '306111222300003', '1010777888', '4410', 'شارع الستين', 'الملز', 'الرياض', '12629', '7745', 1000000, 30],
    ['شركة رؤية للتقنية', 'Ruyah Tech Co.', '307000111200003', '1010999000', '2290', 'طريق أبي بكر الصديق', 'التعاون', 'الرياض', '12478', '3390', 3500000, 30],
    ['Gulf Events LLC (Dubai)', 'Gulf Events LLC (Dubai)', '', '', '', 'Sheikh Zayed Rd', 'Trade Centre', 'Dubai', '00000', '', 0, 30],
    ['مؤسسة الإتقان للمقاولات', 'Al Itqan Contracting', '308321654900003', '1010123987', '5560', 'شارع عثمان بن عفان', 'المصيف', 'الرياض', '12463', '9921', 5000000, 60],
  ];
  const CU = CUSTS.map(([n, ne, vat, cr, b, st, dist, city, pz, add, lim, terms], i) => C.sales.saveCustomer(core, { name: n, name_en: ne, kind: vat ? 'business' : (i === 10 ? 'business' : 'individual'), vat_no: vat || null, cr_no: cr || null,
    id_type: !vat && i === 10 ? 'OTH' : null, id_no: !vat && i === 10 ? 'DXB-778812' : null, building_no: b || null, street: st, district: dist, city, postal_code: i === 10 ? null : pz, additional_no: add || null, country: i === 10 ? 'AE' : 'SA',
    phone: '05' + between(10000000, 99999999), email: i < 7 ? `ap${i + 1}@example.sa` : null, credit_limit: lim, payment_terms: terms, contact: pick(['أ. خالد', 'أ. منيرة', 'م. سعد', 'أ. ريم']) }));
  const walk = C.sales.walkIn(core);
  // purchases with lines (inventory in) + allocated supplier payments
  const supIds = core.db.all('SELECT id FROM suppliers ORDER BY id').map(r => r.id);
  const buys = [['2026-07-08', P.acr3, 40000, 150], ['2026-08-12', P.flex, 500000, 9.2], ['2026-09-03', P.ink, 20000, 96], ['2026-10-06', P.comp, 20000, 255], ['2026-11-04', P.led, 1000000, 4.1], ['2026-12-02', P.acr5, 30000, 232], ['2026-12-09', P.vinyl, 200000, 12.5]];
  for (const [i, [date, pid, qty, price]] of buys.entries()) {
    at(date, 11);
    const b = D.create(core, 'bill', { date, supplier_id: supIds[i % 3 === 1 ? 1 : i % 3 === 2 ? 2 : 0], ref_no: 'SINV-' + (7700 + i), warehouse_id: i === 1 ? wh2 : wh1, due_date: date.slice(0, 8) + '28', memo: 'فاتورة مشتريات خامات',
      lines: [{ product_id: pid, qty, unit_price: sar(price), with_vat: true }, ...(i % 2 ? [{ category_id: cats['Transport & Fuel'], description: 'أجور شحن', qty: 1000, unit_price: sar(120), with_vat: true }] : [])] });
    if (i < 5) { at(date.slice(0, 8) + '25', 12); const bb = C.docs.get(core, 'bill', b.id); const amt = i % 2 ? Math.round(bb.total / 2) : bb.total; D.create(core, 'payment', { date: date.slice(0, 8) + '25', box_id: bank, amount: amt, purpose: 'supplier', supplier_id: bb.supplier_id, method: 'transfer', bank_ref: 'TRX' + (88100 + i), memo: 'سداد ' + bb.number, allocations: [{ bill_id: b.id, amount: amt }] }); }
  }
  // stock transfer + adjustment
  at('2026-10-15'); D.create(core, 'stock', { date: '2026-10-15', kind: 'transfer', warehouse_id: wh1, to_warehouse_id: wh2, memo: 'تحويل خامات للورشة', lines: [{ product_id: P.acr3, qty: 10000 }, { product_id: P.comp, qty: 5000 }] });
  at('2026-11-30'); D.create(core, 'stock', { date: '2026-11-30', kind: 'adjustment', warehouse_id: wh1, reason: 'جرد نهاية نوفمبر', memo: 'فروقات الجرد', lines: [{ product_id: P.vinyl, qty: -12500, note: 'تلف' }, { product_id: P.paper, qty: 2000, note: 'زيادة جرد' }] });
  // 60 sales documents (standard + simplified), with discounts, services, zero-rated, exports
  const sales = []; const months6 = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  const LINES = [
    () => ({ product_id: P.box, qty: 1000 * between(1, 3), unit_price: sar(1850), disc_pct: pick([0, 0, 500]) }),
    () => ({ product_id: P.flex, unit: 'm2', width_cm: pick([300, 400, 600]), height_cm: pick([100, 150, 200]), qty: 1000 * between(1, 4), unit_price: sar(28) }),
    () => ({ product_id: P.print, unit: 'm2', width_cm: pick([100, 200]), height_cm: pick([100, 150]), qty: 1000 * between(2, 10), unit_price: sar(45) }),
    () => ({ product_id: P.rollup, qty: 1000 * between(2, 6), unit_price: sar(220) }),
    () => ({ product_id: P.design, qty: 1000, unit_price: sar(pick([2500, 3500, 4200])) }),
    () => ({ product_id: P.install, qty: 1000 * between(2, 8), unit_price: sar(450) }),
    () => ({ product_id: P.acr5, qty: 1000 * between(1, 4), unit_price: sar(390) }),
    () => ({ product_id: P.paper, qty: 1000 * between(2, 5), unit_price: sar(95), line_discount: sar(pick([0, 20])) }),
    () => ({ description: 'خدمة تغليف وتوصيل داخل الرياض', qty: 1000, unit_price: sar(150) }),
    () => ({ product_id: P.vinyl, unit: 'm2', qty: 1000 * between(5, 20), unit_price: sar(35) }),
  ];
  let n = 0;
  for (const m of months6) {
    for (let k = 0; k < 11; k++) {
      const day = m === '2026-12' ? Math.min(24, 2 + k * 2) : Math.min(28, 2 + k * 2 + between(0, 1)); const date = `${m}-${String(day).padStart(2, '0')}`; at(date, 10 + (k % 6));
      const simplified = k % 5 === 3 || k % 5 === 4; n++;
      const cust = simplified ? (k % 2 ? walk : CU[7]) : CU[k % 2 ? (k + months6.indexOf(m)) % 7 : (k + 3) % 10 === 7 ? 0 : (k + 3) % 10];
      let lines = Array.from({ length: between(1, 4) }, () => pick(LINES)());
      if (cust === CU[1] && !simplified) lines.push({ product_id: P.book, qty: 1000 * between(100, 300), unit_price: sar(12) });
      if (n === 23) { lines = []; for (let j = 0; j < 40; j++) lines.push(LINES[j % LINES.length]()); }
      const x = { date, inv_type: simplified ? 'simplified' : 'standard', customer_id: cust, buyer_name: simplified && cust === walk ? pick(['', 'عبدالله', 'سارة']) : undefined, warehouse_id: k % 2 && lines.every(l => !l.product_id || [P.flex, P.vinyl, P.print, P.design, P.install].includes(l.product_id)) ? wh2 : wh1,
        doc_discount: k % 6 === 0 ? sar(pick([50, 100, 250])) : 0, payment_means: simplified ? pick(['10', '48']) : pick(['30', '42', '10']), memo: pick(['لوحات واجهة', 'مطبوعات دعائية', 'حملة إعلانية', 'تجهيز معرض']), cost_center_id: pick(ccs),
        terms: simplified ? '' : core.settings().invoice_terms_ar, supply_date: date, lines };
      try {
        const r = D.create(core, 'invoice', x); sales.push({ id: r.id, date, simplified, cust });
        if (simplified) { const inv = C.sales.getInvoice(core, r.id); D.create(core, 'receipt', { date, box_id: main, amount: inv.total, method: x.payment_means === '48' ? 'mada' : 'cash', source: 'customer', customer_id: cust, memo: inv.number, allocations: [{ invoice_id: r.id, amount: inv.total }] }); }
      } catch (e) { if (e.code !== 'INSUFFICIENT_STOCK') throw e; if (process.env.SEED_DEBUG) console.error('skip', date, e.params); }
    }
  }
  // export of services to Dubai (zero-rated 33)
  at('2026-11-18'); sales.push({ id: D.create(core, 'invoice', { date: '2026-11-18', inv_type: 'standard', customer_id: CU[10], payment_means: '30', memo: 'تصميم هوية لمعرض دبي', supply_date: '2026-11-18', lines: [{ product_id: P.export, qty: 1000, unit_price: sar(6500) }] }).id, date: '2026-11-18', cust: CU[10] });
  // receipts with allocations: partial and multi-invoice
  for (const c of CU.slice(0, 7)) {
    const open = C.sales.openInvoices(core, c); if (!open.length) continue;
    const take = open.slice(0, Math.min(open.length, 3)); const last = take[take.length - 1];
    const date = last.date > '2026-12-20' ? last.date : (last.date.slice(0, 8) + '27' > last.date ? last.date.slice(0, 8) + '27' : last.date); at(date, 15);
    const allocs = take.map((o, i) => ({ invoice_id: o.id, amount: i === take.length - 1 ? Math.round(o.remaining / 2) : o.remaining }));
    D.create(core, 'receipt', { date, box_id: bank, amount: allocs.reduce((a, b) => a + b.amount, 0) + (c === CU[0] ? sar(500) : 0), method: 'transfer', bank_ref: 'SADAD-' + between(100000, 999999), source: 'customer', customer_id: c, memo: 'سداد فواتير', allocations: allocs });
  }
  // credit notes: one full (cancellation), partial return, price allowance; debit notes
  const std = sales.filter(s => !s.simplified);
  at('2026-12-21', 9); C.sales.creditFull(core, std[std.length - 3].id, { reason: 'إلغاء الطلب من العميل قبل التنفيذ', reason_code: 'cancel', date: '2026-12-21' });
  const ret = C.sales.getInvoice(core, std[5].id); const rl = ret.lines.find(l => l.product_type === 'product') || ret.lines[0];
  at('2026-12-21', 10); D.create(core, 'invoice', { kind: 'credit', ref_invoice_id: ret.id, customer_id: ret.customer_id, date: '2026-12-21', reason: 'إرجاع جزء من الكمية لوجود عيب مصنعي', reason_code: 'return', restock: 1, lines: [{ product_id: rl.product_id, ref_line_id: rl.id, description: rl.description, unit: rl.unit, width_cm: rl.width_cm, height_cm: rl.height_cm, qty: rl.width_cm ? 1000 : Math.min(rl.qty, 1000), unit_price: rl.unit_price, vat_cat: rl.vat_cat }] });
  const alw = C.sales.getInvoice(core, std[9].id);
  at('2026-12-22', 10); D.create(core, 'invoice', { kind: 'credit', ref_invoice_id: alw.id, customer_id: alw.customer_id, date: '2026-12-22', reason: 'خصم لاحق لتأخر التسليم', reason_code: 'discount', restock: 0, lines: [{ description: 'خصم مسموح به — تأخر التسليم', qty: 1000, unit_price: sar(200) }] });
  const simp = sales.filter(s => s.simplified);
  const sr = C.sales.getInvoice(core, simp[2].id);
  at('2026-12-22', 11); D.create(core, 'invoice', { kind: 'credit', ref_invoice_id: sr.id, customer_id: sr.customer_id, date: '2026-12-22', reason: 'استرجاع جزئي — عميل نقدي', reason_code: 'return', restock: 0, lines: [{ description: 'استرجاع جزئي', qty: 1000, unit_price: Math.min(sar(50), sr.lines[0].net) }] });
  const db1 = C.sales.getInvoice(core, std[12].id);
  at('2026-12-23', 10); D.create(core, 'invoice', { kind: 'debit', ref_invoice_id: db1.id, customer_id: db1.customer_id, date: '2026-12-23', reason: 'أعمال تركيب إضافية بطلب العميل', reason_code: 'extra_charge', lines: [{ product_id: P.install, qty: 2000, unit_price: sar(450) }] });
  at('2026-12-23', 11); D.create(core, 'invoice', { kind: 'debit', ref_invoice_id: std[14].id, customer_id: C.sales.getInvoice(core, std[14].id).customer_id, date: '2026-12-23', reason: 'فرق سعر خامات', reason_code: 'price_adjust', lines: [{ description: 'فرق سعر خامات مستوردة', qty: 1000, unit_price: sar(320) }] });
  // quotations v2 linked to customers: approved → converted to invoice (+ work order)
  at('2026-12-15', 9);
  const qv2 = C.wo.saveQuotation(core, { date: '2026-12-15', valid_until: '2026-12-31', customer_id: CU[3], title: 'لوحات إرشادية للمستشفى', doc_discount: sar(300), items: [{ product_id: P.box, qty: 4000, unit_price: sar(1850) }, { product_id: P.install, qty: 6000, unit_price: sar(450) }, { product_id: P.design, qty: 1000, unit_price: sar(3500) }], terms: core.settings().quotation_terms_ar });
  C.wo.setQuotationStatus(core, qv2, 'sent'); C.wo.setQuotationStatus(core, qv2, 'accepted');
  const conv = C.wo.convertQuotation(core, qv2, { to: 'both', date: '2026-12-15', due_date: '2026-12-29', employee_id: employees[0], inv_type: 'standard' });
  C.wo.saveTasks(core, conv.work_order_id, [{ title: 'اعتماد التصميم من العميل', stage: 'design', done: true }, { title: 'قص الأكريليك وتجهيز الإضاءة', stage: 'printing', done: true }, { title: 'التركيب بالموقع', stage: 'installation' }, { title: 'تسليم ومحضر استلام', stage: 'delivered' }]);
  C.wo.setWorkOrderStatus(core, conv.work_order_id, 'printing');
  at('2026-12-16', 10); D.post(core, 'invoice', conv.invoice_id);
  const q3 = C.wo.saveQuotation(core, { date: '2026-12-20', valid_until: '2027-01-05', customer_id: CU[6], title: 'مطبوعات موسم العودة للمدارس', items: [{ product_id: P.paper, qty: 20000, unit_price: sar(95) }, { product_id: P.rollup, qty: 6000, unit_price: sar(220) }] });
  C.wo.setQuotationStatus(core, q3, 'sent');
  C.wo.saveQuotation(core, { date: '2026-12-22', valid_until: '2027-01-10', customer_id: CU[9], title: 'هوية بصرية متكاملة', items: [{ product_id: P.design, qty: 1000, unit_price: sar(4200) }] });
  // checklists on open work orders + manual journal + draft invoice + period lock
  for (const w2 of core.db.all("SELECT id FROM work_orders WHERE status NOT IN ('delivered','cancelled') ORDER BY id LIMIT 8")) C.wo.saveTasks(core, w2.id, [{ title: 'التصميم والمراجعة', stage: 'design', done: rnd() > 0.3 }, { title: 'الطباعة / التصنيع', stage: 'printing', done: rnd() > 0.6 }, { title: 'التركيب', stage: 'installation' }]);
  at('2026-12-24', 16); D.create(core, 'journal', { date: '2026-12-24', memo: 'قيد استحقاق إيجار المستودع — ديسمبر', ref: 'ACR-12', lines: [{ account_id: core.db.val('SELECT account_id FROM expense_categories WHERE name_en=?', ['Rent']), debit: sar(4000), cost_center_id: ccs[2] }, { account_id: C.gl.saveAccount(core, { parent_id: core.db.val("SELECT id FROM accounts WHERE code='2104'"), name_ar: 'إيجارات مستحقة', name_en: 'Accrued Rent' }), credit: sar(4000) }] });
  at(TODAY, 10); D.saveDraft(core, 'invoice', { date: TODAY, inv_type: 'standard', customer_id: CU[2], memo: 'منيو مضيء — مسودة', lines: [{ product_id: P.box, qty: 2000, unit_price: sar(1850) }, { product_id: P.install, qty: 3000, unit_price: sar(450) }] });
  for (const per of core.db.all("SELECT id FROM fiscal_periods WHERE end_date<'2026-07-01' ORDER BY start_date")) C.gl.setPeriodLock(core, per.id, true);

  realPersist(); store.persist = realPersist; store.persist();
  const integ = C.integrity.integrity(core);
  const cnt = tb => core.db.val(`SELECT COUNT(*) FROM ${tb}`);
  console.log(JSON.stringify({ file, invoices: cnt('sales_invoices'), customers: cnt('customers'), products: cnt('products'), stock_moves: cnt('stock_moves'), users: cnt('users'), boxes: cnt('cash_boxes'), suppliers: cnt('suppliers'), employees: cnt('employees'), work_orders: cnt('work_orders'), quotations: cnt('quotations'), receipts: cnt('receipts'), payments: cnt('payments'), vouchers: cnt('receipts') + cnt('payments'), expenses: cnt('expenses'), bills: cnt('supplier_bills'), advances: cnt('advances'), payrolls: cnt('payrolls'), journal_entries: cnt('journal_entries'), integrity_ok: integ.ok }, null, 1));
  if (!integ.ok) { console.error(integ.checks.filter(c => !c.ok)); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
