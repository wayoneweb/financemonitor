import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { IconChevron } from './Icons';
import { fmtMonth } from '../format';

/** Compact salary summary on the staff page; the full salary workflow opens on its own page */
export default function SalaryCard({ staffId, money }) {
  const nav = useNavigate();
  const [sh, setSh] = useState(null);
  const month = new Date().toISOString().slice(0, 7);
  useEffect(() => {
    api(`/payroll/staff/${staffId}/sheet?month=${month}`).then(setSh).catch(() => setSh(false));
  }, [staffId, month]);

  const warnings = sh ? sh.counts.unmarked_past : 0;
  return (
    <div className="card">
      <div className="card-h">
        <h3>Salary · {fmtMonth(month)}</h3>
        <button className="link" onClick={() => nav(`/staff/${staffId}/salary?month=${month}`)}>Open salary <IconChevron width={15} height={15} /></button>
      </div>
      <div className="card-b">
        {sh === null && <div className="small muted">Loading…</div>}
        {sh === false && <div className="small muted">Salary is not available for this person.</div>}
        {sh && (
          <div className="row between" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div className="xs muted">{sh.payment ? 'Recorded net pay' : 'Net pay so far'}</div>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{money(sh.payment ? sh.payment.net : sh.net)}</div>
            </div>
            <div className="right">
              {sh.payment ? <span className="badge green">Recorded</span> : <span className={`badge ${warnings ? 'warn' : ''}`}>{warnings ? `${warnings} day${warnings === 1 ? '' : 's'} not marked` : 'Ready to verify'}</span>}
              <div className="xs muted mt-s">Payable {sh.payable_days} of {sh.days_in_month} days</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
