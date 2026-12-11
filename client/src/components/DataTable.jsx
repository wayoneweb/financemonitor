import { useState } from 'react';
import { useIsDesktop } from '../hooks';
import { exportExcel, exportPdf } from '../exportTable';
import { IconDownload, IconPrinter } from './Icons';

const PAGE_SIZE = 50;

/** Numbers to show: first, last and a window around the current page, with gaps as '…' */
function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('…');
    out.push(n);
  });
  return out;
}

/** Page navigation: first / previous / numbers / next / last, with a "x–y of n" summary */
export function Pager({ page, pages, total, pageSize = PAGE_SIZE, onPage }) {
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="pager-info">{from}–{to} of {total}</span>
      <div className="pager-btns">
        <button className="pg" disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page">«</button>
        <button className="pg" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
        {pageNumbers(page, pages).map((n, i) =>
          n === '…' ? (
            <span key={`gap-${i}`} className="pg-gap">…</span>
          ) : (
            <button key={n} className={`pg ${n === page ? 'on' : ''}`} onClick={() => onPage(n)} aria-current={n === page ? 'page' : undefined}>
              {n}
            </button>
          )
        )}
        <button className="pg" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
        <button className="pg" disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page">»</button>
      </div>
    </nav>
  );
}

/** Excel / PDF buttons for the rows currently in the list */
export function ExportBar({ title, heading, columns, rows }) {
  const [busy, setBusy] = useState(false);
  const xlsx = async () => {
    setBusy(true);
    try {
      await exportExcel(title, columns, rows);
    } catch (e) {
      window.alert(e.message || 'Export failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="export-bar">
      <span className="xs muted">{rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
      <button className="btn sm ghost" onClick={xlsx} disabled={busy || rows.length === 0}><IconDownload /> {busy ? 'Exporting…' : 'Excel'}</button>
      <button className="btn sm ghost" onClick={() => exportPdf(title, columns, rows, heading)} disabled={rows.length === 0}><IconPrinter /> PDF</button>
    </div>
  );
}

/**
 * Responsive data view: a real table on desktop, a card list on mobile.
 * columns: [{ key, label, align: 'r'|'c', render(row), className, exportValue(row), exportable }]
 * mobile(row) → JSX for the mobile list item content
 * Lists longer than 50 rows are split into pages. Pass exportName (the list's title) to show Excel and PDF buttons.
 */
export default function DataTable({ columns, rows, rowKey = 'id', onRowClick, mobile, footer, empty, pageSize = PAGE_SIZE, exportName, pdfHeading }) {
  const desktop = useIsDesktop();
  const [page, setPage] = useState(1);
  if (!rows.length) return empty || null;

  const paged = pageSize > 0 && rows.length > pageSize;
  const pages = paged ? Math.ceil(rows.length / pageSize) : 1;
  const cur = Math.min(page, pages); // stay in range when the list gets shorter
  const shown = paged ? rows.slice((cur - 1) * pageSize, cur * pageSize) : rows;
  const pager = paged ? <Pager page={cur} pages={pages} total={rows.length} pageSize={pageSize} onPage={setPage} /> : null;
  const bar = exportName ? <ExportBar title={exportName} heading={pdfHeading} columns={columns} rows={rows} /> : null;

  if (!desktop && mobile) {
    return (
      <>
        {bar}
        <div className="list">
          {shown.map((r) => (
            <div key={r[rowKey]} className={`li ${onRowClick ? 'click' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {mobile(r)}
            </div>
          ))}
        </div>
        {pager}
      </>
    );
  }

  return (
    <>
      {bar}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={c.align || ''} style={c.width ? { width: c.width } : undefined}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r[rowKey]} className={onRowClick ? 'click' : ''} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {columns.map((c) => (
                  <td key={c.key} className={`${c.align || ''} ${c.className || ''}`}>
                    {c.render ? c.render(r) : r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footer && <tfoot>{footer}</tfoot>}
        </table>
      </div>
      {pager}
    </>
  );
}
