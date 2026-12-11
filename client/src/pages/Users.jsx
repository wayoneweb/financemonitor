import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader } from '../components/TopBar';
import Sheet from '../components/Sheet';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconPlus, IconEdit, IconTrash } from '../components/Icons';
import { fmtDate } from '../format';
import { ROLES, MODULES, MODULE_KEYS, MODULE_GROUPS, roleLabel, presetPerms, DASHBOARD_SECTIONS } from '../roles';

/** A stored JSON list: null means "all" (not limited), otherwise the array */
function parseList(s) {
  if (s === null || s === undefined) return null;
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** The screens a login may use: the admin's full list, the stored custom list, or the role's preset */
function permsOf(u) {
  if (u.role === 'admin') return MODULE_KEYS.slice();
  const list = parseList(u.permissions) || [];
  if (u.role === 'custom' || list.length) return list;
  return presetPerms(u.role);
}

export default function Users() {
  const { notify, user: me } = useApp();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [users, setUsers] = useState(null);
  const [staff, setStaff] = useState([]);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => api('/users').then(setUsers).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
    api('/staff?active=all')
      .then((d) => setStaff(d.items || []))
      .catch(() => {});
  }, [load]);

  const open = useCallback((u) => setEditing({ ...u, password: '', active: !!u.active, perms: permsOf(u) }), []);

  // opened from a staff record: ?user=ID edits that login, ?staff=ID starts a new login linked to that staff member
  useEffect(() => {
    const uid = Number(params.get('user'));
    const sid = Number(params.get('staff'));
    if (!uid && !sid) return;
    if (!users || (sid && !staff.length)) return;
    if (uid) {
      const u = users.find((x) => x.id === uid);
      if (u) open(u);
    } else {
      const st = staff.find((x) => x.id === sid);
      if (st) setEditing({ name: st.name, username: '', role: 'data_entry', password: '', active: true, perms: presetPerms('data_entry'), staff_id: st.id });
    }
    setParams({}, { replace: true });
  }, [users, staff, params, open, setParams]);

  const newUser = () => setEditing({ name: '', username: '', role: 'data_entry', password: '', active: true, perms: presetPerms('data_entry'), staff_id: null });
  const takenStaff = (users || []).filter((u) => u.staff_id).map((u) => u.staff_id);

  return (
    <>
      <TopBar
        title="Users & logins"
        sub="Web-app logins: who can sign in and what they see"
        back
        backTo="/settings"
        action={<button className="btn green only-desktop" onClick={newUser}><IconPlus /> New user</button>}
      />
      <div className="card section">
        <div className="help" style={{ fontSize: 14, lineHeight: 1.6 }}>
          <b>Staff</b> are employee records: salary, attendance, leave, and the phone and PIN used in the staff app.
          <br />
          <b>Users</b> (this page) are web-app logins with a username and password. Each login sees only the screens, dashboards and projects ticked for it.
          To give a staff member web access, create a login here or from their staff record. The login is linked to that person.
        </div>
      </div>
      <div className="card">
        {!users ? (
          <Loader />
        ) : (
          <DataTable exportName="Users"
            rows={users}
            onRowClick={open}
            columns={[
              { key: 'name', label: 'Name', render: (u) => <div className="cell"><Initials name={u.name} size="sm" dark={u.role === 'admin'} /><div><div className="t-main">{u.name} {u.id === me.id && <span className="muted xs">(you)</span>}</div><div className="t-sub">@{u.username}{u.staff_name ? ` · staff: ${u.staff_name}` : ''}</div></div></div> },
              { key: 'role', label: 'Role', render: (u) => <span className={`badge ${u.role === 'admin' ? 'black' : ''}`}>{roleLabel(u.role)}</span> },
              { key: 'st', label: 'Status', render: (u) => (u.active ? <span className="badge green">Active</span> : <span className="badge danger">Disabled</span>) },
              { key: 'created', label: 'Created', render: (u) => fmtDate(u.created_at?.slice(0, 10)) },
              { key: 'x', label: '', align: 'r', render: () => <IconEdit className="muted" width={16} height={16} /> },
            ]}
            mobile={(u) => (
              <>
                <Initials name={u.name} dark={u.role === 'admin'} />
                <div className="grow">
                  <div className="li-t">{u.name} {u.id === me.id && <span className="xs muted">(you)</span>}</div>
                  <div className="li-s">@{u.username}{u.staff_name ? ` · ${u.staff_name}` : ''}</div>
                </div>
                {!u.active && <span className="badge danger">Disabled</span>}
                <span className={`badge ${u.role === 'admin' ? 'black' : ''}`}>{roleLabel(u.role)}</span>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={newUser}><IconPlus /> User</button>
      {editing && (
        <UserForm
          user={editing}
          staff={staff}
          takenStaff={takenStaff}
          isMe={editing.id === me.id}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); notify('User saved'); }}
          onDeleted={() => { setEditing(null); load(); notify('User deleted'); }}
          notify={notify}
        />
      )}
    </>
  );
}

