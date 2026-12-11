import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconPlus, IconSearch, IconUsers, IconUser, IconClock, IconCheck } from '../components/Icons';
import { attStatus, fmtDate, fmtDateTime, fmtTime, today } from '../format';

export const staffFields = (projects, designations = []) => [
  { name: 'photo', label: 'Staff photo', type: 'photo', help: 'Optional. Shown on the staff list and profile.' },
  { name: 'name', label: 'Full name', required: true },
  { name: 'phone', label: 'Phone (staff app login)', required: true, half: true },
  { name: 'designation', label: 'Job role / designation', half: true, suggest: designations, placeholder: 'Pick or type a new role', help: 'Type any job role. Roles you save here appear as suggestions next time.' },
  { name: 'staff_type', label: 'Type', type: 'select', half: true, options: [{ id: 'company', label: 'Company staff' }, { id: 'project', label: 'Project staff' }] },
  { name: 'project_id', label: 'Project', type: 'select', half: true, placeholder: 'None', options: projects.map((p) => ({ id: p.id, label: p.name })) },
  { name: 'monthly_salary', label: 'Monthly salary', type: 'number', half: true },
  { name: 'daily_wage', label: 'Daily wage', type: 'number', half: true },
  { name: 'join_date', label: 'Join date', type: 'date', half: true },
  { name: 'probation_months', label: 'Probation (months)', type: 'number', half: true, placeholder: '0 = no probation', help: 'Probation runs from the join date.' },
  { name: 'email', label: 'Email', type: 'email', half: true },
  { name: 'address', label: 'Address', type: 'textarea' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
  { name: 'active', label: 'Active (can log in to the app)', type: 'checkbox' },
];

export const StaffStatus = ({ s }) => {
  if (s.today_in && !s.today_out) return <span className="badge green">On duty</span>;
  if (s.today_status) {
    const st = attStatus(s.today_status);
    return <span className={`badge ${st.tone}`}>{st.label}</span>;
  }
  return <span className="badge">Not marked</span>;
};

/** Photo if the staff member has one, otherwise initials */
export const StaffAvatar = ({ s, size = '' }) =>
  s.photo ? (
    <img src={s.photo} alt="" className={`ico ${size} round`} style={{ objectFit: 'cover', padding: 0 }} />
  ) : (
    <Initials name={s.name} size={size} />
  );

export const ProbationBadge = ({ s }) => {
  if (!s.probation_months) return <span className="muted">None</span>;
  if (!s.probation_end) return <span className="badge">{s.probation_months} mo · needs join date</span>;
  const onIt = s.probation_end >= today();
  return <span className={`badge ${onIt ? 'warn' : 'green'}`}>{onIt ? `Till ${fmtDate(s.probation_end, true)}` : 'Completed'}</span>;
};

export default function Staff() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [projects, setProjects] = useState([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [adding, setAdding] = useState(false);
  const [newPin, setNewPin] = useState(null);

  const load = useCallback(() => api(`/staff${qs({ q, type })}`).then(setData).catch((e) => notify(e.message, 'error')), [q, type, notify]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
  }, []);

  const s = data?.summary;
  const blank = { photo: '', name: '', phone: '', designation: '', staff_type: 'company', project_id: '', monthly_salary: '', daily_wage: '', join_date: '', probation_months: '', email: '', address: '', notes: '', active: true, pin: '' };

  return (
    <>
      <TopBar
        title="Staff"
        sub="Company & project staff"
        action={<button className="btn green only-desktop" onClick={() => setAdding(true)}><IconPlus /> Add staff</button>}
      />
      {s && (
        <div className="grid g2 g4-md">
          <Kpi label="Staff" value={s.total} hint={`${s.company} company · ${s.project} project`} icon={IconUsers} />
          <Kpi tone="green" label="Present today" value={s.present} hint="Marked present / half day" icon={IconCheck} />
          <Kpi tone="dark" label="On duty now" value={s.on_duty} hint="Checked in, not out" icon={IconClock} onClick={() => nav('/team-locations')} />
          <Kpi label="Attendance" value="Open" hint="Day sheet & marking" icon={IconUser} onClick={() => nav('/attendance')} />
        </div>
      )}

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="seg">
            {[['', 'All'], ['company', 'Company'], ['project', 'Project']].map(([id, l]) => (
              <button key={l} className={type === id ? 'on' : ''} onClick={() => setType(id)}>{l}</button>
            ))}
          </div>
          <div className="search field" style={{ maxWidth: 320 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search name, phone, role" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Staff"
            rows={data.items}
            onRowClick={(r) => nav(`/staff/${r.id}`)}
            empty={<Empty icon={IconUsers} title="No staff yet" action={<button className="btn sm" onClick={() => setAdding(true)}>Add staff</button>}>Add staff to track attendance, tasks and leave.</Empty>}
            columns={[
              { key: 'name', label: 'Name', render: (r) => <div className="cell"><StaffAvatar s={r} size="sm" /><div><div className="t-main">{r.name}</div><div className="t-sub">{r.designation || (r.staff_type === 'company' ? 'Company staff' : 'Project staff')}</div></div></div> },
              { key: 'phone', label: 'Phone', render: (r) => r.phone },
              { key: 'project', label: 'Project', render: (r) => r.project_name || <span className="muted">—</span> },
              { key: 'created', label: 'Created', className: 'nowrap', render: (r) => <span className="small">{fmtDateTime(r.created_at) || '—'}</span> },
              { key: 'monthly', label: 'Monthly salary', align: 'r', className: 'nowrap', render: (r) => (r.monthly_salary ? money(r.monthly_salary) : <span className="muted">—</span>) },
              { key: 'daily', label: 'Daily wage', align: 'r', className: 'nowrap', render: (r) => (r.daily_wage ? money(r.daily_wage) : <span className="muted">—</span>) },
              { key: 'leave', label: 'Approved leave (this year)', align: 'r', className: 'nowrap', render: (r) => (r.leave_days_year ? `${r.leave_days_year} days` : <span className="muted">0</span>) },
              { key: 'prob', label: 'Probation', render: (r) => <ProbationBadge s={r} /> },
              { key: 'in', label: 'In', render: (r) => (r.today_in ? fmtTime(r.today_in) : <span className="muted">—</span>) },
              { key: 'out', label: 'Out', render: (r) => (r.today_out ? fmtTime(r.today_out) : <span className="muted">—</span>) },
              { key: 'st', label: 'Today', render: (r) => <StaffStatus s={r} /> },
            ]}
            mobile={(r) => (
              <>
                <StaffAvatar s={r} />
                <div className="grow">
                  <div className="row between"><div className="li-t ellipsis">{r.name}</div><StaffStatus s={r} /></div>
                  <div className="li-s">{r.phone} · {r.designation || (r.staff_type === 'company' ? 'Company' : 'Project')}</div>
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => setAdding(true)}><IconPlus /> Staff</button>

      {adding && (
        <Sheet title="Add staff member" onClose={() => setAdding(false)}>
          <p className="small text-2" style={{ marginTop: 0 }}>They log in to the staff app with their phone number and a PIN. Leave the PIN blank to auto-generate one.</p>
          <EntityForm
            fields={[...staffFields(projects, data?.designations || []), { name: 'pin', label: 'App PIN (4–6 digits)', help: 'Share this with the staff member for first login.' }]}
            initial={blank}
            submitLabel="Create staff"
            onSubmit={async (f) => {
              const r = await api('/staff', { method: 'POST', body: f });
              setAdding(false);
              setNewPin({ name: f.name, phone: f.phone, pin: r.pin });
              load();
            }}
          />
        </Sheet>
      )}
      {newPin && (
        <Sheet title="Staff created" onClose={() => setNewPin(null)}>
          <div className="center" style={{ padding: '8px 0 4px' }}>
            <div className="ico green lg round" style={{ margin: '0 auto 12px' }}><IconCheck /></div>
            <h3>{newPin.name} added</h3>
            <p className="text-2 small">Give these login details to the staff member for the staff app:</p>
            <div className="card card-b" style={{ maxWidth: 280, margin: '12px auto', background: 'var(--surface-2)' }}>
              <div className="kv-row"><span className="k">Phone</span><span className="v">{newPin.phone}</span></div>
              <div className="kv-row"><span className="k">PIN</span><span className="v" style={{ fontSize: 20, letterSpacing: 2 }}>{newPin.pin}</span></div>
            </div>
            <button className="btn green block" onClick={() => setNewPin(null)}>Done</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
