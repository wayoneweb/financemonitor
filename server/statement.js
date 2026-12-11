/**
 * Bank statement import for reconciliation (Excel / CSV downloaded from net banking, e.g. Axis Bank).
 * Lines are matched one-to-one to uncleared entries of the same bank account: same amount, same
 * direction (in = income, out = expense), date within 3 days. Matched entries are ticked as cleared.
 */
const XLSX = require('xlsx');
const { run, get, all } = require('./db');

const WINDOW_DAYS = 3;
const pad = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round(n * 100) / 100;

function parseDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Excel serial date
    return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/); // Indian order: day first
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return `${y}-${pad(m[2])}-${pad(m[1])}`;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function parseNumber(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[,\s₹]/g, '').replace(/(cr|dr)$/i, '');
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Find the header row and the columns we need. Statements often have a few lines of bank details above the table. */
function findColumns(rows) {
  const find = (headers, re, skip = []) => headers.findIndex((h, i) => !skip.includes(i) && re.test(h));
  for (let r = 0; r < Math.min(rows.length, 60); r++) {
    const headers = (rows[r] || []).map((c) => String(c ?? '').trim().toLowerCase());
    const date = find(headers, /date/);
    if (date < 0) continue;
    const debit = find(headers, /(debit|withdraw|\bdr\b)/, [date]);
    const credit = find(headers, /(credit|deposit|\bcr\b)/, [date]);
    const amount = find(headers, /amount/, [date]);
    if (debit < 0 && credit < 0 && amount < 0) continue;
    const used = [date, debit, credit, amount];
    return {
      headerRow: r,
      date,
      debit,
      credit,
      amount,
      type: find(headers, /(dr\/cr|cr\/dr|\btype\b)/, used),
      description: find(headers, /(particular|narration|description|details|remark)/, used),
      reference: find(headers, /(chq|cheque|ref|utr|transaction id)/, used),
      balance: find(headers, /bal/, used),
    };
  }
  return null;
}

/** Split CSV text into rows of cells, honouring quoted cells (e.g. "1,200.00"). Dates stay as typed. */
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** Turn the file into statement lines. Returns { lines, skipped }. */
function parseStatement(base64) {
  if (!base64) throw new Error('No file received');
  const buf = Buffer.from(String(base64), 'base64');
  const isSpreadsheet = (buf[0] === 0x50 && buf[1] === 0x4b) || (buf[0] === 0xd0 && buf[1] === 0xcf); // .xlsx (zip) or .xls
  let rows;
  if (isSpreadsheet) {
    let wb;
    try {
      wb = XLSX.read(buf, { type: 'buffer', cellDates: false });
    } catch {
      throw new Error('Could not read this file. Use .xlsx, .xls or .csv');
    }
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error('The file has no sheets');
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '', blankrows: false });
  } else {
    rows = csvRows(buf.toString('utf8').replace(/^﻿/, ''));
  }
  const cols = findColumns(rows);
  if (!cols) throw new Error('Could not find the statement columns. Expected a date column and debit/credit (or amount) columns.');

  const lines = [];
  let skipped = 0;
  for (const row of rows.slice(cols.headerRow + 1)) {
    const date = parseDate(row[cols.date]);
    if (!date) {
      skipped++;
      continue;
    }
    let amount = 0;
    let direction = null;
    if (cols.debit >= 0 || cols.credit >= 0) {
      const dr = cols.debit >= 0 ? parseNumber(row[cols.debit]) : 0;
      const cr = cols.credit >= 0 ? parseNumber(row[cols.credit]) : 0;
      if (dr && dr > 0) (amount = dr), (direction = 'out');
      else if (cr && cr > 0) (amount = cr), (direction = 'in');
    } else {
      const n = parseNumber(row[cols.amount]);
      if (n) {
        amount = Math.abs(n);
        const marker = cols.type >= 0 ? String(row[cols.type]).toLowerCase() : '';
        direction = /cr/.test(marker) || (n > 0 && !marker) ? 'in' : 'out';
      }
    }
    if (!direction || !amount) {
      skipped++;
      continue;
    }
    lines.push({
      date,
      description: String(cols.description >= 0 ? row[cols.description] : '').trim() || null,
      reference: String(cols.reference >= 0 ? row[cols.reference] : '').trim() || null,
      amount: round2(amount),
      direction,
      balance: cols.balance >= 0 && parseNumber(row[cols.balance]) !== null ? round2(parseNumber(row[cols.balance])) : null,
    });
  }
  if (!lines.length) throw new Error('No statement lines found in this file');
  return { lines, skipped };
}

