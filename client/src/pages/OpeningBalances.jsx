import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import { IconPlus, IconEdit, IconWallet } from '../components/Icons';

const SECTIONS = [
  { kind: 'cash', title: 'Cash in hand', help: 'Physical cash on the books start date.', nameLabel: 'Name (e.g. Cash in hand – office)', amountLabel: 'Amount (₹)', settledLabel: null },
  { kind: 'receivable', title: 'Customers owe us', help: 'Customer bills still unpaid on the books start date.', nameLabel: 'Bill or customer', amountLabel: 'Bill total (₹)', settledLabel: 'Received so far (₹)', party: true },
  { kind: 'payable', title: 'We owe suppliers', help: 'Supplier bills still unpaid on the books start date.', nameLabel: 'Bill or supplier', amountLabel: 'Bill total (₹)', settledLabel: 'Paid so far (₹)', party: true },
  { kind: 'loan_given', title: 'Loans given, still to be repaid to us', help: 'Outstanding on the books start date.', nameLabel: 'Borrower', amountLabel: 'Outstanding on start date (₹)', settledLabel: 'Repaid since (₹)', party: true },
  { kind: 'loan_taken', title: 'Loans taken, still to be repaid', help: 'Outstanding on the books start date.', nameLabel: 'Lender', amountLabel: 'Outstanding on start date (₹)', settledLabel: 'Repaid since (₹)', party: true },
];

