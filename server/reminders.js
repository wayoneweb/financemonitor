/** Reminders (electricity, salary, EMI, loan interest, profit sharing, renewals) and document expiry alerts. */
const { run, get, all } = require('./db');

module.exports = function attachReminders(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const CATEGORIES = ['electricity', 'salary', 'emi', 'loan_interest', 'profit_share', 'rent', 'tax', 'renewal', 'other'];
  const REPEATS = ['none', 'monthly', 'yearly'];
  const DOC_PERM = { transaction: 'entries', purchase: 'purchases', staff: 'staff', invoice: 'invoices', job_card: 'jobcards', asset: 'assets' };
  const DOC_LABEL = { transaction: 'Entry', purchase: 'Purchase bill', staff: 'Staff', invoice: 'Invoice', job_card: 'Job card', asset: 'Asset' };
  const DAY = 86400000;

  const iso = (d) => d.toISOString().slice(0, 10);
  const parse = (s) => Date.parse(`${s}T00:00:00Z`);
  const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY); // to - from, in whole days
  // add months keeping the original day (anchor), clamped to the month length: 31 Jan -> 28 Feb -> 31 Mar
  const addMonths = (s, n, anchor) => {
    const [y, m] = s.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(anchor, last));
    return iso(first);
  };
  const nextDue = (s, repeat, anchor) => addMonths(s, repeat === 'yearly' ? 12 : 1, anchor);
  const canUse = (req, perm) => req.user.role === 'admin' || (req.user.perms || []).includes(perm);

  function shape(r, today) {
    const days_left = daysBetween(today, r.due_date);
    return {
      ...r,
      days_left,
      state: r.status === 'done' ? 'done' : days_left < 0 ? 'overdue' : days_left <= r.notify_days ? 'due_soon' : 'scheduled',
    };
  }

  function readFields(b, existing = {}) {
    const title = str(b.title);
    if (!title) throw bad('Give the reminder a title');
    return {
      title,
      category: oneOf(b.category, CATEGORIES, 'category', existing.category || 'other'),
      amount: b.amount === '' || b.amount == null ? null : money(b.amount, 'Amount', { allowZero: true }),
      due_date: date(b.due_date, 'Due date'),
      repeat: oneOf(b.repeat, REPEATS, 'repeat option', existing.repeat || 'none'),
      notify_days: (() => {
        const n = b.notify_days === '' || b.notify_days == null ? 3 : parseInt(b.notify_days, 10);
        if (!Number.isFinite(n) || n < 0 || n > 60) throw bad('Remind me how many days before? (0–60)');
        return n;
      })(),
      notes: str(b.notes),
    };
  }

  router.get(
    '/reminders',
    wrap(async (req, res) => {
      const today = todayStr();
      const status = req.query.status === 'done' ? 'done' : 'active';
      const rows = await all('SELECT * FROM reminders WHERE status = ? ORDER BY due_date ASC, id ASC', [status]);
      res.json({ items: rows.map((r) => shape(r, today)) });
    })
  );

  router.get(
    '/reminders/alerts',
    wrap(async (req, res) => {
      const today = todayStr();
      const rows = (await all("SELECT * FROM reminders WHERE status = 'active'")).map((r) => shape(r, today));
      const overdue = rows.filter((r) => r.state === 'overdue');
      const upcoming = rows.filter((r) => r.state === 'due_soon');

      // documents with an expiry date: show ones expired or expiring within 60 days, for modules the user can open
      const docs = (await all('SELECT id, entity_type, entity_id, filename, expires_on FROM attachments WHERE expires_on IS NOT NULL')).filter(
        (d) => daysBetween(today, d.expires_on) <= 60 && canUse(req, DOC_PERM[d.entity_type])
      );
      const staffIds = [...new Set(docs.filter((d) => d.entity_type === 'staff').map((d) => d.entity_id))];
      const names = {};
      for (const id of staffIds) {
        const s = await get('SELECT name FROM staff WHERE id = ?', [id]);
        if (s) names[id] = s.name;
      }
      const documents = docs
        .map((d) => ({
          id: d.id,
          filename: d.filename,
          entity_type: d.entity_type,
          entity_label: d.entity_type === 'staff' && names[d.entity_id] ? names[d.entity_id] : `${DOC_LABEL[d.entity_type] || 'Record'} #${d.entity_id}`,
          expires_on: d.expires_on,
          days_left: daysBetween(today, d.expires_on),
        }))
        .sort((a, b) => a.days_left - b.days_left);

      res.json({ overdue, upcoming, documents, today });
    })
  );

  router.post(
    '/reminders',
    wrap(async (req, res) => {
      const f = readFields(req.body || {});
      const r = await run(
        'INSERT INTO reminders (title, category, amount, due_date, repeat, notify_days, notes, anchor_day, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        [f.title, f.category, f.amount, f.due_date, f.repeat, f.notify_days, f.notes, Number(f.due_date.slice(8, 10)), req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/reminders/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id && (await get('SELECT * FROM reminders WHERE id = ?', [id]));
      if (!cur) throw new HttpError(404, 'Reminder not found');
      const f = readFields(req.body || {}, cur);
      await run(
        'UPDATE reminders SET title=?, category=?, amount=?, due_date=?, repeat=?, notify_days=?, notes=?, anchor_day=? WHERE id = ?',
        [f.title, f.category, f.amount, f.due_date, f.repeat, f.notify_days, f.notes, Number(f.due_date.slice(8, 10)), id]
      );
      res.json({ ok: true });
    })
  );

  // mark the current bill as paid / done. Repeating reminders roll forward to the next occurrence.
  router.post(
    '/reminders/:id/done',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id && (await get('SELECT * FROM reminders WHERE id = ?', [id]));
      if (!cur) throw new HttpError(404, 'Reminder not found');
      if (cur.status === 'done') throw bad('This reminder is already done');
      const today = todayStr();
      if (cur.repeat === 'none') {
        await run("UPDATE reminders SET status = 'done', last_done = ? WHERE id = ?", [today, id]);
        return res.json({ ok: true, next_due: null });
      }
      const anchor = cur.anchor_day || Number(cur.due_date.slice(8, 10));
      let due = nextDue(cur.due_date, cur.repeat, anchor);
      for (let i = 0; i < 60 && daysBetween(today, due) < 0; i++) due = nextDue(due, cur.repeat, anchor); // catch up if long overdue
      await run('UPDATE reminders SET due_date = ?, last_done = ? WHERE id = ?', [due, today, id]);
      res.json({ ok: true, next_due: due });
    })
  );

  router.post(
    '/reminders/:id/reopen',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id && (await get('SELECT * FROM reminders WHERE id = ?', [id]));
      if (!cur) throw new HttpError(404, 'Reminder not found');
      await run("UPDATE reminders SET status = 'active' WHERE id = ?", [id]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/reminders/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (!id) throw bad('Missing reminder');
      await run('DELETE FROM reminders WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );
};
