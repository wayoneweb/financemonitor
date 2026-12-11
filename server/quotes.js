/** Quotations: data-recovery, software-development and general quotes. Convert accepted quotes to invoices. */
const { run, get, all, getSetting } = require('./db');
const { requireAdmin } = require('./auth');
const stock = require('./stock');

module.exports = function attachQuotes(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, resolveParty } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
  const KINDS = ['data_recovery', 'software', 'goods', 'general'];
  const STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'invoiced'];

  async function nextNumber() {
    const r = await get('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM quotations');
    return { seq: r.n, number: `QT-${String(r.n).padStart(4, '0')}` };
  }

  const QSELECT = `SELECT q.*, i.number AS invoice_number FROM quotations q LEFT JOIN invoices i ON i.id = q.invoice_id`;

  function parseItems(body) {
    const raw = Array.isArray(body.items) ? body.items : [];
    const items = raw
      .filter((it) => str(it.description))
      .map((it, i) => {
        const qty = num(it.qty, 1);
        const rate = num(it.rate, 0);
        const tax = num(it.tax_rate, 0);
        if (qty <= 0) throw bad(`Line ${i + 1}: quantity must be more than 0`);
        if (rate < 0 || tax < 0 || tax > 100) throw bad(`Line ${i + 1}: check rate and tax %`);
        // item_id links a goods line to a stock item (its code/name/HSN/unit/price are filled from the item)
        return { position: i, item_id: parseInt(it.item_id, 10) || null, description: str(it.description), hsn: str(it.hsn), qty, unit: str(it.unit), rate, tax_rate: tax, amount: round2(qty * rate) };
      });
    if (!items.length) throw bad('Add at least one line item');
    return items;
  }

  async function quoteFields(body) {
    const kind = oneOf(body.kind, KINDS, 'quotation type', 'general');
    const customer = str(body.customer_name);
    if (!customer) throw bad('Customer name is required');
    const items = parseItems(body);
    const subtotal = round2(items.reduce((s, it) => s + it.amount, 0));
    const tax_total = round2(items.reduce((s, it) => s + (it.amount * it.tax_rate) / 100, 0));
    const discount = body.discount === '' || body.discount == null ? 0 : money(body.discount, 'Discount', { allowZero: true });
    const total = round2(subtotal + tax_total - discount);
    if (total < 0) throw bad('Discount is more than the quotation total');
    const qDate = date(body.date, 'Quotation date');
    const validUntil = date(body.valid_until, 'Valid until', false);
    if (validUntil && validUntil < qDate) throw bad('Valid-until date cannot be before the quotation date');
    return {
      fields: {
        kind, subject: str(body.subject), date: qDate, valid_until: validUntil,
        party_id: await resolveParty({ party_id: body.party_id, party_name: customer, party_type: 'client' }),
        customer_name: customer, customer_phone: str(body.customer_phone), customer_email: str(body.customer_email),
        customer_address: str(body.customer_address),
        subtotal, tax_total, discount, total, notes: str(body.notes), terms: str(body.terms),
      },
      items,
    };
  }

  async function saveItems(qid, items) {
    await run('DELETE FROM quotation_items WHERE quotation_id = ?', [qid]);
    for (const it of items) {
      await run('INSERT INTO quotation_items (quotation_id, position, item_id, description, hsn, qty, unit, rate, tax_rate, amount) VALUES (?,?,?,?,?,?,?,?,?,?)', [
        qid, it.position, it.item_id, it.description, it.hsn, it.qty, it.unit, it.rate, it.tax_rate, it.amount,
      ]);
    }
  }

  const decorate = (q) => q;

  router.get(
    '/quotes',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (KINDS.includes(req.query.kind)) (where.push('q.kind = ?'), params.push(req.query.kind));
      if (STATUSES.includes(req.query.status)) (where.push('q.status = ?'), params.push(req.query.status));
      const q = str(req.query.q);
      if (q) {
        where.push('(q.number LIKE ? OR q.customer_name LIKE ? OR q.subject LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const rows = await all(`${QSELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY q.date DESC, q.id DESC LIMIT 500`, params);
      const open = rows.filter((r) => ['draft', 'sent'].includes(r.status));
      res.json({
        items: rows.map(decorate),
        summary: {
          count: rows.length,
          open: open.length,
          open_value: round2(open.reduce((s, r) => s + r.total, 0)),
          accepted: rows.filter((r) => ['accepted', 'invoiced'].includes(r.status)).length,
          accepted_value: round2(rows.filter((r) => ['accepted', 'invoiced'].includes(r.status)).reduce((s, r) => s + r.total, 0)),
        },
      });
    })
  );

  router.get(
    '/quotes/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const q = await get(`${QSELECT} WHERE q.id = ?`, [id]);
      if (!q) throw new HttpError(404, 'Quotation not found');
      const items = await all('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY position, id', [id]);
      res.json({ ...q, items });
    })
  );

  router.post(
    '/quotes',
    wrap(async (req, res) => {
      const { fields, items } = await quoteFields(req.body);
      const { seq, number } = await nextNumber();
      const cols = Object.keys(fields);
      const r = await run(`INSERT INTO quotations (seq, number, ${cols.join(', ')}, status, created_by) VALUES (?, ?, ${cols.map(() => '?').join(', ')}, 'draft', ?)`, [seq, number, ...Object.values(fields), req.user.id]);
      await saveItems(r.id, items);
      res.status(201).json({ id: r.id, number });
    })
  );

  router.put(
    '/quotes/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const existing = await get('SELECT * FROM quotations WHERE id = ?', [id]);
      if (!existing) throw new HttpError(404, 'Quotation not found');
      if (existing.status === 'invoiced') throw bad('This quotation is already invoiced and cannot be edited');
      const { fields, items } = await quoteFields(req.body);
      const cols = Object.keys(fields);
      await run(`UPDATE quotations SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(fields), id]);
      await saveItems(id, items);
      res.json({ ok: true });
    })
  );

  router.patch(
    '/quotes/:id/status',
    wrap(async (req, res) => {
      const status = oneOf(req.body.status, STATUSES.filter((s) => s !== 'invoiced'), 'status');
      const r = await run("UPDATE quotations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'invoiced'", [status, idOrNull(req.params.id)]);
      if (!r.changes) throw bad('Quotation not found or already invoiced');
      res.json({ ok: true });
    })
  );

  // Convert an accepted quotation into an invoice (the quote's items & totals are copied).
  router.post(
    '/quotes/:id/convert',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const q = await get('SELECT * FROM quotations WHERE id = ?', [id]);
      if (!q) throw new HttpError(404, 'Quotation not found');
      if (q.status === 'invoiced') throw bad('Already converted to an invoice');
      const items = await all('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY position, id', [id]);
      const kind = q.kind === 'goods' ? 'goods' : 'service';
      const inv = await get("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM invoices");
      const number = `INV-${String(inv.n).padStart(4, '0')}`;
      const cat = await get("SELECT id FROM categories WHERE name = ? AND kind = 'income'", [q.kind === 'data_recovery' ? 'Data Recovery Service' : q.kind === 'goods' ? 'Product Sales' : 'Service Charges']);
      const r = await run(
        `INSERT INTO invoices (seq, number, kind, date, due_date, party_id, customer_name, customer_phone, customer_email, customer_address,
           category_id, subtotal, tax_total, discount, total, notes, terms, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          inv.n, number, kind, todayStr(), null, q.party_id, q.customer_name, q.customer_phone, q.customer_email, q.customer_address,
          cat ? cat.id : null, q.subtotal, q.tax_total, q.discount, q.total, `Against quotation ${q.number}${q.subject ? ` – ${q.subject}` : ''}`,
          q.terms, req.user.id,
        ]
      );
      for (const it of items) {
        await run('INSERT INTO invoice_items (invoice_id, position, item_id, description, hsn, qty, unit, rate, tax_rate, amount) VALUES (?,?,?,?,?,?,?,?,?,?)', [
          r.id, it.position, it.item_id, it.description, it.hsn, it.qty, it.unit, it.rate, it.tax_rate, it.amount,
        ]);
      }
      // a goods invoice reduces stock, exactly like one created directly
      if (kind === 'goods') await stock.setMovements({ refType: 'invoice', refId: r.id, type: 'sale', date: todayStr(), direction: -1, lines: items });
      await run("UPDATE quotations SET status = 'invoiced', invoice_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [r.id, id]);
      res.status(201).json({ id: r.id, number });
    })
  );

  router.delete(
    '/quotes/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const q = await get('SELECT status FROM quotations WHERE id = ?', [id]);
      if (q && q.status === 'invoiced') throw bad('An invoiced quotation cannot be deleted');
      await run('DELETE FROM quotations WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );
};
