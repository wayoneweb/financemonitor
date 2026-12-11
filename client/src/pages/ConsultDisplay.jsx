import { useEffect, useMemo, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useLiveSession, beep } from '../consult';
import { fmtDuration, makeMoney } from '../format';

/** Public full-screen timer the client can watch (no login). */
export default function ConsultDisplay() {
  const { token } = useParams();
  const { live: s, error } = useLiveSession(
    () =>
      fetch(`/api/public/consult/${token}`).then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Session not found');
        return d;
      }),
    [token],
    3000
  );
  const money = useMemo(() => makeMoney(s?.currency || 'INR'), [s?.currency]);
  const alerted = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = 'dark';
  }, []);

  useEffect(() => {
    if (s?.remaining != null && s.remaining <= 0 && s.status === 'running' && !alerted.current) {
      alerted.current = true;
      beep(3);
    }
  }, [s]);

  if (error) return <div className="client-view"><div className="cv-center"><div className="cv-label">{error}</div></div></div>;
  if (!s) return <div className="client-view"><div className="cv-center"><div className="cv-label">Loading…</div></div></div>;

  const fixed = s.planned != null;
  const over = fixed && s.remaining < 0;
  const finished = s.status === 'finished';

  return (
    <div className="client-view">
      <div className="cv-top">
        <div className="row" style={{ gap: 12 }}>
          <div>
            <div className="bold" style={{ fontSize: 16 }}>{s.company_name}</div>
            <div className="xs" style={{ color: '#8a8a8a', fontWeight: 700, letterSpacing: '0.08em' }}>CONSULTATION · {s.number}</div>
          </div>
        </div>
        <div className="right">
          <div className="bold" style={{ fontSize: 16 }}>{s.customer_name}</div>
          {s.topic && <div className="small" style={{ color: '#8a8a8a' }}>{s.topic}</div>}
        </div>
      </div>

      <div className="cv-center">
        <div className="cv-label">
          {s.status === 'running' && <span className="dot-live" />}
          {finished ? 'Session complete' : s.status === 'paused' ? 'Paused' : s.status === 'ready' ? 'Starting soon' : fixed ? (over ? 'Extra time' : 'Time remaining') : 'Time elapsed'}
        </div>
        <div className={`cv-time ${over ? 'over' : ''} ${s.status === 'paused' ? 'pulse' : ''}`}>
          {fixed && !finished ? fmtDuration(Math.abs(s.remaining)) : fmtDuration(s.elapsed)}
        </div>
        <div className={`cv-bar ${over ? 'over' : ''}`}><div style={{ width: `${s.progress * 100}%` }} /></div>
        <div className="cv-stats">
          {fixed && <div className="cv-stat"><div className="l">Booked</div><div className="v">{s.planned_minutes} min</div></div>}
          <div className="cv-stat"><div className="l">Used</div><div className="v">{fmtDuration(s.elapsed)}</div></div>
          <div className="cv-stat"><div className="l">Rate</div><div className="v">{money(s.rate_amount)} / {s.rate_minutes} min</div></div>
          <div className="cv-stat"><div className="l">{finished ? 'Amount' : 'Charge so far'}</div><div className="v g">{money(s.charge)}</div></div>
        </div>
      </div>
      <div className="center xs" style={{ color: '#5a5a5a' }}>Part of a {s.rate_minutes}-minute block is charged as a full block.</div>
    </div>
  );
}
