/**
 * Service operations: data-recovery job cards, paid consultations (time fee),
 * service / goods invoices, and the trial balance report.
 */
const crypto = require('crypto');
const express = require('express');
const { run, get, all, getSetting } = require('./db');
const { requireAdmin } = require('./auth');
const stock = require('./stock');

module.exports = function attachServices(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, resolveParty, PAYMENT_MODES, IN_COMPANY } = h;
  const checkAccount = require('./bankcheck')(h);
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));

  async function nextNumber(table, prefix) {
    const r = await get(`SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM ${table}`);
    return { seq: r.n, number: `${prefix}-${String(r.n).padStart(4, '0')}` };
  }

  /** Each series (WayOne's INV, or a project's own prefix) keeps its own running number, so the tracks never mix */
  async function nextInvoiceNumber(series) {
    const r = await get('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM invoices WHERE series = ?', [series]);
    return { seq: r.n, number: `${series}-${String(r.n).padStart(4, '0')}` };
  }

  /** The numbering series for an invoice: the project's prefix, or WayOne's INV */
  async function seriesFor(projectId) {
    if (!projectId) return 'INV';
    const p = await get('SELECT invoice_prefix FROM projects WHERE id = ?', [projectId]);
    if (!p || !p.invoice_prefix) throw bad('Set an invoice prefix for this project first (project page → Invoice setup)');
    return p.invoice_prefix;
  }

  async function categoryIdByName(name) {
    const c = await get("SELECT id FROM categories WHERE name = ? AND kind = 'income'", [name]);
    return c ? c.id : null;
  }

  async function partyFor(body, type = 'client') {
    // reuse an existing party, or create one from the customer name
    if (idOrNull(body.party_id)) return resolveParty({ party_id: body.party_id });
    const name = str(body.customer_name);
    if (!name) return null;
    const id = await resolveParty({ party_name: name, party_type: type });
    if (str(body.customer_phone)) await run('UPDATE parties SET phone = COALESCE(phone, ?) WHERE id = ?', [str(body.customer_phone), id]);
    return id;
  }

  /* ============================== settings ============================== */

  const PUBLIC_KEYS = [
    'company_name', 'currency', 'company_address', 'company_phone', 'company_email', 'company_gstin',
    'consult_rate_amount', 'consult_rate_minutes', 'invoice_terms', 'jobcard_terms', 'quote_terms', 'track_from', 'track_to',
  ];

  router.get(
    '/settings',
    wrap(async (req, res) => {
      const rows = await all(`SELECT key, value FROM settings WHERE key IN (${PUBLIC_KEYS.map(() => '?').join(',')})`, PUBLIC_KEYS);
      res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
    })
  );

  router.put(
    '/settings',
    requireAdmin,
    wrap(async (req, res) => {
      const b = req.body || {};
      if ('currency' in b && !/^[A-Z]{3}$/.test(String(b.currency || ''))) throw bad('Currency must be a 3-letter code like INR');
      if ('company_name' in b && !str(b.company_name)) throw bad('Company name is required');
      if ('consult_rate_amount' in b && !(num(b.consult_rate_amount, -1) >= 0)) throw bad('Consultation rate must be a valid amount');
      if ('consult_rate_minutes' in b && !(parseInt(b.consult_rate_minutes, 10) >= 1)) throw bad('Consultation block must be at least 1 minute');
      for (const k of ['track_from', 'track_to']) if (k in b && !/^\d{2}:\d{2}$/.test(String(b[k] || ''))) throw bad('Tracking time must be in HH:MM format');
      for (const k of PUBLIC_KEYS) {
        if (k in b) await run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, String(b[k] ?? '').trim()]);
      }
      res.json({ ok: true });
    })
  );

  /* ============================== job cards ============================== */

  const JOB_STATUSES = ['received', 'diagnosing', 'in_progress', 'waiting_approval', 'completed', 'delivered', 'not_recoverable', 'cancelled'];

  const JOB_SELECT = `
    SELECT j.*, pr.name AS project_name,
      COALESCE((SELECT SUM(amount) FROM transactions WHERE job_card_id = j.id AND type = 'income'), 0) AS paid,
      (SELECT id FROM invoices WHERE job_card_id = j.id AND status != 'cancelled' ORDER BY id DESC LIMIT 1) AS invoice_id,
      (SELECT number FROM invoices WHERE job_card_id = j.id AND status != 'cancelled' ORDER BY id DESC LIMIT 1) AS invoice_number
    FROM job_cards j LEFT JOIN projects pr ON pr.id = j.project_id`;

  router.get(
    '/job-cards',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (req.query.status === 'open') where.push("j.status NOT IN ('delivered','cancelled','not_recoverable')");
      else if (JOB_STATUSES.includes(req.query.status)) {
        where.push('j.status = ?');
        params.push(req.query.status);
      }
      const q = str(req.query.q);
      if (q) {
        where.push('(j.number LIKE ? OR j.customer_name LIKE ? OR j.customer_phone LIKE ? OR j.device_type LIKE ? OR j.brand LIKE ? OR j.serial_no LIKE ?)');
        params.push(...Array(6).fill(`%${q}%`));
      }
      const rows = await all(`${JOB_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY j.id DESC LIMIT 500`, params);
      const counts = await all('SELECT status, COUNT(*) AS c FROM job_cards GROUP BY status');
      res.json({ items: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.c])) });
    })
  );

  router.get(
    '/job-cards/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const job = await get(`${JOB_SELECT} WHERE j.id = ?`, [id]);
      if (!job) throw new HttpError(404, 'Job card not found');
      const payments = await all(
        `SELECT t.id, t.date, t.amount, t.payment_mode, t.reference, t.description, t.invoice_id FROM transactions t
         WHERE t.job_card_id = ? ORDER BY t.date, t.id`,
        [id]
      );
      const invoices = await all('SELECT id, number, date, total, status FROM invoices WHERE job_card_id = ? ORDER BY id DESC', [id]);
      res.json({ ...job, payments, invoices });
    })
  );

  async function jobFields(body) {
    const customer = str(body.customer_name);
    if (!customer) throw bad('Customer name is required');
    if (!str(body.device_type)) throw bad('Device type is required');
    const projectId = idOrNull(body.project_id);
    return {
      received_date: date(body.received_date, 'Received date'),
      party_id: await partyFor(body),
      customer_name: customer,
      customer_phone: str(body.customer_phone),
      customer_email: str(body.customer_email),
      customer_address: str(body.customer_address),
      device_type: str(body.device_type),
      brand: str(body.brand),
      model: str(body.model),
      capacity: str(body.capacity),
      serial_no: str(body.serial_no),
      condition: str(body.condition),
      problem: str(body.problem),
      data_required: str(body.data_required),
      accessories: str(body.accessories),
      estimated_cost: body.estimated_cost === '' || body.estimated_cost == null ? 0 : money(body.estimated_cost, 'Estimated cost', { allowZero: true }),
      expected_date: date(body.expected_date, 'Expected date', false),
      status: oneOf(body.status, JOB_STATUSES, 'status', 'received'),
      technician: str(body.technician),
      notes: str(body.notes),
      project_id: projectId,
    };
  }

  router.post(
    '/job-cards',
    wrap(async (req, res) => {
      const f = await jobFields(req.body);
      const { seq, number } = await nextNumber('job_cards', 'JC');
      const cols = Object.keys(f);
      const r = await run(
        `INSERT INTO job_cards (seq, number, ${cols.join(', ')}, created_by) VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?)`,
        [seq, number, ...Object.values(f), req.user.id]
      );
      // optional advance taken at intake
      const adv = num(req.body.advance_amount);
      if (adv > 0) await recordJobPayment(r.id, { amount: adv, date: f.received_date, payment_mode: req.body.advance_mode, bank_account_id: req.body.advance_bank_account_id }, req.user.id);
      res.status(201).json({ id: r.id, number });
    })
  );

  router.put(
    '/job-cards/:id',
    wrap(async (req, res) => {
      const f = await jobFields(req.body);
      const cols = Object.keys(f);
      const r = await run(`UPDATE job_cards SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
        ...Object.values(f),
        idOrNull(req.params.id),
      ]);
      if (!r.changes) throw new HttpError(404, 'Job card not found');
      res.json({ ok: true });
    })
  );

  router.patch(
    '/job-cards/:id/status',
    wrap(async (req, res) => {
      const status = oneOf(req.body.status, JOB_STATUSES, 'status');
      const delivered = status === 'delivered' ? date(req.body.delivered_date, 'Delivered date', false) || todayStr() : null;
      await run('UPDATE job_cards SET status = ?, delivered_date = COALESCE(?, delivered_date), updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
        status,
        delivered,
        idOrNull(req.params.id),
      ]);
      res.json({ ok: true });
    })
  );

  async function recordJobPayment(jobId, body, userId) {
    const job = await get('SELECT * FROM job_cards WHERE id = ?', [jobId]);
    if (!job) throw new HttpError(404, 'Job card not found');
    const mode = oneOf(body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
    const accountId = await checkAccount({ mode, accountId: body.bank_account_id, projectId: job.project_id, direction: 'in' });
    const r = await run(
      `INSERT INTO transactions (type, date, amount, project_id, category_id, party_id, payment_mode, bank_account_id, reference, description, created_by, job_card_id)
       VALUES ('income', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        date(body.date, 'Date'),
        money(body.amount, 'Amount'),
        job.project_id,
        await categoryIdByName('Data Recovery Service'),
        job.party_id,
        mode,
        accountId,
        str(body.reference),
        str(body.notes) || `Advance – ${job.number} (${job.device_type})`,
        userId,
        jobId,
      ]
    );
    return r.id;
  }

  router.post(
    '/job-cards/:id/payments',
    wrap(async (req, res) => {
      const id = await recordJobPayment(idOrNull(req.params.id), req.body, req.user.id);
      res.status(201).json({ id });
    })
  );

  router.delete(
    '/job-cards/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const used = await get('SELECT COUNT(*) AS c FROM transactions WHERE job_card_id = ?', [id]);
      if (used.c) throw bad('This job card has payments. Delete those entries first, or mark the job as cancelled.');
      await run('DELETE FROM job_cards WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  /* ============================ consultations ============================ */

  function consultState(c, nowMs = Date.now()) {
    let elapsed = c.accumulated_seconds || 0;
    if (c.status === 'running' && c.resumed_at) elapsed += Math.max(0, Math.floor((nowMs - Date.parse(c.resumed_at)) / 1000));
    const block = Math.max(1, c.rate_minutes) * 60;
    const planned = c.planned_minutes ? c.planned_minutes * 60 : null;
    const billable = planned ? Math.max(elapsed, planned) : elapsed;
    const blocks = billable > 0 ? Math.ceil(billable / block) : 0;
    const charge = round2(blocks * c.rate_amount);
    return {
      ...c,
      elapsed_seconds: elapsed,
      remaining_seconds: planned != null ? planned - elapsed : null,
      blocks,
      charge,
      final_amount: c.amount != null ? c.amount : charge,
      server_now: new Date(nowMs).toISOString(),
    };
  }

  const CONSULT_SELECT = `SELECT c.*, inv.number AS invoice_number FROM consultations c LEFT JOIN invoices inv ON inv.id = c.invoice_id`;

  router.get(
    '/consultations',
    wrap(async (req, res) => {
      const where = [];
      if (req.query.status === 'active') where.push("c.status IN ('ready','running','paused')");
      else if (req.query.status === 'finished') where.push("c.status = 'finished'");
      else if (req.query.status === 'unbilled') where.push("c.status = 'finished' AND c.invoice_id IS NULL");
      const rows = await all(`${CONSULT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.id DESC LIMIT 300`);
      const now = Date.now();
      res.json(rows.map((r) => consultState(r, now)));
    })
  );

  async function loadConsult(id) {
    const c = await get(`${CONSULT_SELECT} WHERE c.id = ?`, [idOrNull(id)]);
    if (!c) throw new HttpError(404, 'Consultation not found');
    return c;
  }

  router.get(
    '/consultations/:id',
    wrap(async (req, res) => res.json(consultState(await loadConsult(req.params.id))))
  );

  router.post(
    '/consultations',
    wrap(async (req, res) => {
      const b = req.body;
      const customer = str(b.customer_name);
      if (!customer) throw bad('Client name is required');
      const rateAmount = b.rate_amount === '' || b.rate_amount == null ? num(await getSetting('consult_rate_amount'), 100) : money(b.rate_amount, 'Rate', { allowZero: true });
      const rateMinutes = parseInt(b.rate_minutes, 10) || parseInt(await getSetting('consult_rate_minutes'), 10) || 10;
      const planned = b.planned_minutes ? parseInt(b.planned_minutes, 10) : null;
      if (planned !== null && !(planned > 0)) throw bad('Fixed time must be at least 1 minute');
      const { seq, number } = await nextNumber('consultations', 'CS');
      const now = new Date().toISOString();
      const start = !!b.start;
      const r = await run(
        `INSERT INTO consultations (seq, number, party_id, customer_name, customer_phone, topic, rate_amount, rate_minutes, planned_minutes, status, started_at, resumed_at, notes, created_by, display_token)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          seq, number, await partyFor(b), customer, str(b.customer_phone), str(b.topic), rateAmount, rateMinutes, planned,
          start ? 'running' : 'ready', start ? now : null, start ? now : null, str(b.notes), req.user.id, crypto.randomBytes(12).toString('hex'),
        ]
      );
      res.status(201).json({ id: r.id, number });
    })
  );

  router.post(
    '/consultations/:id/:action(start|pause|resume|finish|reopen|extend)',
    wrap(async (req, res) => {
      const c = await loadConsult(req.params.id);
      const now = new Date().toISOString();
      const st = consultState(c);
      const action = req.params.action;
      if (action === 'start' || action === 'resume') {
        if (!['ready', 'paused'].includes(c.status)) throw bad('Session is not paused');
        await run("UPDATE consultations SET status='running', started_at=COALESCE(started_at, ?), resumed_at=? WHERE id=?", [now, now, c.id]);
      } else if (action === 'pause') {
        if (c.status !== 'running') throw bad('Session is not running');
        await run("UPDATE consultations SET status='paused', accumulated_seconds=?, resumed_at=NULL WHERE id=?", [st.elapsed_seconds, c.id]);
      } else if (action === 'finish') {
        if (c.status === 'finished') throw bad('Session already finished');
        const amount = req.body.amount === '' || req.body.amount == null ? st.charge : money(req.body.amount, 'Amount', { allowZero: true });
        await run("UPDATE consultations SET status='finished', accumulated_seconds=?, resumed_at=NULL, ended_at=?, amount=?, notes=COALESCE(?, notes) WHERE id=?", [
          st.elapsed_seconds, now, amount, str(req.body.notes), c.id,
        ]);
      } else if (action === 'reopen') {
        if (c.status !== 'finished' || c.invoice_id) throw bad('Only un-invoiced finished sessions can be reopened');
        await run("UPDATE consultations SET status='paused', ended_at=NULL, amount=NULL WHERE id=?", [c.id]);
      } else if (action === 'extend') {
        const add = parseInt(req.body.minutes, 10);
        if (!(add > 0)) throw bad('Minutes to add must be positive');
        await run('UPDATE consultations SET planned_minutes = COALESCE(planned_minutes, 0) + ? WHERE id = ?', [add, c.id]);
      }
      res.json(consultState(await loadConsult(c.id)));
    })
  );

  router.put(
    '/consultations/:id',
    wrap(async (req, res) => {
      const c = await loadConsult(req.params.id);
      const b = req.body;
      await run('UPDATE consultations SET customer_name=?, customer_phone=?, topic=?, notes=?, amount=? WHERE id=?', [
        str(b.customer_name) || c.customer_name,
        str(b.customer_phone),
        str(b.topic),
        str(b.notes),
        c.status === 'finished' && b.amount !== '' && b.amount != null ? money(b.amount, 'Amount', { allowZero: true }) : c.amount,
        c.id,
      ]);
      res.json(consultState(await loadConsult(c.id)));
    })
  );

  router.delete(
    '/consultations/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const c = await loadConsult(req.params.id);
      if (c.invoice_id) throw bad('This session is invoiced. Delete or cancel the invoice first.');
      await run('DELETE FROM consultations WHERE id = ?', [c.id]);
      res.json({ ok: true });
    })
  );

  /* =============================== invoices =============================== */

  const INVOICE_SELECT = `
    SELECT i.*, pr.name AS project_name, c.name AS category_name, jc.number AS job_card_number, cs.number AS consultation_number,
      COALESCE((SELECT SUM(amount) FROM transactions WHERE invoice_id = i.id AND type = 'income'), 0) AS paid
    FROM invoices i
    LEFT JOIN projects pr ON pr.id = i.project_id
    LEFT JOIN categories c ON c.id = i.category_id
    LEFT JOIN job_cards jc ON jc.id = i.job_card_id
    LEFT JOIN consultations cs ON cs.id = i.consultation_id`;

  const decorateInvoice = (i) => {
    const balance = round2(i.total - i.paid);
    let payment_status = 'unpaid';
    if (i.status === 'cancelled') payment_status = 'cancelled';
    else if (balance <= 0.004) payment_status = 'paid';
    else if (i.paid > 0) payment_status = 'partial';
    else if (i.due_date && i.due_date < todayStr()) payment_status = 'overdue';
    return { ...i, balance: Math.max(balance, 0), payment_status };
  };

  router.get(
    '/invoices',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (req.query.kind === 'service' || req.query.kind === 'goods') {
        where.push('i.kind = ?');
        params.push(req.query.kind);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '')) {
        where.push('i.date >= ?');
        params.push(req.query.from);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '')) {
        where.push('i.date <= ?');
        params.push(req.query.to);
      }
      const q = str(req.query.q);
      if (q) {
        where.push('(i.number LIKE ? OR i.customer_name LIKE ? OR i.customer_phone LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      let rows = (await all(`${INVOICE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.date DESC, i.id DESC LIMIT 1000`, params)).map(decorateInvoice);
      const st = req.query.payment_status;
      if (st === 'due') rows = rows.filter((r) => ['unpaid', 'partial', 'overdue'].includes(r.payment_status));
      else if (st) rows = rows.filter((r) => r.payment_status === st);
      const live = rows.filter((r) => r.status !== 'cancelled');
      res.json({
        items: rows,
        totals: {
          count: live.length,
          total: round2(live.reduce((s, r) => s + r.total, 0)),
          paid: round2(live.reduce((s, r) => s + r.paid, 0)),
          balance: round2(live.reduce((s, r) => s + r.balance, 0)),
        },
      });
    })
  );

  router.get(
    '/invoices/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const inv = await get(`${INVOICE_SELECT} WHERE i.id = ?`, [id]);
      if (!inv) throw new HttpError(404, 'Invoice not found');
      const items = await all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position, id', [id]);
      const payments = await all(
        `SELECT t.id, t.date, t.amount, t.payment_mode, t.reference, t.description, u.name AS created_by_name
         FROM transactions t LEFT JOIN users u ON u.id = t.created_by WHERE t.invoice_id = ? ORDER BY t.date, t.id`,
        [id]
      );
      // project invoices print the project's own title, logo and details; include_in_company decides the "Powered by" line
      const branding = inv.project_id
        ? await get(
            `SELECT COALESCE(p.include_in_company, 1) AS include_in_company, p.invoice_title, p.invoice_logo, p.invoice_address, p.invoice_gstin, p.invoice_terms,
               ba.name AS pay_account_name, ba.bank_name AS pay_bank_name, ba.account_number AS pay_account_number, ba.ifsc AS pay_ifsc, ba.branch AS pay_branch
             FROM projects p LEFT JOIN bank_accounts ba ON ba.id = p.invoice_bank_account_id WHERE p.id = ?`,
            [inv.project_id]
          )
        : null;
      res.json({ ...decorateInvoice(inv), items, payments, branding });
    })
  );

  async function invoiceFields(body) {
    const kind = oneOf(body.kind, ['service', 'goods'], 'invoice type');
    const customer = str(body.customer_name);
    if (!customer) throw bad('Customer name is required');
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = rawItems
      .filter((it) => str(it.description))
      .map((it, i) => {
        const qty = num(it.qty, 1);
        const rate = num(it.rate, 0);
        const tax = num(it.tax_rate, 0);
        if (qty <= 0) throw bad(`Line ${i + 1}: quantity must be more than 0`);
        if (rate < 0 || tax < 0 || tax > 100) throw bad(`Line ${i + 1}: check rate and tax %`);
        return { position: i, item_id: idOrNull(it.item_id), description: str(it.description), hsn: str(it.hsn), qty, unit: str(it.unit), rate, tax_rate: tax, amount: round2(qty * rate) };
      });
    if (!items.length) throw bad('Add at least one line item');
    const subtotal = round2(items.reduce((s, it) => s + it.amount, 0));
    const tax_total = round2(items.reduce((s, it) => s + (it.amount * it.tax_rate) / 100, 0));
    const discount = body.discount === '' || body.discount == null ? 0 : money(body.discount, 'Discount', { allowZero: true });
    const total = round2(subtotal + tax_total - discount);
    if (total < 0) throw bad('Discount is more than the invoice amount');

    const projectId = idOrNull(body.project_id);
    if (projectId && !(await get('SELECT id FROM projects WHERE id = ?', [projectId]))) throw bad('Selected project no longer exists');
    let categoryId = idOrNull(body.category_id);
    if (categoryId) {
      const c = await get('SELECT kind FROM categories WHERE id = ?', [categoryId]);
      if (!c || c.kind !== 'income') throw bad('Choose an income category');
    } else {
      const head = body.job_card_id ? 'Data Recovery Service' : body.consultation_id ? 'Consultation Fees' : kind === 'goods' ? 'Product Sales' : 'Service Charges';
      categoryId = await categoryIdByName(head);
    }

    const invoiceDate = date(body.date, 'Invoice date');
    const due = date(body.due_date, 'Due date', false);
    if (due && due < invoiceDate) throw bad('Due date cannot be before the invoice date');

    return {
      fields: {
        kind, date: invoiceDate, due_date: due, party_id: await partyFor(body),
        customer_name: customer, customer_phone: str(body.customer_phone), customer_email: str(body.customer_email),
        customer_address: str(body.customer_address), customer_gstin: str(body.customer_gstin),
        project_id: projectId, category_id: categoryId,
        job_card_id: idOrNull(body.job_card_id), consultation_id: idOrNull(body.consultation_id),
        subtotal, tax_total, discount, total, notes: str(body.notes), terms: str(body.terms),
      },
      items,
    };
  }

  async function saveItems(invoiceId, items) {
    await run('DELETE FROM invoice_items WHERE invoice_id = ?', [invoiceId]);
    for (const it of items) {
      await run('INSERT INTO invoice_items (invoice_id, position, item_id, description, hsn, qty, unit, rate, tax_rate, amount) VALUES (?,?,?,?,?,?,?,?,?,?)', [
        invoiceId, it.position, it.item_id || null, it.description, it.hsn, it.qty, it.unit, it.rate, it.tax_rate, it.amount,
      ]);
    }
  }

  /** Goods invoices reduce stock; service invoices never touch it. */
  async function syncInvoiceStock(inv, items) {
    if (inv.kind === 'goods' && inv.status !== 'cancelled') {
      await stock.setMovements({ refType: 'invoice', refId: inv.id, type: 'sale', date: inv.date, direction: -1, lines: items });
    } else {
      await stock.clearMovements('invoice', inv.id);
    }
  }

  async function addInvoicePayment(inv, body, userId) {
    const amount = money(body.amount, 'Amount');
    const mode = oneOf(body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
    const accountId = await checkAccount({ mode, accountId: body.bank_account_id, projectId: inv.project_id, direction: 'in' });
    const r = await run(
      `INSERT INTO transactions (type, date, amount, project_id, category_id, party_id, payment_mode, bank_account_id, reference, description, created_by, invoice_id, job_card_id)
       VALUES ('income', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        date(body.date, 'Payment date'), amount, inv.project_id, inv.category_id, inv.party_id,
        mode, accountId, str(body.reference),
        str(body.notes) || `Payment for ${inv.number} – ${inv.customer_name}`, userId, inv.id, inv.job_card_id,
      ]
    );
    return r.id;
  }

  router.post(
    '/invoices',
    wrap(async (req, res) => {
      const { fields, items } = await invoiceFields(req.body);
      const series = await seriesFor(fields.project_id);
      const { seq, number } = await nextInvoiceNumber(series);
      const cols = Object.keys(fields);
      const r = await run(
        `INSERT INTO invoices (seq, number, series, ${cols.join(', ')}, created_by) VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')}, ?)`,
        [seq, number, series, ...Object.values(fields), req.user.id]
      );
      await saveItems(r.id, items);
      await syncInvoiceStock({ id: r.id, kind: fields.kind, date: fields.date, status: 'issued' }, items);

      // link earlier job-card advances to this invoice, and the consultation session
      if (fields.job_card_id) await run('UPDATE transactions SET invoice_id = ? WHERE job_card_id = ? AND invoice_id IS NULL', [r.id, fields.job_card_id]);
      if (fields.consultation_id) await run('UPDATE consultations SET invoice_id = ? WHERE id = ?', [r.id, fields.consultation_id]);

      // optional payment received right away
      if (num(req.body.payment_amount) > 0) {
        const inv = await get('SELECT * FROM invoices WHERE id = ?', [r.id]);
        await addInvoicePayment(inv, { amount: req.body.payment_amount, date: fields.date, payment_mode: req.body.payment_mode, bank_account_id: req.body.payment_bank_account_id, reference: req.body.payment_reference }, req.user.id);
      }
      res.status(201).json({ id: r.id, number });
    })
  );

  router.put(
    '/invoices/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const existing = await get('SELECT * FROM invoices WHERE id = ?', [id]);
      if (!existing) throw new HttpError(404, 'Invoice not found');
      // the number belongs to the project's series, so an issued invoice stays with its project
      if ((idOrNull(req.body.project_id) || null) !== (existing.project_id || null)) {
        throw bad('The project of an issued invoice cannot be changed. Create a new invoice for that project instead');
      }
      const { fields, items } = await invoiceFields({ ...req.body, job_card_id: existing.job_card_id, consultation_id: existing.consultation_id });
      const cols = Object.keys(fields);
      await run(`UPDATE invoices SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(fields), id]);
      await saveItems(id, items);
      await syncInvoiceStock({ id, kind: fields.kind, date: fields.date, status: existing.status }, items);
      // keep linked payments in the right project / category
      await run('UPDATE transactions SET project_id = ?, category_id = ?, party_id = ? WHERE invoice_id = ?', [fields.project_id, fields.category_id, fields.party_id, id]);
      res.json({ ok: true });
    })
  );

  router.post(
    '/invoices/:id/payments',
    wrap(async (req, res) => {
      const inv = decorateInvoice(await get(`${INVOICE_SELECT} WHERE i.id = ?`, [idOrNull(req.params.id)]));
      if (!inv.id) throw new HttpError(404, 'Invoice not found');
      if (inv.status === 'cancelled') throw bad('Invoice is cancelled');
      if (num(req.body.amount) > inv.balance + 0.004) throw bad(`Amount is more than the balance due (${inv.balance})`);
      const id = await addInvoicePayment(inv, req.body, req.user.id);
      res.status(201).json({ id });
    })
  );

  router.post(
    '/invoices/:id/:action(cancel|restore)',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (req.params.action === 'cancel') {
        const paid = await get('SELECT COUNT(*) AS c FROM transactions WHERE invoice_id = ? AND job_card_id IS NULL', [id]);
        if (paid.c) throw bad('This invoice has payments. Delete the payments first.');
        await run("UPDATE invoices SET status = 'cancelled' WHERE id = ?", [id]);
        await run('UPDATE transactions SET invoice_id = NULL WHERE invoice_id = ?', [id]); // job-card payments stay with the job card
        await run('UPDATE consultations SET invoice_id = NULL WHERE invoice_id = ?', [id]);
        await stock.clearMovements('invoice', id); // cancelled sale returns stock
      } else {
        await run("UPDATE invoices SET status = 'issued' WHERE id = ?", [id]);
        const inv = await get('SELECT id, kind, date, status FROM invoices WHERE id = ?', [id]);
        const its = await all('SELECT item_id, qty, rate FROM invoice_items WHERE invoice_id = ?', [id]);
        await syncInvoiceStock(inv, its);
      }
      res.json({ ok: true });
    })
  );

  router.delete(
    '/invoices/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const inv = await get('SELECT * FROM invoices WHERE id = ?', [id]);
      if (!inv) throw new HttpError(404, 'Invoice not found');
      const paid = await get('SELECT COUNT(*) AS c FROM transactions WHERE invoice_id = ? AND job_card_id IS NULL', [id]);
      if (paid.c) throw bad('This invoice has payments. Delete the payments first, or cancel the invoice.');
      await run('UPDATE transactions SET invoice_id = NULL WHERE invoice_id = ?', [id]); // job-card advances stay with the job card
      await run('UPDATE consultations SET invoice_id = NULL WHERE invoice_id = ?', [id]);
      await stock.clearMovements('invoice', id);
      await run('DELETE FROM invoices WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  /* ============================ trial balance ============================ */

  const MODE_ACCOUNT = { cash: 'Cash in hand', bank: 'Bank account', upi: 'UPI / wallet', cheque: 'Cheques', card: 'Card', other: 'Other accounts' };

  router.get(
    '/reports/trial-balance',
    wrap(async (req, res) => {
      const asOf = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : todayStr();
      const scope = req.query.scope === 'separate' ? `NOT ${IN_COMPANY('t.')}` : IN_COMPANY('t.');
      const includeLoans = req.query.scope !== 'separate';

      const pl = await all(
        `SELECT t.type, COALESCE(c.name, 'Uncategorised') AS name, SUM(t.amount) AS total
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${scope} AND t.date <= ? GROUP BY t.type, c.name ORDER BY c.name`,
        [asOf]
      );
      const modeTx = await all(
        `SELECT t.payment_mode AS mode, SUM(CASE WHEN t.type='income' THEN t.amount ELSE -t.amount END) AS net
         FROM transactions t WHERE ${scope} AND t.date <= ? GROUP BY t.payment_mode`,
        [asOf]
      );
      // company cash comes from the money ledger (entries, loans, capital, shareholders, dues, assets, transfers), so it
      // matches the balance sheet and the account balances. Separate-project scope keeps its own entries-only view.
      const cash = {};
      if (includeLoans) {
        for (const m of await all('SELECT mode, SUM(in_amt - out_amt) AS net FROM money_ledger WHERE in_co = 1 AND date <= ? GROUP BY mode', [asOf]))
          cash[m.mode] = (cash[m.mode] || 0) + m.net;
      } else {
        for (const m of modeTx) cash[m.mode] = (cash[m.mode] || 0) + m.net;
      }

      // loans outstanding (principal less repayments); their cash is already in the ledger above
      let loanGiven = 0;
      let loanTaken = 0;
      if (includeLoans) {
        const loans = await all('SELECT direction, SUM(principal) AS p FROM loans WHERE date <= ? GROUP BY direction', [asOf]);
        for (const l of loans) {
          if (l.direction === 'given') loanGiven += l.p;
          else loanTaken += l.p;
        }
        const pays = await all(
          `SELECT l.direction, SUM(lp.amount) AS a FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id
           WHERE lp.date <= ? GROUP BY l.direction`,
          [asOf]
        );
        for (const p of pays) {
          if (p.direction === 'given') loanGiven -= p.a;
          else loanTaken -= p.a;
        }
      }
      const sepRecv = includeLoans ? round2((await get('SELECT COALESCE(SUM(due_amt), 0) AS v FROM separate_dues WHERE date <= ?', [asOf])).v) : 0;

      // every account as a debit-positive balance
      const rows = [];
      for (const [mode, bal] of Object.entries(cash)) if (Math.abs(bal) > 0.004) rows.push({ group: 'Cash & bank', name: MODE_ACCOUNT[mode] || mode, balance: bal });
      if (Math.abs(loanGiven) > 0.004) rows.push({ group: 'Loans & advances', name: 'Loans given (receivable)', balance: loanGiven });
      if (Math.abs(loanTaken) > 0.004) rows.push({ group: 'Loans & advances', name: 'Loans taken (payable)', balance: -loanTaken });
      if (Math.abs(sepRecv) > 0.004) rows.push({ group: 'Receivables', name: 'Due from separate projects', balance: sepRecv });
      for (const r of pl.filter((x) => x.type === 'income')) rows.push({ group: 'Income', name: r.name, balance: -r.total });
      for (const r of pl.filter((x) => x.type === 'expense')) rows.push({ group: 'Expenses', name: r.name, balance: r.total });

      const out = rows.map((r) => ({ ...r, debit: r.balance > 0 ? round2(r.balance) : 0, credit: r.balance < 0 ? round2(-r.balance) : 0 }));
      const totals = { debit: round2(out.reduce((s, r) => s + r.debit, 0)), credit: round2(out.reduce((s, r) => s + r.credit, 0)) };
      const income = pl.filter((x) => x.type === 'income').reduce((s, r) => s + r.total, 0);
      const expense = pl.filter((x) => x.type === 'expense').reduce((s, r) => s + r.total, 0);
      res.json({ as_of: asOf, rows: out, totals, profit: round2(income - expense) });
    })
  );

  /* ===================== public client view (no login) ===================== */

  const publicRouter = express.Router();
  publicRouter.get(
    '/consult/:token',
    wrap(async (req, res) => {
      const c = await get('SELECT * FROM consultations WHERE display_token = ?', [String(req.params.token)]);
      if (!c) throw new HttpError(404, 'Session not found');
      const s = consultState(c);
      res.json({
        number: s.number, customer_name: s.customer_name, topic: s.topic, status: s.status,
        rate_amount: s.rate_amount, rate_minutes: s.rate_minutes, planned_minutes: s.planned_minutes,
        elapsed_seconds: s.elapsed_seconds, remaining_seconds: s.remaining_seconds, charge: s.final_amount, server_now: s.server_now,
        company_name: await getSetting('company_name'), currency: await getSetting('currency'),
      });
    })
  );
  return publicRouter;
};
