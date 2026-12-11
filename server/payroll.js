/**
 * Salary payments: undo a recorded salary and read a person's salary history.
 * Salaries are calculated and recorded in salarysheet.js (attendance + leave based).
 */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');

module.exports = function attachPayroll(router, h) {
  const { HttpError, idOrNull } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  router.delete(
    '/payroll/:id',
    requireAdmin,
    h.wrap(async (req, res) => {
      const p = await get('SELECT * FROM salary_payments WHERE id = ?', [idOrNull(req.params.id)]);
      if (!p) throw new HttpError(404, 'Salary record not found');
      if (p.transaction_id) await run('DELETE FROM transactions WHERE id = ?', [p.transaction_id]);
      await run('DELETE FROM salary_payments WHERE id = ?', [p.id]);
      res.json({ ok: true });
    })
  );

  // history for one staff member
  router.get(
    '/staff/:id/salary',
    h.wrap(async (req, res) => {
      const rows = await all('SELECT * FROM salary_payments WHERE staff_id = ? ORDER BY month DESC', [idOrNull(req.params.id)]);
      res.json({ items: rows, total: round2(rows.reduce((s, r) => s + r.net, 0)) });
    })
  );
};
