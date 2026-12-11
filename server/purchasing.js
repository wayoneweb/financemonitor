/**
 * Purchasing & inventory: stock items, supplier purchase bills (incl. on credit),
 * stock adjustments, and the debtors / creditors (receivables / payables) report.
 */
const { run, get, all } = require('./db');
const { requireAdmin } = require('./auth');
const stock = require('./stock');

module.exports = function attachPurchasing(router, h) {
  const { wrap, HttpError, bad, str, idOrNull, money, date, oneOf, todayStr, resolveParty, PAYMENT_MODES } = h;
  const checkAccount = require('./bankcheck')(h);
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));

  async function nextNumber(table, prefix) {
    const r = await get(`SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM ${table}`);
    return { seq: r.n, number: `${prefix}-${String(r.n).padStart(4, '0')}` };
  }
  const catByName = async (name, kind) => {
    const c = await get('SELECT id FROM categories WHERE name = ? AND kind = ?', [name, kind]);
    return c ? c.id : null;
  };

  /* ================================ items ================================ */

  const ITEM_SELECT = `
    SELECT i.*,
      COALESCE((SELECT SUM(qty) FROM stock_movements WHERE item_id = i.id), 0) AS stock
    FROM items i`;

  // item codes (SKU / barcode) are unique, so a scanned code always finds exactly one item
  async function checkItemCode(sku, id) {
    if (!sku) return;
    const dup = await get('SELECT name FROM items WHERE sku IS NOT NULL AND LOWER(sku) = LOWER(?) AND id <> ?', [sku, id || 0]);
    if (dup) throw bad(`Item code ${sku} is already used by "${dup.name}"`);
  }

  // ---- item (stock) categories ----
  router.get(
    '/item-categories',
    wrap(async (req, res) => {
      res.json(
        await all(
          'SELECT c.id, c.name, (SELECT COUNT(*) FROM items i WHERE i.category = c.name COLLATE NOCASE) AS usage FROM item_categories c ORDER BY c.name COLLATE NOCASE'
        )
      );
    })
  );

  router.post(
    '/item-categories',
    wrap(async (req, res) => {
      const name = str(req.body && req.body.name);
      if (!name) throw bad('Category name is required');
      if (await get('SELECT id FROM item_categories WHERE name = ? COLLATE NOCASE', [name])) throw bad('That category already exists');
      const r = await run('INSERT INTO item_categories (name) VALUES (?)', [name]);
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/item-categories/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id ? await get('SELECT * FROM item_categories WHERE id = ?', [id]) : null;
      if (!cur) throw new HttpError(404, 'Category not found');
      const name = str(req.body && req.body.name);
      if (!name) throw bad('Category name is required');
      if (await get('SELECT id FROM item_categories WHERE name = ? COLLATE NOCASE AND id <> ?', [name, id])) throw bad('That category already exists');
      await run('UPDATE item_categories SET name = ? WHERE id = ?', [name, id]);
      await run('UPDATE items SET category = ? WHERE category = ? COLLATE NOCASE', [name, cur.name]); // items follow the rename
      res.json({ ok: true });
    })
  );

  router.delete(
    '/item-categories/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const cur = id ? await get('SELECT * FROM item_categories WHERE id = ?', [id]) : null;
      if (!cur) throw new HttpError(404, 'Category not found');
      await run('UPDATE items SET category = NULL WHERE category = ? COLLATE NOCASE', [cur.name]); // items keep, just uncategorised
      await run('DELETE FROM item_categories WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  router.get(
    '/items',
    wrap(async (req, res) => {
      const where = ['i.active = 1'];
      const params = [];
      if (req.query.all === '1') where.length = 0;
      const q = str(req.query.q);
      if (q) {
        where.push('(i.name LIKE ? OR i.sku LIKE ? OR i.category LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      let rows = await all(`${ITEM_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.name COLLATE NOCASE`, params);
      if (req.query.low === '1') rows = rows.filter((r) => r.track_stock && r.stock <= r.reorder_level);
      const tracked = rows.filter((r) => r.track_stock);
      res.json({
        items: rows,
        summary: {
          count: rows.length,
          stock_value: round2(tracked.reduce((s, r) => s + r.stock * r.purchase_price, 0)),
          sale_value: round2(tracked.reduce((s, r) => s + r.stock * r.sale_price, 0)),
          low: tracked.filter((r) => r.stock <= r.reorder_level).length,
          out: tracked.filter((r) => r.stock <= 0).length,
        },
      });
    })
  );

  router.get(
    '/items/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const item = await get(`${ITEM_SELECT} WHERE i.id = ?`, [id]);
      if (!item) throw new HttpError(404, 'Item not found');
      const movements = await all(
        `SELECT m.*,
           CASE m.ref_type WHEN 'purchase' THEN (SELECT number FROM purchases WHERE id = m.ref_id)
                           WHEN 'invoice'  THEN (SELECT number FROM invoices  WHERE id = m.ref_id) END AS ref_number
         FROM stock_movements m WHERE m.item_id = ? ORDER BY m.date DESC, m.id DESC LIMIT 200`,
        [id]
      );
      res.json({ ...item, movements });
    })
  );

  function itemFields(body) {
    const name = str(body.name);
    if (!name) throw bad('Item name is required');
    return {
      name,
      item_type: body.item_type === 'service' ? 'service' : 'goods',
      sku: str(body.sku),
      category: str(body.category),
      unit: str(body.unit) || 'nos',
      hsn: str(body.hsn),
      purchase_price: num(body.purchase_price),
      sale_price: num(body.sale_price),
      mrp: body.mrp === '' || body.mrp == null ? null : Math.max(0, num(body.mrp)), // optional
      tax_rate: Math.min(100, Math.max(0, num(body.tax_rate))),
      reorder_level: num(body.reorder_level),
      track_stock: body.item_type === 'service' || body.track_stock === false || body.track_stock === 0 || body.track_stock === '0' ? 0 : 1, // services are never stock-tracked
      active: body.active === false || body.active === 0 ? 0 : 1,
      notes: str(body.notes),
    };
  }

  router.post(
    '/items',
    wrap(async (req, res) => {
      const f = itemFields(req.body);
      await checkItemCode(f.sku, 0);
      if (f.category) await run('INSERT OR IGNORE INTO item_categories (name) VALUES (?)', [f.category]); // a new category typed on the item is kept
      const cols = Object.keys(f);
      const r = await run(`INSERT INTO items (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(f), req.user.id]);
      const opening = num(req.body.opening_stock);
      if (f.track_stock && opening > 0) {
        await run('INSERT INTO stock_movements (item_id, date, qty, rate, type, ref_type, ref_id, created_by) VALUES (?,?,?,?,?,?,?,?)', [
          r.id, todayStr(), opening, f.purchase_price, 'opening', 'opening', r.id, req.user.id,
        ]);
      }
      res.status(201).json({ id: r.id });
    })
  );

  router.put(
    '/items/:id',
    wrap(async (req, res) => {
      const f = itemFields(req.body);
      await checkItemCode(f.sku, idOrNull(req.params.id));
      if (f.category) await run('INSERT OR IGNORE INTO item_categories (name) VALUES (?)', [f.category]);
      const cols = Object.keys(f);
      const r = await run(`UPDATE items SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(f), idOrNull(req.params.id)]);
      if (!r.changes) throw new HttpError(404, 'Item not found');
      res.json({ ok: true });
    })
  );

  router.post(
    '/items/:id/adjust',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const item = await get('SELECT * FROM items WHERE id = ?', [id]);
      if (!item) throw new HttpError(404, 'Item not found');
      const mode = oneOf(req.body.mode, ['set', 'add', 'remove'], 'mode', 'set');
      const value = num(req.body.qty);
      const current = await stock.stockOf(id);
      let delta = value;
      if (mode === 'set') delta = value - current;
      else if (mode === 'remove') delta = -Math.abs(value);
      else delta = Math.abs(value);
      if (!delta) throw bad('No change in quantity');
      await run('INSERT INTO stock_movements (item_id, date, qty, rate, type, ref_type, note, created_by) VALUES (?,?,?,?,?,?,?,?)', [
        id, date(req.body.date, 'Date', false) || todayStr(), delta, item.purchase_price, 'adjustment', 'adjustment', str(req.body.note), req.user.id,
      ]);
      res.json({ ok: true, stock: await stock.stockOf(id) });
    })
  );

  router.delete(
    '/items/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const used = await get(
        'SELECT (SELECT COUNT(*) FROM purchase_items WHERE item_id = ?) + (SELECT COUNT(*) FROM invoice_items WHERE item_id = ?) AS c',
        [id, id]
      );
      if (used.c) {
        await run('UPDATE items SET active = 0 WHERE id = ?', [id]); // keep history, just hide
        return res.json({ ok: true, deactivated: true });
      }
      await run('DELETE FROM items WHERE id = ?', [id]);
      res.json({ ok: true });
    })
  );

  /* ============================== purchases ============================== */

  const PURCHASE_SELECT = `
    SELECT p.*, pr.name AS project_name, c.name AS category_name, pa.name AS party_name,
      COALESCE((SELECT SUM(amount) FROM transactions WHERE purchase_id = p.id AND type = 'expense'), 0) AS paid
    FROM purchases p
    LEFT JOIN projects pr ON pr.id = p.project_id
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN parties pa ON pa.id = p.party_id`;

  const decoratePurchase = (p) => {
    const balance = round2(p.total - p.paid);
    let payment_status = 'unpaid';
    if (p.status === 'cancelled') payment_status = 'cancelled';
    else if (balance <= 0.004) payment_status = 'paid';
    else if (p.paid > 0) payment_status = 'partial';
    else if (p.due_date && p.due_date < todayStr()) payment_status = 'overdue';
    return { ...p, balance: Math.max(balance, 0), payment_status };
  };

  router.get(
    '/purchases',
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '')) (where.push('p.date >= ?'), params.push(req.query.from));
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '')) (where.push('p.date <= ?'), params.push(req.query.to));
      if (idOrNull(req.query.party_id)) (where.push('p.party_id = ?'), params.push(idOrNull(req.query.party_id)));
      const q = str(req.query.q);
      if (q) {
        where.push('(p.number LIKE ? OR p.supplier_name LIKE ? OR p.bill_no LIKE ?)');
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      let rows = (await all(`${PURCHASE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.date DESC, p.id DESC LIMIT 1000`, params)).map(decoratePurchase);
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
    '/purchases/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const p = await get(`${PURCHASE_SELECT} WHERE p.id = ?`, [id]);
      if (!p) throw new HttpError(404, 'Purchase not found');
      const items = await all('SELECT pi.*, it.name AS item_name FROM purchase_items pi LEFT JOIN items it ON it.id = pi.item_id WHERE pi.purchase_id = ? ORDER BY pi.position, pi.id', [id]);
      const payments = await all(
        `SELECT t.id, t.date, t.amount, t.payment_mode, t.reference, t.description, u.name AS created_by_name
         FROM transactions t LEFT JOIN users u ON u.id = t.created_by WHERE t.purchase_id = ? ORDER BY t.date, t.id`,
        [id]
      );
      res.json({ ...decoratePurchase(p), items, payments });
    })
  );

  async function purchaseFields(body) {
    const supplier = str(body.supplier_name);
    if (!supplier) throw bad('Supplier name is required');
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = rawItems
      .filter((it) => str(it.description) || idOrNull(it.item_id))
      .map((it, i) => {
        const qty = num(it.qty, 1);
        const rate = num(it.rate, 0);
        const tax = num(it.tax_rate, 0);
        if (qty <= 0) throw bad(`Line ${i + 1}: quantity must be more than 0`);
        if (rate < 0 || tax < 0 || tax > 100) throw bad(`Line ${i + 1}: check rate and tax %`);
        const mrp = it.mrp === '' || it.mrp == null ? null : num(it.mrp, 0); // optional
        if (mrp !== null && mrp < 0) throw bad(`Line ${i + 1}: MRP cannot be negative`);
        return { position: i, item_id: idOrNull(it.item_id), description: str(it.description) || 'Item', hsn: str(it.hsn), qty, unit: str(it.unit), mrp, rate, tax_rate: tax, amount: round2(qty * rate) };
      });
    if (!items.length) throw bad('Add at least one line item');
    const subtotal = round2(items.reduce((s, it) => s + it.amount, 0));
    const tax_total = round2(items.reduce((s, it) => s + (it.amount * it.tax_rate) / 100, 0));
    const discount = body.discount === '' || body.discount == null ? 0 : money(body.discount, 'Discount', { allowZero: true });
    const total = round2(subtotal + tax_total - discount);
    if (total < 0) throw bad('Discount is more than the bill amount');

    const projectId = idOrNull(body.project_id);
    if (projectId && !(await get('SELECT id FROM projects WHERE id = ?', [projectId]))) throw bad('Selected project no longer exists');
    let categoryId = idOrNull(body.category_id);
    if (categoryId) {
      const c = await get('SELECT kind FROM categories WHERE id = ?', [categoryId]);
      if (!c || c.kind !== 'expense') throw bad('Choose an expense category');
    } else categoryId = (await catByName('Stock Purchase', 'expense')) || (await catByName('Materials & Supplies', 'expense'));

    const billDate = date(body.date, 'Bill date');
    const due = date(body.due_date, 'Due date', false);
    if (due && due < billDate) throw bad('Due date cannot be before the bill date');

    return {
      fields: {
        date: billDate, due_date: due, bill_no: str(body.bill_no),
        party_id: await resolveParty({ party_id: body.party_id, party_name: supplier, party_type: 'vendor' }),
        supplier_name: supplier, project_id: projectId, category_id: categoryId,
        subtotal, tax_total, discount, total, notes: str(body.notes),
      },
      items,
    };
  }

  async function savePurchaseItems(pid, items) {
    await run('DELETE FROM purchase_items WHERE purchase_id = ?', [pid]);
    for (const it of items) {
      await run('INSERT INTO purchase_items (purchase_id, position, item_id, description, hsn, qty, unit, mrp, rate, tax_rate, amount) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
        pid, it.position, it.item_id || null, it.description, it.hsn, it.qty, it.unit, it.mrp, it.rate, it.tax_rate, it.amount,
      ]);
      // keep the item's last purchase price fresh
      if (it.item_id) await run('UPDATE items SET purchase_price = ? WHERE id = ? AND ? > 0', [it.rate, it.item_id, it.rate]);
      if (it.item_id && it.mrp != null) await run('UPDATE items SET mrp = ? WHERE id = ?', [it.mrp, it.item_id]);
    }
  }

  async function addPurchasePayment(p, body, userId) {
    const amount = money(body.amount, 'Amount');
    const mode = oneOf(body.payment_mode, PAYMENT_MODES, 'payment mode', 'cash');
    const accountId = await checkAccount({ mode, accountId: body.bank_account_id, projectId: p.project_id, direction: 'out' });
    const r = await run(
      `INSERT INTO transactions (type, date, amount, project_id, category_id, party_id, payment_mode, bank_account_id, reference, description, created_by, purchase_id)
       VALUES ('expense', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        date(body.date, 'Payment date'), amount, p.project_id, p.category_id, p.party_id,
        mode, accountId, str(body.reference),
        str(body.notes) || `Payment to ${p.supplier_name} for ${p.number}`, userId, p.id,
      ]
    );
    return r.id;
  }

  router.post(
    '/purchases',
    wrap(async (req, res) => {
      const { fields, items } = await purchaseFields(req.body);
      const { seq, number } = await nextNumber('purchases', 'PUR');
      const cols = Object.keys(fields);
      const r = await run(`INSERT INTO purchases (seq, number, ${cols.join(', ')}, created_by) VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?)`, [seq, number, ...Object.values(fields), req.user.id]);
      await savePurchaseItems(r.id, items);
      await stock.setMovements({ refType: 'purchase', refId: r.id, type: 'purchase', date: fields.date, direction: 1, lines: items });
      if (num(req.body.payment_amount) > 0) {
        const p = await get('SELECT * FROM purchases WHERE id = ?', [r.id]);
        await addPurchasePayment(p, { amount: req.body.payment_amount, date: fields.date, payment_mode: req.body.payment_mode, bank_account_id: req.body.payment_bank_account_id, reference: req.body.payment_reference }, req.user.id);
      }
      res.status(201).json({ id: r.id, number });
    })
  );

  router.put(
    '/purchases/:id',
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const existing = await get('SELECT * FROM purchases WHERE id = ?', [id]);
      if (!existing) throw new HttpError(404, 'Purchase not found');
      if (existing.status === 'cancelled') throw bad('This purchase is cancelled');
      const { fields, items } = await purchaseFields(req.body);
      const cols = Object.keys(fields);
      await run(`UPDATE purchases SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...Object.values(fields), id]);
      await savePurchaseItems(id, items);
      await stock.setMovements({ refType: 'purchase', refId: id, type: 'purchase', date: fields.date, direction: 1, lines: items });
      await run('UPDATE transactions SET project_id = ?, category_id = ?, party_id = ? WHERE purchase_id = ?', [fields.project_id, fields.category_id, fields.party_id, id]);
      res.json({ ok: true });
    })
  );

  router.post(
    '/purchases/:id/payments',
    wrap(async (req, res) => {
      const p = decoratePurchase(await get(`${PURCHASE_SELECT} WHERE p.id = ?`, [idOrNull(req.params.id)]));
      if (!p.id) throw new HttpError(404, 'Purchase not found');
      if (p.status === 'cancelled') throw bad('Purchase is cancelled');
      if (num(req.body.amount) > p.balance + 0.004) throw bad(`Amount is more than the balance due (${p.balance})`);
      const id = await addPurchasePayment(p, req.body, req.user.id);
      res.status(201).json({ id });
    })
  );

  router.post(
    '/purchases/:id/:action(cancel|restore)',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      if (req.params.action === 'cancel') {
        const paid = await get('SELECT COUNT(*) AS c FROM transactions WHERE purchase_id = ?', [id]);
        if (paid.c) throw bad('This purchase has payments. Delete the payments first.');
        await run("UPDATE purchases SET status = 'cancelled' WHERE id = ?", [id]);
        await stock.clearMovements('purchase', id);
      } else {
        await run("UPDATE purchases SET status = 'received' WHERE id = ?", [id]);
        const p = await get('SELECT date FROM purchases WHERE id = ?', [id]);
        const its = await all('SELECT item_id, qty, rate FROM purchase_items WHERE purchase_id = ?', [id]);
        await stock.setMovements({ refType: 'purchase', refId: id, type: 'purchase', date: p.date, direction: 1, lines: its });
      }
      res.json({ ok: true });
    })
  );

  router.delete(
    '/purchases/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const id = idOrNull(req.params.id);
      const paid = await get('SELECT COUNT(*) AS c FROM transactions WHERE purchase_id = ?', [id]);
      if (paid.c) throw bad('This purchase has payments. Delete the payments first, or cancel it.');
      await stock.clearMovements('purchase', id);
      await run('DELETE FROM purchases WHERE id = ?', [id]); // purchase_items cascade
      res.json({ ok: true });
    })
  );

  /* ======================= debtors / creditors ======================= */

  router.get(
    '/reports/receivables',
    wrap(async (req, res) => {
      const today = todayStr();
      // Debtors: customers with unpaid (non-cancelled) invoices
      const debtors = await all(
        `SELECT i.id, i.number, i.date, i.due_date, i.customer_name,
                COALESCE(pa.name, i.customer_name) AS party, i.party_id, pa.phone,
                i.total - COALESCE((SELECT SUM(amount) FROM transactions WHERE invoice_id = i.id AND type='income'), 0) AS balance
         FROM invoices i LEFT JOIN parties pa ON pa.id = i.party_id
         WHERE i.status != 'cancelled'`
      );
      // Creditors: suppliers with unpaid (non-cancelled) purchases
      const creditors = await all(
        `SELECT p.id, p.number, p.date, p.due_date, p.supplier_name,
                COALESCE(pa.name, p.supplier_name) AS party, p.party_id, pa.phone,
                p.total - COALESCE((SELECT SUM(amount) FROM transactions WHERE purchase_id = p.id AND type='expense'), 0) AS balance
         FROM purchases p LEFT JOIN parties pa ON pa.id = p.party_id
         WHERE p.status != 'cancelled'`
      );

      const group = (rows) => {
        const map = new Map();
        for (const r of rows) {
          const bal = round2(r.balance);
          if (bal <= 0.004) continue;
          const key = r.party_id ? `p${r.party_id}` : `n:${r.party.toLowerCase()}`;
          if (!map.has(key)) map.set(key, { party: r.party, party_id: r.party_id || null, phone: r.phone, total: 0, docs: [], oldest: r.date, overdue: 0 });
          const g = map.get(key);
          g.total = round2(g.total + bal);
          if (r.date < g.oldest) g.oldest = r.date;
          if (r.due_date && r.due_date < today) g.overdue = round2(g.overdue + bal);
          g.docs.push({ id: r.id, number: r.number, date: r.date, due_date: r.due_date, balance: bal, overdue: !!(r.due_date && r.due_date < today) });
        }
        return [...map.values()].sort((a, b) => b.total - a.total).map((g) => ({ ...g, docs: g.docs.sort((a, b) => a.date.localeCompare(b.date)) }));
      };

      const d = group(debtors);
      const c = group(creditors);
      res.json({
        as_of: today,
        debtors: d,
        creditors: c,
        totals: {
          receivable: round2(d.reduce((s, g) => s + g.total, 0)),
          receivable_overdue: round2(d.reduce((s, g) => s + g.overdue, 0)),
          payable: round2(c.reduce((s, g) => s + g.total, 0)),
          payable_overdue: round2(c.reduce((s, g) => s + g.overdue, 0)),
        },
      });
    })
  );

  /* ---------- party statement: every invoice, bill and payment for one party ---------- */

  router.get(
    '/reports/party-history',
    wrap(async (req, res) => {
      const today = todayStr();
      const partyId = idOrNull(req.query.party_id);
      const nameIn = String(req.query.name || '').trim();
      if (!partyId && !nameIn) throw bad('Choose a party');
      let party = partyId ? await get('SELECT name, type, phone, email FROM parties WHERE id = ?', [partyId]) : null;
      if (!party) party = { name: nameIn, type: null, phone: null, email: null };

      // records linked to the party by id; name-only records (no party saved) match by name
      const invWhere = partyId ? '(i.party_id = ? OR (i.party_id IS NULL AND LOWER(i.customer_name) = LOWER(?)))' : 'LOWER(i.customer_name) = LOWER(?)';
      const purWhere = partyId ? '(p.party_id = ? OR (p.party_id IS NULL AND LOWER(p.supplier_name) = LOWER(?)))' : 'LOWER(p.supplier_name) = LOWER(?)';
      const args = partyId ? [partyId, party.name] : [party.name];
      const invRows = await all(
        `SELECT i.id, i.number, i.date, i.due_date, i.status, i.total,
           COALESCE((SELECT SUM(amount) FROM transactions WHERE invoice_id = i.id AND type='income'),0) AS paid
         FROM invoices i WHERE ${invWhere} ORDER BY i.date, i.id`,
        args
      );
      const purRows = await all(
        `SELECT p.id, p.number, p.date, p.due_date, p.status, p.total,
           COALESCE((SELECT SUM(amount) FROM transactions WHERE purchase_id = p.id AND type='expense'),0) AS paid
         FROM purchases p WHERE ${purWhere} ORDER BY p.date, p.id`,
        args
      );

      const shape = (rows) =>
        rows.map((r) => {
          const cancelled = r.status === 'cancelled';
          const balance = cancelled ? 0 : round2(r.total - r.paid);
          return {
            id: r.id,
            number: r.number,
            date: r.date,
            due_date: r.due_date,
            status: cancelled ? 'cancelled' : balance <= 0.004 ? 'paid' : r.paid > 0 ? 'partial' : 'unpaid',
            total: round2(r.total),
            paid: round2(r.paid),
            balance,
            overdue: !cancelled && balance > 0.004 && !!(r.due_date && r.due_date < today),
          };
        });
      const summarize = (docs) => {
        const live = docs.filter((d) => d.status !== 'cancelled');
        const unpaid = live.filter((d) => d.balance > 0.004);
        const overdue = unpaid.filter((d) => d.overdue);
        return {
          count: live.length,
          cancelled: docs.length - live.length,
          total: round2(live.reduce((s, d) => s + d.total, 0)),
          paid: round2(live.reduce((s, d) => s + d.paid, 0)),
          unpaid: round2(unpaid.reduce((s, d) => s + d.balance, 0)),
          unpaid_count: unpaid.length,
          overdue_count: overdue.length,
          overdue_amount: round2(overdue.reduce((s, d) => s + d.balance, 0)),
        };
      };

      const invoices = shape(invRows);
      const purchases = shape(purRows);

      // every receipt / payment made against these documents
      const invIds = invRows.map((r) => r.id);
      const purIds = purRows.map((r) => r.id);
      let payments = [];
      if (invIds.length || purIds.length) {
        payments = await all(
          `SELECT t.date, t.type, t.amount, t.payment_mode, t.description, t.invoice_id, t.purchase_id,
             inv.number AS invoice_number, pu.number AS purchase_number
           FROM transactions t
           LEFT JOIN invoices inv ON inv.id = t.invoice_id
           LEFT JOIN purchases pu ON pu.id = t.purchase_id
           WHERE t.invoice_id IN (${invIds.map(() => '?').join(',') || 'NULL'})
              OR t.purchase_id IN (${purIds.map(() => '?').join(',') || 'NULL'})
           ORDER BY t.date, t.id`,
          [...invIds, ...purIds]
        );
      }

      res.json({
        as_of: today,
        party: { name: party.name, type: party.type, phone: party.phone, email: party.email },
        invoices,
        purchases,
        payments: payments.map((t) => ({
          date: t.date,
          kind: t.type === 'income' ? 'Received' : 'Paid',
          amount: round2(t.amount),
          mode: t.payment_mode,
          document: t.invoice_number || t.purchase_number || '',
          description: t.description || '',
        })),
        summary: { invoices: summarize(invoices), purchases: summarize(purchases) },
      });
    })
  );
};
