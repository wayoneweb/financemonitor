import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Empty } from '../components/TopBar';
import { IconTool, IconClock, IconFile, IconBox, IconChevron, IconPlus } from '../components/Icons';
import { fmtDate, fmtDuration } from '../format';
import { JobBadge } from './JobCards';
import { SessionBadge } from './Consultations';
import { PayBadge } from './Invoices';

/** Services hub: quick actions + what needs attention today. */
export default function Services() {
  const { money } = useApp();
  const nav = useNavigate();
  const [jobs, setJobs] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [invoices, setInvoices] = useState(null);

  useEffect(() => {
    api(`/job-cards${qs({ status: 'open' })}`).then((d) => setJobs(d.items)).catch(() => setJobs([]));
    api(`/consultations${qs({ status: 'active' })}`).then(setSessions).catch(() => setSessions([]));
    api(`/invoices${qs({ payment_status: 'due' })}`).then((d) => setInvoices(d)).catch(() => setInvoices({ items: [], totals: {} }));
  }, []);

  const Action = ({ to, icon: Icon, t, d, tone }) => (
    <button className="kpi click" style={{ textAlign: 'left' }} onClick={() => nav(to)}>
      <span className={`ico ${tone}`}><Icon /></span>
      <div className="bold mt-s">{t}</div>
      <div className="xs muted">{d}</div>
    </button>
  );

  return (
    <>
      <TopBar title="Services" sub="Data recovery, consultation and billing" />
      <div className="grid g2 g4-md">
        <Action to="/job-cards/new" icon={IconTool} t="New job card" d="Device received for recovery" tone="black" />
        <Action to="/consultations?new=1" icon={IconClock} t="Start time fee" d="Consultation timer" tone="black" />
        <Action to="/invoices/new?kind=service" icon={IconFile} t="Service invoice" d="Bill a service" tone="green" />
        <Action to="/invoices/new?kind=goods" icon={IconBox} t="Goods invoice" d="Bill items sold" tone="green" />
      </div>

      <div className="layout-1-1 section">
        <div className="card">
          <div className="card-h"><h3>Live sessions</h3><Link className="link" to="/consultations">All <IconChevron width={15} height={15} /></Link></div>
          {!sessions?.length ? (
            <Empty icon={IconClock}>No session running</Empty>
          ) : (
            <div className="list">
              {sessions.map((s) => (
                <Link key={s.id} className="li" to={`/consultations/${s.id}`}>
                  <span className="ico green"><IconClock /></span>
                  <div className="grow"><div className="li-t">{s.customer_name}</div><div className="li-s">{s.number} · {fmtDuration(s.elapsed_seconds)}</div></div>
                  <SessionBadge s={s.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-h"><h3>Open job cards</h3><Link className="link" to="/job-cards">All <IconChevron width={15} height={15} /></Link></div>
          {!jobs?.length ? (
            <Empty icon={IconTool} action={<button className="btn sm" onClick={() => nav('/job-cards/new')}><IconPlus /> Job card</button>}>No open jobs</Empty>
          ) : (
            <div className="list">
              {jobs.slice(0, 8).map((j) => (
                <Link key={j.id} className="li" to={`/job-cards/${j.id}`}>
                  <span className="ico"><IconTool /></span>
                  <div className="grow"><div className="li-t ellipsis">{j.customer_name}</div><div className="li-s">{j.number} · {j.device_type} · {fmtDate(j.received_date, true)}</div></div>
                  <JobBadge s={j.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Unpaid invoices</h3><span className="sub">{invoices?.totals?.balance ? `${money(invoices.totals.balance)} due` : ''}</span></div>
        {!invoices?.items?.length ? (
          <Empty icon={IconFile}>Nothing due</Empty>
        ) : (
          <div className="list">
            {invoices.items.slice(0, 10).map((i) => (
              <Link key={i.id} className="li" to={`/invoices/${i.id}`}>
                <span className="ico green"><IconFile /></span>
                <div className="grow"><div className="li-t ellipsis">{i.customer_name}</div><div className="li-s">{i.number} · {fmtDate(i.date, true)}</div></div>
                <div className="right"><div className="li-amt">{money(i.balance)}</div><PayBadge s={i.payment_status} /></div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
