const sqlite3 = require('sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, 'finance.db');

const db = new sqlite3.Database(DB_FILE);

const run = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    })
  );
const get = (sql, params = []) =>
  new Promise((resolve, reject) => db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row))));
const all = (sql, params = []) =>
  new Promise((resolve, reject) => db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));
const exec = (sql) => new Promise((resolve, reject) => db.exec(sql, (err) => (err ? reject(err) : resolve())));

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'data_entry',
  active        INTEGER NOT NULL DEFAULT 1,
  permissions   TEXT,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  client      TEXT,
  location    TEXT,
  budget      REAL NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_hold','completed')),
  start_date  TEXT,
  end_date    TEXT,
  description TEXT,
  created_at  TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS parties (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'other' CHECK (type IN ('client','vendor','staff','owner','lender','other')),
  phone      TEXT,
  email      TEXT,
  notes      TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
  UNIQUE (name, kind)
);

CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  type         TEXT NOT NULL CHECK (type IN ('income','expense')),
  date         TEXT NOT NULL,
  amount       REAL NOT NULL CHECK (amount > 0),
  project_id   INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  category_id  INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  party_id     INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  reference    TEXT,
  description  TEXT,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_tx_project ON transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_tx_party ON transactions(party_id);

CREATE TABLE IF NOT EXISTS loans (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  direction       TEXT NOT NULL CHECK (direction IN ('given','taken')),
  party_id        INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  principal       REAL NOT NULL CHECK (principal > 0),
  interest_amount REAL NOT NULL DEFAULT 0,
  date            TEXT NOT NULL,
  due_date        TEXT,
  payment_mode    TEXT NOT NULL DEFAULT 'cash',
  notes           TEXT,
  created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS loan_payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id      INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  date         TEXT NOT NULL,
  amount       REAL NOT NULL CHECK (amount > 0),
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  notes        TEXT,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_lp_loan ON loan_payments(loan_id);

-- Data recovery job cards (device intake receipts)
CREATE TABLE IF NOT EXISTS job_cards (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  seq              INTEGER NOT NULL,
  number           TEXT NOT NULL UNIQUE,
  received_date    TEXT NOT NULL,
  party_id         INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  customer_name    TEXT NOT NULL,
  customer_phone   TEXT,
  customer_email   TEXT,
  customer_address TEXT,
  device_type      TEXT NOT NULL,
  brand            TEXT,
  model            TEXT,
  capacity         TEXT,
  serial_no        TEXT,
  condition        TEXT,
  problem          TEXT,
  data_required    TEXT,
  accessories      TEXT,
  estimated_cost   REAL NOT NULL DEFAULT 0,
  expected_date    TEXT,
  status           TEXT NOT NULL DEFAULT 'received',
  technician       TEXT,
  notes            TEXT,
  delivered_date   TEXT,
  project_id       INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at       TEXT
);

-- Paid consultation sessions (time fee)
CREATE TABLE IF NOT EXISTS consultations (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  seq                 INTEGER NOT NULL,
  number              TEXT NOT NULL UNIQUE,
  party_id            INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  customer_name       TEXT NOT NULL,
  customer_phone      TEXT,
  topic               TEXT,
  rate_amount         REAL NOT NULL,
  rate_minutes        INTEGER NOT NULL,
  planned_minutes     INTEGER,               -- NULL = open timer (count up)
  status              TEXT NOT NULL DEFAULT 'ready', -- ready | running | paused | finished
  started_at          TEXT,                  -- ISO timestamps
  resumed_at          TEXT,
  ended_at            TEXT,
  accumulated_seconds INTEGER NOT NULL DEFAULT 0,
  amount              REAL,
  notes               TEXT,
  invoice_id          INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  display_token       TEXT,
  created_by          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at          TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Invoices for services and goods
CREATE TABLE IF NOT EXISTS invoices (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  seq              INTEGER NOT NULL,
  number           TEXT NOT NULL UNIQUE,
  kind             TEXT NOT NULL CHECK (kind IN ('service','goods')),
  date             TEXT NOT NULL,
  due_date         TEXT,
  party_id         INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  customer_name    TEXT NOT NULL,
  customer_phone   TEXT,
  customer_email   TEXT,
  customer_address TEXT,
  customer_gstin   TEXT,
  project_id       INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  category_id      INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  job_card_id      INTEGER REFERENCES job_cards(id) ON DELETE SET NULL,
  consultation_id  INTEGER REFERENCES consultations(id) ON DELETE SET NULL,
  subtotal         REAL NOT NULL DEFAULT 0,
  tax_total        REAL NOT NULL DEFAULT 0,
  discount         REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL DEFAULT 0,
  notes            TEXT,
  terms            TEXT,
  status           TEXT NOT NULL DEFAULT 'issued', -- issued | cancelled
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at       TEXT
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  hsn         TEXT,
  qty         REAL NOT NULL DEFAULT 1,
  unit        TEXT,
  rate        REAL NOT NULL DEFAULT 0,
  tax_rate    REAL NOT NULL DEFAULT 0,
  amount      REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ii_invoice ON invoice_items(invoice_id);

-- Inventory items
-- Shareholders with a fixed monthly return. Their money is not part of business profit or loss.
CREATE TABLE IF NOT EXISTS shareholders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  phone           TEXT,
  email           TEXT,
  address         TEXT,
  monthly_payout  REAL NOT NULL DEFAULT 0,
  payout_day      INTEGER NOT NULL DEFAULT 1,  -- day of month the payout is due
  status          TEXT NOT NULL DEFAULT 'active', -- active | closed
  note            TEXT,
  created_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shareholder_movements (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  shareholder_id INTEGER NOT NULL REFERENCES shareholders(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('investment','payout','return')),
  amount         REAL NOT NULL CHECK (amount > 0),
  date           TEXT NOT NULL,
  period         TEXT,                        -- for payouts: the month paid for, YYYY-MM
  mode           TEXT NOT NULL DEFAULT 'bank',
  note           TEXT,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_shm_sh ON shareholder_movements(shareholder_id);

-- Stock item categories (items store the category name)
CREATE TABLE IF NOT EXISTS item_categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  sku            TEXT,
  category       TEXT,
  unit           TEXT NOT NULL DEFAULT 'nos',
  hsn            TEXT,
  purchase_price REAL NOT NULL DEFAULT 0,
  sale_price     REAL NOT NULL DEFAULT 0,
  tax_rate       REAL NOT NULL DEFAULT 0,
  reorder_level  REAL NOT NULL DEFAULT 0,
  track_stock    INTEGER NOT NULL DEFAULT 1,
  active         INTEGER NOT NULL DEFAULT 1,
  notes          TEXT,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);

-- Stock ledger (signed quantities: + in, - out)
CREATE TABLE IF NOT EXISTS stock_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  qty        REAL NOT NULL,
  rate       REAL NOT NULL DEFAULT 0,
  type       TEXT NOT NULL,             -- opening | purchase | sale | adjustment
  ref_type   TEXT,                      -- purchase | invoice | adjustment | opening
  ref_id     INTEGER,
  note       TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sm_item ON stock_movements(item_id);
CREATE INDEX IF NOT EXISTS idx_sm_ref ON stock_movements(ref_type, ref_id);

-- Purchase bills (supplier bills, may be on credit)
CREATE TABLE IF NOT EXISTS purchases (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  seq         INTEGER NOT NULL,
  number      TEXT NOT NULL UNIQUE,     -- PUR-0001
  date        TEXT NOT NULL,
  due_date    TEXT,
  bill_no     TEXT,                     -- supplier's own bill / invoice number
  party_id    INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  project_id  INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  subtotal    REAL NOT NULL DEFAULT 0,
  tax_total   REAL NOT NULL DEFAULT 0,
  discount    REAL NOT NULL DEFAULT 0,
  total       REAL NOT NULL DEFAULT 0,
  notes       TEXT,
  status      TEXT NOT NULL DEFAULT 'received', -- received | cancelled
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at  TEXT
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  item_id     INTEGER REFERENCES items(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  hsn         TEXT,
  qty         REAL NOT NULL DEFAULT 1,
  unit        TEXT,
  rate        REAL NOT NULL DEFAULT 0,
  tax_rate    REAL NOT NULL DEFAULT 0,
  amount      REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pui_purchase ON purchase_items(purchase_id);

-- Staff members (own staff + project staff). They log in to the staff app with phone + PIN.
CREATE TABLE IF NOT EXISTS staff (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL UNIQUE,
  email          TEXT,
  designation    TEXT,
  staff_type     TEXT NOT NULL DEFAULT 'company' CHECK (staff_type IN ('company','project')),
  project_id     INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  monthly_salary REAL NOT NULL DEFAULT 0,
  daily_wage     REAL NOT NULL DEFAULT 0,
  join_date      TEXT,
  address        TEXT,
  notes          TEXT,
  active         INTEGER NOT NULL DEFAULT 1,
  pin_hash       TEXT,
  consent_location INTEGER NOT NULL DEFAULT 0,  -- staff agreed to location sharing
  consent_at     TEXT,
  share_location INTEGER NOT NULL DEFAULT 1,     -- current on/off toggle in the app
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at     TEXT
);

CREATE TABLE IF NOT EXISTS attendance (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id      INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present','absent','half_day','leave','holiday','week_off')),
  check_in_at   TEXT,
  check_out_at  TEXT,
  check_in_lat  REAL, check_in_lng  REAL, check_in_acc  REAL,
  check_out_lat REAL, check_out_lng REAL, check_out_acc REAL,
  project_id    INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  note          TEXT,
  source        TEXT NOT NULL DEFAULT 'staff',  -- staff | admin
  created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at    TEXT,
  UNIQUE (staff_id, date)
);
CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date);
CREATE INDEX IF NOT EXISTS idx_att_staff ON attendance(staff_id);

CREATE TABLE IF NOT EXISTS leave_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id      INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  from_date     TEXT NOT NULL,
  to_date       TEXT NOT NULL,
  days          REAL NOT NULL DEFAULT 1,
  type          TEXT NOT NULL DEFAULT 'casual',
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TEXT,
  decision_note TEXT,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_leave_staff ON leave_requests(staff_id);

CREATE TABLE IF NOT EXISTS staff_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id    INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  project_id  INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  date        TEXT NOT NULL,
  due_date    TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','done')),
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT DEFAULT CURRENT_TIMESTAMP,
  done_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_task_staff ON staff_tasks(staff_id);

-- Location pings (while the staff member is sharing). Used for the admin live view.
CREATE TABLE IF NOT EXISTS staff_locations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  at         TEXT NOT NULL,
  lat        REAL NOT NULL,
  lng        REAL NOT NULL,
  accuracy   REAL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_loc_staff ON staff_locations(staff_id, at);


-- Quotations (data recovery, software development, general)
CREATE TABLE IF NOT EXISTS quotations (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  seq            INTEGER NOT NULL,
  number         TEXT NOT NULL UNIQUE,      -- QT-0001
  kind           TEXT NOT NULL DEFAULT 'general',   -- data_recovery | software | general
  subject        TEXT,
  date           TEXT NOT NULL,
  valid_until    TEXT,
  party_id       INTEGER REFERENCES parties(id) ON DELETE SET NULL,
  customer_name  TEXT NOT NULL,
  customer_phone TEXT,
  customer_email TEXT,
  customer_address TEXT,
  subtotal       REAL NOT NULL DEFAULT 0,
  tax_total      REAL NOT NULL DEFAULT 0,
  discount       REAL NOT NULL DEFAULT 0,
  total          REAL NOT NULL DEFAULT 0,
  notes          TEXT,
  terms          TEXT,
  status         TEXT NOT NULL DEFAULT 'draft',     -- draft | sent | accepted | rejected | invoiced
  invoice_id     INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at     TEXT
);
CREATE TABLE IF NOT EXISTS quotation_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL DEFAULT 0,
  description  TEXT NOT NULL,
  hsn          TEXT,
  qty          REAL NOT NULL DEFAULT 1,
  unit         TEXT,
  rate         REAL NOT NULL DEFAULT 0,
  tax_rate     REAL NOT NULL DEFAULT 0,
  amount       REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_qi_quote ON quotation_items(quotation_id);

-- Bill and renewal reminders (electricity, salary, EMI, interest, profit sharing, licences)
CREATE TABLE IF NOT EXISTS reminders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'other',
  amount       REAL,
  due_date     TEXT NOT NULL,
  repeat       TEXT NOT NULL DEFAULT 'none',   -- none | monthly | yearly
  anchor_day   INTEGER,                        -- day of month the bill normally falls on
  notify_days  INTEGER NOT NULL DEFAULT 3,
  notes        TEXT,
  status       TEXT NOT NULL DEFAULT 'active', -- active | done
  last_done    TEXT,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Bills, receipts, photos and documents attached to records
CREATE TABLE IF NOT EXISTS attachments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,      -- transaction | purchase | staff | invoice | job_card
  entity_id   INTEGER NOT NULL,
  filename    TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL DEFAULT 0,
  note        TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_att_entity ON attachments(entity_type, entity_id);

-- Standalone invoices & estimates from the document maker (never posted to the books)
CREATE TABLE IF NOT EXISTS standalone_docs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type    TEXT NOT NULL CHECK (doc_type IN ('invoice','estimate')),
  seq         INTEGER NOT NULL,
  number      TEXT NOT NULL UNIQUE,
  date        TEXT NOT NULL,
  due_date    TEXT,
  company     TEXT,
  customer    TEXT,
  items       TEXT,
  subtotal    REAL NOT NULL DEFAULT 0,
  tax_total   REAL NOT NULL DEFAULT 0,
  discount    REAL NOT NULL DEFAULT 0,
  total       REAL NOT NULL DEFAULT 0,
  notes       TEXT,
  terms       TEXT,
  design      TEXT,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at  TEXT
);

-- Fixed assets (company-owned and project-specific)
CREATE TABLE IF NOT EXISTS assets (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT NOT NULL,
  category           TEXT,              -- Equipment, Vehicle, Furniture, Computer, Building, Tools, Other
  scope              TEXT NOT NULL DEFAULT 'company' CHECK (scope IN ('company','project')),
  project_id         INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  purchase_date      TEXT,
  cost               REAL NOT NULL DEFAULT 0,
  depreciation_rate  REAL NOT NULL DEFAULT 0,   -- % per year, straight line (0 = none)
  opening_depreciation REAL NOT NULL DEFAULT 0, -- depreciation already accumulated when entered
  funding            TEXT,             -- cash | bank | loan | owner
  supplier           TEXT,
  serial_no          TEXT,
  notes              TEXT,
  status             TEXT NOT NULL DEFAULT 'in_use' CHECK (status IN ('in_use','sold','scrapped')),
  disposed_date      TEXT,
  disposed_amount    REAL NOT NULL DEFAULT 0,
  created_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at         TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_assets_scope ON assets(scope);

-- Monthly salary / payroll payments (one per staff per month)
CREATE TABLE IF NOT EXISTS salary_payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id       INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  month          TEXT NOT NULL,            -- YYYY-MM
  base           REAL NOT NULL DEFAULT 0,
  present_days   REAL NOT NULL DEFAULT 0,
  bonus          REAL NOT NULL DEFAULT 0,
  deductions     REAL NOT NULL DEFAULT 0,
  net            REAL NOT NULL DEFAULT 0,
  payment_mode   TEXT NOT NULL DEFAULT 'bank',
  date           TEXT NOT NULL,
  note           TEXT,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (staff_id, month)
);

-- Owner's capital introduced and drawings (equity)
CREATE TABLE IF NOT EXISTS capital_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('introduced','drawings')),
  amount     REAL NOT NULL CHECK (amount > 0),
  mode       TEXT NOT NULL DEFAULT 'bank',
  note       TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`;

/** Add a column to an existing table if it is missing (simple migrations). Returns true if it was added. */
async function ensureColumn(table, column, ddl) {
  const cols = await all(`PRAGMA table_info(${table})`);
  if (cols.some((c) => c.name === column)) return false;
  await exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  return true;
}

const DEFAULT_CATEGORIES = {
  income: ['Project Payment', 'Advance Received', 'Owner Investment', 'Service Charges', 'Refund', 'Other Income'],
  expense: [
    'Owner Travel',
    'Staff Travel',
    'Staff Salary',
    'Food & Accommodation',
    'Fuel & Transport',
    'Materials & Supplies',
    'Subcontractor Payment',
    'Equipment & Tools',
    'Office Rent',
    'Utilities & Internet',
    'Commission',
    'Taxes & Fees',
    'Miscellaneous',
  ],
};

async function init() {
  await exec(SCHEMA);

  // migrations for databases created by earlier versions
  await ensureColumn('projects', 'include_in_company', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('transactions', 'invoice_id', 'INTEGER REFERENCES invoices(id) ON DELETE SET NULL');
  await ensureColumn('transactions', 'job_card_id', 'INTEGER REFERENCES job_cards(id) ON DELETE SET NULL');
  await ensureColumn('transactions', 'purchase_id', 'INTEGER REFERENCES purchases(id) ON DELETE SET NULL');
  await ensureColumn('transactions', 'cleared', 'INTEGER NOT NULL DEFAULT 0'); // bank reconciliation
  await ensureColumn('transactions', 'cleared_at', 'TEXT');
  await ensureColumn('users', 'permissions', 'TEXT');
  await ensureColumn('attachments', 'expires_on', 'TEXT');
  await ensureColumn('items', 'mrp', 'REAL'); // optional printed maximum retail price
  await ensureColumn('quotation_items', 'item_id', 'INTEGER REFERENCES items(id) ON DELETE SET NULL'); // goods quotation lines link to stock items
  await ensureColumn('items', 'item_type', "TEXT NOT NULL DEFAULT 'goods'"); // 'goods' (stock) or 'service' (no stock)
  await ensureColumn('purchase_items', 'mrp', 'REAL');
  // categories already typed on stock items become the item category list
  await run("INSERT OR IGNORE INTO item_categories (name) SELECT DISTINCT TRIM(category) FROM items WHERE category IS NOT NULL AND TRIM(category) <> ''"); // document expiry date (licences, insurance, IDs) // JSON module list for role-based access
  // older databases restricted role to admin/staff via a CHECK constraint — rebuild without it so new roles work
  const usersSql = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
  if (usersSql && /CHECK\s*\(role/i.test(usersSql.sql)) {
    await exec('PRAGMA foreign_keys=OFF;');
    await exec(
      `CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'data_entry', active INTEGER NOT NULL DEFAULT 1,
        permissions TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP );`
    );
    await run('INSERT INTO users_new (id, name, username, password_hash, role, active, permissions, created_at) SELECT id, name, username, password_hash, role, active, permissions, created_at FROM users');
    await exec('DROP TABLE users;');
    await exec('ALTER TABLE users_new RENAME TO users;');
    await exec('PRAGMA foreign_keys=ON;');
  }
  await ensureColumn('invoice_items', 'item_id', 'INTEGER REFERENCES items(id) ON DELETE SET NULL');
  // added after the users table rebuild above, so the rebuild cannot drop them
  await ensureColumn('users', 'project_ids', 'TEXT'); // JSON list of project ids the user may see; NULL = all projects
  await ensureColumn('salary_payments', 'breakdown', 'TEXT'); // attendance & pay breakdown saved when the salary is recorded
  await ensureColumn('users', 'dashboard_widgets', 'TEXT'); // JSON list of dashboard sections shown; NULL = all
  await ensureColumn('attachments', 'tag', 'TEXT'); // job card photo kind: id_proof | device_photo
  await ensureColumn('users', 'staff_id', 'INTEGER'); // optional link: this login belongs to a staff member (one login per staff)
  // permissions were split into finer keys (dashboards, debtors, GST, reminders...): give stored lists the keys they already implied
  if (!(await get("SELECT key FROM settings WHERE key = 'perms_split_v1'"))) {
    const { IMPLIED_BY_OLD_KEY } = require('./perms');
    for (const u of await all("SELECT id, permissions FROM users WHERE role != 'admin' AND permissions IS NOT NULL")) {
      let list = [];
      try {
        list = JSON.parse(u.permissions);
      } catch {
        list = [];
      }
      if (!Array.isArray(list)) continue;
      const next = new Set(list);
      for (const k of list) (IMPLIED_BY_OLD_KEY[k] || []).forEach((x) => next.add(x));
      if (next.size !== list.length) await run('UPDATE users SET permissions = ? WHERE id = ?', [JSON.stringify([...next]), u.id]);
    }
    await run("INSERT INTO settings (key, value) VALUES ('perms_split_v1', '1')");
  }
  await ensureColumn('staff', 'photo', 'TEXT'); // small square JPEG as a data URL
  await ensureColumn('staff', 'probation_months', 'INTEGER NOT NULL DEFAULT 0'); // 0 = no probation
  // project analysis was redesigned: drop the earlier tables once (they were never used for real records)
  const oldPlans = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='project_plans'");
  if (oldPlans && /unit_label/.test(oldPlans.sql)) {
    await exec('DROP TABLE IF EXISTS project_plans; DROP TABLE IF EXISTS staff_targets; DROP TABLE IF EXISTS staff_achievements;');
  }
  // expense classification for Profit & Loss (direct = cost of sales/projects, indirect = overheads)
  if (await ensureColumn('categories', 'exp_group', "TEXT NOT NULL DEFAULT 'indirect'")) {
    await run(
      "UPDATE categories SET exp_group = 'direct' WHERE kind = 'expense' AND name IN ('Materials & Supplies','Subcontractor Payment','Stock Purchase','Fuel & Transport','Equipment & Tools')"
    );
  }
  await exec(
    `CREATE TABLE IF NOT EXISTS letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
      staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL, recipient TEXT, subject TEXT NOT NULL, body TEXT NOT NULL,
      letterhead INTEGER NOT NULL DEFAULT 1, signatory TEXT, signatory_title TEXT, issued_on TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS locker_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', doc_number TEXT, issuer TEXT,
      issued_on TEXT, expires_on TEXT, renewal_amount REAL NOT NULL DEFAULT 0, remind_days INTEGER NOT NULL DEFAULT 30,
      notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS locker_renewals (
      id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES locker_docs(id) ON DELETE CASCADE,
      renewed_on TEXT NOT NULL, new_expires_on TEXT, amount REAL NOT NULL DEFAULT 0,
      transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, bank_name TEXT, account_number TEXT, ifsc TEXT, branch TEXT,
      account_type TEXT NOT NULL DEFAULT 'current', opening_balance REAL NOT NULL DEFAULT 0, opening_date TEXT,
      active INTEGER NOT NULL DEFAULT 1, notes TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS liabilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK (category IN ('bank_od','advance','deposit','tax','other')),
      name TEXT NOT NULL,
      party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL,
      incurred_on TEXT NOT NULL,
      due_on TEXT,
      amount REAL NOT NULL CHECK (amount > 0),
      cash_in INTEGER NOT NULL DEFAULT 1,
      mode TEXT NOT NULL DEFAULT 'bank',
      bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS liability_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      liability_id INTEGER NOT NULL REFERENCES liabilities(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      mode TEXT NOT NULL DEFAULT 'bank',
      bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS opening_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('cash','receivable','payable','loan_given','loan_taken')),
      name TEXT NOT NULL,
      party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      settled REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS account_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, amount REAL NOT NULL,
      from_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
      to_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE RESTRICT,
      project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, description TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_tx_invoice ON transactions(invoice_id); CREATE INDEX IF NOT EXISTS idx_tx_job ON transactions(job_card_id); CREATE INDEX IF NOT EXISTS idx_tx_purchase ON transactions(purchase_id);`
  );

  // bank accounts belong either to WayOne (company master) or to one project
  await ensureColumn('bank_accounts', 'owner', "TEXT NOT NULL DEFAULT 'company'");
  await ensureColumn('bank_accounts', 'project_id', 'INTEGER REFERENCES projects(id) ON DELETE SET NULL');
  // the account a bank / UPI / cheque / card entry was paid from (expense) or received into (income)
  await ensureColumn('transactions', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');

  // project invoice setup: each project prints its own title / logo and numbers its invoices with its own prefix
  for (const [col, def] of [
    ['invoice_title', 'TEXT'],
    ['invoice_prefix', 'TEXT'],
    ['invoice_logo', 'TEXT'],
    ['invoice_address', 'TEXT'],
    ['invoice_gstin', 'TEXT'],
    ['invoice_terms', 'TEXT'],
    ['invoice_bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL'],
  ]) {
    await ensureColumn('projects', col, def);
  }
  // numbering series: 'INV' for WayOne's own invoices, the project's prefix for project invoices
  await ensureColumn('invoices', 'series', 'TEXT');
  // owner capital: the WayOne bank account the money went through
  await ensureColumn('capital_entries', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');
  // every other money path also names the account it went through
  await ensureColumn('loans', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');
  await ensureColumn('loan_payments', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');
  await ensureColumn('shareholder_movements', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');
  await ensureColumn('assets', 'bank_account_id', 'INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL');
  await run("UPDATE invoices SET series = 'INV' WHERE series IS NULL");

  // One ledger of every money movement. Balances, statements and the cash-flow report all read from here,
  // so a figure cannot be counted one way on one screen and another way on another.
  //   in_amt / out_amt : money coming in / going out
  //   account_id       : bank account it went through (NULL = cash in hand or not yet linked)
  //   mode             : payment mode as recorded
  //   cat              : operating | investing | financing | transfer
  //   in_co            : 1 if the movement is inside WayOne's company cash (see the company rule below)
  // Company rule: a movement that names an account is inside the company when that account is WayOne's own
  // or belongs to a project included in the company. A cash movement with no account follows the project rule.
  const ACC_IN = (col) =>
    `CASE WHEN ${col} IS NULL THEN 1 ELSE COALESCE((SELECT CASE WHEN ba.owner = 'company' OR ba.project_id IN (SELECT id FROM projects WHERE include_in_company = 1) THEN 1 ELSE 0 END FROM bank_accounts ba WHERE ba.id = ${col}), 0) END`;
  const PROJ_IN = (col) => `(${col} IS NULL OR ${col} IN (SELECT id FROM projects WHERE include_in_company = 1))`;
  const TX_IN = `CASE WHEN t.bank_account_id IS NULL THEN ${PROJ_IN('t.project_id')} ELSE ${ACC_IN('t.bank_account_id')} END`;
  await run('DROP VIEW IF EXISTS money_ledger');
  await run(`
    CREATE VIEW money_ledger AS
    SELECT 'transaction' AS src, t.id AS ref_id, t.date AS date, t.bank_account_id AS account_id, t.payment_mode AS mode, 'operating' AS cat,
      CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END AS in_amt, CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END AS out_amt, t.description AS description,
      ${TX_IN} AS in_co
    FROM transactions t
    UNION ALL
    SELECT 'transfer', x.id, x.date, x.to_account_id, 'bank', 'transfer', x.amount, 0, x.description, ${ACC_IN('x.to_account_id')} FROM account_transfers x
    UNION ALL
    SELECT 'transfer', x.id, x.date, x.from_account_id, 'bank', 'transfer', 0, x.amount, x.description, ${ACC_IN('x.from_account_id')} FROM account_transfers x
    UNION ALL
    SELECT 'capital', c.id, c.date, c.bank_account_id, c.mode, 'financing', CASE WHEN c.type = 'introduced' THEN c.amount ELSE 0 END, CASE WHEN c.type = 'drawings' THEN c.amount ELSE 0 END, c.note, ${ACC_IN('c.bank_account_id')} FROM capital_entries c
    UNION ALL
    SELECT 'loan', l.id, l.date, l.bank_account_id, l.payment_mode, 'financing', CASE WHEN l.direction = 'taken' THEN l.principal ELSE 0 END, CASE WHEN l.direction = 'given' THEN l.principal ELSE 0 END, l.notes, ${ACC_IN('l.bank_account_id')} FROM loans l
    UNION ALL
    SELECT 'loan_payment', lp.id, lp.date, lp.bank_account_id, lp.payment_mode, 'financing', CASE WHEN l.direction = 'given' THEN lp.amount ELSE 0 END, CASE WHEN l.direction = 'taken' THEN lp.amount ELSE 0 END, lp.notes, ${ACC_IN('lp.bank_account_id')} FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id
    UNION ALL
    SELECT 'shareholder', s.id, s.date, s.bank_account_id, s.mode, 'financing', CASE WHEN s.type = 'investment' THEN s.amount ELSE 0 END, CASE WHEN s.type <> 'investment' THEN s.amount ELSE 0 END, s.note, ${ACC_IN('s.bank_account_id')} FROM shareholder_movements s
    UNION ALL
    SELECT 'liability', l.id, l.incurred_on, l.bank_account_id, l.mode, CASE WHEN l.category IN ('tax','other') THEN 'operating' ELSE 'financing' END, l.amount, 0, l.name, ${ACC_IN('l.bank_account_id')} FROM liabilities l WHERE l.cash_in = 1
    UNION ALL
    SELECT 'liability_payment', p.id, p.date, p.bank_account_id, p.mode, CASE WHEN l.category IN ('tax','other') THEN 'operating' ELSE 'financing' END, 0, p.amount, l.name, ${ACC_IN('p.bank_account_id')} FROM liability_payments p JOIN liabilities l ON l.id = p.liability_id
    UNION ALL
    SELECT 'asset', a.id, a.purchase_date, a.bank_account_id, a.funding, 'investing', 0, a.cost, a.name, CASE WHEN a.bank_account_id IS NULL THEN ${PROJ_IN('a.project_id')} ELSE ${ACC_IN('a.bank_account_id')} END FROM assets a WHERE a.status = 'in_use' AND a.funding IN ('cash','bank') AND a.purchase_date IS NOT NULL
  `);
  // Expenses of separate (not included) projects paid from WayOne's own accounts. The cash has left the company,
  // so the company holds a receivable from that project until it pays back. due_amt > 0 = owed to WayOne.
  await run('DROP VIEW IF EXISTS separate_dues');
  await run(`
    CREATE VIEW separate_dues AS
    SELECT t.id AS ref_id, t.date AS date,
      CASE WHEN t.type = 'expense' THEN t.amount ELSE -t.amount END AS due_amt
    FROM transactions t
    JOIN projects p ON p.id = t.project_id AND p.include_in_company = 0
    JOIN bank_accounts ba ON ba.id = t.bank_account_id AND ba.owner = 'company'
    UNION ALL
    -- transfers: a leg inside the company that pays out (or receives back) money. Legs inside the company net to zero.
    SELECT l.ref_id, l.date, l.out_amt - l.in_amt FROM money_ledger l WHERE l.src = 'transfer' AND l.in_co = 1
  `);

  // Telecalling: leads given by admin to telecallers, call log, monthly targets and notifications
  await run(`CREATE TABLE IF NOT EXISTS tc_leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL, phone TEXT, email TEXT, company TEXT, source TEXT, address TEXT, notes TEXT,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','interested','callback','converted','not_interested','invalid')),
    assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TEXT,
    next_follow_up TEXT,
    converted_value REAL NOT NULL DEFAULT 0,
    converted_at TEXT,
    party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await run(`CREATE TABLE IF NOT EXISTS tc_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES tc_leads(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    day TEXT NOT NULL,
    called_at TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('no_answer','busy','callback','interested','not_interested','converted','wrong_number')),
    duration_sec INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    next_follow_up TEXT,
    converted_value REAL NOT NULL DEFAULT 0
  )`);
  await run('CREATE INDEX IF NOT EXISTS idx_tc_calls_day ON tc_calls(day, user_id)');
  await run(`CREATE TABLE IF NOT EXISTS tc_targets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    calls_target INTEGER NOT NULL DEFAULT 0,
    conversions_target INTEGER NOT NULL DEFAULT 0,
    business_target REAL NOT NULL DEFAULT 0,
    set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, period)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS tc_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT,
    message TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    read_at TEXT
  )`);
  // bank statement lines imported for reconciliation (matched_tx_id = the books entry they were matched to)
  await run(`CREATE TABLE IF NOT EXISTS bank_statement_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    description TEXT,
    reference TEXT,
    amount REAL NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    balance REAL,
    matched_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await run('CREATE INDEX IF NOT EXISTS ix_stmt_account_date ON bank_statement_lines(account_id, date)');

  const setDefault = (key, value) => run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [key, value]);
  await setDefault('company_name', 'WayOne Technologies');
  await setDefault('currency', 'INR');
  await setDefault('jwt_secret', crypto.randomBytes(48).toString('hex'));
  await setDefault('company_address', '');
  await setDefault('company_phone', '');
  await setDefault('company_email', '');
  await setDefault('company_gstin', '');
  await setDefault('consult_rate_amount', '100');
  await setDefault('consult_rate_minutes', '10');
  await setDefault('quote_terms', 'This quotation is valid for the period stated. Prices are exclusive of any taxes unless shown. Work begins on receipt of the advance agreed.');
  await setDefault('track_from', '08:30');
  await setDefault('track_to', '19:00');
  await setDefault('invoice_terms', 'Thank you for your business. Goods once sold will not be taken back.');
  await setDefault(
    'jobcard_terms',
    'Data recovery is attempted on a best-effort basis; full recovery is not guaranteed. The company is not responsible for further damage to already faulty media. Devices not collected within 60 days of intimation may be disposed of. Please bring this job card when collecting the device.'
  );

  // service income heads (added once, kept if user renames others)
  for (const name of ['Data Recovery Service', 'Consultation Fees', 'Product Sales']) {
    await run("INSERT OR IGNORE INTO categories (name, kind) VALUES (?, 'income')", [name]);
  }
  await run("INSERT OR IGNORE INTO categories (name, kind) VALUES ('Stock Purchase', 'expense')");

  const userCount = await get('SELECT COUNT(*) AS c FROM users');
  if (userCount.c === 0) {
    const hash = await bcrypt.hash('admin123', 10);
    await run("INSERT INTO users (name, username, password_hash, role) VALUES ('Administrator', 'admin', ?, 'admin')", [hash]);
    console.log('Created default admin user -> username: admin / password: admin123 (change it after first login)');
  }

  const catCount = await get("SELECT COUNT(*) AS c FROM categories WHERE name NOT IN ('Data Recovery Service','Consultation Fees','Product Sales')");
  if (catCount.c === 0) {
    for (const kind of Object.keys(DEFAULT_CATEGORIES)) {
      for (const name of DEFAULT_CATEGORIES[kind]) {
        await run('INSERT INTO categories (name, kind) VALUES (?, ?)', [name, kind]);
      }
    }
  }

  const partyCount = await get('SELECT COUNT(*) AS c FROM parties');
  if (partyCount.c === 0) {
    await run("INSERT INTO parties (name, type, notes) VALUES ('Company Owner', 'owner', 'Owner of WayOne Technologies')");
  }
}

async function getSetting(key) {
  const row = await get('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : null;
}

module.exports = { db, run, get, all, exec, init, getSetting, DB_FILE, DATA_DIR };
