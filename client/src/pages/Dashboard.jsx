import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import { initialPeriod, periodLabel } from '../components/PeriodPicker';
import PeriodPicker from '../components/PeriodPicker';
import { TrendChart, CategoryBars } from '../components/Charts';
import DataTable from '../components/DataTable';
import CategoryIcon, { Initials } from '../components/CategoryIcon';
import { IconIn, IconOut, IconHandCoins, IconWallet, IconChevron, IconList, IconBriefcase, IconTrend, IconAlert, IconArrowDownLeft, IconArrowUpRight } from '../components/Icons';
import { fmtDate, modeLabel, statusLabel } from '../format';
import { dueText } from './Reminders';

const INCOME_COLOR = '#16a34a';
const EXPENSE_COLOR = '#94a3b8';

export default function Dashboard() {
  const { money, user, settings, can } = useApp();
  const nav = useNavigate();
  const [period, setPeriod] = useState(() => initialPeriod('fy'));
  const [data, setData] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [recv, setRecv] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!can('reminders')) return;
    api('/reminders/alerts').then(setAlerts).catch(() => {});
  }, [can]);

  useEffect(() => {
    let alive = true;
    api(`/dashboard${qs({ from: period.from, to: period.to })}`)
      .then((d) => alive && (setData(d), setError('')))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [period.from, period.to]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const range = `from=${period.from}&to=${period.to}`;
  const pl = periodLabel(period);
  // sections the admin switched on for this user (null = all)
  const on = (key) => !user.widgets || user.widgets.includes(key);

  return (
    <>
      <TopBar title="Dashboard" sub={`${greet}, ${user.name.split(' ')[0]} — ${settings.company_name} company books (separate-book projects excluded)`} />

      <div className="mb">
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      {error && <div className="error mb">{error}</div>}

      {!data ? (
        <Loader />
      ) : (
        <>
          {/* mobile balance card */}
          <div className="balance only-mobile mb">
            <div className="b-label">Net cash flow · {pl}</div>
            <div className="b-big">{money(data.net)}</div>
            <div className="b-sub">Overall cash balance {money(data.balance)}</div>
            <div className="b-row">
              <div className="b-cell"><div className="l">Cash in</div><div className="v g">{money(data.cashIn)}</div></div>
              <div className="b-cell"><div className="l">Cash out</div><div className="v">{money(data.cashOut)}</div></div>
            </div>
          </div>

          <div className="quick only-mobile mb">
            <button onClick={() => nav('/transactions/new?type=income')}><span className="ico green"><IconIn /></span>Income</button>
            <button onClick={() => nav('/transactions/new?type=expense')}><span className="ico"><IconOut /></span>Expense</button>
            <button onClick={() => nav('/loans/new?direction=given')}><span className="ico green"><IconHandCoins /></span>Lend</button>
            <button onClick={() => nav('/loans/new?direction=taken')}><span className="ico"><IconHandCoins /></span>Borrow</button>
          </div>

          {/* all headline figures: two rows of four on desktop */}
          {on('kpis') && (
          <div className="grid g2 g4-md">
            <Kpi label="Income" value={money(data.income)} hint={pl} icon={IconIn} iconTone="green" onClick={() => nav(`/transactions?type=income&${range}`)} />
            <Kpi label="Expenses" value={money(data.expense)} hint={pl} icon={IconOut} onClick={() => nav(`/transactions?type=expense&${range}`)} />
            <Kpi label="Net cash flow" value={<span className={data.net >= 0 ? 'in' : 'danger'}>{money(data.net)}</span>} hint={pl} icon={IconTrend} iconTone="green" />
            <Kpi label="Cash balance" value={money(data.balance)} hint="All time, all accounts" icon={IconWallet} />
            {!data.scoped && <Kpi
              label="Loan given · to receive"
              value={money(data.loanSummary.given.outstanding)}
              hint={<LoanHint s={data.loanSummary.given} />}
              icon={IconHandCoins}
              iconTone="green"
              onClick={() => nav('/loans?direction=given')}
            />}
            {!data.scoped && <Kpi
              label="Loan taken · to repay"
              value={money(data.loanSummary.taken.outstanding)}
              hint={<LoanHint s={data.loanSummary.taken} />}
              icon={IconHandCoins}
              onClick={() => nav('/loans?direction=taken')}
            />}
            {recv && (
              <>
                <Kpi
                  tone="green"
                  label="Debtors · to collect"
                  value={money(recv.totals.receivable)}
                  hint={<span>{recv.debtors.length} customer{recv.debtors.length === 1 ? '' : 's'}{recv.totals.receivable_overdue > 0 && <span className="danger bold"> · {money(recv.totals.receivable_overdue)} overdue</span>}</span>}
                  icon={IconArrowDownLeft}
                  onClick={() => nav('/receivables')}
                />
                <Kpi
                  tone="dark"
                  label="Creditors · to pay"
                  value={money(recv.totals.payable)}
                  hint={<span>{recv.creditors.length} supplier{recv.creditors.length === 1 ? '' : 's'}{recv.totals.payable_overdue > 0 && <span className="danger bold"> · {money(recv.totals.payable_overdue)} overdue</span>}</span>}
                  icon={IconArrowUpRight}
                  onClick={() => nav('/receivables')}
                />
              </>
            )}
          </div>
          )}

          {on('alerts') && alerts && (alerts.overdue.length + alerts.upcoming.length + alerts.documents.length > 0) && (
            <div className="card section">
              <div className="card-h">
                <h3>Reminders & expiring documents</h3>
                <Link className="link" to="/reminders">Open reminders <IconChevron width={15} height={15} /></Link>
              </div>
              <div className="list">
                {[
                  ...alerts.overdue.map((r) => ({ key: 'r' + r.id, tone: 'danger', title: r.title, sub: `Due ${fmtDate(r.due_date, true)}`, badge: dueText(r), bad: true })),
                  ...alerts.upcoming.map((r) => ({ key: 'r' + r.id, tone: 'warn', title: r.title, sub: `Due ${fmtDate(r.due_date, true)}`, badge: dueText(r) })),
                  ...alerts.documents.map((d) => ({
                    key: 'd' + d.id,
                    tone: d.days_left < 0 ? 'danger' : 'warn',
                    title: `${d.filename}`,
                    sub: `${d.entity_label} · expires ${fmtDate(d.expires_on, true)}`,
                    badge: d.days_left < 0 ? 'Expired' : `In ${d.days_left} days`,
                    bad: d.days_left < 0,
                  })),
                ].slice(0, 8).map((x) => (
                  <div key={x.key} className="li">
                    <span className={`ico sm ${x.tone}`}><IconAlert /></span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="li-t ellipsis">{x.title}</div>
                      <div className="li-s ellipsis">{x.sub}</div>
                    </div>
                    <span className={`badge ${x.bad ? 'danger' : 'warn'}`}>{x.badge}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* chart + breakdown */}
          {on('chart') && (
          <div className="layout-2-1 section">
            <div className="card">
              <div className="card-h">
                <h3>Income vs expense</h3>
                <span className="sub">Last 6 months</span>
              </div>
              <div className="card-b"><TrendChart data={data.trend} money={money} /></div>
            </div>
            <div className="card">
              <div className="card-h">
                <h3>Cash flow breakdown</h3>
                <span className="sub">{pl}</span>
              </div>
              <div className="card-b">
                <div className="kv-group">
                  <div className="kv-title">Money in</div>
                  <div className="kv-row"><span className="k">Income received</span><span className="v">{money(data.income)}</span></div>
                  <div className="kv-row"><span className="k">Loans taken</span><span className="v">{money(data.loansTaken)}</span></div>
                  <div className="kv-row"><span className="k">Loan recoveries</span><span className="v">{money(data.recovered)}</span></div>
                  <div className="kv-row total"><span className="k">Total cash in</span><span className="v in">{money(data.cashIn)}</span></div>
                </div>
                <div className="kv-group">
                  <div className="kv-title">Money out</div>
                  <div className="kv-row"><span className="k">Expenses paid</span><span className="v">{money(data.expense)}</span></div>
                  <div className="kv-row"><span className="k">Loans given</span><span className="v">{money(data.loansGiven)}</span></div>
                  <div className="kv-row"><span className="k">Loan repayments</span><span className="v">{money(data.repaid)}</span></div>
                  <div className="kv-row total"><span className="k">Total cash out</span><span className="v">{money(data.cashOut)}</span></div>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* project-wise profit & loss */}
          {on('pnl') && (
          <div className="card section">
            <div className="card-h">
              <h3>Project-wise profit & loss</h3>
              <span className="sub">{pl} · green = received, grey = spent</span>
            </div>
            <div className="card-b">
              <ProjectPnL projects={data.projects} money={money} onOpen={(p) => nav(`/projects/${p.id}`)} />
            </div>
          </div>
          )}

          {/* upcoming loan dues + top spending */}
          {((on('loan_dues') && !data.scoped) || on('top_spending')) && (
          <div className="layout-1-1 section">
            {on('loan_dues') && !data.scoped && (
            <div className="card">
              <div className="card-h">
                <h3>Upcoming loan dues</h3>
                <Link className="link" to="/loans">All loans <IconChevron width={15} height={15} /></Link>
              </div>
              <DataTable
                rows={data.dueLoans}
                onRowClick={(l) => nav(`/loans/${l.id}`)}
                empty={<Empty icon={IconHandCoins}>No loans with a due date</Empty>}
                columns={[
                  { key: 'party', label: 'Party', render: (l) => <div><div className="t-main">{l.party_name}</div><div className="t-sub">{l.direction === 'given' ? 'Loan given' : 'Loan taken'}</div></div> },
                  { key: 'due', label: 'Due', className: 'nowrap', render: (l) => fmtDate(l.due_date) },
                  { key: 'st', label: 'Status', render: (l) => <StatusBadge s={l.status} /> },
                  { key: 'out', label: 'Outstanding', align: 'r', render: (l) => <b>{money(l.outstanding)}</b> },
                ]}
                mobile={(l) => (
                  <>
                    <Initials name={l.party_name} />
                    <div className="grow">
                      <div className="li-t ellipsis">{l.party_name}</div>
                      <div className="li-s">Due {fmtDate(l.due_date, true)} · {l.direction === 'given' ? 'to receive' : 'to repay'}</div>
                    </div>
                    <div className="right">
                      <div className="li-amt">{money(l.outstanding)}</div>
                      <StatusBadge s={l.status} />
                    </div>
                  </>
                )}
              />
            </div>
            )}
            {on('top_spending') && (
            <div className="card">
              <div className="card-h">
                <h3>Top spending</h3>
                <span className="sub">{pl}</span>
              </div>
              <div className="card-b">
                {data.expenseByCategory.length ? <CategoryBars items={data.expenseByCategory} money={money} /> : <Empty icon={IconWallet}>No expenses in this period</Empty>}
              </div>
            </div>
            )}
          </div>
          )}

          {/* projects */}
          {on('projects') && (
          <div className="card section">
            <div className="card-h">
              <h3>Projects</h3>
              <Link className="link" to="/projects">All projects <IconChevron width={15} height={15} /></Link>
            </div>
            <DataTable
              rows={data.projects}
              onRowClick={(p) => nav(`/projects/${p.id}`)}
              empty={<Empty icon={IconBriefcase} title="No projects yet" action={<Link className="btn sm" to="/projects?new=1">Add project</Link>} />}
              columns={[
                { key: 'name', label: 'Project', render: (p) => <div><div className="t-main">{p.name}</div><div className="t-sub">{statusLabel(p.status)}</div></div> },
                { key: 'in', label: 'Received', align: 'r', render: (p) => money(p.income) },
                { key: 'out', label: 'Spent', align: 'r', render: (p) => money(p.expense) },
                { key: 'net', label: 'Profit', align: 'r', render: (p) => <b className={p.income - p.expense >= 0 ? 'in' : 'danger'}>{money(p.income - p.expense)}</b> },
              ]}
              mobile={(p) => (
                <>
                  <Initials name={p.name} round={false} />
                  <div className="grow">
                    <div className="li-t ellipsis">{p.name}</div>
                    <div className="li-s">In {money.compact(p.income)} · Out {money.compact(p.expense)}</div>
                  </div>
                  <div className={`li-amt ${p.income - p.expense >= 0 ? 'in' : 'danger'}`}>{money(p.income - p.expense)}</div>
                </>
              )}
            />
          </div>
          )}

          {/* recent transactions — last row */}
          {on('recent') && (
          <div className="card section">
            <div className="card-h">
              <h3>Recent transactions</h3>
              <Link className="link" to="/transactions">View all <IconChevron width={15} height={15} /></Link>
            </div>
            <DataTable
              rows={data.recent.slice(0, 3)}
              onRowClick={(t) => nav(`/transactions/${t.id}`)}
              empty={<Empty icon={IconList} title="No entries yet">Use “New” to record your first income or expense.</Empty>}
              columns={[
                { key: 'date', label: 'Date', className: 'nowrap', render: (t) => fmtDate(t.date, true) },
                {
                  key: 'desc', label: 'Description',
                  render: (t) => (
                    <div className="cell">
                      <CategoryIcon name={t.category_name} type={t.type} size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div className="t-main ellipsis" style={{ maxWidth: 280 }}>{t.description || t.category_name || '—'}</div>
                        <div className="t-sub">{t.category_name || 'Uncategorised'}</div>
                      </div>
                    </div>
                  ),
                },
                { key: 'project', label: 'Project', render: (t) => t.project_name || <span className="muted">General</span> },
                { key: 'party', label: 'Party', render: (t) => t.party_name || <span className="muted">—</span> },
                { key: 'amt', label: 'Amount', align: 'r', render: (t) => <b className={t.type === 'income' ? 'in' : ''}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</b> },
              ]}
              mobile={(t) => (
                <>
                  <CategoryIcon name={t.category_name} type={t.type} />
                  <div className="grow">
                    <div className="li-t ellipsis">{t.description || t.category_name || '—'}</div>
                    <div className="li-s ellipsis">{[t.category_name, t.party_name, modeLabel(t.payment_mode)].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="right">
                    <div className={`li-amt ${t.type === 'income' ? 'in' : ''}`}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</div>
                    <div className="li-s">{fmtDate(t.date, true)}</div>
                  </div>
                </>
              )}
            />
          </div>
          )}
        </>
      )}
    </>
  );
}

/** Horizontal bars per project: income (green) and spent (grey), with the profit on the right */
function ProjectPnL({ projects, money, onOpen }) {
  const rows = (projects || []).filter((p) => p.income > 0 || p.expense > 0);
  if (!rows.length) return <Empty icon={IconBriefcase}>No project entries in this period</Empty>;
  const max = Math.max(...rows.flatMap((p) => [p.income, p.expense]), 1);
  const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {rows.map((p) => {
        const net = p.income - p.expense;
        return (
          <div key={p.id} onClick={() => onOpen(p)} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 180px) 1fr minmax(96px, 130px)', gap: 12, alignItems: 'center', cursor: 'pointer' }}>
            <div style={{ minWidth: 0 }}>
              <div className="t-main ellipsis">{p.name}</div>
              <div className="t-sub">{statusLabel(p.status)}</div>
            </div>
            <div style={{ display: 'grid', gap: 5, minWidth: 0 }}>
              <div title={`Received ${money(p.income)}`} style={{ height: 10, borderRadius: 6, background: 'var(--surface-2, #f1f5f9)', overflow: 'hidden' }}>
                <div style={{ width: pct(p.income), height: '100%', background: INCOME_COLOR }} />
              </div>
              <div title={`Spent ${money(p.expense)}`} style={{ height: 10, borderRadius: 6, background: 'var(--surface-2, #f1f5f9)', overflow: 'hidden' }}>
                <div style={{ width: pct(p.expense), height: '100%', background: EXPENSE_COLOR }} />
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className={`bold ${net >= 0 ? 'in' : 'danger'}`}>{money(net)}</div>
              <div className="xs muted">{net >= 0 ? 'profit' : 'loss'}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function StatusBadge({ s }) {
  if (s === 'closed') return <span className="badge green">Settled</span>;
  if (s === 'overdue') return <span className="badge danger">Overdue</span>;
  return <span className="badge">Open</span>;
}

function LoanHint({ s }) {
  if (!s.open) return 'No open loans';
  return (
    <>
      {s.open} open{s.overdue > 0 && <span className="danger bold"> · {s.overdue} overdue</span>}
    </>
  );
}
