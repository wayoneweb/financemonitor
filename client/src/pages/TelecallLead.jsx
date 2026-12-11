import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import { IconPhone, IconEdit, IconCheck, IconClock, IconHome } from '../components/Icons';
import { fmtDate, today } from '../format';
import { STATUS_LABEL, OUTCOME_LABEL } from './Telecalling';

const OUTCOMES = Object.keys(OUTCOME_LABEL);

export default function TelecallLead() {
  const { id } = useParams();
  const { notify, isAdmin, money } = useApp();
  const nav = useNavigate();
  const [lead, setLead] = useState(null);
  const [sheet, setSheet] = useState(null); // 'call' | 'edit' | 'assign'
  const [telecallers, setTelecallers] = useState([]);

  const load = useCallback(
    () =>
      api(`/telecalling/leads/${id}`)
        .then(setLead)
        .catch((e) => notify(e.message, 'error')),
    [id, notify]
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (isAdmin) api('/telecalling/telecallers').then((d) => setTelecallers(d.items.map((t) => ({ id: t.id, label: t.name })))).catch(() => {});
  }, [isAdmin]);

  if (!lead) return <><TopBar title="Lead" back backTo="/telecalling" /><Loader /></>;
  const closed = ['converted', 'not_interested', 'invalid'].includes(lead.status);

  return (
    <>
      <TopBar
        title={lead.name}
        sub={[lead.company, STATUS_LABEL[lead.status]].filter(Boolean).join(' · ')}
        back
        backTo="/telecalling"
        crumbs={[[isAdmin ? 'Telecalling' : 'My calls', '/telecalling'], [lead.name]]}
        action={
          <button className="btn ghost" onClick={() => nav('/telecalling')}>
            <IconHome /> {isAdmin ? 'Telecalling home' : 'My calls home'}
          </button>
        }
      />

      <div className="row wrap mb" style={{ gap: 8 }}>
        {lead.phone && (
          <a className="btn green" href={`tel:${lead.phone}`}>
            <IconPhone /> Call {lead.phone}
          </a>
        )}
        <button className="btn green" onClick={() => setSheet('call')}>
          <IconCheck /> Log a call
        </button>
        <button className="btn ghost" onClick={() => setSheet('edit')}>
          <IconEdit /> {isAdmin ? 'Edit lead' : 'Notes & follow-up'}
        </button>
        {isAdmin && (
          <button className="btn ghost" onClick={() => setSheet('assign')}>
            Assign to telecaller
          </button>
        )}
      </div>

      <div className="card">
        <div className="card-b">
          <div className="kv-row"><span className="k">Phone</span><span className="v">{lead.phone || '—'}</span></div>
          <div className="kv-row"><span className="k">Email</span><span className="v">{lead.email || '—'}</span></div>
          <div className="kv-row"><span className="k">Company</span><span className="v">{lead.company || '—'}</span></div>
          <div className="kv-row"><span className="k">Source</span><span className="v">{lead.source || '—'}</span></div>
          <div className="kv-row"><span className="k">Address</span><span className="v">{lead.address || '—'}</span></div>
          <div className="kv-row"><span className="k">Telecaller</span><span className="v">{lead.assigned_name || 'Not assigned'}</span></div>
          <div className="kv-row"><span className="k">Status</span><span className="v">{STATUS_LABEL[lead.status]}</span></div>
          <div className="kv-row"><span className="k">Next follow-up</span><span className="v">{lead.next_follow_up ? fmtDate(lead.next_follow_up) : '—'}</span></div>
          {lead.status === 'converted' && (
            <div className="kv-row"><span className="k">Business won</span><span className="v">{money(lead.converted_value)}</span></div>
          )}
          {lead.notes && <div className="kv-row"><span className="k">Notes</span><span className="v" style={{ whiteSpace: 'pre-wrap' }}>{lead.notes}</span></div>}
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Call history</h3><span className="sub">{lead.calls.length} call{lead.calls.length === 1 ? '' : 's'}</span></div>
        <div className="card-b">
          {lead.calls.length === 0 ? (
            <Empty icon={IconClock}>No calls yet. Log the first call after you speak to this lead.</Empty>
          ) : (
            lead.calls.map((c) => (
              <div className="kv-row" key={c.id} style={{ display: 'block' }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b>{OUTCOME_LABEL[c.outcome]}</b>
                  <span className="xs muted">{fmtDate(c.called_at.slice(0, 10))} {c.called_at.slice(11, 16)}</span>
                </div>
                <div className="xs muted">
                  {c.user_name || 'Telecaller'}
                  {c.duration_sec ? ` · ${Math.round(c.duration_sec / 60)} min` : ''}
                  {c.converted_value ? ` · won ${money(c.converted_value)}` : ''}
                  {c.next_follow_up ? ` · next ${fmtDate(c.next_follow_up)}` : ''}
                </div>
                {c.notes && <div className="small" style={{ marginTop: 4 }}>{c.notes}</div>}
              </div>
            ))
          )}
        </div>
      </div>

      {sheet === 'call' && (
        <Sheet title="Log a call" onClose={() => setSheet(null)}>
          <CallForm
            onSaved={(msg) => {
              notify(msg);
              setSheet(null);
              load();
            }}
            leadId={lead.id}
          />
        </Sheet>
      )}

      {sheet === 'edit' && (
        <Sheet title={isAdmin ? 'Edit lead' : 'Notes & follow-up'} onClose={() => setSheet(null)}>
          <EntityForm
            fields={
              isAdmin
                ? [
                    { name: 'name', label: 'Name', required: true, half: true },
                    { name: 'phone', label: 'Phone', type: 'tel', half: true },
                    { name: 'email', label: 'Email', type: 'email', half: true },
                    { name: 'company', label: 'Company', half: true },
                    { name: 'source', label: 'Source', half: true },
                    { name: 'address', label: 'Address' },
                    { name: 'status', label: 'Status', type: 'select', half: true, options: Object.entries(STATUS_LABEL).filter(([k]) => k !== 'converted').map(([id, label]) => ({ id, label })), help: 'Converted is set by logging a call with the business amount' },
                    { name: 'next_follow_up', label: 'Next follow-up', type: 'date', half: true },
                    { name: 'notes', label: 'Notes', type: 'textarea' },
                  ]
                : [
                    { name: 'next_follow_up', label: 'Next follow-up', type: 'date', half: true },
                    { name: 'notes', label: 'Notes', type: 'textarea' },
                  ]
            }
            initial={{
              name: lead.name || '',
              phone: lead.phone || '',
              email: lead.email || '',
              company: lead.company || '',
              source: lead.source || '',
              address: lead.address || '',
              status: lead.status,
              next_follow_up: lead.next_follow_up || '',
              notes: lead.notes || '',
            }}
            submitLabel="Save"
            onSubmit={async (f) => {
              await api(`/telecalling/leads/${lead.id}`, { method: 'PUT', body: f });
              notify('Saved');
              setSheet(null);
              load();
            }}
          />
          {closed && lead.status !== 'converted' && <p className="xs muted mt-s">This lead is closed. Change the status here to reopen it.</p>}
        </Sheet>
      )}

      {sheet === 'assign' && (
        <Sheet title="Assign lead" onClose={() => setSheet(null)}>
          <EntityForm
            fields={[{ name: 'assigned_to', label: 'Telecaller', type: 'select', placeholder: 'Not assigned', options: telecallers }]}
            initial={{ assigned_to: lead.assigned_to ? String(lead.assigned_to) : '' }}
            submitLabel="Assign"
            onSubmit={async (f) => {
              await api('/telecalling/leads/assign', { method: 'POST', body: { lead_ids: [lead.id], assigned_to: f.assigned_to || null } });
              notify('Lead assigned');
              setSheet(null);
              load();
            }}
          />
        </Sheet>
      )}
    </>
  );
}

