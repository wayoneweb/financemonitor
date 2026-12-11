/**
 * Staff management, attendance, leave, tasks and transparent location.
 * Admin endpoints live on the main (admin-authed) router.
 * A separate staff router (phone + PIN login) powers the staff app and is
 * returned to be mounted at /api/staff.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { run, get, all } = require('./db');
const { requireAdmin, signStaff, requireStaffAuth } = require('./auth');

module.exports = function attachStaff(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
  const nowIso = () => new Date().toISOString();
  const monthStart = () => todayStr().slice(0, 7) + '-01';
  const genPin = () => String(Math.floor(1000 + Math.random() * 9000));
  const coord = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const DEFAULT_DESIGNATIONS = ['Accountant', 'Data recovery technician', 'Field engineer', 'Manager', 'Office assistant', 'Sales executive', 'Telecaller', 'Driver'];

  const utc = (ds) => {
    const [y, m, d] = ds.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000) + 1;
  const addDays = (ds, n) => new Date(utc(ds) + n * 86400000).toISOString().slice(0, 10);

  /* ===================================================================== */
  /*  ADMIN ENDPOINTS                                                       */
  /* ===================================================================== */

  // params: today (x3), then the calendar year as 'YYYY%' for approved leave days
  const yearLike = () => `${todayStr().slice(0, 4)}%`;
  const STAFF_SELECT = `
    SELECT s.*, pr.name AS project_name,
      (SELECT status FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_status,
      (SELECT check_in_at FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_in,
      (SELECT check_out_at FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_out,
      (SELECT COALESCE(SUM(lr.days), 0) FROM leave_requests lr WHERE lr.staff_id = s.id AND lr.status = 'approved' AND lr.from_date LIKE ?) AS leave_days_year,
      CASE WHEN s.probation_months > 0 AND s.join_date IS NOT NULL THEN date(s.join_date, '+' || s.probation_months || ' months') END AS probation_end
    FROM staff s LEFT JOIN projects pr ON pr.id = s.project_id`;

  router.get(
    '/staff',
    wrap(async (req, res) => {
      const t = todayStr();
      const where = [];
      const params = [t, t, t, yearLike()];
      if (req.query.active !== 'all') where.push('s.active = 1');
      if (req.query.type === 'company' || req.query.type === 'project') {
        where.push('s.staff_type = ?');
        params.push(req.query.type);
      }
      if (idOrNull(req.query.project_id)) {
        where.push('s.project_id = ?');
        params.push(idOrNull(req.query.project_id));
      }
      const q = str(req.query.q);
      if (q) {
        where.push('(s.name LIKE ? OR s.phone LIKE ? OR s.designation LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const rows = await all(`${STAFF_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.name COLLATE NOCASE`, params);
      const present = rows.filter((r) => ['present', 'half_day'].includes(r.today_status)).length;
      const onDuty = rows.filter((r) => r.today_in && !r.today_out).length;
      // job roles already in use, plus common ones, offered as suggestions (any other role can still be typed)
      const used = await all("SELECT DISTINCT TRIM(designation) AS d FROM staff WHERE designation IS NOT NULL AND TRIM(designation) <> ''");
      const designations = [...new Set([...DEFAULT_DESIGNATIONS, ...used.map((x) => x.d)])].sort((a, b) => a.localeCompare(b));
      res.json({
        designations,
        items: rows.map((r) => ({ ...r, pin_hash: undefined })),
        summary: { total: rows.length, present, on_duty: onDuty, company: rows.filter((r) => r.staff_type === 'company').length, project: rows.filter((r) => r.staff_type === 'project').length },
      });
    })
  );

  router.get(
    '/staff/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const t = todayStr();
      const s = await get(`${STAFF_SELECT} WHERE s.id = ?`, [t, t, t, yearLike(), id]);
      if (!s) throw new HttpError(404, 'Staff member not found');
      const attendance = await all('SELECT * FROM attendance WHERE staff_id = ? ORDER BY date DESC LIMIT 60', [id]);
      const leaves = await all('SELECT * FROM leave_requests WHERE staff_id = ? ORDER BY created_at DESC LIMIT 30', [id]);
      const tasks = await all('SELECT t.*, pr.name AS project_name FROM staff_tasks t LEFT JOIN projects pr ON pr.id = t.project_id WHERE t.staff_id = ? ORDER BY t.status = \'done\', t.date DESC LIMIT 30', [id]);
      const mStart = monthStart();
      const month = await get(
        `SELECT
           COALESCE(SUM(CASE WHEN status IN ('present','half_day') THEN 1 ELSE 0 END),0) AS present,
           COALESCE(SUM(CASE WHEN status='half_day' THEN 1 ELSE 0 END),0) AS half,
           COALESCE(SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END),0) AS absent,
           COALESCE(SUM(CASE WHEN status='leave' THEN 1 ELSE 0 END),0) AS leave
         FROM attendance WHERE staff_id = ? AND date >= ?`,
        [id, mStart]
      );
      const login = await get('SELECT id, username, role, active FROM users WHERE staff_id = ?', [id]);
      res.json({ ...s, pin_hash: undefined, has_pin: !!s.pin_hash, attendance, leaves, tasks, month, login: login || null });
    })
  );

  async function staffFields(body) {
    const name = str(body.name);
    const phone = str(body.phone);
    if (!name) throw bad('Name is required');
    if (!phone) throw bad('Phone number is required (used for app login)');
    const probation = Math.round(num(body.probation_months, 0));
    if (probation < 0 || probation > 60) throw bad('Probation must be between 0 and 60 months (0 = no probation)');
    const f = {
      name,
      phone,
      email: str(body.email),
      designation: str(body.designation),
      staff_type: oneOf(body.staff_type, ['company', 'project'], 'staff type', 'company'),
      project_id: idOrNull(body.project_id),
      monthly_salary: body.monthly_salary === '' || body.monthly_salary == null ? 0 : money(body.monthly_salary, 'Monthly salary', { allowZero: true }),
      daily_wage: body.daily_wage === '' || body.daily_wage == null ? 0 : money(body.daily_wage, 'Daily wage', { allowZero: true }),
      join_date: date(body.join_date, 'Join date', false),
      probation_months: probation,
      address: str(body.address),
      notes: str(body.notes),
      active: body.active === false || body.active === 0 ? 0 : 1,
    };
    // photo is only touched when the request sends it, so other edits never wipe it
    if ('photo' in body) {
      const p = body.photo ? String(body.photo) : '';
      if (p && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) || p.length > 200000)) {
        throw bad('Photo must be a JPEG, PNG or WebP image (the app shrinks it automatically)');
      }
      f.photo = p || null;
    }
    return f;
  }

  router.post(
    '/staff',
    requireAdmin,
    wrap(async (req, res) => {
      const f = await staffFields(req.body);
      if (await get('SELECT id FROM staff WHERE phone = ?', [f.phone])) throw bad('A staff member with this phone already exists');
      const pin = str(req.body.pin) || genPin();
      if (!/^\d{4,6}$/.test(pin)) throw bad('PIN must be 4 to 6 digits');
      const cols = Object.keys(f);
      const r = await run(
        `INSERT INTO staff (${cols.join(', ')}, pin_hash, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`,
        [...Object.values(f), await bcrypt.hash(pin, 10), req.user.id]
      );
      res.status(201).json({ id: r.id, pin });
    })
  );

  router.put(
    '/staff/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const f = await staffFields(req.body);
      const dup = await get('SELECT id FROM staff WHERE phone = ? AND id != ?', [f.phone, id]);
      if (dup) throw bad('Another staff member already uses this phone');
      const cols = Object.keys(f);
      const r = await run(`UPDATE staff SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      if (!r.changes) throw new HttpError(404, 'Staff member not found');
      res.json({ ok: true });
    })
  );

  router.post(
    '/staff/:id/reset-pin',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const pin = str(req.body.pin) || genPin();
      if (!/^\d{4,6}$/.test(pin)) throw bad('PIN must be 4 to 6 digits');
      const r = await run('UPDATE staff SET pin_hash = ? WHERE id = ?', [await bcrypt.hash(pin, 10), id]);
      if (!r.changes) throw new HttpError(404, 'Staff member not found');
      res.json({ ok: true, pin });
    })
  );

  router.delete(
    '/staff/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const used = await get('SELECT COUNT(*) AS c FROM attendance WHERE staff_id = ?', [id]);
      if (used.c) {
        await run('UPDATE staff SET active = 0 WHERE id = ?', [id]);
        return res.json({ ok: true, deactivated: true });
      }
      await run('UPDATE users SET staff_id = NULL WHERE staff_id = ?', [id]);
      await run('DELETE FROM staff WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  /* ----------------------------- attendance ---------------------------- */

  router.get(
    '/attendance',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '')) (where.push('a.date >= ?'), params.push(req.query.from));
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '')) (where.push('a.date <= ?'), params.push(req.query.to));
      if (idOrNull(req.query.staff_id)) (where.push('a.staff_id = ?'), params.push(idOrNull(req.query.staff_id)));
      if (idOrNull(req.query.project_id)) (where.push('a.project_id = ?'), params.push(idOrNull(req.query.project_id)));
      const rows = await all(
        `SELECT a.*, s.name AS staff_name, pr.name AS project_name
         FROM attendance a JOIN staff s ON s.id = a.staff_id LEFT JOIN projects pr ON pr.id = a.project_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.date DESC, s.name LIMIT 1000`,
        params
      );
      res.json({ items: rows });
    })
  );

  // Day sheet: every active staff member and their mark for that day
  router.get(
    '/attendance/day',
    wrap(async (req, res) => {
      const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
      const rows = await all(
        `SELECT s.id AS staff_id, s.name, s.staff_type, s.project_id, pr.name AS project_name,
           a.id AS attendance_id, a.status, a.check_in_at, a.check_out_at, a.project_id AS worked_project_id, a.note, a.source,
           a.check_in_lat, a.check_in_lng
         FROM staff s LEFT JOIN projects pr ON pr.id = s.project_id
         LEFT JOIN attendance a ON a.staff_id = s.id AND a.date = ?
         WHERE s.active = 1 ORDER BY s.name COLLATE NOCASE`,
        [d]
      );
      const counts = { present: 0, absent: 0, half_day: 0, leave: 0, holiday: 0, week_off: 0, unmarked: 0 };
      for (const r of rows) counts[r.status || 'unmarked'] !== undefined ? counts[r.status || 'unmarked']++ : (counts.unmarked += 1);
      res.json({ date: d, items: rows, counts });
    })
  );

  router.post(
    '/attendance',
    wrap(async (req, res) => {
      const staffId = idOrNull(req.body.staff_id);
      if (!staffId || !(await get('SELECT id FROM staff WHERE id = ?', [staffId]))) throw bad('Unknown staff member');
      const d = date(req.body.date, 'Date');
      const status = oneOf(req.body.status, ['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off'], 'status');
      const projectId = idOrNull(req.body.project_id);
      const note = str(req.body.note);
      await run(
        `INSERT INTO attendance (staff_id, date, status, project_id, note, source, created_by)
         VALUES (?,?,?,?,?,'admin',?)
         ON CONFLICT(staff_id, date) DO UPDATE SET status=excluded.status, project_id=excluded.project_id, note=excluded.note, source='admin', updated_at=CURRENT_TIMESTAMP`,
        [staffId, d, status, projectId, note, req.user.id]
      );
      res.json({ ok: true });
    })
  );

  router.delete(
    '/attendance/:id',
    requireAdmin,
    wrap(async (req, res) => {
      await run('DELETE FROM attendance WHERE id = ?', [idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );

  /* ------------------------------- leave ------------------------------- */

  router.get(
    '/leave-requests',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (['pending', 'approved', 'rejected'].includes(req.query.status)) (where.push('l.status = ?'), params.push(req.query.status));
      const rows = await all(
        `SELECT l.*, s.name AS staff_name, s.phone FROM leave_requests l JOIN staff s ON s.id = l.staff_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.status = 'pending' DESC, l.created_at DESC LIMIT 500`,
        params
      );
      const pending = await get("SELECT COUNT(*) AS c FROM leave_requests WHERE status = 'pending'");
      res.json({ items: rows, pending: pending.c });
    })
  );

  router.post(
    '/leave-requests/:id/decide',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const status = oneOf(req.body.status, ['approved', 'rejected'], 'decision');
      const lv = await get('SELECT * FROM leave_requests WHERE id = ?', [id]);
      if (!lv) throw new HttpError(404, 'Leave request not found');
      await run('UPDATE leave_requests SET status=?, decided_by=?, decided_at=CURRENT_TIMESTAMP, decision_note=? WHERE id=?', [status, req.user.id, str(req.body.note), id]);
      // mark the leave days on the attendance sheet when approved
      if (status === 'approved') {
        for (let i = 0; i < daysBetween(lv.from_date, lv.to_date); i++) {
          const ds = addDays(lv.from_date, i);
          await run(
            `INSERT INTO attendance (staff_id, date, status, note, source, created_by) VALUES (?,?,'leave',?, 'admin', ?)
             ON CONFLICT(staff_id, date) DO UPDATE SET status='leave', updated_at=CURRENT_TIMESTAMP`,
            [lv.staff_id, ds, `Leave: ${lv.type}`, req.user.id]
          );
        }
      }
      res.json({ ok: true });
    })
  );

  /* ------------------------------- tasks ------------------------------- */

  router.get(
    '/staff-tasks',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (idOrNull(req.query.staff_id)) (where.push('t.staff_id = ?'), params.push(idOrNull(req.query.staff_id)));
      if (['pending', 'in_progress', 'done'].includes(req.query.status)) (where.push('t.status = ?'), params.push(req.query.status));
      const rows = await all(
        `SELECT t.*, s.name AS staff_name, pr.name AS project_name FROM staff_tasks t JOIN staff s ON s.id = t.staff_id LEFT JOIN projects pr ON pr.id = t.project_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.status='done', t.date DESC LIMIT 500`,
        params
      );
      res.json({ items: rows });
    })
  );

  router.post(
    '/staff-tasks',
    wrap(async (req, res) => {
      const staffId = idOrNull(req.body.staff_id);
      if (!staffId || !(await get('SELECT id FROM staff WHERE id = ?', [staffId]))) throw bad('Choose a staff member');
      const title = str(req.body.title);
      if (!title) throw bad('Task title is required');
      const r = await run(
        'INSERT INTO staff_tasks (staff_id, title, description, project_id, date, due_date, created_by) VALUES (?,?,?,?,?,?,?)',
        [staffId, title, str(req.body.description), idOrNull(req.body.project_id), date(req.body.date, 'Date', false) || todayStr(), date(req.body.due_date, 'Due date', false), req.user.id]
      );
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/staff-tasks/:id',
    wrap(async (req, res) => {
      const title = str(req.body.title);
      if (!title) throw bad('Task title is required');
      await run('UPDATE staff_tasks SET title=?, description=?, project_id=?, due_date=?, status=? WHERE id=?', [
        title, str(req.body.description), idOrNull(req.body.project_id), date(req.body.due_date, 'Due date', false),
        oneOf(req.body.status, ['pending', 'in_progress', 'done'], 'status', 'pending'), idOrNull(req.params.id),
      ]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/staff-tasks/:id',
    wrap(async (req, res) => {
      await run('DELETE FROM staff_tasks WHERE id = ?', [idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );

  /* ---------------------------- live location --------------------------- */

  router.get(
    '/staff-locations/live',
    wrap(async (req, res) => {
      const t = todayStr();
      const rows = await all(
        `SELECT s.id, s.name, s.phone, s.designation, s.share_location, s.consent_location, pr.name AS project_name,
           (SELECT status FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_status,
           (SELECT check_in_at FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_in,
           (SELECT check_out_at FROM attendance a WHERE a.staff_id = s.id AND a.date = ?) AS today_out,
           l.lat, l.lng, l.accuracy, l.at AS located_at
         FROM staff s LEFT JOIN projects pr ON pr.id = s.project_id
         LEFT JOIN staff_locations l ON l.id = (SELECT id FROM staff_locations WHERE staff_id = s.id ORDER BY at DESC LIMIT 1)
         WHERE s.active = 1`,
        [t, t, t]
      );
      res.json({
        items: rows.map((r) => ({ ...r, on_duty: !!(r.today_in && !r.today_out) })),
        server_now: nowIso(),
      });
    })
  );

  router.get(
    '/staff/:id/locations',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const d = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
      // day boundaries in local time, converted to the UTC ISO instants the points are stored as
      const start = new Date(`${d}T00:00:00`).toISOString();
      const end = new Date(new Date(`${d}T00:00:00`).getTime() + 86400000).toISOString();
      const rows = await all('SELECT lat, lng, accuracy, at FROM staff_locations WHERE staff_id = ? AND at >= ? AND at < ? ORDER BY at', [id, start, end]);
      res.json({ date: d, points: rows });
    })
  );

  /* ===================================================================== */
  /*  STAFF APP  (phone + PIN)                                             */
  /* ===================================================================== */

  const staffRouter = express.Router();
  const publicStaff = (s) => ({
    id: s.id, name: s.name, phone: s.phone, designation: s.designation, staff_type: s.staff_type,
    project_id: s.project_id, consent_location: !!s.consent_location, share_location: !!s.share_location,
  });

  staffRouter.post(
    '/login',
    wrap(async (req, res) => {
      const phone = str(req.body.phone);
      const pin = String(req.body.pin || '');
      const s = phone && (await get('SELECT * FROM staff WHERE phone = ?', [phone]));
      if (!s || !s.pin_hash || !(await bcrypt.compare(pin, s.pin_hash))) return res.status(401).json({ error: 'Wrong phone number or PIN' });
      if (!s.active) return res.status(401).json({ error: 'This account is disabled. Contact the office.' });
      res.json({ token: signStaff(s), staff: publicStaff(s), needs_consent: !s.consent_location });
    })
  );

  staffRouter.use(requireStaffAuth);

  async function todayFor(staffId) {
    return get('SELECT * FROM attendance WHERE staff_id = ? AND date = ?', [staffId, todayStr()]);
  }
  const withState = (att) => {
    const on_duty = !!(att && att.check_in_at && !att.check_out_at);
    return { attendance: att || null, on_duty, checked_in: !!(att && att.check_in_at), checked_out: !!(att && att.check_out_at) };
  };

  staffRouter.get(
    '/me',
    wrap(async (req, res) => {
      const company = await get("SELECT value FROM settings WHERE key = 'company_name'");
      res.json({
        staff: publicStaff(req.staff),
        company_name: company?.value || 'WayOne Technologies',
        today: withState(await todayFor(req.staff.id)),
        track: await trackWindow(),
      });
    })
  );

  staffRouter.post(
    '/consent',
    wrap(async (req, res) => {
      const accept = req.body.accept === true || req.body.accept === 'true';
      await run('UPDATE staff SET consent_location = ?, consent_at = CURRENT_TIMESTAMP, share_location = ? WHERE id = ?', [accept ? 1 : 0, accept ? 1 : 0, req.staff.id]);
      res.json({ ok: true, consent_location: accept });
    })
  );

  staffRouter.post(
    '/share',
    wrap(async (req, res) => {
      const on = req.body.on === true || req.body.on === 'true';
      if (on && !req.staff.consent_location) throw bad('Please accept location sharing first');
      await run('UPDATE staff SET share_location = ? WHERE id = ?', [on ? 1 : 0, req.staff.id]);
      res.json({ ok: true, share_location: on });
    })
  );

  staffRouter.post(
    '/pin',
    wrap(async (req, res) => {
      const next = String(req.body.new_pin || '');
      if (!/^\d{4,6}$/.test(next)) throw bad('New PIN must be 4 to 6 digits');
      if (!(await bcrypt.compare(String(req.body.current_pin || ''), req.staff.pin_hash))) throw bad('Current PIN is wrong');
      await run('UPDATE staff SET pin_hash = ? WHERE id = ?', [await bcrypt.hash(next, 10), req.staff.id]);
      res.json({ ok: true });
    })
  );

  staffRouter.get('/today', wrap(async (req, res) => res.json(withState(await todayFor(req.staff.id)))));

  staffRouter.post(
    '/check-in',
    wrap(async (req, res) => {
      const existing = await todayFor(req.staff.id);
      if (existing && existing.check_in_at) throw bad('You already checked in today');
      const projectId = idOrNull(req.body.project_id) || req.staff.project_id;
      await run(
        `INSERT INTO attendance (staff_id, date, status, check_in_at, check_in_lat, check_in_lng, check_in_acc, project_id, source)
         VALUES (?,?,'present',?,?,?,?,?, 'staff')
         ON CONFLICT(staff_id, date) DO UPDATE SET status='present', check_in_at=excluded.check_in_at, check_in_lat=excluded.check_in_lat, check_in_lng=excluded.check_in_lng, check_in_acc=excluded.check_in_acc, project_id=excluded.project_id, updated_at=CURRENT_TIMESTAMP`,
        [req.staff.id, todayStr(), nowIso(), coord(req.body.lat), coord(req.body.lng), coord(req.body.accuracy), projectId]
      );
      await maybePing(req.staff, req.body);
      res.json(withState(await todayFor(req.staff.id)));
    })
  );

  staffRouter.post(
    '/check-out',
    wrap(async (req, res) => {
      const existing = await todayFor(req.staff.id);
      if (!existing || !existing.check_in_at) throw bad('You have not checked in today');
      if (existing.check_out_at) throw bad('You already checked out today');
      await run('UPDATE attendance SET check_out_at=?, check_out_lat=?, check_out_lng=?, check_out_acc=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [
        nowIso(), coord(req.body.lat), coord(req.body.lng), coord(req.body.accuracy), existing.id,
      ]);
      await maybePing(req.staff, req.body);
      res.json(withState(await todayFor(req.staff.id)));
    })
  );

  staffRouter.get(
    '/attendance',
    wrap(async (req, res) => {
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayStr().slice(0, 7);
      const rows = await all('SELECT a.*, pr.name AS project_name FROM attendance a LEFT JOIN projects pr ON pr.id = a.project_id WHERE a.staff_id = ? AND a.date LIKE ? ORDER BY a.date DESC', [req.staff.id, `${month}%`]);
      const present = rows.filter((r) => ['present', 'half_day'].includes(r.status)).length;
      res.json({ month, items: rows, summary: { present, leave: rows.filter((r) => r.status === 'leave').length, absent: rows.filter((r) => r.status === 'absent').length } });
    })
  );

  const nowHM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  async function trackWindow() {
    const f = await get("SELECT value FROM settings WHERE key = 'track_from'");
    const t = await get("SELECT value FROM settings WHERE key = 'track_to'");
    return { from: f?.value || '08:30', to: t?.value || '19:00' };
  }

  // Record a location point only while the staff member is on duty (checked in, not out today)
  // AND inside the configured working-hours window. Enforced on the server, not just the app.
  async function maybePing(staff, body) {
    const lat = coord(body.lat);
    const lng = coord(body.lng);
    if (lat == null || lng == null) return;
    const att = await get('SELECT check_in_at, check_out_at FROM attendance WHERE staff_id = ? AND date = ?', [staff.id, todayStr()]);
    if (!att || !att.check_in_at || att.check_out_at) return; // not on duty -> ignore
    const w = await trackWindow();
    const hm = nowHM();
    if (hm < w.from || hm > w.to) return; // outside working hours -> ignore
    await run('INSERT INTO staff_locations (staff_id, at, lat, lng, accuracy) VALUES (?,?,?,?,?)', [staff.id, nowIso(), lat, lng, coord(body.accuracy)]);
    await run('DELETE FROM staff_locations WHERE staff_id = ? AND at < ?', [staff.id, new Date(Date.now() - 7 * 86400000).toISOString()]);
  }

  staffRouter.post(
    '/location',
    wrap(async (req, res) => {
      await maybePing(req.staff, req.body);
      res.json({ ok: true, sharing: !!(req.staff.consent_location && req.staff.share_location) });
    })
  );

  staffRouter.get(
    '/tasks',
    wrap(async (req, res) => {
      const rows = await all("SELECT t.*, pr.name AS project_name FROM staff_tasks t LEFT JOIN projects pr ON pr.id = t.project_id WHERE t.staff_id = ? ORDER BY t.status='done', t.due_date IS NULL, t.due_date, t.date DESC LIMIT 100", [req.staff.id]);
      res.json({ items: rows });
    })
  );

  staffRouter.post(
    '/tasks/:id/status',
    wrap(async (req, res) => {
      const status = oneOf(req.body.status, ['pending', 'in_progress', 'done'], 'status');
      const r = await run('UPDATE staff_tasks SET status=?, done_at=CASE WHEN ?=\'done\' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=? AND staff_id=?', [status, status, idOrNull(req.params.id), req.staff.id]);
      if (!r.changes) throw new HttpError(404, 'Task not found');
      res.json({ ok: true });
    })
  );

  staffRouter.get(
    '/leaves',
    wrap(async (req, res) => {
      const rows = await all('SELECT * FROM leave_requests WHERE staff_id = ? ORDER BY created_at DESC LIMIT 60', [req.staff.id]);
      res.json({ items: rows });
    })
  );

  staffRouter.post(
    '/leaves',
    wrap(async (req, res) => {
      const from = date(req.body.from_date, 'From date');
      const to = date(req.body.to_date, 'To date');
      if (to < from) throw bad('"To" date cannot be before "From" date');
      const type = oneOf(req.body.type, ['casual', 'sick', 'unpaid', 'other'], 'leave type', 'casual');
      const r = await run('INSERT INTO leave_requests (staff_id, from_date, to_date, days, type, reason) VALUES (?,?,?,?,?,?)', [
        req.staff.id, from, to, daysBetween(from, to), type, str(req.body.reason),
      ]);
      res.status(201).json({ id: r.id });
    })
  );

  staffRouter.post(
    '/leaves/:id/cancel',
    wrap(async (req, res) => {
      const r = await run("UPDATE leave_requests SET status='cancelled' WHERE id=? AND staff_id=? AND status='pending'", [idOrNull(req.params.id), req.staff.id]);
      if (!r.changes) throw bad('Only pending requests can be cancelled');
      res.json({ ok: true });
    })
  );

  return staffRouter;
};
