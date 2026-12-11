import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import { useIsDesktop } from '../hooks';
import TopBar, { Loader, Empty } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import CategoryIcon from '../components/CategoryIcon';
import { IconPlus, IconEdit, IconTag, IconBoxes } from '../components/Icons';

export default function Categories() {
  const { notify, isAdmin } = useApp();
  const desktop = useIsDesktop();
  const [cats, setCats] = useState(null);
  const [kind, setKind] = useState('expense');
  const [editing, setEditing] = useState(null); // { ...cat } or { name:'', kind }

  const load = useCallback(() => api('/categories').then(setCats).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (f) => {
    if (editing.id) await api(`/categories/${editing.id}`, { method: 'PUT', body: f });
    else await api('/categories', { method: 'POST', body: { ...f, kind: editing.kind } });
    notify('Saved');
    setEditing(null);
    load();
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${editing.name}"? Entries using it become uncategorised.`)) return;
    try {
      await api(`/categories/${editing.id}`, { method: 'DELETE' });
      notify('Deleted');
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const Panel = ({ k }) => {
    const rows = (cats || []).filter((c) => c.kind === k);
    return (
      <div className="card">
        <div className="card-h">
          <h3>{k === 'income' ? 'Income categories' : 'Expense categories'}</h3>
          <button className="btn sm ghost" onClick={() => setEditing({ name: '', kind: k })}><IconPlus /> Add</button>
        </div>
        {rows.length === 0 ? (
          <Empty icon={IconTag}>No categories yet</Empty>
        ) : (
          <div className="list">
            {rows.map((c) => (
              <button key={c.id} className="li" onClick={() => setEditing(c)}>
                <CategoryIcon name={c.name} type={c.kind} size="sm" />
                <div className="grow"><div className="li-t">{c.name}</div>{c.kind === 'expense' && <div className="li-s">{c.exp_group === 'direct' ? 'Direct' : 'Indirect'}</div>}</div>
                <span className="badge plain">{c.usage} {c.usage === 1 ? 'entry' : 'entries'}</span>
                <IconEdit className="chev" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <TopBar title="Categories" sub="Heads used to classify income and expenses" back backTo="/settings" />
      {!cats ? (
        <Loader />
      ) : desktop ? (
        <div className="layout-1-1">
          <Panel k="expense" />
          <Panel k="income" />
        </div>
      ) : (
        <>
          <div className="seg full mb">
            <button className={kind === 'expense' ? 'on k' : ''} onClick={() => setKind('expense')}>Expense</button>
            <button className={kind === 'income' ? 'on g' : ''} onClick={() => setKind('income')}>Income</button>
          </div>
          <Panel k={kind} />
        </>
      )}
      <ItemCategories />

      {editing && (
        <Sheet title={editing.id ? 'Edit category' : `New ${editing.kind} category`} onClose={() => setEditing(null)}>
          <EntityForm
            fields={[
              { name: 'name', label: 'Category name', required: true },
              ...(editing.kind === 'expense'
                ? [{ name: 'exp_group', label: 'Expense type', type: 'select', options: [{ id: 'direct', label: 'Direct (cost of sales / projects)' }, { id: 'indirect', label: 'Indirect (overheads / admin)' }], help: 'Used to split the Profit & Loss into gross and net profit.' }]
                : []),
            ]}
            initial={{ name: editing.name, exp_group: editing.exp_group || 'indirect' }}
            onSubmit={save}
            onDelete={editing.id && isAdmin ? remove : undefined}
          />
        </Sheet>
      )}
    </>
  );
}

/** Stock item categories (Cables, Switches, Toner …) — used when creating stock items */
function ItemCategories() {
  const { notify } = useApp();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null); // { id?, name }

  const load = useCallback(() => api('/item-categories').then(setRows).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (f) => {
    if (editing.id) await api(`/item-categories/${editing.id}`, { method: 'PUT', body: f });
    else await api('/item-categories', { method: 'POST', body: f });
    notify('Saved');
    setEditing(null);
    load();
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${editing.name}"? Items in it stay, but become uncategorised.`)) return;
    try {
      await api(`/item-categories/${editing.id}`, { method: 'DELETE' });
      notify('Deleted');
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  return (
    <>
      <div className="card section">
        <div className="card-h">
          <h3>Stock item categories</h3>
          <button className="btn sm ghost" onClick={() => setEditing({ name: '' })}><IconPlus /> Add</button>
        </div>
        {!rows ? (
          <Loader />
        ) : rows.length === 0 ? (
          <Empty icon={IconBoxes}>No stock categories yet. Add one, for example Cables, Switches or Toner.</Empty>
        ) : (
          <div className="list">
            {rows.map((c) => (
              <button key={c.id} className="li" onClick={() => setEditing(c)}>
                <span className="ico sm"><IconBoxes /></span>
                <div className="grow"><div className="li-t">{c.name}</div></div>
                <span className="badge plain">{c.usage} {c.usage === 1 ? 'item' : 'items'}</span>
                <IconEdit className="chev" />
              </button>
            ))}
          </div>
        )}
      </div>
      {editing && (
        <Sheet title={editing.id ? 'Edit stock category' : 'New stock category'} onClose={() => setEditing(null)}>
          <EntityForm
            fields={[{ name: 'name', label: 'Category name', required: true, placeholder: 'e.g. Cables' }]}
            initial={{ name: editing.name }}
            submitLabel="Save"
            onSubmit={save}
            onDelete={editing.id ? remove : undefined}
          />
        </Sheet>
      )}
    </>
  );
}
