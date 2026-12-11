import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader } from '../components/TopBar';
import { useLiveSession, beep } from '../consult';
import { SessionBadge } from './Consultations';
import { IconPlay, IconPause, IconCheck, IconPlus, IconFile, IconTrash, IconMonitor, IconCopy, IconEdit } from '../components/Icons';
import { fmtDuration, fmtMinutes, fmtDate } from '../format';

export default function ConsultSession() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin } = useApp();
  const { live: s, setSession, error } = useLiveSession(() => api(`/consultations/${id}`), [id], 5000);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const alerted = useRef(false);

  // alert once when booked time is used up
  useEffect(() => {
    if (!s || s.remaining == null || s.status !== 'running') return;
    if (s.remaining <= 0 && !alerted.current) {
      alerted.current = true;
      beep(4);
      notify('Booked time is over', 'error');
    }
    if (s.remaining > 0) alerted.current = false;
  }, [s, notify]);

  useEffect(() => {
    if (s?.status === 'finished') {
      setAmount(String(s.final_amount));
      setNotes(s.notes || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.status]);

  const act = async (action, body = {}) => {
    setBusy(true);
    try {
      setSession(await api(`/consultations/${id}/${action}`, { method: 'POST', body }));
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (!window.confirm(`End the session now? Charge: ${money(s.charge)}`)) return;
    act('finish', {});
  };

  const saveAmount = async () => {
    try {
      setSession(await api(`/consultations/${id}`, { method: 'PUT', body: { customer_name: s.customer_name, customer_phone: s.customer_phone, topic: s.topic, notes, amount } }));
      notify('Saved');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this session?')) return;
    try {
      await api(`/consultations/${id}`, { method: 'DELETE' });
      notify('Session deleted');
      goBack(nav, '/consultations');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!s)
    return (
      <>
        <TopBar title="Session" back backTo="/consultations" crumbs={[['Time fee', '/consultations'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const clientUrl = `${window.location.origin}/client/${s.display_token}`;
  const over = s.remaining != null && s.remaining < 0;
  const fixed = s.planned != null;
  const finished = s.status === 'finished';

  return (
    <>
      <TopBar
        crumbs={[['Time fee', '/consultations'], [s.number]]}
        back
        backTo="/consultations"
        action={
          <>
            {isAdmin && !s.invoice_id && <button className="btn danger" onClick={remove} aria-label="Delete"><IconTrash /></button>}
            <button className="btn ghost" onClick={() => window.open(clientUrl, 'client-view')}><IconMonitor /><span className="only-desktop">Client view</span></button>
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{s.customer_name}</h1>
          <SessionBadge s={s.status} invoiced={!!s.invoice_id} />
        </div>
        <div className="ph-sub">{s.number}{s.topic ? ` · ${s.topic}` : ''} · {money(s.rate_amount)} per {s.rate_minutes} min</div>
      </TopBar>

      <div className="layout-main-side">
        <div className="stack">
          <div className="timer-card">
            <div className="t-label">
              {s.status === 'running' && <span className="dot-live" />}
              {finished ? 'Session finished' : fixed ? (over ? 'Over booked time' : 'Time remaining') : 'Time elapsed'}
            </div>
            <div className={`t-time ${over ? 'over' : ''} ${s.status === 'paused' ? 'pulse' : ''}`}>
              {fixed && !finished ? fmtDuration(over ? -s.remaining : s.remaining) : fmtDuration(s.elapsed)}
            </div>
            <div className="t-sub">
              {fixed ? `Booked ${s.planned_minutes} min · used ${fmtDuration(s.elapsed)}` : `${s.blocks} block${s.blocks === 1 ? '' : 's'} of ${s.rate_minutes} min`}
            </div>
            <div className={`t-bar ${over ? 'over' : ''}`}><div style={{ width: `${(fixed ? s.progress : s.progress) * 100}%` }} /></div>
            <div className="t-stats">
              <div className="t-stat"><div className="l">Charge</div><div className="v g">{money(s.charge)}</div></div>
              <div className="t-stat"><div className="l">Blocks</div><div className="v">{s.blocks} × {s.rate_minutes}m</div></div>
              <div className="t-stat"><div className="l">Rate</div><div className="v">{money(s.rate_amount)}</div></div>
            </div>
          </div>

          {!finished && (
            <div className="grid g2 g4-md">
              {s.status === 'ready' && <button className="btn green lg" disabled={busy} onClick={() => act('start')}><IconPlay /> Start</button>}
              {s.status === 'running' && <button className="btn lg" disabled={busy} onClick={() => act('pause')}><IconPause /> Pause</button>}
              {s.status === 'paused' && <button className="btn green lg" disabled={busy} onClick={() => act('resume')}><IconPlay /> Resume</button>}
              <button className="btn ghost lg" disabled={busy} onClick={() => act('extend', { minutes: 10 })}><IconPlus /> 10 min</button>
              <button className="btn ghost lg" disabled={busy} onClick={() => act('extend', { minutes: 30 })}><IconPlus /> 30 min</button>
              <button className="btn lg" style={{ background: 'var(--danger)' }} disabled={busy || s.status === 'ready'} onClick={finish}><IconCheck /> Finish</button>
            </div>
          )}

          {finished && (
            <div className="card">
              <div className="card-h"><h3>Billing</h3><span className="sub">Ended {fmtDate(s.ended_at?.slice(0, 10))}</span></div>
              <div className="card-b form">
                <div className="kv-row"><span className="k">Time used</span><span className="v">{fmtMinutes(s.elapsed)} ({fmtDuration(s.elapsed)})</span></div>
                {fixed && <div className="kv-row"><span className="k">Time booked</span><span className="v">{s.planned_minutes} min</span></div>}
                <div className="kv-row"><span className="k">Calculated charge</span><span className="v">{s.blocks} × {money(s.rate_amount)} = {money(s.blocks * s.rate_amount)}</span></div>
                {!s.invoice_id ? (
                  <>
                    <div className="frow">
                      <div className="field"><label>Final amount</label><input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
                      <div className="field"><label>Notes</label><input value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
                    </div>
                    <div className="btn-row">
                      <button className="btn ghost" onClick={saveAmount}><IconEdit /> Save</button>
                      <button className="btn ghost" onClick={() => act('reopen')}>Reopen timer</button>
                      <button className="btn green" onClick={() => nav(`/invoices/new?kind=service&consultation_id=${id}`)}><IconFile /> Create invoice</button>
                    </div>
                  </>
                ) : (
                  <div className="row between">
                    <span>Invoiced as <b>{s.invoice_number}</b> for <b>{money(s.final_amount)}</b></span>
                    <button className="btn sm" onClick={() => nav(`/invoices/${s.invoice_id}`)}><IconFile /> Open invoice</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Client view</h3><span className="sub">Let the client watch the time</span></div>
            <div className="card-b">
              <p className="small text-2" style={{ marginTop: 0 }}>
                Open this on a screen facing the client, or send the link to their phone. It shows the timer and charge only — no login needed.
              </p>
              <div className="input small ellipsis" style={{ minHeight: 0, padding: '8px 10px', background: 'var(--surface-2)' }}>{clientUrl}</div>
              <div className="btn-row mt-s">
                <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(clientUrl).then(() => notify('Link copied'))}><IconCopy /> Copy link</button>
                <button className="btn sm" onClick={() => window.open(clientUrl, 'client-view')}><IconMonitor /> Open</button>
              </div>
              {s.customer_phone && (
                <a className="btn ghost sm block mt-s" href={`https://wa.me/${s.customer_phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Your consultation timer: ${clientUrl}`)}`} target="_blank" rel="noreferrer">
                  Send on WhatsApp
                </a>
              )}
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Details</h3></div>
            <div className="card-b">
              <div className="kv-row"><span className="k">Client</span><span className="v">{s.customer_name}</span></div>
              {s.customer_phone && <div className="kv-row"><span className="k">Phone</span><span className="v">{s.customer_phone}</span></div>}
              <div className="kv-row"><span className="k">Mode</span><span className="v">{fixed ? `Fixed ${s.planned_minutes} min` : 'Open timer'}</span></div>
              <div className="kv-row"><span className="k">Rate</span><span className="v">{money(s.rate_amount)} / {s.rate_minutes} min</span></div>
              {s.started_at && <div className="kv-row"><span className="k">Started</span><span className="v">{new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