/** Opening balances: what the business held on the day its books start. The balance sheet counts these plus entries from that day on. */
export default function OpeningBalances() {
  const { money, notify, isAdmin } = useApp();
  const [d, setD] = useState(null);
  const [parties, setParties] = useState([]);
  const [start, setStart] = useState('');
  const [editing, setEditing] = useState(null); // { section, row? }
  const [lock, setLock] = useState(null); // lock_until date or null
  const [lockDate, setLockDate] = useState('');

  const load = useCallback(
    () =>
      api('/opening')
        .then((x) => {
          setD(x);
          setStart(x.books_start || '');
        })
        .catch((e) => notify(e.message, 'error')),
    [notify]
  );
  const loadLock = useCallback(
    () =>
      api('/books-lock')
        .then((x) => {
          setLock(x.lock_until);
          setLockDate(x.lock_until || '');
        })
        .catch(() => {}),
    []
  );
  useEffect(() => {
    load();
    loadLock();
    api('/parties').then(setParties).catch(() => setParties([]));
  }, [load, loadLock]);

  const saveLock = async (value) => {
    if (value && !window.confirm(`Close the books up to ${value}? Entries dated on or before that day can no longer be added, changed or deleted.`)) return;
    try {
      const r = await api('/books-lock', { method: 'PUT', body: { date: value || null } });
      setLock(r.lock_until);
      setLockDate(r.lock_until || '');
      notify(r.lock_until ? `Books closed up to ${r.lock_until}` : 'Lock removed');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const saveStart = async () => {
    try {
      await api('/opening/start', { method: 'PUT', body: { date: start } });
      notify('Books start date saved');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`Remove "${row.name}" from the opening balances?`)) return;
    try {
      await api(`/opening/${row.id}`, { method: 'DELETE' });
      notify('Removed');
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!d) return <><TopBar title="Opening balances" /><Loader /></>;
  const t = d.totals;

  return (
    <>
      <TopBar title="Opening balances" sub="What the business held on the day the books start" />

      <div className="card section">
        <div className="card-h"><h3>Books start date</h3></div>
        <div className="card-b">
          <p className="small text-2" style={{ marginTop: 0 }}>
            Balances below are as on this date. The balance sheet counts entries from this date onward, so entries dated before it are not double counted.
            Set it to the day your opening balances were taken (usually 1 April for a financial year).
          </p>
          {!d.books_start && <div className="error" style={{ marginBottom: 10 }}>Set the start date before entering opening balances.</div>}
          <p className="xs muted" style={{ marginBottom: 0 }}>
            Carry forward to the next financial year needs no separate step: the balance sheet at 31 March is the opening for 1 April. Open Reports &amp; Balance Sheet and pick 31 March as the date to see it.
          </p>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} disabled={!isAdmin} />
            {isAdmin && <button className="btn sm green" disabled={!start || start === d.books_start} onClick={saveStart}>Save start date</button>}
          </div>
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Close the books</h3></div>
        <div className="card-b">
          <p className="small text-2" style={{ marginTop: 0 }}>
            Once a period is closed, entries dated on or before the close date cannot be added, changed or deleted. Use it after a month or year is reconciled and filed.
          </p>
          <div className="kv-row"><span className="k">Books closed up to</span><span className="v">{lock || 'Not closed'}</span></div>
          {isAdmin && (
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
              <input type="date" value={lockDate} onChange={(e) => setLockDate(e.target.value)} />
              <button className="btn sm green" disabled={!lockDate || lockDate === lock} onClick={() => saveLock(lockDate)}>Close books up to this date</button>
              {lock && <button className="btn sm" onClick={() => saveLock(null)}>Reopen books</button>}
            </div>
          )}
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Bank accounts</h3></div>
        <div className="card-b">
          <p className="small text-2" style={{ marginTop: 0 }}>
            Each bank account's opening balance is entered on the account (Settings &gt; Bank accounts). It counts from the books start date.
          </p>
          {d.banks.length === 0 ? (
            <div className="small muted">No bank accounts yet.</div>
          ) : (
            d.banks.map((b) => (
              <div key={b.id} className="kv-row">
                <span className="k">{b.name}{b.bank_name ? ` · ${b.bank_name}` : ''} {b.account_masked}{b.owner === 'project' ? ' · project' : ''}</span>
                <span className="v">{money(b.opening_balance || 0)}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {SECTIONS.map((s) => {
        const rows = d.items.filter((i) => i.kind === s.kind);
        const total = rows.reduce((sum, r) => sum + (s.kind === 'cash' ? r.amount : r.amount - r.settled), 0);
        return (
          <div key={s.kind} className="card section">
            <div className="card-h">
              <div>
                <h3>{s.title}</h3>
                <div className="xs muted">{s.help}</div>
              </div>
              {isAdmin && d.books_start && (
                <button className="btn sm green" onClick={() => setEditing({ section: s })}><IconPlus /> Add</button>
              )}
            </div>
            <div className="card-b">
              {rows.length === 0 ? (
                <Empty icon={IconWallet} title="Nothing entered">Nothing outstanding on the start date.</Empty>
              ) : (
                <div className="list">
                  {rows.map((r) => (
                    <button key={r.id} className="li" style={{ textAlign: 'left' }} onClick={() => isAdmin && setEditing({ section: s, row: r })}>
                      <div className="grow">
                        <div className="li-t">{r.name}{r.party_name ? ` · ${r.party_name}` : ''}</div>
                        {s.settledLabel && <div className="li-s">{s.settledLabel}: {money(r.settled)}</div>}
                        {r.notes && <div className="li-s">{r.notes}</div>}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <b>{money(s.kind === 'cash' ? r.amount : r.amount - r.settled)}</b>
                        {s.settledLabel && <div className="xs muted">of {money(r.amount)}</div>}
                      </div>
                      {isAdmin && <span className="muted" style={{ marginLeft: 8 }}><IconEdit /></span>}
                    </button>
                  ))}
                </div>
              )}
              <div className="kv-row mt"><span className="k">Total</span><span className="v"><b>{money(total)}</b></span></div>
            </div>
          </div>
        );
      })}

      <div className="card section">
        <div className="card-h"><h3>Summary</h3></div>
        <div className="card-b">
          <div className="kv-row"><span className="k">Assets on start date (cash, banks, customers, loans given)</span><span className="v">{money(t.assets)}</span></div>
          <div className="kv-row"><span className="k">Liabilities on start date (suppliers, loans taken)</span><span className="v">{money(t.liabilities)}</span></div>
          <div className="kv-row"><span className="k"><b>Net position</b></span><span className="v"><b>{money(t.net)}</b></span></div>
          <p className="xs muted" style={{ marginBottom: 0 }}>
            The balance sheet shows any amount not yet explained as "Opening balance equity". As you enter balances it changes; the balance sheet always balances.
            When a customer or supplier pays an opening bill or a loan is repaid, record the payment as usual and update "received / paid / repaid so far" on that row, so the outstanding figure stays right.
          </p>
        </div>
      </div>

      {editing && (
        <Sheet title={editing.row ? `Edit: ${editing.row.name}` : `Add: ${editing.section.title}`} onClose={() => setEditing(null)}>
          <EntityForm
            fields={[
              { name: 'name', label: editing.section.nameLabel, required: true },
              ...(editing.section.party ? [{ name: 'party_id', label: 'Party (optional)', type: 'select', placeholder: 'None', options: parties.map((p) => ({ id: String(p.id), label: p.name })) }] : []),
              { name: 'amount', label: editing.section.amountLabel, type: 'number', required: true, half: !!editing.section.settledLabel },
              ...(editing.section.settledLabel ? [{ name: 'settled', label: editing.section.settledLabel, type: 'number', half: true }] : []),
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            initial={{
              name: editing.row?.name || '',
              party_id: editing.row?.party_id ? String(editing.row.party_id) : '',
              amount: editing.row?.amount ?? '',
              settled: editing.row?.settled ?? '',
              notes: editing.row?.notes || '',
            }}
            submitLabel={editing.row ? 'Save' : 'Add'}
            onDelete={editing.row ? () => remove(editing.row) : undefined}
            onSubmit={async (f) => {
              const body = { ...f, kind: editing.section.kind };
              if (editing.row) await api(`/opening/${editing.row.id}`, { method: 'PUT', body });
              else await api('/opening', { method: 'POST', body });
              notify('Saved');
              setEditing(null);
              load();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
