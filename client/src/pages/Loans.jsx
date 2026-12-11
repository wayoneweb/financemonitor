import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconHandCoins, IconPlus, IconAlert, IconCheck, IconIn, IconOut } from '../components/Icons';
import { fmtDate } from '../format';
import { StatusBadge } from './Dashboard';

export const loanBadge = (status) => <StatusBadge s={status} />;

export default function Loans() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const direction = sp.get('direction') === 'taken' ? 'taken' : 'given';
  const status = sp.get('status') || 'active';
  const [loans, setLoans] = useState(null);

  useEffect(() => {
    api('/loans').then(setLoans).catch((e) => notify(e.message, 'error'));
  }, [notify]);

  const set = (patch) => setSp({ direction, status, ...patch }, { replace: true });
  const all = loans || [];
  const sum = (dir, fn) => all.filter((l) => l.direction === dir).reduce((s, l) => s + fn(l), 0);
  const receivable = sum('given', (l) => l.outstanding);
  const payable = sum('taken', (l) => l.outstanding);
  const overdue = all.filter((l) => l.status === 'overdue');
  const mine = all.filter((l) => l.direction === direction);
  const shown = mine.filter((l) => (status === 'all' ? true : status === 'active' ? l.status !== 'closed' : l.status === status));
  const given = direction === 'given';
  const count = (s) => mine.filter((l) => (s === 'all' ? true : s === 'active' ? l.status !== 'closed' : l.status === s)).length;

  return (
    <>
      <TopBar
        title="Loans"
        sub="Money the company has lent and borrowed"
        action={
          <>
            <button className="btn green only-desktop" onClick={() => nav('/loans/new?direction=given')}><IconPlus /> Give loan</button>
            <button className="btn only-desktop" onClick={() => nav('/loans/new?direction=taken')}><IconPlus /> Take loan</button>
          </>
        }
      />

      {!loans ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi tone="green" label="To receive (loans given)" value={money(receivable)} hint={`${all.filter((l) => l.direction === 'given' && l.status !== 'closed').length} open`} icon={IconIn} onClick={() => set({ direction: 'given' })} />
            <Kpi tone="dark" label="To repay (loans taken)" value={money(payable)} hint={`${all.filter((l) => l.direction === 'taken' && l.status !== 'closed').length} open`} icon={IconOut} onClick={() => set({ direction: 'taken' })} />
            <Kpi label="Overdue" value={<span className={overdue.length ? 'danger' : ''}>{overdue.length}</span>} hint={money(overdue.reduce((s, l) => s + l.outstanding, 0))} icon={IconAlert} iconTone={overdue.length ? 'danger' : ''} onClick={() => set({ status: 'overdue' })} />
            <Kpi label="Settled loans" value={all.filter((l) => l.status === 'closed').length} hint="Fully paid back" icon={IconCheck} iconTone="green" onClick={() => set({ status: 'closed' })} />
          </div>

          <div className="card section">
            <div className="card-h" style={{ flexWrap: 'wrap' }}>
              <div className="seg">
                <button className={given ? 'on g' : ''} onClick={() => set({ direction: 'given' })}>Loans given</button>
                <button className={!given ? 'on k' : ''} onClick={() => set({ direction: 'taken' })}>Loans taken</button>
              </div>
              <div className="chips" style={{ padding: 0 }}>
                {[['active', 'Active'], ['overdue', 'Overdue'], ['closed', 'Settled'], ['all', 'All']].map(([id, label]) => (
                  <button key={id} className={`chip ${status === id ? 'on' : ''}`} style={{ padding: '5px 11px', fontSize: 12.5 }} onClick={() => set({ status: id })}>
                    {label} <span style={{ opacity: 0.6 }}>{count(id)}</span>
                  </button>
                ))}
              </div>
            </div>
            <DataTable exportName="Loans"
              rows={shown}
              onRowClick={(l) => nav(`/loans/${l.id}`)}
              empty={<Empty icon={IconHandCoins} title="No loans here">{given ? 'Loans the company gives appear here.' : 'Loans the company takes appear here.'}</Empty>}
              columns={[
                { key: 'party', label: given ? 'Given to' : 'Taken from', render: (l) => <div className="cell"><Initials name={l.party_name} size="sm" /><div><div className="t-main">{l.party_name}</div>{l.party_phone && <div className="t-sub">{l.party_phone}</div>}</div></div> },
                { key: 'date', label: 'Date', className: 'nowrap', render: (l) => fmtDate(l.date) },
                { key: 'due', label: 'Due', className: 'nowrap', render: (l) => (l.due_date ? <span className={l.status === 'overdue' ? 'danger bold' : ''}>{fmtDate(l.due_date)}</span> : <span className="muted">—</span>) },
                { key: 'total', label: 'Amount', align: 'r', render: (l) => money(l.total) },
                { key: 'paid', label: given ? 'Recovered' : 'Repaid', align: 'r', render: (l) => money(l.paid) },
                {
                  key: 'prog', label: 'Progress', width: 140,
                  render: (l) => (
                    <div className="row" style={{ gap: 8 }}>
                      <div className="progress grow"><div style={{ width: `${l.total ? Math.min(100, (l.paid / l.total) * 100) : 0}%` }} /></div>
                      <span className="xs muted" style={{ width: 32 }}>{l.total ? Math.round((l.paid / l.total) * 100) : 0}%</span>
                    </div>
                  ),
                },
                { key: 'out', label: 'Outstanding', align: 'r', render: (l) => <b>{money(l.outstanding)}</b> },
                { key: 'st', label: 'Status', render: (l) => <StatusBadge s={l.status} /> },
              ]}
              mobile={(l) => (
                <>
                  <Initials name={l.party_name} />
                  <div className="grow">
                    <div className="row between">
                      <div className="li-t ellipsis">{l.party_name}</div>
                      <div className="li-amt">{money(l.outstanding)}</div>
                    </div>
                    <div className="row between" style={{ marginTop: 2 }}>
                      <div className={`li-s ${l.status === 'overdue' ? 'danger' : ''}`}>{l.due_date ? `Due ${fmtDate(l.due_date, true)}` : `Since ${fmtDate(l.date, true)}`}</div>
                      <StatusBadge s={l.status} />
                    </div>
                    <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${l.total ? Math.min(100, (l.paid / l.total) * 100) : 0}%` }} /></div>
                  </div>
                </>
              )}
            />
          </div>
        </>
      )}
    </>
  );
}
