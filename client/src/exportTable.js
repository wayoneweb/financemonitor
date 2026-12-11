import { api } from './api';

/** Turn whatever a column renders (text, numbers, small components) into plain text. */
function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'object' && node.props) {
    if (typeof node.type === 'function') {
      try {
        return text(node.type({ ...node.props }));
      } catch {
        return text(node.props.children);
      }
    }
    // block elements (title + subtitle) must not run together: "Staff Salary" + "Staff Salary"
    const inner = text(node.props.children);
    return node.type === 'div' || node.type === 'p' ? ` ${inner} ` : inner;
  }
  return '';
}

// "₹1,998.00", "−₹4,804", "12,345" -> numbers; dates, phone numbers and words stay as text
function asValue(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  const m = t.match(/^([-−+])?\s*₹?\s*(\d{1,3}(,\d{2,3})*|\d+)(\.\d+)?$/);
  if (!m) return t;
  if (/^0\d/.test(m[2].replace(/,/g, ''))) return t; // keep leading zeros (codes, phone numbers)
  const n = Number(`${m[1] === '−' || m[1] === '-' ? '-' : ''}${m[2].replace(/,/g, '')}${m[4] || ''}`);
  return Number.isFinite(n) ? n : t;
}

/** Headers and plain rows for the columns that are shown (action columns are skipped). */
export function tableData(columns, rows) {
  const cols = columns.filter((c) => c.label && c.exportable !== false);
  const headers = cols.map((c) => String(c.label).replace(/\s*\(optional\)$/, ''));
  const data = rows.map((r) =>
    cols.map((c) => {
      if (c.exportValue) return c.exportValue(r);
      if (c.render) return asValue(text(c.render(r)));
      const v = r[c.key];
      return v === null || v === undefined ? '' : v;
    })
  );
  return { headers, rows: data };
}

const fileSafe = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'export';
const todayStamp = () => new Date().toISOString().slice(0, 10);

/** Excel (.xlsx) of the rows currently filtered in the list (all pages, not just the one on screen) */
export async function exportExcel(title, columns, rows) {
  const { headers, rows: data } = tableData(columns, rows);
  const res = await api('/export/xlsx', { method: 'POST', body: { title, headers, rows: data }, raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileSafe(title)}-${todayStamp()}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** PDF: opens a print-ready page with the same rows; use Print → Save as PDF */
export function exportPdf(title, columns, rows, heading) {
  const { headers, rows: data } = tableData(columns, rows);
  sessionStorage.setItem('wayone-export', JSON.stringify({ title, heading: heading || title, headers, rows: data, generated: new Date().toISOString() }));
  window.open('/print/table', '_blank');
}
