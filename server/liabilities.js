/**
 * Liabilities register: amounts the business owes that are not supplier bills or loans.
 *   bank_od   bank overdraft / cash credit
 *   advance   advance received from customers (not yet earned)
 *   deposit   security deposits held
 *   tax       statutory dues payable (GST, TDS, PF, ESI, professional tax)
 *   other     anything else owed
 *
 * cash_in = 1: the money came in on incurred_on through the mode / bank account (it adds to cash).
 * cash_in = 0: the amount is accrued, with no cash yet (it adds to liabilities only).
 * Each payment reduces the outstanding amount and takes money out of cash on its date.
 */
const { run, get, all } = require('./db');

module.exports = function attachLiabilities(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, PAYMENT_MODES } = h;
  const CATEGORIES = { bank_od: 'Bank overdraft / cash credit', advance: 'Advance from customers', deposit: 'Security deposits held', tax: 'Statutory dues payable', other: 'Other liabilities' };
  const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

  async function accountCheck(mode, accountId) {
    if (!ACCOUNT_MODES.includes(mode)) return null;
    if (!accountId) throw bad('Choose the bank account this went through');
    const acc = await get('SELECT active FROM bank_accounts WHERE id = ?', [accountId]);
    if (!acc) throw bad('Selected bank account no longer exists');
    if (!acc.active) throw bad('That bank account is switched off');
    return accountId;
  }

  function fields(body) {
    const category = oneOf(body.category, Object.keys(CATEGORIES), 'category');
    const name = str(body.name);
    if (!name) throw bad('Name is required (for example "HDFC cash credit limit")');
    // Only tax and other dues can be accrued with no cash yet; overdrafts, advances and deposits always bring cash in
    const accruable = category === 'tax' || category === 'other';
    const wantsAccrual = body.cash_in === false || body.cash_in === 0 || body.cash_in === '0';
    const cashIn = accruable && wantsAccrual ? 0 : 1;
    const mode = oneOf(body.mode, PAYMENT_MODES, 'payment mode', 'bank');
    const incurred = date(body.incurred_on, 'Date');
    const due = date(body.due_on, 'Due date', false);
    if (due && due < incurred) throw bad('Due date cannot be before the date');
    return {
      category,
      name,
      party_id: idOrNull(body.party_id),
      incurred_on: incurred,
      due_on: due,
      amount: money(body.amount, 'Amount'),
      cash_in: cashIn,
      mode: cashIn ? mode : 'other',
      notes: str(body.notes),
    };
  }

  const ITEM_SELECT = `
    SELECT l.*, p.name AS party_name,
      COALESCE((SELECT SUM(amount) FROM liability_payments WHERE liability_id = l.id), 0) AS paid,
      (SELECT COUNT(*) FROM liability_payments WHERE liability_id = l.id) AS payment_count
    FROM liabilities l LEFT JOIN parties p ON p.id = l.party_id`;

  router.get(
    '/liabilities',
    wrap(async (req, res) => {
      const today = todayStr();
      const items = (await all(`${ITEM_SELECT} ORDER BY l.category, l.incurred_on DESC, l.id DESC`)).map((l) => {
        const outstanding = Math.max(0, Math.round((l.amount - l.paid) * 100) / 100);
        const overdue = outstanding > 0 && l.due_on && l.due_on < today;
        return { ...l, outstanding, status: outstanding <= 0 ? 'settled' : overdue ? 'overdue' : 'open' };
      });
      const open = items.filter((i) => i.outstanding > 0);
      const sum = (arr, k) => Math.round(arr.reduce((s, i) => s + i[k], 0) * 100) / 100;
      const byCategory = Object.entries(CATEGORIES).map(([id, label]) => {
        const rows = open.filter((i) => i.category === id);
        return { id, label, count: rows.length, outstanding: sum(rows, 'outstanding') };
      });
      res.json({
        categories: CATEGORIES,
        items,
        byCategory,
        summary: { outstanding: sum(open, 'outstanding'), overdue: open.filter((i) => i.status === 'overdue').length, open: open.length },
      });
    })
  );

  router.get(
    '/liabilities/:id',
    wrap(async (req, res) => {
      const item = await get(ITEM_SELECT + ' WHERE l.id = ?', [idOrNull(req.params.id)]);
      if (!item) throw new HttpError(404, 'Liability not found');
      const payments = await all(
        'SELECT p.*, u.name AS created_by_name FROM liability_payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.liability_id = ? ORDER BY p.date, p.id',
        [item.id]
      );
      res.json({ ...item, outstanding: Math.round((item.amount - item.paid) * 100) / 100, payments, categories: CATEGORIES });
    })
  );

  router.post(
    '/liabilities',
    wrap(async (req, res) => {
      const f = fields(req.body || {});
      if (f.party_id && !(await get('SELECT id FROM parties WHERE id = ?', [f.party_id]))) throw bad('Selected party no longer exists');
      f.bank_account_id = f.cash_in ? await accountCheck(f.mode, idOrNull(req.body.bank_account_id)) : null;
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO liabilities (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      res.status(201).json({ id: r.id });
    })
  );

  // editing the amount or cash side is only allowed before any payment has been recorded
  router.put(
    '/liabilities/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const existing = await get('SELECT * FROM liabilities WHERE id = ?', [id]);
      if (!existing) throw new HttpError(404, 'Liability not found');
      const f = fields(req.body || {});
      const paid = await get('SELECT COUNT(*) AS c FROM liability_payments WHERE liability_id = ?', [id]);
      if (paid.c) {
        // keep the money side as recorded; only names, party, due date and notes can change
        const body = { name: f.name, party_id: f.party_id, due_on: f.due_on, notes: f.notes };
        await run('UPDATE liabilities SET name=?, party_id=?, due_on=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [body.name, body.party_id, body.due_on, body.notes, id]);
      } else {
        f.bank_account_id = f.cash_in ? await accountCheck(f.mode, idOrNull(req.body.bank_account_id)) : null;
        const cols = Object.keys(f);
        await run(`UPDATE liabilities SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      }
      res.json({ ok: true });
    })
  );

  router.delete(
    '/liabilities/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const paid = await get('SELECT COUNT(*) AS c FROM liability_payments WHERE liability_id = ?', [id]);
      if (paid.c) throw bad('This liability has payments recorded, so it cannot be deleted. Remove the payments first');
      const r = await run('DELETE FROM liabilities WHERE id = ?', [id]);
      if (!r.changes) throw new HttpError(404, 'Liability not found');
      res.json({ ok: true });
    })
  );

  router.post(
    '/liabilities/:id/payments',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const item = await get('SELECT * FROM liabilities WHERE id = ?', [id]);
      if (!item) throw new HttpError(404, 'Liability not found');
      const amount = money(req.body.amount, 'Amount');
      const paid = await get('SELECT COALESCE(SUM(amount),0) AS v FROM liability_payments WHERE liability_id = ?', [id]);
      const outstanding = Math.round((item.amount - paid.v) * 100) / 100;
      if (amount > outstanding + 0.004) throw bad(`Payment is more than the amount outstanding (${outstanding})`);
      const mode = oneOf(req.body.mode, PAYMENT_MODES, 'payment mode', 'bank');
      const accountId = await accountCheck(mode, idOrNull(req.body.bank_account_id));
      const r = await run(
        'INSERT INTO liability_payments (liability_id, date, amount, mode, bank_account_id, notes, created_by) VALUES (?,?,?,?,?,?,?)',
        [id, date(req.body.date, 'Payment date'), amount, mode, accountId, str(req.body.notes), req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.delete(
    '/liability-payments/:id',
    wrap(async (req, res) => {
      const r = await run('DELETE FROM liability_payments WHERE id = ?', [idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Payment not found');
      res.json({ ok: true });
    })
  );
};
