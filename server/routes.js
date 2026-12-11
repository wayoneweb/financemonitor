const express = require('express');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { run, get, all, DATA_DIR } = require('./db');
const { sign, requireAuth, requireAdmin } = require('./auth');

const router = express.Router();

/* ----------------------------- helpers ----------------------------- */

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAYMENT_MODES = ['cash', 'bank', 'upi', 'cheque', 'card', 'other'];
const PARTY_TYPES = ['client', 'vendor', 'staff', 'owner', 'lender', 'other'];

const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
const idOrNull = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const money = (v, field, { allowZero = false } = {}) => {
  const n = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) throw bad(`${field} must be a valid amount`);
  return n;
};
const date = (v, field, required = true) => {
  const s = str(v);
  if (!s) {
    if (required) throw bad(`${field} is required`);
    return null;
  }
  if (!DATE_RE.test(s)) throw bad(`${field} must be a date (YYYY-MM-DD)`);
  return s;
};
const oneOf = (v, list, field, fallback) => {
  const s = str(v) || fallback;
  if (!list.includes(s)) throw bad(`Invalid ${field}`);
  return s;
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Use an existing party_id, or create a party from `party_name` when given. */
async function resolveParty(body, defaultType = 'other') {
  const id = idOrNull(body.party_id);
  if (id) {
    const p = await get('SELECT id FROM parties WHERE id = ?', [id]);
    if (!p) throw bad('Selected party no longer exists');
    return id;
  }
  const name = str(body.party_name);
  if (!name) return null;
  const existing = await get('SELECT id FROM parties WHERE name = ? COLLATE NOCASE', [name]);
  if (existing) return existing.id;
  const type = PARTY_TYPES.includes(body.party_type) ? body.party_type : defaultType;
  const r = await run('INSERT INTO parties (name, type) VALUES (?, ?)', [name, type]);
  return r.id;
}

/** SQL: transaction belongs to company books (no project, or project included in company accounts) */
const IN_COMPANY = (alias = '') =>
  `(${alias}project_id IS NULL OR ${alias}project_id IN (SELECT id FROM projects WHERE include_in_company = 1))`;

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ------------------------------- auth ------------------------------ */

router.post(
  '/auth/login',
  wrap(async (req, res) => {
    const username = str(req.body.username);
    const password = String(req.body.password || '');
    // accepts the login ID, or the phone number of a staff member who has a login (same password)
    let user = username && (await get('SELECT * FROM users WHERE username = ?', [username]));
    if (!user && username) user = await get('SELECT u.* FROM users u JOIN staff s ON s.id = u.staff_id WHERE s.phone = ?', [username]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    if (!user.active) return res.status(401).json({ error: 'This account is disabled' });
    if (user.staff_id && (await get('SELECT active FROM staff WHERE id = ?', [user.staff_id]))?.active === 0) {
      return res.status(401).json({ error: 'The staff member for this login is inactive. Contact the admin.' });
    }
    res.json({ token: sign(user), user: { id: user.id, name: user.name, username: user.username, role: user.role } });
  })
);

router.use(requireAuth);

/* -------- role-based access guard (admin bypasses everything) -------- */
const { ROLE_KEYS, MODULE_KEYS, DASHBOARD_WIDGETS, projectScope, scopeSql, dashboardWidgets } = require('./perms');

// path prefix -> module key. GET on shared lookups is allowed for everyone (forms need them).
const GUARDS = [
  [/^\/payroll\b/, 'payroll'],
  [/^\/bank-accounts\b/, 'settings'],
  [/^\/account-transfers\b/, 'settings'],
  [/^\/opening\b/, 'balances'],
  [/^\/liabilities\b/, 'balances'],
  [/^\/liability-payments\b/, 'balances'],
  [/^\/export\/fy\b/, 'reports'],
  [/^\/w1-dashboard\b/, 'dash_w1'],
  [/^\/letters\b/, 'staff'],
  [/^\/locker\b/, 'locker'],
  [/^\/reconcile\b/, 'reconcile'],
  [/^\/assets\b/, 'assets'],
  [/^\/capital\b/, 'capital'],
  [/^\/reports\/receivables\b/, 'receivables'],
  [/^\/reports\/cash-flow\b/, 'cashflow'],
  [/^\/reports\b/, 'reports'],
  [/^\/gst\b/, 'gst'],
  [/^\/shareholders\b/, 'shareholders'],
  [/^\/invoices\b/, 'invoices'],
  [/^\/quotes\b/, 'quotes'],
  [/^\/standalone-docs\b/, 'invoices'],
  [/^\/job-cards\b/, 'jobcards'],
  [/^\/consultations\b/, 'timefee'],
  [/^\/loans\b/, 'loans'],
  [/^\/loan-payments\b/, 'loans'],
  [/^\/transactions\b/, 'entries'],
  [/^\/attendance\b/, 'staff'],
  [/^\/leave-requests\b/, 'staff'],
  [/^\/staff-tasks\b/, 'staff'],
  [/^\/staff-locations\b/, 'staff'],
  [/^\/staff\b/, 'staff'],
  [/^\/reminders\b/, 'reminders'],
  [/^\/users\b/, 'users'],
  [/^\/telecalling\b/, 'telecalling'],
];
// write-guarded lookups: GET allowed to all, writes need the module
const WRITE_GUARDS = [
  [/^\/projects\b/, 'projects'],
  [/^\/parties\b/, 'parties'],
  [/^\/categories\b/, 'categories'],
  [/^\/items\b/, 'inventory'],
  [/^\/item-categories\b/, 'inventory'],
  [/^\/purchases\b/, 'purchases'],
  [/^\/settings\b/, 'settings'],
  [/^\/backup\b/, 'settings'],
];
const ALWAYS = new Set(['/auth/me', '/auth/password']);

router.use((req, res, next) => {
  if (req.user.role === 'admin') return next();
  const p = req.path;
  const perms = req.user.perms || [];
  if (ALWAYS.has(p)) return next();
  // project-limited users: only the project-aware screens; everything else (loans, staff, reminders, attachments...) is closed
  if (projectScope(req.user) !== null && !/^\/(settings|projects|transactions|dashboard|parties|categories|bank-accounts\/picker)(\/|$)/.test(p)) {
    return res.status(403).json({ error: 'Your access is limited to selected projects' });
  }
  if (p === '/dashboard') return perms.includes('dash_home') ? next() : res.status(403).json({ error: 'No access' });
  if (req.method === 'GET' && (p === '/settings' || p === '/projects' || p === '/parties' || p === '/categories' || p === '/items' || p.startsWith('/items/') || p === '/bank-accounts/picker')) return next();
  for (const [re, key] of WRITE_GUARDS) {
    if (re.test(p)) {
      if (req.method === 'GET') return next();
      return perms.includes(key) ? next() : res.status(403).json({ error: 'You do not have access to this section' });
    }
  }
  for (const [re, key] of GUARDS) if (re.test(p)) return perms.includes(key) ? next() : res.status(403).json({ error: 'You do not have access to this section' });
  next();
});
// closed-period guard: must run before the feature handlers below are mounted
router.use(require('./lock').guard);

router.get(
  '/auth/me',
  (req, res) => {
    const scope = projectScope(req.user);
    res.json({
      user: {
        id: req.user.id,
        name: req.user.name,
        username: req.user.username,
        role: req.user.role,
        perms: req.user.perms,
        project_scope: scope, // null = all projects, otherwise the ids this user may see
        widgets: dashboardWidgets(req.user), // null = all dashboard sections
      },
    });
  }
);

// project ids to store for a user: null = all projects
function projectIdsJson(input, role) {
  if (role === 'admin' || input === null || input === undefined) return null;
  const ids = Array.isArray(input) ? [...new Set(input.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
  return JSON.stringify(ids);
}

// dashboard sections to store for a user: null = all sections
function widgetsJson(input) {
  if (input === null || input === undefined) return null;
  const list = Array.isArray(input) ? input.filter((k) => DASHBOARD_WIDGETS.includes(k)) : [];
  return JSON.stringify(list);
}

// permissions JSON to store for a user: only meaningful for a 'custom' role
function permsJson(input, role) {
  if (role !== 'custom') return null;
  const arr = Array.isArray(input) ? input.filter((k) => MODULE_KEYS.includes(k)) : [];
  return JSON.stringify(arr);
}

router.post(
  '/auth/password',
  wrap(async (req, res) => {
    const { current_password, new_password } = req.body;
    if (!new_password || String(new_password).length < 6) throw bad('New password must be at least 6 characters');
    const user = await get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!(await bcrypt.compare(String(current_password || ''), user.password_hash))) throw bad('Current password is wrong');
    await run('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(String(new_password), 10), req.user.id]);
    res.json({ ok: true });
  })
);

/* ----------------------------- settings ---------------------------- */

router.get(
  '/backup',
  requireAdmin,
  wrap(async (req, res) => {
    const tmp = path.join(os.tmpdir(), `wayone-backup-${Date.now()}.db`);
    await run('VACUUM INTO ?', [tmp]);
    res.download(tmp, `wayone-finance-backup-${todayStr()}.db`, () => fs.unlink(tmp, () => {}));
  })
);

/* ------------------------------ users ------------------------------ */

router.get(
  '/users',
  requireAdmin,
  wrap(async (req, res) => {
    res.json(
      await all(
        `SELECT u.id, u.name, u.username, u.role, u.active, u.permissions, u.project_ids, u.dashboard_widgets, u.staff_id, u.created_at, s.name AS staff_name
         FROM users u LEFT JOIN staff s ON s.id = u.staff_id ORDER BY u.name`
      )
    );
  })
);

// staff member a login belongs to: null = not linked; one login per staff member
async function staffLinkFor(input, userId) {
  const id = idOrNull(input);
  if (!id) return null;
  if (!(await get('SELECT id FROM staff WHERE id = ?', [id]))) throw bad('Linked staff member not found');
  if (await get('SELECT id FROM users WHERE staff_id = ? AND id != ?', [id, userId || 0])) throw bad('That staff member already has a login');
  return id;
}

router.post(
  '/users',
  requireAdmin,
  wrap(async (req, res) => {
    const name = str(req.body.name);
    const username = str(req.body.username);
    const password = String(req.body.password || '');
    if (!name || !username) throw bad('Name and username are required');
    if (password.length < 6) throw bad('Password must be at least 6 characters');
    const role = oneOf(req.body.role, ROLE_KEYS, 'role', 'data_entry');
    const permissions = permsJson(req.body.permissions, role);
    if (await get('SELECT id FROM users WHERE username = ?', [username])) throw bad('Username already taken');
    const r = await run('INSERT INTO users (name, username, password_hash, role, active, permissions, project_ids, dashboard_widgets, staff_id) VALUES (?,?,?,?,?,?,?,?,?)', [
      name,
      username,
      await bcrypt.hash(password, 10),
      role,
      req.body.active === false || req.body.active === 0 ? 0 : 1,
      permissions,
      projectIdsJson(req.body.project_ids, role),
      widgetsJson(req.body.dashboard_widgets),
      await staffLinkFor(req.body.staff_id, null),
    ]);
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/users/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const id = idOrNull(req.params.id);
    const user = await get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) throw new HttpError(404, 'User not found');
    const name = str(req.body.name) || user.name;
    const username = str(req.body.username) || user.username;
    const role = oneOf(req.body.role, ROLE_KEYS, 'role', user.role);
    const permissions = permsJson(req.body.permissions, role);
    const active = req.body.active === undefined ? user.active : req.body.active ? 1 : 0;
    if (id === req.user.id && (role !== 'admin' || !active)) throw bad('You cannot demote or disable yourself');
    const dup = await get('SELECT id FROM users WHERE username = ? AND id != ?', [username, id]);
    if (dup) throw bad('Username already taken');
    // when the body leaves these out, keep what the user already has
    const projectIds = req.body.project_ids === undefined ? user.project_ids : projectIdsJson(req.body.project_ids, role);
    const widgets = req.body.dashboard_widgets === undefined ? user.dashboard_widgets : widgetsJson(req.body.dashboard_widgets);
    const staffId = req.body.staff_id === undefined ? user.staff_id : await staffLinkFor(req.body.staff_id, id);
    await run('UPDATE users SET name=?, username=?, role=?, active=?, permissions=?, project_ids=?, dashboard_widgets=?, staff_id=? WHERE id=?', [
      name,
      username,
      role,
      active,
      permissions,
      projectIds,
      widgets,
      staffId,
      id,
    ]);
    if (req.body.password) {
      if (String(req.body.password).length < 6) throw bad('Password must be at least 6 characters');
      await run('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(String(req.body.password), 10), id]);
    }
    res.json({ ok: true });
  })
);

router.delete(
  '/users/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const id = idOrNull(req.params.id);
    if (id === req.user.id) throw bad('You cannot delete yourself');
    await run('DELETE FROM users WHERE id = ?', [id]);
    res.json({ ok: true });
  })
);

/* ---------------------------- categories --------------------------- */

router.get(
  '/categories',
  wrap(async (req, res) => {
    res.json(
      await all(
        `SELECT c.*, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS usage
         FROM categories c ORDER BY c.kind, c.name`
      )
    );
  })
);

router.post(
  '/categories',
  wrap(async (req, res) => {
    const name = str(req.body.name);
    if (!name) throw bad('Name is required');
    const kind = oneOf(req.body.kind, ['income', 'expense'], 'kind');
    if (await get('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND kind = ?', [name, kind]))
      throw bad('Category already exists');
    const grp = oneOf(req.body.exp_group, ['direct', 'indirect'], 'group', 'indirect');
    const r = await run('INSERT INTO categories (name, kind, exp_group) VALUES (?, ?, ?)', [name, kind, grp]);
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/categories/:id',
  wrap(async (req, res) => {
    const name = str(req.body.name);
    if (!name) throw bad('Name is required');
    const grp = oneOf(req.body.exp_group, ['direct', 'indirect'], 'group', 'indirect');
    await run('UPDATE categories SET name = ?, exp_group = ? WHERE id = ?', [name, grp, idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

router.delete(
  '/categories/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM categories WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

/* ------------------------------ parties ---------------------------- */

router.get(
  '/parties',
  wrap(async (req, res) => {
    res.json(
      await all(
        `SELECT p.*,
           COALESCE((SELECT SUM(amount) FROM transactions WHERE party_id = p.id AND type='income'),0)  AS received,
           COALESCE((SELECT SUM(amount) FROM transactions WHERE party_id = p.id AND type='expense'),0) AS paid
         FROM parties p ORDER BY p.name COLLATE NOCASE`
      )
    );
  })
);

function partyFields(body) {
  const name = str(body.name);
  if (!name) throw bad('Name is required');
  return [name, oneOf(body.type, PARTY_TYPES, 'type', 'other'), str(body.phone), str(body.email), str(body.notes)];
}

router.post(
  '/parties',
  wrap(async (req, res) => {
    const r = await run('INSERT INTO parties (name, type, phone, email, notes) VALUES (?,?,?,?,?)', partyFields(req.body));
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/parties/:id',
  wrap(async (req, res) => {
    await run('UPDATE parties SET name=?, type=?, phone=?, email=?, notes=? WHERE id=?', [
      ...partyFields(req.body),
      idOrNull(req.params.id),
    ]);
    res.json({ ok: true });
  })
);

router.delete(
  '/parties/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM parties WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

/* ------------------------------ projects --------------------------- */

const PROJECT_SELECT = `
  SELECT p.*,
    COALESCE((SELECT SUM(amount) FROM transactions WHERE project_id = p.id AND type='income'),0)  AS income,
    COALESCE((SELECT SUM(amount) FROM transactions WHERE project_id = p.id AND type='expense'),0) AS expense,
    (SELECT COUNT(*) FROM transactions WHERE project_id = p.id) AS tx_count
  FROM projects p`;

router.get(
  '/projects',
  wrap(async (req, res) => {
    const scope = projectScope(req.user);
    const ids = scope ? (scope.length ? scope : [-1]) : null; // an empty list matches no project
    const rows = await all(
      `${PROJECT_SELECT} ${ids ? `WHERE p.id IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'on_hold' THEN 1 ELSE 2 END, p.name COLLATE NOCASE`,
      ids || []
    );
    res.json(rows);
  })
);

/* Invoice setup for one project: its own title, logo, details, numbering prefix and payment account.
   Kept apart from the project form so saving the project never clears the logo. */
const INVOICE_LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

router.put(
  '/projects/:id/invoice',
  wrap(async (req, res) => {
    if (projectScope(req.user) !== null) throw new HttpError(403, 'Only admins can change invoice setup');
    const id = idOrNull(req.params.id);
    const p = await get('SELECT id, invoice_prefix FROM projects WHERE id = ?', [id]);
    if (!p) throw new HttpError(404, 'Project not found');
    const b = req.body || {};

    const prefix = str(b.invoice_prefix) ? str(b.invoice_prefix).toUpperCase() : null;
    if (prefix && !/^[A-Z0-9]{2,6}$/.test(prefix)) throw bad('Invoice prefix must be 2 to 6 letters or digits, for example LWIN');
    if (prefix === 'INV') throw bad('INV is WayOne\'s own invoice series. Choose another prefix for this project');
    if (prefix && (await get('SELECT id FROM projects WHERE invoice_prefix = ? AND id <> ?', [prefix, id]))) throw bad('Another project already uses this prefix');
    if (p.invoice_prefix && prefix !== p.invoice_prefix) {
      const used = await get('SELECT COUNT(*) AS c FROM invoices WHERE series = ?', [p.invoice_prefix]);
      if (used && used.c) throw bad('Invoices already use this prefix, so it cannot be changed');
    }

    const logo = str(b.invoice_logo);
    if (logo && (!INVOICE_LOGO_RE.test(logo) || logo.length > 200000)) throw bad('Logo must be a PNG, JPG or WebP picture (a small one; it is resized automatically)');

    const bankId = idOrNull(b.invoice_bank_account_id);
    if (bankId && !(await get('SELECT id FROM bank_accounts WHERE id = ?', [bankId]))) throw bad('Selected bank account no longer exists');

    await run(
      'UPDATE projects SET invoice_title=?, invoice_prefix=?, invoice_logo=?, invoice_address=?, invoice_gstin=?, invoice_terms=?, invoice_bank_account_id=? WHERE id=?',
      [str(b.invoice_title), prefix, logo, str(b.invoice_address), str(b.invoice_gstin), str(b.invoice_terms), bankId, id]
    );
    res.json({ ok: true });
  })
);

router.get(
  '/projects/:id',
  wrap(async (req, res) => {
    const id = idOrNull(req.params.id);
    const scope = projectScope(req.user);
    if (scope && !scope.includes(id)) throw new HttpError(404, 'Project not found');
    const project = await get(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
    if (!project) throw new HttpError(404, 'Project not found');
    const byCategory = await all(
      `SELECT t.type, COALESCE(c.name,'Uncategorised') AS name, SUM(t.amount) AS total
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.project_id = ? GROUP BY t.type, c.name ORDER BY total DESC`,
      [id]
    );
    const invoiceCount = await get('SELECT COUNT(*) AS c FROM invoices WHERE project_id = ?', [id]);
    const pay = project.invoice_bank_account_id ? await get('SELECT name FROM bank_accounts WHERE id = ?', [project.invoice_bank_account_id]) : null;
    res.json({ ...project, byCategory, invoice_count: invoiceCount ? invoiceCount.c : 0, pay_account_name: pay ? pay.name : null });
  })
);

function projectFields(body) {
  const name = str(body.name);
  if (!name) throw bad('Project name is required');
  return [
    name,
    str(body.client),
    str(body.location),
    body.budget === '' || body.budget == null ? 0 : money(body.budget, 'Budget', { allowZero: true }),
    oneOf(body.status, ['active', 'on_hold', 'completed'], 'status', 'active'),
    date(body.start_date, 'Start date', false),
    date(body.end_date, 'End date', false),
    str(body.description),
    body.include_in_company === false || body.include_in_company === 0 || body.include_in_company === '0' ? 0 : 1,
  ];
}

router.post(
  '/projects',
  wrap(async (req, res) => {
    if (projectScope(req.user) !== null) throw new HttpError(403, 'Only admins can create projects');
    const r = await run(
      'INSERT INTO projects (name, client, location, budget, status, start_date, end_date, description, include_in_company) VALUES (?,?,?,?,?,?,?,?,?)',
      projectFields(req.body)
    );
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/projects/:id',
  wrap(async (req, res) => {
    const scope = projectScope(req.user);
    if (scope && !scope.includes(idOrNull(req.params.id))) throw new HttpError(404, 'Project not found');
    await run(
      'UPDATE projects SET name=?, client=?, location=?, budget=?, status=?, start_date=?, end_date=?, description=?, include_in_company=? WHERE id=?',
      [...projectFields(req.body), idOrNull(req.params.id)]
    );
    res.json({ ok: true });
  })
);

router.delete(
  '/projects/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM projects WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

/* ---------------------------- transactions -------------------------- */

const TX_SELECT = `
  SELECT t.*, pr.name AS project_name, COALESCE(pr.include_in_company, 1) AS in_company, c.name AS category_name, pa.name AS party_name, u.name AS created_by_name,
    inv.number AS invoice_number, jc.number AS job_card_number, pu.number AS purchase_number, ba.name AS bank_account_name
  FROM transactions t
  LEFT JOIN bank_accounts ba ON ba.id = t.bank_account_id
  LEFT JOIN projects pr  ON pr.id = t.project_id
  LEFT JOIN categories c ON c.id  = t.category_id
  LEFT JOIN parties pa   ON pa.id = t.party_id
  LEFT JOIN users u      ON u.id  = t.created_by
  LEFT JOIN invoices inv ON inv.id = t.invoice_id
  LEFT JOIN job_cards jc ON jc.id = t.job_card_id
  LEFT JOIN purchases pu ON pu.id = t.purchase_id`;

function txFilters(q, scope = null) {
  const where = [];
  const params = [];
  if (scope) {
    const s = scopeSql('t.', scope);
    where.push(s.sql);
    params.push(...s.params);
  }
  if (q.type === 'income' || q.type === 'expense') {
    where.push('t.type = ?');
    params.push(q.type);
  }
  // several projects at once: project_ids=12,15,none (none = general entries with no project)
  if (q.project_ids) {
    const parts = String(q.project_ids).split(',').map((x) => x.trim()).filter(Boolean);
    const ids = parts.map((x) => idOrNull(x)).filter(Boolean);
    const conds = [];
    if (ids.length) {
      conds.push(`t.project_id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
    if (parts.includes('none')) conds.push('t.project_id IS NULL');
    if (conds.length) where.push(`(${conds.join(' OR ')})`);
  }
  for (const key of ['project_id', 'category_id', 'party_id']) {
    if (q[key] === 'none') where.push(`t.${key} IS NULL`);
    else if (idOrNull(q[key])) {
      where.push(`t.${key} = ?`);
      params.push(idOrNull(q[key]));
    }
  }
  if (PAYMENT_MODES.includes(q.payment_mode)) {
    where.push('t.payment_mode = ?');
    params.push(q.payment_mode);
  }
  if (DATE_RE.test(q.from || '')) {
    where.push('t.date >= ?');
    params.push(q.from);
  }
  if (DATE_RE.test(q.to || '')) {
    where.push('t.date <= ?');
    params.push(q.to);
  }
  if (q.scope === 'company') where.push(IN_COMPANY('t.'));
  else if (q.scope === 'separate') where.push(`NOT ${IN_COMPANY('t.')}`);
  const search = str(q.q);
  if (search) {
    where.push('(t.description LIKE ? OR t.reference LIKE ? OR pa.name LIKE ? OR pr.name LIKE ? OR c.name LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

router.get(
  '/transactions',
  wrap(async (req, res) => {
    const { where, params } = txFilters(req.query, projectScope(req.user));
    // export pages ask for big chunks and skip the totals (one full-table count per chunk was the slow part)
    const exporting = req.query.totals === '0';
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, exporting ? 2000 : 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const items = await all(`${TX_SELECT} ${where} ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`, [
      ...params,
      limit,
      offset,
    ]);
    if (exporting) return res.json({ items, totals: null });
    const totals = await get(
      `SELECT COUNT(*) AS count,
         COALESCE(SUM(CASE WHEN t.type='income'  THEN t.amount END),0) AS income,
         COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense
       FROM transactions t
       LEFT JOIN projects pr ON pr.id = t.project_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN parties pa ON pa.id = t.party_id ${where}`,
      params
    );
    res.json({ items, totals });
  })
);

router.get(
  '/transactions/export.csv',
  wrap(async (req, res) => {
    const { where, params } = txFilters(req.query, projectScope(req.user));
    const rows = await all(`${TX_SELECT} ${where} ORDER BY t.date ASC, t.id ASC`, params);
    const header = ['Date', 'Type', 'Amount', 'Category', 'Project', 'Party', 'Payment Mode', 'Reference', 'Description', 'Entered By'];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [r.date, r.type, r.amount, r.category_name, r.project_name, r.party_name, r.payment_mode, r.reference, r.description, r.created_by_name]
          .map(csvEscape)
          .join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="transactions-${todayStr()}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  })
);

router.get(
  '/transactions/:id',
  wrap(async (req, res) => {
    const tx = await get(`${TX_SELECT} WHERE t.id = ?`, [idOrNull(req.params.id)]);
    const scope = projectScope(req.user);
    if (!tx || (scope && !scope.includes(tx.project_id))) throw new HttpError(404, 'Transaction not found');
    res.json(tx);
  })
);

const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

async function txFields(body, scope = null) {
  const type = oneOf(body.type, ['income', 'expense'], 'type');
  const categoryId = idOrNull(body.category_id);
  if (categoryId) {
    const c = await get('SELECT kind FROM categories WHERE id = ?', [categoryId]);
    if (!c) throw bad('Selected category no longer exists');
    if (c.kind !== type) throw bad('Category does not match the transaction type');
  }
  const projectId = idOrNull(body.project_id);
  if (scope && (!projectId || !scope.includes(projectId))) throw bad('Choose one of your assigned projects');
  if (projectId && !(await get('SELECT id FROM projects WHERE id = ?', [projectId]))) throw bad('Selected project no longer exists');
  // bank / UPI / cheque / card entries must say which account the money went through
  const paymentMode = oneOf(body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
  let bankAccountId = null;
  if (ACCOUNT_MODES.includes(paymentMode)) {
    bankAccountId = idOrNull(body.bank_account_id);
    if (!bankAccountId) throw bad(type === 'income' ? 'Choose the account the money was received into' : 'Choose the account the money was paid from');
    const acc = await get('SELECT owner, project_id, active FROM bank_accounts WHERE id = ?', [bankAccountId]);
    if (!acc) throw bad('Selected bank account no longer exists');
    if (!acc.active) throw bad('That bank account is switched off. Choose another account');
    if (acc.owner === 'project' && acc.project_id !== projectId) throw bad('That account belongs to a different project. Choose an account of this project or a WayOne account');
    if (acc.owner === 'company' && scope) throw bad('Project users cannot pay from WayOne master accounts');
  }
  return [
    type,
    date(body.date, 'Date'),
    money(body.amount, 'Amount'),
    projectId,
    categoryId,
    await resolveParty(body, type === 'income' ? 'client' : 'vendor'),
    paymentMode,
    str(body.reference),
    str(body.description),
    bankAccountId,
  ];
}

router.post(
  '/transactions',
  wrap(async (req, res) => {
    const fields = await txFields(req.body, projectScope(req.user));
    const r = await run(
      `INSERT INTO transactions (type, date, amount, project_id, category_id, party_id, payment_mode, reference, description, bank_account_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [...fields, req.user.id]
    );
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/transactions/:id',
  wrap(async (req, res) => {
    const scope = projectScope(req.user);
    if (scope) {
      const existing = await get('SELECT project_id FROM transactions WHERE id = ?', [idOrNull(req.params.id)]);
      if (!existing || !scope.includes(existing.project_id)) throw new HttpError(404, 'Transaction not found');
    }
    const fields = await txFields(req.body, scope);
    const r = await run(
      `UPDATE transactions SET type=?, date=?, amount=?, project_id=?, category_id=?, party_id=?, payment_mode=?, reference=?, description=?, bank_account_id=?,
       updated_at=CURRENT_TIMESTAMP WHERE id=?`,
      [...fields, idOrNull(req.params.id)]
    );
    if (!r.changes) throw new HttpError(404, 'Transaction not found');
    res.json({ ok: true });
  })
);

router.delete(
  '/transactions/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM transactions WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

/* -------------------------------- loans ----------------------------- */

const LOAN_SELECT = `
  SELECT l.*, pa.name AS party_name, pa.phone AS party_phone,
    COALESCE((SELECT SUM(amount) FROM loan_payments WHERE loan_id = l.id),0) AS paid,
    (SELECT MAX(date) FROM loan_payments WHERE loan_id = l.id) AS last_payment_date
  FROM loans l LEFT JOIN parties pa ON pa.id = l.party_id`;

function decorateLoan(l) {
  const total = Math.round((l.principal + (l.interest_amount || 0)) * 100) / 100;
  const outstanding = Math.max(Math.round((total - l.paid) * 100) / 100, 0);
  let status = 'open';
  if (outstanding <= 0) status = 'closed';
  else if (l.due_date && l.due_date < todayStr()) status = 'overdue';
  return { ...l, total, outstanding, status };
}

router.get(
  '/loans',
  wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.direction === 'given' || req.query.direction === 'taken') {
      where = 'WHERE l.direction = ?';
      params.push(req.query.direction);
    }
    let rows = (await all(`${LOAN_SELECT} ${where} ORDER BY l.date DESC, l.id DESC`, params)).map(decorateLoan);
    if (req.query.status === 'active') rows = rows.filter((l) => l.status !== 'closed');
    else if (['open', 'overdue', 'closed'].includes(req.query.status)) rows = rows.filter((l) => l.status === req.query.status);
    res.json(rows);
  })
);

router.get(
  '/loans/:id',
  wrap(async (req, res) => {
    const id = idOrNull(req.params.id);
    const loan = await get(`${LOAN_SELECT} WHERE l.id = ?`, [id]);
    if (!loan) throw new HttpError(404, 'Loan not found');
    const payments = await all(
      `SELECT lp.*, u.name AS created_by_name FROM loan_payments lp LEFT JOIN users u ON u.id = lp.created_by
       WHERE lp.loan_id = ? ORDER BY lp.date DESC, lp.id DESC`,
      [id]
    );
    res.json({ ...decorateLoan(loan), payments });
  })
);

async function loanFields(body) {
  const direction = oneOf(body.direction, ['given', 'taken'], 'loan type');
  const partyId = await resolveParty(body, direction === 'taken' ? 'lender' : 'other');
  if (!partyId) throw bad('Please choose or enter the person / party');
  const loanDate = date(body.date, 'Loan date');
  const due = date(body.due_date, 'Due date', false);
  if (due && due < loanDate) throw bad('Due date cannot be before the loan date');
  const mode = oneOf(body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
  // money we lend goes out of the account; money we borrow comes in
  const accountId = await checkAccount({ mode, accountId: body.bank_account_id, direction: direction === 'taken' ? 'in' : 'out' });
  return [
    direction,
    partyId,
    money(body.principal, 'Loan amount'),
    body.interest_amount === '' || body.interest_amount == null ? 0 : money(body.interest_amount, 'Interest', { allowZero: true }),
    loanDate,
    due,
    mode,
    str(body.notes),
    accountId,
  ];
}

router.post(
  '/loans',
  wrap(async (req, res) => {
    const r = await run(
      `INSERT INTO loans (direction, party_id, principal, interest_amount, date, due_date, payment_mode, notes, bank_account_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [...(await loanFields(req.body)), req.user.id]
    );
    res.status(201).json({ id: r.id });
  })
);

router.put(
  '/loans/:id',
  wrap(async (req, res) => {
    const r = await run(
      'UPDATE loans SET direction=?, party_id=?, principal=?, interest_amount=?, date=?, due_date=?, payment_mode=?, notes=?, bank_account_id=? WHERE id=?',
      [...(await loanFields(req.body)), idOrNull(req.params.id)]
    );
    if (!r.changes) throw new HttpError(404, 'Loan not found');
    res.json({ ok: true });
  })
);

router.delete(
  '/loans/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM loans WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

router.post(
  '/loans/:id/payments',
  wrap(async (req, res) => {
    const id = idOrNull(req.params.id);
    const loan = await get(`${LOAN_SELECT} WHERE l.id = ?`, [id]);
    if (!loan) throw new HttpError(404, 'Loan not found');
    const amount = money(req.body.amount, 'Amount');
    const { outstanding } = decorateLoan(loan);
    if (amount > outstanding + 0.001) throw bad(`Amount is more than the outstanding balance (${outstanding})`);
    const mode = oneOf(req.body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
    // repayments we receive come in; repayments we make go out
    const accountId = await checkAccount({ mode, accountId: req.body.bank_account_id, direction: loan.direction === 'given' ? 'in' : 'out' });
    const r = await run(
      'INSERT INTO loan_payments (loan_id, date, amount, payment_mode, bank_account_id, notes, created_by) VALUES (?,?,?,?,?,?,?)',
      [id, date(req.body.date, 'Date'), amount, mode, accountId, str(req.body.notes), req.user.id]
    );
    res.status(201).json({ id: r.id });
  })
);

router.delete(
  '/loan-payments/:id',
  requireAdmin,
  wrap(async (req, res) => {
    await run('DELETE FROM loan_payments WHERE id = ?', [idOrNull(req.params.id)]);
    res.json({ ok: true });
  })
);

/* ------------------------------ dashboard --------------------------- */

function rangeClause(col, q, params) {
  const parts = [];
  if (DATE_RE.test(q.from || '')) {
    parts.push(`${col} >= ?`);
    params.push(q.from);
  }
  if (DATE_RE.test(q.to || '')) {
    parts.push(`${col} <= ?`);
    params.push(q.to);
  }
  return parts.length ? parts.join(' AND ') : '1=1';
}

/** Dashboard for a user limited to selected projects: only their projects' entries (no loans or reminders) */
async function scopedDashboard(q, ids) {
  const ph = ids.length ? ids : [-1];
  const inList = ph.map(() => '?').join(',');
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  let p = [];
  const tx = await get(
    `SELECT COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount END),0) AS income,
            COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense,
            COUNT(*) AS count
     FROM transactions t WHERE t.project_id IN (${inList}) AND ${rangeClause('t.date', q, p)}`,
    [...ph, ...p]
  );
  const allTime = await get(
    `SELECT COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount ELSE -t.amount END),0) AS balance
     FROM transactions t WHERE t.project_id IN (${inList})`,
    ph
  );
  const trendRows = await all(
    `SELECT substr(t.date,1,7) AS month,
            SUM(CASE WHEN t.type='income' THEN t.amount ELSE 0 END) AS income,
            SUM(CASE WHEN t.type='expense' THEN t.amount ELSE 0 END) AS expense
     FROM transactions t WHERE t.date >= ? AND t.project_id IN (${inList}) GROUP BY month`,
    [`${months[0]}-01`, ...ph]
  );
  const trend = months.map((m) => {
    const r = trendRows.find((x) => x.month === m);
    return { month: m, income: r ? r.income : 0, expense: r ? r.expense : 0 };
  });

  p = [];
  const rangeSql = rangeClause('t.date', q, p);
  const expenseByCategory = await all(
    `SELECT COALESCE(c.name,'Uncategorised') AS name, SUM(t.amount) AS total
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.type='expense' AND t.project_id IN (${inList}) AND ${rangeSql}
     GROUP BY c.name ORDER BY total DESC LIMIT 6`,
    [...ph, ...p]
  );

  p = [];
  const rangeJoin = rangeClause('t.date', q, p);
  const projects = await all(
    `SELECT pr.id, pr.name, pr.status, pr.include_in_company,
            COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount END),0) AS income,
            COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense
     FROM projects pr LEFT JOIN transactions t ON t.project_id = pr.id AND ${rangeJoin}
     WHERE pr.id IN (${inList})
     GROUP BY pr.id ORDER BY (income + expense) DESC LIMIT 8`,
    [...p, ...ph]
  );

  const recent = await all(`${TX_SELECT} WHERE t.project_id IN (${inList}) ORDER BY t.date DESC, t.id DESC LIMIT 3`, ph);
  const zero = { outstanding: 0, open: 0, overdue: 0 };
  return {
    scoped: true,
    income: tx.income,
    expense: tx.expense,
    txCount: tx.count,
    loansGiven: 0,
    loansTaken: 0,
    recovered: 0,
    repaid: 0,
    cashIn: tx.income,
    cashOut: tx.expense,
    net: tx.income - tx.expense,
    balance: allTime.balance,
    loanSummary: { given: zero, taken: zero },
    dueLoans: [],
    trend,
    expenseByCategory,
    projects,
    recent,
  };
}

router.get(
  '/dashboard',
  wrap(async (req, res) => {
    const q = req.query;
    const scope = projectScope(req.user);
    if (scope) return res.json(await scopedDashboard(q, scope));

    let p = [];
    const tx = await get(
      `SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount END),0) AS income,
              COALESCE(SUM(CASE WHEN type='expense' THEN amount END),0) AS expense,
              COUNT(*) AS count
       FROM transactions WHERE ${IN_COMPANY()} AND ${rangeClause('date', q, p)}`,
      p
    );

    p = [];
    const loansInRange = await get(
      `SELECT COALESCE(SUM(CASE WHEN direction='given' THEN principal END),0) AS given,
              COALESCE(SUM(CASE WHEN direction='taken' THEN principal END),0) AS taken
       FROM loans WHERE ${rangeClause('date', q, p)}`,
      p
    );

    p = [];
    const repayInRange = await get(
      `SELECT COALESCE(SUM(CASE WHEN l.direction='given' THEN lp.amount END),0) AS recovered,
              COALESCE(SUM(CASE WHEN l.direction='taken' THEN lp.amount END),0) AS repaid
       FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id WHERE ${rangeClause('lp.date', q, p)}`,
      p
    );

    const cashIn = tx.income + loansInRange.taken + repayInRange.recovered;
    const cashOut = tx.expense + loansInRange.given + repayInRange.repaid;

    // Overall cash balance (all time, ignores the period filter)
    const allTime = await get(
      `SELECT
        COALESCE((SELECT SUM(amount) FROM transactions WHERE type='income' AND ${IN_COMPANY()}),0)
        - COALESCE((SELECT SUM(amount) FROM transactions WHERE type='expense' AND ${IN_COMPANY()}),0)
        + COALESCE((SELECT SUM(principal) FROM loans WHERE direction='taken'),0)
        - COALESCE((SELECT SUM(principal) FROM loans WHERE direction='given'),0)
        + COALESCE((SELECT SUM(lp.amount) FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.direction='given'),0)
        - COALESCE((SELECT SUM(lp.amount) FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.direction='taken'),0)
        AS balance`
    );

    // Outstanding loans (always current, ignores the period filter)
    const loans = (await all(LOAN_SELECT)).map(decorateLoan);
    const loanSummary = { given: { outstanding: 0, open: 0, overdue: 0 }, taken: { outstanding: 0, open: 0, overdue: 0 } };
    for (const l of loans) {
      if (l.status === 'closed') continue;
      const s = loanSummary[l.direction];
      s.outstanding += l.outstanding;
      s.open += 1;
      if (l.status === 'overdue') s.overdue += 1;
    }
    const dueLoans = loans
      .filter((l) => l.status !== 'closed' && l.due_date)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .slice(0, 5);

    // Last 6 months trend
    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const trendRows = await all(
      `SELECT substr(date,1,7) AS month,
              SUM(CASE WHEN type='income' THEN amount ELSE 0 END) AS income,
              SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) AS expense
       FROM transactions WHERE date >= ? AND ${IN_COMPANY()} GROUP BY month`,
      [`${months[0]}-01`]
    );
    const trend = months.map((m) => {
      const r = trendRows.find((x) => x.month === m);
      return { month: m, income: r ? r.income : 0, expense: r ? r.expense : 0 };
    });

    p = [];
    const expenseByCategory = await all(
      `SELECT COALESCE(c.name,'Uncategorised') AS name, SUM(t.amount) AS total
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.type='expense' AND ${IN_COMPANY('t.')} AND ${rangeClause('t.date', q, p)}
       GROUP BY c.name ORDER BY total DESC LIMIT 6`,
      p
    );

    p = [];
    const projects = await all(
      `SELECT pr.id, pr.name, pr.status, pr.include_in_company,
              COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount END),0) AS income,
              COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense
       FROM projects pr LEFT JOIN transactions t ON t.project_id = pr.id AND ${rangeClause('t.date', q, p)}
       WHERE pr.status != 'completed' OR t.id IS NOT NULL
       GROUP BY pr.id ORDER BY (income + expense) DESC LIMIT 8`,
      p
    );

    const recent = await all(`${TX_SELECT} WHERE ${IN_COMPANY('t.')} ORDER BY t.date DESC, t.id DESC LIMIT 3`);

    res.json({
      income: tx.income,
      expense: tx.expense,
      txCount: tx.count,
      loansGiven: loansInRange.given,
      loansTaken: loansInRange.taken,
      recovered: repayInRange.recovered,
      repaid: repayInRange.repaid,
      cashIn,
      cashOut,
      net: cashIn - cashOut,
      balance: allTime.balance,
      loanSummary,
      dueLoans,
      trend,
      expenseByCategory,
      projects,
      recent,
    });
  })
);

/* ------------------------------- reports ---------------------------- */

router.get(
  '/reports/summary',
  wrap(async (req, res) => {
    const { where, params } = txFilters(req.query);
    const base = `FROM transactions t
      LEFT JOIN projects pr ON pr.id = t.project_id
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN parties pa ON pa.id = t.party_id ${where}`;
    const sumCols = `COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount END),0) AS income,
                     COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense,
                     COUNT(*) AS count`;
    const [totals, byCategory, byProject, byParty, byMode, byMonth] = await Promise.all([
      get(`SELECT ${sumCols} ${base}`, params),
      all(`SELECT t.type, COALESCE(c.name,'Uncategorised') AS name, SUM(t.amount) AS total, COUNT(*) AS count ${base}
           GROUP BY t.type, c.name ORDER BY t.type, total DESC`, params),
      all(`SELECT COALESCE(pr.name,'General (no project)') AS name, ${sumCols} ${base} GROUP BY pr.id ORDER BY (income+expense) DESC`, params),
      all(`SELECT COALESCE(pa.name,'Not specified') AS name, ${sumCols} ${base} GROUP BY pa.id ORDER BY (income+expense) DESC LIMIT 25`, params),
      all(`SELECT t.payment_mode AS name, ${sumCols} ${base} GROUP BY t.payment_mode ORDER BY (income+expense) DESC`, params),
      all(`SELECT substr(t.date,1,7) AS name, ${sumCols} ${base} GROUP BY substr(t.date,1,7) ORDER BY substr(t.date,1,7) DESC`, params),
    ]);
    res.json({ totals, byCategory, byProject, byParty, byMode, byMonth });
  })
);

/* --------------------- services, invoices, trial balance --------------------- */

const helpers = { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, resolveParty, PAYMENT_MODES, IN_COMPANY, projectScope };
const checkAccount = require('./bankcheck')(helpers);
const publicRouter = require('./services')(router, helpers);
require('./purchasing')(router, helpers);
const staffRouter = require('./staffmod')(router, helpers);
require('./accounts')(router, helpers);
  require('./payroll')(router, helpers);
require('./salarysheet')(router, helpers);
require('./quotes')(router, helpers);
require('./docmaker')(router, helpers);
require('./importer')(router, helpers);
require('./attachments')(router, helpers);
require('./reminders')(router, helpers);
require('./gst')(router, helpers);
require('./shareholders')(router, helpers);
/* ===================== WayOne company dashboard (W1) ===================== */
// Company books only: entries with no project, plus projects ticked "Include in WayOne Technologies
// company accounts" (IN_COMPANY). Separate projects are never counted here.
router.get(
  '/w1-dashboard',
  wrap(async (req, res) => {
    if (projectScope(req.user) !== null) throw new HttpError(403, 'The company dashboard is not available for project-limited users');
    const today = todayStr();
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const addDays = (ds, n) => new Date(Date.parse(`${ds}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
    const fyStart = Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;

    // period: default = current financial year (1 April – 31 March)
    let from = DATE_RE.test(req.query.from || '') ? req.query.from : `${fyStart}-04-01`;
    let to = DATE_RE.test(req.query.to || '') ? req.query.to : `${fyStart + 1}-03-31`;
    if (to < from) [from, to] = [to, from];
    const len = daysBetween(from, to);
    const prevTo = addDays(from, -1);
    const prevFrom = addDays(prevTo, -(len - 1));

    // ---- money in / out for a period
    const totalsFor = (a, b) =>
      get(
        `SELECT COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount END),0) AS income,
                COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount END),0) AS expense,
                COALESCE(SUM(CASE WHEN t.type='expense' AND c.exp_group='direct' THEN t.amount END),0) AS direct_expense,
                COUNT(*) AS count
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${IN_COMPANY('t.')} AND t.date >= ? AND t.date <= ?`,
        [a, b]
      );
    const cur = await totalsFor(from, to);
    const prev = await totalsFor(prevFrom, prevTo);

    // ---- monthly series (profit analysis chart), capped at 24 months
    const monthRows = await all(
      `SELECT substr(t.date,1,7) AS m,
              COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount ELSE 0 END),0) AS income,
              COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount ELSE 0 END),0) AS expense
       FROM transactions t WHERE ${IN_COMPANY('t.')} AND t.date >= ? AND t.date <= ? GROUP BY m`,
      [from, to]
    );
    const byMonth = Object.fromEntries(monthRows.map((r) => [r.m, r]));
    const monthly = [];
    let m = from.slice(0, 7);
    const lastM = to.slice(0, 7);
    while (m <= lastM && monthly.length < 24) {
      const row = byMonth[m] || { income: 0, expense: 0 };
      monthly.push({ m, income: r2(row.income), expense: r2(row.expense), net: r2(row.income - row.expense) });
      const [y, mo] = m.split('-').map(Number);
      m = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`;
    }

    // ---- where the money goes / comes from (top categories in the period)
    const catRows = await all(
      `SELECT t.type, COALESCE(c.name,'Uncategorised') AS name, SUM(t.amount) AS total, COUNT(*) AS count
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${IN_COMPANY('t.')} AND t.date >= ? AND t.date <= ?
       GROUP BY t.type, name ORDER BY total DESC`,
      [from, to]
    );
    const categories = {
      expense: catRows.filter((r) => r.type === 'expense').slice(0, 10).map((r) => ({ name: r.name, total: r2(r.total), count: r.count })),
      income: catRows.filter((r) => r.type === 'income').slice(0, 10).map((r) => ({ name: r.name, total: r2(r.total), count: r.count })),
    };

    // ---- cash position: all-time company money plus loan movements (same rule as the main dashboard)
    const cashRow = await get(
      `SELECT
        COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.type='income' AND ${IN_COMPANY('t.')}),0)
        - COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.type='expense' AND ${IN_COMPANY('t.')}),0)
        + COALESCE((SELECT SUM(principal) FROM loans WHERE direction='taken'),0)
        - COALESCE((SELECT SUM(principal) FROM loans WHERE direction='given'),0)
        + COALESCE((SELECT SUM(lp.amount) FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.direction='given'),0)
        - COALESCE((SELECT SUM(lp.amount) FROM loan_payments lp JOIN loans l ON l.id=lp.loan_id WHERE l.direction='taken'),0)
        AS balance`
    );
    const cashBalance = r2(cashRow.balance);

    // ---- debtors (customers owe us) and creditors (we owe suppliers), as of today
    const openDocs = async (table, party, link, col) =>
      all(
        `SELECT d.id, d.number, d.date, d.due_date, COALESCE(pa.name, d.${party}) AS party, d.party_id,
                d.total - COALESCE((SELECT SUM(amount) FROM transactions WHERE ${link} = d.id AND type='${col}'),0) AS balance
         FROM ${table} d LEFT JOIN parties pa ON pa.id = d.party_id
         WHERE d.status != 'cancelled' AND ${IN_COMPANY('d.')}`
      );
    const groupDocs = (docs) => {
      const map = new Map();
      for (const d of docs) {
        const bal = r2(d.balance);
        if (bal <= 0.004) continue;
        const key = d.party_id ? `p${d.party_id}` : `n:${String(d.party).toLowerCase()}`;
        if (!map.has(key)) map.set(key, { party: d.party, total: 0, overdue: 0, bills: 0 });
        const g = map.get(key);
        g.total = r2(g.total + bal);
        g.bills += 1;
        if (d.due_date && d.due_date < today) g.overdue = r2(g.overdue + bal);
      }
      const list = [...map.values()].sort((a, b) => b.total - a.total);
      return {
        total: r2(list.reduce((s, g) => s + g.total, 0)),
        overdue: r2(list.reduce((s, g) => s + g.overdue, 0)),
        count: list.length,
        top: list.slice(0, 5),
      };
    };
    const receivables = groupDocs(await openDocs('invoices', 'customer_name', 'invoice_id', 'income'));
    const payables = groupDocs(await openDocs('purchases', 'supplier_name', 'purchase_id', 'expense'));

    // ---- data recovery works not yet delivered
    const jobRows = await all(
      `SELECT j.id, j.number, j.customer_name, j.device_type, j.status, j.received_date, j.expected_date, j.estimated_cost,
              COALESCE((SELECT SUM(amount) FROM transactions WHERE job_card_id = j.id AND type='income'),0) AS paid
       FROM job_cards j
       WHERE j.status NOT IN ('delivered','cancelled','not_recoverable') AND ${IN_COMPANY('j.')}
       ORDER BY j.received_date`
    );
    const jobs = jobRows.map((j) => ({
      id: j.id,
      number: j.number,
      customer: j.customer_name,
      device: j.device_type,
      status: j.status,
      received_date: j.received_date,
      expected_date: j.expected_date,
      estimate: r2(j.estimated_cost),
      paid: r2(j.paid),
      balance: r2(Math.max(j.estimated_cost - j.paid, 0)),
      days_open: Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${j.received_date}T00:00:00Z`)) / 86400000),
    }));
    const recovery = {
      count: jobs.length,
      ready: jobs.filter((j) => j.status === 'completed').length,
      estimate: r2(jobs.reduce((s, j) => s + j.estimate, 0)),
      paid: r2(jobs.reduce((s, j) => s + j.paid, 0)),
      balance: r2(jobs.reduce((s, j) => s + j.balance, 0)),
      oldest_days: jobs.length ? Math.max(...jobs.map((j) => j.days_open)) : 0,
      items: jobs.slice(0, 12),
    };

    // ---- upcoming expenses: next 30 days, plus anything already overdue
    const horizon = addDays(today, 30);
    const upcoming = [];
    const reminders = await all("SELECT id, title, category, amount, due_date FROM reminders WHERE status = 'active' AND due_date <= ? ORDER BY due_date", [horizon]);
    for (const r of reminders) upcoming.push({ kind: 'reminder', title: r.title, date: r.due_date, amount: r2(r.amount || 0), overdue: r.due_date < today });
    // document renewals (licences, GST, subscriptions) inside their reminder window
    const renewals = await all(
      // inside each document's own reminder window (or already expired)
      "SELECT title, expires_on, renewal_amount FROM locker_docs WHERE active = 1 AND expires_on IS NOT NULL AND date(expires_on, '-' || remind_days || ' days') <= ?",
      [today]
    );
    for (const d of renewals) upcoming.push({ kind: 'renewal', title: `Renew ${d.title}`, date: d.expires_on, amount: r2(d.renewal_amount), overdue: d.expires_on < today });
    const monthEnd = `${today.slice(0, 7)}-${String(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
    const salaries = await all(
      `SELECT s.id, s.name, s.monthly_salary FROM staff s
       WHERE s.active = 1 AND s.monthly_salary > 0 AND ${IN_COMPANY('s.')}
         AND NOT EXISTS (SELECT 1 FROM salary_payments p WHERE p.staff_id = s.id AND p.month = ?)`,
      [today.slice(0, 7)]
    );
    if (salaries.length) {
      upcoming.push({ kind: 'salary', title: `Salaries for ${today.slice(0, 7)} (${salaries.length} unpaid)`, date: monthEnd, amount: r2(salaries.reduce((s, x) => s + x.monthly_salary, 0)), overdue: monthEnd < today });
    }
    const billRows = await all(
      `SELECT p.number, p.due_date, COALESCE(pa.name, p.supplier_name) AS party,
              p.total - COALESCE((SELECT SUM(amount) FROM transactions WHERE purchase_id = p.id AND type='expense'),0) AS balance
       FROM purchases p LEFT JOIN parties pa ON pa.id = p.party_id
       WHERE p.status != 'cancelled' AND p.due_date IS NOT NULL AND p.due_date <= ? AND ${IN_COMPANY('p.')}`,
      [horizon]
    );
    for (const b of billRows) if (r2(b.balance) > 0.004) upcoming.push({ kind: 'bill', title: `Bill ${b.number} · ${b.party}`, date: b.due_date, amount: r2(b.balance), overdue: b.due_date < today });
    const loanRows = (await all(LOAN_SELECT)).map(decorateLoan);
    for (const l of loanRows) {
      if (l.direction === 'taken' && l.status !== 'closed' && l.due_date && l.due_date <= horizon) {
        upcoming.push({ kind: 'loan', title: `Loan repayment · ${l.party_name || 'Lender'}`, date: l.due_date, amount: l.outstanding, overdue: l.due_date < today });
      }
    }
    upcoming.sort((a, b) => a.date.localeCompare(b.date));
    const upcomingTotal = r2(upcoming.reduce((s, u) => s + u.amount, 0));
    const next7 = r2(upcoming.filter((u) => u.date <= addDays(today, 7)).reduce((s, u) => s + u.amount, 0));

    // loans (given = others owe us, taken = we owe)
    const loans = {
      given_outstanding: r2(loanRows.filter((l) => l.direction === 'given' && l.status !== 'closed').reduce((s, l) => s + l.outstanding, 0)),
      taken_outstanding: r2(loanRows.filter((l) => l.direction === 'taken' && l.status !== 'closed').reduce((s, l) => s + l.outstanding, 0)),
      overdue: loanRows.filter((l) => l.status === 'overdue').length,
    };

    // ---- company projects (ticked "Include in company accounts") and their money this period
    const projects = await all(
      `SELECT p.id, p.name, p.status,
         COALESCE(SUM(CASE WHEN t.type='income' AND t.date >= ? AND t.date <= ? THEN t.amount END),0) AS income,
         COALESCE(SUM(CASE WHEN t.type='expense' AND t.date >= ? AND t.date <= ? THEN t.amount END),0) AS expense
       FROM projects p LEFT JOIN transactions t ON t.project_id = p.id
       WHERE p.include_in_company = 1 GROUP BY p.id ORDER BY p.name COLLATE NOCASE`,
      [from, to, from, to]
    );

    const recent = await all(`${TX_SELECT} WHERE ${IN_COMPANY('t.')} ORDER BY t.date DESC, t.id DESC LIMIT 8`);

    const invoicesIssued = await get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM invoices i
       WHERE i.status != 'cancelled' AND i.date >= ? AND i.date <= ? AND ${IN_COMPANY('i.')}`,
      [from, to]
    );

    // ---- plain-language insights (rule based, computed from the numbers above; no data leaves the server)
    const insights = [];
    const income = cur.income;
    const expense = cur.expense;
    const net = r2(income - expense);
    const margin = income > 0 ? net / income : null;
    const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
    const monthsElapsed = Math.max(1, Math.min(monthly.filter((x) => x.m <= today.slice(0, 7)).length, 24));
    const avgMonthlyExpense = expense / monthsElapsed;
    const runway = avgMonthlyExpense > 0 && cashBalance > 0 ? r2(cashBalance / avgMonthlyExpense) : null;

    if (cur.count === 0) insights.push({ level: 'info', title: 'No company entries in this period', detail: 'Add income or expense entries, or choose another period.' });
    if (margin !== null && margin < 0) insights.push({ level: 'critical', title: 'Spending more than earning', detail: `Net loss of ₹${Math.abs(net).toLocaleString('en-IN')} this period.` });
    else if (margin !== null && margin < 0.1) insights.push({ level: 'warning', title: 'Thin profit margin', detail: `Only ${Math.round(margin * 100)}% of income is left as profit. Review the biggest expense heads.` });
    else if (margin !== null && margin >= 0.25) insights.push({ level: 'good', title: 'Healthy profit margin', detail: `${Math.round(margin * 100)}% of income is profit this period.` });
    const expChange = pct(expense, prev.expense);
    if (expChange !== null && expChange >= 15) insights.push({ level: 'warning', title: 'Expenses rising', detail: `Expenses are up ${expChange}% on the previous period.` });
    if (expChange !== null && expChange <= -15) insights.push({ level: 'good', title: 'Expenses falling', detail: `Expenses are down ${Math.abs(expChange)}% on the previous period.` });
    const incChange = pct(income, prev.income);
    if (incChange !== null && incChange <= -15) insights.push({ level: 'warning', title: 'Income down', detail: `Income is ${Math.abs(incChange)}% lower than the previous period.` });
    if (categories.expense.length && expense > 0 && categories.expense[0].total / expense >= 0.35) {
      insights.push({ level: 'info', title: `${categories.expense[0].name} is the biggest cost`, detail: `${Math.round((categories.expense[0].total / expense) * 100)}% of expenses (₹${categories.expense[0].total.toLocaleString('en-IN')}).` });
    }
    if (receivables.overdue > 0) {
      const top = receivables.top.find((g) => g.overdue > 0);
      insights.push({ level: 'warning', title: `₹${receivables.overdue.toLocaleString('en-IN')} overdue from customers`, detail: top ? `Start with ${top.party}. Follow up on overdue invoices.` : 'Follow up on overdue invoices.' });
    }
    if (payables.overdue > 0) insights.push({ level: 'critical', title: `₹${payables.overdue.toLocaleString('en-IN')} of supplier bills overdue`, detail: 'Pay these first to avoid supply and credit issues.' });
    if (next7 > 0 && cashBalance < next7) insights.push({ level: 'critical', title: 'Due soon is more than cash on hand', detail: `₹${next7.toLocaleString('en-IN')} is due in 7 days, but the cash position is ₹${cashBalance.toLocaleString('en-IN')}.` });
    if (runway !== null && runway < 2) insights.push({ level: 'critical', title: 'Less than 2 months of cash left', detail: `About ${runway} months at the current spending rate.` });
    else if (runway !== null && runway < 4) insights.push({ level: 'warning', title: 'Cash runway under 4 months', detail: `About ${runway} months at the current spending rate.` });
    if (recovery.oldest_days > 7) insights.push({ level: 'warning', title: `${recovery.count} data recovery job${recovery.count === 1 ? '' : 's'} still open`, detail: `The oldest has been open ${recovery.oldest_days} days.` });
    if (recovery.ready > 0) insights.push({ level: 'info', title: `${recovery.ready} recovered device${recovery.ready === 1 ? '' : 's'} ready to hand over`, detail: `Collect ₹${recovery.balance.toLocaleString('en-IN')} balance across open jobs.` });

    res.json({
      as_of: today,
      period: { from, to, days: len },
      prev_period: { from: prevFrom, to: prevTo },
      kpi: {
        income: r2(income),
        expense: r2(expense),
        direct_expense: r2(cur.direct_expense),
        gross_profit: r2(income - cur.direct_expense),
        net_profit: net,
        margin: margin === null ? null : Math.round(margin * 1000) / 10,
        prev_income: r2(prev.income),
        prev_expense: r2(prev.expense),
        entries: cur.count,
        invoices_issued: { count: invoicesIssued.count, total: r2(invoicesIssued.total) },
      },
      cash: { balance: cashBalance, runway_months: runway, avg_monthly_expense: r2(avgMonthlyExpense) },
      monthly,
      categories,
      receivables,
      payables,
      recovery,
      upcoming: { total: upcomingTotal, next_7_days: next7, items: upcoming.slice(0, 15) },
      loans,
      projects,
      recent,
      insights,
    });
  })
);

require('./exports')(router, helpers);
require('./banks')(router, helpers);
require('./opening')(router, helpers);
require('./liabilities')(router, helpers);
require('./lock')(router, helpers);
require('./telecalling')(router, helpers);
require('./statement')(router, helpers);
require('./letters')(router, helpers);
require('./locker')(router, helpers);
require('./fyexport')(router, helpers);

/* ---------------------------- error handler ------------------------- */

router.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

module.exports = { router, publicRouter, staffRouter, DATA_DIR, HttpError };
