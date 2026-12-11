/** Standalone document maker: invoices & estimates entered by hand. Not linked to transactions, stock or accounts. */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');

module.exports = function attachDocMaker(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, date, oneOf } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
  const LAYOUTS = ['classic', 'modern', 'minimal', 'bold'];
  const PAGES = ['A4', 'A5', 'Letter', 'Legal', 'A3'];

  const parse = (s, d) => {
    try {
      return s ? JSON.parse(s) : d;
    } catch {
      return d;
    }
  };
  const out = (r) => r && { ...r, company: parse(r.company, {}), customer: parse(r.customer, {}), items: parse(r.items, []), design: parse(r.design, {}) };

  function party(v, label) {
    const p = v || {};
    const name = str(p.name);
    if (!name) throw bad(`${label} name is required`);
    return { name, address: str(p.address), phone: str(p.phone), email: str(p.email), gstin: str(p.gstin) };
  }

  function design(v) {
    const x = v || {};
    return {
      layout: LAYOUTS.includes(x.layout) ? x.layout : 'classic',
      accent: /^#[0-9a-fA-F]{6}$/.test(x.accent || '') ? x.accent : '#16a34a',
      pageSize: PAGES.includes(x.pageSize) ? x.pageSize : 'A4',
      margin_mm: Math.min(50, Math.max(0, num(x.margin_mm, 19.05))),
      showLogo: x.showLogo !== false,
      currency: str(x.currency) || null,
      fontSize: Math.min(16, Math.max(9, num(x.fontSize, 12))),
    };
  }

  function items(body) {
    const raw = Array.isArray(body.items) ? body.items : [];
    const list = raw
      .filter((it) => str(it.description))
      .map((it, i) => {
        const qty = num(it.qty, 1);
        const rate = num(it.rate, 0);
        const tax = num(it.tax_rate, 0);
        if (qty <= 0) throw bad(`Line ${i + 1}: quantity must be more than 0`);
        if (rate < 0 || tax < 0 || tax > 100) throw bad(`Line ${i + 1}: check rate and tax %`);
        return { description: str(it.description), hsn: str(it.hsn), qty, unit: str(it.unit), rate, tax_rate: tax, amount: round2(qty * rate) };
      });
    if (!list.length) throw bad('Add at least one line');
    return list;
  }

  function fields(body) {
    const type = oneOf(body.doc_type, ['invoice', 'estimate'], 'document type');
    const d = date(body.date, 'Date');
    const due = date(body.due_date, 'Due date', false);
    const its = items(body);
    const subtotal = round2(its.reduce((s, i) => s + i.amount, 0));
    const tax = round2(its.reduce((s, i) => s + (i.amount * i.tax_rate) / 100, 0));
    const discount = num(body.discount);
    const total = round2(subtotal + tax - discount);
    if (total < 0) throw bad('Discount is more than the total');
    return {
      doc_type: type,
      date: d,
      due_date: due,
      company: JSON.stringify(party(body.company, 'Your company')),
      customer: JSON.stringify(party(body.customer, 'Customer')),
      items: JSON.stringify(its),
      subtotal,
      tax_total: tax,
      discount,
      total,
      notes: str(body.notes),
      terms: str(body.terms),
      design: JSON.stringify(design(body.design)),
    };
  }

  router.get(
    '/standalone-docs',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (req.query.type === 'invoice' || req.query.type === 'estimate') {
        where.push('doc_type = ?');
        params.push(req.query.type);
      }
      const q = str(req.query.q);
      if (q) {
        where.push('(number LIKE ? OR customer LIKE ?)');
        params.push(`%${q}%`, `%${q}%`);
      }
      const rows = await all(`SELECT * FROM standalone_docs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date DESC, id DESC LIMIT 500`, params);
      res.json({ items: rows.map((r) => ({ id: r.id, doc_type: r.doc_type, number: r.number, date: r.date, total: r.total, customer: parse(r.customer, {}).name })) });
    })
  );

  router.get(
    '/standalone-docs/:id',
    wrap(async (req, res) => {
      const r = await get('SELECT * FROM standalone_docs WHERE id = ?', [idOrNull(req.params.id)]);
      if (!r) throw new HttpError(404, 'Document not found');
      res.json(out(r));
    })
  );

  router.post(
    '/standalone-docs',
    wrap(async (req, res) => {
      const f = fields(req.body);
      const seq = (await get('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM standalone_docs WHERE doc_type = ?', [f.doc_type])).n;
      const number = (f.doc_type === 'invoice' ? 'SI-' : 'ES-') + String(seq).padStart(4, '0');
      const cols = Object.keys(f);
      const r = await run(
        `INSERT INTO standalone_docs (seq, number, ${cols.join(', ')}, created_by) VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?)`,
        [seq, number, ...Object.values(f), req.user.id]
      );
      res.status(201).json({ id: r.id, number });
    })
  );

  router.put(
    '/standalone-docs/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const ex = await get('SELECT * FROM standalone_docs WHERE id = ?', [id]);
      if (!ex) throw new HttpError(404, 'Document not found');
      const f = fields({ ...req.body, doc_type: ex.doc_type });
      const cols = Object.keys(f);
      await run(`UPDATE standalone_docs SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), id]);
      res.json({ ok: true });
    })
  );

  router.delete(
    '/standalone-docs/:id',
    requireAdmin,
    wrap(async (req, res) => {
      await run('DELETE FROM standalone_docs WHERE id = ?', [idOrNull(req.params.id)]);
      res.json({ ok: true });
    })
  );
};
