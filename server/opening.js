/**
 * Opening balances: what the business held on the day the books start.
 *
 * The balance sheet only counts entries dated on or after the books start date. Everything that existed before
 * that day is entered here instead:
 *   cash          cash in hand
 *   receivable    customer bills outstanding (amount = bill total, settled = received so far)
 *   payable       supplier bills outstanding (amount = bill total, settled = paid so far)
 *   loan_given    loans given to others, outstanding (amount = outstanding at start, settled = repaid since)
 *   loan_taken    loans taken, outstanding (amount = outstanding at start, settled = repaid since)
 * Bank account opening balances are entered on the bank accounts (Settings) and count from the same date.
 */
const { run, get, all } = require('./db');

module.exports = function attachOpening(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf } = h;
  const KINDS = ['cash', 'receivable', 'payable', 'loan_given', 'loan_taken'];

  const startDate = async () => (await get("SELECT value FROM settings WHERE key = 'books_start'"))?.value || null;

  function fields(body) {
    const kind = oneOf(body.kind, KINDS, 'kind');
    const amount = money(body.amount, 'Amount');
    const settled = body.settled === '' || body.settled == null ? 0 : money(body.settled, 'Settled amount', { allowZero: true });
    if (settled > amount) throw bad('Settled amount cannot be more than the amount');
    const name = str(body.name);
    if (!name) throw bad(kind === 'cash' ? 'Name the cash (for example "Cash in hand – office")' : 'Name is required');
    return {
      kind,
      name,
      party_id: idOrNull(body.party_id),
      amount,
      settled: kind === 'cash' ? 0 : settled,
      notes: str(body.notes),
    };
  }

  router.get(
    '/opening',
    wrap(async (req, res) => {
      const items = await all(
        `SELECT o.*, p.name AS party_name FROM opening_balances o LEFT JOIN parties p ON p.id = o.party_id ORDER BY o.kind, o.name COLLATE NOCASE`
      );
      const banks = await all('SELECT id, name, bank_name, account_number, owner, opening_balance FROM bank_accounts WHERE active = 1 ORDER BY owner, name COLLATE NOCASE');
      const outstanding = (k) => items.filter((i) => i.kind === k).reduce((s, i) => s + (i.kind === 'cash' ? i.amount : i.amount - i.settled), 0);
      const bankTotal = banks.reduce((s, b) => s + (b.opening_balance || 0), 0);
      const assets = outstanding('cash') + bankTotal + outstanding('receivable') + outstanding('loan_given');
      const liabilities = outstanding('payable') + outstanding('loan_taken');
      res.json({
        books_start: await startDate(),
        items,
        banks: banks.map(({ account_number, ...b }) => ({ ...b, account_masked: account_number ? `•••• ${String(account_number).slice(-4)}` : '' })),
        totals: {
          cash: round(outstanding('cash')),
          banks: round(bankTotal),
          receivable: round(outstanding('receivable')),
          loan_given: round(outstanding('loan_given')),
          payable: round(outstanding('payable')),
          loan_taken: round(outstanding('loan_taken')),
          assets: round(assets),
          liabilities: round(liabilities),
          net: round(assets - liabilities),
        },
      });
    })
  );

  router.put(
    '/opening/start',
    wrap(async (req, res) => {
      const d = date(req.body.date, 'Books start date');
      await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['books_start', d]);
      res.json({ ok: true, books_start: d });
    })
  );

  router.post(
    '/opening',
    wrap(async (req, res) => {
      if (!(await startDate())) throw bad('Set the books start date first (the day these balances were taken)');
      const f = fields(req.body || {});
      if (f.party_id && !(await get('SELECT id FROM parties WHERE id = ?', [f.party_id]))) throw bad('Selected party no longer exists');
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO opening_balances (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/opening/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (!(await get('SELECT id FROM opening_balances WHERE id = ?', [id]))) throw new HttpError(404, 'Opening balance not found');
      const f = fields(req.body || {});
      const cols = Object.keys(f);
      await run(`UPDATE opening_balances SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/opening/:id',
    wrap(async (req, res) => {
      const r = await run('DELETE FROM opening_balances WHERE id = ?', [idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Opening balance not found');
      res.json({ ok: true });
    })
  );
};

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
