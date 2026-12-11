import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import { Loader } from '../components/TopBar';
import { InvoiceDocument, JobCardDocument, QuoteDocument } from '../components/Documents';
import { StandaloneDocument, PAGE_SIZES } from '../components/DocMakerRender';
import { IconPrinter, IconX } from '../components/Icons';

/** Stand-alone print view: /print/invoice/:id and /print/job-card/:id */
export default function PrintPage({ kind }) {
  const { id } = useParams();
  const { money, settings } = useApp();
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');
  const [copies, setCopies] = useState(kind === 'job-card' ? 2 : 1);

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    api(kind === 'invoice' ? `/invoices/${id}` : kind === 'quote' ? `/quotes/${id}` : kind === 'doc' ? `/standalone-docs/${id}` : `/job-cards/${id}`)
      .then((d) => {
        setDoc(d);
        document.title = `${d.number} – ${d.customer_name}`;
      })
      .catch((e) => setError(e.message));
  }, [id, kind]);

  if (error) return <div className="print-page"><div className="error">{error}</div></div>;
  const pageCss = kind === 'doc' && doc ? (() => {
    const [w, h] = PAGE_SIZES[doc.design?.pageSize || 'A4'] || PAGE_SIZES.A4;
    return `@page { size: ${w}mm ${h}mm; margin: ${doc.design?.margin_mm ?? 19.05}mm; }`;
  })() : '';
  if (!doc) return <Loader />;

  return (
    <div className="print-page">
      {pageCss && <style>{pageCss}</style>}
      <div className="print-bar no-print">
        <div>
          <b>{doc.number}</b> <span className="muted">· {doc.customer_name}</span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {kind === 'job-card' && (
            <div className="seg">
              <button className={copies === 1 ? 'on' : ''} onClick={() => setCopies(1)}>1 copy</button>
              <button className={copies === 2 ? 'on' : ''} onClick={() => setCopies(2)}>Customer + office</button>
            </div>
          )}
          <button className="btn ghost" onClick={() => window.close()}><IconX /> Close</button>
          <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save PDF</button>
        </div>
      </div>
      {kind === 'doc' ? (
        <StandaloneDocument doc={doc} money={money} />
      ) : kind === 'invoice' ? (
        <InvoiceDocument inv={doc} settings={settings} money={money} />
      ) : kind === 'quote' ? (
        <QuoteDocument q={doc} settings={settings} money={money} />
      ) : (
        <>
          <JobCardDocument job={doc} settings={settings} money={money} copy="Customer copy" />
          {copies === 2 && (
            <div style={{ breakBefore: 'page', marginTop: 24 }}>
              <JobCardDocument job={doc} settings={settings} money={money} copy="Office copy" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
