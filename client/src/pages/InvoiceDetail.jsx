import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import { InvoiceDocument } from '../components/Documents';
import { IconEdit, IconTrash, IconPlus, IconPrinter, IconX, IconWallet, IconCheck } from '../components/Icons';
import { fmtDate, modeLabel } from '../format';
import { PayBadge } from './Invoices';
import { PayForm } from './JobCardDetail';

export default function InvoiceDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin, settings } = useApp();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => api(`/invoices/${id}`).then(setInv).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const call = async (fn, msg) => {
    try {
      await fn();
      notify(msg);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this invoice permanently?')) return;
    try {
      await api(`/invoices/${id}`, { method: 'DELETE' });
      notify('Invoice deleted');
      goBack(nav, '/invoices');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!inv)
    return (
      <>
        <TopBar title="Invoice" back backTo="/invoices" crumbs={[['Invoices', '/invoices'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const cancelled = inv.status === 'cancelled';

  return (
    <>
      <TopBar
        crumbs={[['Invoices', '/invoices'], [inv.number]]}
        back
        backTo="/invoices"
        action={
          <>
            {isAdmin && <button className="btn danger only-desktop" onClick={remove} title="Delete"><IconTrash /></button>}
            {!cancelled && <button className="btn ghost" onClick={() => nav(`/invoices/${id}/edit`)}><IconEdit /><span className="only-desktop">Edit</span></button>}
            <button className="btn ghost" onClick={() => window.open(`/print/invoice/${id}`, '_blank')}><IconPrinter /><span className="only-desktop">Print / PDF</span></button>
            {!cancelled && inv.balance > 0 && <button className="btn green" onClick={() => setPaying(true)}><IconPlus /><span className="only-desktop">Record payment</span></button>}
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{inv.number}</h1>
          <PayBadge s={inv.payment_status} />
        </div>
        <div className="ph-sub">
          {inv.kind === 'goods' ? 'Goods invoice' : 'Service invoice'} · {inv.customer_name} · {fmtDate(inv.date)}
          {inv.project_name && ` · ${inv.project_name}`}
        </div>
      </TopBar>

      <div className="grid g2 g4-md">
        <Kpi label="Invoice total" value={money(inv.total)} hint={`${inv.items.length} line(s)`} />
        <Kpi tone="green" label="Received" value={money(inv.paid)} hint={`${inv.payments.length} payment(s)`} icon={IconCheck} />
        <Kpi tone={inv.balance > 0 ? 'dark' : ''} label="Balance due" value={money(inv.balance)} hint={inv.due_date ? `Due ${fmtDate(inv.due_date)}` : 'No due date'} icon={IconWallet} />
        <Kpi label="Income head" value={<span style={{ fontSize: 16 }}>{inv.category_name || '—'}</span>} hint={inv.job_card_number ? `Job card ${inv.job_card_number}` : inv.consultation_number ? `Session ${inv.consultation_number}` : 'Direct invoice'} />
      </div>

      {!cancelled && inv.balance > 0 && (
        <button className="btn green block lg only-mobile section" onClick={() => setPaying(true)}><IconPlus /> Record payment</button>
      )}

      <div className="layout-2-1 section">
        <div className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
          <InvoiceDocument inv={inv} settings={settings} money={money} />
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Payments</h3></div>
            {inv.payments.length === 0 ? (
              <div className="card-b small muted">No payment received yet.</div>
            ) : (
              <div className="list">
                {inv.payments.map((p) => (
                  <Link key={p.id} to={`/transactions/${p.id}`} className="li">
                    <div className="grow">
                      <div className="li-t">{fmtDate(p.date)}</div>
                      <div className="li-s ellipsis">{modeLabel(p.payment_mode)}{p.reference ? ` · ${p.reference}` : ''}</div>
                    </div>
                    <div className="li-amt in">{money(p.amount)}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-h"><h3>Links</h3></div>
            <div className="card-b">
              {inv.job_card_id && <div className="kv-row"><span className="k">Job card</span><Link className="v link" to={`/job-cards/${inv.job_card_id}`}>{inv.job_card_number}</Link></div>}
              {inv.consultation_id && <div className="kv-row"><span className="k">Consultation</span><Link className="v link" to={`/consultations/${inv.consultation_id}`}>{inv.consultation_number}</Link></div>}
              <div className="kv-row"><span className="k">Project</span><span className="v">{inv.project_name || 'General (company)'}</span></div>
              <div className="kv-row"><span className="k">Customer phone</span><span className="v">{inv.customer_phone || '—'}</span></div>
            </div>
          </div>
          {isAdmin && (
            <div className="btn-row">
              {cancelled ? (
                <button className="btn ghost" onClick={() => call(() => api(`/invoices/${id}/restore`, { method: 'POST' }), 'Invoice restored')}>Restore invoice</button>
              ) : (
                <button className="btn ghost" onClick={() => window.confirm('Cancel this invoice?') && call(() => api(`/invoices/${id}/cancel`, { method: 'POST' }), 'Invoice cancelled')}><IconX /> Cancel invoice</button>
              )}
              <button className="btn danger only-mobile" onClick={remove}><IconTrash /> Delete</button>
            </div>
          )}
        </div>
      </div>

      {paying && (
        <Sheet title={`Payment for ${inv.number}`} onClose={() => setPaying(false)}>
          <PayForm
            currency={settings.currency}
            projectId={inv.project_id}
            defaultAmount={inv.balance}
            max={inv.balance}
            onSubmit={async (f) => {
              await api(`/invoices/${id}/payments`, { method: 'POST', body: f });
              notify('Payment recorded');
              setPaying(false);
              load();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
