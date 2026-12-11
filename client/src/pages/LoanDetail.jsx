import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import AccountSelect from '../components/AccountSelect';
import DataTable from '../components/DataTable';
import { IconEdit, IconPlus, IconTrash, IconIn, IconOut, IconClock, IconCheck, IconWallet } from '../components/Icons';
import { fmtDate, modeLabel, PAYMENT_MODES, today, currencySymbol } from '../format';
import { StatusBadge } from './Dashboard';

export default function LoanDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin } = useApp();
  const [loan, setLoan] = useState(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => api(`/loans/${id}`).then(setLoan).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const remove = async () => {
    if (!window.confirm('Delete this loan and all its repayments?')) return;
    try {
      await api(`/loans/${id}`, { method: 'DELETE' });
      notify('Loan deleted');
      goBack(nav, '/loans');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const removePayment = async (pid) => {
    if (!window.confirm('Delete this repayment?')) return;
    try {
      await api(`/loan-payments/${pid}`, { method: 'DELETE' });
      notify('Repayment deleted');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!loan)
    return (
      <>
        <TopBar title="Loan" back backTo="/loans" crumbs={[['Loans', '/loans'], ['Loan']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const given = loan.direction === 'given';
  const pct = loan.total ? Math.min(100, (loan.paid / loan.total) * 100) : 0;

  return (
    <>
      <TopBar
        title={loan.party_name || 'Loan'}
        sub={`${given ? 'Loan given' : 'Loan taken'} on ${fmtDate(loan.date)}`}
        crumbs={[['Loans', '/loans'], [loan.party_name || 'Loan']]}
        back
        backTo="/loans"
        action={
          <>
            {isAdmin && <button className="btn danger" onClick={remove} aria-label="Delete loan"><IconTrash /><span className="only-desktop">Delete</span></button>}
            <button className="btn ghost" onClick={() => nav(`/loans/${id}/edit`)} aria-label="Edit loan"><IconEdit /><span className="only-desktop">Edit</span></button>
            {loan.status !== 'closed' && (
              <button className="btn green only-desktop" onClick={() => setPaying(true)}><IconPlus /> {given ? 'Record recovery' : 'Record repayment'}</button>
            )}
          </>
        }
      />

      <div className="grid g2 g4-md">
        <Kpi tone={given ? 'green' : 'dark'} label={given ? 'Still to receive' : 'Still to repay'} value={money(loan.outstanding)} hint={<StatusText s={loan.status} />} icon={IconWallet} />
        <Kpi label="Total (with interest)" value={money(loan.total)} hint={`Principal ${money(loan.principal)}`} />
        <Kpi label={given ? 'Recovered' : 'Repaid'} value={money(loan.paid)} hint={`${Math.round(pct)}% done`} icon={IconCheck} iconTone="green" />
        <Kpi label="Due date" value={loan.due_date ? fmtDate(loan.due_date) : '—'} hint={loan.status === 'overdue' ? <span className="danger bold">Overdue</span> : 'Payment deadline'} icon={IconClock} iconTone={loan.status === 'overdue' ? 'danger' : ''} />
      </div>

      {loan.status !== 'closed' && (
        <button className="btn green block lg only-mobile section" onClick={() => setPaying(true)}>
          <IconPlus /> {given ? 'Record money received back' : 'Record repayment'}
        </button>
      )}

      <div className="layout-2-1 section">
        <div className="card">
          <div className="card-h">
            <h3>{given ? 'Recoveries' : 'Repayments'}</h3>
            <span className="sub">{loan.payments.length} records</span>
          </div>
          <div style={{ padding: '12px 16px 0' }}>
            <div className="progress" style={{ height: 8 }}><div style={{ width: `${pct}%` }} /></div>
            <div className="row between xs muted bold" style={{ margin: '6px 0 12px' }}>
              <span>{money(loan.paid)} paid</span><span>{money(loan.outstanding)} left</span>
            </div>
          </div>
          <DataTable exportName="Loan payments" pdfHeading={loan.party_name || 'Loan'}
            rows={loan.payments}
            empty={<Empty icon={IconClock}>Nothing recorded yet.</Empty>}
            columns={[
              { key: 'date', label: 'Date', className: 'nowrap', render: (p) => fmtDate(p.date) },
              { key: 'mode', label: 'Mode', render: (p) => <span className="badge plain">{modeLabel(p.payment_mode)}</span> },
              { key: 'notes', label: 'Notes', render: (p) => p.notes || <span className="muted">—</span> },
              { key: 'by', label: 'Entered by', render: (p) => p.created_by_name || '—' },
              { key: 'amt', label: 'Amount', align: 'r', render: (p) => <b className={given ? 'in' : ''}>{money(p.amount)}</b> },
              ...(isAdmin
                ? [{ key: 'x', label: '', align: 'r', render: (p) => <button className="icon-btn sm ghost danger" onClick={() => removePayment(p.id)} aria-label="Delete"><IconTrash /></button> }]
                : []),
            ]}
            mobile={(p) => (
              <>
                <span className={`ico round ${given ? 'green' : ''}`}>{given ? <IconIn /> : <IconOut />}</span>
                <div className="grow">
                  <div className="li-t">{fmtDate(p.date)}</div>
                  <div className="li-s ellipsis">{[modeLabel(p.payment_mode), p.notes].filter(Boolean).join(' · ')}</div>
                </div>
                <div className={`li-amt ${given ? 'in' : ''}`}>{money(p.amount)}</div>
                {isAdmin && <button className="icon-btn sm ghost danger" onClick={() => removePayment(p.id)} aria-label="Delete"><IconTrash /></button>}
              </>
            )}
          />
        </div>
        <div className="card">
          <div className="card-h"><h3>Loan information</h3><StatusBadge s={loan.status} /></div>
          <div className="card-b">
            <div className="kv-row"><span className="k">{given ? 'Given to' : 'Taken from'}</span><span className="v">{loan.party_name}</span></div>
            {loan.party_phone && <div className="kv-row"><span className="k">Phone</span><a className="v link" href={`tel:${loan.party_phone}`}>{loan.party_phone}</a></div>}
            <div className="kv-row"><span className="k">Principal</span><span className="v">{money(loan.principal)}</span></div>
            <div className="kv-row"><span className="k">Interest</span><span className="v">{money(loan.interest_amount)}</span></div>
            <div className="kv-row"><span className="k">Loan date</span><span className="v">{fmtDate(loan.date)}</span></div>
            <div className="kv-row"><span className="k">Paid via</span><span className="v">{modeLabel(loan.payment_mode)}</span></div>
            {loan.notes && <p className="small text-2" style={{ margin: '12px 0 0', whiteSpace: 'pre-wrap' }}>{loan.notes}</p>}
          </div>
        </div>
      </div>

      {paying && <PaymentSheet loan={loan} onClose={() => setPaying(false)} onSaved={() => (setPaying(false), load())} />}
    </>
  );
}

function StatusText({ s }) {
  if (s === 'closed') return 'Fully settled';
  if (s === 'overdue') return 'Overdue';
  return 'Open';
}

function PaymentSheet({ loan, onClose, onSaved }) {
  const { money, notify, settings } = useApp();
  const [form, setForm] = useState({ amount: String(loan.outstanding), date: today(), payment_mode: 'cash', bank_account_id: '', notes: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const given = loan.direction === 'given';

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/loans/${loan.id}/payments`, { method: 'POST', body: form });
      notify(given ? 'Recovery recorded' : 'Repayment recorded');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={given ? 'Record money received back' : 'Record repayment'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="error">{error}</div>}
        <div className="field">
          <label>Amount</label>
          <div className="amount-field">
            <span>{currencySymbol(settings.currency)}</span>
            <input type="number" inputMode="decimal" step="0.01" min="0" max={loan.outstanding} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
          </div>
          <div className="help">Outstanding: {money(loan.outstanding)}</div>
        </div>
        <div className="frow">
          <div className="field">
            <label>Date</label>
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
          </div>
          <div className="field">
            <label>Note</label>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional" />
          </div>
        </div>
        <div className="field">
          <label>Payment mode</label>
          <div className="chips wrap">
            {PAYMENT_MODES.map((m) => (
              <button type="button" key={m.id} className={`chip ${form.payment_mode === m.id ? 'on' : ''}`} onClick={() => setForm({ ...form, payment_mode: m.id })}>
                {form.payment_mode === m.id && <IconCheck width={14} height={14} />}
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <AccountSelect mode={form.payment_mode} value={form.bank_account_id} onChange={(id) => setForm({ ...form, bank_account_id: id })} label={given ? 'Received into account' : 'Paid from account'} />
        <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </Sheet>
  );
}
