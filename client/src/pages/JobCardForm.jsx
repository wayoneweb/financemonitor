import { useEffect, useState } from 'react';
import AccountSelect from '../components/AccountSelect';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { goBack, Loader } from '../components/TopBar';
import { IconCheck, IconPlus } from '../components/Icons';
import { DEVICE_TYPES, JOB_STATUS, PAYMENT_MODES, today, currencySymbol, fmtDateTime } from '../format';
import { PhotoPicker, uploadJobPhotos } from '../components/JobPhotos';

const DATA_OPTIONS = ['Photos', 'Videos', 'Documents', 'Files / folders', 'Audio / music', 'Contacts', 'WhatsApp data', 'Call recordings', 'Emails', 'Everything'];
const CONDITION_OPTIONS = ['Normal / good', 'Not detecting', 'Not powering on', 'Physically damaged', 'Water damaged', 'Clicking sound', 'Broken port / connector', 'Cracked / broken', 'Burnt smell', 'Beeping'];
const BRANDS = ['SanDisk', 'Samsung', 'Seagate', 'Western Digital', 'Transcend', 'Kingston', 'Toshiba', 'Sony', 'HP', 'Dell', 'Lenovo', 'Apple', 'Lexar', 'Strontium', 'Crucial'];
const CAPACITIES = ['8 GB', '16 GB', '32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB', '2 TB', '4 TB'];

const blank = {
  received_date: today(), customer_name: '', customer_phone: '', customer_email: '', customer_address: '',
  device_type: 'Memory card', brand: '', model: '', capacity: '', serial_no: '', condition: '', accessories: '',
  problem: '', data_required: '', estimated_cost: '', expected_date: '', status: 'received', technician: '', notes: '', project_id: '',
  advance_amount: '', advance_mode: 'cash', advance_bank_account_id: '',
};

/** Multi-select chips stored as a comma-separated string, with an "add your own". */
function ChipMulti({ value, options, onChange }) {
  const [custom, setCustom] = useState('');
  const sel = (value || '').split(',').map((s) => s.trim()).filter(Boolean);
  const has = (o) => sel.some((s) => s.toLowerCase() === o.toLowerCase());
  const setSel = (arr) => onChange(arr.join(', '));
  const toggle = (o) => setSel(has(o) ? sel.filter((s) => s.toLowerCase() !== o.toLowerCase()) : [...sel, o]);
  const extras = sel.filter((s) => !options.some((o) => o.toLowerCase() === s.toLowerCase()));
  const addCustom = () => {
    const c = custom.trim();
    if (c && !has(c)) setSel([...sel, c]);
    setCustom('');
  };
  return (
    <>
      <div className="chips wrap">
        {[...options, ...extras].map((o) => (
          <button type="button" key={o} className={`chip ${has(o) ? 'on' : ''}`} onClick={() => toggle(o)}>
            {has(o) && <IconCheck width={14} height={14} />}
            {o}
          </button>
        ))}
      </div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustom())}
          placeholder="Add your own…"
          style={{ maxWidth: 220 }}
        />
        <button type="button" className="btn ghost sm" onClick={addCustom}><IconPlus /> Add</button>
      </div>
    </>
  );
}

