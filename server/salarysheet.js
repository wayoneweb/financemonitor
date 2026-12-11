/**
 * Monthly salary sheet for one person:
 *   1. leave for the month (approve / reject)
 *   2. attendance for every day (present, half day, absent, leave, holiday, week off)
 *   3. verify: the pay is worked out here from attendance, leave and the pay rule
 *   4. record: saves the salary, adds the expense (tagged to the person's project) and keeps the breakdown
 * Pay rule:
 *   - monthly salary: pay falls by 1/days-in-month for each unpaid day. Unpaid = absent, not marked (past days),
 *     half a day for a half day, and leave beyond the paid-leave allowance. Holidays and week offs are paid.
 *   - daily wage: pay = daily wage x payable days (present + half days + paid leave + holidays + week offs).
 *   Bonus and other deductions are added by hand.
 */
const { run, get, all } = require('./db');

module.exports = function attachSalarySheet(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const checkAccount = require('./bankcheck')(h);
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
  const MONTH_RE = /^\d{4}-\d{2}$/;
  const pad = (n) => String(n).padStart(2, '0');

  const salaryCat = async () => {
    const c = await get("SELECT id FROM categories WHERE name = 'Staff Salary' AND kind = 'expense'");
    return c ? c.id : null;
  };

  function monthRange(month) {
    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    return { days, from: `${month}-01`, to: `${month}-${pad(days)}` };
  }

  // everything about one person's pay for one month; opts: paid_leave, bonus, other_deductions
  async function sheetFor(staff, month, opts = {}) {
    const { days: daysInMonth, from, to } = monthRange(month);
    const today = todayStr();
    const att = await all('SELECT * FROM attendance WHERE staff_id = ? AND date >= ? AND date <= ? ORDER BY date', [staff.id, from, to]);
    const byDate = Object.fromEntries(att.map((a) => [a.date, a]));
    const counts = { present: 0, half_day: 0, absent: 0, leave: 0, holiday: 0, week_off: 0, unmarked_past: 0, unmarked_future: 0 };
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${month}-${pad(d)}`;
      const a = byDate[ds];
      if (a) counts[a.status] += 1;
      else if (ds <= today) counts.unmarked_past += 1;
      else counts.unmarked_future += 1;
      days.push({ date: ds, id: a ? a.id : null, status: a ? a.status : null, note: a ? a.note || null : null });
    }
    const leaves = await all(
      'SELECT * FROM leave_requests WHERE staff_id = ? AND from_date <= ? AND to_date >= ? ORDER BY from_date',
      [staff.id, to, from]
    );

    const paidLeave = Math.min(Math.max(num(opts.paid_leave, 0), 0), counts.leave);
    const bonus = round2(num(opts.bonus, 0));
    const otherDeductions = round2(num(opts.other_deductions, 0));
    const monthly = staff.monthly_salary > 0;
    const basis = monthly ? 'monthly' : 'daily';
    const perDay = round2(monthly ? staff.monthly_salary / daysInMonth : staff.daily_wage);

    let gross;
    let autoDeductions;
    let payableDays;
    let unpaidDays = 0;
    if (monthly) {
      unpaidDays = counts.absent + counts.unmarked_past + 0.5 * counts.half_day + (counts.leave - paidLeave);
      gross = round2(staff.monthly_salary);
      autoDeductions = round2(unpaidDays * perDay);
      payableDays = daysInMonth - unpaidDays - counts.unmarked_future;
    } else {
      payableDays = counts.present + 0.5 * counts.half_day + paidLeave + counts.holiday + counts.week_off;
      gross = round2(perDay * payableDays);
      autoDeductions = 0;
    }
    const net = round2(gross - autoDeductions - otherDeductions + bonus);

    const warnings = [];
    if (counts.unmarked_past > 0) warnings.push(`${counts.unmarked_past} past day${counts.unmarked_past === 1 ? ' is' : 's are'} not marked. Mark them on the attendance days before recording.`);
    if (counts.unmarked_future > 0 && counts.unmarked_past + counts.present + counts.absent + counts.half_day + counts.leave > 0) {
      warnings.push(`The month is not finished: ${counts.unmarked_future} upcoming day${counts.unmarked_future === 1 ? '' : 's'} are not deducted yet.`);
    }
    if (net < 0) warnings.push('Net pay is negative. Reduce the deductions or check attendance.');

    return {
      month,
      days_in_month: daysInMonth,
      basis,
      per_day: perDay,
      counts,
      paid_leave: paidLeave,
      unpaid_days: round2(unpaidDays),
      payable_days: round2(payableDays),
      gross,
      auto_deductions: autoDeductions,
      other_deductions: otherDeductions,
      bonus,
      net,
      warnings,
      days,
      leaves,
    };
  }

  // Payroll list: one row per active staff member, using the same pay rule as the salary page
  router.get(
    '/payroll/overview',
    wrap(async (req, res) => {
      const month = MONTH_RE.test(req.query.month || '') ? req.query.month : todayStr().slice(0, 7);
      const staffList = await all(
        'SELECT s.*, pr.name AS project_name FROM staff s LEFT JOIN projects pr ON pr.id = s.project_id WHERE s.active = 1 ORDER BY s.name COLLATE NOCASE'
      );
      const pays = await all('SELECT * FROM salary_payments WHERE month = ?', [month]);
      const payBy = Object.fromEntries(pays.map((p) => [p.staff_id, p]));
      const items = [];
      for (const s of staffList) {
        const sh = await sheetFor(s, month, {});
        const c = sh.counts;
        items.push({
          staff_id: s.id,
          name: s.name,
          designation: s.designation,
          staff_type: s.staff_type,
          project_name: s.project_name,
          monthly_salary: s.monthly_salary,
          daily_wage: s.daily_wage,
          has_rate: s.monthly_salary > 0 || s.daily_wage > 0,
          basis: sh.basis,
          present: c.present,
          half_day: c.half_day,
          absent: c.absent,
          leave: c.leave,
          holiday: c.holiday + c.week_off,
          not_marked: c.unmarked_past,
          pending_leave: sh.leaves.filter((l) => l.status === 'pending').length,
          payable_days: sh.payable_days,
          unpaid_days: sh.unpaid_days,
          gross: sh.gross,
          net: sh.net,
          payment: payBy[s.id] || null,
        });
      }
      const paid = items.filter((i) => i.payment);
      const pending = items.filter((i) => !i.payment);
      res.json({
        month,
        days_in_month: monthRange(month).days,
        items,
        summary: {
          staff: items.length,
          paid: paid.length,
          paid_amount: round2(paid.reduce((t, i) => t + i.payment.net, 0)),
          pending: pending.length,
          pending_amount: round2(pending.reduce((t, i) => t + i.net, 0)),
          need_attendance: pending.filter((i) => i.not_marked > 0).length,
          need_rate: items.filter((i) => !i.has_rate).length,
          need_leave_review: items.filter((i) => i.pending_leave > 0).length,
        },
      });
    })
  );

  const staffOr404 = async (id) => {
    const s = await get('SELECT * FROM staff WHERE id = ?', [idOrNull(id)]);
    if (!s) throw new HttpError(404, 'Staff member not found');
    return s;
  };

  router.get(
    '/payroll/staff/:id/sheet',
    wrap(async (req, res) => {
      const staff = await staffOr404(req.params.id);
      const month = MONTH_RE.test(req.query.month || '') ? req.query.month : todayStr().slice(0, 7);
      const project = staff.project_id ? await get('SELECT name FROM projects WHERE id = ?', [staff.project_id]) : null;
      const payment = await get('SELECT * FROM salary_payments WHERE staff_id = ? AND month = ?', [staff.id, month]);
      const sheet = await sheetFor(staff, month, req.query);
      res.json({
        staff: { id: staff.id, name: staff.name, designation: staff.designation, phone: staff.phone, staff_type: staff.staff_type, monthly_salary: staff.monthly_salary, daily_wage: staff.daily_wage, project_id: staff.project_id || null, project_name: project ? project.name : null },
        ...sheet,
        payment: payment || null,
      });
    })
  );

  router.post(
    '/payroll/staff/:id/record',
    wrap(async (req, res) => {
      const staff = await staffOr404(req.params.id);
      const b = req.body || {};
      if (!MONTH_RE.test(b.month || '')) throw bad('Month must be YYYY-MM');
      if (await get('SELECT id FROM salary_payments WHERE staff_id = ? AND month = ?', [staff.id, b.month])) throw bad('Salary for this month is already recorded');
      if (b.verified !== true) throw bad('Check the attendance and leave, then confirm before recording');
      const sheet = await sheetFor(staff, b.month, b);
      if (sheet.counts.unmarked_past > 0) throw bad(`${sheet.counts.unmarked_past} past day(s) are not marked. Mark attendance first.`);
      if (sheet.net < 0) throw bad('Net pay cannot be negative');
      const payDate = date(b.date, 'Payment date');
      const mode = oneOf(b.payment_mode, ['cash', 'bank', 'upi', 'cheque', 'card', 'other'], 'payment mode', 'bank');
      const projectName = staff.project_id ? (await get('SELECT name FROM projects WHERE id = ?', [staff.project_id]))?.name : null;

      // the expense goes to the person's project so the project's profit & loss includes it
      const accountId = await checkAccount({ mode, accountId: b.bank_account_id, projectId: staff.project_id || null, direction: 'out' });
      const tx = await run(
        `INSERT INTO transactions (type, date, amount, category_id, project_id, payment_mode, bank_account_id, description, created_by)
         VALUES ('expense', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [payDate, sheet.net, await salaryCat(), staff.project_id || null, mode, accountId, `Salary ${b.month} – ${staff.name}${projectName ? ` (${projectName})` : ''}`, req.user.id]
      );
      const breakdown = { ...sheet, days: undefined, leaves: undefined };
      const r = await run(
        `INSERT INTO salary_payments (staff_id, month, base, present_days, bonus, deductions, net, payment_mode, date, note, transaction_id, created_by, breakdown)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [staff.id, b.month, sheet.gross, sheet.payable_days, sheet.bonus, round2(sheet.auto_deductions + sheet.other_deductions), sheet.net, mode, payDate, str(b.note), tx.id, req.user.id, JSON.stringify(breakdown)]
      );
      res.status(201).json({ id: r.id, net: sheet.net });
    })
  );

  // printable slip: the recorded breakdown if the salary is recorded, otherwise a draft from the current sheet
  router.get(
    '/payroll/slip',
    wrap(async (req, res) => {
      const staff = await staffOr404(req.query.staff_id);
      const month = MONTH_RE.test(req.query.month || '') ? req.query.month : todayStr().slice(0, 7);
      const payment = await get('SELECT * FROM salary_payments WHERE staff_id = ? AND month = ?', [staff.id, month]);
      let breakdown;
      if (payment && payment.breakdown) breakdown = JSON.parse(payment.breakdown);
      else {
        const sheet = await sheetFor(staff, month, req.query);
        breakdown = { ...sheet, days: undefined, leaves: undefined };
      }
      const project = staff.project_id ? await get('SELECT name FROM projects WHERE id = ?', [staff.project_id]) : null;
      const company = await get("SELECT value FROM settings WHERE key = 'company_name'");
      const address = await get("SELECT value FROM settings WHERE key = 'company_address'");
      res.json({
        status: payment ? 'recorded' : 'draft',
        paid_on: payment ? payment.date : null,
        payment_mode: payment ? payment.payment_mode : null,
        month,
        project_name: project ? project.name : null,
        company_name: company?.value || 'WayOne Technologies',
        company_address: address?.value || '',
        staff: { name: staff.name, designation: staff.designation, phone: staff.phone, staff_type: staff.staff_type },
        breakdown,
        net: payment ? payment.net : breakdown.net,
      });
    })
  );
};
