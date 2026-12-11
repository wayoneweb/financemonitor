import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import DataTable from '../components/DataTable';
import { IconPlus, IconClock, IconCheck, IconFile, IconWallet } from '../components/Icons';
import { fmtDate, fmtDuration, fmtMinutes, currencySymbol } from '../format';

export const SessionBadge = ({ s, invoiced }) => {
  if (s === 'running') return <span className="badge green"><span className="pulse">Live</span></span>;
  if (s === 'paused') return <span className="badge warn">Paused</span>;
  if (s === 'ready') return <span className="badge">Not started</span>;
  return invoiced ? <span className="badge black">Invoiced</span> : <span className="badge warn">To invoice</span>;
};

export default function Consultations() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [rows, setRows] = useState(null);
  const creating = sp.get('new') === '1';

  useEffect(() => {
    api(`/consultations${qs({ status: filter })}`).then(setRows).catch((e) => notify(e.message, 'error'));
  }, [filter, notify]);

  const all = rows || [];
  const live = all.filter((r) => ['running', 'paused', 'ready'].includes(r.status));
  const unbilled = all.filter((r) => r.status === 'finished' && !r.invoice_id);
  const monthStart = new Date().toISOString().slice(0, 7);
  const thisMonth = all.filter((r) => r.status === 'finished' && (r.ended_at || '').slice(0, 7) === monthStart);

  return (
    <>
      <TopBar
        title="Time fee"
        sub="Paid consultations — timer, client view and billing"
        action={<button className="btn green only-desktop" onClick={() => setSp({ new: '1' })}><IconPlus /> New session</button>}
      />
      <div className="grid g2 g4-md">
        <Kpi tone="dark" label="Live / paused" value={live.length} hint="Sessions in progress" icon={IconClock} onClick={() => setFilter('active')} />
        <Kpi label="To invoice" value={unbilled.length} hint={money(unbilled.reduce((s, r) => s + r.final_amount, 0))} icon={IconFile} iconTone="warn" onClick={() => setFilter('unbilled')} />
        <Kpi label="Sessions this month" value={thisMonth.length} hint={fmtMinutes(thisMonth.reduce((s, r) => s + r.elapsed_seconds, 0))} icon={IconCheck} iconTone="green" />
        <Kpi tone="green" label="Earned this month" value={money(thisMonth.reduce((s, r) => s + r.final_amount, 0))} hint="Finished sessions" icon={IconWallet} />
      </div>

      <div className="card section">
        <div className="card-h">
          <div className="seg">
            {[['', 'All'], ['active', 'Live'], ['unbilled', 'To invoice'], ['finished', 'Finished']].map(([id, l]) => (
              <button key={l} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{l}</button>
            ))}
          </div>
        </div>
        {!rows ? (
          <Loader />
        ) : (
          <DataTable exportName="Time fee sessions"
            rows={rows}
            onRowClick={(r) => nav(`/consultations/${r.id}`)}
            empty={<Empty icon={IconClock} title="No sessions" action={<button className="btn sm" onClick={() => setSp({ new: '1' })}>Start a session</button>}>Start a timer when a client asks for advice.</Empty>}
            columns={[
              { key: 'no', label: 'Session', render: (r) => <b>{r.number}</b> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (r) => fmtDate((r.started_at || r.created_at || '').slice(0, 10)) },
              { key: 'client', label: 'Client', render: (r) => <div><div className="t-main">{r.customer_name}</div><div className="t-sub">{r.topic || '—'}</div></div> },
              { key: 'mode', label: 'Mode', render: (r) => (r.planned_minutes ? `Fixed ${r.planned_minutes} min` : 'Open timer') },
              { key: 'time', label: 'Time used', className: 'nowrap', render: (r) => fmtDuration(r.elapsed_seconds) },
              { key: 'st', label: 'Status', render: (r) => <SessionBadge s={r.status} invoiced={!!r.invoice_id} /> },
              { key: 'amt', label: 'Charge', align: 'r', render: (r) => <b>{money(r.final_amount)}</b> },
            ]}
            mobile={(r) => (
              <>
                <span className={`ico ${r.status === 'running' ? 'green' : ''}`}><IconClock /></span>
                <div className="grow">
                  <div className="row between"><div className="li-t ellipsis">{r.customer_name}</div><SessionBadge s={r.status} invoiced={!!r.invoice_id} /></div>
                  <div className="li-s">{r.number} · {fmtDuration(r.elapsed_seconds)} · <b>{money(r.final_amount)}</b></div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => setSp({ new: '1' })}><IconPlus /> Session</button>
      {creating && <NewSession onClose={() => setSp({})} />}
    </>
  );
}

function NewSession({ onClose }) {
  const { settings, money } = useApp();
  const nav = useNavigate();
  const [parties, setParties] = useState([]);
  const [f, setF] = useState({
    customer_name: '', customer_phone: '', topic: '', fixed: true, planned_minutes: '30',
    rate_amount: settings.consult_rate_amount || '100', rate_minutes: settings.consult_rate_minutes || '10', start: true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/parties').then(setParties).catch(() => {});
  }, []);

  const rate = Number(f.rate_amount) || 0;
  const per = Math.max(1, Number(f.rate_minutes) || 10);
  const planned = Number(f.planned_minutes) || 0;
  const estimate = f.fixed && planned ? Math.ceil(planned / per) * rate : null;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/consultations', { method: 'POST', body: { ...f, planned_minutes: f.fixed ? f.planned_minutes : null } });
      nav(`/consultations/${r.id}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Sheet title="New consultation session" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="error">{error}</div>}
        <div className="frow">
          <div className="field">
            <label>Client name <span className="req">*</span></label>
            <input
              list="cs-parties"
              value={f.customer_name}
              required
              autoFocus
              onChange={(e) => {
                const p = parties.find((x) => x.name.toLowerCase() === e.target.value.toLowerCase());
                setF({ ...f, customer_name: e.target.value, customer_phone: p?.phone || f.customer_phone });
              }}
            />
            <datalist id="cs-parties">{parties.map((p) => <option key={p.id} value={p.name} />)}</datalist>
          </div>
          <div className="field"><label>Phone</label><input type="tel" value={f.customer_phone} onChange={(e) => setF({ ...f, customer_phone: e.target.value })} /></div>
        </div>
        <div className="field"><label>Topic</label><input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder="e.g. Data backup strategy" /></div>

        <div className="field">
          <label>Timer type</label>
          <div className="seg full">
            <button type="button" className={f.fixed ? 'on k' : ''} onClick={() => setF({ ...f, fixed: true })}>Fixed time (countdown)</button>
            <button type="button" className={!f.fixed ? 'on k' : ''} onClick={() => setF({ ...f, fixed: false })}>Open timer (count up)</button>
          </div>
        </div>
        {f.fixed && (
          <div className="field">
            <label>Time booked (minutes)</label>
            <div className="row wrap" style={{ gap: 8 }}>
              {[10, 20, 30, 45, 60, 90].map((m) => (
                <button type="button" key={m} className={`chip ${String(m) === String(f.planned_minutes) ? 'on' : ''}`} onClick={() => setF({ ...f, planned_minutes: String(m) })}>{m} min</button>
              ))}
              <input type="number" min="1" style={{ width: 100, minHeight: 36 }} value={f.planned_minutes} onChange={(e) => setF({ ...f, planned_minutes: e.target.value })} />
            </div>
          </div>
        )}
        <div className="frow">
          <div className="field">
            <label>Charge ({currencySymbol(settings.currency)})</label>
            <input type="number" min="0" step="0.01" value={f.rate_amount} onChange={(e) => setF({ ...f, rate_amount: e.target.value })} />
          </div>
          <div className="field">
            <label>Per minutes</label>
            <input type="number" min="1" value={f.rate_minutes} onChange={(e) => setF({ ...f, rate_minutes: e.target.value })} />
          </div>
        </div>
        <div className="card card-b small" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
          Billing: <b>{money(rate)}</b> for every <b>{per} min</b> (part blocks count as full).
          {estimate != null && <> Booked {planned} min → <b>{money(estimate)}</b>. Extra time is charged if it runs over.</>}
        </div>
        <label className="check"><input type="checkbox" checked={f.start} onChange={(e) => setF({ ...f, start: e.target.checked })} /> Start the timer now</label>
        <button className="btn green block lg" disabled={busy}>{busy ? 'Starting…' : f.start ? 'Start session' : 'Create session'}</button>
      </form>
    </Sheet>
  );
}
