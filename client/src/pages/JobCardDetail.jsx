import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import AccountSelect from '../components/AccountSelect';
import { JobCardDocument } from '../components/Documents';
import { IconEdit, IconTrash, IconPlus, IconFile, IconPrinter, IconCheck, IconWallet } from '../components/Icons';
import { JOB_STATUS, PAYMENT_MODES, fmtDate, fmtDateTime, modeLabel, today, currencySymbol } from '../format';
import { JobPhotos } from '../components/JobPhotos';
import { JobBadge } from './JobCards';

export default function JobCardDetail() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { money, notify, isAdmin, settings } = useApp();
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => api(`/job-cards/${id}`).then(setJob).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (status) => {
    try {
      await api(`/job-cards/${id}/status`, { method: 'PATCH', body: { status } });
      notify('Status updated');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this job card?')) return;
    try {
      await api(`/job-cards/${id}`, { method: 'DELETE' });
      notify('Job card deleted');
      goBack(nav, '/job-cards');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!job)
    return (
      <>
        <TopBar title="Job card" back backTo="/job-cards" crumbs={[['Job cards', '/job-cards'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const balance = Math.max((job.estimated_cost || 0) - job.paid, 0);

  return (
    <>
      <TopBar
        crumbs={[['Job cards', '/job-cards'], [job.number]]}
        back
        backTo="/job-cards"
        action={
          <>
            {isAdmin && <button className="btn danger only-desktop" onClick={remove}><IconTrash /></button>}
            <button className="btn ghost" onClick={() => nav(`/job-cards/${id}/edit`)}><IconEdit /><span className="only-desktop">Edit</span></button>
            <button className="btn ghost" onClick={() => window.open(`/print/job-card/${id}`, '_blank')}><IconPrinter /><span className="only-desktop">Print receipt</span></button>
            {job.invoice_id ? (
              <button className="btn" onClick={() => nav(`/invoices/${job.invoice_id}`)}><IconFile /><span className="only-desktop">{job.invoice_number}</span></button>
            ) : (
              <button className="btn green" onClick={() => nav(`/invoices/new?kind=service&job_card_id=${id}`)}><IconFile /><span className="only-desktop">Create invoice</span></button>
            )}
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{job.number}</h1>
          <JobBadge s={job.status} />
        </div>
        <div className="ph-sub">{job.customer_name} · {job.device_type}{job.capacity ? ` ${job.capacity}` : ''} · received {fmtDate(job.received_date)} · opened {fmtDateTime(job.created_at)}</div>
      </TopBar>

      {sp.get('created') && (
        <div className="card card-b mb row between wrap" style={{ borderColor: 'var(--green)', background: 'var(--green-softer)' }}>
          <div className="row"><span className="ico sm green"><IconCheck /></span><b>Job card {job.number} created.</b> Print the receipt and give it to the customer.</div>
          <button className="btn green sm" onClick={() => window.open(`/print/job-card/${id}`, '_blank')}><IconPrinter /> Print receipt</button>
        </div>
      )}

      <div className="grid g2 g4-md">
        <Kpi label="Estimated charge" value={job.estimated_cost ? money(job.estimated_cost) : '—'} hint="Quoted to customer" />
        <Kpi label="Paid so far" value={<span className="in">{money(job.paid)}</span>} hint={`${job.payments.length} payment(s)`} icon={IconWallet} iconTone="green" />
        <Kpi label="Balance (estimate)" value={money(balance)} hint={job.invoice_number ? `Invoiced: ${job.invoice_number}` : 'Not invoiced yet'} />
        <Kpi tone="dark" label="Expected delivery" value={job.expected_date ? fmtDate(job.expected_date) : '—'} hint={job.delivered_date ? `Delivered ${fmtDate(job.delivered_date)}` : job.technician ? `Technician: ${job.technician}` : ''} />
      </div>

      <div className="card section">
        <div className="card-h"><h3>Progress</h3><span className="sub">Tap to update status</span></div>
        <div className="card-b">
          <div className="chips wrap">
            {JOB_STATUS.map((s) => (
              <button key={s.id} className={`chip ${job.status === s.id ? 'on' : ''}`} onClick={() => job.status !== s.id && setStatus(s.id)}>
                {job.status === s.id && <IconCheck width={14} height={14} />}
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="layout-2-1 section">
        <div className="card" style={{ padding: 12, background: 'var(--surface-2)' }}>
          <JobCardDocument job={job} settings={settings} money={money} copy="Preview" />
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-h">
              <h3>Payments</h3>
              <button className="btn sm green" onClick={() => setPaying(true)}><IconPlus /> Add</button>
            </div>
            {job.payments.length === 0 ? (
              <div className="card-b small muted">No advance or payment yet.</div>
            ) : (
              <div className="list">
                {job.payments.map((p) => (
                  <Link key={p.id} to={`/transactions/${p.id}`} className="li">
                    <div className="grow">
                      <div className="li-t">{fmtDate(p.date)}</div>
                      <div className="li-s ellipsis">{modeLabel(p.payment_mode)} · {p.description}</div>
                    </div>
                    <div className="li-amt in">{money(p.amount)}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <JobPhotos jobId={job.id} />
          {job.invoices.length > 0 && (
            <div className="card">
              <div className="card-h"><h3>Invoices</h3></div>
              <div className="list">
                {job.invoices.map((i) => (
                  <Link key={i.id} to={`/invoices/${i.id}`} className="li">
                    <span className="ico sm green"><IconFile /></span>
                    <div className="grow"><div className="li-t">{i.number}</div><div className="li-s">{fmtDate(i.date)}{i.status === 'cancelled' ? ' · cancelled' : ''}</div></div>
                    <div className="li-amt">{money(i.total)}</div>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {isAdmin && <button className="btn danger block only-mobile" onClick={remove}><IconTrash /> Delete job card</button>}
        </div>
      </div>

      {paying && (
        <Sheet title="Record payment / advance" onClose={() => setPaying(false)}>
          <PayForm
            currency={settings.currency}
            projectId={job?.project_id}
            defaultAmount={balance || ''}
            onSubmit={async (f) => {
              await api(`/job-cards/${id}/payments`, { method: 'POST', body: f });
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

export function PayForm({ currency, defaultAmount, onSubmit, max, projectId = null }) {
  const [f, setF] = useState({ amount: defaultAmount ? String(defaultAmount) : '', date: today(), payment_mode: 'cash', bank_account_id: '', reference: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await onSubmit(f);
        } catch (err) {
          setError(err.message);
          setBusy(false);
        }
      }}
    >
      {error && <div className="error">{error}</div>}
      <div className="field">
        <label>Amount</label>
        <div className="amount-field">
          <span>{currencySymbol(currency)}</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" max={max} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required autoFocus />
        </div>
      </div>
      <div className="frow">
        <div className="field"><label>Date</label><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></div>
        <div className="field"><label>Reference</label><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="UTR / cheque no." /></div>
      </div>
      <div className="chips wrap">
        {PAYMENT_MODES.map((m) => (
          <button type="button" key={m.id} className={`chip ${f.payment_mode === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, payment_mode: m.id })}>{m.label}</button>
        ))}
      </div>
      <AccountSelect mode={f.payment_mode} value={f.bank_account_id} projectId={projectId} onChange={(id) => setF({ ...f, bank_account_id: id })} />
      <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button>
    </form>
  );
}
