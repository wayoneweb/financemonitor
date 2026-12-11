import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { IconPlus, IconSearch, IconTool, IconClock, IconCheck, IconBox } from '../components/Icons';
import { fmtDate, jobStatus } from '../format';

export const JobBadge = ({ s }) => {
  const st = jobStatus(s);
  return <span className={`badge ${st.tone}`}>{st.label}</span>;
};

const FILTERS = [
  ['open', 'Open'],
  ['completed', 'Ready'],
  ['delivered', 'Delivered'],
  ['', 'All'],
];

export default function JobCards() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? 'open';
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api(`/job-cards${qs({ status, q })}`).then(setData).catch((e) => notify(e.message, 'error'));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, q, notify]);

  const c = data?.counts || {};
  const open = ['received', 'diagnosing', 'in_progress', 'waiting_approval'].reduce((s, k) => s + (c[k] || 0), 0);

  return (
    <>
      <TopBar
        title="Job cards"
        sub="Data recovery devices received from customers"
        action={<button className="btn green only-desktop" onClick={() => nav('/job-cards/new')}><IconPlus /> New job card</button>}
      />
      <div className="grid g2 g4-md">
        <Kpi label="Open jobs" value={open} hint="Received, diagnosing, in progress" icon={IconTool} onClick={() => setSp({ status: 'open' })} />
        <Kpi label="Waiting approval" value={c.waiting_approval || 0} hint="Customer to confirm" icon={IconClock} iconTone="warn" onClick={() => setSp({ status: 'waiting_approval' })} />
        <Kpi tone="green" label="Ready for delivery" value={c.completed || 0} hint="Recovered, to hand over" icon={IconCheck} onClick={() => setSp({ status: 'completed' })} />
        <Kpi label="Delivered" value={c.delivered || 0} hint="All time" icon={IconBox} onClick={() => setSp({ status: 'delivered' })} />
      </div>

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="seg">
            {FILTERS.map(([id, l]) => (
              <button key={l} className={status === id ? 'on' : ''} onClick={() => setSp(id ? { status: id } : { status: '' })}>{l}</button>
            ))}
          </div>
          <div className="search field" style={{ maxWidth: 340 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Job no, customer, phone, device, serial…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Job cards"
            rows={data.items}
            onRowClick={(j) => nav(`/job-cards/${j.id}`)}
            empty={<Empty icon={IconTool} title="No job cards" action={<button className="btn sm" onClick={() => nav('/job-cards/new')}>Create job card</button>}>Create one when a customer hands over a device.</Empty>}
            columns={[
              { key: 'no', label: 'Job no', render: (j) => <b>{j.number}</b> },
              { key: 'date', label: 'Received', className: 'nowrap', render: (j) => fmtDate(j.received_date) },
              { key: 'cust', label: 'Customer', render: (j) => <div><div className="t-main">{j.customer_name}</div><div className="t-sub">{j.customer_phone || '—'}</div></div> },
              { key: 'dev', label: 'Device', render: (j) => <div><div className="t-main">{j.device_type}</div><div className="t-sub">{[j.brand, j.model, j.capacity].filter(Boolean).join(' · ') || '—'}</div></div> },
              { key: 'st', label: 'Status', render: (j) => <JobBadge s={j.status} /> },
              { key: 'est', label: 'Estimate', align: 'r', render: (j) => (j.estimated_cost ? money(j.estimated_cost) : <span className="muted">—</span>) },
              { key: 'paid', label: 'Paid', align: 'r', render: (j) => (j.paid ? <span className="in bold">{money(j.paid)}</span> : <span className="muted">—</span>) },
              { key: 'inv', label: 'Invoice', render: (j) => j.invoice_number || <span className="muted">—</span> },
            ]}
            mobile={(j) => (
              <>
                <span className="ico black"><IconTool /></span>
                <div className="grow">
                  <div className="row between">
                    <div className="li-t ellipsis">{j.customer_name}</div>
                    <JobBadge s={j.status} />
                  </div>
                  <div className="li-s ellipsis">{j.number} · {j.device_type}{j.capacity ? ` ${j.capacity}` : ''} · {fmtDate(j.received_date, true)}</div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => nav('/job-cards/new')}><IconPlus /> Job card</button>
    </>
  );
}
