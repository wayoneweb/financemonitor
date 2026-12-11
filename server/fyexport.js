/**
 * Financial-year pack: one Excel workbook for an Indian financial year (1 April – 31 March).
 * Sheets: Summary, Transactions, Sales invoices, Purchase bills, Salary, Bank accounts.
 * Route: GET /export/fy.xlsx?fy=2026-27
 */
const XLSX = require('xlsx');
const { all } = require('./db');

const pad2 = (n) => String(n).padStart(2, '0');

/** "2026-27" -> { from, to, label, startYear } */
function fyBounds(fy) {
  const s = Number(fy.slice(0, 4));
  return {
    startYear: s,
    from: `${s}-04-01`,
    to: `${s + 1}-03-31`,
    monthFrom: `${s}-04`,
    monthTo: `${s + 1}-03`,
    label: `FY ${s}-${pad2((s + 1) % 100)}`,
  };
}

const validFy = (fy) => /^\d{4}-\d{2}$/.test(fy || '') && Number(fy.slice(5)) === (Number(fy.slice(0, 4)) + 1) % 100;

function toSheet(headers, rows) {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map((hd, i) => {
    const widest = rows.slice(0, 300).reduce((m, r) => Math.max(m, String(r[i] ?? '').length), 0);
    return { wch: Math.min(45, Math.max(10, hd.length + 2, widest + 2)) };
  });
  return ws;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

module.exports = function attachFyExport(router, h) {
  const { wrap, bad } = h;

  router.get(
    '/export/fy.xlsx',
    wrap(async (req, res) => {
      const fy = String(req.query.fy || '');
      if (!validFy(fy)) throw bad('Choose a financial year like 2026-27');
      const b = fyBounds(fy);

      const txs = await all(
        `SELECT t.date, t.type, t.amount, c.name AS category, pr.name AS project, pa.name AS party, t.payment_mode, t.reference, t.description
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         LEFT JOIN projects pr ON pr.id = t.project_id
         LEFT JOIN parties pa ON pa.id = t.party_id
         WHERE t.date >= ? AND t.date <= ? ORDER BY t.date, t.id`,
        [b.from, b.to]
      );
      const invoices = await all(
        'SELECT number, date, customer_name, kind, subtotal, tax_total, discount, total, status FROM invoices WHERE date >= ? AND date <= ? ORDER BY date, seq',
        [b.from, b.to]
      );
      const purchases = await all(
        'SELECT number, date, bill_no, supplier_name, subtotal, tax_total, total, status FROM purchases WHERE date >= ? AND date <= ? ORDER BY date, seq',
        [b.from, b.to]
      );
      const salary = await all(
        `SELECT p.month, s.name AS staff, p.date, p.base, p.bonus, p.deductions, p.net, p.payment_mode
         FROM salary_payments p JOIN staff s ON s.id = p.staff_id
         WHERE p.month >= ? AND p.month <= ? ORDER BY p.month, s.name`,
        [b.monthFrom, b.monthTo]
      );
      const banks = await all('SELECT * FROM bank_accounts ORDER BY active DESC, name COLLATE NOCASE');

      const income = round2(txs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
      const expense = round2(txs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));
      const activeInv = invoices.filter((i) => i.status !== 'cancelled');
      const activeBills = purchases.filter((p) => p.status !== 'cancelled');

      const summary = [
        ['Financial year', b.label],
        ['Period', `${b.from} to ${b.to}`],
        ['', ''],
        ['Money in (transactions)', income],
        ['Money out (transactions)', expense],
        ['Net cash movement', round2(income - expense)],
        ['', ''],
        ['Transactions', txs.length],
        ['Sales invoices (not cancelled)', activeInv.length],
        ['Sales invoice total', round2(activeInv.reduce((s, i) => s + i.total, 0))],
        ['Purchase bills (not cancelled)', activeBills.length],
        ['Purchase bill total', round2(activeBills.reduce((s, p) => s + p.total, 0))],
        ['Salary payments', salary.length],
        ['Salary paid (net)', round2(salary.reduce((s, r) => s + r.net, 0))],
        ['Bank accounts on record', banks.length],
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, toSheet(['Item', 'Value'], summary), 'Summary');
      XLSX.utils.book_append_sheet(
        wb,
        toSheet(
          ['Date', 'Type', 'Amount', 'Category', 'Project', 'Party', 'Payment mode', 'Reference', 'Description'],
          txs.map((t) => [t.date, t.type === 'income' ? 'Money in' : 'Money out', t.amount, t.category || '', t.project || 'General', t.party || '', t.payment_mode || '', t.reference || '', t.description || ''])
        ),
        'Transactions'
      );
      XLSX.utils.book_append_sheet(
        wb,
        toSheet(
          ['Invoice no', 'Date', 'Customer', 'Kind', 'Subtotal', 'Tax', 'Discount', 'Total', 'Status'],
          invoices.map((i) => [i.number, i.date, i.customer_name, i.kind, i.subtotal, i.tax_total, i.discount, i.total, i.status])
        ),
        'Sales invoices'
      );
      XLSX.utils.book_append_sheet(
        wb,
        toSheet(
          ['Purchase no', 'Date', 'Supplier bill no', 'Supplier', 'Subtotal', 'Tax', 'Total', 'Status'],
          purchases.map((p) => [p.number, p.date, p.bill_no || '', p.supplier_name, p.subtotal, p.tax_total, p.total, p.status])
        ),
        'Purchase bills'
      );
      XLSX.utils.book_append_sheet(
        wb,
        toSheet(
          ['Month', 'Staff', 'Paid on', 'Basic', 'Bonus', 'Deductions', 'Net paid', 'Paid from'],
          salary.map((r) => [r.month, r.staff, r.date, r.base, r.bonus, r.deductions, r.net, r.payment_mode])
        ),
        'Salary'
      );
      XLSX.utils.book_append_sheet(
        wb,
        toSheet(
          ['Account name', 'Bank', 'Account no (last 4 shown)', 'IFSC', 'Branch', 'Type', 'Opening balance', 'Opening date', 'Status'],
          banks.map((k) => [k.name, k.bank_name || '', k.account_number ? `XXXX${String(k.account_number).slice(-4)}` : '', k.ifsc || '', k.branch || '', k.account_type, k.opening_balance, k.opening_date || '', k.active ? 'Active' : 'Inactive'])
        ),
        'Bank accounts'
      );

      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="Accounts-${fy}.xlsx"`);
      res.send(buf);
    })
  );
};
