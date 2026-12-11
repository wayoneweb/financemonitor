import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import { useIsDesktop } from '../hooks';
import TopBar, { goBack, Loader } from '../components/TopBar';
import Sheet from '../components/Sheet';
import EntityForm from '../components/EntityForm';
import AttachmentsPanel, { ACCEPT } from '../components/AttachmentsPanel';
import AccountSelect from '../components/AccountSelect';
import { IconPlus, IconTrash, IconFile } from '../components/Icons';
import { PAYMENT_MODES, today, amountInWords } from '../format';
import { itemFields } from './Inventory';
import ItemPicker from '../components/ItemPicker';

const MAX_BYTES = 10 * 1024 * 1024;
const blankLine = () => ({ item_id: '', description: '', hsn: '', qty: '1', unit: '', mrp: '', rate: '', tax_rate: '' });
const blankItem = { name: '', sku: '', category: '', unit: 'nos', hsn: '', purchase_price: '', sale_price: '', mrp: '', tax_rate: '18', reorder_level: '', opening_stock: '', track_stock: true, notes: '' };
const kb = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export default function PurchaseForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const desktop = useIsDesktop();
  const { notify, settings, money } = useApp();
  const [lookups, setLookups] = useState({ parties: [], projects: [], categories: [], items: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!id);
  const [itemCats, setItemCats] = useState([]);
  const [newItemFor, setNewItemFor] = useState(null); // null | line index | 'list'
  const [files, setFiles] = useState([]); // bill photos / PDFs chosen before saving (new purchases)
  const [f, setF] = useState({
    supplier_name: '', party_id: '', bill_no: '', date: today(), due_date: '', project_id: '', category_id: '',
    discount: '', notes: '', items: [blankLine()], payment_amount: '', payment_mode: 'cash', payment_bank_account_id: '', payment_reference: '',
  });

  useEffect(() => {
    api('/item-categories').then(setItemCats).catch(() => {});
  }, []);

  useEffect(() => {
    Promise.all([api('/parties'), api('/projects'), api('/categories'), api('/items')]).then(([parties, projects, categories, items]) =>
      setLookups({ parties, projects, categories: categories.filter((c) => c.kind === 'expense'), items: items.items })
    );
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/purchases/${id}`)
      .then((p) => {
        setF((x) => ({
          ...x,
          supplier_name: p.supplier_name, party_id: p.party_id ? String(p.party_id) : '', bill_no: p.bill_no || '',
          date: p.date, due_date: p.due_date || '', project_id: p.project_id ? String(p.project_id) : '', category_id: p.category_id ? String(p.category_id) : '',
          discount: p.discount ? String(p.discount) : '',
          notes: p.notes || '',
          items: p.items.map((it) => ({ item_id: it.item_id ? String(it.item_id) : '', description: it.description, hsn: it.hsn || '', qty: String(it.qty), unit: it.unit || '', mrp: it.mrp != null ? String(it.mrp) : '', rate: String(it.rate), tax_rate: it.tax_rate ? String(it.tax_rate) : '' })),
        }));
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // functional updates: an item may be created while the user is still typing on other lines
  const setItem = (i, patch) => setF((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const addLine = () => setF({ ...f, items: [...f.items, blankLine()] });
  const delLine = (i) => setF({ ...f, items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [blankLine()] });

  const applyItem = (i, it) =>
    setItem(i, {
      item_id: String(it.id),
      description: it.name,
      hsn: it.hsn || '',
      unit: it.unit || '',
      mrp: it.mrp != null ? String(it.mrp) : '',
      rate: it.purchase_price ? String(it.purchase_price) : '',
      tax_rate: it.tax_rate ? String(it.tax_rate) : '',
    });

  const pickItem = (i, itemId) => {
    const it = lookups.items.find((x) => String(x.id) === String(itemId));
    if (!it) return setItem(i, { item_id: '' });
    applyItem(i, it);
  };

  // create a stock item from this screen; link it to the line it was started from, if any
  const createItem = async (form) => {
    const r = await api('/items', { method: 'POST', body: form });
    const [created, list] = await Promise.all([api(`/items/${r.id}`), api('/items')]);
    setLookups((l) => ({ ...l, items: list.items }));
    if (typeof newItemFor === 'number') applyItem(newItemFor, created);
    notify(`Stock item “${created.name}” added`);
    setNewItemFor(null);
  };

  const pickSupplier = (e) => {
    const name = e.target.value;
    const p = lookups.parties.find((x) => x.name.toLowerCase() === name.toLowerCase());
    setF((x) => ({ ...x, supplier_name: name, party_id: p ? String(p.id) : '' }));
  };

  const addFiles = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of picked) {
      if (file.size > MAX_BYTES) {
        notify(`${file.name} is larger than 10 MB`, 'error');
        continue;
      }
      const data = await readBase64(file);
      setFiles((x) => [...x, { key: `${file.name}-${Date.now()}-${Math.random()}`, name: file.name, size: file.size, data }]);
    }
  };

  const n = (v) => Number(v) || 0;
  const lines = f.items.map((it) => ({ amount: n(it.qty) * n(it.rate), tax: (n(it.qty) * n(it.rate) * n(it.tax_rate)) / 100 }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0);
  const total = Math.round((subtotal + tax - n(f.discount)) * 100) / 100;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (id) {
        await api(`/purchases/${id}`, { method: 'PUT', body: f });
        notify('Purchase updated');
        goBack(nav, `/purchases/${id}`);
      } else {
        const r = await api('/purchases', { method: 'POST', body: f });
        let failed = 0;
        for (const file of files) {
          try {
            await api('/attachments', { method: 'POST', body: { entity_type: 'purchase', entity_id: r.id, filename: file.name, data: file.data } });
          } catch {
            failed++;
          }
        }
        if (failed) notify(`Purchase ${r.number} saved, but ${failed} file(s) did not upload. Open it to attach them again.`, 'error');
        else notify(files.length ? `Purchase ${r.number} recorded with ${files.length} bill file(s)` : `Purchase ${r.number} recorded`);
        nav(`/purchases/${r.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const newItemButton = (i) => (
    <button type="button" className="icon-btn sm ghost" title="Add a new stock item" aria-label="Add a new stock item" onClick={() => setNewItemFor(i)}>
      <IconPlus />
    </button>
  );

  return (
    <>
      <TopBar title={id ? 'Edit purchase' : 'New purchase'} sub="Supplier bill — items go into stock" crumbs={[['Purchases', '/purchases'], [id ? 'Edit' : 'New']]} back backTo="/purchases" />
      {!loaded ? (
        <Loader />
      ) : (
        <form onSubmit={submit} className="layout-main-side">
          <div className="stack">
            {error && <div className="error">{error}</div>}
            <div className="card">
              <div className="card-h"><h3>Supplier & bill</h3></div>
              <div className="card-b form">
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field">
                    <label>Supplier <span className="req">*</span></label>
                    <input list="sup-list" value={f.supplier_name} onChange={pickSupplier} required />
                    <datalist id="sup-list">{lookups.parties.map((p) => <option key={p.id} value={p.name} />)}</datalist>
                  </div>
                  <div className="field"><label>Supplier bill no.</label><input value={f.bill_no} onChange={set('bill_no')} placeholder="Their invoice number" /></div>
                </div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="frow">
                    <div className="field"><label>Bill date</label><input type="date" value={f.date} onChange={set('date')} required /></div>
                    <div className="field"><label>Payment due</label><input type="date" value={f.due_date} onChange={set('due_date')} min={f.date} /></div>
                  </div>
                  <div className="frow">
                    <div className="field">
                      <label>Project</label>
                      <select value={f.project_id} onChange={set('project_id')}>
                        <option value="">General (company)</option>
                        {lookups.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Expense head</label>
                      <select value={f.category_id} onChange={set('category_id')}>
                        <option value="">Automatic (Stock Purchase)</option>
                        {lookups.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-h">
                <h3>Items</h3>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn sm ghost" onClick={() => setNewItemFor('list')}><IconPlus /> New stock item</button>
                  <button type="button" className="btn sm ghost" onClick={addLine}><IconPlus /> Add line</button>
                </div>
              </div>
              {desktop ? (
                <div className="table-wrap">
                  <table className="table items-table">
                    <thead>
                      <tr>
                        <th style={{ width: 200 }}>Stock item</th><th>Description</th><th style={{ width: 70 }}>Qty</th><th style={{ width: 110 }}>Rate</th>
                        <th style={{ width: 110 }}>M.R.P. <span className="muted xs">(optional)</span></th><th style={{ width: 70 }}>GST %</th><th className="r" style={{ width: 110 }}>Amount</th><th style={{ width: 40 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {f.items.map((it, i) => (
                        <tr key={i}>
                          <td>
                            <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                              <ItemPicker items={lookups.items} value={it.item_id} onPick={(id) => pickItem(i, id)} />
                              {newItemButton(i)}
                            </div>
                          </td>
                          <td><input className="input" value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Description" /></td>
                          <td><input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></td>
                          <td><input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} /></td>
                          <td><input className="input" type="number" min="0" step="0.01" value={it.mrp} onChange={(e) => setItem(i, { mrp: e.target.value })} placeholder="—" /></td>
                          <td><input className="input" type="number" min="0" max="100" value={it.tax_rate} onChange={(e) => setItem(i, { tax_rate: e.target.value })} placeholder="0" /></td>
                          <td className="r bold" style={{ paddingTop: 16 }}>{money(lines[i].amount)}</td>
                          <td><button type="button" className="icon-btn sm ghost danger" onClick={() => delLine(i)} aria-label="Remove line"><IconTrash /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="card-b">
                  {f.items.map((it, i) => (
                    <div className="item-card" key={i}>
                      <div className="row between"><span className="xs muted bold">LINE {i + 1}</span><button type="button" className="icon-btn sm ghost danger" onClick={() => delLine(i)} aria-label="Remove line"><IconTrash /></button></div>
                      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <ItemPicker items={lookups.items} value={it.item_id} onPick={(id) => pickItem(i, id)} />
                        {newItemButton(i)}
                      </div>
                      <input className="input" value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Description" />
                      <div className="frow">
                        <input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} placeholder="Qty" />
                        <input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} placeholder="Rate" />
                      </div>
                      <div className="frow">
                        <input className="input" type="number" min="0" step="0.01" value={it.mrp} onChange={(e) => setItem(i, { mrp: e.target.value })} placeholder="M.R.P. (optional)" />
                        <input className="input" type="number" min="0" max="100" value={it.tax_rate} onChange={(e) => setItem(i, { tax_rate: e.target.value })} placeholder="GST %" />
                      </div>
                      <div className="row between"><span className="xs muted">Amount</span><span className="bold">{money(lines[i].amount)}</span></div>
                    </div>
                  ))}
                </div>
              )}
              <div className="card-f"><button type="button" className="link" onClick={addLine}>+ Add another line</button></div>
            </div>

            {id ? (
              <AttachmentsPanel entityType="purchase" entityId={Number(id)} title="Supplier bill" hint="No supplier bill attached yet. Add a photo or PDF of the bill." />
            ) : (
              <div className="card">
                <div className="card-h">
                  <h3>Supplier bill (photos / PDF)</h3>
                  <label className="btn sm green" style={{ cursor: 'pointer' }}>
                    <IconPlus /> Add files
                    <input type="file" accept={ACCEPT} multiple onChange={addFiles} style={{ display: 'none' }} />
                  </label>
                </div>
                <div className="card-b">
                  {files.length === 0 ? (
                    <div className="small muted">Add the supplier's bill as photos or PDF. Select several files at once, or take photos on your phone. They are saved with the purchase.</div>
                  ) : (
                    <div className="att-list">
                      {files.map((x) => (
                        <div key={x.key} className="att-item">
                          <span className="att-thumb att-thumb-file"><IconFile /></span>
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="li-t ellipsis">{x.name}</div>
                            <div className="li-s">{kb(x.size)}</div>
                          </div>
                          <button type="button" className="icon-btn sm ghost danger" aria-label="Remove file" onClick={() => setFiles((all) => all.filter((y) => y.key !== x.key))}><IconTrash /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="card-f xs muted">Photos (JPG, PNG, HEIC), PDF, Word, Excel or CSV. Up to 10 MB each.</div>
              </div>
            )}

            <div className="card">
              <div className="card-h"><h3>Notes</h3></div>
              <div className="card-b"><textarea className="input" value={f.notes} onChange={set('notes')} placeholder="Any notes about this purchase" /></div>
            </div>
          </div>

          <div className="stack">
            <div className="card">
              <div className="card-h"><h3>Summary</h3></div>
              <div className="card-b">
                <div className="kv-row"><span className="k">Subtotal</span><span className="v">{money(subtotal)}</span></div>
                <div className="kv-row"><span className="k">GST</span><span className="v">{money(tax)}</span></div>
                <div className="kv-row"><span className="k">Discount</span><input className="input" type="number" min="0" step="0.01" value={f.discount} onChange={set('discount')} style={{ width: 120, minHeight: 34, height: 34, textAlign: 'right' }} placeholder="0" /></div>
                <div className="kv-row total"><span className="k">Total</span><span className="v" style={{ fontSize: 20 }}>{money(total)}</span></div>
                <div className="xs muted mt-s">{amountInWords(total, settings.currency)}</div>
              </div>
            </div>
            {!id && (
              <div className="card">
                <div className="card-h"><h3>Paid now</h3><span className="sub">Leave blank for credit</span></div>
                <div className="card-b form">
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" type="number" min="0" step="0.01" value={f.payment_amount} onChange={set('payment_amount')} placeholder="Amount paid" />
                    <button type="button" className="btn soft" onClick={() => setF({ ...f, payment_amount: String(total) })}>Full</button>
                  </div>
                  <div className="chips wrap">
                    {PAYMENT_MODES.map((m) => (
                      <button type="button" key={m.id} className={`chip ${f.payment_mode === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, payment_mode: m.id })}>{m.label}</button>
                    ))}
                  </div>
                  <AccountSelect mode={f.payment_mode} value={f.payment_bank_account_id} projectId={f.project_id || null} onChange={(id) => setF({ ...f, payment_bank_account_id: id })} label="Paid from account" />
                  <input className="input" value={f.payment_reference} onChange={set('payment_reference')} placeholder="Reference (UTR / cheque no.)" />
                  <div className="help">If left blank, the full amount becomes payable (creditor) to pay later.</div>
                </div>
              </div>
            )}
            <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : id ? 'Update purchase' : 'Save purchase'}</button>
            <button type="button" className="btn ghost block only-desktop" onClick={() => goBack(nav, '/purchases')}>Cancel</button>
          </div>
        </form>
      )}

      {newItemFor !== null && (
        <Sheet title={newItemFor === 'list' ? 'New stock item' : `New stock item for line ${newItemFor + 1}`} onClose={() => setNewItemFor(null)}>
          <EntityForm
            fields={itemFields(true, itemCats)}
            initial={{ ...blankItem, name: typeof newItemFor === 'number' ? f.items[newItemFor]?.description || '' : '' }}
            submitLabel="Save stock item"
            onSubmit={createItem}
          />
        </Sheet>
      )}
    </>
  );
}
