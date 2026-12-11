import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty } from '../components/TopBar';
import DataTable from '../components/DataTable';
import { StandaloneDocument, LAYOUTS, PAGE_SIZES } from '../components/DocMakerRender';
import { IconPlus, IconFile, IconPrinter, IconTrash } from '../components/Icons';
import { today, fmtDate } from '../format';

/* ------------------------------- list ------------------------------- */
export function DocMakerList() {
  const { money, notify } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const type = sp.get('type') || '';
  const [data, setData] = useState(null);

  useEffect(() => {
    api(`/standalone-docs${qs({ type })}`).then(setData).catch((e) => notify(e.message, 'error'));
  }, [type, notify]);

  return (
    <>
      <TopBar
        title="Document maker"
        sub="Invoices & estimates you type in yourself. These do not affect your accounts."
        action={
          <>
            <button className="btn green only-desktop" onClick={() => nav('/docmaker/new?type=invoice')}><IconPlus /> New invoice</button>
            <button className="btn only-desktop" onClick={() => nav('/docmaker/new?type=estimate')}><IconPlus /> New estimate</button>
          </>
        }
      />
      <div className="card">
        <div className="card-h">
          <div className="seg">
            {[['', 'All'], ['invoice', 'Invoices'], ['estimate', 'Estimates']].map(([id, l]) => (
              <button key={l} className={type === id ? 'on' : ''} onClick={() => setSp(id ? { type: id } : {}, { replace: true })}>{l}</button>
            ))}
          </div>
        </div>
        {!data ? (
          <Loader />
        ) : (
          <DataTable exportName="Documents"
            rows={data.items}
            onRowClick={(d) => nav(`/docmaker/${d.id}`)}
            empty={<Empty icon={IconFile} title="No documents yet" action={<button className="btn sm" onClick={() => nav('/docmaker/new?type=invoice')}>Make a document</button>}>Make an invoice or estimate with any layout and page size.</Empty>}
            columns={[
              { key: 'no', label: 'Number', render: (d) => <b>{d.number}</b> },
              { key: 'type', label: 'Type', render: (d) => <span className="badge plain">{d.doc_type === 'estimate' ? 'Estimate' : 'Invoice'}</span> },
              { key: 'date', label: 'Date', className: 'nowrap', render: (d) => fmtDate(d.date) },
              { key: 'cust', label: 'Customer', render: (d) => d.customer },
              { key: 'total', label: 'Total', align: 'r', render: (d) => <b>{money(d.total)}</b> },
            ]}
            mobile={(d) => (
              <>
                <span className="ico"><IconFile /></span>
                <div className="grow"><div className="li-t ellipsis">{d.customer}</div><div className="li-s">{d.number} · {fmtDate(d.date, true)}</div></div>
                <div className="li-amt">{money(d.total)}</div>
              </>
            )}
          />
        )}
      </div>
    </>
  );
}

/* ------------------------------- editor ------------------------------ */
const blankLine = () => ({ description: '', hsn: '', qty: '1', unit: '', rate: '', tax_rate: '' });
const emptyDoc = (type) => ({
  doc_type: type === 'estimate' ? 'estimate' : 'invoice',
  date: today(), due_date: '',
  company: { name: '', address: '', phone: '', email: '', gstin: '' },
  customer: { name: '', address: '', phone: '', email: '', gstin: '' },
  items: [blankLine()], discount: '', notes: '', terms: '',
  design: { layout: 'classic', accent: '#16a34a', pageSize: 'A4', margin_mm: 19.05, currency: '', fontSize: 12 },
});

