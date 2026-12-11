import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconPhone, IconUsers, IconCheck, IconAlert, IconPlus, IconList, IconChart, IconWallet, IconClock } from '../components/Icons';
import { fmtDate, today } from '../format';

export const STATUS_LABEL = {
  new: 'New',
  contacted: 'Contacted',
  interested: 'Interested',
  callback: 'Call back',
  converted: 'Converted',
  not_interested: 'Not interested',
  invalid: 'Invalid',
};
export const OUTCOME_LABEL = {
  no_answer: 'No answer',
  busy: 'Busy, call later',
  callback: 'Asked to call back',
  interested: 'Interested',
  not_interested: 'Not interested',
  converted: 'Converted to business',
  wrong_number: 'Wrong number',
};
const STATUS_TONE = { converted: 'green', interested: 'green', not_interested: '', invalid: '', callback: '', contacted: '', new: '' };

const fmtTalk = (sec) => (sec ? `${Math.floor(sec / 60)}m ${sec % 60}s` : '—');
const monthStart = () => `${today().slice(0, 8)}01`;

function ProgressBar({ value, max }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 4, overflow: 'hidden', margin: '6px 0' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? 'var(--green, #2e7d32)' : 'var(--accent, #2b7a78)' }} />
    </div>
  );
}

/* ============================ entry ============================ */

export default function Telecalling() {
  const { isAdmin } = useApp();
  return isAdmin ? <AdminTelecalling /> : <TelecallerHome />;
}

/* ============================ admin ============================ */

const ADMIN_TABS = [
  { id: 'overview', label: 'Team overview', icon: IconUsers },
  { id: 'leads', label: 'Leads', icon: IconList },
  { id: 'targets', label: 'Targets', icon: IconChart },
  { id: 'reports', label: 'Daily report', icon: IconClock },
  { id: 'notify', label: 'Notify', icon: IconAlert },
];

