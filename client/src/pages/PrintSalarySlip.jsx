import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import { Loader } from '../components/TopBar';
import { IconPrinter, IconX } from '../components/Icons';
import { CompanyHead } from '../components/Documents';
import { fmtDate, fmtMonth, amountInWords } from '../format';

/** Salary slip on the WayOne letterhead: /print/salary-slip?staff_id=…&month=YYYY-MM */
export default function PrintSalarySlip() {
  const { money, settings } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const staffId = sp.get('staff_id') || '';
  const month = sp.get('month') || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    api(`/payroll/slip${qs({ staff_id: staffId, month })}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [staffId, month]);

  if (error) return <div className="print-page"><div className="error">{error}</div></div>;
  if (!data) return <div className="print-page"><Loader /></div>;

  const b = data.breakdown;
  const bonus = b.bonus || 0;
  const other = b.other_deductions || 0;

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button className="btn ghost" onClick={() => (window.history.length > 1 ? nav(-1) : window.close())}><IconX /> Close</button>
        <button className="btn green" onClick={() => window.print()}><IconPrinter /> Print / Save as PDF</button>
      </div>
      <div className="doc">
        <CompanyHead
          settings={settings}
          title="Salary slip"
          number={fmtMonth(data.month)}
          sub={data.status === 'recorded' ? `Paid on ${fmtDate(data.paid_on)}` : 'DRAFT: not recorded yet'}
        />

        <table className="table" style={{ marginBottom: 14 }}>
          <tbody>
            <tr><th style={{ width: 160 }}>Name</th><td>{data.staff.name}</td><th style={{ width: 160 }}>Designation</th><td>{data.staff.designation || '—'}</td></tr>
            <tr><th>Phone</th><td>{data.staff.phone}</td><th>Project</th><td>{data.project_name || '—'}</td></tr>
            <tr><th>Payment mode</th><td>{data.payment_mode || '—'}</td><th>Days in month</th><td>{b.days_in_month}</td></tr>
          </tbody>
        </table>

        <table className="table" style={{ marginBottom: 14 }}>
          <thead><tr><th>Attendance</th><th className="r">Days</th></tr></thead>
          <tbody>
            <tr><td>Present</td><td className="r">{b.counts.present}</td></tr>
            <tr><td>Half day</td><td className="r">{b.counts.half_day}</td></tr>
            <tr><td>Absent</td><td className="r">{b.counts.absent}</td></tr>
            <tr><td>Leave (paid {b.paid_leave}, unpaid {b.counts.leave - b.paid_leave})</td><td className="r">{b.counts.leave}</td></tr>
            <tr><td>Holiday / week off</td><td className="r">{b.counts.holiday + b.counts.week_off}</td></tr>
            <tr><th>Payable days</th><th className="r">{b.payable_days}</th></tr>
          </tbody>
        </table>

        <table className="table" style={{ marginBottom: 14 }}>
          <thead><tr><th>Earnings</th><th className="r">Amount</th><th>Deductions</th><th className="r">Amount</th></tr></thead>
          <tbody>
            <tr>
              <td>Basic pay{b.basis === 'daily' ? ` (${b.payable_days} days)` : ''}</td><td className="r">{money(b.gross)}</td>
              <td>Unpaid days ({b.unpaid_days})</td><td className="r">{money(b.auto_deductions)}</td>
            </tr>
            <tr>
              <td>Bonus</td><td className="r">{money(bonus)}</td>
              <td>Other deductions</td><td className="r">{money(other)}</td>
            </tr>
            <tr>
              <th>Total earnings</th><th className="r">{money(b.gross + bonus)}</th>
              <th>Total deductions</th><th className="r">{money(b.auto_deductions + other)}</th>
            </tr>
          </tbody>
        </table>

        <div className="doc-total" style={{ textAlign: 'right' }}>
          <div>Net pay <b style={{ fontSize: 20 }}>{money(data.net)}</b></div>
          <div className="small muted">{amountInWords(data.net)}</div>
        </div>

        <div className="row" style={{ justifyContent: 'space-between', marginTop: 60 }}>
          <div className="small" style={{ borderTop: '1px solid #999', paddingTop: 4, width: 220 }}>Employee signature</div>
          <div className="small" style={{ borderTop: '1px solid #999', paddingTop: 4, width: 220, textAlign: 'right' }}>Authorised signatory</div>
        </div>
      </div>
    </div>
  );
}
