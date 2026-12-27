'use strict';
// Versioned schema migrations. Each migration runs once inside a transaction.

const DOC_COLS = `
  number TEXT UNIQUE,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  memo TEXT NOT NULL DEFAULT '',
  entry_id INTEGER REFERENCES journal_entries(id),
  reversal_entry_id INTEGER REFERENCES journal_entries(id),
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL,
  updated_at TEXT,
  posted_by INTEGER REFERENCES users(id), posted_at TEXT,
  cancelled_by INTEGER REFERENCES users(id), cancelled_at TEXT, cancel_reason TEXT`;

const PAY_COLS = `
  box_id INTEGER NOT NULL REFERENCES cash_boxes(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash','transfer','mada','cheque')),
  cheque_no TEXT, cheque_date TEXT, bank_ref TEXT`;

const MIGRATIONS = [
  { version: 1, name: 'initial schema', sql: `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','accountant','staff')), perms TEXT,
  pass_hash TEXT NOT NULL, avatar TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, last_login TEXT);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, user_id INTEGER, action TEXT NOT NULL,
  entity TEXT, entity_id INTEGER, details TEXT);
CREATE INDEX ix_audit_entity ON audit_log(entity, entity_id);

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  kind TEXT NOT NULL, ref_id INTEGER, system INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE INDEX ix_accounts_kind ON accounts(kind, ref_id);

CREATE TABLE journal_entries (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, doc_type TEXT NOT NULL, doc_id INTEGER NOT NULL,
  memo TEXT NOT NULL DEFAULT '', is_reversal INTEGER NOT NULL DEFAULT 0, reverses_id INTEGER REFERENCES journal_entries(id),
  created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ix_je_doc ON journal_entries(doc_type, doc_id);
CREATE INDEX ix_je_date ON journal_entries(date);
CREATE TABLE journal_lines (
  id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES journal_entries(id),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  debit INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0), credit INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
  memo TEXT NOT NULL DEFAULT '', CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)));
CREATE INDEX ix_jl_entry ON journal_lines(entry_id);
CREATE INDEX ix_jl_account ON journal_lines(account_id);
-- ledger rows are append-only
CREATE TRIGGER tr_jl_noupdate BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT,'LEDGER_IMMUTABLE'); END;
CREATE TRIGGER tr_jl_nodelete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT,'LEDGER_IMMUTABLE'); END;
CREATE TRIGGER tr_je_nodelete BEFORE DELETE ON journal_entries BEGIN SELECT RAISE(ABORT,'LEDGER_IMMUTABLE'); END;

CREATE TABLE sequences (doc_type TEXT NOT NULL, year INTEGER NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (doc_type, year));

CREATE TABLE cash_boxes (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'cash' CHECK (kind IN ('cash','bank')),
  account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id), bank_name TEXT, iban TEXT,
  is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, vat_no TEXT, cr_no TEXT, phone TEXT, email TEXT,
  address TEXT, contact TEXT, notes TEXT, account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE employees (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, job TEXT, phone TEXT, national_id TEXT,
  hire_date TEXT, basic INTEGER NOT NULL DEFAULT 0 CHECK (basic >= 0), allowances INTEGER NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  iban TEXT, notes TEXT, adv_account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE expense_categories (
  id INTEGER PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
  account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id), active INTEGER NOT NULL DEFAULT 1);

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, filename TEXT NOT NULL,
  mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ix_att ON attachments(entity, entity_id);

-- Non-accounting, numbered at creation and never deleted (cancel via status) => gap-free.
CREATE TABLE quotations (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL, valid_until TEXT,
  customer_name TEXT NOT NULL, customer_phone TEXT, customer_vat TEXT, title TEXT NOT NULL DEFAULT '',
  vat_rate INTEGER NOT NULL, vat_enabled INTEGER NOT NULL DEFAULT 1,
  subtotal INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  terms TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','expired','converted','cancelled')),
  work_order_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE TABLE quotation_items (
  id INTEGER PRIMARY KEY, quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  description TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'piece', width_cm INTEGER, height_cm INTEGER,
  qty INTEGER NOT NULL, unit_price INTEGER NOT NULL, billable_qty INTEGER NOT NULL,
  line_net INTEGER NOT NULL, line_vat INTEGER NOT NULL, line_total INTEGER NOT NULL);
CREATE TABLE work_orders (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL, due_date TEXT,
  customer_name TEXT NOT NULL, customer_phone TEXT, title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','design','printing','installation','delivered','cancelled')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  employee_id INTEGER REFERENCES employees(id), quotation_id INTEGER REFERENCES quotations(id),
  vat_rate INTEGER NOT NULL, vat_enabled INTEGER NOT NULL DEFAULT 1,
  subtotal INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT, delivered_at TEXT);
CREATE TABLE work_order_items (
  id INTEGER PRIMARY KEY, work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  description TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'piece', width_cm INTEGER, height_cm INTEGER,
  qty INTEGER NOT NULL, unit_price INTEGER NOT NULL, billable_qty INTEGER NOT NULL,
  line_net INTEGER NOT NULL, line_vat INTEGER NOT NULL, line_total INTEGER NOT NULL);
CREATE TABLE work_order_log (id INTEGER PRIMARY KEY, work_order_id INTEGER NOT NULL REFERENCES work_orders(id), ts TEXT NOT NULL, user_id INTEGER, from_status TEXT, to_status TEXT NOT NULL, note TEXT);

-- Accounting documents (numbered at posting => gap-free).
CREATE TABLE receipts (id INTEGER PRIMARY KEY, ${DOC_COLS}, ${PAY_COLS},
  source TEXT NOT NULL DEFAULT 'income' CHECK (source IN ('income','employee','capital')),
  received_from TEXT NOT NULL DEFAULT '', phone TEXT,
  work_order_id INTEGER REFERENCES work_orders(id), employee_id INTEGER REFERENCES employees(id), advance_id INTEGER,
  vat_included INTEGER NOT NULL DEFAULT 0, vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0);
CREATE TABLE payments (id INTEGER PRIMARY KEY, ${DOC_COLS}, ${PAY_COLS},
  purpose TEXT NOT NULL CHECK (purpose IN ('supplier','salary','expense','capital')),
  paid_to TEXT NOT NULL DEFAULT '',
  supplier_id INTEGER REFERENCES suppliers(id), employee_id INTEGER REFERENCES employees(id),
  payroll_line_id INTEGER, category_id INTEGER REFERENCES expense_categories(id),
  vat_included INTEGER NOT NULL DEFAULT 0, vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0);
CREATE TABLE expenses (id INTEGER PRIMARY KEY, ${DOC_COLS},
  category_id INTEGER NOT NULL REFERENCES expense_categories(id),
  net INTEGER NOT NULL CHECK (net > 0), vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0 CHECK (vat >= 0), total INTEGER NOT NULL,
  pay_mode TEXT NOT NULL CHECK (pay_mode IN ('box','supplier')),
  box_id INTEGER REFERENCES cash_boxes(id), supplier_id INTEGER REFERENCES suppliers(id),
  method TEXT NOT NULL DEFAULT 'cash', ref_no TEXT, vendor TEXT NOT NULL DEFAULT '');
CREATE TABLE supplier_bills (id INTEGER PRIMARY KEY, ${DOC_COLS},
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id), category_id INTEGER NOT NULL REFERENCES expense_categories(id),
  ref_no TEXT, net INTEGER NOT NULL CHECK (net > 0), vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0 CHECK (vat >= 0), total INTEGER NOT NULL);
CREATE TABLE transfers (id INTEGER PRIMARY KEY, ${DOC_COLS},
  from_box_id INTEGER NOT NULL REFERENCES cash_boxes(id), to_box_id INTEGER NOT NULL REFERENCES cash_boxes(id),
  amount INTEGER NOT NULL CHECK (amount > 0), CHECK (from_box_id <> to_box_id));
CREATE TABLE openings (id INTEGER PRIMARY KEY, ${DOC_COLS},
  target TEXT NOT NULL CHECK (target IN ('box','supplier','employee')), target_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0));
CREATE TABLE advances (id INTEGER PRIMARY KEY, ${DOC_COLS}, ${PAY_COLS},
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  installments INTEGER NOT NULL CHECK (installments >= 1), installment INTEGER NOT NULL CHECK (installment > 0),
  start_period TEXT NOT NULL);
CREATE TABLE payrolls (id INTEGER PRIMARY KEY, ${DOC_COLS},
  period TEXT NOT NULL, gross INTEGER NOT NULL DEFAULT 0, deductions INTEGER NOT NULL DEFAULT 0,
  advances INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX ux_payroll_period ON payrolls(period) WHERE status IN ('draft','posted');
CREATE TABLE payroll_lines (
  id INTEGER PRIMARY KEY, payroll_id INTEGER NOT NULL REFERENCES payrolls(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  basic INTEGER NOT NULL, allowances INTEGER NOT NULL, additions INTEGER NOT NULL DEFAULT 0,
  deductions INTEGER NOT NULL DEFAULT 0, advance_deduction INTEGER NOT NULL DEFAULT 0,
  net INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', UNIQUE (payroll_id, employee_id));
CREATE TABLE payroll_advance_alloc (
  id INTEGER PRIMARY KEY, payroll_line_id INTEGER NOT NULL REFERENCES payroll_lines(id) ON DELETE CASCADE,
  advance_id INTEGER NOT NULL REFERENCES advances(id), amount INTEGER NOT NULL CHECK (amount > 0));
` },
  { version: 2, name: 'reporting indexes', sql: `
CREATE INDEX ix_receipts_wo ON receipts(work_order_id);
CREATE INDEX ix_payments_pl ON payments(payroll_line_id);
CREATE INDEX ix_wo_status ON work_orders(status);
` },
  { version: 3, name: 'v2: chart tree, customers, sales invoices, inventory, fiscal periods, cost centers, journals, ZATCA, roles', fkOff: true, sql: `
-- ---------- chart of accounts tree (Saudi-style numeric codes) ----------
ALTER TABLE accounts ADD COLUMN parent_id INTEGER REFERENCES accounts(id);
ALTER TABLE accounts ADD COLUMN is_group INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN notes TEXT NOT NULL DEFAULT '';
UPDATE accounts SET code = CASE
  WHEN code LIKE '11.%' THEN '1101' || substr(code,4)
  WHEN code LIKE '12.%' THEN '1102' || substr(code,4)
  WHEN code LIKE '13.%' THEN '1106' || substr(code,4)
  WHEN code = '14.000' THEN '1105001'
  WHEN code LIKE '21.%' THEN '2101' || substr(code,4)
  WHEN code = '22.000' THEN '2103001'
  WHEN code = '23.000' THEN '2102001'
  WHEN code = '31.000' THEN '3101001'
  WHEN code = '41.000' THEN '4201001'
  WHEN code = '51.000' THEN '5201001'
  WHEN code LIKE '52.%' THEN '5202' || substr(code,4)
  ELSE code END;
UPDATE accounts SET name_ar='إيرادات أخرى (مقبوضات)', name_en='Other Income (Receipts)' WHERE kind='income' AND ref_id IS NULL;

CREATE TABLE cost_centers (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
ALTER TABLE journal_lines ADD COLUMN cost_center_id INTEGER REFERENCES cost_centers(id);
CREATE INDEX ix_jl_cc ON journal_lines(cost_center_id);
ALTER TABLE expenses ADD COLUMN cost_center_id INTEGER REFERENCES cost_centers(id);

-- ---------- fiscal years & periods ----------
CREATE TABLE fiscal_years (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')), closing_entry_id INTEGER, closed_by INTEGER, closed_at TEXT);
CREATE TABLE fiscal_periods (id INTEGER PRIMARY KEY, year_id INTEGER NOT NULL REFERENCES fiscal_years(id), name TEXT NOT NULL,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0, locked_by INTEGER, locked_at TEXT);
CREATE INDEX ix_fp_dates ON fiscal_periods(start_date, end_date);

-- ---------- customers ----------
CREATE TABLE customers (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'business' CHECK (kind IN ('business','individual')),
  vat_no TEXT, cr_no TEXT, id_type TEXT, id_no TEXT,
  building_no TEXT, street TEXT, district TEXT, city TEXT, postal_code TEXT, additional_no TEXT, country TEXT NOT NULL DEFAULT 'SA',
  phone TEXT, email TEXT, contact TEXT, credit_limit INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit >= 0), payment_terms INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '', account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);

-- ---------- products, warehouses, stock ----------
CREATE TABLE product_categories (id INTEGER PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE products (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, barcode TEXT, name_ar TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'product' CHECK (type IN ('product','service')),
  unit TEXT NOT NULL DEFAULT 'piece', category_id INTEGER REFERENCES product_categories(id),
  sale_price INTEGER NOT NULL DEFAULT 0 CHECK (sale_price >= 0), cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0),
  vat_cat TEXT NOT NULL DEFAULT 'S' CHECK (vat_cat IN ('S','Z','E','O')), exempt_code TEXT, exempt_reason TEXT,
  min_stock INTEGER NOT NULL DEFAULT 0, image TEXT, notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX ux_products_barcode ON products(barcode) WHERE barcode IS NOT NULL AND barcode <> '';
CREATE TABLE product_units (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit TEXT NOT NULL, factor INTEGER NOT NULL CHECK (factor > 0), barcode TEXT, sale_price INTEGER, UNIQUE (product_id, unit));
CREATE TABLE warehouses (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
-- every stock change: qty in base-unit thousandths (signed), value in halalas (signed). Append-only.
CREATE TABLE stock_moves (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, product_id INTEGER NOT NULL REFERENCES products(id), warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
  qty INTEGER NOT NULL, value INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('opening','purchase','sale','sale_return','sale_debit','adjustment','transfer_out','transfer_in','reversal')),
  doc_type TEXT NOT NULL, doc_id INTEGER NOT NULL, line_id INTEGER, entry_id INTEGER, reverses_id INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ix_sm_product ON stock_moves(product_id, warehouse_id);
CREATE INDEX ix_sm_doc ON stock_moves(doc_type, doc_id);
CREATE TRIGGER tr_sm_noupdate BEFORE UPDATE ON stock_moves BEGIN SELECT RAISE(ABORT,'LEDGER_IMMUTABLE'); END;
CREATE TRIGGER tr_sm_nodelete BEFORE DELETE ON stock_moves BEGIN SELECT RAISE(ABORT,'LEDGER_IMMUTABLE'); END;

CREATE TABLE stock_docs (id INTEGER PRIMARY KEY, ${DOC_COLS},
  kind TEXT NOT NULL CHECK (kind IN ('opening','adjustment','transfer')),
  warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), to_warehouse_id INTEGER REFERENCES warehouses(id),
  reason TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0);
CREATE TABLE stock_doc_lines (id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES stock_docs(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL, unit_cost INTEGER NOT NULL DEFAULT 0, value INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '');

-- ---------- sales: tax invoices, simplified invoices, credit & debit notes ----------
CREATE TABLE sales_invoices (id INTEGER PRIMARY KEY, ${DOC_COLS},
  kind TEXT NOT NULL DEFAULT 'invoice' CHECK (kind IN ('invoice','credit','debit')),
  inv_type TEXT NOT NULL DEFAULT 'standard' CHECK (inv_type IN ('standard','simplified')),
  customer_id INTEGER REFERENCES customers(id), buyer_name TEXT NOT NULL DEFAULT '', buyer_vat TEXT, buyer_json TEXT,
  warehouse_id INTEGER REFERENCES warehouses(id), cost_center_id INTEGER REFERENCES cost_centers(id),
  issue_time TEXT, supply_date TEXT, supply_end_date TEXT, due_date TEXT,
  ref_invoice_id INTEGER REFERENCES sales_invoices(id), reason_code TEXT, reason TEXT NOT NULL DEFAULT '',
  payment_means TEXT NOT NULL DEFAULT '10', currency TEXT NOT NULL DEFAULT 'SAR',
  doc_discount INTEGER NOT NULL DEFAULT 0, doc_discount_pct INTEGER NOT NULL DEFAULT 0,
  gross INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, taxable INTEGER NOT NULL DEFAULT 0,
  vat INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, cogs INTEGER NOT NULL DEFAULT 0,
  quotation_id INTEGER, work_order_id INTEGER, terms TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  restock INTEGER NOT NULL DEFAULT 1, uuid TEXT, icv INTEGER, zatca_status TEXT);
CREATE INDEX ix_si_customer ON sales_invoices(customer_id);
CREATE INDEX ix_si_ref ON sales_invoices(ref_invoice_id);
CREATE TABLE sales_invoice_lines (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  product_id INTEGER REFERENCES products(id), ref_line_id INTEGER, description TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'piece', unit_factor INTEGER NOT NULL DEFAULT 1000,
  width_cm INTEGER, height_cm INTEGER, qty INTEGER NOT NULL, billable_qty INTEGER NOT NULL, unit_price INTEGER NOT NULL,
  disc_pct INTEGER NOT NULL DEFAULT 0, line_discount INTEGER NOT NULL DEFAULT 0, doc_discount INTEGER NOT NULL DEFAULT 0,
  gross INTEGER NOT NULL, net INTEGER NOT NULL, vat_cat TEXT NOT NULL DEFAULT 'S', vat_rate INTEGER NOT NULL, exempt_code TEXT, exempt_reason TEXT,
  vat INTEGER NOT NULL, total INTEGER NOT NULL, cost INTEGER NOT NULL DEFAULT 0);
CREATE TABLE receipt_allocations (id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL, invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id), amount INTEGER NOT NULL CHECK (amount > 0));
CREATE INDEX ix_ra_inv ON receipt_allocations(invoice_id);
CREATE INDEX ix_ra_rec ON receipt_allocations(receipt_id);

-- receipts: add 'customer' source (table rebuilt: CHECK constraint)
CREATE TABLE receipts_v3 (id INTEGER PRIMARY KEY, ${DOC_COLS}, ${PAY_COLS},
  source TEXT NOT NULL DEFAULT 'income' CHECK (source IN ('income','employee','capital','customer')),
  received_from TEXT NOT NULL DEFAULT '', phone TEXT,
  work_order_id INTEGER REFERENCES work_orders(id), employee_id INTEGER REFERENCES employees(id), advance_id INTEGER,
  vat_included INTEGER NOT NULL DEFAULT 0, vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0,
  customer_id INTEGER REFERENCES customers(id), cost_center_id INTEGER);
INSERT INTO receipts_v3 (id, number, date, status, memo, entry_id, reversal_entry_id, created_by, created_at, updated_at, posted_by, posted_at, cancelled_by, cancelled_at, cancel_reason,
  box_id, amount, method, cheque_no, cheque_date, bank_ref, source, received_from, phone, work_order_id, employee_id, advance_id, vat_included, vat_rate, vat)
  SELECT id, number, date, status, memo, entry_id, reversal_entry_id, created_by, created_at, updated_at, posted_by, posted_at, cancelled_by, cancelled_at, cancel_reason,
  box_id, amount, method, cheque_no, cheque_date, bank_ref, source, received_from, phone, work_order_id, employee_id, advance_id, vat_included, vat_rate, vat FROM receipts;
DROP TABLE receipts;
ALTER TABLE receipts_v3 RENAME TO receipts;
CREATE INDEX ix_receipts_wo ON receipts(work_order_id);
CREATE INDEX ix_receipts_cust ON receipts(customer_id);

-- ---------- purchases: bill lines (products -> inventory, otherwise expense account) & payment allocations ----------
ALTER TABLE supplier_bills ADD COLUMN warehouse_id INTEGER REFERENCES warehouses(id);
ALTER TABLE supplier_bills ADD COLUMN supplier_inv_date TEXT;
ALTER TABLE supplier_bills ADD COLUMN due_date TEXT;
ALTER TABLE supplier_bills ADD COLUMN has_lines INTEGER NOT NULL DEFAULT 0;
CREATE TABLE bill_lines (id INTEGER PRIMARY KEY, bill_id INTEGER NOT NULL REFERENCES supplier_bills(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  product_id INTEGER REFERENCES products(id), category_id INTEGER REFERENCES expense_categories(id), description TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'piece', unit_factor INTEGER NOT NULL DEFAULT 1000, qty INTEGER NOT NULL, unit_price INTEGER NOT NULL,
  line_discount INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL, vat_rate INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL);
CREATE TABLE payment_allocations (id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL, bill_id INTEGER NOT NULL REFERENCES supplier_bills(id), amount INTEGER NOT NULL CHECK (amount > 0));
CREATE INDEX ix_pa_bill ON payment_allocations(bill_id);

-- ---------- manual journal vouchers ----------
CREATE TABLE journals (id INTEGER PRIMARY KEY, ${DOC_COLS}, is_opening INTEGER NOT NULL DEFAULT 0, ref TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0);
CREATE TABLE journal_doc_lines (id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL REFERENCES journals(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id), debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0,
  memo TEXT NOT NULL DEFAULT '', cost_center_id INTEGER REFERENCES cost_centers(id));

-- ---------- quotations & work orders (v2 links) ----------
ALTER TABLE quotations ADD COLUMN customer_id INTEGER REFERENCES customers(id);
ALTER TABLE quotations ADD COLUMN invoice_id INTEGER;
ALTER TABLE quotations ADD COLUMN approved_by INTEGER;
ALTER TABLE quotations ADD COLUMN approved_at TEXT;
ALTER TABLE quotations ADD COLUMN sent_at TEXT;
ALTER TABLE quotations ADD COLUMN doc_discount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotations ADD COLUMN gross INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotation_items ADD COLUMN product_id INTEGER;
ALTER TABLE quotation_items ADD COLUMN disc_pct INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotation_items ADD COLUMN line_discount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quotation_items ADD COLUMN vat_cat TEXT NOT NULL DEFAULT 'S';
ALTER TABLE quotation_items ADD COLUMN exempt_code TEXT;
ALTER TABLE work_orders ADD COLUMN customer_id INTEGER REFERENCES customers(id);
ALTER TABLE work_orders ADD COLUMN invoice_id INTEGER;
ALTER TABLE work_orders ADD COLUMN board_pos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_orders ADD COLUMN stage_note TEXT NOT NULL DEFAULT '';
ALTER TABLE work_order_items ADD COLUMN product_id INTEGER;
ALTER TABLE work_order_items ADD COLUMN disc_pct INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_order_items ADD COLUMN line_discount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_order_items ADD COLUMN vat_cat TEXT NOT NULL DEFAULT 'S';
ALTER TABLE work_order_items ADD COLUMN exempt_code TEXT;
UPDATE work_orders SET board_pos = id * 1000;
CREATE TABLE work_order_tasks (id INTEGER PRIMARY KEY, work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  title TEXT NOT NULL, stage TEXT, done INTEGER NOT NULL DEFAULT 0, done_by INTEGER, done_at TEXT);

-- ---------- users: custom roles, restrictions, lockout, per-user prefs ----------
CREATE TABLE roles (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, base TEXT NOT NULL DEFAULT 'staff', perms TEXT NOT NULL, created_at TEXT NOT NULL);
ALTER TABLE users ADD COLUMN role_id INTEGER REFERENCES roles(id);
ALTER TABLE users ADD COLUMN warehouses TEXT;
ALTER TABLE users ADD COLUMN boxes TEXT;
ALTER TABLE users ADD COLUMN hide_cost INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;
ALTER TABLE users ADD COLUMN prefs TEXT;
CREATE INDEX ix_audit_ts ON audit_log(ts);

-- ---------- ZATCA e-invoicing ----------
CREATE TABLE zatca_egs (id INTEGER PRIMARY KEY, env TEXT NOT NULL, name TEXT NOT NULL, serial TEXT NOT NULL, csr TEXT, private_key_enc TEXT, public_key TEXT,
  ccsid_token TEXT, ccsid_secret_enc TEXT, ccsid_request_id TEXT, pcsid_token TEXT, pcsid_secret_enc TEXT, pcsid_expires TEXT,
  status TEXT NOT NULL DEFAULT 'new', compliance_json TEXT, icv INTEGER NOT NULL DEFAULT 0, pih TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE zatca_docs (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL UNIQUE REFERENCES sales_invoices(id), egs_id INTEGER,
  uuid TEXT NOT NULL, icv INTEGER NOT NULL, pih TEXT NOT NULL, hash TEXT NOT NULL, qr TEXT NOT NULL, xml TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('local','pending','reported','cleared','rejected','warning')),
  attempts INTEGER NOT NULL DEFAULT 0, last_attempt TEXT, next_attempt TEXT, response TEXT, cleared_xml TEXT, created_at TEXT NOT NULL, done_at TEXT);
CREATE INDEX ix_zd_status ON zatca_docs(status);
` },
  { version: 4, name: '2.1.1: units master, category trees', sql: `
CREATE TABLE units (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, sym_ar TEXT NOT NULL DEFAULT '', sym_en TEXT NOT NULL DEFAULT '',
  system INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
INSERT INTO units(code,name_ar,name_en,sym_ar,sym_en,system) VALUES
('piece','قطعة','Piece','قطعة','pc',1),
('m2','متر مربع','Square metre','م²','m²',1),
('meter','متر طولي','Metre','م','m',1),
('set','طقم','Set','طقم','set',1),
('sheet','لوح','Sheet','لوح','sheet',1),
('hour','ساعة','Hour','ساعة','hr',1),
('box','علبة','Box','علبة','box',1),
('roll','لفة','Roll','لفة','roll',1),
('pack','حزمة','Pack','حزمة','pack',1),
('kg','كيلوغرام','Kilogram','كجم','kg',1),
('liter','لتر','Litre','لتر','L',1),
('carton','كرتون','Carton','كرتون','ctn',1);
ALTER TABLE expense_categories ADD COLUMN parent_id INTEGER REFERENCES expense_categories(id);
ALTER TABLE product_categories ADD COLUMN parent_id INTEGER REFERENCES product_categories(id);
` },
  { version: 5, name: 'user email + phone (future login methods)', sql: `
ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN first_name TEXT;
ALTER TABLE users ADD COLUMN last_name TEXT;
` },
  { version: 6, name: 'calendar tasks', sql: `
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('backlog','todo','in_progress','done','canceled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  labels TEXT NOT NULL DEFAULT '[]', assignee_id INTEGER REFERENCES users(id),
  due_date TEXT, due_time TEXT, remind_days INTEGER NOT NULL DEFAULT 1, color TEXT,
  linked_type TEXT, linked_id INTEGER, completed_at TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX ix_tasks_due ON tasks(due_date);
CREATE INDEX ix_tasks_assignee ON tasks(assignee_id, status);
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('payment','delivery','followup','salary','general')),
  date TEXT NOT NULL, time TEXT, color TEXT, comment TEXT NOT NULL DEFAULT '',
  remind_days INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX ix_appt_entity ON appointments(entity_type, entity_id);
CREATE INDEX ix_appt_date ON appointments(date, status);
` },
];

