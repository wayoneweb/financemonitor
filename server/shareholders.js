/** Shareholders with a fixed monthly return. Their money is kept apart from business profit and loss:
 *  investments and returns move cash and shareholder funds; monthly payouts are distributions (equity), not expenses. */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');

module.exports = function attachShareholders(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const checkAccount = require('./bankcheck')(h);
  const MODES = ['cash', 'bank', 'upi', 'cheque', 'card', 'other'];
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const curMonth = () => todayStr().slice(0, 7);

  function monthsBetween(from, to) {
    const out = [];
    let [y, m] = from.split('-').map(Number);
    const [ty, tm] = to.split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      out.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return out;
  }

  async function totals(id) {
    const t = await get(
      `SELECT COALESCE(SUM(CASE WHEN type='investment' THEN amount END),0) AS invested,
              COALESCE(SUM(CASE WHEN type='return' THEN amount END),0) AS returned,
              COALESCE(SUM(CASE WHEN type='payout' THEN amount END),0) AS paid
       FROM shareholder_movements WHERE shareholder_id = ?`,
      [id]
    );
    return { invested: round2(t.invested), returned: round2(t.returned), paid: round2(t.paid), principal: round2(t.invested - t.returned) };
  }

  async function withStatus(sh) {
    const t = await totals(sh.id);
    const pm = await get("SELECT COALESCE(SUM(amount),0) v FROM shareholder_movements WHERE shareholder_id = ? AND type='payout' AND period = ?", [sh.id, curMonth()]);
    const paidThisMonth = round2(pm.v);
    const expected = sh.status === 'active' ? round2(sh.monthly_payout) : 0;
    const dueThisMonth = Math.max(0, round2(expected - paidThisMonth));
    let state = 'none';
    if (expected > 0) state = dueThisMonth === 0 ? 'paid' : paidThisMonth > 0 ? 'partial' : 'due';
    if (sh.status !== 'active') state = 'closed';
    const day = String(sh.payout_day || 1).padStart(2, '0');
    return { ...sh, ...t, paid_to_date: t.paid, paid_this_month: paidThisMonth, due_this_month: dueThisMonth, state, due_date: `${curMonth()}-${day}` };
  }

  function readFields(b, cur = {}) {
    const name = str(b.name);
    if (!name) throw bad('Shareholder name is required');
    const payout = b.monthly_payout === '' || b.monthly_payout == null ? 0 : money(b.monthly_payout, 'Monthly payout', { allowZero: true });
    const day = b.payout_day === '' || b.payout_day == null ? cur.payout_day || 1 : parseInt(b.payout_day, 10);
    if (!Number.isFinite(day) || day < 1 || day > 28) throw bad('Payout day must be between 1 and 28');
    return {
      name,
      phone: str(b.phone),
      email: str(b.email),
      address: str(b.address),
      monthly_payout: payout,
      payout_day: day,
      note: str(b.note),
    };
  }

  router.get(
    '/shareholders',
    wrap(async (req, res) => {
      const rows = await all('SELECT * FROM shareholders ORDER BY status, name COLLATE NOCASE');
      const items = [];
      for (const r of rows) items.push(await withStatus(r));
      const active = items.filter((s) => s.status === 'active');
      res.json({
        items,
        summary: {
          count: active.length,
          principal: round2(items.reduce((s, x) => s + x.principal, 0)),
          monthly_commitment: round2(active.reduce((s, x) => s + x.monthly_payout, 0)),
          due_this_month: round2(active.reduce((s, x) => s + x.due_this_month, 0)),
          paid_this_month: round2(active.reduce((s, x) => s + x.paid_this_month, 0)),
          month: curMonth(),
        },
      });
    })
  );

  router.post(
    '/shareholders',
    wrap(async (req, res) => {
      const b = req.body || {};
      const f = readFields(b);
      const invested = b.invested_amount === '' || b.invested_amount == null ? 0 : money(b.invested_amount, 'Amount invested', { allowZero: true });
      const when = date(b.invested_on, 'Date invested', false) || todayStr();
      const mode = oneOf(b.mode, MODES, 'payment mode', 'bank');
      const cols = Object.keys(f);
      const r = await run(
        `INSERT INTO shareholders (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`,
        [...Object.values(f), req.user.id]
      );
      if (invested > 0) {
        const accountId = await checkAccount({ mode, accountId: b.bank_account_id, direction: 'in' });
        await run(
          "INSERT INTO shareholder_movements (shareholder_id, type, amount, date, mode, bank_account_id, note, created_by) VALUES (?, 'investment', ?, ?, ?, ?, ?, ?)",
          [r.id, invested, when, mode, accountId, 'Money received', req.user.id]
        );
      }
      res.status(201).json({ id: r.id });
    })
  );

  router.get(
    '/shareholders/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const sh = id ? await get('SELECT * FROM shareholders WHERE id = ?', [id]) : null;
      if (!sh) throw new HttpError(404, 'Shareholder not found');
      const summary = await withStatus(sh);

      // monthly schedule from the month of investment to this month
      const first = await get('SELECT MIN(date) AS d FROM shareholder_movements WHERE shareholder_id = ?', [id]);
      const start = first && first.d ? first.d.slice(0, 7) : curMonth();
      const paidBy = {};
      for (const r of await all("SELECT period, SUM(amount) v FROM shareholder_movements WHERE shareholder_id = ? AND type='payout' GROUP BY period", [id]))
        paidBy[r.period] = round2(r.v);
      const cur = curMonth();
      const schedule = monthsBetween(start, cur)
        .slice(-60)
        .map((m) => {
          const paid = paidBy[m] || 0;
          const expected = sh.status === 'active' || m < cur ? round2(sh.monthly_payout) : 0; // closed: no new payouts
          let state = 'upcoming';
          if (m > cur) state = 'upcoming';
          else if (expected === 0) state = paid > 0 ? 'paid' : 'closed';
          else if (paid >= expected) state = 'paid';
          else if (m === cur) state = paid > 0 ? 'partial' : 'due';
          else state = paid > 0 ? 'partial' : 'overdue';
          return { month: m, expected, paid, balance: Math.max(0, round2(expected - paid)), state };
        })
        .reverse();

      const movements = await all(
        'SELECT m.*, u.name AS created_by_name FROM shareholder_movements m LEFT JOIN users u ON u.id = m.created_by WHERE m.shareholder_id = ? ORDER BY m.date DESC, m.id DESC',
        [id]
      );
      res.json({ ...summary, schedule, movements });
    })
  );

  router.put(
    '/shareholders/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id ? await get('SELECT * FROM shareholders WHERE id = ?', [id]) : null;
      if (!cur) throw new HttpError(404, 'Shareholder not found');
      const b = req.body || {};
      const f = readFields(b, cur);
      const status = b.status === undefined ? cur.status : oneOf(b.status, ['active', 'closed'], 'status');
      await run(
        'UPDATE shareholders SET name=?, phone=?, email=?, address=?, monthly_payout=?, payout_day=?, note=?, status=? WHERE id = ?',
        [f.name, f.phone, f.email, f.address, f.monthly_payout, f.payout_day, f.note, status, id]
      );
      res.json({ ok: true });
    })
  );

  router.post(
    '/shareholders/:id/movements',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const sh = id ? await get('SELECT * FROM shareholders WHERE id = ?', [id]) : null;
      if (!sh) throw new HttpError(404, 'Shareholder not found');
      const b = req.body || {};
      const type = oneOf(b.type, ['investment', 'payout', 'return'], 'entry type');
      const amount = money(b.amount, 'Amount');
      const when = date(b.date, 'Date', false) || todayStr();
      const mode = oneOf(b.mode, MODES, 'payment mode', 'bank');
      let period = null;
      if (type === 'payout') {
        const p = str(b.period);
        period = p && /^\d{4}-\d{2}$/.test(p) ? p : when.slice(0, 7);
      }
      if (type === 'return') {
        const t = await totals(id);
        if (amount > t.principal) throw bad(`Return is more than the amount still invested (${t.principal})`);
      }
      // investments come into the account; payouts and returns go out of it
      const accountId = await checkAccount({ mode, accountId: b.bank_account_id, direction: type === 'investment' ? 'in' : 'out' });
      const r = await run(
        'INSERT INTO shareholder_movements (shareholder_id, type, amount, date, period, mode, bank_account_id, note, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        [id, type, amount, when, period, mode, accountId, str(b.note), req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.delete(
    '/shareholders/:id/movements/:mid',
    requireAdmin,
    wrap(async (req, res) => {
      await run('DELETE FROM shareholder_movements WHERE id = ? AND shareholder_id = ?', [idOrNull(req.params.mid), idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/shareholders/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const n = await get('SELECT COUNT(*) AS c FROM shareholder_movements WHERE shareholder_id = ?', [id]);
      if (n.c > 0) throw bad('This shareholder has payments recorded. Mark them closed instead.');
      await run('DELETE FROM shareholders WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );
};
