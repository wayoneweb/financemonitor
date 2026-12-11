import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { Initials } from '../components/CategoryIcon';
import { IconSearch, IconPlus, IconUsers, IconEdit, IconPrinter } from '../components/Icons';
import { PARTY_TYPES, partyTypeLabel } from '../format';

const fields = [
  { name: 'name', label: 'Name', required: true },
  { name: 'type', label: 'Type', type: 'select', options: PARTY_TYPES, half: true },
  { name: 'phone', label: 'Phone', type: 'tel', half: true },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Parties() {
  const { money, notify, isAdmin } = useApp();
  const nav = useNavigate();
  const [parties, setParties] = useState(null);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => api('/parties').then(setParties).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const shown = (parties || []).filter((p) => (!type || p.type === type) && (!q || `${p.name} ${p.phone || ''}`.toLowerCase().includes(q.toLowerCase())));

  const save = async (f) => {
    if (editing.id) await api(`/parties/${editing.id}`, { method: 'PUT', body: f });
    else await api('/parties', { method: 'POST', body: f });
    notify('Saved');
    setEditing(null);
    load();
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${editing.name}? Existing entries are kept.`)) return;
    try {
      await api(`/parties/${editing.id}`, { method: 'DELETE' });
      notify('Deleted');
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const editBtn = (p) => (
    <button className="icon-btn sm ghost" onClick={(e) => (e.stopPropagation(), setEditing(p))} aria-label={`Edit ${p.name}`}><IconEdit /></button>
  );
  const statementBtn = (p) => (
    <button className="icon-btn sm ghost" title="Statement PDF" onClick={(e) => (e.stopPropagation(), window.open(`/print/party-history${qs({ party_id: p.id })}`, '_blank'))} aria-label={`Statement for ${p.name}`}><IconPrinter /></button>
  );

  return (
    <>
      <TopBar
        title="Parties"
        sub="Clients, vendors, staff, owner and lenders"
        back
        backTo="/settings"
        action={<button className="btn green only-desktop" onClick={() => setEditing({ name: '', type: 'client', phone: '', email: '', notes: '' })}><IconPlus /> New party</button>}
      />
      <div className="card">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="search field" style={{ maxWidth: 320 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="chips" style={{ padding: 0 }}>
            <button className={`chip ${!type ? 'on' : ''}`} style={{ padding: '5px 11px', fontSize: 12.5 }} onClick={() => setType('')}>All</button>
            {PARTY_TYPES.map((t) => (
              <button key={t.id} className={`chip ${type === t.id ? 'on' : ''}`} style={{ padding: '5px 11px', fontSize: 12.5 }} onClick={() => setType(t.id)}>{t.label}</button>
            ))}
          </div>
        </div>
        {!parties ? (
          <Loader />
        ) : (
          <DataTable exportName="Parties"
            rows={shown}
            onRowClick={(p) => nav(`/transactions?party_id=${p.id}`)}
            empty={<Empty icon={IconUsers} title="No parties found">People and companies you deal with appear here.</Empty>}
            columns={[
              { key: 'name', label: 'Name', render: (p) => <div className="cell"><Initials name={p.name} size="sm" /><div><div className="t-main">{p.name}</div>{p.email && <div className="t-sub">{p.email}</div>}</div></div> },
              { key: 'type', label: 'Type', render: (p) => <span className="badge plain">{partyTypeLabel(p.type)}</span> },
              { key: 'phone', label: 'Phone', render: (p) => p.phone || <span className="muted">—</span> },
              { key: 'rec', label: 'Received from', align: 'r', render: (p) => (p.received ? <span className="in bold">{money(p.received)}</span> : <span className="muted">—</span>) },
              { key: 'paid', label: 'Paid to', align: 'r', render: (p) => (p.paid ? <b>{money(p.paid)}</b> : <span className="muted">—</span>) },
              { key: 'x', label: '', align: 'r', exportable: false, render: (p) => <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>{statementBtn(p)}{editBtn(p)}</span> },
            ]}
            mobile={(p) => (
              <>
                <Initials name={p.name} />
                <div className="grow">
                  <div className="li-t ellipsis">{p.name}</div>
                  <div className="li-s ellipsis">{partyTypeLabel(p.type)}{p.phone && ` · ${p.phone}`}</div>
                </div>
                <div className="right small">
                  {p.received > 0 && <div className="bold num in">+{money(p.received)}</div>}
                  {p.paid > 0 && <div className="bold num">−{money(p.paid)}</div>}
                </div>
                {statementBtn(p)}
                {editBtn(p)}
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => setEditing({ name: '', type: 'client', phone: '', email: '', notes: '' })}><IconPlus /> Party</button>
      {editing && (
        <Sheet title={editing.id ? 'Edit party' : 'New party'} onClose={() => setEditing(null)}>
          <EntityForm fields={fields} initial={editing} onSubmit={save} onDelete={editing.id && isAdmin ? remove : undefined} />
        </Sheet>
      )}
    </>
  );
}