export default function DocMakerEditor() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { notify, settings, money } = useApp();
  const isNew = id === 'new';
  const [f, setF] = useState(() => {
    const e = emptyDoc(sp.get('type'));
    e.company = { ...e.company, name: settings.company_name || '', address: settings.company_address || '', phone: settings.company_phone || '', email: settings.company_email || '', gstin: settings.company_gstin || '' };
    return e;
  });
  const [number, setNumber] = useState('');
  const [loaded, setLoaded] = useState(isNew);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isNew) return;
    api(`/standalone-docs/${id}`)
      .then((d) => {
        setF({
          doc_type: d.doc_type, date: d.date, due_date: d.due_date || '',
          company: { name: '', address: '', phone: '', email: '', gstin: '', ...d.company },
          customer: { name: '', address: '', phone: '', email: '', gstin: '', ...d.customer },
          items: d.items.map((it) => ({ description: it.description, hsn: it.hsn || '', qty: String(it.qty), unit: it.unit || '', rate: String(it.rate), tax_rate: it.tax_rate ? String(it.tax_rate) : '' })),
          discount: d.discount ? String(d.discount) : '', notes: d.notes || '', terms: d.terms || '',
          design: { ...emptyDoc().design, ...d.design },
        });
        setNumber(d.number);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id, isNew]);

  const setCo = (k) => (e) => setF((x) => ({ ...x, company: { ...x.company, [k]: e.target.value } }));
  const setCu = (k) => (e) => setF((x) => ({ ...x, customer: { ...x.customer, [k]: e.target.value } }));
  const setD = (k) => (e) => setF((x) => ({ ...x, design: { ...x.design, [k]: e.target.value } }));
  const setItem = (i, patch) => setF((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  const addLine = () => setF((x) => ({ ...x, items: [...x.items, blankLine()] }));
  const delLine = (i) => setF((x) => ({ ...x, items: x.items.length > 1 ? x.items.filter((_, j) => j !== i) : [blankLine()] }));

  // live preview document (same numbers the server will compute)
  const preview = useMemo(() => {
    const its = f.items.filter((it) => it.description).map((it) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const tax = Number(it.tax_rate) || 0;
      return { ...it, qty, rate, tax_rate: tax, amount: qty * rate, hsn: it.hsn, unit: it.unit };
    });
    const subtotal = its.reduce((s, i) => s + i.amount, 0);
    const tax_total = its.reduce((s, i) => s + (i.amount * i.tax_rate) / 100, 0);
    const discount = Number(f.discount) || 0;
    return {
      doc_type: f.doc_type, number: number || (f.doc_type === 'estimate' ? 'ES-(new)' : 'SI-(new)'), date: f.date, due_date: f.due_date || null,
      company: f.company, customer: f.customer, items: its, notes: f.notes, terms: f.terms, design: f.design,
      subtotal, tax_total, discount, total: Math.round((subtotal + tax_total - discount) * 100) / 100,
    };
  }, [f, number]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isNew) {
        const r = await api('/standalone-docs', { method: 'POST', body: f });
        notify(`${r.number} saved`);
        nav(`/docmaker/${r.id}`, { replace: true });
      } else {
        await api(`/standalone-docs/${id}`, { method: 'PUT', body: f });
        notify('Saved');
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this document?')) return;
    await api(`/standalone-docs/${id}`, { method: 'DELETE' });
    notify('Deleted');
    nav('/docmaker');
  };

  if (!loaded) return <><TopBar title="Document" back backTo="/docmaker" /><Loader /></>;
  const isEst = f.doc_type === 'estimate';

  return (
    <>
      <TopBar
        title={isNew ? `New ${isEst ? 'estimate' : 'invoice'}` : number}
        sub="Type everything in. Preview on the right, then print or save as PDF."
        crumbs={[['Document maker', '/docmaker'], [isNew ? 'New' : number]]}
        back
        backTo="/docmaker"
        action={!isNew && <button className="btn ghost" onClick={() => window.open(`/print/doc/${id}`, '_blank')}><IconPrinter /><span className="only-desktop">Print / PDF</span></button>}
      />
      {error && <div className="error mb">{error}</div>}

      <div className="layout-main-side" style={{ alignItems: 'start' }}>
        <form onSubmit={save} className="stack">
          <div className="card">
            <div className="card-h"><h3>Document</h3></div>
            <div className="card-b form">
              <div className="frow-3 form" style={{ gap: 12 }}>
                <div className="field">
                  <label>Type</label>
                  <select value={f.doc_type} onChange={(e) => setF({ ...f, doc_type: e.target.value })} disabled={!isNew}>
                    <option value="invoice">Invoice</option>
                    <option value="estimate">Estimate</option>
                  </select>
                </div>
                <div className="field"><label>Date</label><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></div>
                <div className="field"><label>{isEst ? 'Valid until' : 'Due date'}</label><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Your company</h3><span className="sub">Pre-filled from settings — change freely</span></div>
            <div className="card-b form">
              <div className="frow-2 form" style={{ gap: 12 }}>
                <div className="field"><label>Company name *</label><input value={f.company.name} onChange={setCo('name')} required /></div>
                <div className="field"><label>GSTIN</label><input value={f.company.gstin} onChange={setCo('gstin')} /></div>
              </div>
              <div className="field"><label>Address</label><textarea style={{ minHeight: 56 }} value={f.company.address} onChange={setCo('address')} /></div>
              <div className="frow-2 form" style={{ gap: 12 }}>
                <div className="field"><label>Phone</label><input value={f.company.phone} onChange={setCo('phone')} /></div>
                <div className="field"><label>Email</label><input value={f.company.email} onChange={setCo('email')} /></div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>{isEst ? 'Prepared for' : 'Bill to'}</h3></div>
            <div className="card-b form">
              <div className="frow-2 form" style={{ gap: 12 }}>
                <div className="field"><label>Name *</label><input value={f.customer.name} onChange={setCu('name')} required /></div>
                <div className="field"><label>GSTIN</label><input value={f.customer.gstin} onChange={setCu('gstin')} /></div>
              </div>
              <div className="field"><label>Address</label><textarea style={{ minHeight: 56 }} value={f.customer.address} onChange={setCu('address')} /></div>
              <div className="frow-2 form" style={{ gap: 12 }}>
                <div className="field"><label>Phone</label><input value={f.customer.phone} onChange={setCu('phone')} /></div>
                <div className="field"><label>Email</label><input value={f.customer.email} onChange={setCu('email')} /></div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Items</h3><button type="button" className="btn sm ghost" onClick={addLine}><IconPlus /> Add line</button></div>
            <div className="card-b col" style={{ gap: 10 }}>
              {f.items.map((it, i) => (
                <div className="item-card" key={i}>
                  <div className="row between"><span className="xs muted bold">LINE {i + 1}</span><button type="button" className="icon-btn sm ghost danger" onClick={() => delLine(i)} aria-label="Remove"><IconTrash /></button></div>
                  <input className="input" value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="Description" />
                  <div className="frow-3" style={{ gap: 8 }}>
                    <input className="input" type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} placeholder="Qty" />
                    <input className="input" type="number" min="0" step="0.01" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} placeholder="Rate" />
                    <input className="input" type="number" min="0" max="100" value={it.tax_rate} onChange={(e) => setItem(i, { tax_rate: e.target.value })} placeholder="GST %" />
                  </div>
                </div>
              ))}
              <div className="frow-2" style={{ gap: 12 }}>
                <div className="field"><label>Discount (amount)</label><input type="number" min="0" step="0.01" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></div>
                <div className="field"><label>Currency label (optional)</label><input value={f.design.currency} onChange={(e) => setF({ ...f, design: { ...f.design, currency: e.target.value } })} placeholder="e.g. ₹, USD, AED — blank = company currency" /></div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-h"><h3>Notes & terms</h3></div>
            <div className="card-b frow-2 form" style={{ gap: 12 }}>
              <div className="field"><label>Notes</label><textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
              <div className="field"><label>Terms</label><textarea value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></div>
            </div>
          </div>

          <div className="btn-row">
            {!isNew && <button type="button" className="btn danger" style={{ flex: '0 0 auto' }} onClick={remove}><IconTrash /></button>}
            <button className="btn green lg" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Save document' : 'Save changes'}</button>
          </div>
        </form>

        <div className="stack" style={{ position: 'sticky', top: 16 }}>
          <div className="card">
            <div className="card-h"><h3>Design</h3><span className="sub">Preview updates live</span></div>
            <div className="card-b form">
              <div className="field">
                <label>Layout</label>
                <div className="chips wrap">
                  {LAYOUTS.map((l) => (
                    <button type="button" key={l.id} className={`chip ${f.design.layout === l.id ? 'on' : ''}`} title={l.desc} onClick={() => setF({ ...f, design: { ...f.design, layout: l.id } })}>{l.label}</button>
                  ))}
                </div>
              </div>
              <div className="frow-2 form" style={{ gap: 12 }}>
                <div className="field">
                  <label>Page size</label>
                  <select value={f.design.pageSize} onChange={setD('pageSize')}>
                    {Object.keys(PAGE_SIZES).map((p) => <option key={p} value={p}>{p} ({PAGE_SIZES[p][0]}×{PAGE_SIZES[p][1]} mm)</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Margin (mm, all sides)</label>
                  <input type="number" min="0" max="50" step="0.5" value={f.design.margin_mm} onChange={setD('margin_mm')} />
                  <div className="help">0.75 inch = 19.05 mm (default). Use 25.4 mm for 1 inch.</div>
                </div>
              </div>
              <div className="frow-2 form" style={{ gap: 12, alignItems: 'end' }}>
                <div className="field">
                  <label>Accent colour</label>
                  <input type="color" value={f.design.accent} onChange={setD('accent')} style={{ height: 42, padding: 4 }} />
                </div>
                <div className="field">
                  <label>Text size (px)</label>
                  <input type="number" min="9" max="16" value={f.design.fontSize} onChange={setD('fontSize')} />
                </div>
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: 10, background: 'var(--surface-2)', overflow: 'auto', maxHeight: '75vh' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left', width: '200%' }}>
              <StandaloneDocument doc={preview} money={money} preview />
            </div>
          </div>
          <div className="xs muted center">Preview is scaled down; print for the exact size.</div>
        </div>
      </div>
    </>
  );
}