function CallForm({ leadId, onSaved }) {
  const [f, setF] = useState({ outcome: 'interested', minutes: '', converted_value: '', notes: '', next_follow_up: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isWon = f.outcome === 'converted';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api(`/telecalling/leads/${leadId}/calls`, {
        method: 'POST',
        body: {
          outcome: f.outcome,
          duration_sec: Math.round((Number(f.minutes) || 0) * 60),
          converted_value: isWon ? Number(f.converted_value) : 0,
          notes: f.notes,
          next_follow_up: f.next_follow_up || null,
        },
      });
      onSaved(isWon ? 'Conversion recorded' : 'Call logged');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      {error && <div className="error">{error}</div>}
      <div className="field">
        <label>What happened on the call?</label>
        <div className="chips wrap">
          {OUTCOMES.map((o) => (
            <button type="button" key={o} className={`chip ${f.outcome === o ? 'on' : ''}`} onClick={() => setF({ ...f, outcome: o })}>
              {OUTCOME_LABEL[o]}
            </button>
          ))}
        </div>
      </div>
      <div className="frow">
        <div className="field">
          <label>Talk time (minutes)</label>
          <input type="number" min="0" step="0.5" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} placeholder="0" />
        </div>
        {isWon ? (
          <div className="field">
            <label>Business won (₹)</label>
            <input type="number" min="0" step="0.01" value={f.converted_value} onChange={(e) => setF({ ...f, converted_value: e.target.value })} required />
          </div>
        ) : (
          <div className="field">
            <label>Next follow-up</label>
            <input type="date" value={f.next_follow_up} min={today()} onChange={(e) => setF({ ...f, next_follow_up: e.target.value })} />
          </div>
        )}
      </div>
      {isWon && (
        <div className="help">A customer record is created for this lead the first time it converts. Business is counted in today's figures.</div>
      )}
      <div className="field">
        <label>Notes</label>
        <textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="What the lead said, what to do next" />
      </div>
      <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : 'Save call'}</button>
    </form>
  );
}
