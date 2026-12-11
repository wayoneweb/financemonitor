import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import { Initials } from '../components/CategoryIcon';
import { ExportBar, Pager } from '../components/DataTable';
import { IconArrowDownLeft, IconArrowUpRight, IconAlert, IconChevron, IconPhone, IconPrinter } from '../components/Icons';
import { fmtDate } from '../format';

const PAGE = 50;

const EXPORT_COLS = [
  { key: 'party', label: 'Party', exportValue: (g) => g.party },
  { key: 'docs', label: 'Open documents', exportValue: (g) => g.docs.length },
  { key: 'oldest', label: 'Oldest', exportValue: (g) => (g.oldest ? fmtDate(g.oldest) : '') },
  { key: 'total', label: 'Outstanding', exportValue: (g) => Number(g.total) || 0 },
  { key: 'overdue', label: 'Overdue', exportValue: (g) => Number(g.overdue) || 0 },
];

export default function Receivables() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('debtors');
  const [page, setPage] = useState(1);

  useEffect(() => {
    api('/reports/receivables').then(setData).catch((e) => notify(e.message, 'error'));
  }, [notify]);

  if (!data) return (<><TopBar title="Debtors & creditors" sub="Who owes you, and whom you owe" /><Loader /></>);

  const t = data.totals;
  const groups = tab === 'debtors' ? data.debtors : data.creditors;
  const isDeb = tab === 'debtors';
  const pages = Math.max(1, Math.ceil(groups.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = groups.slice((cur - 1) * PAGE, cur * PAGE);
  const switchTab = (id) => (setTab(id), setPage(1));

  return (
    <>
      <TopBar title="Debtors & creditors" sub={`Outstanding as of ${fmtDate(data.as_of)}`} />
      <div className="grid g2 g4-md">
        <Kpi tone="green" label="Receivable (debtors)" value={money(t.receivable)} hint="Customers owe you" icon={IconArrowDownLeft} onClick={() => switchTab('debtors')} />
        <Kpi label="of which overdue" value={<span className={t.receivable_overdue ? 'danger' : ''}>{money(t.receivable_overdue)}</span>} hint="Past due date" icon={IconAlert} iconTone={t.receivable_overdue ? 'danger' : ''} />
        <Kpi tone="dark" label="Payable (creditors)" value={money(t.payable)} hint="You owe suppliers" icon={IconArrowUpRight} onClick={() => switchTab('creditors')} />
        <Kpi label="of which overdue" value={<span className={t.payable_overdue ? 'danger' : ''}>{money(t.payable_overdue)}</span>} hint="Past due date" icon={IconAlert} iconTone={t.payable_overdue ? 'danger' : ''} />
      </div>

      <div className="card section" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
        <div className="card-b row between">
          <div>
            <div className="xs muted bold">NET POSITION</div>
            <div className="bold" style={{ fontSize: 18 }}>
              {money(t.receivable - t.payable)} <span className="muted small">{t.receivable - t.payable >= 0 ? 'in your favour' : 'you owe more'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card section">
        <div className="card-h">
          <div className="seg">
            <button className={isDeb ? 'on g' : ''} onClick={() => switchTab('debtors')}>Debtors ({data.debtors.length})</button>
            <button className={!isDeb ? 'on k' : ''} onClick={() => switchTab('creditors')}>Creditors ({data.creditors.length})</button>
          </div>
          <span className="sub">{isDeb ? 'Money to collect' : 'Money to pay'}</span>
        </div>
        {groups.length === 0 ? (
          <Empty icon={isDeb ? IconArrowDownLeft : IconArrowUpRight}>{isDeb ? 'No customer dues — everyone has paid.' : 'No supplier dues — all bills paid.'}</Empty>
        ) : (
          <>
            <div style={{ padding: '0 16px' }}>
              <ExportBar title={isDeb ? 'Debtors' : 'Creditors'} columns={EXPORT_COLS} rows={groups} />
            </div>
            <div className="col" style={{ gap: 0 }}>
              {shown.map((g) => (
                <PartyRow key={(g.party_id || g.party) + tab} g={g} money={money} isDeb={isDeb} nav={nav} />
              ))}
            </div>
            {groups.length > PAGE && <div className="card-f"><Pager page={cur} pages={pages} total={groups.length} pageSize={PAGE} onPage={setPage} /></div>}
          </>
        )}
      </div>
    </>
  );
}

function PartyRow({ g, money, isDeb, nav }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderBottom: '1px solid var(--border)' }}>
      <button className="li" style={{ borderBottom: 0 }} onClick={() => setOpen(!open)}>
        <Initials name={g.party} dark={!isDeb} />
        <div className="grow">
          <div className="li-t">{g.party}</div>
          <div className="li-s">
            {g.docs.length} {isDeb ? 'invoice' : 'bill'}{g.docs.length > 1 ? 's' : ''} · oldest {fmtDate(g.oldest, true)}
            {g.overdue > 0 && <span className="danger bold"> · {money(g.overdue)} overdue</span>}
          </div>
        </div>
        <div className="li-amt">{money(g.total)}</div>
        <IconChevron className="chev" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (
        <div style={{ padding: '0 14px 12px 58px' }}>
          <div className="row wrap" style={{ gap: 12, marginBottom: 8 }}>
            {g.phone && <a className="link small" href={`tel:${g.phone}`} style={{ display: 'inline-flex' }}><IconPhone width={14} height={14} /> {g.phone}</a>}
            <button className="btn sm ghost" onClick={() => window.open(`/print/party-history${qs({ party_id: g.party_id || '', name: g.party })}`, '_blank')}><IconPrinter /> Statement PDF</button>
          </div>
          <div className="list">
            {g.docs.map((d) => (
              <button key={d.id} className="li" onClick={() => nav(isDeb ? `/invoices/${d.id}` : `/purchases/${d.id}`)}>
                <div className="grow">
                  <div className="li-t">{d.number}</div>
                  <div className={`li-s ${d.overdue ? 'danger' : ''}`}>{fmtDate(d.date)}{d.due_date ? ` · due ${fmtDate(d.due_date, true)}` : ''}{d.overdue ? ' · overdue' : ''}</div>
                </div>
                <div className="li-amt">{money(d.balance)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
