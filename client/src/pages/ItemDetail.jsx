import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconEdit, IconTrash, IconScale, IconBoxes, IconArrowDownLeft, IconArrowUpRight } from '../components/Icons';
import { fmtDate, fmtQty } from '../format';
import { itemFields } from './Inventory';

const MOVE = {
  opening: { label: 'Opening', icon: IconBoxes },
  purchase: { label: 'Purchase', icon: IconArrowDownLeft },
  sale: { label: 'Sale', icon: IconArrowUpRight },
  adjustment: { label: 'Adjustment', icon: IconScale },
};

export default function ItemDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { money, notify, isAdmin } = useApp();
  const [it, setIt] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [itemCats, setItemCats] = useState([]);
  useEffect(() => {
    api('/item-categories').then(setItemCats).catch(() => {});
  }, []);

  const load = useCallback(() => api(`/items/${id}`).then(setIt).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const remove = async () => {
    if (!window.confirm('Delete this item? If it is used in bills it will be hidden instead.')) return;
    try {
      const r = await api(`/items/${id}`, { method: 'DELETE' });
      notify(r.deactivated ? 'Item hidden (used in bills)' : 'Item deleted');
      goBack(nav, '/items');
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!it)
    return (
      <>
        <TopBar title="Item" back backTo="/items" crumbs={[['Inventory', '/items'], ['…']]} />
        {error ? <div className="error">{error}</div> : <Loader />}
      </>
    );

  return (
    <>
      <TopBar
        title={it.name}
        sub={[it.sku, it.category, it.unit].filter(Boolean).join(' · ')}
        crumbs={[['Inventory', '/items'], [it.name]]}
        back
        backTo="/items"
        action={
          <>
            {isAdmin && <button className="btn danger only-desktop" onClick={remove}><IconTrash /></button>}
            <button className="btn ghost" onClick={() => setEditing(true)}><IconEdit /><span className="only-desktop">Edit</span></button>
            {it.track_stock && <button className="btn green" onClick={() => setAdjusting(true)}><IconScale /><span className="only-desktop">Adjust stock</span></button>}
          </>
        }
      />
      <div className="grid g2 g4-md">
        <Kpi tone={it.track_stock && it.stock <= 0 ? 'dark' : 'green'} label="In stock" value={it.track_stock ? `${fmtQty(it.stock)} ${it.unit}` : 'Not tracked'} hint={it.track_stock && it.stock <= it.reorder_level ? 'At / below reorder level' : 'On hand'} icon={IconBoxes} />
        <Kpi label="Stock value" value={it.track_stock ? money(it.stock * it.purchase_price) : '—'} hint="At purchase price" icon={IconScale} />
        <Kpi label="Purchase price" value={money(it.purchase_price)} hint={it.hsn ? `HSN ${it.hsn}` : 'Cost'} icon={IconArrowDownLeft} />
        <Kpi label="Sale price" value={money(it.sale_price)} hint={it.tax_rate ? `+ ${it.tax_rate}% GST` : 'No GST'} icon={IconArrowUpRight} iconTone="green" />
      </div>

      <div className="card section">
        <div className="card-h"><h3>Stock movements</h3><span className="sub">Latest first</span></div>
        <DataTable exportName="Stock movements" pdfHeading={it.name}
          rows={it.movements}
          empty={<Empty icon={IconScale}>No movements yet</Empty>}
          columns={[
            { key: 'date', label: 'Date', className: 'nowrap', render: (m) => fmtDate(m.date) },
            { key: 'type', label: 'Type', render: (m) => (MOVE[m.type]?.label || m.type) },
            { key: 'ref', label: 'Reference', render: (m) => m.ref_number || m.note || <span className="muted">—</span> },
            { key: 'rate', label: 'Rate', align: 'r', render: (m) => (m.rate ? money(m.rate) : '—') },
            { key: 'qty', label: 'In / out', align: 'r', render: (m) => <b className={m.qty >= 0 ? 'in' : ''}>{m.qty >= 0 ? '+' : '−'}{fmtQty(Math.abs(m.qty))}</b> },
          ]}
          mobile={(m) => {
            const Ico = MOVE[m.type]?.icon || IconScale;
            return (
              <>
                <span className={`ico sm ${m.qty >= 0 ? 'green' : ''}`}><Ico /></span>
                <div className="grow"><div className="li-t">{MOVE[m.type]?.label || m.type}</div><div className="li-s">{m.ref_number || m.note || fmtDate(m.date)}</div></div>
                <div className={`li-amt ${m.qty >= 0 ? 'in' : ''}`}>{m.qty >= 0 ? '+' : '−'}{fmtQty(Math.abs(m.qty))}</div>
              </>
            );
          }}
        />
      </div>

      {editing && (
        <Sheet title="Edit item" onClose={() => setEditing(false)}>
          <EntityForm
            fields={itemFields(false, itemCats)}
            initial={{ ...it, purchase_price: String(it.purchase_price), sale_price: String(it.sale_price), mrp: it.mrp != null ? String(it.mrp) : '', tax_rate: String(it.tax_rate), reorder_level: String(it.reorder_level), track_stock: !!it.track_stock }}
            onSubmit={async (f) => {
              await api(`/items/${id}`, { method: 'PUT', body: f });
              notify('Saved');
              setEditing(false);
              load();
            }}
            onDelete={isAdmin ? remove : undefined}
          />
        </Sheet>
      )}
      {adjusting && (
        <Sheet title="Adjust stock" onClose={() => setAdjusting(false)}>
          <AdjustForm item={it} onSubmit={async (body) => { await api(`/items/${id}/adjust`, { method: 'POST', body }); notify('Stock adjusted'); setAdjusting(false); load(); }} />
        </Sheet>
      )}
    </>
  );
}

function AdjustForm({ item, onSubmit }) {
  const [mode, setMode] = useState('set');
  const [qty, setQty] = useState(String(item.stock));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await onSubmit({ mode, qty, note });
        } catch (err) {
          setError(err.message);
          setBusy(false);
        }
      }}
    >
      {error && <div className="error">{error}</div>}
      <div className="field">
        <label>What happened?</label>
        <div className="seg full">
          <button type="button" className={mode === 'set' ? 'on' : ''} onClick={() => setMode('set')}>Set to count</button>
          <button type="button" className={mode === 'add' ? 'on g' : ''} onClick={() => setMode('add')}>Add</button>
          <button type="button" className={mode === 'remove' ? 'on k' : ''} onClick={() => setMode('remove')}>Remove</button>
        </div>
      </div>
      <div className="field">
        <label>{mode === 'set' ? 'Actual counted quantity' : 'Quantity'}</label>
        <input type="number" step="any" min="0" value={qty} onChange={(e) => setQty(e.target.value)} required autoFocus />
        <div className="help">Current on hand: <b>{fmtQty(item.stock)} {item.unit}</b></div>
      </div>
      <div className="field"><label>Reason</label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Stock count, damage, correction…" /></div>
      <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : 'Save adjustment'}</button>
    </form>
  );
}
