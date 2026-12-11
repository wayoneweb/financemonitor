import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader } from '../components/TopBar';
import { IconPlus, IconTrash, IconCheck } from '../components/Icons';
import { today, amountInWords, currencySymbol } from '../format';
import { QUOTE_KINDS } from '../components/Documents';
import ItemPicker from '../components/ItemPicker';

// Search box and code scan that add stock items to a goods quotation
function GoodsAdd({ items, onAdd }) {
  const { notify } = useApp();
  const [code, setCode] = useState('');
  const enter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const c = code.trim().toLowerCase();
    if (!c) return;
    const it = items.find((x) => String(x.sku || '').trim().toLowerCase() === c);
    setCode('');
    if (!it) return notify(`No item has the code "${code.trim()}"`, 'error');
    onAdd(it);
  };
  return (
    <div className="field" style={{ marginBottom: 14 }}>
      <label>Add items from stock</label>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input" style={{ flex: '0 1 240px', minWidth: 200 }} placeholder="Scan or type item code, then Enter" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={enter} aria-label="Item code" />
        <div style={{ flex: '1 1 260px', minWidth: 240 }}>
          <ItemPicker items={items} value="" onPick={(id) => {
            const it = items.find((x) => String(x.id) === String(id));
            if (it) onAdd(it);
          }} placeholder="Search item name or code…" />
        </div>
      </div>
      <div className="help">Price and GST come from the item; change them here if this quotation differs.</div>
    </div>
  );
}

// Ready-made line items. Price is a starting point — edit it per quote.
export const PRESETS = {
  data_recovery: [
    { description: 'Diagnosis & evaluation (adjusted against recovery fee)', rate: 500, unit: 'job' },
    { description: 'Hard disk (HDD) data recovery – logical', rate: 3500, unit: 'job' },
    { description: 'Hard disk (HDD) data recovery – mechanical / head swap', rate: 8500, unit: 'job' },
    { description: 'SSD / flash data recovery', rate: 6000, unit: 'job' },
    { description: 'Memory card / pen drive / SIM recovery', rate: 2500, unit: 'job' },
    { description: 'Mobile phone data recovery', rate: 3000, unit: 'job' },
    { description: 'RAID / NAS data recovery', rate: 15000, unit: 'job' },
    { description: 'Copy recovered data to customer media', rate: 500, unit: 'drive' },
  ],
  software: [
    { description: 'Requirement analysis & project planning', rate: 15000, unit: 'stage' },
    { description: 'UI / UX design', rate: 20000, unit: 'stage' },
    { description: 'Web application development', rate: 60000, unit: 'project' },
    { description: 'Mobile app development (Android / iOS)', rate: 80000, unit: 'project' },
    { description: 'Database design & setup', rate: 12000, unit: 'stage' },
    { description: 'Testing, deployment & handover', rate: 10000, unit: 'stage' },
    { description: 'Domain & hosting setup (per year)', rate: 3000, unit: 'year' },
    { description: 'Annual maintenance & support (per year)', rate: 24000, unit: 'year' },
    { description: 'Staff training session', rate: 3000, unit: 'session' },
  ],
  general: [
    { description: 'Service charge', rate: 0, unit: 'job' },
  ],
};

const blankLine = () => ({ description: '', hsn: '', qty: '1', unit: '', rate: '', tax_rate: '18' });