function AdminTelecalling() {
  const [tab, setTab] = useState('overview');
  const [telecallers, setTelecallers] = useState([]);
  const { notify } = useApp();
  useEffect(() => {
    api('/telecalling/telecallers')
      .then((d) => setTelecallers(d.items.map((t) => ({ id: t.id, label: t.name }))))
      .catch((e) => notify(e.message, 'error'));
  }, [notify]);

  return (
    <>
      <TopBar title="Telecalling" sub="Leads, calls, conversions and targets for your telecallers" />
      <div className="chips wrap mb">
        {ADMIN_TABS.map((t) => (
          <button key={t.id} className={`chip ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            <t.icon width={14} height={14} /> {t.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'leads' && <AdminLeads telecallers={telecallers} />}
      {tab === 'targets' && <Targets telecallers={telecallers} />}
      {tab === 'reports' && <DailyReport />}
      {tab === 'notify' && <Notify telecallers={telecallers} />}
    </>
  );
}

// automatic daily alert for telecallers behind target
function AutoAlert() {
  const { notify } = useApp();
  const [s, setS] = useState(null);
  useEffect(() => {
    api('/telecalling/alert-settings')
      .then(setS)
      .catch(() => setS({ auto: false, time: '18:00', last_run: null }));
  }, []);
  if (!s) return null;
  const save = async (next) => {
    try {
      setS(await api('/telecalling/alert-settings', { method: 'PUT', body: next }));
      notify('Alert settings saved');
    } catch (e) {
      notify(e.message, 'error');
    }
  };
  return (
    <div className="card mb">
      <div className="card-b row wrap" style={{ gap: 14, alignItems: 'flex-end' }}>
        <label className="check">
          <input type="checkbox" checked={s.auto} onChange={(e) => save({ auto: e.target.checked, time: s.time })} /> Send an automatic alert every day to telecallers behind target
        </label>
        <div className="field" style={{ width: 150 }}>
          <label>Send at</label>
          <input type="time" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} onBlur={() => save({ auto: s.auto, time: s.time })} />
        </div>
        <div className="xs muted" style={{ flex: 1, minWidth: 200 }}>
          {s.last_run ? `Last automatic alert: ${fmtDate(s.last_run)}` : 'No automatic alert sent yet.'}
        </div>
      </div>
    </div>
  );
}

function Overview() {
  const { notify } = useApp();
  const [period, setPeriod] = useState(today().slice(0, 7));
  const [data, setData] = useState(null);

  const load = useCallback(
    () =>
      api(`/telecalling/overview${qs({ period })}`)
        .then(setData)
        .catch((e) => notify(e.message, 'error')),
    [period, notify]
  );
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const sendShortfall = async () => {
    if (!window.confirm('Send a notification to every telecaller who is behind target this month?')) return;
    try {
      const r = await api('/telecalling/notify/shortfall', { method: 'POST', body: { period } });
      notify(r.notified ? `Notified ${r.notified} telecaller${r.notified === 1 ? '' : 's'}` : 'Nobody is behind target');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!data) return <Loader />;
  const items = data.items;
  const sum = (f) => items.reduce((s, i) => s + f(i), 0);
  const behind = items.filter((i) => i.target_set && (i.targets.calls.behind || i.targets.conversions.behind || i.targets.business.behind)).length;

  return (
    <>
      <AutoAlert />
      <div className="row wrap mb" style={{ gap: 12, alignItems: 'flex-end' }}>
        <div className="field" style={{ width: 200 }}>
          <label>Month</label>
          <input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
        </div>
        <button className="btn ghost sm" onClick={sendShortfall}>
          <IconAlert /> Notify those behind target
        </button>
      </div>
      <div className="grid g2 g4-md">
        <Kpi label="Calls today" value={sum((i) => i.today.calls)} hint={`${sum((i) => i.today.conversions)} converted`} icon={IconPhone} />
        <Kpi tone="green" label="Business today" value={`₹${sum((i) => i.today.business).toLocaleString('en-IN')}`} hint="Won on calls today" icon={IconWallet} />
        <Kpi label="Calls this month" value={sum((i) => i.month.calls)} hint={`${sum((i) => i.month.conversions)} conversions`} icon={IconPhone} />
        <Kpi tone={behind ? 'dark' : 'green'} label="Behind target" value={behind} hint={`${items.length} telecaller${items.length === 1 ? '' : 's'}`} icon={IconAlert} iconTone={behind ? 'warn' : ''} />
      </div>

      {items.length === 0 ? (
        <Empty icon={IconUsers} title="No telecallers yet">Give a user the Telecalling permission in Users. They will appear here.</Empty>
      ) : (
        <div className="card section">
          <DataTable
            exportName={`Telecalling ${data.period}`}
            rows={items}
            rowKey="user_id"
            columns={[
              { key: 'name', label: 'Telecaller', render: (i) => <><div className="t-main">{i.name}</div><div className="t-sub">{i.leads.open} open of {i.leads.assigned} leads · {i.leads.follow_ups_due} follow-up{i.leads.follow_ups_due === 1 ? '' : 's'} due</div></>, exportValue: (i) => i.name },
              { key: 'today', label: 'Today', align: 'r', render: (i) => `${i.today.calls} calls · ${i.today.conversions} won`, exportValue: (i) => i.today.calls },
              { key: 'calls', label: 'Calls (month)', render: (i) => <><div>{i.month.calls}{i.targets.calls.target ? ` of ${i.targets.calls.target}` : ''}</div>{i.targets.calls.target > 0 && <ProgressBar value={i.month.calls} max={i.targets.calls.target} />}</>, exportValue: (i) => `${i.month.calls}/${i.targets.calls.target}` },
              { key: 'conv', label: 'Conversions', render: (i) => <><div>{i.month.conversions}{i.targets.conversions.target ? ` of ${i.targets.conversions.target}` : ''}</div>{i.targets.conversions.target > 0 && <ProgressBar value={i.month.conversions} max={i.targets.conversions.target} />}</>, exportValue: (i) => `${i.month.conversions}/${i.targets.conversions.target}` },
              { key: 'biz', label: 'Business', render: (i) => <><div>₹{i.month.business.toLocaleString('en-IN')}{i.targets.business.target ? ` of ₹${i.targets.business.target.toLocaleString('en-IN')}` : ''}</div>{i.targets.business.target > 0 && <ProgressBar value={i.month.business} max={i.targets.business.target} />}</>, exportValue: (i) => i.month.business },
              {
                key: 'status',
                label: 'Status',
                render: (i) =>
                  !i.target_set ? <span className="badge">No target</span> : i.targets.calls.behind || i.targets.conversions.behind || i.targets.business.behind ? <span className="badge">Behind</span> : <span className="badge green">On track</span>,
                exportValue: (i) => (!i.target_set ? 'No target' : i.targets.calls.behind || i.targets.conversions.behind || i.targets.business.behind ? 'Behind' : 'On track'),
              },
            ]}
          />
          <div className="card-f xs muted">
            "Behind" compares each target with how much of the month has passed, so it is fair early in the month.
          </div>
        </div>
      )}
    </>
  );
}

function AdminLeads({ telecallers }) {
  const { notify } = useApp();
  const navigate = useNavigate();
  const [filter, setFilter] = useState({ status: '', assigned_to: '', q: '', follow_up: '' });
  const [data, setData] = useState(null);
  const [sheet, setSheet] = useState(null); // 'add' | 'import'

  const load = useCallback(
    () =>
      api(`/telecalling/leads${qs(filter)}`)
        .then(setData)
        .catch((e) => notify(e.message, 'error')),
    [filter, notify]
  );
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const teleOptions = telecallers;

  return (
    <>
      <div className="card mb">
        <div className="card-b row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 180 }}>
            <label>Status</label>
            <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
              <option value="">All</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field" style={{ width: 200 }}>
            <label>Telecaller</label>
            <select value={filter.assigned_to} onChange={(e) => setFilter({ ...filter, assigned_to: e.target.value })}>
              <option value="">Everyone</option>
              <option value="none">Not assigned</option>
              {teleOptions.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div className="field" style={{ width: 200 }}>
            <label>Search</label>
            <input value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Name, phone, company" />
          </div>
          <label className="check"><input type="checkbox" checked={filter.follow_up === 'due'} onChange={(e) => setFilter({ ...filter, follow_up: e.target.checked ? 'due' : '' })} /> Follow-up due</label>
          <div className="row" style={{ gap: 8, marginLeft: 'auto' }}>
            <button className="btn ghost sm" onClick={() => setSheet('import')}>Import leads</button>
            <button className="btn green sm" onClick={() => setSheet('add')}><IconPlus /> Add lead</button>
          </div>
        </div>
      </div>

      {!data ? (
        <Loader />
      ) : (
        <div className="card">
          <DataTable
            exportName="Telecalling leads"
            rows={data.items}
            onRowClick={(l) => navigate(`/telecalling/leads/${l.id}`)}
            empty={<Empty icon={IconPhone} title="No leads">Add leads or import a list, then assign them to telecallers.</Empty>}
            columns={[
              { key: 'name', label: 'Lead', render: (l) => <><div className="t-main">{l.name}</div><div className="t-sub">{[l.company, l.source].filter(Boolean).join(' · ') || '—'}</div></>, exportValue: (l) => l.name },
              { key: 'phone', label: 'Phone', className: 'nowrap', render: (l) => l.phone || l.email || '—', exportValue: (l) => l.phone || '' },
              { key: 'status', label: 'Status', render: (l) => <span className={`badge ${STATUS_TONE[l.status]}`}>{STATUS_LABEL[l.status]}</span>, exportValue: (l) => STATUS_LABEL[l.status] },
              { key: 'assigned', label: 'Telecaller', render: (l) => l.assigned_name || <span className="muted">Not assigned</span>, exportValue: (l) => l.assigned_name || '' },
              { key: 'calls', label: 'Calls', align: 'r', render: (l) => l.call_count, exportValue: (l) => l.call_count },
              { key: 'next', label: 'Next follow-up', className: 'nowrap', render: (l) => (l.next_follow_up ? fmtDate(l.next_follow_up) : '—'), exportValue: (l) => l.next_follow_up || '' },
            ]}
          />
        </div>
      )}

      {sheet === 'add' && (
        <Sheet title="Add lead" onClose={() => setSheet(null)}>
          <EntityForm
            fields={[
              { name: 'name', label: 'Name', required: true, half: true },
              { name: 'phone', label: 'Phone', type: 'tel', half: true },
              { name: 'email', label: 'Email', type: 'email', half: true },
              { name: 'company', label: 'Company', half: true },
              { name: 'source', label: 'Where the lead came from', half: true, help: 'For example Website, Referral, Walk-in' },
              { name: 'assigned_to', label: 'Give to telecaller', type: 'select', placeholder: 'Not yet', options: teleOptions, half: true },
              { name: 'notes', label: 'Notes', type: 'textarea' },
            ]}
            initial={{ name: '', phone: '', email: '', company: '', source: '', assigned_to: '', notes: '' }}
            submitLabel="Add lead"
            onSubmit={async (f) => {
              const r = await api('/telecalling/leads', { method: 'POST', body: f });
              notify('Lead added');
              setSheet(null);
              load();
              return r;
            }}
          />
        </Sheet>
      )}

      {sheet === 'import' && <ImportLeads telecallers={teleOptions} onClose={() => setSheet(null)} onDone={() => (setSheet(null), load())} />}
    </>
  );
}

// paste a list: first line is the header (name, phone, email, company, source, notes); separate values with commas
// CSV: a value may contain commas when wrapped in double quotes; two quotes inside stand for one quote
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function ImportLeads({ telecallers, onClose, onDone }) {
  const { notify } = useApp();
  const [text, setText] = useState('');
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const parse = () => {
    const records = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
    if (records.length < 2) return [];
    const head = records[0].map((h) => h.trim().toLowerCase());
    return records.slice(1).map((cells) => {
      const row = {};
      head.forEach((h, i) => (row[h] = (cells[i] || '').trim()));
      return row;
    });
  };

  const submit = async () => {
    const rows = parse();
    if (!rows.length) return notify('Paste a header line and at least one lead', 'error');
    setBusy(true);
    try {
      const r = await api('/telecalling/leads/import', { method: 'POST', body: { rows, assigned_to: assignee || null } });
      setResult(r);
      notify(`${r.created} lead${r.created === 1 ? '' : 's'} imported`);
      if (!r.skipped) onDone();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Import leads" onClose={onClose}>
      <div className="form">
        <div className="help">
          Paste from a spreadsheet as comma-separated text. The first line is the header: <b>name, phone, email, company, source, notes</b>. Leads whose phone is already in the system are skipped.
        </div>
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'name,phone,company,source\nRavi Kumar,9876500001,Ravi Traders,Website'} />
        <div className="field">
          <label>Give all to telecaller</label>
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Not yet</option>
            {telecallers.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        {result && (
          <div className="card-b xs">
            <b>{result.created}</b> created, <b>{result.skipped}</b> skipped
            {result.errors?.slice(0, 8).map((e) => (
              <div key={e.row}>Row {e.row}: {e.reason}</div>
            ))}
          </div>
        )}
        <button className="btn green block lg" disabled={busy} onClick={submit}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
    </Sheet>
  );
}

function Targets({ telecallers }) {
  const { notify } = useApp();
  const [period, setPeriod] = useState(today().slice(0, 7));
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRows(null);
    api(`/telecalling/overview${qs({ period })}`)
      .then((d) => {
        const byId = Object.fromEntries(d.items.map((i) => [i.user_id, i]));
        setRows(
          telecallers.map((t) => {
            const i = byId[t.id];
            return {
              user_id: t.id,
              name: t.label,
              calls_target: i ? i.targets.calls.target : 0,
              conversions_target: i ? i.targets.conversions.target : 0,
              business_target: i ? i.targets.business.target : 0,
              done: i ? i.month : { calls: 0, conversions: 0, business: 0 },
            };
          })
        );
      })
      .catch((e) => notify(e.message, 'error'));
  }, [period, telecallers, notify]);

  const set = (uid, k, v) => setRows((r) => r.map((x) => (x.user_id === uid ? { ...x, [k]: v } : x)));

  const save = async () => {
    setBusy(true);
    try {
      await api('/telecalling/targets', {
        method: 'PUT',
        body: {
          items: rows.map((r) => ({
            user_id: r.user_id,
            period,
            calls_target: r.calls_target || 0,
            conversions_target: r.conversions_target || 0,
            business_target: r.business_target || 0,
          })),
        },
      });
      notify('Targets saved');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!rows) return <Loader />;
  if (!rows.length) return <Empty icon={IconChart} title="No telecallers yet">Give a user the Telecalling permission first.</Empty>;

  return (
    <>
      <div className="row wrap mb" style={{ gap: 12, alignItems: 'flex-end' }}>
        <div className="field" style={{ width: 200 }}>
          <label>Month</label>
          <input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
        </div>
        <div className="xs muted" style={{ flex: 1 }}>Set each telecaller's target for the month. Achievement is checked against the pro-rata target every day.</div>
        <button className="btn green sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save targets'}</button>
      </div>
      <div className="grid g2 g4-md">
        {rows.map((r) => (
          <div className="card" key={r.user_id}>
            <div className="card-h"><h3>{r.name}</h3></div>
            <div className="card-b form">
              <div className="field">
                <label>Calls target (this month)</label>
                <input type="number" min="0" value={r.calls_target} onChange={(e) => set(r.user_id, 'calls_target', e.target.value)} />
                <div className="help">Done: {r.done.calls}</div>
              </div>
              <div className="field">
                <label>Conversions target</label>
                <input type="number" min="0" value={r.conversions_target} onChange={(e) => set(r.user_id, 'conversions_target', e.target.value)} />
                <div className="help">Done: {r.done.conversions}</div>
              </div>
              <div className="field">
                <label>Business target (₹)</label>
                <input type="number" min="0" step="0.01" value={r.business_target} onChange={(e) => set(r.user_id, 'business_target', e.target.value)} />
                <div className="help">Done: ₹{Number(r.done.business || 0).toLocaleString('en-IN')}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function DailyReport() {
  const { notify } = useApp();
  const [range, setRange] = useState({ from: monthStart(), to: today() });
  const [data, setData] = useState(null);

  useEffect(() => {
    setData(null);
    api(`/telecalling/stats${qs(range)}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'));
  }, [range, notify]);

  return (
    <>
      <div className="card mb">
        <div className="card-b row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div className="field" style={{ width: 180 }}>
            <label>From</label>
            <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </div>
          <div className="field" style={{ width: 180 }}>
            <label>To</label>
            <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </div>
        </div>
      </div>
      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Calls" value={data.totals.calls} hint={`${data.totals.leads_called} leads called`} icon={IconPhone} />
            <Kpi tone="green" label="Conversions" value={data.totals.conversions} hint={`${data.totals.conversion_rate}% of calls`} icon={IconCheck} />
            <Kpi tone="green" label="Business won" value={`₹${data.totals.business.toLocaleString('en-IN')}`} hint="From converted calls" icon={IconWallet} />
            <Kpi label="Talk time" value={fmtTalk(data.totals.talk_sec)} hint="Total on calls" icon={IconClock} />
          </div>
          <div className="card section">
            <DataTable
              exportName={`Telecalling ${range.from} to ${range.to}`}
              rows={data.days.map((r) => ({ ...r, key: `${r.day}-${r.user_id}` }))}
              rowKey="key"
              empty={<Empty icon={IconClock}>No calls in this period.</Empty>}
              columns={[
                { key: 'day', label: 'Day', className: 'nowrap', render: (r) => fmtDate(r.day), exportValue: (r) => r.day },
                { key: 'user', label: 'Telecaller', render: (r) => r.user_name || '—', exportValue: (r) => r.user_name || '' },
                { key: 'calls', label: 'Calls', align: 'r', render: (r) => r.calls, exportValue: (r) => r.calls },
                { key: 'conv', label: 'Converted', align: 'r', render: (r) => r.conversions, exportValue: (r) => r.conversions },
                { key: 'biz', label: 'Business', align: 'r', render: (r) => `₹${r.business.toLocaleString('en-IN')}`, exportValue: (r) => r.business },
                { key: 'talk', label: 'Talk time', align: 'r', render: (r) => fmtTalk(r.talk_sec), exportValue: (r) => r.talk_sec },
              ]}
            />
          </div>
        </>
      )}
    </>
  );
}

function Notify({ telecallers }) {
  const { notify } = useApp();
  const [form, setForm] = useState({ title: '', message: '', all: true, user_ids: [] });
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadSent = useCallback(() => api('/telecalling/notifications/sent').then((d) => setSent(d.items)).catch(() => setSent([])), []);
  useEffect(() => {
    loadSent();
  }, [loadSent]);

  const toggle = (id) => setForm((f) => ({ ...f, user_ids: f.user_ids.includes(id) ? f.user_ids.filter((x) => x !== id) : [...f.user_ids, id] }));

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api('/telecalling/notify', { method: 'POST', body: { title: form.title, message: form.message, all: form.all, user_ids: form.user_ids } });
      notify(`Sent to ${r.sent} telecaller${r.sent === 1 ? '' : 's'}`);
      setForm({ ...form, title: '', message: '' });
      loadSent();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card">
        <div className="card-h"><h3>Send a message to telecallers</h3></div>
        <form className="card-b form" onSubmit={send}>
          <div className="field">
            <label>Title</label>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Message from admin" />
          </div>
          <div className="field">
            <label>Message</label>
            <textarea rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
          </div>
          <label className="check"><input type="checkbox" checked={form.all} onChange={(e) => setForm({ ...form, all: e.target.checked })} /> All telecallers</label>
          {!form.all &&
            telecallers.map((t) => (
              <label className="check" key={t.id}><input type="checkbox" checked={form.user_ids.includes(t.id)} onChange={() => toggle(t.id)} /> {t.label}</label>
            ))}
          <button className="btn green block lg" disabled={busy || (!form.all && !form.user_ids.length)}>{busy ? 'Sending…' : 'Send'}</button>
        </form>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Recent messages</h3></div>
        <div className="card-b">
          {!sent ? (
            <Loader />
          ) : sent.length === 0 ? (
            <div className="small muted">Nothing sent yet.</div>
          ) : (
            sent.slice(0, 30).map((n) => (
              <div className="kv-row" key={n.id}>
                <span className="k">
                  <b>{n.title}</b> → {n.user_name || 'telecaller'} · {fmtDate(n.created_at?.slice(0, 10))}
                  <div className="xs muted">{n.message}</div>
                </span>
                <span className="v">{n.read_at ? 'Read' : 'Unread'}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}

/* ============================ telecaller ============================ */

const TC_TABS = [
  { id: 'home', label: 'Dashboard', icon: IconChart },
  { id: 'leads', label: 'My leads', icon: IconPhone },
  { id: 'inbox', label: 'Messages', icon: IconAlert },
];

function TelecallerHome() {
  const [tab, setTab] = useState('home');
  const [me, setMe] = useState(null);
  const { notify } = useApp();

  const load = useCallback(
    () =>
      api('/telecalling/me')
        .then(setMe)
        .catch((e) => notify(e.message, 'error')),
    [notify]
  );
  useEffect(() => {
    load();
  }, [load]);

  if (!me) return <><TopBar title="Telecalling" /><Loader /></>;
  const unread = me.notifications.unread;

  return (
    <>
      <TopBar title="My calls" sub={`Today, ${fmtDate(me.today)}`} />
      {unread > 0 && (
        <div className="error mb" style={{ cursor: 'pointer' }} onClick={() => setTab('inbox')}>
          You have {unread} new message{unread === 1 ? '' : 's'} from admin. Tap to read.
        </div>
      )}
      <div className="chips wrap mb">
        {TC_TABS.map((t) => (
          <button key={t.id} className={`chip ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            <t.icon width={14} height={14} /> {t.label}
            {t.id === 'inbox' && unread > 0 ? ` (${unread})` : ''}
          </button>
        ))}
      </div>
      {tab === 'home' && <TelecallerDashboard me={me} />}
      {tab === 'leads' && <MyLeads />}
      {tab === 'inbox' && <Inbox items={me.notifications.items} onChanged={load} />}
    </>
  );
}

function TelecallerDashboard({ me }) {
  const t = me.targets;
  const row = (label, p, money) => (
    <div className="kv-row" style={{ display: 'block' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="k">{label}</span>
        <span className="v">
          {money ? `₹${p.actual.toLocaleString('en-IN')}` : p.actual}
          {p.target > 0 ? ` of ${money ? `₹${p.target.toLocaleString('en-IN')}` : p.target}` : ' (no target)'}
        </span>
      </div>
      {p.target > 0 && <ProgressBar value={p.actual} max={p.target} />}
      {p.target > 0 && p.behind && <div className="xs" style={{ color: 'var(--danger, #b3261e)' }}>Should be {money ? `₹${p.expected_by_now.toLocaleString('en-IN')}` : p.expected_by_now} by now</div>}
    </div>
  );
  return (
    <>
      <div className="grid g2 g4-md">
        <Kpi label="Calls today" value={me.today_stats.calls} hint={`${me.today_stats.leads_called} leads`} icon={IconPhone} />
        <Kpi tone="green" label="Converted today" value={me.today_stats.conversions} hint={`₹${me.today_stats.business.toLocaleString('en-IN')} won`} icon={IconCheck} />
        <Kpi label="Open leads" value={me.leads.open} hint={`${me.leads.assigned} assigned in all`} icon={IconList} />
        <Kpi label="Follow-ups due" value={me.follow_ups.length} hint="Due today or earlier" icon={IconClock} />
      </div>

      <div className="card section">
        <div className="card-h"><h3>This month</h3><span className="sub">{me.period}</span></div>
        <div className="card-b">
          {!me.targets.set && <div className="small muted">Your admin has not set targets for this month yet.</div>}
          {row('Calls', t.calls, false)}
          {row('Conversions', t.conversions, false)}
          {row('Business', t.business, true)}
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Follow-ups due</h3></div>
        <div className="card-b">
          {me.follow_ups.length === 0 ? (
            <div className="small muted">No follow-ups due. Nice work.</div>
          ) : (
            me.follow_ups.map((l) => (
              <Link key={l.id} to={`/telecalling/leads/${l.id}`} className="kv-row" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className="k">
                  <b>{l.name}</b>
                  {l.company ? ` · ${l.company}` : ''}
                  <div className="xs muted">{l.phone || '—'}</div>
                </span>
                <span className="v">{fmtDate(l.next_follow_up)}</span>
              </Link>
            ))
          )}
        </div>
      </div>

      <div className="card section">
        <div className="card-h"><h3>Recent calls</h3></div>
        <div className="card-b">
          {me.recent_calls.length === 0 ? (
            <div className="small muted">No calls logged yet.</div>
          ) : (
            me.recent_calls.map((c) => (
              <Link key={c.id} to={`/telecalling/leads/${c.lead_id}`} className="kv-row" style={{ textDecoration: 'none', color: 'inherit' }}>
                <span className="k">
                  <b>{c.lead_name}</b>
                  <div className="xs muted">{OUTCOME_LABEL[c.outcome]}{c.notes ? ` · ${c.notes}` : ''}</div>
                </span>
                <span className="v">{fmtDate(c.called_at.slice(0, 10))}</span>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function MyLeads() {
  const { notify } = useApp();
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    api(`/telecalling/leads${qs({ status })}`)
      .then(setData)
      .catch((e) => notify(e.message, 'error'));
  }, [status, notify]);

  return (
    <>
      <div className="chips wrap mb">
        <button className={`chip ${status === '' ? 'on' : ''}`} onClick={() => setStatus('')}>All</button>
        {Object.entries(STATUS_LABEL).map(([k, v]) => (
          <button key={k} className={`chip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{v}</button>
        ))}
      </div>
      {!data ? (
        <Loader />
      ) : data.items.length === 0 ? (
        <Empty icon={IconPhone} title="No leads here">Leads your admin gives you will appear here.</Empty>
      ) : (
        <div className="list">
          {data.items.map((l) => (
            <button key={l.id} className="li" style={{ textAlign: 'left' }} onClick={() => navigate(`/telecalling/leads/${l.id}`)}>
              <span className="ico sm"><IconPhone /></span>
              <div className="grow">
                <div className="li-t">{l.name} <span className={`badge ${STATUS_TONE[l.status]}`}>{STATUS_LABEL[l.status]}</span></div>
                <div className="li-s">{[l.company, l.phone].filter(Boolean).join(' · ') || '—'}</div>
                <div className="li-s">
                  {l.call_count} call{l.call_count === 1 ? '' : 's'}
                  {l.next_follow_up ? ` · follow up ${fmtDate(l.next_follow_up)}` : ''}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Inbox({ items, onChanged }) {
  const { notify } = useApp();
  const markAll = async () => {
    try {
      await api('/telecalling/notifications/read', { method: 'POST', body: {} });
      onChanged();
    } catch (e) {
      notify(e.message, 'error');
    }
  };
  if (!items.length) return <Empty icon={IconAlert} title="No messages">Messages from your admin appear here.</Empty>;
  return (
    <>
      <div className="row mb" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost sm" onClick={markAll}>Mark all as read</button>
      </div>
      <div className="list">
        {items.map((n) => (
          <div key={n.id} className="li" style={{ opacity: n.read_at ? 0.7 : 1 }}>
            <span className="ico sm"><IconAlert /></span>
            <div className="grow">
              <div className="li-t">{n.title || 'Message'} {!n.read_at && <span className="badge green">New</span>}</div>
              <div className="li-s" style={{ whiteSpace: 'normal' }}>{n.message}</div>
              <div className="li-s">{fmtDate(n.created_at?.slice(0, 10))}</div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
