import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader } from '../components/TopBar';
import PartyPicker from '../components/PartyPicker';
import CategoryIcon from '../components/CategoryIcon';
import AttachmentsPanel from '../components/AttachmentsPanel';
import { IconTrash, IconCheck } from '../components/Icons';
import { AccountSheet } from '../components/BankAccounts';
import { PAYMENT_MODES, today, currencySymbol, fmtDate } from '../format';

/** Payment modes that go through a bank account, so the account must be chosen */
const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

const blank = (sp) => ({
  type: sp.get('type') === 'income' ? 'income' : 'expense',
  amount: '',
  date: today(),
  category_id: '',
  project_id: sp.get('project_id') || '',
  party_id: sp.get('party_id') || '',
  party_name: '',
  party_type: '',
  payment_mode: 'cash',
  bank_account_id: '',
  reference: '',
  description: '',
});

export default function TransactionForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { notify, isAdmin, settings, money } = useApp();
  const [form, setForm] = useState(() => blank(sp));
  const [lookups, setLookups] = useState({ projects: [], categories: [], parties: [], accounts: [] });
  const [addingAccount, setAddingAccount] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!id);
  const [meta, setMeta] = useState(null);

  useEffect(() => {
    Promise.all([api('/projects'), api('/categories'), api('/parties'), api('/bank-accounts/picker')]).then(([projects, categories, parties, accounts]) =>
      setLookups({ projects, categories, parties, accounts: accounts.items })
    );
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/transactions/${id}`)
      .then((t) => {
        setForm({
          type: t.type,
          amount: String(t.amount),
          date: t.date,
          category_id: t.category_id ? String(t.category_id) : '',
          project_id: t.project_id ? String(t.project_id) : '',
          party_id: t.party_id ? String(t.party_id) : '',
          party_name: '',
          party_type: '',
          payment_mode: t.payment_mode,
          bank_account_id: t.bank_account_id ? String(t.bank_account_id) : '',
          reference: t.reference || '',
          description: t.description || '',
        });
        setMeta(t);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setType = (type) => setForm({ ...form, type, category_id: '' });
  const cats = lookups.categories.filter((c) => c.kind === form.type);
  const projects = lookups.projects.filter((p) => p.status !== 'completed' || String(p.id) === form.project_id);
  const isInc = form.type === 'income';
  const cat = lookups.categories.find((c) => String(c.id) === form.category_id);
  const proj = lookups.projects.find((p) => String(p.id) === form.project_id);
  const party = lookups.parties.find((p) => String(p.id) === form.party_id);
  const needsAccount = ACCOUNT_MODES.includes(form.payment_mode);
  // WayOne master accounts always; project accounts only for the project chosen above
  const masterAccounts = lookups.accounts.filter((a) => a.owner === 'company' && a.active);
  const projectAccounts = lookups.accounts.filter((a) => a.owner === 'project' && a.active && form.project_id && String(a.project_id) === form.project_id);
  const account = lookups.accounts.find((a) => String(a.id) === form.bank_account_id);

  // changing the project clears the account if it belongs to another project
  const changeProject = (e) => {
    const pid = e.target.value;
    const ok = !account || account.owner === 'company' || String(account.project_id) === pid;
    setForm({ ...form, project_id: pid, bank_account_id: ok ? form.bank_account_id : '' });
  };

  const onAccountSaved = async (id) => {
    setAddingAccount(false);
    if (!id) return;
    const d = await api('/bank-accounts/picker');
    setLookups((l) => ({ ...l, accounts: d.items }));
    setForm((f) => ({ ...f, bank_account_id: String(id) }));
  };

  const save = async (addAnother = false) => {
    setError('');
    if (!(Number(form.amount) > 0)) return setError('Please enter the amount');
    if (needsAccount && !form.bank_account_id)
      return setError(isInc ? 'Choose the account the money was received into' : 'Choose the account the money was paid from');
    setBusy(true);
    try {
      if (id) await api(`/transactions/${id}`, { method: 'PUT', body: form });
      else await api('/transactions', { method: 'POST', body: form });
      notify(id ? 'Entry updated' : `${isInc ? 'Income' : 'Expense'} saved`);
      if (addAnother) {
        setForm({ ...blank(sp), type: form.type, date: form.date, project_id: form.project_id });
        if (form.party_name) setLookups({ ...lookups, parties: await api('/parties') });
        window.scrollTo(0, 0);
      } else goBack(nav, '/transactions');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this entry permanently?')) return;
    try {
      await api(`/transactions/${id}`, { method: 'DELETE' });
      notify('Entry deleted');
      goBack(nav, '/transactions');
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <>
      <TopBar
        title={id ? 'Edit entry' : isInc ? 'Record income' : 'Record expense'}
        sub={id ? `Entry #${id}` : isInc ? 'Money received by the company' : 'Money spent by the company'}
        crumbs={[['Transactions', '/transactions'], [id ? 'Edit' : 'New']]}
        back
        backTo="/transactions"
        action={id && isAdmin ? <button className="btn danger" onClick={remove}><IconTrash /> <span className="only-desktop">Delete</span></button> : null}
      />
      {!loaded ? (
        error ? <div className="error">{error}</div> : <Loader />
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), save(false))} className="layout-main-side">
          <div className="card">
            <div className="card-h"><h3>Entry details</h3></div>
            <div className="card-b form">
              {error && <div className="error">{error}</div>}
              <div className="frow-2 form" style={{ gap: 16 }}>
                <div className="field">
                  <label>Type</label>
                  <div className="seg full">
                    <button type="button" className={isInc ? 'on g' : ''} onClick={() => setType('income')}>Income · money in</button>
                    <button type="button" className={!isInc ? 'on k' : ''} onClick={() => setType('expense')}>Expense · money out</button>
                  </div>
                </div>
                <div className="field">
                  <label>Date <span className="req">*</span></label>
                  <input type="date" value={form.date} onChange={set('date')} required />
                </div>
              </div>

              <div className="field">
                <label>Amount <span className="req">*</span></label>
                <div className="amount-field">
                  <span>{currencySymbol(settings.currency)}</span>
                  <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="0.00" value={form.amount} onChange={set('amount')} autoFocus={!id} required />
                </div>
              </div>

              <div className="field">
                <label>Category</label>
                <div className="cat-grid">
                  {cats.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={form.category_id === String(c.id) ? 'on' : ''}
                      onClick={() => setForm({ ...form, category_id: form.category_id === String(c.id) ? '' : String(c.id) })}
                    >
                      <CategoryIcon name={c.name} type={c.kind} size="sm" />
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="frow-2 form" style={{ gap: 16 }}>
                <div className="field">
                  <label>Project</label>
                  <select value={form.project_id} onChange={changeProject}>
                    <option value="">General (company, no project)</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <PartyPicker
                  parties={lookups.parties}
                  value={form}
                  defaultType={isInc ? 'client' : 'vendor'}
                  label={isInc ? 'Received from' : 'Paid to / spent by'}
                  onChange={(p) => setForm((f) => ({ ...f, ...p }))}
                />
              </div>

              <div className="frow-2 form" style={{ gap: 16 }}>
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
                  <label>Reference / bill no.</label>
                  <input value={form.reference} onChange={set('reference')} placeholder="Invoice, cheque or UTR number" />
                </div>
              </div>

              {needsAccount && (
                <div className="field">
                  <label>{isInc ? 'Money received into account' : 'Paid from account'} <span className="req">*</span></label>
                  <select value={form.bank_account_id} required onChange={(e) => (e.target.value === '__new' ? setAddingAccount(true) : setForm({ ...form, bank_account_id: e.target.value }))}>
                    <option value="">Choose account…</option>
                    {masterAccounts.length > 0 && (
                      <optgroup label="WayOne master accounts">
                        {masterAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} {a.account_masked}</option>)}
                      </optgroup>
                    )}
                    {projectAccounts.length > 0 && (
                      <optgroup label={`${proj?.name || 'Project'} accounts`}>
                        {projectAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} {a.account_masked}</option>)}
                      </optgroup>
                    )}
                    <option value="__new">+ Add a new account{form.project_id ? ' for this project' : ''}</option>
                  </select>
                  <div className="help">
                    {account
                      ? `${account.owner === 'project' ? 'Project account' : 'WayOne master account'} · balance ${money(account.balance)}`
                      : isInc
                        ? 'Which WayOne or project account received this money. This is the account whose balance goes up.'
                        : 'Which WayOne or project account paid this. Pick a project above to see its own accounts.'}
                  </div>
                </div>
              )}

              <div className="field">
                <label>Description</label>
                <textarea value={form.description} onChange={set('description')} placeholder={isInc ? 'e.g. 2nd milestone payment' : 'e.g. Flight to Dubai for client meeting'} />
              </div>
            </div>
            <div className="card-f btn-row desk-right">
              <button type="button" className="btn ghost only-desktop" onClick={() => goBack(nav, '/transactions')}>Cancel</button>
              {!id && <button type="button" className="btn ghost" disabled={busy} onClick={() => save(true)}>Save & add another</button>}
              <button className={`btn ${isInc ? 'green' : ''}`} disabled={busy}>{busy ? 'Saving…' : id ? 'Update entry' : 'Save entry'}</button>
            </div>
          </div>

          {/* summary panel (desktop) */}
          <div className="card only-desktop">
            <div className="card-h"><h3>Summary</h3></div>
            <div className="card-b">
              <div className="row" style={{ gap: 12 }}>
                <CategoryIcon name={cat?.name} type={form.type} size="lg" />
                <div>
                  <div className="xs muted bold">{isInc ? 'MONEY IN' : 'MONEY OUT'}</div>
                  <div className={`bold num ${isInc ? 'in' : ''}`} style={{ fontSize: 24 }}>{money(Number(form.amount) || 0)}</div>
                </div>
              </div>
              <div className="mt">
                <div className="kv-row"><span className="k">Date</span><span className="v">{fmtDate(form.date)}</span></div>
                <div className="kv-row"><span className="k">Category</span><span className="v">{cat?.name || '—'}</span></div>
                <div className="kv-row"><span className="k">Project</span><span className="v">{proj?.name || 'General'}</span></div>
                <div className="kv-row"><span className="k">{isInc ? 'From' : 'To'}</span><span className="v">{party?.name || form.party_name || '—'}</span></div>
                <div className="kv-row"><span className="k">Mode</span><span className="v">{PAYMENT_MODES.find((m) => m.id === form.payment_mode)?.label}</span></div>
                {needsAccount && <div className="kv-row"><span className="k">Account</span><span className="v">{account ? `${account.name} (${account.owner === 'project' ? 'project' : 'WayOne'})` : '—'}</span></div>}
              </div>
              {meta && (
                <p className="xs muted" style={{ marginBottom: 0 }}>
                  Added by {meta.created_by_name || 'unknown'} on {meta.created_at?.slice(0, 10)}
                  {meta.updated_at && ` · edited ${meta.updated_at.slice(0, 10)}`}
                </p>
              )}
            </div>
          </div>
        </form>
      )}
      {addingAccount && (
        <AccountSheet presetProjectId={form.project_id || null} onClose={() => setAddingAccount(false)} onSaved={onAccountSaved} />
      )}
      {loaded && (
        <div className="section">
          <AttachmentsPanel
            entityType="transaction"
            entityId={id || null}
            title="Bill / receipt"
            hint="No bill attached. Add a photo of the bill or receipt, or the PDF."
          />
        </div>
      )}
    </>
  );
}
