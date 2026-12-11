import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import PeriodPicker, { initialPeriod } from '../components/PeriodPicker';
import ProfitChart from '../components/ProfitChart';
import { CategoryBars } from '../components/Charts';
import { IconAlert, IconCheck, IconWallet, IconIn, IconOut, IconPie, IconClock, IconTool, IconScale, IconBriefcase, IconHandCoins, IconList } from '../components/Icons';
import { fmtDate, fmtDateTime, fmtMonth, modeLabel } from '../format';
import './w1dashboard.css';

const LEVEL = {
  good: { tone: 'green', label: 'Good' },
  info: { tone: '', label: 'Info' },
  warning: { tone: 'warn', label: 'Watch' },
  critical: { tone: 'danger', label: 'Urgent' },
};
const JOB_LABEL = {
  received: 'Received',
  diagnosing: 'Diagnosing',
  in_progress: 'In progress',
  waiting_approval: 'Waiting approval',
  completed: 'Ready to deliver',
};
const KIND_LABEL = { reminder: 'Reminder', salary: 'Salary', bill: 'Supplier bill', loan: 'Loan repayment', renewal: 'Renewal' };

/** Percent change pill: green when the good direction, red when the bad one */
function Change({ now, before, goodIfUp = true }) {
  if (!before) return <span className="w1-pill">No earlier figure</span>;
  const p = Math.round(((now - before) / before) * 100);
  const up = p >= 0;
  const good = goodIfUp ? up : !up;
  return <span className={`w1-pill ${good ? 'up' : 'down'}`}>{up ? '▲' : '▼'} {Math.abs(p)}% vs last period</span>;
}