export default function QuoteForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { notify, settings, money } = useApp();
  const initialKind = ['data_recovery', 'software', 'goods', 'general'].includes(sp.get('kind')) ? sp.get('kind') : 'data_recovery';
  const [loaded, setLoaded] = useState(!id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [parties, setParties] = useState([]);
  const [stockItems, setStockItems] = useState([]);
  const [f, setF] = useState({
    kind: initialKind, subject: '', date: today(), valid_until: '', customer_name: '', customer_phone: '', customer_email: '', customer_address: '',
    discount: '', notes: '', terms: settings.quote_terms || '', items: [blankLine()],
  });

  useEffect(() => {
    api('/parties').then(setParties).catch(() => {});
    api('/items').then((d) => setStockItems(d.items || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/quotes/${id}`)
      .then((q) => {
        setF({
          kind: q.kind, subject: q.subject || '', date: q.date, valid_until: q.valid_until || '', customer_name: q.customer_name,
          customer_phone: q.customer_phone || '', customer_email: q.customer_email || '', customer_address: q.customer_address || '',
          discount: q.discount ? String(q.discount) : '', notes: q.notes || '', terms: q.terms || '',
          items: q.items.map((it) => ({ item_id: it.item_id ? String(it.item_id) : '', description: it.description, hsn: it.hsn || '', qty: String(it.qty), unit: it.unit || '', rate: String(it.rate), tax_rate: String(it.tax_rate) })),
        });
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setItem = (i, patch) => setF((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const addLine = (preset) => setF((x) => ({
    ...x,
    items: [...x.items.filter((it) => it.description || it.rate), preset ? { description: preset.description, hsn: '', qty: '1', unit: preset.unit || '', rate: String(preset.rate), tax_rate: '18' } : blankLine()],
  }));
  // a goods line from a stock item; the same item twice adds one to its quantity
  const addItemLine = (it) => setF((x) => {
    const same = x.items.findIndex((r) => String(r.item_id) === String(it.id));
    if (same >= 0) return { ...x, items: x.items.map((r, j) => (j === same ? { ...r, qty: String((Number(r.qty) || 0) + 1) } : r)) };
    const line = { item_id: String(it.id), description: it.name, hsn: it.hsn || '', qty: '1', unit: it.unit || 'nos', rate: it.sale_price ? String(it.sale_price) : '', tax_rate: it.tax_rate ? String(it.tax_rate) : '18' };
    const empty = x.items.findIndex((r) => !String(r.description || '').trim() && !r.rate);
    return { ...x, items: empty >= 0 ? x.items.map((r, j) => (j === empty ? line : r)) : [...x.items, line] };
  });
  const delLine = (i) => setF((x) => ({ ...x, items: x.items.length > 1 ? x.items.filter((_, j) => j !== i) : [blankLine()] }));

  const pickCustomer = (e) => {
    const name = e.target.value;
    const p = parties.find((x) => x.name.toLowerCase() === name.toLowerCase());
    setF((x) => ({ ...x, customer_name: name, ...(p ? { customer_phone: x.customer_phone || p.phone || '', customer_email: x.customer_email || p.email || '' } : {}) }));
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
        await api(`/quotes/${id}`, { method: 'PUT', body: f });
        notify('Quotation updated');
        goBack(nav, `/quotes/${id}`);
      } else {
        const r = await api('/quotes', { method: 'POST', body: f });
        notify(`Quotation ${r.number} saved`);
        nav(`/quotes/${r.id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const presets = PRESETS[f.kind] || [];

  return (
    <>
      <TopBar
        title={id ? 'Edit quotation' : `New ${QUOTE_KINDS[f.kind].toLowerCase()} quotation`}
        sub="Printed on A4 with your company letterhead"
        crumbs={[['Quotations', '/quotes'], [id ? 'Edit' : 'New']]}
        back
        backTo="/quotes"
      />
      {!loaded ? (
        error ? <div className="error">{error}</div> : <Loader />
      ) : (
        <form onSubmit={submit} className="layout-main-side">
          <div className="stack">
            {error && <div className="error">{error}</div>}

            <div className="card">
              <div className="card-h"><h3>Quotation for</h3></div>
              <div className="card-b form">
                <div className="field">
                  <label>Type</label>
                  <div className="seg full">
                    {Object.entries(QUOTE_KINDS).map(([id2, l]) => (
                      <button type="button" key={id2} className={f.kind === id2 ? 'on k' : ''} onClick={() => setF({ ...f, kind: id2 })}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field">
                    <label>Customer name <span className="req">*</span></label>
                    <input list="qt-parties" value={f.customer_name} onChange={pickCustomer} required autoFocus={!id} />
                    <datalist id="qt-parties">{parties.map((p) => <option key={p.id} value={p.name} />)}</datalist>
                  </div>
                  <div className="field"><label>Phone</label><input type="tel" value={f.customer_phone} onChange={set('customer_phone')} /></div>
                </div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field"><label>Email</label><input type="email" value={f.customer_email} onChange={set('customer_email')} /></div>
                  <div className="field"><label>Subject / project</label><input value={f.subject} onChange={set('subject')} placeholder={f.kind === 'software' ? 'e.g. Inventory web app for ABC Traders' : 'e.g. 1 TB WD hard disk – not detected'} /></div>
                </div>
                <div className="field"><label>Address</label><textarea style={{ minHeight: 50 }} value={f.customer_address} onChange={set('customer_address')} /></div>
                <div className="frow-2 form" style={{ gap: 16 }}>
                  <div className="field"><label>Quotation date</label><input type="date" value={f.date} onChange={set('date')} required /></div>
                  <div className="field"><label>Valid until</label><input type="date" value={f.valid_until} onChange={set('valid_until')} min={f.date} /></div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-h">
                <h3>Items</h3>
                <button type="button" className="btn sm ghost" onClick={() => addLine()}><IconPlus /> Blank line</button>
              </div>
              <div className="card-b">
                {f.kind === 'goods' ? (
                  <GoodsAdd items={stockItems} onAdd={addItemLine} />
                ) : (
                  <div className="field" style={{ marginBottom: 14 }}>
                    <label>Quick add {QUOTE_KINDS[f.kind].toLowerCase()} items</label>
                    <div className="chips wrap">
                      {presets.map((p) => (
                        <button type="button" key={p.description} className="chip" onClick={() => addLine(p)}>+ {p.description}</button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="col" style={{ gap: 10 }}>
                  {f.items.map((it, i) => (
                    <div className="item-card" key={i}>
                      <div className="row between"><span className="xs muted bold">LINE {i + 1}</span><button type="button" className="icon-btn sm ghost danger" onClick={() => delLine(i)} aria-label="Remove"><IconTrash /></button></div>
                      <input className="input" value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Description" />
                      <div className="frow-3" style={{ gap: 10 }}>
                        <div className="field"><label>Qty</label><input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></div>
                        <div className="field"><label>Rate</label><input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} /></div>
                        <div className="field"><label>GST %</label><input className="input" type="number" min="0" max="100" value={it.tax_rate} onChange={(e) => setItem(i, { tax_rate: e.target.value })} /></div>
                      </div>
                      <div className="right bold">{money(lines[i].amount)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-h"><h3>Terms & notes</h3></div>
              <div className="card-b frow-2 form" style={{ gap: 16 }}>
                <div className="field"><label>Notes (shown on quotation)</label><textarea value={f.notes} onChange={set('notes')} placeholder="e.g. Payment: 50% advance, 50% on delivery" /></div>
                <div className="field"><label>Terms & conditions</label><textarea value={f.terms} onChange={set('terms')} style={{ minHeight: 110 }} /></div>
              </div>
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
            <button className="btn green block lg" disabled={busy}>{busy ? 'Saving…' : id ? 'Update quotation' : 'Save quotation'}</button>
            <p className="xs muted center" style={{ margin: 0 }}>You can print or save it as a PDF from the next screen.</p>
          </div>
        </form>
      )}
    </>
  );
}
