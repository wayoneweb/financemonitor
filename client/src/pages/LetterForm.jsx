import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar from '../components/TopBar';
import { IconPrinter, IconCheck } from '../components/Icons';
import { today } from '../format';
import './letters.css';

const KINDS = [
  { id: 'experience', label: 'Experience certificate', staff: true },
  { id: 'conduct', label: 'Conduct certificate', staff: true },
  { id: 'general', label: 'Letter (government office, bank, customer…)', staff: false },
];

/** New letter or certificate on WayOne letterhead. Staff certificates pre-fill their text from the staff record. */
export default function LetterForm() {
  const { notify } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [staff, setStaff] = useState([]);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    kind: KINDS.some((k) => k.id === sp.get('kind')) ? sp.get('kind') : 'experience',
    staff_id: sp.get('staff_id') || '',
    to_date: today(),
    issued_on: today(),
    recipient: '',
    subject: '',
    body: '',
    letterhead: true,
    signatory: '',
    signatory_title: '',
  });
  const kind = KINDS.find((k) => k.id === f.kind);

  useEffect(() => {
    api('/staff?active=1').then((d) => setStaff(d.items)).catch(() => {});
  }, []);

  // refresh the standard text when the certificate, the staff member or the last working day changes
  useEffect(() => {
    if (!kind.staff || !f.staff_id) return;
    api(`/letters/draft?kind=${f.kind}&staff_id=${f.staff_id}&to_date=${f.to_date}`)
      .then((d) => setF((x) => ({ ...x, subject: d.subject, body: d.body })))
      .catch((e) => notify(e.message, 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.kind, f.staff_id, f.to_date]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (print) => {
    setBusy(true);
    try {
      const r = await api('/letters', { method: 'POST', body: { ...f, staff_id: kind.staff ? f.staff_id : null } });
      notify(`Saved as ${r.number}`);
      if (print) window.open(`/print/letter/${r.id}`, '_blank');
      nav('/letters');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar title="New letter" back backTo="/letters" sub="Letters and certificates on WayOne letterhead" />
      <div className="card">
        <div className="card-b">
          <form className="form" onSubmit={(e) => { e.preventDefault(); save(true); }}>
            <div className="frow">
              <div className="field">
                <label>Type</label>
                <select value={f.kind} onChange={set('kind')}>
                  {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Date</label>
                <input type="date" value={f.issued_on} onChange={set('issued_on')} />
              </div>
            </div>

            {kind.staff ? (
              <div className="frow">
                <div className="field">
                  <label>Staff member <span className="req">*</span></label>
                  <select value={f.staff_id} onChange={set('staff_id')} required>
                    <option value="">Choose…</option>
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.designation ? ` · ${s.designation}` : ''}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Last working day</label>
                  <input type="date" value={f.to_date} onChange={set('to_date')} />
                  <div className="help">Leave as today if they are still working. The text uses this date.</div>
                </div>
              </div>
            ) : (
              <div className="field">
                <label>To (name, designation, office, address)</label>
                <textarea rows={3} value={f.recipient} onChange={set('recipient')} placeholder={'The District Collector\nPalakkad District Office\nPalakkad, Kerala'} />
              </div>
            )}

            <div className="field">
              <label>Subject <span className="req">*</span></label>
              <input value={f.subject} onChange={set('subject')} required placeholder="e.g. Request for renewal of GST registration" />
            </div>

            <div className="field">
              <label>Letter text <span className="req">*</span></label>
              <textarea rows={kind.staff ? 9 : 12} value={f.body} onChange={set('body')} required placeholder="Write the letter. Leave a blank line between paragraphs." />
              <div className="help">{kind.staff ? 'Wording is filled in from the staff record. You can edit it before saving.' : 'Start with the salutation, for example “Dear Sir/Madam,”.'}</div>
            </div>

            <div className="frow">
              <div className="field">
                <label>Signed by (name)</label>
                <input value={f.signatory} onChange={set('signatory')} placeholder="Name of the person signing" />
              </div>
              <div className="field">
                <label>Designation</label>
                <input value={f.signatory_title} onChange={set('signatory_title')} placeholder="e.g. Director" />
              </div>
            </div>

            <label className="check" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" checked={f.letterhead} onChange={set('letterhead')} />
              <span>
                Print on WayOne letterhead
                <span className="help" style={{ display: 'block', fontWeight: 500 }}>Untick to print on pre-printed paper. The letter then leaves space at the top and shows only the reference and date.</span>
              </span>
            </label>

            <div className="btn-row mt">
              <button type="button" className="btn ghost" onClick={() => nav('/letters')}>Cancel</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => save(false)}><IconCheck /> Save only</button>
              <button className="btn green" disabled={busy}><IconPrinter /> {busy ? 'Saving…' : 'Save & print'}</button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
