/** GST analysis: output tax (sales invoices) vs input tax (purchase bills), by financial year (Apr–Mar) and month. Excel export. */
const XLSX = require('xlsx');
const { all } = require('./db');

module.exports = function attachGst(router, h) {
  const { wrap, HttpError, bad, todayStr } = h;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');

  // ---- financial year helpers (India: 1 April – 31 March), label like 2026-27 ----
  const fyLabel = (startYear) => `${startYear}-${pad((startYear + 1) % 100)}`;
  const fyOfDate = (d) => {
    const y = Number(d.slice(0, 4));
    const m = Number(d.slice(5, 7));
    return fyLabel(m >= 4 ? y : y - 1);
  };
  const fyBounds = (fy) => {
    const s = Number(fy.slice(0, 4));
    return { start: s, from: `${s}-04-01`, to: `${s + 1}-03-31` };
  };
  const validFy = (fy) => /^\d{4}-\d{2}$/.test(fy || '') && Number(fy.slice(5)) === (Number(fy.slice(0, 4)) + 1) % 100;
  const fyMonths = (start) =>
    Array.from({ length: 12 }, (_, i) => {
      const m = 4 + i; // April first
      const y = m > 12 ? start + 1 : start;
      return `${y}-${pad(((m - 1) % 12) + 1)}`;
    });

  /** Every bill line in the period, with the bill-level discount shared out so taxable values are correct. */
  async function billLines(from, to) {
    const out = [];
    const add = (side, r) => {
      const share = r.subtotal > 0 ? (Number(r.discount) || 0) * (r.amount / r.subtotal) : 0;
      const taxable = round2(r.amount - share);
      const rate = Number(r.tax_rate) || 0;
      out.push({ side, date: r.date, month: r.date.slice(0, 7), doc: r.doc, party: r.party, rate, taxable, tax: round2((taxable * rate) / 100) });
    };
    const purchases = await all(
      `SELECT pi.amount, pi.tax_rate, p.date, p.number AS doc, p.supplier_name AS party, p.subtotal, p.discount
       FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id
       WHERE p.status <> 'cancelled' AND p.date BETWEEN ? AND ?`,
      [from, to]
    );
    purchases.forEach((r) => add('input', r));
    const sales = await all(
      `SELECT ii.amount, ii.tax_rate, i.date, i.number AS doc, i.customer_name AS party, i.subtotal, i.discount
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.status <> 'cancelled' AND i.date BETWEEN ? AND ?`,
      [from, to]
    );
    sales.forEach((r) => add('output', r));
    return out;
  }

  function sumSide(lines, side) {
    const mine = lines.filter((l) => l.side === side);
    const docs = new Set(mine.map((l) => l.doc));
    return {
      taxable: round2(mine.reduce((s, l) => s + (l.rate > 0 ? l.taxable : 0), 0)),
      tax: round2(mine.reduce((s, l) => s + l.tax, 0)),
      nil_taxable: round2(mine.reduce((s, l) => s + (l.rate === 0 ? l.taxable : 0), 0)),
      bills: docs.size,
    };
  }

  async function buildReport(fy) {
    const { start, from, to } = fyBounds(fy);
    const lines = await billLines(from, to);
    const input = sumSide(lines, 'input');
    const output = sumSide(lines, 'output');

    let cumulative = 0;
    const months = fyMonths(start).map((m) => {
      const ml = lines.filter((l) => l.month === m);
      const i = sumSide(ml, 'input');
      const o = sumSide(ml, 'output');
      const net = round2(o.tax - i.tax);
      cumulative = round2(cumulative + net);
      return { month: m, output_taxable: o.taxable, output_tax: o.tax, input_taxable: i.taxable, input_tax: i.tax, net, cumulative };
    });

    const rateRows = (side) => {
      const map = new Map();
      lines
        .filter((l) => l.side === side)
        .forEach((l) => {
          const r = map.get(l.rate) || { rate: l.rate, taxable: 0, tax: 0 };
          r.taxable = round2(r.taxable + l.taxable);
          r.tax = round2(r.tax + l.tax);
          map.set(l.rate, r);
        });
      return [...map.values()].sort((a, b) => a.rate - b.rate);
    };

    return {
      fy,
      from,
      to,
      totals: { input, output, net: round2(output.tax - input.tax) },
      months,
      rates: { input: rateRows('input'), output: rateRows('output') },
      lines,
    };
  }

  // the list of financial years that have any bills, plus the current one
  router.get(
    '/gst/years',
    wrap(async (req, res) => {
      const current = fyOfDate(todayStr());
      const r = await all(
        `SELECT MIN(d) AS first FROM (SELECT MIN(date) AS d FROM purchases UNION ALL SELECT MIN(date) AS d FROM invoices)`
      );
      const years = new Set([current]);
      if (r[0] && r[0].first) {
        let s = Number(fyOfDate(r[0].first).slice(0, 4));
        const cur = Number(current.slice(0, 4));
        for (; s <= cur; s++) years.add(fyLabel(s));
      }
      res.json({ current, years: [...years].sort().reverse() });
    })
  );

  router.get(
    '/gst/report',
    wrap(async (req, res) => {
      const fy = req.query.fy || fyOfDate(todayStr());
      if (!validFy(fy)) throw bad('Choose a financial year like 2026-27');
      const { lines, ...report } = await buildReport(fy);
      res.json(report);
    })
  );

  router.get(
    '/gst/export',
    wrap(async (req, res) => {
      const fy = req.query.fy || fyOfDate(todayStr());
      if (!validFy(fy)) throw bad('Choose a financial year like 2026-27');
      const rep = await buildReport(fy);
      const t = rep.totals;
      const wb = XLSX.utils.book_new();

      const summary = [
        [`GST analysis — financial year ${fy} (1 Apr ${fy.slice(0, 4)} to 31 Mar ${rep.to.slice(0, 4)})`],
        [],
        ['', 'Taxable value (with GST)', 'Nil / without GST', 'Tax amount', 'Bills'],
        ['Output GST — sales invoices', t.output.taxable, t.output.nil_taxable, t.output.tax, t.output.bills],
        ['Input GST — purchase bills', t.input.taxable, t.input.nil_taxable, t.input.tax, t.input.bills],
        [],
        [t.net >= 0 ? 'Net GST payable (output − input)' : 'Net input credit to carry forward', '', '', Math.abs(t.net)],
        [],
        ['Output = GST charged on sales. Input = GST paid on purchases. Cancelled bills are left out. Discounts are shared across the lines of a bill.'],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Summary');

      const monthly = [
        ['Month', 'Sales taxable', 'Output GST', 'Purchase taxable', 'Input GST', 'Net payable', 'Cumulative'],
        ...rep.months.map((m) => [monthName(m.month), m.output_taxable, m.output_tax, m.input_taxable, m.input_tax, m.net, m.cumulative]),
        ['Total', t.output.taxable, t.output.tax, t.input.taxable, t.input.tax, t.net, ''],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(monthly), 'Monthly');

      const byRate = [['Side', 'GST rate %', 'Taxable value', 'GST amount']];
      rep.rates.output.forEach((r) => byRate.push(['Sales (output)', r.rate, r.taxable, r.tax]));
      rep.rates.input.forEach((r) => byRate.push(['Purchases (input)', r.rate, r.taxable, r.tax]));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(byRate), 'Rate-wise');

      const register = (side) => [
        ['Date', side === 'output' ? 'Invoice no.' : 'Purchase no.', side === 'output' ? 'Customer' : 'Supplier', 'GST rate %', 'Taxable value', 'GST amount', 'Total'],
        ...rep.lines
          .filter((l) => l.side === side)
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
          .map((l) => [l.date, l.doc, l.party, l.rate, l.taxable, l.tax, round2(l.taxable + l.tax)]),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(register('output')), 'Sales (output)');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(register('input')), 'Purchases (input)');

      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="GST-${fy}.xlsx"`);
      res.send(buf);
    })
  );

  function monthName(key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
};
