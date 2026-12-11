import { useEffect, useState } from 'react';
import { staffApi } from './staffApi';
import { getPosition } from './location';
import { useStaff, DutyNote } from './StaffApp';
import { IconArrowDownLeft, IconArrowUpRight, IconCheck, IconClock } from '../components/Icons';
import { fmtTime, fmtDate } from '../format';

export default function StaffHome() {
  const { me, staff, today, setToday, notify } = useStaff();
  const [now, setNow] = useState(new Date());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const act = async (kind) => {
    setBusy(true);
    try {
      const pos = (await getPosition()) || {};
      if (!pos.lat) notify('Saved without location (GPS unavailable)', 'ok');
      const d = await staffApi(`/${kind}`, { method: 'POST', body: pos });
      setToday(d);
      notify(kind === 'check-in' ? 'Checked in' : 'Checked out');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const att = today?.attendance;

  return (
    <>
      <div className="sa-top">
        <div className="sa-hi">{now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening'},</div>
        <div className="sa-name">{staff?.name?.split(' ')[0]}</div>
        <div className="sa-sub">{me?.company_name} · {fmtDate(new Date().toISOString().slice(0, 10))}</div>
      </div>
      <div className="sa-main" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <DutyNote />

        <div className="card card-b">
          <div className="sa-clock">
            <div className="t">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            <div className="d">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          </div>
        </div>

        {!today?.checked_in ? (
          <button className="sa-bigbtn in" disabled={busy} onClick={() => act('check-in')}>
            <span className="ic"><IconArrowDownLeft /></span>
            {busy ? 'Please wait…' : 'Check in'}
            <span className="sub">Tap to start your day</span>
          </button>
        ) : today.on_duty ? (
          <button className="sa-bigbtn out" disabled={busy} onClick={() => act('check-out')}>
            <span className="ic"><IconArrowUpRight /></span>
            {busy ? 'Please wait…' : 'Check out'}
            <span className="sub">On duty since {fmtTime(att?.check_in_at)}</span>
          </button>
        ) : (
          <div className="sa-done">
            <div className="big"><IconCheck /></div>
            <h3>Day complete</h3>
            <p className="small" style={{ opacity: 0.9, margin: 0 }}>In {fmtTime(att?.check_in_at)} · Out {fmtTime(att?.check_out_at)}</p>
          </div>
        )}

        <div className="card">
          <div className="card-h"><h3 style={{ fontSize: 15 }}>Today</h3></div>
          <div className="card-b">
            <div className="kv-row"><span className="k"><IconClock width={15} height={15} style={{ verticalAlign: -2, marginRight: 6 }} />Check in</span><span className="v">{att?.check_in_at ? fmtTime(att.check_in_at) : '—'}</span></div>
            <div className="kv-row"><span className="k"><IconClock width={15} height={15} style={{ verticalAlign: -2, marginRight: 6 }} />Check out</span><span className="v">{att?.check_out_at ? fmtTime(att.check_out_at) : '—'}</span></div>
            <div className="kv-row"><span className="k">Status</span><span className="v">{today?.on_duty ? 'On duty' : att?.check_out_at ? 'Done for the day' : 'Not started'}</span></div>
          </div>
        </div>
      </div>
    </>
  );
}
