import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import { IconPlus, IconEdit, IconScale, IconAlert, IconWallet } from '../components/Icons';
import { fmtDate, PAYMENT_MODES, today } from '../format';

const ACCOUNT_MODES = ['bank', 'upi', 'cheque', 'card'];

/**
 * Liabilities register: overdrafts, advances from customers, security deposits held, statutory dues and other amounts owed.
 * "Money received now" adds the amount to cash; otherwise it is an accrued liability with no cash yet.
 * Payments reduce what is outstanding and take money out of cash on the payment date.
 */
export default function Liabilities() {
  const { money, notify, isAdmin } = useApp();
  const [d, setD] = useState(null);
  const [parties, setParties] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState(null); // liability id
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(null); // {} new | item
  const [paying, setPaying] = useState(false);

  const load = useCallback(() => api('/liabilities').then(setD).catch((e) => notify(e.message, 'error')), [notify]);
  const loadDetail = useCallback((id) => api(`/liabilities/${id}`).then(setDetail).catch((e) => notify(e.message, 'error')), [notify]);

  useEffect(() => {
    load();
    api('/parties').then(setParties).catch(() => setParties([]));
    api('/bank-accounts/picker')
      .then((x) => setAccounts(x.items.filter((a) => a.active)))
      .catch(() => setAccounts([]));
  }, [load]);

  useEffect(() => {
    if (open) loadDetail(open);
    else setDetail(null);
  }, [open, loadDetail]);

  const refresh = () => {
    load();
    if (open) loadDetail(open);
  };

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    try {
      await api(`/liabilities/${item.id}`, { method: 'DELETE' });
      notify('Deleted');
      setOpen(null);
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const removePayment = async (p) => {
    if (!window.confirm('Remove this payment?')) return;
    try {
      await api(`/liability-payments/${p.id}`, { method: 'DELETE' });
      notify('Payment removed');
      refresh();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!d) return <><TopBar title="Liabilities" /><Loader /></>;
  const s = d.summary;
  const items = cat ? d.items.filter((i) => i.category === cat) : d.items;
  const accountOptions = accounts.map((a) => ({ id: String(a.id), label: `${a.name}${a.account_masked ? ` · ${a.account_masked}` : ''}` }));

  return (
    <>
      <TopBar
        title="Liabilities"
        sub="Overdrafts, advances from customers, deposits held, statutory dues and other amounts owed"
        action={isAdmin && <button className="btn green" onClick={() => setEditing({})}><IconPlus /> Add liability</button>}
      />

      <div className="grid g3">
        <Kpi tone="green" label="Outstanding" value={money(s.outstanding)} hint={`${s.open} open`} icon={IconScale} />
        <Kpi tone={s.overdue ? 'dark' : ''} label="Overdue" value={s.overdue} hint={s.overdue ? 'Past the due date' : 'Nothing overdue'} icon={IconAlert} />
        <Kpi label="By category" value={d.byCategory.filter((c) => c.count).length} hint="categories with open items" icon={IconWallet} />
      </div>

      <div className="card section">
        <div className="card-b row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className={`chip ${cat === '' ? 'on' : ''}`} onClick={() => setCat('')}>All</button>
          {d.byCategory.map((c) => (
            <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>
              {c.label}{c.outstanding ? ` · ${money(c.outstanding)}` : ''}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card section">
          <Empty icon={IconScale} title="No liabilities here">
            {isAdmin ? 'Add a bank overdraft, an advance from a customer, a deposit you hold, or statutory dues you still have to pay.' : 'Nothing in this category.'}
          </Empty>
        </div>
      ) : (
        <div className="card section">
          <div className="list">
            {items.map((i) => (
              <button key={i.id} className="li" style={{ textAlign: 'left', opacity: i.outstanding > 0 ? 1 : 0.6 }} onClick={() => setOpen(i.id)}>
                <div className="grow">
                  <div className="li-t">
                    {i.name}{' '}
                    <span className="badge">{d.categories[i.category]}</span>{' '}
                    {i.status === 'overdue' && <span className="badge danger">Overdue</span>}
                    {i.status === 'settled' && <span className="badge green">Settled</span>}
                  </div>
                  <div className="li-s">
                    {[i.party_name, `Since ${fmtDate(i.incurred_on)}`, i.due_on && `Due ${fmtDate(i.due_on)}`, i.cash_in ? 'Money received' : 'Accrued, no cash yet'].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <b>{money(i.outstanding)}</b>
                  <div className="xs muted">of {money(i.amount)}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {open && (
        <Sheet title={detail?.name || 'Liability'} onClose={() => setOpen(null)}>
          {!detail ? (
            <Loader />
          ) : (
            <>
              <div className="card card-b" style={{ marginBottom: 12 }}>
                <div className="kv-row"><span className="k">Category</span><span className="v">{d.categories[detail.category]}</span></div>
                <div className="kv-row"><span className="k">Party</span><span className="v">{detail.party_name || '—'}</span></div>
                <div className="kv-row"><span className="k">Since</span><span className="v">{fmtDate(detail.incurred_on)}</span></div>
                <div className="kv-row"><span className="k">Due</span><span className="v">{detail.due_on ? fmtDate(detail.due_on) : '—'}</span></div>
                <div className="kv-row"><span className="k">Amount</span><span className="v">{money(detail.amount)}</span></div>
                <div className="kv-row"><span className="k">Paid so far</span><span className="v">{money(detail.paid)}</span></div>
                <div className="kv-row"><span className="k"><b>Outstanding</b></span><span className="v"><b>{money(detail.outstanding)}</b></span></div>
                <div className="kv-row"><span className="k">Cash</span><span className="v">{detail.cash_in ? `Money received on ${fmtDate(detail.incurred_on)}` : 'Accrued, no cash received'}</span></div>
                {detail.notes && <div className="kv-row"><span className="k">Notes</span><span className="v" style={{ whiteSpace: 'pre-wrap', fontWeight: 500 }}>{detail.notes}</span></div>}
              </div>

              {isAdmin && (
                <div className="btn-row" style={{ marginBottom: 14 }}>
                  {detail.outstanding > 0 && <button className="btn green" onClick={() => setPaying(true)}><IconWallet /> Record payment</button>}
                  <button className="btn ghost" onClick={() => setEditing(detail)}><IconEdit /> Edit</button>
                  {detail.payments.length === 0 && <button className="btn ghost" onClick={() => remove(detail)}>Delete</button>}
                </div>
              )}

              <div className="card">
                <div className="card-h"><h3>Payments</h3></div>
                {detail.payments.length === 0 ? (
                  <div className="card-b muted small">No payments yet.</div>
                ) : (
                  <div className="list">
                    {detail.payments.map((p) => (
                      <div key={p.id} className="li">
                        <div className="grow">
                          <div className="li-t">{fmtDate(p.date)} · {PAYMENT_MODES.find((m) => m.id === p.mode)?.label || p.mode}</div>
                          <div className="li-s">{p.notes || ''}</div>
                        </div>
                        <b>{money(p.amount)}</b>
                        {isAdmin && <button className="link" style={{ marginLeft: 10 }} onClick={() => removePayment(p)}>Remove</button>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </Sheet>
      )}

      {paying && detail && (
        <Sheet title={`Payment: ${detail.name}`} onClose={() => setPaying(false)}>
          <EntityForm
            fields={[
              { name: 'date', label: 'Payment date', type: 'date', required: true, half: true },
              { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true, help: `Outstanding: ${money(detail.outstanding)}` },
              { name: 'mode', label: 'Paid through', type: 'select', options: PAYMENT_MODES, half: true },
              { name: 'bank_account_id', label: 'Bank account', type: 'select', placeholder: 'Choose account', options: accountOptions, half: true, help: 'Needed for bank, UPI, cheque or card' },
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            initial={{ date: today(), amount: detail.outstanding, mode: 'bank', bank_account_id: '', notes: '' }}
            submitLabel="Record payment"
            onSubmit={async (f) => {
              if (ACCOUNT_MODES.includes(f.mode) && !f.bank_account_id) throw new Error('Choose the bank account this went through');
              await api(`/liabilities/${detail.id}/payments`, { method: 'POST', body: f });
              notify('Payment recorded');
              setPaying(false);
              refresh();
            }}
          />
        </Sheet>
      )}

      {editing && (
        <Sheet title={editing.id ? 'Edit liability' : 'Add liability'} onClose={() => setEditing(null)}>
          <EntityForm
            fields={[
              { name: 'category', label: 'Type', type: 'select', required: true, options: Object.entries(d.categories).map(([id, label]) => ({ id, label })), help: 'Choose what this is' },
              { name: 'name', label: 'Name / description', required: true, placeholder: 'e.g. HDFC cash credit limit' },
              { name: 'party_id', label: 'Party (optional)', type: 'select', placeholder: 'None', options: parties.map((p) => ({ id: String(p.id), label: p.name })) },
              { name: 'incurred_on', label: 'Date', type: 'date', required: true, half: true },
              { name: 'due_on', label: 'Due date (optional)', type: 'date', half: true },
              { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, half: true },
              { name: 'cash_in', label: 'Money received on this date (adds to cash). Untick if it is only accrued', type: 'checkbox' },
              { name: 'mode', label: 'Received through', type: 'select', options: PAYMENT_MODES, half: true },
              { name: 'bank_account_id', label: 'Bank account', type: 'select', placeholder: 'Choose account', options: accountOptions, half: true, help: 'Needed for bank, UPI, cheque or card' },
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            initial={
              editing.id
                ? {
                    category: editing.category,
                    name: editing.name,
                    party_id: editing.party_id ? String(editing.party_id) : '',
                    incurred_on: editing.incurred_on,
                    due_on: editing.due_on || '',
                    amount: editing.amount,
                    cash_in: !!editing.cash_in,
                    mode: editing.mode === 'other' ? 'bank' : editing.mode,
                    bank_account_id: editing.bank_account_id ? String(editing.bank_account_id) : '',
                    notes: editing.notes || '',
                  }
                : { category: 'bank_od', name: '', party_id: '', incurred_on: today(), due_on: '', amount: '', cash_in: true, mode: 'bank', bank_account_id: '', notes: '' }
            }
            submitLabel={editing.id ? 'Save' : 'Add liability'}
            onDelete={editing.id && editing.payments === undefined ? () => remove(editing) : undefined}
            onSubmit={async (f) => {
              if (f.cash_in && ACCOUNT_MODES.includes(f.mode) && !f.bank_account_id) throw new Error('Choose the bank account this went through');
              if (editing.id) await api(`/liabilities/${editing.id}`, { method: 'PUT', body: f });
              else await api('/liabilities', { method: 'POST', body: f });
              notify('Saved');
              setEditing(null);
              refresh();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
