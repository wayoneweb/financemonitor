import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Kpi } from '../components/TopBar';
import { QuoteDocument } from '../components/Documents';
import { IconEdit, IconPrinter, IconFile, IconCheck, IconX, IconTrash } from '../components/Icons';
import { fmtDate } from '../format';
import { QuoteBadge } from './Quotes';

export default function QuoteDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, settings, isAdmin } = useApp();
  const [q, setQ] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api(`/quotes/${id}`).then(setQ).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (status) => {
    try {
      await api(`/quotes/${id}/status`, { method: 'PATCH', body: { status } });
      notify(`Marked as ${status}`);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const convert = async () => {
    if (!window.confirm('Create an invoice from this quotation? The quotation will be locked.')) return;
    try {
      const r = await api(`/quotes/${id}/convert`, { method: 'POST' });
      notify(`Invoice ${r.number} created`);
      nav(`/invoices/${r.id}`);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this quotation?')) return;
    try {
      await api(`/quotes/${id}`, { method: 'DELETE' });
      notify('Quotation deleted');
      goBack(nav, '/quotes');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!q)
    return (
      <>
        <TopBar title="Quotation" back backTo="/quotes" crumbs={[['Quotations', '/quotes'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const locked = q.status === 'invoiced';
  const expired = q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10) && !['accepted', 'invoiced'].includes(q.status);

  return (
    <>
      <TopBar
        crumbs={[['Quotations', '/quotes'], [q.number]]}
        back
        backTo="/quotes"
        action={
          <>
            {isAdmin && !locked && <button className="btn danger" onClick={remove} aria-label="Delete"><IconTrash /></button>}
            {!locked && <button className="btn ghost" onClick={() => nav(`/quotes/${id}/edit`)}><IconEdit /><span className="only-desktop">Edit</span></button>}
            <button className="btn ghost" onClick={() => window.open(`/print/quote/${id}`, '_blank')}><IconPrinter /><span className="only-desktop">Print / PDF</span></button>
            {q.status === 'accepted' && <button className="btn green" onClick={convert}><IconFile /><span className="only-desktop">Make invoice</span></button>}
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{q.number}</h1>
          <QuoteBadge s={q.status} />
          {expired && <span className="badge danger">Expired</span>}
        </div>
        <div className="ph-sub">{q.customer_name}{q.subject ? ` · ${q.subject}` : ''} · {fmtDate(q.date)}</div>
      </TopBar>

      <div className="grid g2 g4-md">
        <Kpi label="Quotation total" value={money(q.total)} hint={`${q.items.length} line(s)`} />
        <Kpi label="Valid until" value={q.valid_until ? fmtDate(q.valid_until) : '—'} hint={expired ? <span className="danger bold">Expired</span> : 'Offer deadline'} />
        <Kpi label="Status" value={<span style={{ fontSize: 16 }}>{q.status === 'draft' ? 'Draft' : q.status[0].toUpperCase() + q.status.slice(1)}</span>} hint={q.invoice_number ? `Invoice ${q.invoice_number}` : 'Not yet invoiced'} />
        <Kpi tone="green" label="Type" value={<span style={{ fontSize: 16 }}>{q.kind === 'data_recovery' ? 'Data recovery' : q.kind === 'software' ? 'Software' : 'General'}</span>} hint="Quotation category" />
      </div>

      {!locked && (
        <div className="card section">
          <div className="card-h"><h3>Update status</h3><span className="sub">Tap to record the customer's response</span></div>
          <div className="card-b btn-row" style={{ flexWrap: 'wrap' }}>
            <button className="btn ghost sm" onClick={() => setStatus('sent')}>Mark as sent</button>
            <button className="btn green sm" onClick={() => setStatus('accepted')}><IconCheck /> Accepted</button>
            <button className="btn ghost sm" onClick={() => setStatus('rejected')}><IconX /> Rejected</button>
            {q.status !== 'draft' && <button className="btn ghost sm" onClick={() => setStatus('draft')}>Back to draft</button>}
          </div>
        </div>
      )}

      <div className="section" style={{ maxWidth: 860, margin: '16px auto 0' }}>
        <div className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
          <QuoteDocument q={q} settings={settings} money={money} />
        </div>
      </div>
    </>
  );
}
