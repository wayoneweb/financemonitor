/**
 * Accounting: fixed-assets register, owner's capital/drawings, Profit & Loss
 * (direct vs indirect expenses) and a bank-ready Balance Sheet.
 */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');

module.exports = function attachAccounts(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, IN_COMPANY } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const checkAccount = require('./bankcheck')(h);

  const ASSET_CATS = ['Equipment', 'Vehicle', 'Computer', 'Furniture', 'Building', 'Tools', 'Machinery', 'Other'];

  /** Net book value of an asset as of a date (straight-line depreciation). */
  function nbv(a, asOf) {
    if (a.status !== 'in_use') return 0;
    let dep = a.opening_depreciation || 0;
    if (a.depreciation_rate > 0 && a.purchase_date) {
      const years = Math.max(0, (Date.parse(`${asOf}T00:00:00`) - Date.parse(`${a.purchase_date}T00:00:00`)) / (365.25 * 86400000));
      dep += a.cost * (a.depreciation_rate / 100) * years;
    }
    return Math.max(0, round2(a.cost - dep));
  }

  /* ============================== assets ============================== */

  router.get(
    '/assets',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (req.query.scope === 'company' || req.query.scope === 'project') (where.push('a.scope = ?'), params.push(req.query.scope));
      if (idOrNull(req.query.project_id)) (where.push('a.project_id = ?'), params.push(idOrNull(req.query.project_id)));
      if (req.query.status) (where.push('a.status = ?'), params.push(req.query.status));
      const q = str(req.query.q);
      if (q) (where.push('(a.name LIKE ? OR a.category LIKE ? OR a.serial_no LIKE ?)'), params.push(`%${q}%`, `%${q}%`, `%${q}%`));
      const rows = await all(`SELECT a.*, pr.name AS project_name FROM assets a LEFT JOIN projects pr ON pr.id = a.project_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.purchase_date DESC, a.id DESC`, params);
      const today = todayStr();
      const items = rows.map((a) => ({ ...a, book_value: nbv(a, today) }));
      const live = items.filter((a) => a.status === 'in_use');
      res.json({
        items,
        summary: {
          count: live.length,
          cost: round2(live.reduce((s, a) => s + a.cost, 0)),
          book_value: round2(live.reduce((s, a) => s + a.book_value, 0)),
          company: round2(live.filter((a) => a.scope === 'company').reduce((s, a) => s + a.book_value, 0)),
          project: round2(live.filter((a) => a.scope === 'project').reduce((s, a) => s + a.book_value, 0)),
        },
        categories: ASSET_CATS,
      });
    })
  );

  router.get(
    '/assets/:id',
    wrap(async (req, res) => {
      const a = await get('SELECT a.*, pr.name AS project_name FROM assets a LEFT JOIN projects pr ON pr.id = a.project_id WHERE a.id = ?', [idOrNull(req.params.id)]);
      if (!a) throw new HttpError(404, 'Asset not found');
      res.json({ ...a, book_value: nbv(a, todayStr()) });
    })
  );

  async function assetFields(body) {
    const name = str(body.name);
    if (!name) throw bad('Asset name is required');
    const scope = oneOf(body.scope, ['company', 'project'], 'scope', 'company');
    return {
      name,
      category: str(body.category),
      scope,
      project_id: scope === 'project' ? idOrNull(body.project_id) : null,
      purchase_date: date(body.purchase_date, 'Purchase date', false),
      cost: body.cost === '' || body.cost == null ? 0 : money(body.cost, 'Cost', { allowZero: true }),
      depreciation_rate: Math.min(100, Math.max(0, num(body.depreciation_rate))),
      opening_depreciation: num(body.opening_depreciation),
      funding: str(body.funding),
      // bought from cash or bank: the account it was paid from (asset purchases reduce that account)
      bank_account_id: await checkAccount({
        mode: str(body.funding),
        accountId: body.bank_account_id,
        projectId: scope === 'project' ? idOrNull(body.project_id) : null,
        direction: 'out',
      }),
      supplier: str(body.supplier),
      serial_no: str(body.serial_no),
      notes: str(body.notes),
      status: oneOf(body.status, ['in_use', 'sold', 'scrapped'], 'status', 'in_use'),
      disposed_date: date(body.disposed_date, 'Disposed date', false),
      disposed_amount: num(body.disposed_amount),
    };
  }

  router.post(
    '/assets',
    wrap(async (req, res) => {
      const f = await assetFields(req.body);
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO assets (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/assets/:id',
    wrap(async (req, res) => {
      const f = await assetFields(req.body);
      const cols = Object.keys(f);
      const r = await run(`UPDATE assets SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Asset not found');
      res.json({ ok: true });
    })
  );

  router.delete(
    '/assets/:id',
    requireAdmin,
    wrap(async (req, res) => {
      await run('DELETE FROM assets WHERE id = ?', [idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );

  /* ============================== capital ============================== */

  router.get(
    '/capital',
    wrap(async (req, res) => {
      const rows = await all(
        'SELECT c.*, u.name AS created_by_name, ba.name AS bank_account_name FROM capital_entries c LEFT JOIN users u ON u.id = c.created_by LEFT JOIN bank_accounts ba ON ba.id = c.bank_account_id ORDER BY c.date DESC, c.id DESC'
      );
      const introduced = round2(rows.filter((r) => r.type === 'introduced').reduce((s, r) => s + r.amount, 0));
      const drawings = round2(rows.filter((r) => r.type === 'drawings').reduce((s, r) => s + r.amount, 0));
      res.json({ items: rows, totals: { introduced, drawings, net: round2(introduced - drawings) } });
    })
  );

  router.post(
    '/capital',
    wrap(async (req, res) => {
      const type = oneOf(req.body.type, ['introduced', 'drawings'], 'type');
      const mode = oneOf(req.body.mode, ['cash', 'bank', 'upi', 'cheque', 'card', 'other'], 'mode', 'bank');
      // bank / UPI / cheque / card must name the WayOne account the money went through
      let accountId = null;
      if (['bank', 'upi', 'cheque', 'card'].includes(mode)) {
        accountId = idOrNull(req.body.bank_account_id);
        if (!accountId) throw bad('Choose the WayOne bank account this went through');
        const acc = await get('SELECT owner, active FROM bank_accounts WHERE id = ?', [accountId]);
        if (!acc) throw bad('Selected bank account no longer exists');
        if (acc.owner !== 'company') throw bad('Owner capital goes through a WayOne master account, not a project account');
        if (!acc.active) throw bad('That bank account is switched off');
      }
      const r = await run('INSERT INTO capital_entries (date, type, amount, mode, bank_account_id, note, created_by) VALUES (?,?,?,?,?,?,?)', [
        date(req.body.date, 'Date'),
        type,
        money(req.body.amount, 'Amount'),
        mode,
        accountId,
        str(req.body.note),
        req.user.id,
      ]);
      res.status(201).json({ id: r.id });
    })
  );

  router.delete(
    '/capital/:id',
    requireAdmin,
    wrap(async (req, res) => {
      await run('DELETE FROM capital_entries WHERE id = ?', [idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );

  /* ============================ profit & loss ============================ */

  function periodClause(q, params) {
    const parts = [IN_COMPANY('t.')];
    if (DATE_RE.test(q.from || '')) (parts.push('t.date >= ?'), params.push(q.from));
    if (DATE_RE.test(q.to || '')) (parts.push('t.date <= ?'), params.push(q.to));
    return parts.join(' AND ');
  }

  /* shared by the profit & loss and the balance sheet, so both show the same charges */
  const isDate = (v) => DATE_RE.test(v || '');
  const ACCRUAL_LABEL = { tax: 'Statutory dues (accrued)', other: 'Other expenses (accrued)' };

  /** Accrued liabilities (cash_in = 0) are expenses in the period they arise */
  async function accruedExpenses(from, to) {
    const rows = await all(
      "SELECT category, SUM(amount) AS total FROM liabilities WHERE cash_in = 0 AND category IN ('tax','other') AND incurred_on >= ? AND incurred_on <= ? GROUP BY category",
      [from, to]
    );
    return rows.map((r) => ({ name: ACCRUAL_LABEL[r.category], total: round2(r.total) }));
  }

  /** Straight-line depreciation charged between two dates, for assets in use */
  async function depreciationBetween(from, to) {
    const assets = await all("SELECT * FROM assets WHERE status = 'in_use' AND (purchase_date IS NULL OR purchase_date <= ?)", [to]);
    let total = 0;
    for (const a of assets) {
      const boughtInPeriod = a.purchase_date && a.purchase_date >= from;
      const base = boughtInPeriod ? Math.max(0, a.cost - (a.opening_depreciation || 0)) : nbv(a, from);
      total += Math.max(0, base - nbv(a, to));
    }
    return round2(total);
  }

  router.get(
    '/reports/profit-loss',
    wrap(async (req, res) => {
      const params = [];
      const where = periodClause(req.query, params);
      const rows = await all(
        `SELECT t.type, COALESCE(c.name, 'Uncategorised') AS name, COALESCE(c.exp_group, 'indirect') AS grp, SUM(t.amount) AS total
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${where} GROUP BY t.type, c.name ORDER BY total DESC`,
        params
      );
      const income = rows.filter((r) => r.type === 'income');
      const direct = rows.filter((r) => r.type === 'expense' && r.grp === 'direct');
      // indirect expenses: expense entries, plus accrued dues and depreciation for the same period
      const pFrom = isDate(req.query.from) ? req.query.from : '0000-01-01';
      const pTo = isDate(req.query.to) ? req.query.to : '9999-12-31';
      const dep = await depreciationBetween(pFrom, pTo);
      const indirect = [
        ...rows.filter((r) => r.type === 'expense' && r.grp === 'indirect'),
        ...(await accruedExpenses(pFrom, pTo)),
        ...(dep > 0 ? [{ name: 'Depreciation on fixed assets', total: dep }] : []),
      ];
      const sum = (a) => round2(a.reduce((s, r) => s + r.total, 0));
      const revenue = sum(income);
      const directTotal = sum(direct);
      const indirectTotal = sum(indirect);
      res.json({
        from: req.query.from || null,
        to: req.query.to || null,
        income,
        direct,
        indirect,
        revenue,
        direct_total: directTotal,
        indirect_total: indirectTotal,
        gross_profit: round2(revenue - directTotal),
        net_profit: round2(revenue - directTotal - indirectTotal),
      });
    })
  );

  /* ============================ balance sheet ============================ */

  const MODE_LABEL = { cash: 'Cash in hand', bank: 'Bank account', upi: 'UPI / wallet', cheque: 'Cheques', card: 'Card', other: 'Other' };

  router.get(
    '/reports/balance-sheet',
    wrap(async (req, res) => {
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : todayStr();

      // --- books start: entries dated before it are represented by the opening balances (Accounts > Opening balances) ---
      const startRow = await get("SELECT value FROM settings WHERE key = 'books_start'");
      const from = startRow && DATE_RE.test(startRow.value) ? startRow.value : '0000-01-01';
      const ob = {};
      for (const r of await all("SELECT kind, COALESCE(SUM(CASE WHEN kind = 'cash' THEN amount ELSE amount - settled END),0) AS v FROM opening_balances GROUP BY kind")) ob[r.kind] = r.v;
      // opening bank balances: each bank account's opening balance counts as bank money on the books start date
      // opening bank balances of the accounts inside the company (WayOne's accounts and included projects' accounts)
      const openBanks = (await get("SELECT COALESCE(SUM(opening_balance),0) AS v FROM bank_accounts WHERE owner = 'company' OR project_id IN (SELECT id FROM projects WHERE include_in_company = 1)")).v;

      // --- cash & bank by payment mode, from the books start to the date: one ledger, company movements only ---
      const cash = {};
      const addMode = (m, v) => (cash[m] = round2((cash[m] || 0) + v));
      addMode('cash', ob.cash || 0);
      addMode('bank', openBanks);
      for (const r of await all('SELECT mode m, SUM(in_amt - out_amt) v FROM money_ledger WHERE in_co = 1 AND date >= ? AND date <= ? GROUP BY mode', [from, to]))
        addMode(r.m, r.v);
      // fixed assets bought from cash/bank are in the ledger (owner and loan funding are already in capital and loans)

      // --- receivables / payables / inventory / loans outstanding (as of date) ---
      const invBal = await get(
        `SELECT COALESCE(SUM(i.total),0) - COALESCE((SELECT SUM(amount) FROM transactions WHERE invoice_id IN (SELECT id FROM invoices WHERE status != 'cancelled' AND date >= ? AND date <= ?) AND type='income' AND date <= ?),0) AS bal
         FROM invoices i WHERE i.status != 'cancelled' AND i.date >= ? AND i.date <= ?`,
        [from, to, to, from, to]
      );
      const purBal = await get(
        `SELECT COALESCE(SUM(p.total),0) - COALESCE((SELECT SUM(amount) FROM transactions WHERE purchase_id IN (SELECT id FROM purchases WHERE status != 'cancelled' AND date >= ? AND date <= ?) AND type='expense' AND date <= ?),0) AS bal
         FROM purchases p WHERE p.status != 'cancelled' AND p.date >= ? AND p.date <= ?`,
        [from, to, to, from, to]
      );
      // opening bills still outstanding from before the books start (amount less what was settled since)
      const debtors = Math.max(0, round2(invBal.bal + (ob.receivable || 0)));
      const creditors = Math.max(0, round2(purBal.bal + (ob.payable || 0)));
      // money WayOne put into separate projects (their bills paid from WayOne accounts, transfers to their accounts), net of repayments
      const sepRecv = round2((await get('SELECT COALESCE(SUM(due_amt), 0) AS v FROM separate_dues WHERE date >= ? AND date <= ?', [from, to])).v);

      const invRows = await all('SELECT it.purchase_price pp, COALESCE((SELECT SUM(qty) FROM stock_movements m WHERE m.item_id = it.id AND m.date <= ?), 0) qty FROM items it WHERE it.track_stock = 1', [to]);
      const inventory = round2(invRows.reduce((s, r) => s + Math.max(0, r.qty) * r.pp, 0));

      const loanRows = await all(
        `SELECT l.direction, l.principal + l.interest_amount AS total, COALESCE((SELECT SUM(amount) FROM loan_payments WHERE loan_id = l.id AND date <= ?),0) AS paid
         FROM loans l WHERE l.date >= ? AND l.date <= ?`,
        [to, from, to]
      );
      let loansGiven = 0;
      let loansTaken = 0;
      for (const l of loanRows) {
        const out = Math.max(0, round2(l.total - l.paid));
        if (l.direction === 'given') loansGiven += out;
        else loansTaken += out;
      }
      // loans outstanding from before the books start
      loansGiven = round2(loansGiven + (ob.loan_given || 0));
      loansTaken = round2(loansTaken + (ob.loan_taken || 0));

      // --- fixed assets ---
      const assetRows = await all("SELECT * FROM assets WHERE status = 'in_use' AND (purchase_date IS NULL OR purchase_date <= ?)", [to]);
      const fixedByCat = {};
      let fixedTotal = 0;
      for (const a of assetRows) {
        const v = nbv(a, to);
        fixedByCat[a.category || 'Other'] = round2((fixedByCat[a.category || 'Other'] || 0) + v);
        fixedTotal += v;
      }
      fixedTotal = round2(fixedTotal);

      // --- split cash modes into asset (positive) / liability (negative) ---
      const cashAssets = [];
      const cashLiab = [];
      for (const [m, v] of Object.entries(cash)) {
        if (Math.abs(v) < 0.005) continue;
        if (v > 0) cashAssets.push({ name: MODE_LABEL[m] || m, amount: v });
        else cashLiab.push({ name: `${MODE_LABEL[m] || m} (overdrawn)`, amount: round2(-v) });
      }
      const cashTotal = round2(cashAssets.reduce((s, r) => s + r.amount, 0));

      // --- assemble ---
      const currentAssets = [
        ...cashAssets,
        ...(debtors > 0 ? [{ name: 'Accounts receivable (debtors)', amount: debtors }] : []),
        ...(Math.abs(sepRecv) > 0.004 ? [{ name: 'Due from separate projects', amount: sepRecv }] : []),
        ...(inventory > 0 ? [{ name: 'Inventory / stock', amount: inventory }] : []),
        ...(loansGiven > 0 ? [{ name: 'Loans & advances given', amount: loansGiven }] : []),
      ];
      const currentAssetsTotal = round2(currentAssets.reduce((s, r) => s + r.amount, 0));
      const fixedAssets = Object.entries(fixedByCat).map(([name, amount]) => ({ name, amount })).filter((r) => r.amount > 0);
      const totalAssets = round2(fixedTotal + currentAssetsTotal);

      // shareholder money still invested (fixed-return investors) is owed back to them
      const shp = await get("SELECT COALESCE(SUM(CASE type WHEN 'investment' THEN amount WHEN 'return' THEN -amount ELSE 0 END),0) v FROM shareholder_movements WHERE date >= ? AND date <= ?", [from, to]);
      const shareholderFunds = round2(shp.v);
      // liabilities register: outstanding amounts (amount less payments to date), grouped by category
      const LIAB_LABEL = { bank_od: 'Bank overdraft / cash credit', advance: 'Advances from customers', deposit: 'Security deposits held', tax: 'Statutory dues payable', other: 'Other liabilities' };
      const liabTotals = {};
      for (const r of await all('SELECT l.category, l.amount, COALESCE((SELECT SUM(amount) FROM liability_payments WHERE liability_id = l.id AND date <= ?),0) AS paid FROM liabilities l WHERE l.incurred_on <= ?', [to, to])) {
        liabTotals[r.category] = round2((liabTotals[r.category] || 0) + Math.max(0, r.amount - r.paid));
      }
      const liabRegister = Object.entries(liabTotals).filter(([, v]) => v > 0).map(([k, v]) => ({ name: LIAB_LABEL[k] || k, amount: v }));

      const liabilities = [
        ...cashLiab,
        ...liabRegister,
        ...(creditors > 0 ? [{ name: 'Accounts payable (creditors)', amount: creditors }] : []),
        ...(loansTaken > 0 ? [{ name: 'Loans payable', amount: loansTaken }] : []),
        ...(shareholderFunds > 0 ? [{ name: 'Shareholder funds (fixed-return)', amount: shareholderFunds }] : []),
      ];
      const totalLiabilities = round2(liabilities.reduce((s, r) => s + r.amount, 0));

      const cap = await get("SELECT COALESCE(SUM(CASE type WHEN 'introduced' THEN amount ELSE -amount END),0) v FROM capital_entries WHERE date >= ? AND date <= ?", [from, to]);
      const ownerCapital = round2(cap.v);
      const pl = await get(
        `SELECT COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE -amount END),0) v FROM transactions t WHERE ${IN_COMPANY('t.')} AND date >= ? AND date <= ?`,
        [from, to]
      );
      // profit in the period is reduced by depreciation and accrued dues (they are expenses even with no cash yet)
      const depWin = await depreciationBetween(from, to);
      const accWin = round2((await accruedExpenses(from, to)).reduce((s, r) => s + r.total, 0));
      const retained = round2(pl.v - depWin - accWin);
      // monthly payouts to shareholders are distributions of equity, never expenses in profit & loss
      const sd = await get("SELECT COALESCE(SUM(amount),0) v FROM shareholder_movements WHERE type = 'payout' AND date >= ? AND date <= ?", [from, to]);
      const distributions = round2(-sd.v);
      const openingEquity = round2(totalAssets - totalLiabilities - ownerCapital - retained - distributions);
      const totalEquity = round2(ownerCapital + retained + openingEquity + distributions);

      res.json({
        as_of: to,
        books_start: startRow ? startRow.value : null,
        assets: {
          fixed: fixedAssets,
          fixed_total: fixedTotal,
          current: currentAssets,
          current_total: currentAssetsTotal,
          total: totalAssets,
        },
        liabilities: { items: liabilities, total: totalLiabilities },
        equity: {
          owner_capital: ownerCapital,
          retained_earnings: retained,
          shareholder_distributions: distributions,
          opening_equity: openingEquity,
          total: totalEquity,
        },
        balances: round2(totalAssets - (totalLiabilities + totalEquity)) === 0,
        cash_total: cashTotal,
      });
    })
  );

  /* ========================= bank reconciliation ========================= */

  const MODES = ['cash', 'bank', 'upi', 'cheque', 'card', 'other'];

  router.get(
    '/reconcile',
    wrap(async (req, res) => {
      // reconcile one bank account (?account=id) or everything paid through one mode (?mode=bank)
      const accountId = idOrNull(req.query.account);
      const acc = accountId ? await get('SELECT id, name, opening_balance FROM bank_accounts WHERE id = ?', [accountId]) : null;
      const mode = MODES.includes(req.query.mode) ? req.query.mode : 'bank';
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : todayStr();
      const link = accountId ? 't.bank_account_id = ?' : 't.payment_mode = ?';
      const key = accountId || mode;
      const items = await all(
        `SELECT t.id, t.date, t.type, t.amount, t.cleared, t.description, t.reference,
           c.name AS category_name, pa.name AS party_name, inv.number AS invoice_number, pu.number AS purchase_number
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         LEFT JOIN parties pa ON pa.id = t.party_id
         LEFT JOIN invoices inv ON inv.id = t.invoice_id
         LEFT JOIN purchases pu ON pu.id = t.purchase_id
         WHERE ${link} AND t.date <= ? ORDER BY t.date, t.id`,
        [key, to]
      );
      // loans, capital, shareholders, liabilities, transfers and assets through this account are deliberate bank actions -> treated as cleared
      const linkL = accountId ? 'account_id = ?' : 'mode = ?';
      const auto0 = await get(`SELECT COALESCE(SUM(in_amt - out_amt), 0) AS v FROM money_ledger WHERE src <> 'transaction' AND date <= ? AND ${linkL}`, [to, key]);
      let auto = auto0.v + (acc ? acc.opening_balance || 0 : 0);
      auto = round2(auto);
      const net = (t) => (t.type === 'income' ? t.amount : -t.amount);
      const clearedTx = round2(items.filter((t) => t.cleared).reduce((s, t) => s + net(t), 0));
      res.json({
        mode,
        account: acc ? { id: acc.id, name: acc.name } : null,
        to,
        items,
        auto_cleared: auto,
        book_balance: round2(auto + items.reduce((s, t) => s + net(t), 0)),
        cleared_balance: round2(auto + clearedTx),
        uncleared_count: items.filter((t) => !t.cleared).length,
      });
    })
  );

  router.post(
    '/reconcile/toggle',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body.ids) ? req.body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : idOrNull(req.body.id) ? [idOrNull(req.body.id)] : [];
      if (!ids.length) throw bad('No transactions selected');
      const cleared = req.body.cleared ? 1 : 0;
      await run(`UPDATE transactions SET cleared = ?, cleared_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`, [cleared, cleared ? new Date().toISOString() : null, ...ids]);
      res.json({ ok: true, count: ids.length });
    })
  );

  /* ============================ cash flow ============================ */

  const SRC_LABEL = {
    transaction: 'Income & expenses (sales, bills, salaries, payments)',
    liability: 'Dues and advances received',
    liability_payment: 'Dues and advances paid or settled',
    asset: 'Fixed assets bought',
    capital: 'Owner capital and drawings',
    loan: 'Loans given and taken',
    loan_payment: 'Loan repayments',
    shareholder: 'Shareholder money in and out',
    transfer: 'Transfers to project accounts outside the company',
  };
  const CAT_LABEL = { operating: 'Operating activities', investing: 'Investing activities', financing: 'Financing activities' };

  // Direct-method cash flow. Cash position = opening balances (bank accounts + cash items) + every movement from books start.
  // Transfers between accounts are left out (they move cash between accounts and net to zero).
  router.get(
    '/reports/cash-flow',
    wrap(async (req, res) => {
      const start = (await get("SELECT value FROM settings WHERE key = 'books_start'"))?.value || null;
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : todayStr();
      let from = DATE_RE.test(req.query.from || '') ? req.query.from : start || '0000-01-01';
      if (start && from < start) from = start;
      const floor = start || '0000-01-01';
      const openingBank = (await get("SELECT COALESCE(SUM(opening_balance), 0) AS v FROM bank_accounts WHERE owner = 'company' OR project_id IN (SELECT id FROM projects WHERE include_in_company = 1)")).v;
      const openingCash = (await get("SELECT COALESCE(SUM(amount), 0) AS v FROM opening_balances WHERE kind = 'cash'")).v;
      const before = await get('SELECT COALESCE(SUM(in_amt - out_amt), 0) AS v FROM money_ledger WHERE in_co = 1 AND date >= ? AND date < ?', [floor, from]);
      const opening = round2(openingBank + openingCash + before.v);

      // transfers inside the company net to zero; a transfer to an account outside the company shows as an investing outflow
      const rows = await all(
        `SELECT CASE WHEN cat = 'transfer' THEN 'investing' ELSE cat END AS cat, CASE WHEN src = 'transfer' THEN 'transfer' ELSE src END AS src,
           COALESCE(SUM(in_amt), 0) AS inflow, COALESCE(SUM(out_amt), 0) AS outflow
         FROM money_ledger WHERE in_co = 1 AND date >= ? AND date <= ?
         GROUP BY 1, 2`,
        [from, to]
      );
      const sections = Object.keys(CAT_LABEL).map((cat) => {
        const lines = rows
          .filter((r) => r.cat === cat)
          .map((r) => ({ key: r.src, label: SRC_LABEL[r.src] || r.src, inflow: round2(r.inflow), outflow: round2(r.outflow), net: round2(r.inflow - r.outflow) }))
          .filter((l) => Math.abs(l.net) > 0.004 || l.inflow || l.outflow);
        const inflow = round2(lines.reduce((s, l) => s + l.inflow, 0));
        const outflow = round2(lines.reduce((s, l) => s + l.outflow, 0));
        return { key: cat, label: CAT_LABEL[cat], inflow, outflow, net: round2(inflow - outflow), lines };
      });
      const netChange = round2(sections.reduce((s, x) => s + x.net, 0));
      res.json({
        from,
        to,
        books_start: start,
        opening_cash: opening,
        sections,
        net_change: netChange,
        closing_cash: round2(opening + netChange),
      });
    })
  );
};
