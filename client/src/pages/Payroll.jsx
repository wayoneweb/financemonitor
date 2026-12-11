import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconWallet, IconCheck, IconUsers, IconBack, IconChevron, IconAlert } from '../components/Icons';
import { fmtMonth, thisMonth } from '../format';

/** Short "2 present · ½ 1 · leave 3" line used in the table and on phones */
const attendanceLine = (r) =>
  [`${r.present} present`, r.half_day ? `${r.half_day} half` : '', r.leave ? `${r.leave} leave` : '', r.absent ? `${r.absent} absent` : '']
    .filter(Boolean)
    .join(' · ');

export default function Payroll() {
  const { money, notify, isAdmin } = useApp();
  const nav = useNavigate();
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState(null);

  const load = useCallback(
    () => api(`/payroll/overview${qs({ month })}`).then(setData).catch((e) => notify(e.message, 'error')),
    [month, notify]
  );
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const shiftMonth = (n) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const openSalary = (r) => nav(`/staff/${r.staff_id}/salary?month=${month}`);

  const undoPay = async (r) => {
    if (!window.confirm(`Undo the salary paid to ${r.name} for this month? The expense entry will be removed too.`)) return;
    try {
      await api(`/payroll/${r.payment.id}`, { method: 'DELETE' });
      notify('Salary payment undone');
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const s = data?.summary;
  const todo = s
    ? [
        s.need_rate > 0 && { n: s.need_rate, text: 'no salary or daily wage set', to: '/staff', action: 'Open staff' },
        s.need_attendance > 0 && { n: s.need_attendance, text: 'with past days not marked', to: '/attendance', action: 'Mark attendance' },
        s.need_leave_review > 0 && { n: s.need_leave_review, text: 'with leave requests waiting for approval', to: '/leave-requests', action: 'Review leave' },
      ].filter(Boolean)
    : [];

  return (
    <>
      <TopBar title="Salary / payroll" sub="Pay staff from attendance and approved leave" />
      <div className="card mb">
        <div className="card-b row between wrap" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <button className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Previous month"><IconBack /></button>
            <input className="input" type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} style={{ width: 180 }} />
            <button className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Next month" disabled={month >= thisMonth()}><IconChevron /></button>
          </div>
          <span className="small muted">{fmtMonth(month + '')}{data ? ` · ${data.days_in_month} days` : ''}</span>
        </div>
      </div>

      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Staff" value={s.staff} hint="Active staff" icon={IconUsers} />
            <Kpi tone="green" label="Paid" value={s.paid} hint={money(s.paid_amount)} icon={IconCheck} />
            <Kpi tone="dark" label="Pending" value={s.pending} hint={s.pending ? 'Ready to review' : 'All paid'} icon={IconWallet} />
            <Kpi label="Net pay so far" value={money(s.pending_amount)} hint="Unpaid staff, attendance so far" icon={IconWallet} />
          </div>

          {todo.length > 0 && (
            <div className="card section">
              <div className="card-b">
                <div className="row" style={{ gap: 8, marginBottom: 8 }}><span className="ico sm"><IconAlert /></span><b>Before you pay</b></div>
                <div className="list">
                  {todo.map((t) => (
                    <div key={t.to} className="li">
                      <div className="grow small"><b>{t.n}</b> staff {t.text}</div>
                      <button className="btn ghost sm" onClick={() => nav(t.to)}>{t.action}</button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="card section">
            <div className="card-h"><h3>{fmtMonth(month + '')}</h3></div>
            <DataTable exportName="Salary payroll"
              rows={data.items}
              rowKey="staff_id"
              empty={<Empty icon={IconUsers} title="No staff">Add staff to run payroll.</Empty>}
              columns={[
                {
                  key: 'name', label: 'Staff',
                  render: (r) => (
                    <div className="cell">
                      <Initials name={r.name} size="sm" />
                      <div>
                        <div className="t-main">{r.name}</div>
                        <div className="t-sub">{r.project_name || (r.staff_type === 'company' ? 'Company' : 'Project')}</div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'rate', label: 'Salary / wage', align: 'r', className: 'nowrap',
                  render: (r) => (r.monthly_salary ? `${money(r.monthly_salary)}/mo` : r.daily_wage ? `${money(r.daily_wage)}/day` : <span className="badge warn">Not set</span>),
                },
                { key: 'att', label: 'Attendance', render: (r) => <span className="small">{attendanceLine(r) || 'Nothing marked'}</span> },
                { key: 'leave', label: 'Leave', align: 'r', render: (r) => (r.leave ? `${r.leave} days` : <span className="muted">0</span>) },
                {
                  key: 'nm', label: 'Not marked', align: 'r',
                  render: (r) => (r.not_marked ? <span className="badge danger">{r.not_marked} days</span> : <span className="muted">0</span>),
                },
                { key: 'pay', label: 'Payable', align: 'r', className: 'nowrap', render: (r) => <span className="small">{r.payable_days} of {data.days_in_month}</span> },
                {
                  key: 'amt', label: 'Net pay', align: 'r', className: 'nowrap',
                  render: (r) => (r.payment ? <b className="in">{money(r.payment.net)}</b> : <span>{money(r.net)}</span>),
                },
                {
                  key: 'act', label: '', align: 'r',
                  render: (r) =>
                    r.payment ? (
                      <span className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                        <span className="badge green">Paid</span>
                        {isAdmin && <button className="btn ghost sm" onClick={() => undoPay(r)}>Undo</button>}
                      </span>
                    ) : !r.has_rate ? (
                      <button className="btn ghost sm" onClick={() => nav(`/staff/${r.staff_id}`)}>Set salary</button>
                    ) : (
                      <button className="btn green sm" onClick={() => openSalary(r)}>Review &amp; pay</button>
                    ),
                },
              ]}
              mobile={(r) => (
                <>
                  <Initials name={r.name} />
                  <div className="grow">
                    <div className="li-t">{r.name}</div>
                    <div className="li-s">
                      {r.has_rate ? attendanceLine(r) || 'Nothing marked' : 'No salary set'}
                      {r.not_marked ? ` · ${r.not_marked} not marked` : ''}
                    </div>
                  </div>
                  {r.payment ? (
                    <span className="badge green">{money.compact(r.payment.net)}</span>
                  ) : !r.has_rate ? (
                    <button className="btn ghost sm" onClick={(e) => (e.stopPropagation(), nav(`/staff/${r.staff_id}`))}>Set salary</button>
                  ) : (
                    <button className="btn green sm" onClick={(e) => (e.stopPropagation(), openSalary(r))}>{money.compact(r.net)} · Pay</button>
                  )}
                </>
              )}
            />
          </div>
          <p className="xs muted center mt">
            Net pay is worked out from attendance and approved leave. Upcoming days are not deducted yet. Open a person to set paid leave, bonus or deductions, then record the salary.
          </p>
        </>
      )}
    </>
  );
}
