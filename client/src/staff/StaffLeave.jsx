import { useEffect, useState } from 'react';
import { staffApi } from './staffApi';
import { useStaff } from './StaffApp';
import Sheet from '../components/Sheet';
import { Loader, Empty } from '../components/TopBar';
import { IconPlus, IconClock } from '../components/Icons';
import { fmtDate, LEAVE_TYPES, today } from '../format';

export default function StaffLeave() {
  const { notify } = useStaff();
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = () => staffApi('/leaves').then(setData).catch((e) => notify(e.message, 'error'));
  useEffect(() => {
    load();
  }, []);

  const cancel = async (id) => {
    if (!window.confirm('Cancel this leave request?')) return;
    try {
      await staffApi(`/leaves/${id}/cancel`, { method: 'POST' });
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const badge = (s) => (s === 'approved' ? 'green' : s === 'rejected' ? 'danger' : s === 'pending' ? 'warn' : '');

  return (
    <>
      <div className="sa-top"><div className="sa-name" style={{ fontSize: 20 }}>Leave</div><div className="sa-sub">Request time off</div></div>
      <div className="sa-main">
        <button className="btn green block lg mb" onClick={() => setAdding(true)}><IconPlus /> Apply for leave</button>
        {!data ? (
          <Loader />
        ) : data.items.length === 0 ? (
          <div className="card"><Empty icon={IconClock} title="No requests">Your leave requests will appear here.</Empty></div>
        ) : (
          <div className="col" style={{ gap: 10 }}>
            {data.items.map((l) => (
              <div key={l.id} className="card card-b">
                <div className="row between">
                  <div className="grow">
                    <div className="bold">{fmtDate(l.from_date, true)}{l.to_date !== l.from_date ? ` – ${fmtDate(l.to_date, true)}` : ''} <span className="muted small">({l.days}d)</span></div>
                    <div className="small text-2">{LEAVE_TYPES.find((x) => x.id === l.type)?.label || l.type}{l.reason ? ` · ${l.reason}` : ''}</div>
                    {l.decision_note && <div className="xs muted" style={{ marginTop: 2 }}>Office note: {l.decision_note}</div>}
                  </div>
                  <span className={`badge ${badge(l.status)}`}>{l.status[0].toUpperCase() + l.status.slice(1)}</span>
                </div>
                {l.status === 'pending' && <button className="btn ghost sm block" style={{ marginTop: 10 }} onClick={() => cancel(l.id)}>Cancel request</button>}
              </div>
            ))}
          </div>
        )}
      </div>
      {adding && <ApplySheet onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} notify={notify} />}
    </>
  );
}

function ApplySheet({ onClose, onDone, notify }) {
  const [f, setF] = useState({ from_date: today(), to_date: today(), type: 'casual', reason: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await staffApi('/leaves', { method: 'POST', body: f });
      notify('Leave requested');
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Sheet title="Apply for leave" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="error">{error}</div>}
        <div className="frow">
          <div className="field"><label>From</label><input type="date" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value })} required /></div>
          <div className="field"><label>To</label><input type="date" value={f.to_date} min={f.from_date} onChange={(e) => setF({ ...f, to_date: e.target.value })} required /></div>
        </div>
        <div className="field">
          <label>Type</label>
          <div className="chips wrap">
            {LEAVE_TYPES.map((t) => (
              <button type="button" key={t.id} className={`chip ${f.type === t.id ? 'on' : ''}`} onClick={() => setF({ ...f, type: t.id })}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="field"><label>Reason</label><textarea value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Reason for leave" /></div>
        <button className="btn green block lg" disabled={busy}>{busy ? 'Sending…' : 'Submit request'}</button>
      </form>
    </Sheet>
  );
}
