import { amountInWords, fmtDate } from '../format';

/** Page sizes in millimetres (portrait). */
export const PAGE_SIZES = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};

export const LAYOUTS = [
  { id: 'classic', label: 'Classic', desc: 'Clean lines, traditional' },
  { id: 'modern', label: 'Modern', desc: 'Colour header band' },
  { id: 'minimal', label: 'Minimal', desc: 'Lots of white space' },
  { id: 'bold', label: 'Bold', desc: 'Dark header, strong totals' },
];

/** CSS custom props used by the layouts. */
export function docStyle(design, pageSize) {
  const [w, h] = PAGE_SIZES[design.pageSize || 'A4'] || PAGE_SIZES.A4;
  const m = design.margin_mm ?? 19.05;
  return {
    '--accent': design.accent || '#16a34a',
    '--doc-font': `${design.fontSize || 12}px`,
    width: `${w}mm`,
    minHeight: `${h}mm`,
    padding: `${m}mm`,
    boxSizing: 'border-box',
    ...(pageSize ? {} : {}),
  };
}

export function StandaloneDocument({ doc, money, preview = false }) {
  const d = doc.design || {};
  const L = d.layout || 'classic';
  const co = doc.company || {};
  const cu = doc.customer || {};
  const items = doc.items || [];
  const cur = d.currency || '';
  const hasTax = doc.tax_total > 0;
  const hasHsn = items.some((i) => i.hsn);
  const title = doc.doc_type === 'estimate' ? 'ESTIMATE' : 'INVOICE';
  const fmt = (n) => (cur ? `${cur} ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : money(n));

  const header = (
    <div className={`sd-head sd-head-${L}`}>
      <div className="sd-co">
        <div>
          <div className="sd-co-name">{co.name}</div>
          {co.address && <div className="sd-small" style={{ whiteSpace: 'pre-line' }}>{co.address}</div>}
          <div className="sd-small">{[co.phone && `Ph: ${co.phone}`, co.email].filter(Boolean).join(' · ')}</div>
          {co.gstin && <div className="sd-small">GSTIN: {co.gstin}</div>}
        </div>
      </div>
      <div className="sd-title">
        <div className="sd-title-t">{title}</div>
        <div className="sd-title-n">{doc.number}</div>
        <div className="sd-small">Date: {fmtDate(doc.date)}</div>
        {doc.due_date && <div className="sd-small">{doc.doc_type === 'estimate' ? 'Valid until' : 'Due'}: {fmtDate(doc.due_date)}</div>}
      </div>
    </div>
  );

  return (
    <div className={`sd sd-${L} ${preview ? 'sd-preview' : ''}`} style={docStyle(d)}>
      {header}
      <div className="sd-parties">
        <div>
          <div className="sd-label">{doc.doc_type === 'estimate' ? 'Prepared for' : 'Bill to'}</div>
          <div className="sd-strong">{cu.name}</div>
          {cu.address && <div className="sd-small" style={{ whiteSpace: 'pre-line' }}>{cu.address}</div>}
          {cu.phone && <div className="sd-small">Ph: {cu.phone}</div>}
          {cu.email && <div className="sd-small">{cu.email}</div>}
          {cu.gstin && <div className="sd-small">GSTIN: {cu.gstin}</div>}
        </div>
        <div className="sd-right">
          <div className="sd-label">{doc.doc_type === 'estimate' ? 'Estimated total' : 'Amount due'}</div>
          <div className="sd-big">{fmt(doc.total)}</div>
        </div>
      </div>

      <table className="sd-table">
        <thead>
          <tr>
            <th style={{ width: 28 }}>#</th>
            <th>Description</th>
            {hasHsn && <th>HSN/SAC</th>}
            <th className="r">Qty</th>
            <th className="r">Rate</th>
            {hasTax && <th className="r">GST</th>}
            <th className="r">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{it.description}</td>
              {hasHsn && <td>{it.hsn}</td>}
              <td className="r">{it.qty}{it.unit ? ` ${it.unit}` : ''}</td>
              <td className="r">{fmt(it.rate)}</td>
              {hasTax && <td className="r">{it.tax_rate ? `${it.tax_rate}%` : '—'}</td>}
              <td className="r">{fmt(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="sd-bottom">
        <div className="sd-words">
          <div className="sd-label">Amount in words</div>
          <div className="sd-strong">{amountInWords(doc.total, cur || 'INR')}</div>
          {doc.notes && (
            <>
              <div className="sd-label" style={{ marginTop: 10 }}>Notes</div>
              <div className="sd-small" style={{ whiteSpace: 'pre-line' }}>{doc.notes}</div>
            </>
          )}
        </div>
        <div className="sd-totals">
          <div><span>Subtotal</span><span>{fmt(doc.subtotal)}</span></div>
          {hasTax && <div><span>GST</span><span>{fmt(doc.tax_total)}</span></div>}
          {doc.discount > 0 && <div><span>Discount</span><span>− {fmt(doc.discount)}</span></div>}
          <div className="sd-grand"><span>Total</span><span>{fmt(doc.total)}</span></div>
        </div>
      </div>

      {doc.terms && (
        <div className="sd-terms">
          <div className="sd-label">Terms</div>
          <div className="sd-small" style={{ whiteSpace: 'pre-line' }}>{doc.terms}</div>
        </div>
      )}

      <div className="sd-sign">
        <div><div className="sd-sign-line" />Receiver's signature</div>
        <div><div className="sd-sign-line" />For {co.name}</div>
      </div>
    </div>
  );
}
