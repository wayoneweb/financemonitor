import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader } from '../components/TopBar';
import PartyPicker from '../components/PartyPicker';
import AccountSelect from '../components/AccountSelect';
import { IconCheck } from '../components/Icons';
import { PAYMENT_MODES, today, currencySymbol } from '../format';

export default function LoanForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { notify, settings, money } = useApp();
  const [parties, setParties] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!id);
  const [form, setForm] = useState({
    direction: sp.get('direction') === 'taken' ? 'taken' : 'given',
    party_id: '', party_name: '', party_type: '',
    principal: '', interest_amount: '', date: today(), due_date: '', payment_mode: 'cash', bank_account_id: '', notes: '',
  });

  useEffect(() => {
    api('/parties').then(setParties).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/loans/${id}`)
      .then((l) => {
        setForm({
          direction: l.direction,
          party_id: l.party_id ? String(l.party_id) : '', party_name: '', party_type: '',
          principal: String(l.principal),
          interest_amount: l.interest_amount ? String(l.interest_amount) : '',
          date: l.date, due_date: l.due_date || '', payment_mode: l.payment_mode, bank_account_id: l.bank_account_id ? String(l.bank_account_id) : '', notes: l.notes || '',
        });
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const given = form.direction === 'given';
  const total = (Number(form.principal) || 0) + (Number(form.interest_amount) || 0);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.party_id && !form.party_name.trim()) return setError(given ? 'Choose who the loan is given to' : 'Choose who the loan is taken from');
    setBusy(true);
    try {
      if (id) {
        await api(`/loans/${id}`, { method: 'PUT', body: form });
        notify('Loan updated');
        goBack(nav, `/loans/${id}`);
      } else {
        const r = await api('/loans', { method: 'POST', body: form });
        notify('Loan recorded');
        nav(`/loans/${r.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar
        title={id ? 'Edit loan' : given ? 'Give a loan' : 'Take a loan'}
        sub={given ? 'Company lends money to someone' : 'Company borrows money from someone'}
        crumbs={[['Loans', '/loans'], [id ? 'Edit' : 'New']]}
        back
        backTo="/loans"
      />
      {!loaded ? (
        error ? <div className="error">{error}</div> : <Loader />
      ) : (
        <form onSubmit={submit} className="layout-main-side">
          <div className="card">
            <div className="card-h"><h3>Loan details</h3></div>
            <div className="card-b form">
              {error && <div className="error">{error}</div>}
              <div className="field">
                <label>Loan type</label>
                <div className="seg full">
                  <button type="button" className={given ? 'on g' : ''} onClick={() => setForm({ ...form, direction: 'given' })}>Loan given · we lend</button>
                  <button type="button" className={!given ? 'on k' : ''} onClick={() => setForm({ ...form, direction: 'taken' })}>Loan taken · we borrow</button>
                </div>
              </div>
              <div className="frow-2 form" style={{ gap: 16 }}>
                <div className="field">
                  <label>Loan amount <span className="req">*</span></label>
                  <div className="amount-field">
                    <span>{currencySymbol(settings.currency)}</span>
                    <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" value={form.principal} onChange={set('principal')} required autoFocus={!id} />
                  </div>
                </div>
                <PartyPicker
                  parties={parties}
                  value={form}
                  required
                  defaultType={given ? 'other' : 'lender'}
                  label={given ? 'Given to' : 'Taken from'}
                  onChange={(p) => setForm((f) => ({ ...f, ...p }))}
                />
              </div>
              <div className="frow-3 form" style={{ gap: 16 }}>
                <div className="field">
                  <label>Loan date <span className="req">*</span></label>
                  <input type="date" value={form.date} onChange={set('date')} required />
                </div>
                <div className="field">
                  <label>Due date</label>
                  <input type="date" value={form.due_date} onChange={set('due_date')} min={form.date} />
                </div>
                <div className="field">
                  <label>Interest amount</label>
                  <input type="number" inputMode="decimal" step="0.01" min="0" value={form.interest_amount} onChange={set('interest_amount')} placeholder="0" />
                </div>
              </div>
              <AccountSelect mode={form.payment_mode} value={form.bank_account_id} onChange={(id) => setForm({ ...form, bank_account_id: id })} label={form.direction === 'taken' ? 'Money received into account' : 'Paid from account'} />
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
              <div className="field">
                <label>Notes</label>
                <textarea value={form.notes} onChange={set('notes')} placeholder="Purpose, terms, guarantor…" />
              </div>
            </div>
            <div className="card-f btn-row desk-right">
              <button type="button" className="btn ghost only-desktop" onClick={() => goBack(nav, '/loans')}>Cancel</button>
              <button className={`btn ${given ? 'green' : ''}`} disabled={busy}>{busy ? 'Saving…' : id ? 'Update loan' : 'Save loan'}</button>
            </div>
          </div>
          <div className="card only-desktop">
            <div className="card-h"><h3>Summary</h3></div>
            <div className="card-b">
              <div className="kv-row"><span className="k">Principal</span><span className="v">{money(Number(form.principal) || 0)}</span></div>
              <div className="kv-row"><span className="k">Interest</span><span className="v">{money(Number(form.interest_amount) || 0)}</span></div>
              <div className="kv-row total"><span className="k">{given ? 'Total to receive' : 'Total to repay'}</span><span className="v">{money(total)}</span></div>
              <p className="xs muted" style={{ marginBottom: 0 }}>
                Interest is the total extra amount, added to the outstanding balance. Record part payments from the loan page.
              </p>
            </div>
          </div>
        </form>
      )}
    </>
  );
}
