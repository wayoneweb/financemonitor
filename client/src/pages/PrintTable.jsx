import { useApp } from '../AppContext';
import { useNavigate } from 'react-router-dom';
import { IconPrinter, IconX } from '../components/Icons';

/** Read the rows the list page stored in sessionStorage (see exportTable.js exportPdf). */
function readExport() {
  try {
    return JSON.parse(sessionStorage.getItem('wayone-export') || 'null');
  } catch {
    return null;
  }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fmtNum = (v) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Printable table of a list: /print/table (use Print → Save as PDF) */
export default function PrintTable() {
  const { settings } = useApp();
  const nav = useNavigate();
  const data = readExport();
  document.documentElement.dataset.theme = 'light';

  if (!data) {
    return (
      <div className="print-page">
        <div className="print-bar no-print">
          <button className="btn ghost" onClick={() => nav(-1)}><IconX /> Close</button>
        </div>
        <div className="error">Nothing to print. Go back to the list and press PDF again.</div>
      </div>
    );
  }

  const generated = new Date(data.generated).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  // short values (dates, amounts, modes) stay on one line; long text such as descriptions wraps
  const noWrap = (v) => isNum(v) || (typeof v === 'string' && v.length <= 14);
  return (
    <div className="print-page">
      {/* landscape A4 so every column fits; the table is sized to the page, not scrolled */}
      <style>{`
        @page { size: A4 landscape; margin: 10mm; }
        .print-table .table-wrap { overflow: visible !important; margin-top: 10px !important; }
        .print-table table { width: 100% !important; min-width: 0 !important; table-layout: auto; font-size: 11px; }
        .print-table th, .print-table td { padding: 5px 7px !important; vertical-align: top; }
        .print-table th { white-space: nowrap; }
        .print-table td.nw { white-space: nowrap; }
        .print-table thead { display: table-header-group; }
        .print-table tr { break-inside: avoid; }
        @media print { .print-page { padding: 0 !important; } .print-table .table-wrap { overflow: visible !important; } }
      `}</style>
      <div className="print-bar no-print">
        <button className="btn ghost" onClick={() => window.close()}><IconX /> Close</button>
        <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save as PDF</button>
      </div>
      <div className="doc print-table" style={{ maxWidth: 'none' }}>
        <div className="doc-head">
          <div className="doc-co">
            <div>
              <div className="doc-co-name">{settings.company_name}</div>
              {settings.company_gstin && <div className="doc-co-line">GSTIN: {settings.company_gstin}</div>}
            </div>
          </div>
          <div className="doc-title">
            <div className="doc-title-t">{data.heading || data.title}</div>
            <div className="doc-co-line">{data.heading && data.heading !== data.title ? `${data.title} · ` : ''}{data.rows.length} {data.rows.length === 1 ? 'row' : 'rows'} · generated {generated}</div>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table className="table">
            <thead>
              <tr>
                {data.headers.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((v, ci) => (
                    <td key={ci} className={`${isNum(v) ? 'r' : ''} ${noWrap(v) ? 'nw' : ''}`.trim()}>{isNum(v) ? fmtNum(v) : v === '' || v === null || v === undefined ? '—' : String(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
