import { useCallback, useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import AttachmentsPanel, { StagedFiles } from '../components/AttachmentsPanel';
import DataTable from '../components/DataTable';
import { IconPlus, IconSearch, IconBuilding, IconScale, IconBriefcase } from '../components/Icons';
import { fmtDate } from '../format';

const CATS = ['Equipment', 'Vehicle', 'Computer', 'Furniture', 'Building', 'Tools', 'Machinery', 'Other'];

export default function Assets() {
  const { money, notify, isAdmin } = useApp();
  const [data, setData] = useState(null);
  const [projects, setProjects] = useState([]);
  const [scope, setScope] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [staged, setStaged] = useState([]); // photos chosen on a new asset, uploaded on save

  const openNew = () => {
    setStaged([]);
    setEditing(blank);
  };

  const load = useCallback(() => api(`/assets${qs({ scope, q })}`).then(setData).catch((e) => notify(e.message, 'error')), [scope, q, notify]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);
  useEffect(() => {
    api('/projects').then(setProjects).catch(() => {});
  }, []);

  const fields = [
    { name: 'name', label: 'Asset name', required: true },
    { name: 'category', label: 'Category', type: 'select', options: CATS.map((c) => ({ id: c, label: c })), half: true },
    { name: 'scope', label: 'Belongs to', type: 'select', options: [{ id: 'company', label: 'Company' }, { id: 'project', label: 'Project' }], half: true },
    { name: 'project_id', label: 'Project (if project asset)', type: 'select', placeholder: 'None', options: projects.map((p) => ({ id: p.id, label: p.name })) },
    { name: 'cost', label: 'Purchase cost', type: 'number', half: true, required: true },
    { name: 'purchase_date', label: 'Purchase date', type: 'date', half: true },
    { name: 'depreciation_rate', label: 'Depreciation % / year', type: 'number', half: true, help: 'Straight line; 0 = none' },
    { name: 'opening_depreciation', label: 'Depreciation already done', type: 'number', half: true },
    { name: 'funding', label: 'Paid by', type: 'select', placeholder: '—', options: ['cash', 'bank', 'loan', 'owner'].map((x) => ({ id: x, label: x[0].toUpperCase() + x.slice(1) })), half: true },
    { name: 'bank_account_id', label: 'Paid from account', type: 'account', modeField: 'funding', projectField: 'project_id', help: 'Only when paid by bank. Cash and loan or owner funding need no account.' },
    { name: 'supplier', label: 'Supplier', half: true },
    { name: 'serial_no', label: 'Serial / reg. no.', half: true },
    { name: 'status', label: 'Status', type: 'select', options: [{ id: 'in_use', label: 'In use' }, { id: 'sold', label: 'Sold' }, { id: 'scrapped', label: 'Scrapped' }], half: true },
    { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const blank = { name: '', category: 'Equipment', scope: 'company', project_id: '', cost: '', purchase_date: '', depreciation_rate: '', opening_depreciation: '', funding: '', bank_account_id: '', supplier: '', serial_no: '', status: 'in_use', notes: '' };
  const s = data?.summary;

  const save = async (f) => {
    if (editing.id) {
      await api(`/assets/${editing.id}`, { method: 'PUT', body: f });
    } else {
      const r = await api('/assets', { method: 'POST', body: f });
      let failed = 0;
      for (const file of staged) {
        try {
          await api('/attachments', { method: 'POST', body: { entity_type: 'asset', entity_id: r.id, filename: file.name, data: file.data } });
        } catch {
          failed++;
        }
      }
      if (failed) notify(`Asset saved, but ${failed} file(s) did not upload. Open it to add them again.`, 'error');
    }
    notify('Saved');
    setEditing(null);
    load();
  };
  const remove = async () => {
    if (!window.confirm('Delete this asset?')) return;
    await api(`/assets/${editing.id}`, { method: 'DELETE' });
    notify('Deleted');
    setEditing(null);
    load();
  };

  return (
    <>
      <TopBar title="Assets" sub="Company and project fixed assets" action={<button className="btn green only-desktop" onClick={() => openNew()}><IconPlus /> Add asset</button>} />
      {s && (
        <div className="grid g2 g4-md">
          <Kpi label="Assets" value={s.count} hint="In use" icon={IconBuilding} />
          <Kpi tone="green" label="Book value" value={money(s.book_value)} hint="After depreciation" icon={IconScale} />
          <Kpi label="Company assets" value={money(s.company)} icon={IconBuilding} onClick={() => setScope('company')} />
          <Kpi label="Project assets" value={money(s.project)} icon={IconBriefcase} onClick={() => setScope('project')} />
        </div>
      )}
      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="seg">
            {[['', 'All'], ['company', 'Company'], ['project', 'Project']].map(([id, l]) => (
              <button key={l} className={scope === id ? 'on' : ''} onClick={() => setScope(id)}>{l}</button>
            ))}
          </div>
          <div className="search field" style={{ maxWidth: 320 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search name, category, serial" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Assets"
            rows={data.items}
            onRowClick={(a) => setEditing({ ...a, project_id: a.project_id || '', cost: String(a.cost), depreciation_rate: a.depreciation_rate || '', opening_depreciation: a.opening_depreciation || '' })}
            empty={<Empty icon={IconBuilding} title="No assets" action={<button className="btn sm" onClick={() => openNew()}>Add asset</button>}>Record vehicles, equipment, computers and other owned items.</Empty>}
            columns={[
              { key: 'name', label: 'Asset', render: (a) => <div><div className="t-main">{a.name}</div><div className="t-sub">{[a.category, a.serial_no].filter(Boolean).join(' · ')}</div></div> },
              { key: 'scope', label: 'Belongs to', render: (a) => (a.scope === 'project' ? a.project_name || 'Project' : 'Company') },
              { key: 'date', label: 'Bought', className: 'nowrap', render: (a) => (a.purchase_date ? fmtDate(a.purchase_date) : '—') },
              { key: 'cost', label: 'Cost', align: 'r', render: (a) => money(a.cost) },
              { key: 'bv', label: 'Book value', align: 'r', render: (a) => <b>{money(a.book_value)}</b> },
              { key: 'st', label: 'Status', render: (a) => <span className={`badge ${a.status === 'in_use' ? 'green' : ''}`}>{a.status === 'in_use' ? 'In use' : a.status === 'sold' ? 'Sold' : 'Scrapped'}</span> },
            ]}
            mobile={(a) => (
              <>
                <span className="ico"><IconBuilding /></span>
                <div className="grow"><div className="li-t ellipsis">{a.name}</div><div className="li-s">{a.scope === 'project' ? a.project_name || 'Project' : 'Company'} · cost {money.compact(a.cost)}</div></div>
                <div className="li-amt">{money.compact(a.book_value)}</div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => openNew()}><IconPlus /> Asset</button>
      {editing && (
        <Sheet title={editing.id ? 'Edit asset' : 'Add asset'} onClose={() => setEditing(null)}>
          <EntityForm
            fields={fields}
            initial={editing}
            onSubmit={save}
            onDelete={editing.id && isAdmin ? remove : undefined}
            extra={
              editing.id ? (
                <div className="section"><AttachmentsPanel entityType="asset" entityId={editing.id} title="Photos & documents" hint="No photos yet. Add a photo of the asset, its bill or warranty card." /></div>
              ) : (
                <div className="section"><StagedFiles files={staged} setFiles={setStaged} /></div>
              )
            }
          />
        </Sheet>
      )}
    </>
  );
}
