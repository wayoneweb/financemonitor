import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { IconPlus, IconSearch, IconFile, IconCheck, IconWallet } from '../components/Icons';
import { fmtDate } from '../format';
import { QUOTE_KINDS } from '../components/Documents';

export const QUOTE_STATUS = {
  draft: { label: 'Draft', tone: '' },
  sent: { label: 'Sent', tone: 'warn' },
  accepted: { label: 'Accepted', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'danger' },
  invoiced: { label: 'Invoiced', tone: 'black' },
};
export const QuoteBadge = ({ s }) => {
  const st = QUOTE_STATUS[s] || { label: s, tone: '' };
  return <span className={`badge ${st.tone}`}>{st.label}</span>;
};

export default function Quotes() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const kind = sp.get('kind') || '';
  const status = sp.get('status') || '';
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => api(`/quotes${qs({ kind, status, q })}`).then(setData).catch((e) => notify(e.message, 'error')), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [kind, status, q, notify]);

  const set = (patch) => setSp(Object.fromEntries(Object.entries({ kind, status, ...patch }).filter(([, v]) => v)), { replace: true });
  const s = data?.summary;

  return (
    <>
      <TopBar
        title="Quotations"
        sub="Quotes for data recovery, software development and other work"
        action={
          <>
            <button className="btn green only-desktop" onClick={() => nav('/quotes/new?kind=data_recovery')}><IconPlus /> Data recovery quote</button>
            <button className="btn only-desktop" onClick={() => nav('/quotes/new?kind=software')}><IconPlus /> Software quote</button>
            <button className="btn only-desktop" onClick={() => nav('/quotes/new?kind=goods')}><IconPlus /> Goods quote</button>
          </>
        }
      />
      {s && (
        <div className="grid g2 g4-md">
          <Kpi label="Quotations" value={s.count} hint="Matching filters" icon={IconFile} />
          <Kpi label="Open" value={s.open} hint={money(s.open_value)} icon={IconWallet} onClick={() => set({ status: 'sent' })} />
          <Kpi tone="green" label="Accepted" value={s.accepted} hint={money(s.accepted_value)} icon={IconCheck} onClick={() => set({ status: 'accepted' })} />
          <Kpi tone="dark" label="Quote value" value={money(s.open_value + s.accepted_value)} hint="Open + accepted" icon={IconWallet} />
        </div>
      )}

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="row wrap" style={{ gap: 10 }}>
            <div className="seg">
              <button className={!kind ? 'on' : ''} onClick={() => set({ kind: '' })}>All</button>
              {Object.entries(QUOTE_KINDS).map(([id, l]) => (
                <button key={id} className={kind === id ? 'on' : ''} onClick={() => set({ kind: id })}>{l}</button>
              ))}
            </div>
            <div className="chips" style={{ padding: 0 }}>
              {[['', 'Any status'], ['draft', 'Draft'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['invoiced', 'Invoiced'], ['rejected', 'Rejected']].map(([id, l]) => (
                <button key={l} className={`chip ${status === id ? 'on' : ''}`} style={{ padding: '5px 11px', fontSize: 12.5 }} onClick={() => set({ status: id })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="search field" style={{ maxWidth: 300 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Quote no, customer, subject" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Quotations"
            rows={data.items}
            onRowClick={(r) => nav(`/quotes/${r.id}`)}
            empty={<Empty icon={IconFile} title="No quotations" action={<button className="btn sm" onClick={() => nav('/quotes/new?kind=data_recovery')}>Create a quotation</button>}>Create a quotation for a data recovery or software job.</Empty>}
            columns={[
              { key: 'no', label: 'Quote', render: (r) => <div><div className="t-main">{r.number}</div><div className="t-sub">{r.subject || QUOTE_KINDS[r.kind]}</div></div> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (r) => fmtDate(r.date) },
              { key: 'cust', label: 'Customer', render: (r) => r.customer_name },
              { key: 'type', label: 'Type', render: (r) => <span className="badge plain">{QUOTE_KINDS[r.kind]}</span> },
              { key: 'valid', label: 'Valid until', className: 'nowrap', render: (r) => (r.valid_until ? fmtDate(r.valid_until) : <span className="muted">—</span>) },
              { key: 'total', label: 'Total', align: 'r', render: (r) => <b>{money(r.total)}</b> },
              { key: 'st', label: 'Status', render: (r) => <QuoteBadge s={r.status} /> },
              { key: 'inv', label: 'Invoice', render: (r) => r.invoice_number || <span className="muted">—</span> },
            ]}
            mobile={(r) => (
              <>
                <span className="ico"><IconFile /></span>
                <div className="grow">
                  <div className="row between"><div className="li-t ellipsis">{r.customer_name}</div><div className="li-amt">{money(r.total)}</div></div>
                  <div className="row between"><div className="li-s">{r.number} · {r.subject || QUOTE_KINDS[r.kind]}</div><QuoteBadge s={r.status} /></div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => nav('/quotes/new?kind=data_recovery')}><IconPlus /> Quote</button>
    </>
  );
}