export default function W1Dashboard() {
  const { money, notify, hidden } = useApp();
  const nav = useNavigate();
  const [period, setPeriod] = useState(() => initialPeriod('fy'));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('chart');

  useEffect(() => {
    if (!period.from || !period.to) return;
    setData(null);
    setError('');
    api(`/w1-dashboard${qs({ from: period.from, to: period.to })}`)
      .then(setData)
      .catch((e) => {
        setError(e.message);
        notify(e.message, 'error');
      });
  }, [period.from, period.to, notify]);

  const shown = (v) => (hidden ? '••••' : money(v));
  const k = data?.kpi;

  return (
    <>
      <TopBar
        title="WayOne Dashboard"
        sub="WayOne Technologies company accounts only"
        action={<button className="btn green" onClick={() => nav('/transactions/new?type=income')}><IconIn /> Income</button>}
      />

      <div className="card mb">
        <div className="card-b">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {!data ? (
        !error && <Loader />
      ) : (
        <>
          {/* ---------- headline numbers ---------- */}
          <div className="w1-hero">
            <div className="w1-cash">
              <div className="k">Net cash position (all time)</div>
              <div className="v">{shown(data.cash.balance)}</div>
              <div className="s">
                {data.cash.avg_monthly_expense > 0
                  ? `Spending about ${shown(data.cash.avg_monthly_expense)} a month`
                  : 'No spending recorded yet'}
              </div>
            </div>
            <Kpi tone="green" label="Money in" value={shown(k.income)} hint={<Change now={k.income} before={k.prev_income} />} icon={IconIn} />
            <Kpi label="Money out" value={shown(k.expense)} hint={<Change now={k.expense} before={k.prev_expense} goodIfUp={false} />} icon={IconOut} />
            <Kpi
              tone={k.net_profit < 0 ? 'dark' : 'green'}
              label="Net profit"
              value={shown(k.net_profit)}
              hint={k.margin === null ? 'No income yet' : `${k.margin}% margin · gross ${shown(k.gross_profit)}`}
              icon={IconPie}
            />
          </div>

          <div className="grid g2 g4-md section">
            <Kpi
              label="Total debit"
              value={shown(data.receivables.total)}
              hint={`Customers owe you · ${shown(data.receivables.overdue)} overdue`}
              icon={IconHandCoins}
            />
            <Kpi
              label="Total credit"
              value={shown(data.payables.total)}
              hint={`You owe suppliers · ${shown(data.payables.overdue)} overdue`}
              icon={IconScale}
            />
            <Kpi
              label="Data recovery pending"
              value={data.recovery.count}
              hint={`${data.recovery.ready} ready · ${shown(data.recovery.balance)} to collect`}
              icon={IconTool}
            />
            <Kpi
              label="Due in 30 days"
              value={shown(data.upcoming.total)}
              hint={`${shown(data.upcoming.next_7_days)} due in 7 days`}
              icon={IconClock}
            />
          </div>

          <div className="layout-2-1 section">
            <div className="stack">
              {/* ---------- profit analysis ---------- */}
              <div className="card">
                <div className="card-h">
                  <div>
                    <h3>Profit analysis</h3>
                    <div className="sub">{fmtMonth(data.period.from.slice(0, 7))} – {fmtMonth(data.period.to.slice(0, 7))}</div>
                  </div>
                  <div className="seg">
                    <button className={view === 'chart' ? 'on' : ''} onClick={() => setView('chart')}>Chart</button>
                    <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
                  </div>
                </div>
                <div className="card-b">
                  {hidden ? (
                    <Empty icon={IconPie} title="Amounts hidden">Turn off “Hide amounts” to see the chart.</Empty>
                  ) : view === 'chart' ? (
                    <ProfitChart data={data.monthly} money={money} />
                  ) : (
                    <div className="table-wrap">
                      <table className="table w1-table">
                        <thead>
                          <tr><th>Month</th><th className="r">Money in</th><th className="r">Money out</th><th className="r">Net</th></tr>
                        </thead>
                        <tbody>
                          {data.monthly.map((r) => (
                            <tr key={r.m}>
                              <td>{fmtMonth(r.m)}</td>
                              <td className="r">{money(r.income)}</td>
                              <td className="r">{money(r.expense)}</td>
                              <td className={`r ${r.net < 0 ? 'danger' : 'in'}`}>{money(r.net)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* ---------- data recovery works ---------- */}
              <div className="card">
                <div className="card-h">
                  <h3>Pending data recovery works</h3>
                  <span className="sub">{data.recovery.count} open · {shown(data.recovery.balance)} balance</span>
                </div>
                {data.recovery.items.length === 0 ? (
                  <Empty icon={IconCheck} title="Nothing pending">Every data recovery job is delivered or closed.</Empty>
                ) : (
                  <div className="table-wrap">
                    <table className="table w1-table">
                      <thead>
                        <tr><th>Job</th><th>Customer · device</th><th>Status</th><th className="r">Open</th><th>Paid</th><th className="r">Balance</th></tr>
                      </thead>
                      <tbody>
                        {data.recovery.items.map((j) => (
                          <tr key={j.id} className="click" onClick={() => nav(`/job-cards/${j.id}`)}>
                            <td><b>{j.number}</b></td>
                            <td className="wrap">{j.customer}<div className="xs muted">{j.device}</div></td>
                            <td><span className={`badge ${j.status === 'completed' ? 'green' : j.status === 'waiting_approval' ? 'warn' : ''}`}>{JOB_LABEL[j.status] || j.status}</span></td>
                            <td className={`r ${j.days_open > 7 ? 'danger' : ''}`}>{j.days_open} d</td>
                            <td>
                              <div className="row" style={{ gap: 8 }}>
                                <div className="w1-bar"><span style={{ width: `${j.estimate ? Math.min(100, (j.paid / j.estimate) * 100) : 0}%` }} /></div>
                                <span className="xs muted">{shown(j.paid)} / {shown(j.estimate)}</span>
                              </div>
                            </td>
                            <td className="r"><b>{shown(j.balance)}</b></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {data.recovery.count > data.recovery.items.length && (
                  <div className="card-f xs muted">Showing {data.recovery.items.length} of {data.recovery.count}. Open Job cards for the full list.</div>
                )}
              </div>
            </div>

            <div className="stack">
              {/* ---------- insights ---------- */}
              <div className="card">
                <div className="card-h"><h3>What needs attention</h3><span className="sub">Worked out from your books</span></div>
                <div className="card-b">
                  {data.insights.length === 0 ? (
                    <div className="muted small">Nothing unusual in this period.</div>
                  ) : (
                    data.insights.map((ins, i) => (
                      <div key={i} className="w1-insight">
                        <span className={`badge ${LEVEL[ins.level].tone}`} style={{ flexShrink: 0 }}>{LEVEL[ins.level].label}</span>
                        <div>
                          <div className="t">{ins.title}</div>
                          <div className="d">{ins.detail}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* ---------- upcoming expenses ---------- */}
              <div className="card">
                <div className="card-h">
                  <h3>Upcoming expenses</h3>
                  <span className="sub">Next 30 days + overdue</span>
                </div>
                <div className="card-b">
                  {data.upcoming.items.length === 0 ? (
                    <Empty icon={IconWallet} title="Nothing due">No reminders, salaries, bills or loan repayments due soon.</Empty>
                  ) : (
                    <div className="list">
                      {data.upcoming.items.map((u, i) => (
                        <div key={i} className="li">
                          <span className={`ico sm ${u.overdue ? 'black' : ''}`}><IconAlert /></span>
                          <div className="grow">
                            <div className="li-t ellipsis">{u.title}</div>
                            <div className="li-s">{KIND_LABEL[u.kind]} · {u.overdue ? <span className="danger">overdue, due {fmtDate(u.date, true)}</span> : `due ${fmtDate(u.date, true)}`}</div>
                          </div>
                          <b className={u.overdue ? 'danger' : ''}>{shown(u.amount)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* ---------- where the money goes ---------- */}
              <div className="card">
                <div className="card-h"><h3>Where the money goes</h3><span className="sub">Expenses this period</span></div>
                <div className="card-b">
                  {data.categories.expense.length ? (
                    hidden ? <div className="muted small">Amounts hidden</div> : <CategoryBars items={data.categories.expense} money={money} type="expense" limit={8} />
                  ) : (
                    <div className="muted small">No expenses in this period.</div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-h"><h3>Where the money comes from</h3><span className="sub">Income this period</span></div>
                <div className="card-b">
                  {data.categories.income.length ? (
                    hidden ? <div className="muted small">Amounts hidden</div> : <CategoryBars items={data.categories.income} money={money} type="income" limit={6} />
                  ) : (
                    <div className="muted small">No income in this period.</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid g2 section">
            {[
              ['Customers owe you', 'Total debit', data.receivables, IconIn],
              ['You owe suppliers', 'Total credit', data.payables, IconOut],
            ].map(([sub, title, side, Icon]) => (
              <div key={title} className="card">
                <div className="card-h">
                  <h3><Icon /> {title}</h3>
                  <span className="sub">{sub}</span>
                </div>
                <div className="card-b">
                  <div className="w1-kv" style={{ marginBottom: 12 }}>
                    <span className="k">Outstanding</span><span className="v">{shown(side.total)}</span>
                    <span className="k">Overdue</span><span className={`v ${side.overdue > 0 ? 'danger' : ''}`}>{shown(side.overdue)}</span>
                    <span className="k">Parties</span><span className="v">{side.count}</span>
                  </div>
                  {side.top.length === 0 ? (
                    <div className="muted small">Nothing outstanding.</div>
                  ) : (
                    <div className="list">
                      {side.top.map((g) => (
                        <div key={g.party} className="li">
                          <div className="grow">
                            <div className="li-t ellipsis">{g.party}</div>
                            <div className="li-s">{g.bills} open {g.bills === 1 ? 'bill' : 'bills'}{g.overdue > 0 ? <span className="danger"> · {shown(g.overdue)} overdue</span> : ''}</div>
                          </div>
                          <b>{shown(g.total)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid g2 section">
            <div className="card">
              <div className="card-h"><h3><IconBriefcase /> Company projects</h3><span className="sub">Projects ticked for company accounts</span></div>
              <div className="card-b">
                {data.projects.length === 0 ? (
                  <Empty icon={IconBriefcase} title="No company projects">
                    Tick “Include in WayOne Technologies company accounts” on a project to show it here.
                  </Empty>
                ) : (
                  <div className="list">
                    {data.projects.map((p) => (
                      <button key={p.id} className="li" style={{ textAlign: 'left' }} onClick={() => nav(`/projects/${p.id}`)}>
                        <div className="grow">
                          <div className="li-t ellipsis">{p.name}</div>
                          <div className="li-s">In {shown(p.income)} · Out {shown(p.expense)}</div>
                        </div>
                        <b className={p.income - p.expense < 0 ? 'danger' : 'in'}>{shown(p.income - p.expense)}</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-h">
                <h3><IconList /> Recent company entries</h3>
                <button className="link" onClick={() => nav('/transactions')}>All entries</button>
              </div>
              <div className="card-b">
                {data.recent.length === 0 ? (
                  <Empty icon={IconList} title="No entries yet">Income and expenses you record will show here.</Empty>
                ) : (
                  <div className="list">
                    {data.recent.map((t) => (
                      <div key={t.id} className="li">
                        <span className={`ico sm ${t.type === 'income' ? 'green' : ''}`}>{t.type === 'income' ? <IconIn /> : <IconOut />}</span>
                        <div className="grow">
                          <div className="li-t ellipsis">{t.description || t.category_name || 'Entry'}</div>
                          <div className="li-s">{fmtDate(t.date, true)} · {modeLabel(t.payment_mode)}{t.party_name ? ` · ${t.party_name}` : ''}</div>
                        </div>
                        <b className={t.type === 'income' ? 'in' : ''}>{t.type === 'income' ? '+' : '−'}{shown(t.amount)}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p className="xs muted center mt-l">
            Figures as of {fmtDate(data.as_of)} · company books only (general entries and projects ticked for company accounts) · generated {fmtDateTime(new Date().toISOString())}
          </p>
        </>
      )}
    </>
  );
}
