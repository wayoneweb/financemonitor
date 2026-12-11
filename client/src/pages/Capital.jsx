import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconPlus, IconWallet, IconArrowDownLeft, IconArrowUpRight } from '../components/Icons';
import { fmtDate, modeLabel, PAYMENT_MODES } from '../format';

export default function Capital() {
  const { money, notify, isAdmin } = useApp();
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(null); // 'introduced' | 'drawings'
  const [accounts, setAccounts] = useState([]); // WayOne master accounts only

  const load = useCallback(() => api('/capital').then(setData).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
    api('/bank-accounts/picker')
      .then((d) => setAccounts(d.items.filter((a) => a.active && a.owner === 'company')))
      .catch(() => setAccounts([]));
  }, [load]);

  const remove = async (id) => {
    if (!window.confirm('Delete this entry?')) return;
    await api(`/capital/${id}`, { method: 'DELETE' });
    notify('Deleted');
    load();
  };

  const t = data?.totals;
  return (
    <>
      <TopBar
        title="Owner's capital"
        sub="Money the owner put in and took out"
        action={
          <>
            <button className="btn green only-desktop" onClick={() => setAdding('introduced')}><IconPlus /> Capital in</button>
            <button className="btn only-desktop" onClick={() => setAdding('drawings')}><IconPlus /> Drawings</button>
          </>
        }
      />
      {t && (
        <div className="grid g3 mb">
          <Kpi tone="green" label="Capital introduced" value={money(t.introduced)} hint="Invested by owner" icon={IconArrowDownLeft} />
          <Kpi label="Drawings" value={money(t.drawings)} hint="Taken by owner" icon={IconArrowUpRight} />
          <Kpi tone="dark" label="Net capital" value={money(t.net)} hint="In − out" icon={IconWallet} />
        </div>
      )}
      <div className="card">
        <div className="card-h"><h3>Entries</h3></div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Owner's capital"
            rows={data.items}
            empty={<Empty icon={IconWallet} title="No capital entries" action={<button className="btn sm" onClick={() => setAdding('introduced')}>Add capital</button>}>Record the owner's investment and withdrawals so equity is accurate on the balance sheet.</Empty>}
            columns={[
              { key: 'date', label: 'Date', className: 'nowrap', render: (r) => fmtDate(r.date) },
              { key: 'type', label: 'Type', render: (r) => <span className={`badge ${r.type === 'introduced' ? 'green' : ''}`}>{r.type === 'introduced' ? 'Capital in' : 'Drawings'}</span> },
              { key: 'mode', label: 'Paid through', render: (r) => (r.bank_account_name ? `${modeLabel(r.mode)} · ${r.bank_account_name}` : modeLabel(r.mode)) },
              { key: 'note', label: 'Note', render: (r) => r.note || <span className="muted">—</span> },
              { key: 'amt', label: 'Amount', align: 'r', render: (r) => <b className={r.type === 'introduced' ? 'in' : ''}>{money(r.amount)}</b> },
              ...(isAdmin ? [{ key: 'x', label: '', align: 'r', render: (r) => <button className="btn ghost sm" onClick={() => remove(r.id)}>Delete</button> }] : []),
            ]}
            mobile={(r) => (
              <>
                <span className={`ico sm ${r.type === 'introduced' ? 'green' : ''}`}>{r.type === 'introduced' ? <IconArrowDownLeft /> : <IconArrowUpRight />}</span>
                <div className="grow"><div className="li-t">{r.type === 'introduced' ? 'Capital in' : 'Drawings'}</div><div className="li-s">{fmtDate(r.date, true)} · {modeLabel(r.mode)}{r.bank_account_name ? ` · ${r.bank_account_name}` : ''}{r.note ? ` · ${r.note}` : ''}</div></div>
                <div className={`li-amt ${r.type === 'introduced' ? 'in' : ''}`}>{money(r.amount)}</div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => setAdding('introduced')}><IconPlus /> Capital</button>
      {adding && (
        <Sheet title={adding === 'introduced' ? 'Capital introduced' : 'Drawings'} onClose={() => setAdding(null)}>
          <EntityForm
            fields={[
              { name: 'amount', label: 'Amount', type: 'number', required: true, half: true },
              { name: 'date', label: 'Date', type: 'date', required: true, half: true },
              { name: 'mode', label: 'Paid through', type: 'select', options: PAYMENT_MODES },
              {
                name: 'bank_account_id',
                label: 'WayOne bank account',
                type: 'select',
                placeholder: accounts.length ? 'Choose account' : 'Add a WayOne bank account in Settings first',
                options: accounts.map((a) => ({ id: String(a.id), label: `${a.name}${a.account_masked ? ` · ${a.account_masked}` : ''}` })),
                help: 'Needed for bank, UPI, cheque or card. Not needed for cash',
              },
              { name: 'note', label: 'Note', type: 'textarea' },
            ]}
            initial={{ amount: '', date: new Date().toISOString().slice(0, 10), mode: 'bank', bank_account_id: accounts.length === 1 ? String(accounts[0].id) : '', note: '' }}
            submitLabel="Save"
            onSubmit={async (f) => {
              await api('/capital', { method: 'POST', body: { ...f, type: adding } });
              notify('Saved');
              setAdding(null);
              load();
            }}
          />
        </Sheet>
      )}
    </>
  );
}
