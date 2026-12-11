import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconBriefcase, IconPlus, IconSearch, IconIn, IconOut, IconWallet } from '../components/Icons';
import { PROJECT_STATUS, statusLabel } from '../format';

export const projectFields = [
  { name: 'name', label: 'Project name', required: true },
  { name: 'client', label: 'Client', half: true },
  { name: 'location', label: 'Location', half: true },
  { name: 'budget', label: 'Contract value', type: 'number', half: true },
  { name: 'status', label: 'Status', type: 'select', options: PROJECT_STATUS, half: true },
  { name: 'start_date', label: 'Start date', type: 'date', half: true },
  { name: 'end_date', label: 'End date', type: 'date', half: true },
  { name: 'description', label: 'Description', type: 'textarea' },
  {
    name: 'include_in_company', type: 'checkbox',
    label: 'Include in WayOne Technologies company accounts',
    help: 'Ticked: this project’s income & expenses count in the company balance, dashboard and trial balance. Unticked: kept as separate books (e.g. partner / client-funded project).',
  },
];

export const BooksBadge = ({ p }) => (p.include_in_company === 0 || p.include_in_company === false ? <span className="badge warn">Separate books</span> : null);

export const statusBadge = (s) => <span className={`badge ${s === 'active' ? 'green' : s === 'on_hold' ? 'warn' : ''}`}>{statusLabel(s)}</span>;

export default function Projects() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [projects, setProjects] = useState(null);
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const adding = sp.get('new') === '1';
  const setAdding = (v) => setSp(v ? { new: '1' } : {}, { replace: true });

  const load = useCallback(() => api('/projects').then(setProjects).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const all = projects || [];
  const shown = all.filter((p) => (filter === 'all' || p.status === filter) && (!q || `${p.name} ${p.client || ''} ${p.location || ''}`.toLowerCase().includes(q.toLowerCase())));
  const count = (s) => all.filter((p) => s === 'all' || p.status === s).length;
  const tot = all.reduce((a, p) => ({ budget: a.budget + p.budget, income: a.income + p.income, expense: a.expense + p.expense }), { budget: 0, income: 0, expense: 0 });

  return (
    <>
      <TopBar
        title="Projects"
        sub={`${count('active')} active · ${all.length} total`}
        action={<button className="btn green only-desktop" onClick={() => setAdding(true)}><IconPlus /> New project</button>}
      />
      {!projects ? (
        <Loader />
      ) : (
        <>
          <div className="grid g2 g4-md">
            <Kpi label="Contract value" value={money(tot.budget)} hint="All projects" icon={IconBriefcase} />
            <Kpi label="Received" value={money(tot.income)} hint="Income from projects" icon={IconIn} iconTone="green" />
            <Kpi label="Spent" value={money(tot.expense)} hint="Project expenses" icon={IconOut} />
            <Kpi tone="green" label="Profit" value={money(tot.income - tot.expense)} hint="Received − spent" icon={IconWallet} />
          </div>

          <div className="card section">
            <div className="card-h" style={{ flexWrap: 'wrap' }}>
              <div className="seg">
                {[['active', 'Active'], ['on_hold', 'On hold'], ['completed', 'Completed'], ['all', 'All']].map(([id, l]) => (
                  <button key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{l} <span className="muted">{count(id)}</span></button>
                ))}
              </div>
              <div className="search field" style={{ maxWidth: 320 }}>
                <IconSearch />
                <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search projects or clients" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            <DataTable exportName="Projects"
              rows={shown}
              onRowClick={(p) => nav(`/projects/${p.id}`)}
              empty={<Empty icon={IconBriefcase} title="No projects" action={<button className="btn sm" onClick={() => setAdding(true)}>Add a project</button>}>Track money received and spent on each project.</Empty>}
              columns={[
                { key: 'name', label: 'Project', render: (p) => <div className="cell"><Initials name={p.name} size="sm" round={false} dark /><div><div className="t-main row" style={{ gap: 6 }}>{p.name} <BooksBadge p={p} /></div><div className="t-sub">{[p.client, p.location].filter(Boolean).join(' · ') || '—'}</div></div></div> },
                { key: 'st', label: 'Status', render: (p) => statusBadge(p.status) },
                { key: 'budget', label: 'Contract', align: 'r', render: (p) => (p.budget ? money(p.budget) : <span className="muted">—</span>) },
                { key: 'in', label: 'Received', align: 'r', render: (p) => <span className="in">{money(p.income)}</span> },
                { key: 'out', label: 'Spent', align: 'r', render: (p) => money(p.expense) },
                { key: 'net', label: 'Profit', align: 'r', render: (p) => <b className={p.income - p.expense >= 0 ? 'in' : 'danger'}>{money(p.income - p.expense)}</b> },
                {
                  key: 'col', label: 'Collected', width: 150,
                  render: (p) => (p.budget > 0 ? (
                    <div className="row" style={{ gap: 8 }}>
                      <div className="progress grow"><div style={{ width: `${Math.min(100, (p.income / p.budget) * 100)}%` }} /></div>
                      <span className="xs muted" style={{ width: 34 }}>{Math.round((p.income / p.budget) * 100)}%</span>
                    </div>
                  ) : <span className="muted xs">No contract value</span>),
                },
              ]}
              mobile={(p) => (
                <>
                  <Initials name={p.name} round={false} dark />
                  <div className="grow">
                    <div className="row between"><div className="li-t ellipsis">{p.name}</div>{statusBadge(p.status)}</div>
                    {!p.include_in_company && <BooksBadge p={p} />}
                    <div className="li-s">In {money.compact(p.income)} · Out {money.compact(p.expense)} · <b className={p.income - p.expense >= 0 ? 'in' : 'danger'}>Profit {money.compact(p.income - p.expense)}</b></div>
                    {p.budget > 0 && <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${Math.min(100, (p.income / p.budget) * 100)}%` }} /></div>}
                  </div>
                </>
              )}
            />
          </div>
        </>
      )}
      <button className="fab" onClick={() => setAdding(true)}><IconPlus /> Project</button>
      {adding && (
        <Sheet title="New project" onClose={() => setAdding(false)}>
          <EntityForm
            fields={projectFields}
            initial={{ name: '', client: '', location: '', budget: '', status: 'active', start_date: '', end_date: '', description: '', include_in_company: true }}
            submitLabel="Create project"
            onSubmit={async (f) => {
              const r = await api('/projects', { method: 'POST', body: f });
              notify('Project created');
              nav(`/projects/${r.id}`, { replace: true });
            }}
          />
        </Sheet>
      )}
    </>
  );
}