export default function JobCardForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const { notify, settings } = useApp();
  const [form, setForm] = useState(blank);
  const [parties, setParties] = useState([]);
  const [loaded, setLoaded] = useState(!id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idProof, setIdProof] = useState(null); // photo or PDF chosen now, uploaded on save
  const [devicePhoto, setDevicePhoto] = useState(null);
  const [openedAt, setOpenedAt] = useState(null);

  useEffect(() => {
    api('/parties').then(setParties).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    api(`/job-cards/${id}`)
      .then((j) => {
        const f = { ...blank };
        for (const k of Object.keys(blank)) if (j[k] != null) f[k] = String(j[k]);
        if (!j.estimated_cost) f.estimated_cost = '';
        setForm(f);
        setOpenedAt(j.created_at);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const pickCustomer = (e) => {
    const name = e.target.value;
    const p = parties.find((x) => x.name.toLowerCase() === name.toLowerCase());
    setForm((f) => ({ ...f, customer_name: name, ...(p ? { customer_phone: f.customer_phone || p.phone || '', customer_email: f.customer_email || p.email || '' } : {}) }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (id) {
        await api(`/job-cards/${id}`, { method: 'PUT', body: form });
        await uploadJobPhotos(id, { idProof, devicePhoto }).catch((err) => notify(`Job card saved, but a photo failed: ${err.message}`, 'error'));
        notify('Job card updated');
        goBack(nav, `/job-cards/${id}`);
      } else {
        const r = await api('/job-cards', { method: 'POST', body: form });
        await uploadJobPhotos(r.id, { idProof, devicePhoto }).catch((err) => notify(`Job card saved, but a photo failed: ${err.message}`, 'error'));
        notify(`Job card ${r.number} created`);
        nav(`/job-cards/${r.id}?created=1`, { replace: true });
      }
    } catch (err) {
      setError(err.message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  };

  const F = ({ k, label, type = 'text', ph, req }) => (
    <div className="field">
      <label>{label} {req && <span className="req">*</span>}</label>
      <input type={type} value={form[k]} onChange={set(k)} placeholder={ph} required={req} />
    </div>
  );

  return (
    <>
      <TopBar
        title={id ? 'Edit job card' : 'New job card'}
        sub="Data recovery — device intake"
        crumbs={[['Job cards', '/job-cards'], [id ? 'Edit' : 'New']]}
        back
        backTo="/job-cards"
      />
      {!loaded ? (
        error ? <div className="error">{error}</div> : <Loader />
      ) : (
        <form onSubmit={submit}>
          {error && <div className="error mb">{error}</div>}
          <div className="layout-1-1">
            <div className="stack">
              <div className="card">
                <div className="card-h"><h3>Customer</h3></div>
                <div className="card-b form">
                  <div className="frow-2 form" style={{ gap: 16 }}>
                    <div className="field">
                      <label>Customer name <span className="req">*</span></label>
                      <input list="party-list" value={form.customer_name} onChange={pickCustomer} required autoFocus={!id} />
                      <datalist id="party-list">{parties.map((p) => <option key={p.id} value={p.name} />)}</datalist>
                    </div>
                    {F({ k: 'customer_phone', label: 'Phone', type: 'tel' })}
                  </div>
                  {F({ k: 'customer_email', label: 'Email', type: 'email' })}
                  <div className="field">
                    <label>Address</label>
                    <textarea style={{ minHeight: 60 }} value={form.customer_address} onChange={set('customer_address')} />
                  </div>
                  <PhotoPicker label="ID proof" value={idProof} onChange={setIdProof} help="Aadhaar, PAN, driving licence or similar. A clear photo or PDF." />
                </div>
              </div>

              <div className="card">
                <div className="card-h"><h3>Device received</h3></div>
                <div className="card-b form">
                  <div className="field">
                    <label>Device type <span className="req">*</span></label>
                    <div className="chips wrap">
                      {DEVICE_TYPES.map((d) => (
                        <button type="button" key={d} className={`chip ${form.device_type === d ? 'on' : ''}`} onClick={() => setForm({ ...form, device_type: d })}>
                          {form.device_type === d && <IconCheck width={14} height={14} />}
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                  <PhotoPicker label="Device photo" value={devicePhoto} onChange={setDevicePhoto} help="Photo of the device as received (condition, damage, label)." />
                  <div className="frow-3 form" style={{ gap: 16 }}>
                    <div className="field">
                      <label>Brand</label>
                      <input list="brand-list" value={form.brand} onChange={set('brand')} placeholder="Pick or type" />
                      <datalist id="brand-list">{BRANDS.map((b) => <option key={b} value={b} />)}</datalist>
                    </div>
                    {F({ k: 'model', label: 'Model' })}
                    <div className="field">
                      <label>Capacity</label>
                      <input list="cap-list" value={form.capacity} onChange={set('capacity')} placeholder="Pick or type" />
                      <datalist id="cap-list">{CAPACITIES.map((c) => <option key={c} value={c} />)}</datalist>
                    </div>
                  </div>
                  <div className="frow-2 form" style={{ gap: 16 }}>
                    {F({ k: 'serial_no', label: 'Serial / IMEI no.' })}
                    {F({ k: 'accessories', label: 'Accessories received', ph: 'Adapter, cable, case…' })}
                  </div>
                  <div className="field">
                    <label>Physical condition</label>
                    <ChipMulti value={form.condition} options={CONDITION_OPTIONS} onChange={(v) => setForm((f) => ({ ...f, condition: v }))} />
                  </div>
                </div>
              </div>
            </div>

            <div className="stack">
              <div className="card">
                <div className="card-h"><h3>Job details</h3></div>
                <div className="card-b form">
                  <div className="field">
                    <label>Data to recover</label>
                    <ChipMulti value={form.data_required} options={DATA_OPTIONS} onChange={(v) => setForm((f) => ({ ...f, data_required: v }))} />
                  </div>
                  <div className="field">
                    <label>Problem reported</label>
                    <textarea value={form.problem} onChange={set('problem')} placeholder="e.g. Card not detected, asks to format" />
                  </div>
                  <div className="frow-2 form" style={{ gap: 16 }}>
                    <div className="field">
                      <label>Estimated charge</label>
                      <div className="amount-field">
                        <span>{currencySymbol(settings.currency)}</span>
                        <input type="number" inputMode="decimal" min="0" step="0.01" value={form.estimated_cost} onChange={set('estimated_cost')} placeholder="0" />
                      </div>
                    </div>
                    {F({ k: 'expected_date', label: 'Expected delivery', type: 'date' })}
                  </div>
                  <div className="field">
                    <label>Job opened</label>
                    <input value={openedAt ? fmtDateTime(openedAt) : 'Recorded automatically when you save'} readOnly disabled />
                  </div>
                  <div className="frow-2 form" style={{ gap: 16 }}>
                    {F({ k: 'received_date', label: 'Received on', type: 'date', req: true })}
                    <div className="field">
                      <label>Status</label>
                      <select value={form.status} onChange={set('status')}>
                        {JOB_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </div>
                  </div>
                  {F({ k: 'technician', label: 'Technician' })}
                  <div className="field">
                    <label>Internal notes</label>
                    <textarea style={{ minHeight: 60 }} value={form.notes} onChange={set('notes')} />
                  </div>
                </div>
              </div>

              {!id && (
                <div className="card">
                  <div className="card-h"><h3>Advance received</h3><span className="sub">Optional</span></div>
                  <div className="card-b form">
                    <div className="field">
                      <label>Advance amount</label>
                      <div className="amount-field">
                        <span>{currencySymbol(settings.currency)}</span>
                        <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0" value={form.advance_amount} onChange={set('advance_amount')} />
                      </div>
                      <div className="help">Recorded as Data Recovery income and adjusted in the final invoice.</div>
                    </div>
                    <div className="chips wrap">
                      {PAYMENT_MODES.map((m) => (
                        <button type="button" key={m.id} className={`chip ${form.advance_mode === m.id ? 'on' : ''}`} onClick={() => setForm({ ...form, advance_mode: m.id })}>{m.label}</button>
                      ))}
                    </div>
                    <AccountSelect mode={form.advance_mode} value={form.advance_bank_account_id} projectId={form.project_id || null} onChange={(id) => setForm({ ...form, advance_bank_account_id: id })} label="Received into account" />
                  </div>
                </div>
              )}

              <div className="btn-row desk-right">
                <button type="button" className="btn ghost only-desktop" onClick={() => goBack(nav, '/job-cards')}>Cancel</button>
                <button className="btn green lg" disabled={busy}>{busy ? 'Saving…' : id ? 'Update job card' : 'Create job card'}</button>
              </div>
            </div>
          </div>
        </form>
      )}
    </>
  );
}
