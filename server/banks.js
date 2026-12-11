/**
 * Bank accounts. Each account is either a WayOne master (company) account or belongs to one project.
 *
 * Balance = opening balance
 *   + money in from entries − money out from entries (entries that name the account)
 *   + transfers in − transfers out (moves between accounts, e.g. WayOne funding a project account)
 *
 * Transfers are kept apart from income and expense, so they never change company profit.
 */
const { run, get, all } = require('./db');

module.exports = function attachBanks(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, projectScope } = h;
  const ACCOUNT_TYPES = ['current', 'savings', 'cc', 'od'];
  const OWNERS = ['company', 'project'];

  // only the last 4 digits are shown in lists
  const masked = (no) => (no ? `•••• ${String(no).replace(/\s+/g, '').slice(-4)}` : '');
  const cents = (n) => Math.round(n * 100) / 100;

  // every money movement that names the account (entries, transfers, capital, loans, shareholders, liabilities, assets)
  const BALANCE = `ba.opening_balance
     + COALESCE((SELECT SUM(l.in_amt - l.out_amt) FROM money_ledger l WHERE l.account_id = ba.id), 0)`;

  async function fields(body) {
    const name = str(body.name);
    if (!name) throw bad('Account name is required (for example "Main current account")');
    const ifsc = str(body.ifsc);
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.toUpperCase())) throw bad('IFSC must look like SBIN0001234 (4 letters, 0, then 6 characters)');
    const accountNo = str(body.account_number);
    if (accountNo && !/^[0-9 ]{6,24}$/.test(accountNo)) throw bad('Account number should contain only digits (6 to 24)');
    const owner = oneOf(body.owner, OWNERS, 'account owner', 'company');
    let projectId = null;
    if (owner === 'project') {
      projectId = idOrNull(body.project_id);
      if (!projectId || !(await get('SELECT id FROM projects WHERE id = ?', [projectId]))) throw bad('Choose the project this account belongs to');
    }
    return {
      name,
      owner,
      project_id: projectId,
      bank_name: str(body.bank_name),
      account_number: accountNo ? accountNo.replace(/\s+/g, '') : null,
      ifsc: ifsc ? ifsc.toUpperCase() : null,
      branch: str(body.branch),
      account_type: oneOf(body.account_type, ACCOUNT_TYPES, 'account type', 'current'),
      opening_balance: body.opening_balance === '' || body.opening_balance == null ? 0 : money(body.opening_balance, 'Opening balance', { allowZero: true }),
      opening_date: date(body.opening_date, 'Opening date', false),
      active: body.active === false || body.active === 0 ? 0 : 1,
      notes: str(body.notes),
    };
  }

  // project-scoped users only see accounts of their own projects
  const visibleSql = (scope) => (scope ? `WHERE ba.owner = 'project' AND ba.project_id IN (${scope.map(() => '?').join(',') || 'NULL'})` : '');

  // light list for entry forms and project pages: masked numbers; full numbers only for people who manage accounts
  router.get(
    '/bank-accounts/picker',
    wrap(async (req, res) => {
      const scope = projectScope(req.user);
      const rows = await all(
        `SELECT ba.id, ba.name, ba.bank_name, ba.owner, ba.project_id, ba.account_type, ba.account_number, ba.active, p.name AS project_name,
           ${BALANCE} AS balance
         FROM bank_accounts ba LEFT JOIN projects p ON p.id = ba.project_id
         ${visibleSql(scope)}
         ORDER BY ba.owner, ba.name COLLATE NOCASE`,
        scope || []
      );
      const full = req.user.role === 'admin' || (req.user.perms || []).includes('settings');
      res.json({
        items: rows.map(({ account_number, ...r }) => ({
          ...r,
          account_masked: masked(account_number),
          ...(full ? { account_number: account_number || '' } : {}),
          balance: cents(r.balance),
        })),
      });
    })
  );

  // statement of one account: opening, every movement in the period with running balance, closing
  router.get(
    '/bank-accounts/:id/statement',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const acc = id ? await get('SELECT * FROM bank_accounts WHERE id = ?', [id]) : null;
      if (!acc) throw new HttpError(404, 'Bank account not found');
      const scope = projectScope(req.user);
      if (scope && (acc.owner !== 'project' || !scope.includes(acc.project_id))) throw new HttpError(403, 'You do not have access to this account');
      const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '0000-01-01';
      const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : '9999-12-31';
      const before = await get('SELECT COALESCE(SUM(in_amt - out_amt), 0) AS v FROM money_ledger WHERE account_id = ? AND date < ?', [id, from]);
      const rows = await all(
        `SELECT l.*, pa.name AS party_name FROM money_ledger l
         LEFT JOIN transactions t ON l.src = 'transaction' AND t.id = l.ref_id
         LEFT JOIN parties pa ON pa.id = t.party_id
         WHERE l.account_id = ? AND l.date >= ? AND l.date <= ? ORDER BY l.date, l.src, l.ref_id`,
        [id, from, to]
      );
      const opening = acc.opening_balance + before.v;
      let bal = opening;
      let totalIn = 0;
      let totalOut = 0;
      const items = rows.map((r, i) => {
        bal += r.in_amt - r.out_amt;
        totalIn += r.in_amt;
        totalOut += r.out_amt;
        return { ...r, key: `${r.src}-${r.ref_id}-${i}`, balance: cents(bal) };
      });
      res.json({
        account: { id: acc.id, name: acc.name, bank_name: acc.bank_name, account_masked: masked(acc.account_number), owner: acc.owner, project_name: null },
        from,
        to,
        opening: cents(opening),
        total_in: cents(totalIn),
        total_out: cents(totalOut),
        closing: cents(bal),
        items,
      });
    })
  );

  // money movements in bank modes that were not tied to an account (fix these so bank balances are complete)
  router.get(
    '/bank-accounts/unlinked',
    wrap(async (req, res) => {
      const where = "account_id IS NULL AND mode IN ('bank','upi','cheque','card') AND src <> 'transfer'";
      const count = await get(`SELECT COUNT(*) AS c FROM money_ledger WHERE ${where}`);
      const items = await all(`SELECT src, ref_id, date, mode, in_amt, out_amt, description FROM money_ledger WHERE ${where} ORDER BY date DESC LIMIT 300`);
      res.json({ count: count.c, items });
    })
  );

  router.get(
    '/bank-accounts',
    wrap(async (req, res) => {
      const scope = projectScope(req.user);
      const rows = await all(
        `SELECT ba.*, p.name AS project_name, ${BALANCE} AS balance
         FROM bank_accounts ba LEFT JOIN projects p ON p.id = ba.project_id
         ${visibleSql(scope)}
         ORDER BY ba.active DESC, ba.owner, ba.name COLLATE NOCASE`,
        scope || []
      );
      res.json({
        items: rows.map((r) => ({ ...r, balance: cents(r.balance), account_masked: masked(r.account_number), account_number: r.account_number || '' })),
      });
    })
  );

  router.post(
    '/bank-accounts',
    wrap(async (req, res) => {
      const scope = projectScope(req.user);
      const f = await fields(req.body || {});
      if (scope && (f.owner !== 'project' || !scope.includes(f.project_id))) throw new HttpError(403, 'You can only add accounts for your own projects');
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO bank_accounts (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/bank-accounts/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (!(await get('SELECT id FROM bank_accounts WHERE id = ?', [id]))) throw new HttpError(404, 'Bank account not found');
      const f = await fields(req.body || {});
      const cols = Object.keys(f);
      await run(`UPDATE bank_accounts SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/bank-accounts/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const used = await get(
        `SELECT (SELECT COUNT(*) FROM transactions WHERE bank_account_id = ?) + (SELECT COUNT(*) FROM account_transfers WHERE from_account_id = ? OR to_account_id = ?) AS c`,
        [id, id, id]
      );
      if (used && used.c) throw bad('This account already has entries or transfers, so it cannot be deleted. Switch it off (Active) instead');
      const r = await run('DELETE FROM bank_accounts WHERE id = ?', [id]);
      if (!r.changes) throw new HttpError(404, 'Bank account not found');
      res.json({ ok: true });
    })
  );

  /* ------------------------------ transfers ------------------------------ */

  const TRANSFER_SELECT = `
    SELECT x.*, fa.name AS from_name, ta.name AS to_name, p.name AS project_name, u.name AS created_by_name
    FROM account_transfers x
    JOIN bank_accounts fa ON fa.id = x.from_account_id
    JOIN bank_accounts ta ON ta.id = x.to_account_id
    LEFT JOIN projects p ON p.id = x.project_id
    LEFT JOIN users u ON u.id = x.created_by`;

  router.get(
    '/account-transfers',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      const acc = idOrNull(req.query.account_id);
      const pid = idOrNull(req.query.project_id);
      if (acc) {
        where.push('(x.from_account_id = ? OR x.to_account_id = ?)');
        params.push(acc, acc);
      }
      if (pid) {
        where.push('x.project_id = ?');
        params.push(pid);
      }
      const items = await all(`${TRANSFER_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY x.date DESC, x.id DESC LIMIT 100`, params);
      res.json({ items });
    })
  );

  router.post(
    '/account-transfers',
    wrap(async (req, res) => {
      const body = req.body || {};
      const amount = money(body.amount, 'Amount');
      const day = date(body.date, 'Date');
      const fromId = idOrNull(body.from_account_id);
      const toId = idOrNull(body.to_account_id);
      if (!fromId || !toId) throw bad('Choose both the account the money leaves and the account it goes to');
      if (fromId === toId) throw bad('The two accounts must be different');
      const projectId = idOrNull(body.project_id);
      if (projectId && !(await get('SELECT id FROM projects WHERE id = ?', [projectId]))) throw bad('Selected project no longer exists');

      const accounts = await all('SELECT id, owner, project_id, active FROM bank_accounts WHERE id IN (?, ?)', [fromId, toId]);
      const from = accounts.find((a) => a.id === fromId);
      const to = accounts.find((a) => a.id === toId);
      if (!from || !to) throw bad('Selected account no longer exists');
      if (!from.active || !to.active) throw bad('One of the accounts is switched off');
      // a project account can only move money for its own project
      for (const a of [from, to]) {
        if (a.owner === 'project' && a.project_id !== projectId) throw bad('Set the project to the one this project account belongs to');
      }
      const scope = projectScope(req.user);
      if (scope && (!projectId || !scope.includes(projectId) || from.owner === 'company' || to.owner === 'company')) {
        throw new HttpError(403, 'Project users can only move money between accounts of their own project');
      }

      const r = await run(
        'INSERT INTO account_transfers (date, amount, from_account_id, to_account_id, project_id, description, created_by) VALUES (?,?,?,?,?,?,?)',
        [day, amount, fromId, toId, projectId, str(body.description), req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.delete(
    '/account-transfers/:id',
    wrap(async (req, res) => {
      const r = await run('DELETE FROM account_transfers WHERE id = ?', [idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Transfer not found');
      res.json({ ok: true });
    })
  );
};
