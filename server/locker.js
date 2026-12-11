/**
 * Document locker: company licences, GST and tax certificates, registrations and subscriptions.
 * Each document has its expiry date, renewal amount and reminder window. Scans/photos are kept as
 * attachments (kind "locker"). A renewal can record the fee in the company books.
 */
const { run, get, all } = require('./db');

const CATEGORIES = {
  license: 'Licence',
  tax: 'Tax & GST',
  registration: 'Registration',
  certificate: 'Certificate',
  subscription: 'Subscription',
  insurance: 'Insurance',
  other: 'Other',
};

module.exports = function attachLocker(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr } = h;
  const checkAccount = require('./bankcheck')(h);
  const PAY_MODES = ['cash', 'bank', 'upi', 'cheque', 'card', 'other'];
  const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

  /** status from the expiry date: expired, due (inside the reminder window), ok, or no expiry */
  function statusOf(doc, today) {
    if (!doc.expires_on) return { status: 'no_expiry', days_left: null };
    const days = dayDiff(today, doc.expires_on);
    if (days < 0) return { status: 'expired', days_left: days };
    if (days <= doc.remind_days) return { status: 'due', days_left: days };
    return { status: 'ok', days_left: days };
  }

  function fields(body) {
    const title = str(body.title);
    if (!title) throw bad('Document name is required (for example "GST registration certificate")');
    const remind = body.remind_days === '' || body.remind_days == null ? 30 : Math.round(Number(body.remind_days));
    if (!Number.isFinite(remind) || remind < 0 || remind > 365) throw bad('Remind me how many days before: choose 0 to 365');
    return {
      title,
      category: oneOf(body.category, Object.keys(CATEGORIES), 'category', 'other'),
      doc_number: str(body.doc_number),
      issuer: str(body.issuer),
      issued_on: date(body.issued_on, 'Issued on', false),
      expires_on: date(body.expires_on, 'Expiry / renewal date', false),
      renewal_amount: body.renewal_amount === '' || body.renewal_amount == null ? 0 : money(body.renewal_amount, 'Renewal amount', { allowZero: true }),
      remind_days: remind,
      notes: str(body.notes),
    };
  }

  router.get(
    '/locker',
    wrap(async (req, res) => {
      const today = todayStr();
      const docs = await all('SELECT * FROM locker_docs WHERE active = 1 ORDER BY expires_on IS NULL, expires_on, title COLLATE NOCASE');
      const counts = Object.fromEntries((await all("SELECT entity_id, COUNT(*) AS c FROM attachments WHERE entity_type = 'locker' GROUP BY entity_id")).map((r) => [r.entity_id, r.c]));
      const items = docs.map((d) => ({ ...d, ...statusOf(d, today), files: counts[d.id] || 0 }));
      const needs = items.filter((i) => i.status === 'expired' || i.status === 'due');
      res.json({
        as_of: today,
        categories: CATEGORIES,
        items,
        summary: {
          total: items.length,
          expired: items.filter((i) => i.status === 'expired').length,
          due: items.filter((i) => i.status === 'due').length,
          renewal_due_amount: Math.round(needs.reduce((s, i) => s + (i.renewal_amount || 0), 0) * 100) / 100,
        },
      });
    })
  );

  router.get(
    '/locker/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const d = await get('SELECT * FROM locker_docs WHERE id = ? AND active = 1', [id]);
      if (!d) throw new HttpError(404, 'Document not found');
      const renewals = await all(
        `SELECT r.*, t.amount AS txn_amount FROM locker_renewals r LEFT JOIN transactions t ON t.id = r.transaction_id
         WHERE r.doc_id = ? ORDER BY r.renewed_on DESC, r.id DESC`,
        [id]
      );
      res.json({ ...d, ...statusOf(d, todayStr()), categories: CATEGORIES, renewals });
    })
  );

  router.post(
    '/locker',
    wrap(async (req, res) => {
      const f = fields(req.body || {});
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO locker_docs (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/locker/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (!(await get('SELECT id FROM locker_docs WHERE id = ?', [id]))) throw new HttpError(404, 'Document not found');
      const f = fields(req.body || {});
      const cols = Object.keys(f);
      await run(`UPDATE locker_docs SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      res.json({ ok: true });
    })
  );

  // a document with files or renewal history is switched off rather than deleted, so its record is kept
  router.delete(
    '/locker/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const used = await get(
        "SELECT (SELECT COUNT(*) FROM attachments WHERE entity_type = 'locker' AND entity_id = ?) + (SELECT COUNT(*) FROM locker_renewals WHERE doc_id = ?) AS c",
        [id, id]
      );
      if (used.c) {
        await run('UPDATE locker_docs SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
        return res.json({ ok: true, archived: true });
      }
      await run('DELETE FROM locker_docs WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  // renew: new expiry date, optionally record the fee as an expense in the company books
  router.post(
    '/locker/:id/renew',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const d = await get('SELECT * FROM locker_docs WHERE id = ? AND active = 1', [id]);
      if (!d) throw new HttpError(404, 'Document not found');
      const b = req.body || {};
      const renewedOn = date(b.renewed_on, 'Renewal date', false) || todayStr();
      const newExpiry = date(b.new_expires_on, 'New expiry date');
      if (newExpiry <= renewedOn) throw bad('The new expiry date must be after the renewal date');
      const amount = b.amount === '' || b.amount == null ? 0 : money(b.amount, 'Amount paid', { allowZero: true });
      const mode = oneOf(b.payment_mode, PAY_MODES, 'payment mode', 'bank');
      let txId = null;
      if (amount > 0 && b.record_expense !== false) {
        const cat = (await get("SELECT id FROM categories WHERE name = 'Taxes & Fees' AND kind = 'expense'")) || (await get("SELECT id FROM categories WHERE name = 'Miscellaneous' AND kind = 'expense'"));
        const accountId = await checkAccount({ mode, accountId: b.bank_account_id, direction: 'out' });
        const t = await run(
          `INSERT INTO transactions (type, date, amount, category_id, payment_mode, bank_account_id, description, created_by) VALUES ('expense', ?, ?, ?, ?, ?, ?, ?)`,
          [renewedOn, amount, cat ? cat.id : null, mode, accountId, `Renewal: ${d.title}`, req.user.id]
        );
        txId = t.id;
      }
      await run(
        'INSERT INTO locker_renewals (doc_id, renewed_on, new_expires_on, amount, transaction_id, created_by) VALUES (?,?,?,?,?,?)',
        [id, renewedOn, newExpiry, amount, txId, req.user.id]
      );
      await run('UPDATE locker_docs SET expires_on = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newExpiry, id]);
      res.json({ ok: true, transaction_id: txId });
    })
  );

  // categories for the forms
  router.get('/locker-categories', wrap(async (req, res) => res.json(CATEGORIES)));
};
