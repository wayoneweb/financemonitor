import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { IconPlus, IconSearch, IconFile, IconCheck, IconAlert, IconWallet } from '../components/Icons';
import { fmtDate, PAY_STATUS } from '../format';

export const PayBadge = ({ s }) => {
  const p = PAY_STATUS[s] || { label: s, tone: '' };
  return <span className={`badge ${p.tone}`}>{p.label}</span>;
};

export default function Invoices() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const kind = sp.get('kind') || '';
  const status = sp.get('payment_status') || '';
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => api(`/invoices${qs({ kind, payment_status: status, q })}`).then(setData).catch((e) => notify(e.message, 'error')), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [kind, status, q, notify]);

  const set = (patch) => setSp(Object.fromEntries(Object.entries({ kind, payment_status: status, ...patch }).filter(([, v]) => v)), { replace: true });
  const t = data?.totals;

  return (
    <>
      <TopBar
        title="Invoices"
        sub="Service and goods invoices"
        action={
          <>
            <button className="btn green only-desktop" onClick={() => nav('/invoices/new?kind=service')}><IconPlus /> Service invoice</button>
            <button className="btn only-desktop" onClick={() => nav('/invoices/new?kind=goods')}><IconPlus /> Goods invoice</button>
          </>
        }
      />
      {t && (
        <div className="grid g2 g4-md">
          <Kpi label="Invoices" value={t.count} hint="Matching filters" icon={IconFile} />
          <Kpi label="Invoiced" value={money(t.total)} icon={IconWallet} />
          <Kpi tone="green" label="Received" value={money(t.paid)} icon={IconCheck} />
          <Kpi tone="dark" label="Balance due" value={money(t.balance)} icon={IconAlert} onClick={() => set({ payment_status: 'due' })} />
        </div>
      )}

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="row wrap" style={{ gap: 10 }}>
            <div className="seg">
              <button className={!kind ? 'on' : ''} onClick={() => set({ kind: '' })}>All</button>
              <button className={kind === 'service' ? 'on g' : ''} onClick={() => set({ kind: 'service' })}>Service</button>
              <button className={kind === 'goods' ? 'on k' : ''} onClick={() => set({ kind: 'goods' })}>Goods</button>
            </div>
            <div className="chips" style={{ padding: 0 }}>
              {[['', 'Any status'], ['due', 'Due'], ['paid', 'Paid'], ['overdue', 'Overdue'], ['cancelled', 'Cancelled']].map(([id, l]) => (
                <button key={l} className={`chip ${status === id ? 'on' : ''}`} style={{ padding: '5px 11px', fontSize: 12.5 }} onClick={() => set({ payment_status: id })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="search field" style={{ maxWidth: 300 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Invoice no, customer, phone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Invoices"
            rows={data.items}
            onRowClick={(i) => nav(`/invoices/${i.id}`)}
            empty={<Empty icon={IconFile} title="No invoices" action={<button className="btn sm" onClick={() => nav('/invoices/new?kind=service')}>Create invoice</button>}>Create service or goods invoices for customers.</Empty>}
            columns={[
              { key: 'no', label: 'Invoice', render: (i) => <b>{i.number}</b> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (i) => fmtDate(i.date) },
              { key: 'cust', label: 'Customer', render: (i) => <div><div className="t-main">{i.customer_name}</div><div className="t-sub">{i.job_card_number || i.consultation_number || i.customer_phone || ''}</div></div> },
              { key: 'kind', label: 'Type', render: (i) => <span className="badge plain">{i.kind === 'goods' ? 'Goods' : 'Service'}</span> },
              { key: 'total', label: 'Total', align: 'r', render: (i) => <b>{money(i.total)}</b> },
              { key: 'paid', label: 'Paid', align: 'r', render: (i) => <span className="in">{money(i.paid)}</span> },
              { key: 'bal', label: 'Balance', align: 'r', render: (i) => (i.balance > 0 ? <b>{money(i.balance)}</b> : <span className="muted">—</span>) },
              { key: 'st', label: 'Status', render: (i) => <PayBadge s={i.payment_status} /> },
            ]}
            mobile={(i) => (
              <>
                <span className={`ico ${i.kind === 'goods' ? 'black' : 'green'}`}><IconFile /></span>
                <div className="grow">
                  <div className="row between"><div className="li-t ellipsis">{i.customer_name}</div><div className="li-amt">{money(i.total)}</div></div>
                  <div className="row between"><div className="li-s">{i.number} · {fmtDate(i.date, true)}</div><PayBadge s={i.payment_status} /></div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => nav('/invoices/new?kind=service')}><IconPlus /> Invoice</button>
    </>
  );
}
