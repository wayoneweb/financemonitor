/**
 * Telecalling. Admin gives leads to telecallers; telecallers call them and log each outcome.
 *   Admin:       all leads, assignment, import, per-day calls / conversions / business, monthly targets, notifications.
 *   Telecaller:  only leads assigned to them, call log, own figures, own targets and notifications.
 * A telecaller is an active user (not admin) whose permissions include 'telecalling'.
 */
const { run, get, all } = require('./db');

module.exports = function attachTelecalling(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const isAdmin = (u) => u.role === 'admin';
  const adminOnly = (req, res, next) => (isAdmin(req.user) ? next() : res.status(403).json({ error: 'Only the admin can do this' }));

  const STATUSES = ['new', 'contacted', 'interested', 'callback', 'converted', 'not_interested', 'invalid'];
  const CLOSED = ['converted', 'not_interested', 'invalid'];
  const OUTCOMES = ['no_answer', 'busy', 'callback', 'interested', 'not_interested', 'converted', 'wrong_number'];
  const OUTCOME_STATUS = { busy: 'callback', callback: 'callback', interested: 'interested', not_interested: 'not_interested', converted: 'converted', wrong_number: 'invalid' };
  const PERIOD_RE = /^\d{4}-\d{2}$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TELE_SQL = `role <> 'admin' AND permissions LIKE '%"telecalling"%'`;

  /* ----------------------------- periods ----------------------------- */

  const curPeriod = () => todayStr().slice(0, 7);
  const periodOf = (v) => (PERIOD_RE.test(v || '') ? v : curPeriod());
  function monthBounds(p) {
    const [y, m] = p.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    return { from: `${p}-01`, to: `${p}-${String(days).padStart(2, '0')}`, days };
  }
  // share of the month that has passed (for "expected by now" targets)
  function elapsedFraction(p) {
    const cur = curPeriod();
    if (p < cur) return 1;
    if (p > cur) return 0;
    return Number(todayStr().slice(8, 10)) / monthBounds(p).days;
  }

  /* ----------------------------- helpers ----------------------------- */

  const leadFields = (b) => {
    const name = str(b.name);
    if (!name) throw bad('Lead name is required');
    const phone = str(b.phone);
    const email = str(b.email);
    if (!phone && !email) throw bad('Enter a phone number or an email for the lead');
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad('Email address looks wrong');
    return {
      name,
      phone,
      email,
      company: str(b.company),
      source: str(b.source),
      address: str(b.address),
      notes: str(b.notes),
    };
  };

  async function telecallerOrNull(id) {
    if (!id) return null;
    const u = await get(`SELECT id FROM users WHERE id = ? AND active = 1 AND ${TELE_SQL}`, [id]);
    if (!u) throw bad('Choose an active telecaller');
    return u.id;
  }

  async function duplicatePhone(phone, exceptId = null) {
    if (!phone) return null;
    return get('SELECT id, name FROM tc_leads WHERE phone = ? AND (? IS NULL OR id <> ?)', [phone, exceptId, exceptId]);
  }

  // a telecaller can open only their own leads
  async function visibleLead(id, user) {
    const lead = id ? await get('SELECT * FROM tc_leads WHERE id = ?', [id]) : null;
    if (!lead || (!isAdmin(user) && lead.assigned_to !== user.id)) throw new HttpError(404, 'Lead not found');
    return lead;
  }

  // call totals for a user (or everyone) between two days
  async function callTotals(from, to, userId = null) {
    const r = await get(
      `SELECT COUNT(*) AS calls,
          COALESCE(SUM(CASE WHEN outcome = 'converted' THEN 1 ELSE 0 END), 0) AS conversions,
          COALESCE(SUM(converted_value), 0) AS business,
          COALESCE(SUM(duration_sec), 0) AS talk_sec,
          COUNT(DISTINCT lead_id) AS leads_called
       FROM tc_calls WHERE day >= ? AND day <= ? AND (? IS NULL OR user_id = ?)`,
      [from, to, userId, userId]
    );
    return {
      calls: r.calls,
      conversions: r.conversions,
      business: round2(r.business),
      talk_sec: r.talk_sec,
      leads_called: r.leads_called,
      conversion_rate: r.calls ? round2((r.conversions / r.calls) * 100) : 0,
    };
  }

  async function targetFor(userId, p) {
    const t = await get('SELECT calls_target, conversions_target, business_target FROM tc_targets WHERE user_id = ? AND period = ?', [userId, p]);
    return {
      calls_target: t ? t.calls_target : 0,
      conversions_target: t ? t.conversions_target : 0,
      business_target: t ? round2(t.business_target) : 0,
    };
  }

  // achievement against a target, and what should be done by now (pro-rata to the day of the month)
  function progress(actual, target, frac) {
    const expected = round2(target * frac);
    return {
      target,
      actual,
      expected_by_now: expected,
      percent: target > 0 ? Math.round((actual / target) * 100) : null,
      behind: target > 0 && actual < expected,
    };
  }

  /* ------------------------------ leads ------------------------------ */

  router.get(
    '/telecalling/telecallers',
    adminOnly,
    wrap(async (req, res) => {
      res.json({ items: await all(`SELECT id, name, username FROM users WHERE active = 1 AND ${TELE_SQL} ORDER BY name COLLATE NOCASE`) });
    })
  );

  router.get(
    '/telecalling/leads',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      const u = req.user;
      if (!isAdmin(u)) {
        where.push('l.assigned_to = ?');
        params.push(u.id);
      } else if (req.query.assigned_to === 'none') {
        where.push('l.assigned_to IS NULL');
      } else if (idOrNull(req.query.assigned_to)) {
        where.push('l.assigned_to = ?');
        params.push(idOrNull(req.query.assigned_to));
      }
      if (STATUSES.includes(req.query.status)) {
        where.push('l.status = ?');
        params.push(req.query.status);
      }
      if (req.query.follow_up === 'due') {
        where.push(`l.next_follow_up <= ? AND l.status NOT IN (${CLOSED.map(() => '?').join(',')})`);
        params.push(todayStr(), ...CLOSED);
      }
      const q = str(req.query.q);
      if (q) {
        where.push('(l.name LIKE ? OR l.phone LIKE ? OR l.company LIKE ? OR l.email LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
      }
      const rows = await all(
        `SELECT l.*, u.name AS assigned_name,
           (SELECT COUNT(*) FROM tc_calls c WHERE c.lead_id = l.id) AS call_count,
           (SELECT MAX(called_at) FROM tc_calls c WHERE c.lead_id = l.id) AS last_called_at
         FROM tc_leads l LEFT JOIN users u ON u.id = l.assigned_to
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY CASE WHEN l.next_follow_up IS NULL THEN 1 ELSE 0 END, l.next_follow_up, l.id DESC
         LIMIT 1000`,
        params
      );
      const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
      for (const r of rows) counts[r.status]++;
      res.json({ items: rows, counts, today: todayStr() });
    })
  );

  router.get(
    '/telecalling/leads/:id',
    wrap(async (req, res) => {
      const lead = await visibleLead(idOrNull(req.params.id), req.user);
      const assigned = lead.assigned_to ? await get('SELECT name FROM users WHERE id = ?', [lead.assigned_to]) : null;
      const calls = await all(
        `SELECT c.*, u.name AS user_name FROM tc_calls c LEFT JOIN users u ON u.id = c.user_id
         WHERE c.lead_id = ? ORDER BY c.called_at DESC, c.id DESC`,
        [lead.id]
      );
      res.json({ ...lead, assigned_name: assigned ? assigned.name : null, calls });
    })
  );

  router.post(
    '/telecalling/leads',
    adminOnly,
    wrap(async (req, res) => {
      const f = leadFields(req.body || {});
      const dup = await duplicatePhone(f.phone);
      if (dup) throw bad(`A lead with this phone already exists (${dup.name})`);
      const assignee = await telecallerOrNull(idOrNull(req.body.assigned_to));
      const r = await run(
        `INSERT INTO tc_leads (name, phone, email, company, source, address, notes, assigned_to, assigned_at, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [f.name, f.phone, f.email, f.company, f.source, f.address, f.notes, assignee, assignee ? new Date().toISOString() : null, req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  // bulk: rows of { name, phone, email, company, source, address, notes }; duplicates by phone are skipped
  router.post(
    '/telecalling/leads/import',
    adminOnly,
    wrap(async (req, res) => {
      const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
      if (!rows.length) throw bad('No leads to import');
      if (rows.length > 2000) throw bad('Import up to 2000 leads at a time');
      const assignee = await telecallerOrNull(idOrNull(req.body.assigned_to));
      let created = 0;
      const skipped = [];
      for (let i = 0; i < rows.length; i++) {
        try {
          const f = leadFields(rows[i] || {});
          const dup = await duplicatePhone(f.phone);
          if (dup) {
            skipped.push({ row: i + 1, reason: `Phone already used by ${dup.name}` });
            continue;
          }
          await run(
            `INSERT INTO tc_leads (name, phone, email, company, source, address, notes, assigned_to, assigned_at, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?)`,
            [f.name, f.phone, f.email, f.company, f.source, f.address, f.notes, assignee, assignee ? new Date().toISOString() : null, req.user.id]
          );
          created++;
        } catch (e) {
          skipped.push({ row: i + 1, reason: e.message });
        }
      }
      res.json({ created, skipped: skipped.length, errors: skipped.slice(0, 100) });
    })
  );

  router.put(
    '/telecalling/leads/:id',
    wrap(async (req, res) => {
      const lead = await visibleLead(idOrNull(req.params.id), req.user);
      const b = req.body || {};
      if (!isAdmin(req.user)) {
        // telecallers only keep their own notes and the next follow-up date
        await run('UPDATE tc_leads SET notes = ?, next_follow_up = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
          str(b.notes),
          date(b.next_follow_up, 'Next follow-up', false),
          lead.id,
        ]);
        return res.json({ ok: true });
      }
      const f = leadFields(b);
      const dup = await duplicatePhone(f.phone, lead.id);
      if (dup) throw bad(`Another lead already has this phone (${dup.name})`);
      const status = b.status === undefined ? lead.status : oneOf(b.status, STATUSES.filter((s) => s !== 'converted'), 'status');
      if (lead.status === 'converted' && status !== 'converted') throw bad('A converted lead stays converted');
      await run(
        `UPDATE tc_leads SET name=?, phone=?, email=?, company=?, source=?, address=?, notes=?, status=?, next_follow_up=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [f.name, f.phone, f.email, f.company, f.source, f.address, f.notes, status, date(b.next_follow_up, 'Next follow-up', false), lead.id]
      );
      res.json({ ok: true });
    })
  );

  router.post(
    '/telecalling/leads/assign',
    adminOnly,
    wrap(async (req, res) => {
      const ids = (Array.isArray(req.body.lead_ids) ? req.body.lead_ids : []).map((x) => idOrNull(x)).filter(Boolean);
      if (!ids.length) throw bad('Choose the leads to assign');
      const assignee = await telecallerOrNull(idOrNull(req.body.assigned_to));
      const marks = ids.map(() => '?').join(',');
      const r = await run(
        `UPDATE tc_leads SET assigned_to = ?, assigned_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id IN (${marks})`,
        [assignee, assignee ? new Date().toISOString() : null, ...ids]
      );
      res.json({ ok: true, count: r.changes });
    })
  );

  /* ------------------------------ calls ------------------------------ */

  router.post(
    '/telecalling/leads/:id/calls',
    wrap(async (req, res) => {
      const lead = await visibleLead(idOrNull(req.params.id), req.user);
      const b = req.body || {};
      const outcome = oneOf(b.outcome, OUTCOMES, 'call outcome');
      const duration = Math.max(0, Math.round(Number(b.duration_sec) || 0));
      const next = date(b.next_follow_up, 'Next follow-up', false);
      const notes = str(b.notes);
      let value = 0;
      if (outcome === 'converted') {
        value = money(b.converted_value, 'Business amount');
        if (!(value > 0)) throw bad('Enter the business amount won from this call');
      }
      const day = todayStr();
      const now = new Date().toISOString();
      const call = await run(
        `INSERT INTO tc_calls (lead_id, user_id, day, called_at, outcome, duration_sec, notes, next_follow_up, converted_value)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [lead.id, req.user.id, day, now, outcome, duration, notes, next, value]
      );

      // the lead's status follows the outcome
      let status = lead.status;
      if (outcome === 'no_answer') status = lead.status === 'new' ? 'contacted' : lead.status;
      else status = OUTCOME_STATUS[outcome];
      let partyId = lead.party_id;
      if (outcome === 'converted' && !partyId) {
        const p = await run("INSERT INTO parties (name, type, phone, email, notes) VALUES (?, 'client', ?, ?, ?)", [
          lead.company || lead.name,
          lead.phone,
          lead.email,
          `From telecalling lead #${lead.id}`,
        ]);
        partyId = p.id;
      }
      await run(
        `UPDATE tc_leads SET status = ?, next_follow_up = ?, party_id = ?,
           converted_value = converted_value + ?, converted_at = COALESCE(?, converted_at), updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [status, next, partyId, value, outcome === 'converted' ? now : null, lead.id]
      );
      res.status(201).json({ id: call.id, status });
    })
  );

  /* ---------------------------- statistics ---------------------------- */

  // per day and per telecaller: calls, conversions, business and talk time
  router.get(
    '/telecalling/stats',
    wrap(async (req, res) => {
      const today = todayStr();
      const from = DATE_RE.test(req.query.from || '') ? req.query.from : today;
      const to = DATE_RE.test(req.query.to || '') ? req.query.to : today;
      const userId = isAdmin(req.user) ? idOrNull(req.query.user_id) : req.user.id;
      const rows = await all(
        `SELECT c.day, c.user_id, u.name AS user_name, COUNT(*) AS calls,
            SUM(CASE WHEN c.outcome = 'converted' THEN 1 ELSE 0 END) AS conversions,
            SUM(c.converted_value) AS business, SUM(c.duration_sec) AS talk_sec
         FROM tc_calls c LEFT JOIN users u ON u.id = c.user_id
         WHERE c.day >= ? AND c.day <= ? AND (? IS NULL OR c.user_id = ?)
         GROUP BY c.day, c.user_id ORDER BY c.day DESC, u.name COLLATE NOCASE`,
        [from, to, userId, userId]
      );
      res.json({
        from,
        to,
        days: rows.map((r) => ({ ...r, conversions: r.conversions || 0, business: round2(r.business), talk_sec: r.talk_sec || 0 })),
        totals: await callTotals(from, to, userId),
      });
    })
  );

  // admin: every telecaller for a month with today, month-to-date, targets and whether they are behind
  router.get(
    '/telecalling/overview',
    adminOnly,
    wrap(async (req, res) => {
      const p = periodOf(req.query.period);
      const b = monthBounds(p);
      const frac = elapsedFraction(p);
      const today = todayStr();
      const people = await all(`SELECT id, name, username FROM users WHERE active = 1 AND ${TELE_SQL} ORDER BY name COLLATE NOCASE`);
      const items = [];
      for (const u of people) {
        const t = await targetFor(u.id, p);
        const month = await callTotals(b.from, b.to, u.id);
        const todayT = await callTotals(today, today, u.id);
        const leads = await get(
          `SELECT COUNT(*) AS assigned,
             SUM(CASE WHEN status NOT IN (${CLOSED.map(() => '?').join(',')}) THEN 1 ELSE 0 END) AS open,
             SUM(CASE WHEN next_follow_up <= ? AND status NOT IN (${CLOSED.map(() => '?').join(',')}) THEN 1 ELSE 0 END) AS due
           FROM tc_leads WHERE assigned_to = ?`,
          [...CLOSED, today, ...CLOSED, u.id]
        );
        items.push({
          user_id: u.id,
          name: u.name,
          today: todayT,
          month,
          target_set: t.calls_target > 0 || t.conversions_target > 0 || t.business_target > 0,
          targets: {
            calls: progress(month.calls, t.calls_target, frac),
            conversions: progress(month.conversions, t.conversions_target, frac),
            business: progress(month.business, t.business_target, frac),
          },
          leads: { assigned: leads.assigned || 0, open: leads.open || 0, follow_ups_due: leads.due || 0 },
        });
      }
      res.json({ period: p, days_elapsed_fraction: round2(frac), items });
    })
  );

  /* ----------------------------- targets ----------------------------- */

  // set one or many targets: { user_id, period, calls_target, conversions_target, business_target } or { items: [...] }
  router.put(
    '/telecalling/targets',
    adminOnly,
    wrap(async (req, res) => {
      const list = Array.isArray(req.body.items) ? req.body.items : [req.body];
      if (!list.length) throw bad('No targets to save');
      const count = (v, label) => {
        const n = v === '' || v == null ? 0 : Number(v);
        if (!Number.isFinite(n) || n < 0) throw bad(`${label} must be zero or more`);
        return Math.round(n);
      };
      const amount = (v, label) => {
        const n = v === '' || v == null ? 0 : Number(v);
        if (!Number.isFinite(n) || n < 0) throw bad(`${label} must be zero or more`);
        return round2(n);
      };
      let saved = 0;
      for (const t of list) {
        const userId = await telecallerOrNull(idOrNull(t.user_id));
        if (!userId) throw bad('Choose the telecaller for the target');
        const p = PERIOD_RE.test(t.period || '') ? t.period : curPeriod();
        await run(
          `INSERT INTO tc_targets (user_id, period, calls_target, conversions_target, business_target, set_by, updated_at)
           VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP)
           ON CONFLICT(user_id, period) DO UPDATE SET calls_target = excluded.calls_target,
             conversions_target = excluded.conversions_target, business_target = excluded.business_target,
             set_by = excluded.set_by, updated_at = CURRENT_TIMESTAMP`,
          [userId, p, count(t.calls_target, 'Calls target'), count(t.conversions_target, 'Conversions target'), amount(t.business_target, 'Business target'), req.user.id]
        );
        saved++;
      }
      res.json({ ok: true, saved });
    })
  );

  /* ---------------------------- notifications ---------------------------- */

  async function notifyUsers(ids, title, message, byUserId) {
    for (const id of ids) {
      await run('INSERT INTO tc_notifications (user_id, title, message, created_by) VALUES (?,?,?,?)', [id, title, message, byUserId]);
    }
    return ids.length;
  }

  // admin message to chosen telecallers (user_ids) or to all telecallers (all = true)
  router.post(
    '/telecalling/notify',
    adminOnly,
    wrap(async (req, res) => {
      const message = str(req.body.message);
      if (!message) throw bad('Write the message');
      const title = str(req.body.title) || 'Message from admin';
      let ids;
      if (req.body.all === true) ids = (await all(`SELECT id FROM users WHERE active = 1 AND ${TELE_SQL}`)).map((r) => r.id);
      else ids = (Array.isArray(req.body.user_ids) ? req.body.user_ids : []).map((x) => idOrNull(x)).filter(Boolean);
      if (!ids.length) throw bad('Choose the telecallers to notify');
      const valid = [];
      for (const id of ids) if (await telecallerOrNull(id)) valid.push(id);
      res.status(201).json({ sent: await notifyUsers(valid, title, message, req.user.id) });
    })
  );

  // tell every telecaller who is behind their target for the month (pro-rata to today); createdBy = admin id or null for the automatic run
  async function runShortfall(p, createdBy) {
    const b = monthBounds(p);
    const frac = elapsedFraction(p);
    const label = new Date(`${p}-01T00:00:00`).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    const people = await all(`SELECT id FROM users WHERE active = 1 AND ${TELE_SQL}`);
    const notified = [];
    for (const { id } of people) {
      const t = await targetFor(id, p);
      const m = await callTotals(b.from, b.to, id);
      const lines = [];
      if (t.calls_target > 0 && m.calls < Math.round(t.calls_target * frac)) lines.push(`calls ${m.calls} of ${t.calls_target} (should be ${Math.round(t.calls_target * frac)} by now)`);
      if (t.conversions_target > 0 && m.conversions < Math.round(t.conversions_target * frac)) lines.push(`conversions ${m.conversions} of ${t.conversions_target} (should be ${Math.round(t.conversions_target * frac)} by now)`);
      if (t.business_target > 0 && m.business < round2(t.business_target * frac)) lines.push(`business ${m.business} of ${t.business_target} (should be ${round2(t.business_target * frac)} by now)`);
      if (!lines.length) continue;
      const message = `You are behind your ${label} target: ${lines.join('; ')}. Please catch up on your leads today.`;
      await notifyUsers([id], 'Target behind', message, createdBy);
      notified.push(id);
    }
    return notified.length;
  }

  // admin: send the shortfall alert now
  router.post(
    '/telecalling/notify/shortfall',
    adminOnly,
    wrap(async (req, res) => {
      const p = periodOf(req.body.period);
      res.json({ period: p, notified: await runShortfall(p, req.user.id) });
    })
  );

  /* ------------------------- automatic daily alert ------------------------- */

  // settings: tc_auto_alert ('on' | 'off'), tc_alert_time ('HH:MM' local), tc_last_alert (YYYY-MM-DD of the last automatic run)
  async function alertSettings() {
    const rows = await all("SELECT key, value FROM settings WHERE key IN ('tc_auto_alert','tc_alert_time','tc_last_alert')");
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return { auto: s.tc_auto_alert === 'on', time: /^\d{2}:\d{2}$/.test(s.tc_alert_time || '') ? s.tc_alert_time : '18:00', last_run: s.tc_last_alert || null };
  }

  router.get(
    '/telecalling/alert-settings',
    adminOnly,
    wrap(async (req, res) => res.json(await alertSettings()))
  );

  router.put(
    '/telecalling/alert-settings',
    adminOnly,
    wrap(async (req, res) => {
      const auto = req.body.auto === true;
      const time = String(req.body.time || '18:00');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw bad('Time must look like 18:00');
      await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['tc_auto_alert', auto ? 'on' : 'off']);
      await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['tc_alert_time', time]);
      res.json({ ok: true, ...(await alertSettings()) });
    })
  );

  // once a day, after the chosen time, telecallers behind target get an automatic alert.
  // Checked every 10 minutes; the day is recorded so a restart never sends it twice.
  async function autoAlertTick() {
    try {
      const s = await alertSettings();
      if (!s.auto) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const day = todayStr();
      if (hhmm < s.time || s.last_run === day) return;
      await run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['tc_last_alert', day]);
      const n = await runShortfall(curPeriod(), null);
      console.log(`Telecalling: automatic target alert sent to ${n} telecaller(s)`);
    } catch (e) {
      console.error('Telecalling alert failed:', e.message);
    }
  }
  // also a check shortly after start-up, so an alert missed while the server was off is sent when it starts
  const startup = setTimeout(autoAlertTick, 5000);
  const timer = setInterval(autoAlertTick, 10 * 60 * 1000);
  if (startup.unref) startup.unref();
  if (timer.unref) timer.unref();

  // telecaller (and admin) inbox
  router.get(
    '/telecalling/notifications',
    wrap(async (req, res) => {
      const items = await all('SELECT * FROM tc_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', [req.user.id]);
      const unread = await get('SELECT COUNT(*) AS c FROM tc_notifications WHERE user_id = ? AND read_at IS NULL', [req.user.id]);
      res.json({ items, unread: unread.c });
    })
  );

  router.post(
    '/telecalling/notifications/read',
    wrap(async (req, res) => {
      const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => idOrNull(x)).filter(Boolean);
      if (ids.length) await run(`UPDATE tc_notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [req.user.id, ...ids]);
      else await run('UPDATE tc_notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL', [req.user.id]);
      res.json({ ok: true });
    })
  );

  router.get(
    '/telecalling/notifications/sent',
    adminOnly,
    wrap(async (req, res) => {
      res.json({
        items: await all(
          `SELECT n.*, u.name AS user_name FROM tc_notifications n LEFT JOIN users u ON u.id = n.user_id ORDER BY n.id DESC LIMIT 100`
        ),
      });
    })
  );

  /* ----------------------------- my dashboard ----------------------------- */

  // a telecaller's own page: today, this month, target, follow-ups, recent calls, inbox
  router.get(
    '/telecalling/me',
    wrap(async (req, res) => {
      const u = req.user;
      const today = todayStr();
      const p = curPeriod();
      const b = monthBounds(p);
      const frac = elapsedFraction(p);
      const t = await targetFor(u.id, p);
      const month = await callTotals(b.from, b.to, u.id);
      const leads = await get(
        `SELECT COUNT(*) AS assigned,
           SUM(CASE WHEN status NOT IN (${CLOSED.map(() => '?').join(',')}) THEN 1 ELSE 0 END) AS open,
           SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) AS converted
         FROM tc_leads WHERE assigned_to = ?`,
        [...CLOSED, u.id]
      );
      const due = await all(
        `SELECT id, name, phone, company, status, next_follow_up FROM tc_leads
         WHERE assigned_to = ? AND next_follow_up <= ? AND status NOT IN (${CLOSED.map(() => '?').join(',')})
         ORDER BY next_follow_up, id LIMIT 50`,
        [u.id, today, ...CLOSED]
      );
      const recent = await all(
        `SELECT c.id, c.called_at, c.outcome, c.notes, c.converted_value, l.id AS lead_id, l.name AS lead_name
         FROM tc_calls c JOIN tc_leads l ON l.id = c.lead_id WHERE c.user_id = ? ORDER BY c.id DESC LIMIT 10`,
        [u.id]
      );
      const inbox = await all('SELECT * FROM tc_notifications WHERE user_id = ? ORDER BY id DESC LIMIT 20', [u.id]);
      const unread = await get('SELECT COUNT(*) AS c FROM tc_notifications WHERE user_id = ? AND read_at IS NULL', [u.id]);
      res.json({
        today,
        period: p,
        today_stats: await callTotals(today, today, u.id),
        month,
        targets: {
          calls: progress(month.calls, t.calls_target, frac),
          conversions: progress(month.conversions, t.conversions_target, frac),
          business: progress(month.business, t.business_target, frac),
          set: t.calls_target > 0 || t.conversions_target > 0 || t.business_target > 0,
        },
        leads: { assigned: leads.assigned || 0, open: leads.open || 0, converted: leads.converted || 0 },
        follow_ups: due,
        recent_calls: recent,
        notifications: { unread: unread.c, items: inbox },
      });
    })
  );
};
