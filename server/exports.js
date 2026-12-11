/** Excel export for any list in the app. The browser sends the rows it is showing (after filters). */
const XLSX = require('xlsx');

module.exports = function attachExports(router, h) {
  const { wrap, bad } = h;
  const MAX_ROWS = 20000;

  router.post(
    '/export/xlsx',
    wrap(async (req, res) => {
      const b = req.body || {};
      if (!Array.isArray(b.headers) || !Array.isArray(b.rows)) throw bad('Nothing to export');
      if (b.rows.length > MAX_ROWS) throw bad(`Too many rows to export at once (${MAX_ROWS} max). Narrow the list with filters first.`);
      const title = String(b.title || 'Export').replace(/[\/?*[\]:]/g, ' ').trim().slice(0, 60) || 'Export';
      const headers = b.headers.map((x) => String(x));
      const body = b.rows.map((r) => (Array.isArray(r) ? r.map((c) => (typeof c === 'number' && Number.isFinite(c) ? c : String(c ?? ''))) : []));
      const ws = XLSX.utils.aoa_to_sheet([headers, ...body]);
      ws['!cols'] = headers.map((hd, i) => {
        const widest = body.slice(0, 300).reduce((m, r) => Math.max(m, String(r[i] ?? '').length), 0);
        return { wch: Math.min(45, Math.max(10, hd.length + 2, widest + 2)) };
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31));
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${title.replace(/"/g, '')}.xlsx"`);
      res.send(buf);
    })
  );
};
