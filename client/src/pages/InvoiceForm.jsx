import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import { useIsDesktop } from '../hooks';
import TopBar, { goBack, Loader } from '../components/TopBar';
import { IconPlus, IconTrash } from '../components/Icons';
import AccountSelect from '../components/AccountSelect';
import { PAYMENT_MODES, today, amountInWords, fmtMinutes } from '../format';
import ItemPicker from '../components/ItemPicker';

const blankItem = (kind) => ({ item_id: '', description: '', hsn: '', qty: '1', unit: kind === 'goods' ? 'nos' : '', rate: '', tax_rate: '' });

export default function InvoiceForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const desktop = useIsDesktop();
  const { notify, settings, money } = useApp();
  const [lookups, setLookups] = useState({ parties: [], projects: [], categories: [], items: [] });
  const [itemCode, setItemCode] = useState(''); // scanned or typed item code
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState(null); // job card or consultation info
  const kindParam = sp.get('kind') === 'goods' ? 'goods' : 'service';
  const [f, setF] = useState({
    kind: kindParam, date: today(), due_date: '', customer_name: '', customer_phone: '', customer_email: '', customer_address: '', customer_gstin: '',
    project_id: '', category_id: '', discount: '', notes: '', terms: settings.invoice_terms || '',
    items: [blankItem(kindParam)], job_card_id: sp.get('job_card_id') || '', consultation_id: sp.get('consultation_id') || '',
    payment_amount: '', payment_mode: 'cash', payment_bank_account_id: '', payment_reference: '',
  });

  useEffect(() => {
    Promise.all([api('/parties'), api('/projects'), api('/categories'), api('/items')]).then(([parties, projects, categories, items]) =>
      setLookups({ parties, projects, categories: categories.filter((c) => c.kind === 'income'), items: items.items })
    );
  }, []);

  // load existing invoice, or prefill from job card / consultation
  useEffect(() => {
    (async () => {
      try {
        if (id) {
          const inv = await api(`/invoices/${id}`);
          setF((x) => ({
            ...x,
            ...Object.fromEntries(['kind', 'date', 'customer_name', 'customer_phone', 'customer_email', 'customer_address', 'customer_gstin', 'notes', 'terms'].map((k) => [k, inv[k] || ''])),
            due_date: inv.due_date || '',
            project_id: inv.project_id ? String(inv.project_id) : '',
            category_id: inv.category_id ? String(inv.category_id) : '',
            discount: inv.discount ? String(inv.discount) : '',
            items: inv.items.map((it) => ({ item_id: it.item_id ? String(it.item_id) : '', description: it.description, hsn: it.hsn || '', qty: String(it.qty), unit: it.unit || '', rate: String(it.rate), tax_rate: it.tax_rate ? String(it.tax_rate) : '' })),
          }));
        } else if (sp.get('job_card_id')) {
          const j = await api(`/job-cards/${sp.get('job_card_id')}`);
          setSource({ label: `Job card ${j.number}`, paid: j.paid });
          setF((x) => ({
            ...x,
            kind: 'service',
            customer_name: j.customer_name, customer_phone: j.customer_phone || '', customer_email: j.customer_email || '', customer_address: j.customer_address || '',
            project_id: j.project_id ? String(j.project_id) : '',
            items: [{ ...blankItem('service'), description: `Data recovery – ${[j.device_type, j.brand, j.model, j.capacity].filter(Boolean).join(' ')} (${j.number})`, rate: j.estimated_cost ? String(j.estimated_cost) : '', hsn: '998713' }],
            notes: j.paid ? `Advance of ${money(j.paid)} received against ${j.number} is adjusted.` : '',
          }));
        } else if (sp.get('consultation_id')) {
          const c = await api(`/consultations/${sp.get('consultation_id')}`);
          setSource({ label: `Session ${c.number}` });
          const blocks = c.final_amount && c.rate_amount ? Math.round((c.final_amount / c.rate_amount) * 100) / 100 : c.blocks;
          setF((x) => ({
            ...x,
            kind: 'service',
            customer_name: c.customer_name, customer_phone: c.customer_phone || '',
            items: [{
              ...blankItem('service'),
              description: `Consultation${c.topic ? ` – ${c.topic}` : ''} (${fmtMinutes(c.elapsed_seconds)}, ${c.number})`,
              qty: String(blocks), unit: `× ${c.rate_minutes} min`, rate: String(c.rate_amount), hsn: '998311',
            }],
          }));
        }
        setLoaded(true);
      } catch (e) {
        setError(e.message);
        setLoaded(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setItem = (i, k, v) => setF({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, [k]: v } : it)) });
  // add an item by its code (barcode reader or typing). An item already on the invoice gets one more; an empty line is used first.
  const addByCode = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = itemCode.trim();
    if (!code) return;
    const it = lookups.items.find((x) => String(x.sku || '').trim().toLowerCase() === code.toLowerCase());
    setItemCode('');
    if (!it) return notify(`No item has the code "${code}"`, 'error');
    setF((x) => {
      const same = x.items.findIndex((r) => String(r.item_id) === String(it.id));
      if (same >= 0) return { ...x, items: x.items.map((r, j) => (j === same ? { ...r, qty: String((Number(r.qty) || 0) + 1) } : r)) };
      const line = { item_id: String(it.id), description: it.name, hsn: it.hsn || '', qty: '1', unit: it.unit || 'nos', rate: it.sale_price ? String(it.sale_price) : '', tax_rate: it.tax_rate ? String(it.tax_rate) : '' };
      const empty = x.items.findIndex((r) => !r.item_id && !String(r.description || '').trim());
      return { ...x, items: empty >= 0 ? x.items.map((r, j) => (j === empty ? line : r)) : [...x.items, line] };
    });
    notify(`Added ${it.name}`);
  };
  const addItem = () => setF({ ...f, items: [...f.items, blankItem(f.kind)] });
  const delItem = (i) => setF({ ...f, items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [blankItem(f.kind)] });
  const pickItem = (i, itemId) => {
    const it = lookups.items.find((x) => String(x.id) === String(itemId));
    if (!it) return setItem(i, 'item_id', '');
    // the item is already on another line: add one to its quantity instead of a new row
    const same = f.items.findIndex((row, j) => j !== i && String(row.item_id) === String(itemId));
    const empty = !f.items[i].item_id && !String(f.items[i].description || '').trim();
    if (same >= 0 && empty) {
      const target = same > i ? same - 1 : same;
      return setF({
        ...f,
        items: f.items.filter((_, j) => j !== i).map((row, j) => (j === target ? { ...row, qty: String((Number(row.qty) || 0) + 1) } : row)),
      });
    }
    setF({
      ...f,
      items: f.items.map((row, j) =>
        j === i ? { ...row, item_id: itemId, description: it.name, hsn: it.hsn || '', unit: it.unit || row.unit, rate: it.sale_price ? String(it.sale_price) : row.rate, tax_rate: it.tax_rate ? String(it.tax_rate) : row.tax_rate } : row
      ),
    });
  };
  const itemLabel = (x) => (x.track_stock ? `${x.name} (${x.stock} in stock)` : x.name);

  const pickCustomer = (e) => {
    const name = e.target.value;
    const p = lookups.parties.find((x) => x.name.toLowerCase() === name.toLowerCase());
    setF((x) => ({ ...x, customer_name: name, ...(p ? { customer_phone: x.customer_phone || p.phone || '', customer_email: x.customer_email || p.email || '' } : {}) }));
  };

  const n = (v) => Number(v) || 0;
  const lines = f.items.map((it) => ({ amount: n(it.qty) * n(it.rate), tax: (n(it.qty) * n(it.rate) * n(it.tax_rate)) / 100 }));
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = lines.reduce((s, l) => s + l.tax, 0);
  const total = Math.round((subtotal + tax - n(f.discount)) * 100) / 100;
  const due = Math.max(total - (source?.paid || 0), 0);
  const project = lookups.projects.find((p) => String(p.id) === f.project_id);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (id) {
        await api(`/invoices/${id}`, { method: 'PUT', body: f });
        notify('Invoice updated');
        goBack(nav, `/invoices/${id}`);
      } else {
        const r = await api('/invoices', { method: 'POST', body: f });
        notify(`Invoice ${r.number} created`);
        nav(`/invoices/${r.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const goods = f.kind === 'goods';

  return (
    <>
      <TopBar
        title={id ? 'Edit invoice' : goods ? 'New goods invoice' : 'New service invoice'}
        sub={source ? `From ${source.label}` : goods ? 'Bill for items sold' : 'Bill for services provided'}
        crumbs={[['Invoices', '/invoices'], [id ? 'Edit' : 'New']]}
        back
        backTo="/invoices"
      />
      {!loaded ? (
        <Loader />
      ) : (
        <form onSubmit={submit} className="layout-main-side">
          <div className="stack">
            {error && <div className="error">{error}</div>}
            <div className="card">
              <div className="card-h">
                <h3>Invoice</h3>
                {!id && !source && (
                  <div className="seg">
                    <button type="button" className={!goods ? 'on g' : ''} onClick={() => setF({ ...f, kind: 'service' })}>Service</button>
                    <button type="button" className={goods ? 'on k' : ''} onClick={() => setF({ ...f, kind: 'goods' })}>Goods</button>
                  </div>
                )}
              </div>
              <div className="card-b form">
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field">
                    <label>Customer name <span className="req">*</span></label>
                    <input list="inv-parties" value={f.customer_name} onChange={pickCustomer} required />
                    <datalist id="inv-parties">{lookups.parties.map((p) => <option key={p.id} value={p.name} />)}</datalist>
                  </div>
                  <div className="field"><label>Phone</label><input type="tel" value={f.customer_phone} onChange={set('customer_phone')} /></div>
                </div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field"><label>Address</label><textarea style={{ minHeight: 44 }} value={f.customer_address} onChange={set('customer_address')} /></div>
                  <div className="form" style={{ gap: 16 }}>
                    <div className="field"><label>Email</label><input type="email" value={f.customer_email} onChange={set('customer_email')} /></div>
                    <div className="field"><label>Customer GSTIN</label><input value={f.customer_gstin} onChange={set('customer_gstin')} placeholder="Optional" /></div>
                  </div>
                </div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="frow">
                    <div className="field"><label>Invoice date</label><input type="date" value={f.date} onChange={set('date')} required /></div>
                    <div className="field"><label>Due date</label><input type="date" value={f.due_date} onChange={set('due_date')} min={f.date} /></div>
                  </div>
                  <div className="frow">
                    <div className="field">
                      <label>Project</label>
                      <select value={f.project_id} onChange={set('project_id')} disabled={!!id} title={id ? 'The project of an issued invoice cannot be changed' : undefined}>
                        <option value="">WayOne Technologies (company invoice)</option>
                        {lookups.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <div className="help">
                        {!project
                          ? 'WayOne invoices are numbered INV-0001…'
                          : project.invoice_prefix
                            ? `Numbered ${project.invoice_prefix}-0001… in this project's own series${project.include_in_company === 0 ? ' (separate from WayOne)' : ' · shows Powered by WayOne'}`
                            : 'This project has no invoice prefix yet. Set it in the project\'s Invoice setup before saving'}
                      </div>
                    </div>
                    <div className="field">
                      <label>Income head</label>
                      <select value={f.category_id} onChange={set('category_id')}>
                        <option value="">Automatic</option>
                        {lookups.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
                {project && !project.include_in_company && (
                  <div className="badge warn plain" style={{ alignSelf: 'flex-start' }}>This project keeps separate books — payments will not show in company totals.</div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-h" style={{ flexWrap: 'wrap', gap: 8 }}>
                <h3>{goods ? 'Items sold' : 'Services'}</h3>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {goods && <input className="input" style={{ minWidth: 200, height: 36 }} placeholder="Scan or type item code, then Enter" value={itemCode} onChange={(e) => setItemCode(e.target.value)} onKeyDown={addByCode} aria-label="Item code" />}
                  <button type="button" className="btn sm ghost" onClick={addItem}><IconPlus /> Add line</button>
                </div>
              </div>
              {desktop ? (
                <div className="table-wrap">
                  <table className="table items-table">
                    <thead>
                      <tr>
                        {goods && <th style={{ width: 180 }}>Stock item</th>}
                        <th>Description</th>
                        <th style={{ width: 100 }}>{goods ? 'HSN' : 'SAC'}</th>
                        <th style={{ width: 80 }}>Qty</th>
                        <th style={{ width: 80 }}>Unit</th>
                        <th style={{ width: 120 }}>Rate</th>
                        <th style={{ width: 80 }}>GST %</th>
                        <th className="r" style={{ width: 120 }}>Amount</th>
                        <th style={{ width: 44 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {f.items.map((it, i) => (
                        <tr key={i}>
                          {goods && (
                            <td>
                              <ItemPicker items={lookups.items} value={it.item_id} onPick={(id) => pickItem(i, id)} />
                            </td>
                          )}
                          <td><input className="input" value={it.description} onChange={(e) => setItem(i, 'description', e.target.value)} placeholder={goods ? 'e.g. SanDisk 32 GB memory card' : 'e.g. Data recovery – 1 TB HDD'} /></td>
                          <td><input className="input" value={it.hsn} onChange={(e) => setItem(i, 'hsn', e.target.value)} /></td>
                          <td><input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, 'qty', e.target.value)} /></td>
                          <td><input className="input" value={it.unit} onChange={(e) => setItem(i, 'unit', e.target.value)} /></td>
                          <td><input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, 'rate', e.target.value)} /></td>
                          <td>
                            <input className="input" list="gst-rates" type="number" min="0" max="100" step="0.01" value={it.tax_rate} onChange={(e) => setItem(i, 'tax_rate', e.target.value)} placeholder="0" />
                          </td>
                          <td className="r bold" style={{ paddingTop: 16 }}>{money(lines[i].amount)}</td>
                          <td><button type="button" className="icon-btn sm ghost danger" onClick={() => delItem(i)} aria-label="Remove line"><IconTrash /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <datalist id="gst-rates">{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r} />)}</datalist>
                </div>
              ) : (
                <div className="card-b">
                  {f.items.map((it, i) => (
                    <div className="item-card" key={i}>
                      <div className="row between"><span className="xs muted bold">LINE {i + 1}</span><button type="button" className="icon-btn sm ghost danger" onClick={() => delItem(i)}><IconTrash /></button></div>
                      {goods && (
                        <ItemPicker items={lookups.items} value={it.item_id} onPick={(id) => pickItem(i, id)} />
                      )}
                      <input className="input" value={it.description} onChange={(e) => setItem(i, 'description', e.target.value)} placeholder="Description" />
                      <div className="frow">
                        <input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, 'qty', e.target.value)} placeholder="Qty" />
                        <input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, 'rate', e.target.value)} placeholder="Rate" />
                      </div>
                      <div className="frow">
                        <input className="input" type="number" min="0" max="100" value={it.tax_rate} onChange={(e) => setItem(i, 'tax_rate', e.target.value)} placeholder="GST %" />
                        <input className="input" value={it.hsn} onChange={(e) => setItem(i, 'hsn', e.target.value)} placeholder={goods ? 'HSN' : 'SAC'} />
                      </div>
                      <div className="right bold">{money(lines[i].amount)}</div>
                    </div>
                  ))}
                </div>
              )}
              <div className="card-f"><button type="button" className="link" onClick={addItem}>+ Add another line</button></div>
            </div>

            <div className="card">
              <div className="card-h"><h3>Notes & terms</h3></div>
              <div className="card-b frow-2 form" style={{ gap: 16 }}>
                <div className="field"><label>Notes (shown on invoice)</label><textarea value={f.notes} onChange={set('notes')} /></div>
                <div className="field"><label>Terms</label><textarea value={f.terms} onChange={set('terms')} /></div>
              </div>
            </div>
          </div>

          <div className="stack">
            <div className="card">
              <div className="card-h"><h3>Summary</h3></div>
              <div className="card-b">
                <div className="kv-row"><span className="k">Subtotal</span><span className="v">{money(subtotal)}</span></div>
                <div className="kv-row"><span className="k">GST</span><span className="v">{money(tax)}</span></div>
                <div className="kv-row">
                  <span className="k">Discount</span>
                  <input className="input" type="number" min="0" step="0.01" value={f.discount} onChange={set('discount')} style={{ width: 120, minHeight: 34, height: 34, textAlign: 'right' }} placeholder="0" />
                </div>
                <div className="kv-row total"><span className="k">Total</span><span className="v" style={{ fontSize: 20 }}>{money(total)}</span></div>
                {source?.paid > 0 && (
                  <>
                    <div className="kv-row"><span className="k">Advance (job card)</span><span className="v in">− {money(source.paid)}</span></div>
                    <div className="kv-row total"><span className="k">Balance due</span><span className="v">{money(due)}</span></div>
                  </>
                )}
                <div className="xs muted mt-s">{amountInWords(total, settings.currency)}</div>
              </div>
            </div>

            {!id && (
              <div className="card">
                <div className="card-h"><h3>Payment received now</h3><span className="sub">Optional</span></div>
                <div className="card-b form">
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" type="number" min="0" step="0.01" value={f.payment_amount} onChange={set('payment_amount')} placeholder="Amount" />
                    <button type="button" className="btn soft" onClick={() => setF({ ...f, payment_amount: String(due) })}>Full</button>
                  </div>
                  <div className="chips wrap">
                    {PAYMENT_MODES.map((m) => (
                      <button type="button" key={m.id} className={`chip ${f.payment_mode === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, payment_mode: m.id })}>{m.label}</button>
                    ))}
                  </div>
                  <AccountSelect mode={f.payment_mode} value={f.payment_bank_account_id} projectId={f.project_id || null} onChange={(id) => setF({ ...f, payment_bank_account_id: id })} label="Received into account" />
                  <input className="input" value={f.payment_reference} onChange={set('payment_reference')} placeholder="Reference (UTR / cheque no.)" />
                </div>
              </div>
            )}

            <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : id ? 'Update invoice' : 'Create invoice'}</button>
            <button type="button" className="btn ghost block only-desktop" onClick={() => goBack(nav, '/invoices')}>Cancel</button>
          </div>
        </form>
      )}
    </>
  );
}
