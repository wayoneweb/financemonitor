import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconPlus, IconSearch, IconCart, IconWallet, IconAlert, IconCheck } from '../components/Icons';
import { fmtDate, PAY_STATUS } from '../format';

export const PurchaseBadge = ({ s }) => {
  const p = PAY_STATUS[s] || { label: s, tone: '' };
  return <span className={`badge ${p.tone}`}>{p.label}</span>;
};

export default function Purchases() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('payment_status') || '';
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => api(`/purchases${qs({ payment_status: status, q })}`).then(setData).catch((e) => notify(e.message, 'error')), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, q, notify]);

  const set = (patch) => setSp(Object.fromEntries(Object.entries({ payment_status: status, ...patch }).filter(([, v]) => v)), { replace: true });
  const t = data?.totals;

  return (
    <>
      <TopBar
        title="Purchases"
        sub="Supplier bills, including on credit"
        action={<button className="btn green only-desktop" onClick={() => nav('/purchases/new')}><IconPlus /> New purchase</button>}
      />
      {t && (
        <div className="grid g2 g4-md">
          <Kpi label="Purchases" value={t.count} hint="Matching filters" icon={IconCart} />
          <Kpi label="Billed" value={money(t.total)} icon={IconWallet} />
          <Kpi tone="green" label="Paid" value={money(t.paid)} icon={IconCheck} />
          <Kpi tone="dark" label="Payable (we owe)" value={money(t.balance)} icon={IconAlert} onClick={() => set({ payment_status: 'due' })} />
        </div>
      )}

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="chips" style={{ padding: 0 }}>
            {[['', 'All'], ['due', 'To pay'], ['paid', 'Paid'], ['overdue', 'Overdue'], ['cancelled', 'Cancelled']].map(([id, l]) => (
              <button key={l} className={`chip ${status === id ? 'on' : ''}`} style={{ padding: '6px 12px' }} onClick={() => set({ payment_status: id })}>{l}</button>
            ))}
          </div>
          <div className="search field" style={{ maxWidth: 320 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="PUR no, supplier, bill no" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Purchases"
            rows={data.items}
            onRowClick={(p) => nav(`/purchases/${p.id}`)}
            empty={<Empty icon={IconCart} title="No purchases" action={<button className="btn sm" onClick={() => nav('/purchases/new')}>Record a purchase</button>}>Record bills from suppliers; buy on credit and pay later.</Empty>}
            columns={[
              { key: 'no', label: 'Purchase', render: (p) => <div><div className="t-main">{p.number}</div>{p.bill_no && <div className="t-sub">Bill {p.bill_no}</div>}</div> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (p) => fmtDate(p.date) },
              { key: 'sup', label: 'Supplier', render: (p) => <div className="cell"><Initials name={p.supplier_name} size="sm" /><span className="t-main">{p.supplier_name}</span></div> },
              { key: 'total', label: 'Total', align: 'r', render: (p) => <b>{money(p.total)}</b> },
              { key: 'paid', label: 'Paid', align: 'r', render: (p) => <span className="in">{money(p.paid)}</span> },
              { key: 'bal', label: 'Payable', align: 'r', render: (p) => (p.balance > 0 ? <b>{money(p.balance)}</b> : <span className="muted">—</span>) },
              { key: 'st', label: 'Status', render: (p) => <PurchaseBadge s={p.payment_status} /> },
            ]}
            mobile={(p) => (
              <>
                <span className="ico"><IconCart /></span>
                <div className="grow">
                  <div className="row between"><div className="li-t ellipsis">{p.supplier_name}</div><div className="li-amt">{money(p.total)}</div></div>
                  <div className="row between"><div className="li-s">{p.number} · {fmtDate(p.date, true)}</div><PurchaseBadge s={p.payment_status} /></div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => nav('/purchases/new')}><IconPlus /> Purchase</button>
    </>
  );
}