function migrate(store, now) {
  store.db.run('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const cur = store.val('SELECT COALESCE(MAX(version),0) AS v FROM schema_version') || 0;
  const ts = (now ? new Date(now) : new Date()).toISOString();
  for (const m of MIGRATIONS) {
    if (m.version <= cur) continue;
    if (m.fkOff) store.db.run('PRAGMA foreign_keys = OFF');
    store.db.run('BEGIN');
    try {
      store.db.exec(m.sql);
      store.db.run('INSERT INTO schema_version(version,name,applied_at) VALUES (?,?,?)', [m.version, m.name, ts]);
      if (m.fkOff) { const bad = store.db.exec('PRAGMA foreign_key_check'); if (bad.length && bad[0].values.length) throw new Error('foreign key check failed: ' + JSON.stringify(bad[0].values.slice(0, 3))); }
      store.db.run('COMMIT');
    } catch (e) { try { store.db.run('ROLLBACK'); } catch (_) { /* */ } if (m.fkOff) store.db.run('PRAGMA foreign_keys = ON'); throw new Error(`Migration ${m.version} failed: ${e.message}`); }
    if (m.fkOff) store.db.run('PRAGMA foreign_keys = ON');
    store.dirty = true;
  }
  return store.val('SELECT MAX(version) FROM schema_version');
}

module.exports = { migrate, MIGRATIONS, LATEST: MIGRATIONS[MIGRATIONS.length - 1].version };
