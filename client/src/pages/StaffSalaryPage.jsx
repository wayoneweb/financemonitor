import { useCallback, useEffect, useState } from 'react';
import AccountSelect from '../components/AccountSelect';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader } from '../components/TopBar';
import { Initials } from '../components/CategoryIcon';
import { IconPrinter, IconTrash, IconChevron } from '../components/Icons';
import { attStatus, fmtDate, fmtMonth, LEAVE_TYPES } from '../format';
import './staffSalary.css';

const STATUSES = ['present', 'half_day', 'absent', 'leave', 'holiday', 'week_off'];
const STEPS = [
  { id: 'leave', label: 'Leave', hint: 'Approve or reject' },
  { id: 'attendance', label: 'Attendance', hint: 'Mark each day' },
  { id: 'verify', label: 'Verify pay', hint: 'Check the figures' },
  { id: 'record', label: 'Record', hint: 'Save and print' },
];
const SHORT = { present: 'P', half_day: '½', absent: 'A', leave: 'L', holiday: 'H', week_off: 'W' };
const THIS_MONTH = () => new Date().toISOString().slice(0, 7);
const TODAY = () => new Date().toISOString().slice(0, 10);
const shiftMonth = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const leaveLabel = (id) => LEAVE_TYPES.find((t) => t.id === id)?.label || id;

