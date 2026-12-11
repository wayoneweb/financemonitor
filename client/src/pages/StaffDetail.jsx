import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import QRCode from '../components/QRCode';
import { IconEdit, IconTrash, IconPlus, IconLock, IconCheck, IconUser, IconClock, IconMonitor } from '../components/Icons';
import { attStatus, fmtDate, fmtDateTime, fmtTime, LEAVE_TYPES } from '../format';
import { staffFields, StaffAvatar, ProbationBadge } from './Staff';
import AttachmentsPanel from '../components/AttachmentsPanel';
import SalaryCard from '../components/SalaryCard';
import { roleLabel } from '../roles';

const leaveTone = (s) => (s === 'approved' ? 'green' : s === 'rejected' ? 'danger' : s === 'pending' ? 'warn' : '');
const LeaveBadge = ({ s }) => <span className={`badge ${leaveTone(s)}`}>{s[0].toUpperCase() + s.slice(1)}</span>;

export default function StaffDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin, can } = useApp();
  const [s, setS] = useState(null);
  const [projects, setProjects] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null); // edit | pin | task | qr
  const [pinResult, setPinResult] = useState(null);

  const load = useCallback(() => api(`/staff/${id}`).then(setS).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
    api('/staff?active=all').then((d) => setDesignations(d.designations || [])).catch(() => {});
  }, []);

  const resetPin = async (pin) => {
    const r = await api(`/staff/${id}/reset-pin`, { method: 'POST', body: { pin } });
    setSheet(null);
    setPinResult(r.pin);
    notify('PIN reset');
  };

  const remove = async () => {
    if (!window.confirm('Delete this staff member? If they have attendance they will be deactivated instead.')) return;
    try {
      const r = await api(`/staff/${id}`, { method: 'DELETE' });
      notify(r.deactivated ? 'Staff deactivated' : 'Staff deleted');
      goBack(nav, '/staff');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const decideLeave = async (lid, status) => {
    try {
      await api(`/leave-requests/${lid}/decide`, { method: 'POST', body: { status } });
      notify(`Leave ${status}`);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!s)
    return (
      <>
        <TopBar title="Staff" back backTo="/staff" crumbs={[['Staff', '/staff'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const appUrl = `${window.location.origin}/app`;
  const onDuty = s.today_in && !s.today_out;

  return (
    <>
      <TopBar
        crumbs={[['Staff', '/staff'], [s.name]]}
        back
        backTo="/staff"
        action={
          <>
            {isAdmin && <button className="btn danger only-desktop" onClick={remove}><IconTrash /></button>}
            <button className="btn ghost" onClick={() => setSheet('pin')}><IconLock /><span className="only-desktop">Reset PIN</span></button>
            <button className="btn ghost" onClick={() => setSheet('edit')}><IconEdit /><span className="only-desktop">Edit</span></button>
          </>
        }
      >
        <div className="row" style={{ gap: 12 }}>
          <StaffAvatar s={s} size="lg" />
          <h1>{s.name}</h1>
          {!s.active && <span className="badge danger">Inactive</span>}
          {onDuty && <span className="badge green">On duty</span>}
        </div>
        <div className="ph-sub">{s.designation || (s.staff_type === 'company' ? 'Company staff' : 'Project staff')}{s.project_name ? ` · ${s.project_name}` : ''} · {s.phone}</div>
      </TopBar>

      <div className="grid g2 g4-md">
        <Kpi tone="green" label="Present this month" value={s.month.present} hint={`${s.month.half} half · ${s.month.leave} leave`} icon={IconCheck} />
        <Kpi tone="dark" label="Absent this month" value={s.month.absent} hint="Days marked absent" icon={IconUser} />
        <Kpi label="Today" value={<span style={{ fontSize: 16 }}>{s.today_in ? fmtTime(s.today_in) : 'Not in'}</span>} hint={s.today_out ? `Out ${fmtTime(s.today_out)}` : onDuty ? 'On duty' : '—'} icon={IconClock} />
        <Kpi label="Salary" value={s.monthly_salary ? money(s.monthly_salary) : s.daily_wage ? `${money(s.daily_wage)}/day` : '—'} hint={s.join_date ? `Joined ${fmtDate(s.join_date)}` : ''} />
      </div>

      <div className="card section">
        <div className="card-h">
          <h3>Web portal login</h3>
          {isAdmin && (
            <button className="btn sm" onClick={() => nav(s.login ? `/users?user=${s.login.id}` : `/users?staff=${s.id}`)}>
              {s.login ? 'Manage login' : 'Create login'}
            </button>
          )}
        </div>
        {s.login ? (
          <div className="li">
            <div className="grow">
              <div className="li-t">@{s.login.username}</div>
              <div className="li-s">{roleLabel(s.login.role)} · sees only the screens and dashboards ticked for this login · signs in with @{s.login.username} or {s.phone}</div>
            </div>
            <span className={`badge ${s.login.active ? 'green' : 'danger'}`}>{s.login.active ? 'Active' : 'Disabled'}</span>
          </div>
        ) : (
          <div className="help">
            No web login yet. Create one (login ID and password) to let this person sign in to the web app. Their access follows the role and screens you tick. The staff app (phone and PIN above) is separate and only covers attendance, location and leave.
          </div>
        )}
      </div>

      {can('payroll') && <div className="section"><SalaryCard staffId={s.id} money={money} /></div>}

      <div className="layout-2-1 section">
        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Tasks</h3><button className="btn sm green" onClick={() => setSheet('task')}><IconPlus /> Assign task</button></div>
            {s.tasks.length === 0 ? (
              <Empty icon={IconCheck}>No tasks assigned</Empty>
            ) : (
              <div className="list">
                {s.tasks.map((t) => (
                  <div key={t.id} className="li">
                    <span className={`ico sm ${t.status === 'done' ? 'green' : ''}`}><IconCheck /></span>
                    <div className="grow">
                      <div className="li-t">{t.title}</div>
                      <div className="li-s">{[t.project_name, t.due_date && `due ${fmtDate(t.due_date, true)}`].filter(Boolean).join(' · ')}</div>
                    </div>
                    <span className={`badge ${t.status === 'done' ? 'green' : t.status === 'in_progress' ? 'warn' : ''}`}>{t.status === 'in_progress' ? 'In progress' : t.status === 'done' ? 'Done' : 'Pending'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-h"><h3>Recent attendance</h3><button className="link" onClick={() => nav(`/attendance?staff_id=${id}`)}>Open sheet</button></div>
            <DataTable exportName="Attendance" pdfHeading={s.name}
              rows={s.attendance.slice(0, 20)}
              empty={<Empty icon={IconClock}>No attendance yet</Empty>}
              columns={[
                { key: 'date', label: 'Date', render: (a) => fmtDate(a.date) },
                { key: 'st', label: 'Status', render: (a) => <span className={`badge ${attStatus(a.status).tone}`}>{attStatus(a.status).label}</span> },
                { key: 'in', label: 'In', render: (a) => (a.check_in_at ? fmtTime(a.check_in_at) : '—') },
                { key: 'out', label: 'Out', render: (a) => (a.check_out_at ? fmtTime(a.check_out_at) : '—') },
                { key: 'src', label: 'By', render: (a) => (a.source === 'staff' ? 'Self' : 'Office') },
              ]}
              mobile={(a) => (
                <>
                  <div className="grow"><div className="li-t">{fmtDate(a.date)}</div><div className="li-s">{a.check_in_at ? `${fmtTime(a.check_in_at)} – ${a.check_out_at ? fmtTime(a.check_out_at) : '…'}` : 'No times'}</div></div>
                  <span className={`badge ${attStatus(a.status).tone}`}>{attStatus(a.status).label}</span>
                </>
              )}
            />
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card-h"><h3>Employment</h3></div>
            <div className="card-b small">
              <div className="kv-row"><span className="k">Created</span><span className="v">{fmtDateTime(s.created_at) || '—'}</span></div>
              <div className="kv-row"><span className="k">Join date</span><span className="v">{s.join_date ? fmtDate(s.join_date) : '—'}</span></div>
              <div className="kv-row"><span className="k">Probation</span><span className="v"><ProbationBadge s={s} /></span></div>
              <div className="kv-row"><span className="k">Monthly salary</span><span className="v">{s.monthly_salary ? money(s.monthly_salary) : '—'}</span></div>
              <div className="kv-row"><span className="k">Daily wage</span><span className="v">{s.daily_wage ? money(s.daily_wage) : '—'}</span></div>
              <div className="kv-row"><span className="k">Approved leave ({new Date().getFullYear()})</span><span className="v">{s.leave_days_year || 0} days</span></div>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Certificates & letters</h3></div>
            <div className="card-b">
              <p className="small text-2" style={{ marginTop: 0 }}>Printed on the WayOne letterhead. The last working day is set when you write the letter.</p>
              <div className="btn-row">
                <button className="btn sm ghost" onClick={() => nav(`/letters/new?kind=experience&staff_id=${id}`)}>Experience certificate</button>
                <button className="btn sm ghost" onClick={() => nav(`/letters/new?kind=conduct&staff_id=${id}`)}>Conduct certificate</button>
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h3>Leave requests</h3></div>
            {s.leaves.length === 0 ? (
              <Empty icon={IconUser}>No leave requests</Empty>
            ) : (
              <div className="list">
                {s.leaves.map((l) => (
                  <div key={l.id} className="li" style={{ alignItems: 'flex-start' }}>
                    <div className="grow">
                      <div className="li-t">{fmtDate(l.from_date, true)}{l.to_date !== l.from_date ? ` – ${fmtDate(l.to_date, true)}` : ''} <span className="muted">({l.days}d)</span></div>
                      <div className="li-s">{LEAVE_TYPES.find((x) => x.id === l.type)?.label || l.type}{l.reason ? ` · ${l.reason}` : ''}</div>
                      {l.status === 'pending' && (
                        <div className="btn-row" style={{ marginTop: 8 }}>
                          <button className="btn sm green" onClick={() => decideLeave(l.id, 'approved')}>Approve</button>
                          <button className="btn sm ghost" onClick={() => decideLeave(l.id, 'rejected')}>Reject</button>
                        </div>
                      )}
                    </div>
                    <LeaveBadge s={l.status} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-h"><h3>Staff app access</h3></div>
            <div className="card-b center">
              <QRCode value={appUrl} size={180} />
              <p className="small text-2" style={{ marginTop: 10 }}>Staff scan this to open the app, then log in with phone <b>{s.phone}</b> and their PIN.</p>
              <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
                <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(appUrl).then(() => notify('Link copied'))}>Copy link</button>
                <button className="btn ghost sm" onClick={() => window.open(appUrl, '_blank')}><IconMonitor /> Open app</button>
              </div>
            </div>
          </div>
          <AttachmentsPanel entityType="staff" entityId={s.id} expiry title="Documents" hint="No documents yet. Add ID proof, offer letter, certificates or photos." />
          {s.address && <div className="card"><div className="card-h"><h3>Address</h3></div><div className="card-b small text-2" style={{ whiteSpace: 'pre-wrap' }}>{s.address}</div></div>}
        </div>
      </div>

      {sheet === 'edit' && (
        <Sheet title="Edit staff" onClose={() => setSheet(null)}>
          <EntityForm
            fields={staffFields(projects, designations)}
            initial={{ ...s, photo: s.photo || '', project_id: s.project_id || '', monthly_salary: s.monthly_salary || '', daily_wage: s.daily_wage || '', join_date: s.join_date || '', probation_months: s.probation_months || '', active: !!s.active }}
            onSubmit={async (f) => {
              await api(`/staff/${id}`, { method: 'PUT', body: f });
              notify('Saved');
              setSheet(null);
              load();
            }}
            onDelete={isAdmin ? remove : undefined}
          />
        </Sheet>
      )}
      {sheet === 'pin' && (
        <Sheet title="Reset app PIN" onClose={() => setSheet(null)}>
          <EntityForm
            fields={[{ name: 'pin', label: 'New PIN (4–6 digits)', help: 'Leave blank to auto-generate.' }]}
            initial={{ pin: '' }}
            submitLabel="Reset PIN"
            onSubmit={(f) => resetPin(f.pin)}
          />
        </Sheet>
      )}
      {sheet === 'task' && (
        <Sheet title="Assign task" onClose={() => setSheet(null)}>
          <EntityForm
            fields={[
              { name: 'title', label: 'Task', required: true },
              { name: 'description', label: 'Details', type: 'textarea' },
              { name: 'project_id', label: 'Project', type: 'select', half: true, placeholder: 'None', options: projects.map((p) => ({ id: p.id, label: p.name })) },
              { name: 'due_date', label: 'Due date', type: 'date', half: true },
            ]}
            initial={{ title: '', description: '', project_id: s.project_id || '', due_date: '' }}
            submitLabel="Assign"
            onSubmit={async (f) => {
              await api('/staff-tasks', { method: 'POST', body: { ...f, staff_id: id } });
              notify('Task assigned');
              setSheet(null);
              load();
            }}
          />
        </Sheet>
      )}
      {pinResult && (
        <Sheet title="New PIN" onClose={() => setPinResult(null)}>
          <div className="center" style={{ padding: '8px 0' }}>
            <p className="text-2 small">New PIN for <b>{s.name}</b> ({s.phone}):</p>
            <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: 6, margin: '12px 0' }}>{pinResult}</div>
            <button className="btn green block" onClick={() => setPinResult(null)}>Done</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
