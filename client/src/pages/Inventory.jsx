import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import DataTable from '../components/DataTable';
import { IconPlus, IconSearch, IconBoxes, IconScale, IconAlert, IconArrowDownLeft } from '../components/Icons';
import { fmtQty } from '../format';

// units offered by default; any unit typed on an item is offered next time too
export const DEFAULT_UNITS = ['nos', 'pcs', 'set', 'pair', 'kg', 'g', 'litre', 'ml', 'metre', 'ft', 'box', 'pack', 'roll', 'bag', 'bottle', 'carton', 'dozen', 'hour', 'day', 'job', 'licence', 'unit'];

export const itemFields = (isNew, categories = [], units = DEFAULT_UNITS) => [
  { name: 'item_type', label: 'Type', type: 'select', half: true, options: [{ id: 'goods', label: 'Goods (stock item)' }, { id: 'service', label: 'Service (no stock)' }] },
  { name: 'name', label: 'Item name', required: true },
  { name: 'hsn', label: 'HSN code', half: true },
  { name: 'sku', label: 'Item code / barcode', half: true, scan: true, placeholder: 'Type or scan', help: 'Scan with a barcode reader, or type your own code. Invoices can add the item by this code.' },
  { name: 'category', label: 'Category', half: true, suggest: categories.map((c) => c.name), placeholder: 'Pick, or type a new one', help: 'A new category is saved for next time.' },
  { name: 'unit', label: 'Unit', half: true, suggest: units, placeholder: 'Pick or type' },
  { name: 'purchase_price', label: 'Purchase price', type: 'number', half: true },
  { name: 'sale_price', label: 'Sale price', type: 'number', half: true },
  { name: 'mrp', label: 'M.R.P. (optional)', type: 'number', half: true, placeholder: 'Printed price on the pack' },
  { name: 'tax_rate', label: 'GST %', type: 'number', half: true },
  { name: 'reorder_level', label: 'Low-stock alert at', type: 'number', half: true },
  ...(isNew ? [{ name: 'opening_stock', label: 'Opening stock qty', type: 'number', half: true }] : []),
  { name: 'track_stock', label: 'Track stock for this item', type: 'checkbox', help: 'Goods you count. Services are never stock-tracked.' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export default function Inventory() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [low, setLow] = useState(false);
  const [editing, setEditing] = useState(null);
  const [itemCats, setItemCats] = useState([]);
  const unitOptions = [...new Set([...DEFAULT_UNITS, ...(data?.items || []).map((i) => i.unit).filter(Boolean)])];
  useEffect(() => {
    api('/item-categories').then(setItemCats).catch(() => {});
  }, []);

  const load = useCallback(() => api(`/items${qs({ q, low: low ? 1 : '' })}`).then(setData).catch((e) => notify(e.message, 'error')), [q, low, notify]);
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const save = async (f) => {
    if (editing.id) await api(`/items/${editing.id}`, { method: 'PUT', body: f });
    else await api('/items', { method: 'POST', body: f });
    notify('Saved');
    setEditing(null);
    load();
  };

  const blank = { item_type: 'goods', name: '', sku: '', category: '', unit: 'nos', hsn: '', purchase_price: '', sale_price: '', tax_rate: '18', reorder_level: '', opening_stock: '', track_stock: true, notes: '' };
  const s = data?.summary;

  return (
    <>
      <TopBar
        title="Inventory"
        sub="Stock items, purchase & sale prices"
        action={<button className="btn green only-desktop" onClick={() => setEditing(blank)}><IconPlus /> New item</button>}
      />
      {s && (
        <div className="grid g2 g4-md">
          <Kpi label="Items" value={s.count} hint="Active items" icon={IconBoxes} />
          <Kpi tone="green" label="Stock value (cost)" value={money(s.stock_value)} hint="Qty × purchase price" icon={IconScale} />
          <Kpi label="Stock value (sale)" value={money(s.sale_value)} hint="Qty × sale price" icon={IconArrowDownLeft} />
          <Kpi tone={s.low ? 'dark' : ''} label="Low / out of stock" value={s.low} hint={`${s.out} out of stock`} icon={IconAlert} iconTone={s.low ? 'warn' : ''} onClick={() => setLow(true)} />
        </div>
      )}

      <div className="card section">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="seg">
            <button className={!low ? 'on' : ''} onClick={() => setLow(false)}>All items</button>
            <button className={low ? 'on' : ''} onClick={() => setLow(true)}>Low stock</button>
          </div>
          <div className="search field" style={{ maxWidth: 340 }}>
            <IconSearch />
            <input className="input" style={{ minHeight: 38, height: 38 }} placeholder="Search name, code, category" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Stock items"
            rows={data.items}
            onRowClick={(it) => nav(`/items/${it.id}`)}
            empty={<Empty icon={IconBoxes} title="No items" action={<button className="btn sm" onClick={() => setEditing(blank)}>Add item</button>}>Add the products you buy and sell.</Empty>}
            columns={[
              { key: 'name', label: 'Item', render: (it) => <div><div className="t-main">{it.name}</div><div className="t-sub">{[it.item_type === 'service' ? 'Service' : null, it.sku, it.category].filter(Boolean).join(' · ')}</div></div> },
              { key: 'pp', label: 'Purchase', align: 'r', render: (it) => money(it.purchase_price) },
              { key: 'sp', label: 'Sale', align: 'r', render: (it) => money(it.sale_price) },
              { key: 'gst', label: 'GST', align: 'r', render: (it) => (it.tax_rate ? `${it.tax_rate}%` : '—') },
              {
                key: 'stock', label: 'In stock', align: 'r',
                render: (it) => (!it.track_stock ? <span className="muted">Not tracked</span> : <b className={it.stock <= 0 ? 'danger' : it.stock <= it.reorder_level ? 'warn' : ''}>{fmtQty(it.stock)} {it.unit}</b>),
              },
              { key: 'val', label: 'Value', align: 'r', render: (it) => (it.track_stock ? money(it.stock * it.purchase_price) : '—') },
            ]}
            mobile={(it) => (
              <>
                <span className="ico"><IconBoxes /></span>
                <div className="grow">
                  <div className="li-t ellipsis">{it.name}</div>
                  <div className="li-s">{money(it.sale_price)} sale · {it.sku || 'no code'}</div>
                </div>
                <div className="right">
                  {it.track_stock ? <div className={`li-amt ${it.stock <= 0 ? 'danger' : it.stock <= it.reorder_level ? 'warn' : ''}`}>{fmtQty(it.stock)} {it.unit}</div> : <span className="xs muted">Not tracked</span>}
                </div>
              </>
            )}
          />
        )}
      </div>
      <button className="fab" onClick={() => setEditing(blank)}><IconPlus /> Item</button>
      {editing && (
        <Sheet title={editing.id ? 'Edit item' : 'New item'} onClose={() => setEditing(null)}>
          <EntityForm fields={itemFields(!editing.id, itemCats, unitOptions)} initial={editing} onSubmit={save} />
        </Sheet>
      )}
    </>
  );
}