function UserForm({ user, staff, takenStaff, isMe, onClose, onSaved, onDeleted, notify }) {
  const projectIds = parseList(user.project_ids);
  const widgetList = parseList(user.dashboard_widgets);
  const [f, setF] = useState({
    name: user.name || '',
    username: user.username || '',
    role: user.role || 'data_entry',
    password: '',
    active: user.active !== false,
    perms: user.perms || [],
    staff_id: user.staff_id ? String(user.staff_id) : '',
    limitProjects: projectIds !== null,
    projectIds: projectIds || [],
    widgetsAll: widgetList === null,
    widgets: widgetList || DASHBOARD_SECTIONS.map((s) => s.key),
  });
  const [projects, setProjects] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isNew = !user.id;

  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
  }, []);
  const toggleIn = (key, id) => setF((x) => ({ ...x, [key]: x[key].includes(id) ? x[key].filter((v) => v !== id) : [...x[key], id] }));
  const isAdminRole = f.role === 'admin';
  const roleInfo = ROLES.find((r) => r.id === f.role);

  // choosing a role fills in its preset screens (Custom keeps whatever is ticked)
  const setRole = (role) =>
    setF((x) => ({ ...x, role, perms: role === 'admin' ? MODULE_KEYS.slice() : role === 'custom' ? x.perms : presetPerms(role) }));
  // any change to a tick makes this a Custom login
  const setPerms = (perms) => setF((x) => ({ ...x, role: x.role === 'admin' ? 'admin' : 'custom', perms }));
  const toggleModule = (k) => setPerms(f.perms.includes(k) ? f.perms.filter((p) => p !== k) : [...f.perms, k]);
  const setGroup = (group, on) => {
    const keys = MODULES.filter((m) => m.group === group).map((m) => m.key);
    setPerms(on ? [...new Set([...f.perms, ...keys])] : f.perms.filter((p) => !keys.includes(p)));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!f.name.trim() || !f.username.trim()) return setError('Name and username are required');
    if (isNew && f.password.length < 6) return setError('Password must be at least 6 characters');
    setBusy(true);
    try {
      const body = {
        name: f.name,
        username: f.username,
        role: f.role,
        active: f.active,
        permissions: f.role === 'custom' ? f.perms : undefined,
        project_ids: f.role !== 'admin' && f.limitProjects ? f.projectIds : null,
        dashboard_widgets: f.widgetsAll ? null : f.widgets,
        staff_id: f.staff_id ? Number(f.staff_id) : null,
      };
      if (f.password) body.password = f.password;
      if (user.id) await api(`/users/${user.id}`, { method: 'PUT', body });
      else await api('/users', { method: 'POST', body });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete login for ${user.name}? The staff record stays.`)) return;
    try {
      await api(`/users/${user.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <Sheet title={isNew ? 'New user login' : 'Edit user login'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="error">{error}</div>}
        <div className="frow">
          <div className="field"><label>Full name <span className="req">*</span></label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
          <div className="field"><label>Login ID (username) <span className="req">*</span></label><input autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required /></div>
        </div>
        <div className="field">
          <label>Password {isNew && <span className="req">*</span>}</label>
          <input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder={isNew ? 'At least 6 characters' : 'Leave blank to keep current'} />
        </div>

        <div className="field">
          <label>Linked staff member</label>
          <select value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })}>
            <option value="">None (web login only)</option>
            {staff
              .filter((s) => !takenStaff.includes(s.id) || String(s.id) === f.staff_id)
              .map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.designation ? ` · ${s.designation}` : ''}{s.active ? '' : ' (inactive)'}</option>
              ))}
          </select>
          <div className="help">Connects this login to a staff record. If that staff member is made inactive, this login stops working.</div>
        </div>

        <div className="field">
          <label>Role preset</label>
          <select value={f.role} onChange={(e) => setRole(e.target.value)} disabled={isMe}>
            {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
          {roleInfo && <div className="help">{roleInfo.desc}. Ticks below can change it.</div>}
          {isMe && <div className="help">You cannot change your own role.</div>}
        </div>

        {isAdminRole ? (
          <div className="help">Administrators can use every screen and dashboard, and manage users.</div>
        ) : (
          <div className="field">
            <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <label>Screens this login can use</label>
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="btn sm ghost" onClick={() => setPerms(MODULE_KEYS.slice())}>Select all</button>
                <button type="button" className="btn sm ghost" onClick={() => setPerms([])}>Clear</button>
              </div>
            </div>
            {MODULE_GROUPS.map((group) => {
              const keys = MODULES.filter((m) => m.group === group).map((m) => m.key);
              const all = keys.every((k) => f.perms.includes(k));
              return (
                <div key={group} style={{ marginTop: 12 }}>
                  <div className="row between" style={{ marginBottom: 4 }}>
                    <span className="small" style={{ fontWeight: 600 }}>{group}</span>
                    <button type="button" className="btn sm ghost" onClick={() => setGroup(group, !all)}>{all ? 'None' : 'All'}</button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 6 }}>
                    {MODULES.filter((m) => m.group === group).map((m) => (
                      <label key={m.key} className="check">
                        <input type="checkbox" checked={f.perms.includes(m.key)} onChange={() => toggleModule(m.key)} /> {m.label}
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!isAdminRole && (
          <div className="field">
            <label>Projects this user can see</label>
            <div className="chips wrap">
              <button type="button" className={`chip ${!f.limitProjects ? 'on' : ''}`} onClick={() => setF({ ...f, limitProjects: false })}>All projects</button>
              <button type="button" className={`chip ${f.limitProjects ? 'on' : ''}`} onClick={() => setF({ ...f, limitProjects: true })}>Only selected projects</button>
            </div>
            {f.limitProjects && (
              <>
                <div className="chips wrap" style={{ marginTop: 8 }}>
                  {projects.length === 0 && <span className="help">No projects yet. Create a project first.</span>}
                  {projects.map((p) => {
                    const on = f.projectIds.includes(p.id);
                    return (
                      <button type="button" key={p.id} className={`chip ${on ? 'on' : ''}`} onClick={() => toggleIn('projectIds', p.id)}>
                        {on && <span aria-hidden="true">✓ </span>}
                        {p.name}
                      </button>
                    );
                  })}
                </div>
                <div className="help">
                  For the selected projects they can see and enter transactions, see the project and its dashboard figures, and edit the project. They cannot create projects, and loans, staff, reminders, invoices, stock and company reports stay hidden.
                </div>
              </>
            )}
          </div>
        )}

        <div className="field">
          <label>Dashboard sections shown</label>
          <label className="check"><input type="checkbox" checked={f.widgetsAll} onChange={(e) => setF({ ...f, widgetsAll: e.target.checked })} /> Show all sections</label>
          {!f.widgetsAll &&
            DASHBOARD_SECTIONS.map((s) => (
              <label key={s.key} className="check"><input type="checkbox" checked={f.widgets.includes(s.key)} onChange={() => toggleIn('widgets', s.key)} /> {s.label}</label>
            ))}
        </div>

        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} disabled={isMe} /> Login active (can sign in)</label>

        <div className="btn-row">
          {user.id && !isMe && <button type="button" className="btn danger" style={{ flex: '0 0 auto' }} onClick={remove} aria-label="Delete login"><IconTrash /></button>}
          <button className="btn green" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create login' : 'Save login'}</button>
        </div>
      </form>
    </Sheet>
  );
}
