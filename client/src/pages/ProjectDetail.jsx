import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import CategoryIcon from '../components/CategoryIcon';
import { CategoryBars } from '../components/Charts';
import { IconEdit, IconIn, IconOut, IconList, IconChevron, IconPlus, IconWallet, IconBriefcase, IconClock, IconUsers } from '../components/Icons';
import { AccountSheet, TransferSheet } from '../components/BankAccounts';
import ProjectInvoiceSetup from '../components/ProjectInvoiceSetup';
import { fmtDate } from '../format';
import { projectFields, statusBadge, BooksBadge } from './Projects';

export default function ProjectDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin } = useApp();
  const [p, setP] = useState(null);
  const [txs, setTxs] = useState([]);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState('expense');
  const [error, setError] = useState('');
  const [projectStaff, setProjectStaff] = useState(null);
  const [addingStaff, setAddingStaff] = useState(false);
  const [newPin, setNewPin] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [addingAccount, setAddingAccount] = useState(false);
  const [moving, setMoving] = useState(false);
  const [transfers, setTransfers] = useState([]);

  // project staff are people who work on this project but are not WayOne company staff
  const loadStaff = useCallback(() => {
    if (!isAdmin) return;
    api(`/staff${qs({ project_id: id, type: 'project' })}`)
      .then((d) => setProjectStaff(d.items))
      .catch(() => setProjectStaff([]));
  }, [id, isAdmin]);
  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const load = useCallback(async () => {
    try {
      const [proj, tx] = await Promise.all([api(`/projects/${id}`), api(`/transactions${qs({ project_id: id, limit: 15 })}`)]);
      setP(proj);
      setTxs(tx.items);
      api('/bank-accounts/picker')
        .then((d) => setAccounts(d.items))
        .catch(() => setAccounts([]));
      if (isAdmin)
        api(`/account-transfers${qs({ project_id: id })}`)
          .then((d) => setTransfers(d.items))
          .catch(() => setTransfers([]));
    } catch (e) {
      setError(e.message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (!p)
    return (
      <>
        <TopBar title="Project" back backTo="/projects" crumbs={[['Projects', '/projects'], ['Project']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  const net = p.income - p.expense;
  const mine = accounts.filter((a) => a.owner === 'project' && String(a.project_id) === String(id));
  const pending = p.budget > 0 ? Math.max(p.budget - p.income, 0) : null;
  const cats = p.byCategory.filter((c) => c.type === tab);

  const remove = async () => {
    if (!window.confirm('Delete this project? Its entries are kept but unlinked from the project.')) return;
    try {
      await api(`/projects/${id}`, { method: 'DELETE' });
      notify('Project deleted');
      goBack(nav, '/projects');
    } catch (e) {
      setError(e.message);
    }
  };

  const meta = [p.client, p.location].filter(Boolean).join(' · ');

  return (
    <>
      <TopBar
        crumbs={[['Projects', '/projects'], [p.name]]}
        back
        backTo="/projects"
        action={
          <>
            <button className="btn ghost" onClick={() => setEditing(true)}><IconEdit /><span className="only-desktop">Edit</span></button>
            <button className="btn green only-desktop" onClick={() => nav(`/transactions/new?type=income&project_id=${id}`)}><IconPlus /> Income</button>
            <button className="btn only-desktop" onClick={() => nav(`/transactions/new?type=expense&project_id=${id}`)}><IconPlus /> Expense</button>
          </>
        }
      >
        <div className="row" style={{ gap: 10 }}>
          <h1>{p.name}</h1>
          {statusBadge(p.status)}
          <BooksBadge p={p} />
        </div>
        <div className="ph-sub">
          {meta || 'No client set'}
          {p.start_date && ` · ${fmtDate(p.start_date)}${p.end_date ? ` – ${fmtDate(p.end_date)}` : ''}`}
        </div>
      </TopBar>

      <div className="grid g2 g5-lg">
        <Kpi label="Contract value" value={p.budget ? money(p.budget) : '—'} icon={IconBriefcase} />
        <Kpi label="Received" value={<span className="in">{money(p.income)}</span>} icon={IconIn} iconTone="green" />
        <Kpi label="Spent" value={money(p.expense)} icon={IconOut} />
        <Kpi tone={net >= 0 ? 'green' : 'dark'} label="Profit" value={money(net)} hint={p.income > 0 ? `${Math.round((net / p.income) * 100)}% margin` : 'No income yet'} icon={IconWallet} />
        <Kpi label="Pending to collect" value={pending === null ? '—' : money(pending)} hint={p.budget > 0 ? `${Math.round(Math.min(100, (p.income / p.budget) * 100))}% collected` : 'Set a contract value'} icon={IconClock} />
      </div>

      {isAdmin && <ProjectInvoiceSetup project={p} onChanged={load} />}

      <div className="card section">
        <div className="card-h">
          <h3>Project bank accounts</h3>
          <div className="btn-row">
            {isAdmin && mine.length > 0 && <button className="btn sm ghost" onClick={() => setMoving(true)}>Move money in</button>}
            <button className="btn sm green" onClick={() => setAddingAccount(true)}><IconPlus /> Add account</button>
          </div>
        </div>
        <div className="card-b">
          {mine.length === 0 ? (
            <div className="small muted">
              No bank account for this project yet. Add its account so the project's money is kept apart from WayOne's master accounts.
            </div>
          ) : (
            mine.map((a) => (
              <div key={a.id} className="kv-row">
                <span className="k">{a.name}{a.bank_name ? ` · ${a.bank_name}` : ''} {a.account_masked}{!a.active && ' (inactive)'}</span>
                <span className="v">{money(a.balance)}</span>
              </div>
            ))
          )}
          <p className="xs muted" style={{ marginBottom: 0 }}>
            Payments from an account reduce its balance and money received increases it. Money WayOne moves in is a transfer, not an expense.
          </p>
          {transfers.length > 0 && (
            <>
              <div className="xs muted bold" style={{ marginTop: 12 }}>Recent transfers</div>
              {transfers.slice(0, 5).map((x) => (
                <div key={x.id} className="kv-row">
                  <span className="k">{fmtDate(x.date)} · {x.from_name} → {x.to_name}{x.description ? ` · ${x.description}` : ''}</span>
                  <span className="v">{money(x.amount)}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {moving && (
        <TransferSheet
          accounts={accounts.filter((a) => a.active)}
          presetToId={mine[0]?.id || ''}
          presetProjectId={id}
          onClose={() => setMoving(false)}
          onDone={() => {
            setMoving(false);
            load();
          }}
        />
      )}

      {addingAccount && (
        <AccountSheet
          presetProjectId={id}
          onClose={() => setAddingAccount(false)}
          onSaved={() => {
            setAddingAccount(false);
            load();
          }}
        />
      )}

      <div className="btn-row only-mobile section">
        <button className="btn green" onClick={() => nav(`/transactions/new?type=income&project_id=${id}`)}><IconIn /> Income</button>
        <button className="btn" onClick={() => nav(`/transactions/new?type=expense&project_id=${id}`)}><IconOut /> Expense</button>
      </div>

      <div className="layout-2-1 section">
        <div className="card">
          <div className="card-h">
            <h3>Project entries</h3>
            <Link className="link" to={`/transactions?project_id=${id}`}>All {p.tx_count} entries <IconChevron width={15} height={15} /></Link>
          </div>
          <DataTable exportName="Project entries" pdfHeading={p.name}
            rows={txs}
            onRowClick={(t) => nav(`/transactions/${t.id}`)}
            empty={<Empty icon={IconList}>No entries for this project yet.</Empty>}
            columns={[
              { key: 'date', label: 'Date', className: 'nowrap', render: (t) => fmtDate(t.date) },
              { key: 'desc', label: 'Description', render: (t) => <div className="cell"><CategoryIcon name={t.category_name} type={t.type} size="sm" /><div><div className="t-main">{t.description || t.category_name || '—'}</div><div className="t-sub">{t.category_name}</div></div></div> },
              { key: 'party', label: 'Party', render: (t) => t.party_name || <span className="muted">—</span> },
              { key: 'in', label: 'In', align: 'r', render: (t) => (t.type === 'income' ? <b className="in">{money(t.amount)}</b> : '') },
              { key: 'out', label: 'Out', align: 'r', render: (t) => (t.type === 'expense' ? <b>{money(t.amount)}</b> : '') },
            ]}
            mobile={(t) => (
              <>
                <CategoryIcon name={t.category_name} type={t.type} />
                <div className="grow">
                  <div className="li-t ellipsis">{t.description || t.category_name || '—'}</div>
                  <div className="li-s ellipsis">{[t.category_name, t.party_name].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="right">
                  <div className={`li-amt ${t.type === 'income' ? 'in' : ''}`}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</div>
                  <div className="li-s">{fmtDate(t.date, true)}</div>
                </div>
              </>
            )}
          />
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-h">
              <h3>Breakdown</h3>
              <div className="seg">
                <button className={tab === 'expense' ? 'on k' : ''} onClick={() => setTab('expense')}>Spending</button>
                <button className={tab === 'income' ? 'on g' : ''} onClick={() => setTab('income')}>Income</button>
              </div>
            </div>
            <div className="card-b">
              {cats.length ? <CategoryBars items={cats} money={money} type={tab} /> : <Empty>No {tab === 'income' ? 'income' : 'expenses'} yet</Empty>}
            </div>
          </div>
          {p.description && (
            <div className="card">
              <div className="card-h"><h3>About</h3></div>
              <div className="card-b small text-2" style={{ whiteSpace: 'pre-wrap' }}>{p.description}</div>
            </div>
          )}
        </div>
      </div>

      {isAdmin && (
        <div className="card section">
          <div className="card-h" style={{ flexWrap: 'wrap' }}>
            <div>
              <h3>Project staff</h3>
              <div className="xs muted">Not WayOne company staff. Each person logs in to the staff app with their phone and PIN.</div>
            </div>
            <button className="btn sm green" onClick={() => setAddingStaff(true)}><IconPlus /> Add staff</button>
          </div>
          <DataTable exportName="Project staff" pdfHeading={p.name}
            rows={projectStaff || []}
            onRowClick={(s) => nav(`/staff/${s.id}`)}
            empty={<Empty icon={IconUsers} title="No project staff yet">Add the people who work on this project.</Empty>}
            columns={[
              { key: 'name', label: 'Name', render: (s) => <div><div className="t-main">{s.name}</div><div className="t-sub">{s.designation || 'Project staff'}</div></div> },
              { key: 'phone', label: 'App login (phone)', render: (s) => s.phone },
              { key: 'sal', label: 'Monthly salary', align: 'r', render: (s) => (s.monthly_salary ? money(s.monthly_salary) : <span className="muted">—</span>) },
            ]}
            mobile={(s) => (
              <>
                <div className="grow">
                  <div className="li-t ellipsis">{s.name}</div>
                  <div className="li-s">{s.phone} · {s.designation || 'Project staff'}</div>
                </div>
              </>
            )}
          />
        </div>
      )}

      {addingStaff && (
        <Sheet title="Add project staff" onClose={() => setAddingStaff(false)}>
          <p className="small text-2" style={{ marginTop: 0 }}>For people working on <b>{p.name}</b>. Enter the phone number they will use to log in to the staff app.</p>
          <EntityForm
            fields={[
              { name: 'name', label: 'Name', required: true, half: true },
              { name: 'designation', label: 'Designation', placeholder: 'Telecaller, Site engineer…', half: true },
              { name: 'phone', label: 'Phone (app login)', required: true, half: true },
              { name: 'pin', label: 'App PIN (4–6 digits)', half: true, help: 'Leave blank to auto-generate' },
              { name: 'monthly_salary', label: 'Monthly salary (₹, optional)', type: 'number', half: true },
            ]}
            initial={{ name: '', designation: '', phone: '', pin: '', monthly_salary: '' }}
            submitLabel="Add staff"
            onSubmit={async (f) => {
              const r = await api('/staff', { method: 'POST', body: { ...f, staff_type: 'project', project_id: Number(id), active: true } });
              setAddingStaff(false);
              setNewPin({ name: f.name, phone: f.phone, pin: r.pin });
              loadStaff();
            }}
          />
        </Sheet>
      )}
      {newPin && (
        <Sheet title="App login created" onClose={() => setNewPin(null)}>
          <p className="text-2 small">Give this to <b>{newPin.name}</b>. They open the staff app and log in with:</p>
          <div className="kv-row"><span className="k">Open</span><span className="v"><a href="/app" target="_blank" rel="noreferrer">{window.location.origin}/app</a></span></div>
          <div className="kv-row"><span className="k">Phone</span><span className="v">{newPin.phone}</span></div>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: 6, margin: '12px 0' }}>{newPin.pin}</div>
          <p className="xs muted mb-s">The PIN is shown only now. To change it later, open the person on the Staff page and reset the PIN.</p>
          <button className="btn green block" onClick={() => setNewPin(null)}>Done</button>
        </Sheet>
      )}

      {editing && (
        <Sheet title="Edit project" onClose={() => setEditing(false)}>
          <EntityForm
            fields={projectFields}
            initial={{ ...p, budget: p.budget ? String(p.budget) : '', start_date: p.start_date || '', end_date: p.end_date || '', include_in_company: !!p.include_in_company }}
            onSubmit={async (f) => {
              await api(`/projects/${id}`, { method: 'PUT', body: f });
              notify('Project updated');
              setEditing(false);
              load();
            }}
            onDelete={isAdmin ? remove : undefined}
          />
        </Sheet>
      )}
    </>
  );
}
