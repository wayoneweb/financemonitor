/*
 * Period lock ("books closed up to"). Once a lock date is set (settings key 'lock_until'),
 * no accounting entry dated on or before it can be created, changed or deleted.
 * Admins set the lock; the guard is mounted early in routes.js so it runs before the feature handlers.
 */
const { get, run } = require('./db');
const { requireAdmin } = require('./auth');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// path prefix -> [table, date column] of the record(s) the path changes
const LOCKED = [
  [/^\/transactions\b/, 'transactions', 'date'],
  [/^\/invoices\b/, 'invoices', 'date'],
  [/^\/purchases\b/, 'purchases', 'date'],
  [/^\/loans\b/, 'loans', 'date'],
  [/^\/loan-payments\b/, 'loan_payments', 'date'],
  [/^\/assets\b/, 'assets', 'purchase_date'],
  [/^\/capital\b/, 'capital_entries', 'date'],
  [/^\/liabilities\b/, 'liabilities', 'incurred_on'],
  [/^\/liability-payments\b/, 'liability_payments', 'date'],
  [/^\/account-transfers\b/, 'account_transfers', 'date'],
];

async function lockDate() {
  const r = await get("SELECT value FROM settings WHERE key = 'lock_until'");
  return r?.value || null;
}

async function guard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  try {
    const lock = await lockDate();
    if (!lock) return next();
    const rule = LOCKED.find(([re]) => re.test(req.path));
    if (!rule) return next();
    const [, table, col] = rule;
    const dates = [];
    const body = req.body || {};
    for (const k of ['date', 'incurred_on', 'purchase_date']) if (typeof body[k] === 'string') dates.push(body[k]);
    // an existing record under /prefix/:id is checked too, so an old entry cannot be edited or deleted
    const m = req.path.match(/^\/[a-z-]+\/(\d+)(\/|$)/);
    if (m) {
      const row = await get(`SELECT ${col} AS d FROM ${table} WHERE id = ?`, [m[1]]);
      if (row?.d) dates.push(row.d);
    }
    const hit = dates.find((d) => DATE_RE.test(d) && d <= lock);
    if (hit) {
      return res.status(423).json({
        error: `Books are closed up to ${lock}. This entry is dated ${hit}, so it cannot be changed. Ask an admin to move the lock date, or use a later date.`,
      });
    }
    next();
  } catch (e) {
    next(e);
  }
}

module.exports = function attachLock(router, h) {
  // GET is open to every logged-in user (the screens show the lock); only admins can move it
  router.get('/books-lock', h.wrap(async (req, res) => {
    res.json({ lock_until: await lockDate() });
  }));

  router.put('/books-lock', requireAdmin, h.wrap(async (req, res) => {
    const raw = req.body?.date;
    if (!raw) {
      await run("DELETE FROM settings WHERE key = 'lock_until'");
      return res.json({ ok: true, lock_until: null });
    }
    const d = h.date(raw, 'Lock date');
    await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['lock_until', d]);
    res.json({ ok: true, lock_until: d });
  }));
};

module.exports.guard = guard;
