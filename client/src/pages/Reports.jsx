import { useEffect, useState } from 'react';
import { api, qs, download } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import PeriodPicker, { initialPeriod, periodLabel } from '../components/PeriodPicker';
import { CategoryBars } from '../components/Charts';
import DataTable from '../components/DataTable';
import { IconDownload, IconIn, IconOut, IconWallet, IconList, IconPrinter } from '../components/Icons';
import { fmtMonth, modeLabel, fmtDate } from '../format';

const VIEWS = [
  ['pl', 'Profit & Loss'],
  ['balancesheet', 'Balance Sheet'],
  ['trial', 'Trial balance'],
  ['category', 'By category'],
  ['project', 'By project'],
  ['month', 'By month'],
  ['party', 'By party'],
  ['mode', 'By payment mode'],
];

export default function Reports() {
  const { money, notify, settings } = useApp();
  const [period, setPeriod] = useState(() => initialPeriod('fy'));
  const [projectId, setProjectId] = useState('');
  const [projects, setProjects] = useState([]);
  const [view, setView] = useState('pl');
  const [scope, setScope] = useState('company');
  const [data, setData] = useState(null);
  const [tb, setTb] = useState(null);
  const [pl, setPl] = useState(null);
  const [bs, setBs] = useState(null);

  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
  }, []);

  const filters = { from: period.from, to: period.to, project_id: projectId, scope };
  const key = JSON.stringify(filters);

  useEffect(() => {
    setData(null);
    api(`/reports/summary${qs(filters)}`).then(setData).catch((e) => notify(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (view !== 'trial') return;
    setTb(null);
    api(`/reports/trial-balance${qs({ to: period.to && period.to < new Date().toISOString().slice(0, 10) ? period.to : '', scope: scope === 'separate' ? 'separate' : 'company' })}`)
      .then(setTb)
      .catch((e) => notify(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, period.to, scope]);

  useEffect(() => {
    if (view !== 'pl') return;
    setPl(null);
    api(`/reports/profit-loss${qs({ from: period.from, to: period.to })}`).then(setPl).catch((e) => notify(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, period.from, period.to]);

  useEffect(() => {
    if (view !== 'balancesheet') return;
    setBs(null);
    const asOf = period.to && period.to < new Date().toISOString().slice(0, 10) ? period.to : '';
    api(`/reports/balance-sheet${qs({ to: asOf })}`).then(setBs).catch((e) => notify(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, period.to]);

  const exportCsv = () => download(`/transactions/export.csv${qs(filters)}`, 'transactions.csv').catch((e) => notify(e.message, 'error'));
  const profit = data ? data.totals.income - data.totals.expense : 0;

  return (
    <>
      <TopBar
        title="Reports"
        sub={`Financial summary · ${periodLabel(period)}`}
        back
        backTo="/settings"
        action={
          <>
            {(view === 'pl' || view === 'balancesheet' || view === 'trial') && (
              <button className="btn ghost" onClick={() => window.print()}><IconPrinter /><span className="only-desktop">Print / PDF</span></button>
            )}
            <button className="btn ghost" onClick={exportCsv}><IconDownload /><span className="only-desktop">Export CSV</span></button>
          </>
        }
      />
      <div className="row wrap mb" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div className="grow" style={{ minWidth: 260 }}><PeriodPicker value={period} onChange={setPeriod} /></div>
        <div className="field" style={{ width: 200, maxWidth: '100%' }}>
          <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Books">
            <option value="company">Company books</option>
            <option value="separate">Separate projects</option>
            <option value="">All books</option>
          </select>
        </div>
        <div className="field" style={{ width: 240, maxWidth: '100%' }}>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
            <option value="">All projects</option>
            <option value="none">General (no project)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Income" value={<span className="in">{money(data.totals.income)}</span>} icon={IconIn} iconTone="green" />
            <Kpi label="Expenses" value={money(data.totals.expense)} icon={IconOut} />
            <Kpi tone={profit >= 0 ? 'green' : 'dark'} label={profit >= 0 ? 'Profit' : 'Loss'} value={money(profit)} icon={IconWallet} />
            <Kpi label="Entries" value={data.totals.count} hint={periodLabel(period)} icon={IconList} />
          </div>

          <div className="card section">
            <div className="card-h">
              <div className="seg">
                {VIEWS.map(([id, l]) => (
                  <button key={id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>{l}</button>
                ))}
              </div>
            </div>
            {view === 'pl' && <ProfitLoss pl={pl} money={money} period={periodLabel(period)} company={settings.company_name} />}
            {view === 'balancesheet' && <BalanceSheet bs={bs} money={money} company={settings.company_name} />}
            {view === 'trial' && <TrialBalance tb={tb} money={money} scope={scope} />}
            {view === 'category' && (
              <div className="layout-1-1 card-b">
                <div>
                  <div className="kv-title mb-s">Income by category</div>
                  {data.byCategory.some((r) => r.type === 'income') ? <CategoryBars items={data.byCategory.filter((r) => r.type === 'income')} money={money} type="income" /> : <Empty>No income</Empty>}
                </div>
                <div>
                  <div className="kv-title mb-s">Expenses by category</div>
                  {data.byCategory.some((r) => r.type === 'expense') ? <CategoryBars items={data.byCategory.filter((r) => r.type === 'expense')} money={money} /> : <Empty>No expenses</Empty>}
                </div>
              </div>
            )}
            {view === 'project' && <FlowTable rows={data.byProject} money={money} head="Project" />}
            {view === 'month' && <FlowTable rows={data.byMonth.map((r) => ({ ...r, name: fmtMonth(r.name) }))} money={money} head="Month" />}
            {view === 'party' && <FlowTable rows={data.byParty} money={money} head="Party (top 25)" />}
            {view === 'mode' && <FlowTable rows={data.byMode.map((r) => ({ ...r, name: modeLabel(r.name) }))} money={money} head="Payment mode" />}
          </div>
        </>
      )}
    </>
  );
}

function FlowTable({ rows, money, head }) {
  if (!rows.length) return <Empty>No data for this period</Empty>;
  const t = rows.reduce((a, r) => ({ income: a.income + r.income, expense: a.expense + r.expense, count: a.count + r.count }), { income: 0, expense: 0, count: 0 });
  const withId = rows.map((r, i) => ({ ...r, id: `${r.name}-${i}` }));
  return (
    <DataTable
      exportName={`Report by ${head.replace(/\s*\(.*\)$/, '').toLowerCase()}`}
      rows={withId}
      columns={[
        { key: 'name', label: head, render: (r) => <span className="t-main">{r.name}</span> },
        { key: 'count', label: 'Entries', align: 'r', render: (r) => r.count },
        { key: 'income', label: 'Income', align: 'r', render: (r) => <span className="in">{money(r.income)}</span> },
        { key: 'expense', label: 'Expense', align: 'r', render: (r) => money(r.expense) },
        { key: 'net', label: 'Net', align: 'r', render: (r) => <b className={r.income - r.expense >= 0 ? 'in' : 'danger'}>{money(r.income - r.expense)}</b> },
      ]}
      footer={
        <tr>
          <td>Total</td>
          <td className="r">{t.count}</td>
          <td className="r in">{money(t.income)}</td>
          <td className="r">{money(t.expense)}</td>
          <td className={`r ${t.income - t.expense >= 0 ? 'in' : 'danger'}`}>{money(t.income - t.expense)}</td>
        </tr>
      }
    />
  );
}

function TrialBalance({ tb, money, scope }) {
  if (!tb) return <Loader />;
  const groups = ['Cash & bank', 'Loans & advances', 'Income', 'Expenses'];
  const balanced = Math.abs(tb.totals.debit - tb.totals.credit) < 0.01;
  return (
    <>
      <div className="row between wrap" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', gap: 8 }}>
        <span className="small text-2">
          {scope === 'separate' ? 'Separate-project books' : 'WayOne Technologies company books'} · as of <b>{tb.as_of}</b> (cumulative)
        </span>
        <span className={`badge ${balanced ? 'green' : 'danger'}`}>{balanced ? 'Balanced' : 'Not balanced'}</span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Account</th><th className="r">Debit</th><th className="r">Credit</th></tr>
          </thead>
          {groups.map((g) => {
            const rows = tb.rows.filter((r) => r.group === g);
            if (!rows.length) return null;
            return (
              <tbody key={g}>
                <tr><td colSpan={3} className="xs bold muted" style={{ background: 'var(--surface-2)', textTransform: 'uppercase', letterSpacing: '0.06em', padding: '8px 16px' }}>{g}</td></tr>
                {rows.map((r) => (
                  <tr key={g + r.name}>
                    <td style={{ paddingLeft: 28 }}>{r.name}</td>
                    <td className="r">{r.debit ? money(r.debit) : ''}</td>
                    <td className="r">{r.credit ? money(r.credit) : ''}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          <tfoot>
            <tr><td>Total</td><td className="r">{money(tb.totals.debit)}</td><td className="r">{money(tb.totals.credit)}</td></tr>
          </tfoot>
        </table>
      </div>
      <div className="card-f small text-2">
        Net {tb.profit >= 0 ? 'profit' : 'loss'} to date: <b className={tb.profit >= 0 ? 'in' : 'danger'}>{money(tb.profit)}</b>. Cash & bank accounts are split by payment mode.
        Loan accounts show principal less repayments; interest paid or received appears inside them.
      </div>
    </>
  );
}

/* ------------------------- Profit & Loss ------------------------- */
function ProfitLoss({ pl, money, period, company }) {
  if (!pl) return <Loader />;
  const Section = ({ title, rows, total, cls }) => (
    <>
      <tr><td colSpan={2} className="xs bold muted" style={{ background: 'var(--surface-2)', textTransform: 'uppercase', letterSpacing: '0.05em', padding: '8px 16px' }}>{title}</td></tr>
      {rows.length === 0 && <tr><td style={{ paddingLeft: 28 }} className="muted">None</td><td /></tr>}
      {rows.map((r) => (
        <tr key={title + r.name}><td style={{ paddingLeft: 28 }}>{r.name}</td><td className={`r ${cls || ''}`}>{money(r.total)}</td></tr>
      ))}
      <tr><td className="bold" style={{ paddingLeft: 16 }}>{title} total</td><td className={`r bold ${cls || ''}`}>{money(total)}</td></tr>
    </>
  );
  return (
    <div className="report-print">
      <div className="report-head">
        <h2>{company}</h2>
        <div className="muted">Profit &amp; Loss Statement · {period}</div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <tbody>
            <Section title="Revenue" rows={pl.income} total={pl.revenue} cls="in" />
            <Section title="Direct expenses (cost of sales)" rows={pl.direct} total={pl.direct_total} />
            <tr className="pl-sub"><td className="bold">Gross profit</td><td className={`r bold ${pl.gross_profit >= 0 ? 'in' : 'danger'}`}>{money(pl.gross_profit)}</td></tr>
            <Section title="Indirect expenses (overheads)" rows={pl.indirect} total={pl.indirect_total} />
          </tbody>
          <tfoot>
            <tr><td className="bold" style={{ fontSize: 15 }}>{pl.net_profit >= 0 ? 'Net profit' : 'Net loss'}</td><td className={`r bold ${pl.net_profit >= 0 ? 'in' : 'danger'}`} style={{ fontSize: 15 }}>{money(pl.net_profit)}</td></tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/* ------------------------- Balance Sheet ------------------------- */
function BalanceSheet({ bs, money, company }) {
  if (!bs) return <Loader />;
  const Side = ({ title, groups, total }) => (
    <div className="card" style={{ boxShadow: 'none' }}>
      <div className="card-h"><h3>{title}</h3><span className="bold">{money(total)}</span></div>
      <div className="table-wrap">
        <table className="table">
          <tbody>
            {groups.map((g) => (
              <>
                {g.label && <tr key={g.label}><td colSpan={2} className="xs bold muted" style={{ background: 'var(--surface-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{g.label}</td></tr>}
                {g.rows.length === 0 && <tr><td className="muted" style={{ paddingLeft: 24 }}>None</td><td /></tr>}
                {g.rows.map((r, i) => (
                  <tr key={(g.label || '') + r.name + i}><td style={{ paddingLeft: 24 }}>{r.name}</td><td className="r">{money(r.amount)}</td></tr>
                ))}
                {g.subtotal != null && <tr><td className="bold" style={{ paddingLeft: 12 }}>{g.subLabel}</td><td className="r bold">{money(g.subtotal)}</td></tr>}
              </>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const assetGroups = [
    { label: 'Fixed assets', rows: bs.assets.fixed, subtotal: bs.assets.fixed_total, subLabel: 'Total fixed assets' },
    { label: 'Current assets', rows: bs.assets.current, subtotal: bs.assets.current_total, subLabel: 'Total current assets' },
  ];
  const liabEquityGroups = [
    { label: 'Liabilities', rows: bs.liabilities.items, subtotal: bs.liabilities.total, subLabel: 'Total liabilities' },
    {
      label: "Owner's equity",
      rows: [
        { name: "Owner's capital", amount: bs.equity.owner_capital },
        { name: 'Retained earnings (accumulated profit)', amount: bs.equity.retained_earnings },
        ...(Math.abs(bs.equity.shareholder_distributions || 0) > 0.004 ? [{ name: 'Shareholder payouts (distributions)', amount: bs.equity.shareholder_distributions }] : []),
        ...(Math.abs(bs.equity.opening_equity) > 0.004 ? [{ name: 'Opening balance equity', amount: bs.equity.opening_equity }] : []),
      ],
      subtotal: bs.equity.total,
      subLabel: 'Total equity',
    },
  ];

  return (
    <div className="report-print">
      <div className="report-head">
        <h2>{company}</h2>
        <div className="muted">Balance Sheet · as of {fmtDate(bs.as_of)}</div>
      </div>
      <div className="layout-1-1" style={{ padding: 16 }}>
        <Side title="Assets" groups={assetGroups} total={bs.assets.total} />
        <Side title="Liabilities & Equity" groups={liabEquityGroups} total={bs.liabilities.total + bs.equity.total} />
      </div>
      <div className="card-f row between">
        <span className={`badge ${bs.balances ? 'green' : 'danger'}`}>{bs.balances ? 'Balanced' : 'Not balanced'}</span>
        <span className="xs muted">“Opening balance equity” is the balancing figure for everything not yet entered. Enter the balances on the books start date under Accounts › Opening balances; it changes as you do.</span>
      </div>
    </div>
  );
}