module.exports = function attachStatement(router, h) {
  const { wrap, HttpError, bad, idOrNull } = h;

  /** Match unmatched statement lines of one account to uncleared books entries. Returns the number matched. */
  async function autoMatch(accountId) {
    const lines = await all(
      'SELECT id, date, amount, direction FROM bank_statement_lines WHERE account_id = ? AND matched_tx_id IS NULL ORDER BY date, id',
      [accountId]
    );
    if (!lines.length) return 0;
    const books = await all(
      `SELECT id, date, type, amount FROM transactions WHERE bank_account_id = ? AND cleared = 0 AND date >= date(?, '-${WINDOW_DAYS} days') AND date <= date(?, '+${WINDOW_DAYS} days')`,
      [accountId, lines[0].date, lines[lines.length - 1].date]
    );
    const used = new Set();
    let matched = 0;
    for (const line of lines) {
      const want = line.direction === 'in' ? 'income' : 'expense';
      const lineTime = Date.parse(line.date);
      let best = null;
      for (const t of books) {
        if (used.has(t.id) || t.type !== want || Math.abs(t.amount - line.amount) > 0.005) continue;
        const gap = Math.abs(Date.parse(t.date) - lineTime) / 86400000;
        if (gap > WINDOW_DAYS) continue;
        if (!best || gap < best.gap) best = { id: t.id, gap };
      }
      if (!best) continue;
      used.add(best.id);
      await run('UPDATE bank_statement_lines SET matched_tx_id = ? WHERE id = ?', [best.id, line.id]);
      await run('UPDATE transactions SET cleared = 1, cleared_at = ? WHERE id = ?', [new Date().toISOString(), best.id]);
      matched++;
    }
    return matched;
  }

  router.post(
    '/reconcile/statement/import',
    wrap(async (req, res) => {
      const accountId = idOrNull(req.body.account_id);
      if (!accountId || !(await get('SELECT id FROM bank_accounts WHERE id = ?', [accountId]))) throw bad('Choose the bank account this statement belongs to');
      let parsed;
      try {
        parsed = parseStatement(req.body.data);
      } catch (e) {
        throw bad(e.message);
      }
      const { lines, skipped } = parsed;
      const from = lines.reduce((m, l) => (l.date < m ? l.date : m), lines[0].date);
      const to = lines.reduce((m, l) => (l.date > m ? l.date : m), lines[0].date);
      // re-importing a statement replaces its lines for the same dates, so the same file twice does not double up
      // entries that were ticked only because of the old lines are unticked, so the new lines can match them again
      await run(
        `UPDATE transactions SET cleared = 0, cleared_at = NULL WHERE id IN
           (SELECT matched_tx_id FROM bank_statement_lines WHERE account_id = ? AND date >= ? AND date <= ? AND matched_tx_id IS NOT NULL)`,
        [accountId, from, to]
      );
      await run('DELETE FROM bank_statement_lines WHERE account_id = ? AND date >= ? AND date <= ?', [accountId, from, to]);
      for (const l of lines) {
        await run(
          'INSERT INTO bank_statement_lines (account_id, date, description, reference, amount, direction, balance) VALUES (?,?,?,?,?,?,?)',
          [accountId, l.date, l.description, l.reference, l.amount, l.direction, l.balance]
        );
      }
      const matched = await autoMatch(accountId);
      res.json({ imported: lines.length, skipped, from, to, matched, unmatched: lines.length - matched });
    })
  );

  router.get(
    '/reconcile/statement',
    wrap(async (req, res) => {
      const accountId = idOrNull(req.query.account);
      if (!accountId) throw bad('Choose a bank account');
      const lines = await all(
        `SELECT s.id, s.date, s.description, s.reference, s.amount, s.direction, s.balance, s.matched_tx_id,
           t.description AS book_description, t.amount AS book_amount
         FROM bank_statement_lines s LEFT JOIN transactions t ON t.id = s.matched_tx_id
         WHERE s.account_id = ? ORDER BY s.date DESC, s.id DESC LIMIT 500`,
        [accountId]
      );
      const range = await get('SELECT MIN(date) AS from_date, MAX(date) AS to_date FROM bank_statement_lines WHERE account_id = ?', [accountId]);
      // entries in the books for the statement period that the statement does not show (not ticked yet)
      const unmatchedBooks = range?.from_date
        ? await all(
            `SELECT t.id, t.date, t.type, t.amount, t.description FROM transactions t
             WHERE t.bank_account_id = ? AND t.cleared = 0 AND t.date >= ? AND t.date <= ? ORDER BY t.date, t.id LIMIT 500`,
            [accountId, range.from_date, range.to_date]
          )
        : [];
      res.json({
        from: range?.from_date || null,
        to: range?.to_date || null,
        lines,
        matched: lines.filter((l) => l.matched_tx_id).length,
        unmatched_statement: lines.filter((l) => !l.matched_tx_id).length,
        unmatched_books: unmatchedBooks,
      });
    })
  );

  router.post(
    '/reconcile/statement/rematch',
    wrap(async (req, res) => {
      const accountId = idOrNull(req.body.account_id);
      if (!accountId) throw bad('Choose a bank account');
      res.json({ matched: await autoMatch(accountId) });
    })
  );
};
