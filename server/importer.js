/** Excel / CSV import for transactions: preview the sheet, map columns, validate, insert in one go. */
const XLSX = require('xlsx');
const { run, get, all, exec } = require('./db');

module.exports = function attachImporter(router, h) {
  const { wrap, HttpError, bad, str, resolveParty } = h;
  const checkAccount = require('./bankcheck')(h);
  const PAYMENT = ['cash', 'bank', 'upi', 'cheque', 'card', 'other'];
  const FIELDS = ['date', 'type', 'amount', 'money_in', 'money_out', 'category', 'project', 'party', 'payment_mode', 'reference', 'description'];
  const round2 = (n) => Math.round(n * 100) / 100;

  function readSheet(base64, filename) {
    if (!base64) throw bad('No file received');
    const buf = Buffer.from(String(base64), 'base64');
    if (buf.length > 8 * 1024 * 1024) throw bad('File is larger than 8 MB');
    let wb;
    try {
      wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
    } catch {
      throw bad('Could not read this file. Use .xlsx, .xls or .csv');
    }
    const name = wb.SheetNames[0];
    if (!name) throw bad('The file has no sheets');
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false });
    if (rows.length < 2) throw bad('The sheet needs a header row and at least one data row');
    return { sheet: name, sheets: wb.SheetNames, filename, rows };
  }

  // guess which column is which, from header names
  function guess(headers) {
    const h = headers.map((x) => String(x || '').toLowerCase().trim());
    // short words (dr / cr / dt) must match exactly; longer words may appear inside a heading
    const find = (...words) => {
      const i = h.findIndex((x) => words.some((w) => (w.length <= 2 ? x.replace(/[^a-z]/g, '') === w : x === w || x.includes(w))));
      return i >= 0 ? i : null;
    };
    return {
      date: find('date', 'dt'),
      type: find('type', 'income/expense', 'in/out', 'nature'),
      amount: find('amount', 'amt', 'value'),
      money_in: find('deposit', 'credit', 'cr', 'money in', 'received', 'in amount'),
      money_out: find('withdrawal', 'debit', 'dr', 'money out', 'paid', 'out amount'),
      category: find('category', 'head', 'account'),
      project: find('project'),
      party: find('party', 'customer', 'supplier', 'name', 'paid to', 'received from'),
      payment_mode: find('mode', 'payment', 'method'),
      reference: find('reference', 'ref', 'bill', 'utr', 'cheque no'),
      description: find('description', 'narration', 'particulars', 'remarks', 'note'),
    };
  }

  router.post(
    '/transactions/import/preview',
    wrap(async (req, res) => {
      const s = readSheet(req.body.data, String(req.body.filename || 'file'));
      const headers = s.rows[0].map((x, i) => String(x || '').trim() || `Column ${i + 1}`);
      const data = s.rows.slice(1);
      res.json({
        sheet: s.sheet,
        sheets: s.sheets,
        headers,
        total: data.length,
        sample: data.slice(0, 15),
        guess: guess(headers),
        fields: FIELDS,
      });
    })
  );

  function parseDate(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') {
      const d = XLSX.SSF.parse_date_code(v);
      if (!d) return null;
      return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/); // dd/mm/yyyy (Indian style)
    if (m) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    const t = Date.parse(s);
    if (!Number.isNaN(t)) {
      const d = new Date(t);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return null;
  }

  function parseAmount(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') return v;
    let s = String(v).trim();
    const neg = /^\(.*\)$/.test(s) || s.startsWith('-');
    s = s.replace(/[()₹$,\s]/g, '').replace(/^-/, '');
    if (s === '' || !/^\d*\.?\d+$/.test(s)) return null;
    const n = Number(s);
    return neg ? -n : n;
  }

  function typeOf(v) {
    const s = String(v || '').toLowerCase();
    if (/(income|in|credit|received|receipt|cr)\b/.test(s)) return 'income';
    if (/(expense|out|debit|paid|payment|dr)\b/.test(s)) return 'expense';
    return null;
  }

  const MODE_MAP = { cash: 'cash', bank: 'bank', 'bank transfer': 'bank', neft: 'bank', rtgs: 'bank', imps: 'bank', upi: 'upi', gpay: 'upi', phonepe: 'upi', cheque: 'cheque', check: 'cheque', card: 'card', other: 'other' };

  router.post(
    '/transactions/import',
    wrap(async (req, res) => {
      const b = req.body || {};
      // the client sends the file again; the server reads every row (the preview only shows a sample)
      const rows = b.data ? readSheet(b.data, String(b.filename || 'file')).rows.slice(1) : Array.isArray(b.rows) ? b.rows : [];
      const map = b.mapping || {};
      if (!rows.length) throw bad('Nothing to import');
      if (rows.length > 5000) throw bad('Import up to 5000 rows at a time');
      if (map.date == null || (map.amount == null && map.money_in == null && map.money_out == null)) throw bad('Map at least Date and Amount (or Money in / Money out)');
      const defMode = PAYMENT.includes(b.default_payment_mode) ? b.default_payment_mode : 'cash';
      const defProject = b.default_project_id ? Number(b.default_project_id) : null;
      // bank / UPI / cheque / card rows go through this account (rows without one stay unlinked and show in the warning)
      const defAccount = b.default_bank_account_id ? Number(b.default_bank_account_id) : null;
      const skipDup = b.skip_duplicates !== false;
      const createMissing = b.create_missing !== false;
      const dryRun = b.dry_run === true;

      const cats = await all('SELECT id, name, kind FROM categories');
      const projects = await all('SELECT id, name FROM projects');
      const catKey = (name, kind) => `${kind}|${name.toLowerCase()}`;
      const catMap = new Map(cats.map((c) => [catKey(c.name, c.kind), c.id]));
      const projMap = new Map(projects.map((p) => [p.name.toLowerCase(), p.id]));

      const cell = (r, key) => (map[key] == null ? '' : r[map[key]]);
      const errors = [];
      const valid = [];

      rows.forEach((r, i) => {
        const line = i + 2; // +1 header, +1 to be 1-based
        const date = parseDate(cell(r, 'date'));
        if (!date) return errors.push({ row: line, message: 'Date not recognised' });
        let amount = null;
        let type = null;
        if (map.money_in != null || map.money_out != null) {
          const inAmt = parseAmount(cell(r, 'money_in')) || 0;
          const outAmt = parseAmount(cell(r, 'money_out')) || 0;
          if (inAmt && !outAmt) { amount = Math.abs(inAmt); type = 'income'; }
          else if (outAmt && !inAmt) { amount = Math.abs(outAmt); type = 'expense'; }
          else return errors.push({ row: line, message: 'Fill either Money in or Money out' });
        } else {
          amount = parseAmount(cell(r, 'amount'));
          if (amount == null) return errors.push({ row: line, message: 'Amount not recognised' });
          type = typeOf(cell(r, 'type'));
          if (!type) type = amount < 0 ? 'expense' : 'income';
          amount = Math.abs(amount);
        }
        if (!(amount > 0)) return errors.push({ row: line, message: 'Amount must be more than 0' });
        amount = round2(amount);

        const catName = str(cell(r, 'category'));
        const projName = str(cell(r, 'project'));
        const partyName = str(cell(r, 'party'));
        const modeRaw = String(cell(r, 'payment_mode') || '').toLowerCase().trim();
        const mode = MODE_MAP[modeRaw] || (PAYMENT.includes(modeRaw) ? modeRaw : defMode);
        const description = str(cell(r, 'description'));
        const reference = str(cell(r, 'reference'));

        valid.push({ line, date, type, amount: amount, catName, projName, partyName, mode, description, reference });
      });

      if (dryRun) return res.json({ dry_run: true, valid: valid.length, errors });

      let inserted = 0;
      let skipped = 0;
      const created = { categories: 0, parties: 0 };
      await exec('BEGIN');
      try {
        for (const v of valid) {
          // category
          let catId = null;
          if (v.catName) {
            const k = catKey(v.catName, v.type);
            catId = catMap.get(k) || null;
            if (!catId && createMissing) {
              const r2 = await run('INSERT INTO categories (name, kind, exp_group) VALUES (?, ?, ?)', [v.catName, v.type, 'indirect']);
              catId = r2.id;
              catMap.set(k, catId);
              created.categories++;
            }
          }
          // project
          let projectId = defProject;
          if (v.projName) projectId = projMap.get(v.projName.toLowerCase()) || projectId;
          // party
          let partyId = null;
          if (v.partyName) {
            const before = await get('SELECT id FROM parties WHERE name = ? COLLATE NOCASE', [v.partyName]);
            partyId = await resolveParty({ party_name: v.partyName, party_type: v.type === 'income' ? 'client' : 'vendor' });
            if (!before && partyId) created.parties++;
          }
          // duplicate check: same date, amount, type and description
          if (skipDup) {
            const dup = await get(
              'SELECT id FROM transactions WHERE date = ? AND amount = ? AND type = ? AND COALESCE(description, \'\') = ? AND COALESCE(reference, \'\') = ?',
              [v.date, v.amount, v.type, v.description || '', v.reference || '']
            );
            if (dup) {
              skipped++;
              continue;
            }
          }
          let accountId = null;
          if (defAccount && ['bank', 'upi', 'cheque', 'card'].includes(v.mode)) {
            try {
              accountId = await checkAccount({ mode: v.mode, accountId: defAccount, projectId, direction: v.type === 'income' ? 'in' : 'out' });
            } catch (e) {
              errors.push({ row: v.line, message: e.message });
              continue;
            }
          }
          await run(
            `INSERT INTO transactions (type, date, amount, project_id, category_id, party_id, payment_mode, bank_account_id, reference, description, created_by)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            [v.type, v.date, v.amount, projectId, catId, partyId, v.mode, accountId, v.reference, v.description, req.user.id]
          );
          inserted++;
        }
        await exec('COMMIT');
      } catch (e) {
        await exec('ROLLBACK');
        throw new HttpError(500, 'Import failed and nothing was saved: ' + (e.message || 'error'));
      }
      res.json({ inserted, skipped, failed: errors.length, errors: errors.slice(0, 100), created });
    })
  );
};