/** Full-page salary workflow: leave → attendance → verify → record, with the pay summary always visible */
export default function StaffSalaryPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { money, notify, can, isAdmin } = useApp();
  const canStaff = can('staff');
  const month = /^\d{4}-\d{2}$/.test(sp.get('month') || '') ? sp.get('month') : THIS_MONTH();
  const goMonth = (m) => setSp({ month: m }, { replace: true });

  const [step, setStep] = useState('leave');
  const [inp, setInp] = useState({ paid_leave: '0', bonus: '', other_deductions: '' });
  const [sh, setSh] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [pay, setPay] = useState({ date: TODAY(), payment_mode: 'bank', bank_account_id: '', note: '', verified: false });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const q = new URLSearchParams({ month, paid_leave: inp.paid_leave || '0', bonus: inp.bonus || '0', other_deductions: inp.other_deductions || '0' });
    return api(`/payroll/staff/${id}/sheet?${q}`)
      .then((d) => {
        setSh(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [id, month, inp]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn, msg) => {
    try {
      await fn();
      if (msg) notify(msg);
      await load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (error && !sh) return <><TopBar title="Salary" back backTo={`/staff/${id}`} /><div className="error">{error}</div></>;
  if (!sh) return <><TopBar title="Salary" back backTo={`/staff/${id}`} /><Loader /></>;

  const c = sh.counts;
  const recorded = !!sh.payment;
  const today = TODAY();
  const pendingLeave = sh.leaves.filter((l) => l.status === 'pending').length;
  const stepState = {
    leave: pendingLeave ? 'warn' : 'ok',
    attendance: c.unmarked_past ? 'warn' : 'ok',
    verify: c.unmarked_past || sh.net < 0 ? 'warn' : 'ok',
    record: recorded ? 'ok' : '',
  };
  const idx = STEPS.findIndex((s) => s.id === step);
  const next = STEPS[idx + 1];
  const prev = STEPS[idx - 1];

  const commit = (k, v) => {
    if ((inp[k] ?? '') !== v) setInp({ ...inp, [k]: v });
  };

  const setDay = (day, value) =>
    act(async () => {
      if (value === '__clear__') await api(`/attendance/${day.id}`, { method: 'DELETE' });
      else await api('/attendance', { method: 'POST', body: { staff_id: Number(id), date: day.date, status: value } });
    });

  const decide = (lv, status) =>
    act(() => api(`/leave-requests/${lv.id}/decide`, { method: 'POST', body: { status } }), status === 'approved' ? 'Leave approved and marked on attendance' : 'Leave rejected');

  const record = async () => {
    setBusy(true);
    await act(
      () => api(`/payroll/staff/${id}/record`, { method: 'POST', body: { month, paid_leave: inp.paid_leave || 0, bonus: inp.bonus || 0, other_deductions: inp.other_deductions || 0, date: pay.date, payment_mode: pay.payment_mode, bank_account_id: pay.bank_account_id, note: pay.note, verified: pay.verified } }),
      'Salary recorded'
    );
    setBusy(false);
  };

  const removeRecord = () => {
    if (!window.confirm('Delete this salary record? Its expense entry is removed too.')) return;
    act(() => api(`/payroll/${sh.payment.id}`, { method: 'DELETE' }), 'Salary record deleted');
  };

  const slip = () => window.open(`/print/salary-slip?${new URLSearchParams({ staff_id: id, month })}`, '_blank');

  // calendar: Monday-first grid
  const firstDow = new Date(`${month}-01T00:00:00`).getDay();
  const lead = (firstDow + 6) % 7;
  const cellClass = (d) => (d.status ? d.status : d.date > today ? 'future' : 'unmarked');
  const picked = sh.days.find((d) => d.date === selected);

  return (
    <>
      <TopBar title="Salary" crumbs={[['Staff', '/staff'], [sh.staff.name, `/staff/${id}`], ['Salary']]} back backTo={`/staff/${id}`} />

      <div className="card">
        <div className="sal-head">
          <div className="sal-who">
            <Initials name={sh.staff.name} />
            <div style={{ minWidth: 0 }}>
              <div className="t-main">{sh.staff.name}</div>
              <div className="xs muted">
                {sh.staff.designation || (sh.staff.staff_type === 'project' ? 'Project staff' : 'Company staff')}
                {sh.staff.project_name ? ` · ${sh.staff.project_name}` : ''}
                {' · '}
                {sh.basis === 'monthly' ? `${money(sh.staff.monthly_salary)} a month` : `${money(sh.staff.daily_wage)} a day`}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="sal-month">
              <button className="btn ghost sm" onClick={() => goMonth(shiftMonth(month, -1))} aria-label="Previous month"><IconChevron width={16} height={16} style={{ transform: 'rotate(180deg)' }} /></button>
              <div className="lbl">{fmtMonth(month)}</div>
              <button className="btn ghost sm" onClick={() => goMonth(shiftMonth(month, 1))} aria-label="Next month" disabled={month >= THIS_MONTH()}><IconChevron width={16} height={16} /></button>
            </div>
            {recorded ? <span className="sal-pill done">Recorded</span> : <span className={`sal-pill ${stepState.verify === 'warn' ? 'warn' : 'ok'}`}>{stepState.verify === 'warn' ? 'Needs attention' : 'Ready to record'}</span>}
          </div>
        </div>
      </div>

      <div className="sal-layout">
        <div style={{ minWidth: 0 }}>
          <div className="card sal-steps-wrap" style={{ marginBottom: 12 }}>
            <div className="sal-steps">
              {STEPS.map((s, i) => (
                <button key={s.id} className={`sal-step ${step === s.id ? 'on' : ''} ${stepState[s.id]}`} onClick={() => setStep(s.id)}>
                  <span className="n">{stepState[s.id] === 'ok' && step !== s.id ? '✓' : i + 1}</span>
                  <span className="s"><b>{s.label}</b><span>{s.hint}</span></span>
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            {/* 1 · leave */}
            {step === 'leave' && (
              <div className="sal-panel">
                <h2>Leave this month</h2>
                <p className="lead">Approving a leave request marks those days as leave on the attendance calendar. Leave beyond the paid allowance is deducted.</p>
                {sh.leaves.length === 0 && <div className="sal-empty">No leave requests for {fmtMonth(month)}.</div>}
                {sh.leaves.map((lv) => (
                  <div key={lv.id} className="sal-leave">
                    <div style={{ minWidth: 0 }}>
                      <div className="t">{leaveLabel(lv.type)} leave · {lv.days} day{lv.days === 1 ? '' : 's'}</div>
                      <div className="m">{fmtDate(lv.from_date, true)} to {fmtDate(lv.to_date, true)} · {lv.status}{lv.reason ? ` · “${lv.reason}”` : ''}</div>
                    </div>
                    {lv.status === 'pending' && canStaff && (
                      <div className="row" style={{ gap: 8 }}>
                        <button className="btn sm green" onClick={() => decide(lv, 'approved')}>Approve</button>
                        <button className="btn sm ghost" onClick={() => decide(lv, 'rejected')}>Reject</button>
                      </div>
                    )}
                  </div>
                ))}
                <div className="sal-field-row" style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                  <div>
                    <div className="t-main">Paid leave allowed this month</div>
                    <div className="xs muted">Days of leave that are still paid. Current leave taken: {c.leave}.</div>
                  </div>
                  <div className="sal-stepper">
                    <button onClick={() => setInp({ ...inp, paid_leave: String(Math.max(0, Number(inp.paid_leave || 0) - 1)) })} aria-label="Fewer paid days">−</button>
                    <input type="number" min="0" value={inp.paid_leave} onChange={(e) => setInp({ ...inp, paid_leave: e.target.value })} onBlur={(e) => commit('paid_leave', e.target.value)} aria-label="Paid leave days" />
                    <button onClick={() => setInp({ ...inp, paid_leave: String(Number(inp.paid_leave || 0) + 1) })} aria-label="More paid days">+</button>
                  </div>
                </div>
              </div>
            )}

            {/* 2 · attendance calendar */}
            {step === 'attendance' && (
              <div className="sal-panel">
                <h2>Attendance</h2>
                <p className="lead">Tap a day, then choose its status. Past days must all be marked before the salary can be recorded.</p>
                <div className="sal-legend">
                  <span><i style={{ background: 'var(--green-soft)' }} />Present {c.present}</span>
                  <span><i style={{ background: '#fff7e6' }} />Half day {c.half_day}</span>
                  <span><i style={{ background: 'var(--danger-soft)' }} />Absent {c.absent}</span>
                  <span><i style={{ background: '#eef2ff' }} />Leave {c.leave}</span>
                  <span><i style={{ background: 'var(--surface-2)' }} />Holiday / week off {c.holiday + c.week_off}</span>
                  <span><i style={{ border: '1px dashed var(--border-strong)' }} />Not marked {c.unmarked_past}</span>
                </div>
                <div className="sal-cal">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <div key={w} className="wd">{w}</div>)}
                  {Array.from({ length: lead }).map((_, i) => <div key={`b${i}`} className="blank" />)}
                  {sh.days.map((d) => (
                    <button key={d.date} className={`sal-day ${cellClass(d)} ${selected === d.date ? 'sel' : ''}`} onClick={() => setSelected(d.date)} disabled={!canStaff && !isAdmin}>
                      <span className="dn">{Number(d.date.slice(8))}</span>
                      <span className="ds ds-long">{d.status ? attStatus(d.status).label : d.date > today ? '' : 'Not marked'}</span>
                      <span className="ds ds-short">{d.status ? SHORT[d.status] : d.date > today ? '' : '–'}</span>
                    </button>
                  ))}
                </div>
                {picked && canStaff && (
                  <div className="sal-pick">
                    <div className="t">{fmtDate(picked.date)} · mark as</div>
                    <div className="sal-chips">
                      {STATUSES.map((s) => (
                        <button key={s} className={`sal-chip ${picked.status === s ? 'on' : ''}`} onClick={() => setDay(picked, s)}>{attStatus(s).label}</button>
                      ))}
                      {isAdmin && picked.id && <button className="sal-chip" onClick={() => setDay(picked, '__clear__')}>Clear</button>}
                    </div>
                  </div>
                )}
                {!picked && <div className="sal-empty">Select a day to mark it.</div>}
              </div>
            )}

            {/* 3 · verify */}
            {step === 'verify' && (
              <div className="sal-panel">
                <h2>Verify the pay</h2>
                <p className="lead">Check the attendance and leave first. These figures are worked out on the server from the calendar.</p>
                {sh.warnings.length > 0 && (
                  <div className="sal-warn">{sh.warnings.map((w) => <div key={w}>{w}</div>)}</div>
                )}
                <div className="sal-cols">
                  <div>
                    <h4>Earnings</h4>
                    <div className="sal-receipt">
                      <div className="sal-line"><span className="lab">Basic pay<small>{sh.basis === 'monthly' ? `${money(sh.staff.monthly_salary)} a month` : `${sh.payable_days} payable days × ${money(sh.per_day)}`}</small></span><span className="dots" /><span className="amt">{money(sh.gross)}</span></div>
                      <div className="sal-line"><span className="lab">Bonus</span><span className="dots" /><span className="amt"><input type="number" min="0" className="input" style={{ width: 120, height: 34, minHeight: 34, textAlign: 'right' }} value={inp.bonus} onChange={(e) => setInp({ ...inp, bonus: e.target.value })} onBlur={(e) => commit('bonus', e.target.value)} aria-label="Bonus" /></span></div>
                    </div>
                  </div>
                  <div>
                    <h4>Deductions</h4>
                    <div className="sal-receipt">
                      <div className="sal-line"><span className="lab">Unpaid days<small>{sh.unpaid_days} day{sh.unpaid_days === 1 ? '' : 's'} at {money(sh.per_day)} each</small></span><span className="dots" /><span className="amt">− {money(sh.auto_deductions)}</span></div>
                      <div className="sal-line"><span className="lab">Other deductions</span><span className="dots" /><span className="amt"><input type="number" min="0" className="input" style={{ width: 120, height: 34, minHeight: 34, textAlign: 'right' }} value={inp.other_deductions} onChange={(e) => setInp({ ...inp, other_deductions: e.target.value })} onBlur={(e) => commit('other_deductions', e.target.value)} aria-label="Other deductions" /></span></div>
                    </div>
                  </div>
                </div>
                <div className="card" style={{ marginTop: 16, boxShadow: 'none' }}>
                  <div className="card-b">
                    <div className="sal-line total"><span className="lab"><b>Net pay</b><small>Basic + bonus − deductions</small></span><span className="dots" /><span className="amt">{money(sh.net)}</span></div>
                  </div>
                </div>
              </div>
            )}

            {/* 4 · record */}
            {step === 'record' && (
              <div className="sal-panel">
                {recorded ? (
                  <>
                    <h2>Salary recorded</h2>
                    <p className="lead">Paid on {fmtDate(sh.payment.date)} by {sh.payment.payment_mode}. The expense is {sh.staff.project_name ? `on the project “${sh.staff.project_name}”` : 'in the company books'}.</p>
                    <div className="sal-line total" style={{ borderTop: '1px dashed var(--border)' }}><span className="lab"><b>Net paid</b></span><span className="dots" /><span className="amt">{money(sh.payment.net)}</span></div>
                    <div className="row mt" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn" onClick={slip}><IconPrinter /> Salary slip</button>
                      {isAdmin && <button className="btn ghost danger" onClick={removeRecord}><IconTrash /> Delete record</button>}
                    </div>
                  </>
                ) : (
                  <>
                    <h2>Record the salary</h2>
                    <p className="lead">Saving adds the salary as an expense{sh.staff.project_name ? ` on “${sh.staff.project_name}”` : ' in the company books'}. You can print the slip afterwards.</p>
                    {!can('payroll') && <div className="sal-warn">You can view the figures but not record salary.</div>}
                    {c.unmarked_past > 0 && <div className="sal-warn">Mark the {c.unmarked_past} remaining past day{c.unmarked_past === 1 ? '' : 's'} first.</div>}
                    <div className="grid g2" style={{ gap: 12 }}>
                      <div className="field"><label>Paid on</label><input type="date" className="input" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
                      <div className="field"><label>Payment mode</label>
                        <select className="input" value={pay.payment_mode} onChange={(e) => setPay({ ...pay, payment_mode: e.target.value })}>
                          {['bank', 'cash', 'upi', 'cheque', 'card', 'other'].map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <AccountSelect mode={pay.payment_mode} value={pay.bank_account_id} projectId={sh.staff.project_id || null} onChange={(id) => setPay({ ...pay, bank_account_id: id })} label="Paid from account" />
                      <div className="field" style={{ gridColumn: '1 / -1' }}><label>Note (optional)</label><input className="input" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
                    </div>
                    <label className="row mt" style={{ gap: 10, alignItems: 'flex-start' }}>
                      <input type="checkbox" checked={pay.verified} onChange={(e) => setPay({ ...pay, verified: e.target.checked })} style={{ marginTop: 3 }} />
                      <span className="small">I have checked the attendance and leave for {fmtMonth(month)}.</span>
                    </label>
                    <div className="row mt" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn green lg" disabled={busy || !pay.verified || !can('payroll') || c.unmarked_past > 0 || sh.net < 0} onClick={record}>{busy ? 'Recording…' : `Record ${money(sh.net)}`}</button>
                      <button className="btn ghost" onClick={slip}><IconPrinter /> Preview slip</button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="sal-panel" style={{ paddingTop: 0 }}>
              <div className="sal-nav">
                {prev ? <button className="btn ghost" onClick={() => setStep(prev.id)}>← {prev.label}</button> : <span />}
                {next && <button className="btn" onClick={() => setStep(next.id)}>{next.label} →</button>}
              </div>
            </div>
          </div>
        </div>

        <aside className="card sal-aside">
          <div className="card-b">
            <div className="xs muted">{sh.payment ? 'Net paid' : 'Net pay so far'}</div>
            <div className="sal-net">{money(sh.net)}</div>
            <div className="xs muted mt-s">{sh.payable_days} payable of {sh.days_in_month} days</div>
            <div className="mt">
              <div className="kv-row"><span className="k">Basic pay</span><span className="v">{money(sh.gross)}</span></div>
              <div className="kv-row"><span className="k">Unpaid days</span><span className="v">− {money(sh.auto_deductions)}</span></div>
              <div className="kv-row"><span className="k">Bonus</span><span className="v">{money(sh.bonus)}</span></div>
              <div className="kv-row"><span className="k">Other deductions</span><span className="v">− {money(sh.other_deductions)}</span></div>
            </div>
            <div className="mt-s">
              <div className="kv-row"><span className="k">Present / half</span><span className="v">{c.present} / {c.half_day}</span></div>
              <div className="kv-row"><span className="k">Absent / leave</span><span className="v">{c.absent} / {c.leave}</span></div>
              <div className="kv-row"><span className="k">Not marked</span><span className="v">{c.unmarked_past}</span></div>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
